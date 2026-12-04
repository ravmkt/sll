begin;

alter table public.gestor_channels add column if not exists installed_at timestamptz;

-- Estado de instalacao de um canal: exige instalacao? esta instalado?
create or replace function public.gestor_channel_install_state(p_store uuid, p_channel text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'erp'
as $function$
declare
  v_kind text; v_required boolean := false; v_method text := null; v_ok boolean := true; v_n bigint := 0;
begin
  select c.kind into v_kind from public.gestor_channels c where c.store_id = p_store and c.channel = p_channel;
  if p_channel = 'yampi' then
    v_required := true; v_method := 'yampi'; v_ok := false;
    begin
      execute 'select count(*) from public.yampi_connections where store_id = $1' into v_n using p_store;
      v_ok := v_n > 0;
    exception when others then v_ok := false;
    end;
    if not v_ok then
      select (nullif(btrim(coalesce(s.yampi_store_token, '')), '') is not null) into v_ok
        from public.stores s where s.id = p_store;
      v_ok := coalesce(v_ok, false);
    end if;
  elsif v_kind = 'ecommerce' then
    v_required := true; v_method := 'gtm';
    select coalesce(s.script_verified, false) into v_ok from public.stores s where s.id = p_store;
    v_ok := coalesce(v_ok, false);
  end if;
  return jsonb_build_object('required', v_required, 'installed', v_ok, 'method', v_method);
end $function$;

-- Reconcilia: instalou -> ativa sozinho (uma vez). Nao mexe em canal ja ativo nem desativa nada.
create or replace function public.gestor_channels_sync_internal(p_store uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'erp'
as $function$
declare
  r record; v_st jsonb; v_out jsonb := '{}'::jsonb; v_req boolean; v_ins boolean;
begin
  for r in select c.channel, c.installed_at from public.gestor_channels c where c.store_id = p_store loop
    v_st := public.gestor_channel_install_state(p_store, r.channel);
    v_req := coalesce((v_st->>'required')::boolean, false);
    v_ins := coalesce((v_st->>'installed')::boolean, false);
    if v_req and v_ins and r.installed_at is null then
      update public.gestor_channels
         set installed_at = now(), active = true, updated_at = now()
       where store_id = p_store and channel = r.channel;
    elsif v_req and not v_ins and r.installed_at is not null then
      update public.gestor_channels set installed_at = null where store_id = p_store and channel = r.channel;
    end if;
    v_out := v_out || jsonb_build_object(r.channel, v_st);
  end loop;
  return v_out;
end $function$;

-- Chamada pelo front (ao abrir Canais e enquanto o modal de instalacao esta aberto)
create or replace function public.gestor_channels_sync(p_store uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'erp'
as $function$
begin
  if not exists (select 1 from public.store_members sm where sm.store_id = p_store and sm.user_id = auth.uid())
     and not public.gestor_fin_can(p_store, 'ver') then
    raise exception 'Sem acesso a esta loja';
  end if;
  return public.gestor_channels_sync_internal(p_store);
end $function$;

-- Criar canal: e-commerce nasce inativo e ativa sozinho quando instalado
create or replace function public.gestor_channel_create(p_store uuid, p_channel text, p_kind text DEFAULT 'ecommerce'::text, p_label text DEFAULT NULL::text, p_warehouse uuid DEFAULT NULL::uuid, p_inherit text DEFAULT NULL::text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'erp'
as $function$
declare
  v_key text := lower(btrim(coalesce(p_channel, '')));
  v_label text := nullif(btrim(coalesce(p_label, '')), '');
  v_wh uuid; v_inh text := nullif(btrim(coalesce(p_inherit, '')), '');
  v_active boolean;
begin
  if not public.gestor_fin_can(p_store, 'editar') then
    raise exception 'Sem permissão para criar canais';
  end if;
  if p_kind not in ('ecommerce', 'marketplace') then
    raise exception 'Tipo de canal inválido (use ecommerce ou marketplace). PDV usa gestor_physical_store_create';
  end if;
  if v_key !~ '^[a-z0-9][a-z0-9-]{1,29}$' then
    raise exception 'Chave do canal inválida (2 a 30 caracteres: letras minúsculas, números e hífen)';
  end if;
  if exists (select 1 from public.gestor_channels c where c.store_id = p_store and c.channel = v_key) then
    raise exception 'O canal "%" já existe nesta loja', v_key;
  end if;

  if v_inh is not null then
    perform 1 from public.gestor_channels c
     where c.store_id = p_store and c.channel = v_inh and c.inherit_from is null;
    if not found then
      raise exception 'Canal de pagamentos "%" não existe ou herda de outro canal', v_inh;
    end if;
  end if;

  if p_warehouse is not null then
    perform 1 from erp.warehouses w where w.id = p_warehouse and w.store_id = p_store and w.active;
    if not found then raise exception 'Depósito inválido ou inativo'; end if;
    v_wh := p_warehouse;
  else
    select w.id into v_wh
      from erp.warehouses w
     where w.store_id = p_store and w.active
     order by w.is_ecommerce desc, w.name
     limit 1;
  end if;

  begin
    insert into public.gestor_channels (store_id, channel, active, warehouse_id, inherit_from, kind, label)
    values (p_store, v_key, (p_kind <> 'ecommerce'), v_wh, v_inh, p_kind, coalesce(v_label, initcap(replace(v_key, '-', ' '))));
  exception when unique_violation then
    raise exception 'O canal "%" já existe nesta loja', v_key;
  end;

  perform public.gestor_channels_sync_internal(p_store);
  select c.active into v_active from public.gestor_channels c where c.store_id = p_store and c.channel = v_key;

  return jsonb_build_object('channel', v_key, 'warehouse_id', v_wh, 'active', coalesce(v_active, false),
                            'label', coalesce(v_label, initcap(replace(v_key, '-', ' '))), 'kind', p_kind);
end $function$;

-- Salvar canal: nao deixa ATIVAR (desligado -> ligado) canal que exige instalacao e ainda nao esta instalado.
-- Canal ja ativo continua editavel (deposito etc.).
create or replace function public.gestor_channel_save(p_store uuid, p_channel text, p_active boolean, p_warehouse uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'erp'
as $function$
declare
  v_st jsonb; v_was boolean;
begin
  if not public.gestor_fin_can(p_store, 'editar') then
    raise exception 'Sem permissão para editar canais';
  end if;
  if coalesce(p_channel, '') !~ '^[a-z0-9_-]{2,30}$' then raise exception 'Canal inválido'; end if;
  if p_warehouse is not null then
    perform 1 from erp.warehouses w where w.id = p_warehouse and w.store_id = p_store and w.active;
    if not found then raise exception 'Depósito inválido ou inativo'; end if;
  end if;

  if coalesce(p_active, false) then
    v_st := public.gestor_channel_install_state(p_store, p_channel);
    select c.active into v_was from public.gestor_channels c where c.store_id = p_store and c.channel = p_channel;
    if coalesce((v_st->>'required')::boolean, false)
       and not coalesce((v_st->>'installed')::boolean, false)
       and not coalesce(v_was, false) then
      raise exception 'Instale o canal antes de ativar. Ele ativa sozinho quando a instalação for confirmada.';
    end if;
  end if;

  insert into public.gestor_channels (store_id, channel, active, warehouse_id, updated_at)
  values (p_store, p_channel, coalesce(p_active, false), p_warehouse, now())
  on conflict (store_id, channel) do update set
    active = excluded.active, warehouse_id = excluded.warehouse_id, updated_at = now();
end $function$;

revoke all on function public.gestor_channel_install_state(uuid, text) from public, anon, authenticated;
revoke all on function public.gestor_channels_sync_internal(uuid) from public, anon, authenticated;
grant execute on function public.gestor_channels_sync(uuid) to authenticated;

-- Backfill: canais que ja estao instalados ganham installed_at (nao ligam/desligam nada)
update public.gestor_channels c
   set installed_at = now()
 where c.installed_at is null
   and coalesce((public.gestor_channel_install_state(c.store_id, c.channel)->>'required')::boolean, false)
   and coalesce((public.gestor_channel_install_state(c.store_id, c.channel)->>'installed')::boolean, false);

notify pgrst, 'reload schema';
commit;

-- Conferencia (exporte este resultado em CSV e me envie)
select 'state:' || c.store_id::text || ':' || c.channel as item,
       jsonb_build_object('active', c.active, 'kind', c.kind, 'installed_at', c.installed_at,
                          'state', public.gestor_channel_install_state(c.store_id, c.channel))::text as info
  from public.gestor_channels c
union all
select 'cols:yampi_connections', string_agg(column_name || ' ' || data_type, ', ' order by ordinal_position)
  from information_schema.columns where table_schema = 'public' and table_name = 'yampi_connections'
union all
select 'fn:' || p.proname, pg_get_functiondef(p.oid)
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname = 'sll_widget_ping';