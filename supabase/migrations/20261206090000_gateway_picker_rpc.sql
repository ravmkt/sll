begin;

-- Gateways da loja (sem segredo), lidos com a mesma regra de acesso do Financeiro
create or replace function public.gestor_fin_gateways_list(p_store uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $f$
begin
  if not exists (select 1 from public.store_members sm where sm.store_id = p_store and sm.user_id = auth.uid())
     and not public.gestor_fin_can(p_store, 'ver') then
    raise exception 'Sem acesso a esta loja';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'provider', g.provider, 'enabled', g.enabled, 'mode', g.mode, 'has_secret', g.has_secret)
           order by g.provider)
      from public.gestor_fin_gateways g
     where g.store_id = p_store
  ), '[]'::jsonb);
end $f$;

-- Gateway escolhido em cada canal
create or replace function public.gestor_channel_gateways_get(p_store uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $f$
begin
  if not exists (select 1 from public.store_members sm where sm.store_id = p_store and sm.user_id = auth.uid())
     and not public.gestor_fin_can(p_store, 'ver') then
    raise exception 'Sem acesso a esta loja';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('channel', c.channel, 'gateway_provider', c.gateway_provider)
                     order by c.channel)
      from public.gestor_channels c
     where c.store_id = p_store
  ), '[]'::jsonb);
end $f$;

revoke all on function public.gestor_fin_gateways_list(uuid) from public, anon;
revoke all on function public.gestor_channel_gateways_get(uuid) from public, anon;
grant execute on function public.gestor_fin_gateways_list(uuid) to authenticated, service_role;
grant execute on function public.gestor_channel_gateways_get(uuid) to authenticated, service_role;

commit;
notify pgrst, 'reload schema';

-- Conferencia: policies de leitura das duas tabelas e gateways cadastrados (visao do admin)
select 'policy' as kind, p.tablename || '.' || p.policyname as name, p.cmd || ' | ' || coalesce(p.qual, '-') as info
  from pg_policies p
 where p.schemaname = 'public' and p.tablename in ('gestor_fin_gateways', 'gestor_channels')
union all
select 'rls', c.relname::text, c.relrowsecurity::text
  from pg_class c
 where c.oid in ('public.gestor_fin_gateways'::regclass, 'public.gestor_channels'::regclass)
union all
select 'gateway', g.store_id::text || ' | ' || g.provider, 'enabled=' || g.enabled::text || ' secret=' || g.has_secret::text
  from public.gestor_fin_gateways g
order by 1, 2;