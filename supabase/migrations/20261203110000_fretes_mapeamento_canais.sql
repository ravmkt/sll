begin;

-- Sem vinculo: agora devolve os canais de origem (agrupado por texto, nao por canal)
drop function if exists public.gestor_shipping_unlinked(uuid);

create or replace function public.gestor_shipping_unlinked(p_store uuid)
returns table (shipping_provider text, shipping_service text, pedidos bigint, ultimo timestamptz, pedido_exemplo uuid, channels text)
language plpgsql stable security definer set search_path = public as $f$
begin
  if not public.gestor_can(p_store, 'expedicao', 'ver') then
    raise exception 'Sem permissao nesta loja';
  end if;
  return query
  select o.shipping_provider, o.shipping_service, count(*)::bigint,
         max(o.created_at), (array_agg(o.id order by o.created_at desc))[1],
         string_agg(distinct nullif(btrim(o.channel), ''), ', ')
    from public.orders o
   where o.store_id = p_store
     and nullif(btrim(coalesce(o.shipping_service, '')), '') is not null
     and not exists (
       select 1 from public.gestor_shipping_aliases a
        where a.store_id = p_store
          and a.provider_key = lower(btrim(coalesce(o.shipping_provider, '')))
          and a.service_key = lower(btrim(o.shipping_service)))
   group by o.shipping_provider, o.shipping_service
   order by 3 desc;
end $f$;

revoke all on function public.gestor_shipping_unlinked(uuid) from public, anon;
grant execute on function public.gestor_shipping_unlinked(uuid) to authenticated, service_role;

-- Catalogo: vinculos agora trazem canais e quantidade de pedidos
create or replace function public.gestor_shipping_catalog(p_store uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  if not (public.gestor_can(p_store, 'expedicao', 'ver') or public.gestor_can(p_store, 'pedidos', 'ver')) then
    raise exception 'Sem permissao nesta loja';
  end if;
  return jsonb_build_object(
    'can_edit', public.gestor_pdv_is_manager(p_store),
    'methods', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'name', m.name, 'carrier', m.carrier, 'kind', m.kind,
        'shipping_option_id', m.shipping_option_id, 'option_label', so.label, 'option_amount', so.amount,
        'tracking_url', m.tracking_url, 'active', m.active, 'sort_order', m.sort_order,
        'aliases', (select count(*) from public.gestor_shipping_aliases a where a.method_id = m.id)
      ) order by m.sort_order, m.name)
      from public.gestor_shipping_methods m
      left join public.gestor_shipping_options so on so.id = m.shipping_option_id
      where m.store_id = p_store), '[]'::jsonb),
    'aliases', coalesce((
      with agg as (
        select lower(btrim(coalesce(o.shipping_provider, ''))) as pk,
               lower(btrim(o.shipping_service)) as sk,
               count(*) as n,
               string_agg(distinct nullif(btrim(o.channel), ''), ', ') as ch
          from public.orders o
         where o.store_id = p_store
           and nullif(btrim(coalesce(o.shipping_service, '')), '') is not null
         group by 1, 2)
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'method_id', a.method_id, 'raw_provider', a.raw_provider,
        'raw_service', a.raw_service, 'source', a.source,
        'channels', g.ch, 'pedidos', coalesce(g.n, 0)
      ) order by a.raw_service, a.raw_provider)
      from public.gestor_shipping_aliases a
      left join agg g on g.pk = a.provider_key and g.sk = a.service_key
      where a.store_id = p_store), '[]'::jsonb)
  );
end $function$;

notify pgrst, 'reload schema';

commit;