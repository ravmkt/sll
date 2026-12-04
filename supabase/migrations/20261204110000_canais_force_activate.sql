begin;

-- Ativacao manual (forcada) de canais instalados via GTM
alter table public.gestor_channels
  add column if not exists install_forced_at timestamptz,
  add column if not exists install_forced_by uuid;

-- Estado de instalacao: GTM conta como instalado se o script foi verificado OU se foi forcado
create or replace function public.gestor_channel_install_state(p_store uuid, p_channel text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'erp'
as $function$
declare
  v_kind text; v_forced timestamptz;
  v_required boolean := false; v_method text := null; v_ok boolean := true; v_n bigint := 0;
  v_ver boolean := false;
begin
  select c.kind, c.install_forced_at into v_kind, v_forced
    from public.gestor_channels c where c.store_id = p_store and c.channel = p_channel;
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
    select coalesce(s.script_verified, false) into v_ver from public.stores s where s.id = p_store;
    v_ver := coalesce(v_ver, false);
    v_ok := v_ver or v_forced is not null;
  end if;
  return jsonb_build_object(
    'required', v_required, 'installed', v_ok, 'method', v_method,
    'forced', (v_method = 'gtm' and v_forced is not null and not v_ver));
end $function$;

-- Forcar ativacao (somente e-commerce via GTM; Yampi depende da conexao real)
create or replace function public.gestor_channel_force_activate(p_store uuid, p_channel text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'erp'
as $function$
declare v_kind text;
begin
  if not public.gestor_fin_can(p_store, 'editar') then
    raise exception 'Sem permissão para ativar canais';
  end if;
  select c.kind into v_kind from public.gestor_channels c where c.store_id = p_store and c.channel = p_channel;
  if not found then raise exception 'Canal não encontrado nesta loja'; end if;
  if p_channel = 'yampi' or v_kind <> 'ecommerce' then
    raise exception 'A ativação manual vale só para canais instalados via GTM';
  end if;
  update public.gestor_channels
     set install_forced_at = coalesce(install_forced_at, now()),
         install_forced_by = coalesce(install_forced_by, auth.uid()),
         updated_at = now()
   where store_id = p_store and channel = p_channel;
  perform public.gestor_channels_sync_internal(p_store);
  return public.gestor_channel_install_state(p_store, p_channel);
end $function$;

revoke all on function public.gestor_channel_force_activate(uuid, text) from public, anon;
grant execute on function public.gestor_channel_force_activate(uuid, text) to authenticated;

notify pgrst, 'reload schema';

commit;

-- Conferencia
select c.store_id::text as loja, c.channel, c.active, c.installed_at, c.install_forced_at,
       public.gestor_channel_install_state(c.store_id, c.channel)::text as estado
  from public.gestor_channels c
 order by c.store_id, c.channel;