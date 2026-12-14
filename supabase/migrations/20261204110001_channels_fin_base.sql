begin;

-- 0) Trava: aborta se a tabela nao tiver as colunas esperadas
do $$
declare v_col text;
begin
  foreach v_col in array array['store_id', 'channel', 'inherit_from'] loop
    if not exists (
      select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'gestor_channels' and column_name = v_col
    ) then
      raise exception 'public.gestor_channels sem a coluna "%": ajuste o SQL antes de rodar (me envie as colunas da tabela)', v_col;
    end if;
  end loop;
end $$;

-- 1) Coluna
alter table public.gestor_channels
  add column if not exists is_fin_base boolean not null default false;

-- 2) Canal-base nunca herda de outro
alter table public.gestor_channels drop constraint if exists gestor_channels_fin_base_no_inherit_chk;
alter table public.gestor_channels
  add constraint gestor_channels_fin_base_no_inherit_chk
  check (not is_fin_base or inherit_from is null);

-- 3) Backfill: 1 base por loja (quem ja e herdado; desempate: yampi; depois ordem alfabetica)
with cand as (
  select c.store_id, c.channel,
         row_number() over (
           partition by c.store_id
           order by
             exists (select 1 from public.gestor_channels o
                      where o.store_id = c.store_id and o.inherit_from = c.channel) desc,
             (c.channel = 'yampi') desc,
             c.channel
         ) as rn
    from public.gestor_channels c
   where c.inherit_from is null
)
update public.gestor_channels g
   set is_fin_base = true
  from cand
 where cand.rn = 1
   and g.store_id = cand.store_id
   and g.channel = cand.channel
   and not exists (select 1 from public.gestor_channels b
                    where b.store_id = g.store_id and b.is_fin_base);

-- 4) No maximo 1 base por loja
create unique index if not exists gestor_channels_one_fin_base_uidx
  on public.gestor_channels (store_id) where is_fin_base;

-- 5) Trigger: primeiro canal sem heranca de uma loja vira base
create or replace function public.gestor_channels_fin_base_default()
returns trigger
language plpgsql
set search_path = public
as $fn$
begin
  if new.inherit_from is not null then
    new.is_fin_base := false;
  elsif not exists (select 1 from public.gestor_channels b where b.store_id = new.store_id and b.is_fin_base) then
    new.is_fin_base := true;
  end if;
  return new;
end $fn$;

drop trigger if exists trg_gestor_channels_fin_base_default on public.gestor_channels;
create trigger trg_gestor_channels_fin_base_default
  before insert on public.gestor_channels
  for each row execute function public.gestor_channels_fin_base_default();

-- 6) RPC: trocar o canal-base
create or replace function public.gestor_channel_set_fin_base(p_store uuid, p_channel text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_old text;
  v_moved int := 0;
begin
  if not public.gestor_pdv_is_manager(p_store) then
    raise exception 'Sem permissão para alterar o canal padrão desta loja';
  end if;

  perform 1 from public.gestor_channels
   where store_id = p_store and channel = p_channel
   for update;
  if not found then
    raise exception 'Canal "%" não encontrado nesta loja', p_channel;
  end if;

  select channel into v_old from public.gestor_channels
   where store_id = p_store and is_fin_base;

  if v_old = p_channel then
    return jsonb_build_object('changed', false, 'base', p_channel);
  end if;

  -- libera o antigo, promove o novo, reaponta quem herdava do antigo
  update public.gestor_channels set is_fin_base = false
   where store_id = p_store and is_fin_base;

  update public.gestor_channels set inherit_from = null, is_fin_base = true
   where store_id = p_store and channel = p_channel;

  if v_old is not null then
    update public.gestor_channels set inherit_from = p_channel
     where store_id = p_store and inherit_from = v_old and channel <> p_channel;
    get diagnostics v_moved = row_count;
  end if;

  return jsonb_build_object('changed', true, 'base', p_channel, 'previous', v_old, 'repointed', v_moved);
end $fn$;

revoke all on function public.gestor_channel_set_fin_base(uuid, text) from public, anon;
grant execute on function public.gestor_channel_set_fin_base(uuid, text) to authenticated, service_role;

commit;

-- 7) Conferencia: toda loja com canais deve ter exatamente 1 base
select store_id,
       count(*) filter (where is_fin_base) as bases,
       string_agg(channel, ', ') filter (where is_fin_base) as canal_base
  from public.gestor_channels
 group by store_id
 order by bases, store_id;

notify pgrst, 'reload schema';