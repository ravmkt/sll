-- Canais 32 / Parte 1: gateways multiplos, taxas por gateway e gateway por canal (aditivo e idempotente)

-- 1) Taxas de cartao por gateway (o lojista preenche as do contrato dele)
create table if not exists public.gestor_fin_gateway_fees (
  store_id    uuid        not null references public.stores(id) on delete cascade,
  provider    text        not null,
  method      text        not null check (method in ('debit', 'credit')),
  installments integer    not null check (installments between 1 and 24),
  fee_pct     numeric     not null check (fee_pct >= 0 and fee_pct < 100),
  updated_at  timestamptz not null default now(),
  primary key (store_id, provider, method, installments),
  check (method <> 'debit' or installments = 1)
);

alter table public.gestor_fin_gateway_fees enable row level security;

drop policy if exists gw_fees_read on public.gestor_fin_gateway_fees;
create policy gw_fees_read on public.gestor_fin_gateway_fees
  for select to authenticated
  using (
    exists (select 1 from public.store_members sm
             where sm.store_id = gestor_fin_gateway_fees.store_id and sm.user_id = auth.uid())
    or public.gestor_fin_can(gestor_fin_gateway_fees.store_id, 'ver')
  );
-- Sem policy de escrita: so as RPCs abaixo (security definer) gravam.

-- 2) Gateway do canal (PDV: o que ele usa; canal externo: referencia opcional para estimar taxa)
alter table public.gestor_channels add column if not exists gateway_provider text;
alter table public.gestor_channels drop constraint if exists gestor_channels_gateway_provider_chk;
alter table public.gestor_channels
  add constraint gestor_channels_gateway_provider_chk
  check (gateway_provider is null or gateway_provider ~ '^[a-z0-9_]{2,30}$');

-- 3) Cadastrar um gateway na loja (a chave de API entra depois, pela Edge Function)
create or replace function public.gestor_fin_gateway_add(p_store uuid, p_provider text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if not public.gestor_fin_can(p_store, 'editar') then
    raise exception 'Sem permissão para editar o financeiro';
  end if;
  if p_provider is null or p_provider not in ('pagarme','vindi','pagseguro','paypal','mercadopago','asaas','stripe') then
    raise exception 'Gateway inválido: %', coalesce(p_provider, 'vazio');
  end if;
  insert into public.gestor_fin_gateways (store_id, provider, enabled, mode, has_secret, updated_at)
  values (p_store, p_provider, false, 'test', false, now())
  on conflict (store_id, provider) do nothing;
end $$;

-- 4) Ler as taxas (um gateway ou todos)
create or replace function public.gestor_fin_gateway_fees_get(p_store uuid, p_provider text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if not exists (select 1 from public.store_members sm where sm.store_id = p_store and sm.user_id = auth.uid())
     and not public.gestor_fin_can(p_store, 'ver') then
    raise exception 'Sem acesso a esta loja';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'provider', f.provider, 'method', f.method,
             'installments', f.installments, 'fee_pct', f.fee_pct)
           order by f.provider, f.method, f.installments)
      from public.gestor_fin_gateway_fees f
     where f.store_id = p_store and (p_provider is null or f.provider = p_provider)
  ), '[]'::jsonb);
end $$;

-- 5) Salvar as taxas de um gateway (substitui so as desse gateway)
create or replace function public.gestor_fin_gateway_fees_save(p_store uuid, p_provider text, p_fees jsonb)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare r jsonb; v_m text; v_n int; v_f numeric;
begin
  if not public.gestor_fin_can(p_store, 'editar') then
    raise exception 'Sem permissão para editar o financeiro';
  end if;
  perform 1 from public.gestor_fin_gateways g where g.store_id = p_store and g.provider = p_provider;
  if not found then raise exception 'Cadastre o gateway % antes de informar as taxas', coalesce(p_provider, 'vazio'); end if;
  if jsonb_typeof(p_fees) is distinct from 'array' then raise exception 'Taxas inválidas'; end if;

  delete from public.gestor_fin_gateway_fees where store_id = p_store and provider = p_provider;
  for r in select value from jsonb_array_elements(p_fees) loop
    v_m := r->>'method';
    v_n := (r->>'installments')::int;
    v_f := coalesce((r->>'fee_pct')::numeric, 0);
    if v_m is null or v_m not in ('debit','credit') then raise exception 'Taxa: método inválido'; end if;
    if v_m = 'debit' and v_n is distinct from 1 then raise exception 'Débito é sempre 1x'; end if;
    if v_n is null or v_n < 1 or v_n > 24 then raise exception 'Taxa: parcela fora de 1 a 24'; end if;
    if v_f < 0 or v_f >= 100 then raise exception 'Taxa deve ficar entre 0 e 99,999'; end if;
    insert into public.gestor_fin_gateway_fees (store_id, provider, method, installments, fee_pct, updated_at)
    values (p_store, p_provider, v_m, v_n, v_f, now())
    on conflict (store_id, provider, method, installments) do update set fee_pct = excluded.fee_pct, updated_at = now();
  end loop;
end $$;

-- 6) Escolher o gateway de um canal (null = nenhum)
create or replace function public.gestor_channel_set_gateway(p_store uuid, p_channel text, p_provider text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if not public.gestor_fin_can(p_store, 'editar') then
    raise exception 'Sem permissão para editar canais';
  end if;
  perform 1 from public.gestor_channels c where c.store_id = p_store and c.channel = p_channel;
  if not found then raise exception 'Canal não encontrado'; end if;
  if p_provider is not null then
    perform 1 from public.gestor_fin_gateways g where g.store_id = p_store and g.provider = p_provider;
    if not found then raise exception 'Gateway não cadastrado nesta loja'; end if;
  end if;
  update public.gestor_channels
     set gateway_provider = p_provider, updated_at = now()
   where store_id = p_store and channel = p_channel;
end $$;

revoke all on function public.gestor_fin_gateway_add(uuid, text) from public;
revoke all on function public.gestor_fin_gateway_fees_get(uuid, text) from public;
revoke all on function public.gestor_fin_gateway_fees_save(uuid, text, jsonb) from public;
revoke all on function public.gestor_channel_set_gateway(uuid, text, text) from public;
grant execute on function public.gestor_fin_gateway_add(uuid, text) to authenticated;
grant execute on function public.gestor_fin_gateway_fees_get(uuid, text) to authenticated;
grant execute on function public.gestor_fin_gateway_fees_save(uuid, text, jsonb) to authenticated;
grant execute on function public.gestor_channel_set_gateway(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';

-- Conferencia (resultado esperado: tabela criada, 0 taxas, 0 canais com gateway)
select 'tabela gateway_fees' as item, (to_regclass('public.gestor_fin_gateway_fees') is not null)::text as valor
union all select 'coluna gateway_provider', exists (
  select 1 from information_schema.columns
   where table_schema = 'public' and table_name = 'gestor_channels' and column_name = 'gateway_provider')::text
union all select 'taxas cadastradas', count(*)::text from public.gestor_fin_gateway_fees
union all select 'gateways da loja', coalesce(string_agg(provider || ':' || enabled::text || ':' || has_secret::text, ', '), '(nenhum)')
  from public.gestor_fin_gateways;