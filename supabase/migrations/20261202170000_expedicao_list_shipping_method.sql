-- Parte 2: gestor_expedicao_list devolve o frete vinculado (catalogo do Gestor)
-- Sem vinculo, cai no texto bruto de antes (shipping_provider / shipping_service).
create or replace function public.gestor_expedicao_list(
  p_store uuid,
  p_stage text default 'pending'::text,
  p_search text default null::text,
  p_limit integer default 25,
  p_offset integer default 0,
  p_from timestamp with time zone default null::timestamp with time zone,
  p_to timestamp with time zone default null::timestamp with time zone,
  p_carrier text default null::text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  q   text := nullif(btrim(regexp_replace(coalesce(p_search, ''), '^#', '')), '');
  pat text := '%' || coalesce(nullif(btrim(coalesce(p_search, '')), ''), '') || '%';
  car text := nullif(btrim(coalesce(p_carrier, '')), '');
begin
  if not public.gestor_can(p_store, 'expedicao', 'ver') then raise exception 'Sem acesso a esta loja'; end if;
  if p_stage not in ('all','pending','production','separating','ready','shipped','out_for_delivery','delivered','completed') then
    raise exception 'Etapa invalida';
  end if;
  return (
    with base0 as (
      select o.*, coalesce(o.fulfillment_status, 'pending') as stage,
        m.id      as sm_id,
        m.name    as sm_name,
        m.kind    as sm_kind,
        m.carrier as sm_carrier,
        case public.gestor_order_kind(o.channel, o.shipping_provider, o.shipping_service, o.shipping_cost, o.free_shipping)
          when 'counter' then 'Balc' || chr(227) || 'o'
          when 'pickup' then 'Retirada na loja'
          else coalesce(m.name, nullif(btrim(o.shipping_provider), ''), nullif(btrim(o.shipping_service), ''), 'Sem transportadora')
        end as exp_carrier
      from public.orders o
      left join public.gestor_shipping_aliases a
        on a.store_id = o.store_id
       and a.provider_key = lower(btrim(coalesce(o.shipping_provider, '')))
       and a.service_key  = lower(btrim(coalesce(o.shipping_service, '')))
      left join public.gestor_shipping_methods m on m.id = a.method_id
      where o.store_id = p_store
        and o.canceled_at is null
        and lower(o.payment_status) in ('paid','approved','authorized','captured','completed')
        and not (coalesce(o.fulfillment_status,'pending') = 'completed'
                 and o.shipping_provider is null and o.shipping_service is null)
    ),
    base as (
      select b.* from base0 b
      where (p_from is null or coalesce(b.paid_at, b.created_at) >= p_from)
        and (p_to is null or coalesce(b.paid_at, b.created_at) < p_to)
        and (car is null or b.exp_carrier = car)
    ),
    f as (
      select b.* from base b
      where (p_stage = 'all' or b.stage = p_stage)
        and (q is null or b.number::text = q or coalesce(b.tracking_code,'') ilike pat
          or exists (select 1 from public.customers c where c.id = b.customer_id and (c.name ilike pat or coalesce(c.email,'') ilike pat))
          or exists (select 1 from public.order_items i where i.order_id = b.id and (coalesce(i.sku,'') ilike pat or coalesce(i.name,'') ilike pat)))
    )
    select jsonb_build_object(
      'counts', (select coalesce(jsonb_object_agg(s.stage, s.n), '{}'::jsonb) from (select stage, count(*) as n from base group by stage) s)
                || jsonb_build_object('all', (select count(*) from base)),
      'carriers', coalesce((select jsonb_agg(c.exp_carrier order by c.exp_carrier) from (select distinct exp_carrier from base0) c), '[]'::jsonb),
      'total', (select count(*) from f),
      'rows', coalesce((
        select jsonb_agg(x.r) from (
          select jsonb_build_object(
            'id', f.id, 'number', f.number, 'created_at', f.created_at, 'paid_at', f.paid_at,
            'stage', f.stage,
            'channel', f.channel, 'total', f.total, 'shipping_service', f.shipping_service,
            'shipping_provider', f.shipping_provider, 'tracking_code', f.tracking_code,
            'tracking_url', f.tracking_url, 'shipped_at', f.shipped_at, 'internal_note', f.internal_note,
            'kind', public.gestor_order_kind(f.channel, f.shipping_provider, f.shipping_service, f.shipping_cost, f.free_shipping),
            'tracked', coalesce(f.shipping_provider, '') ~* 'correios|jadlog|loggi|melhor|total express',
            'shipping_method_id', f.sm_id,
            'shipping_method_name', f.sm_name,
            'shipping_method_kind', f.sm_kind,
            'shipping_carrier', f.sm_carrier,
            'shipping_label', coalesce(f.sm_name, nullif(btrim(f.shipping_service), ''), nullif(btrim(f.shipping_provider), '')),
            'customer_name', (select c.name from public.customers c where c.id = f.customer_id),
            'customer_phone', (select c.phone from public.customers c where c.id = f.customer_id),
            'customer_email', (select c.email from public.customers c where c.id = f.customer_id),
            'address', f.shipping_address,
            'items', coalesce((select jsonb_agg(jsonb_build_object('sku', i.sku, 'name', i.name, 'qty', i.qty))
                               from public.order_items i where i.order_id = f.id), '[]'::jsonb)
          ) as r
          from f
          order by case when p_stage in ('pending','production','separating','ready')
                        then extract(epoch from coalesce(f.paid_at, f.created_at))
                        when p_stage = 'all'
                        then -extract(epoch from coalesce(f.paid_at, f.created_at))
                        else -extract(epoch from coalesce(f.shipped_at, f.created_at)) end
          limit p_limit offset p_offset
        ) x
      ), '[]'::jsonb)
    )
  );
end $function$;

revoke execute on function public.gestor_expedicao_list(uuid, text, text, integer, integer, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.gestor_expedicao_list(uuid, text, text, integer, integer, timestamptz, timestamptz, text) to authenticated, service_role;

notify pgrst, 'reload schema';