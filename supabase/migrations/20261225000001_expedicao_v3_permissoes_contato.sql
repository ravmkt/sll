begin;

-- Quem pode marcar "Saiu pra entrega" e "Entregue" (dono/administrador)
create or replace function public.gestor_expedicao_can_finalize(p_store uuid)
returns boolean
language sql
stable security definer
set search_path = public
as $fn$
  select coalesce(public.gestor_pdv_is_manager(p_store), false)
$fn$;
revoke all on function public.gestor_expedicao_can_finalize(uuid) from public, anon;
grant execute on function public.gestor_expedicao_can_finalize(uuid) to authenticated;

-- LIST: agora devolve telefone e e-mail do cliente (para enviar o rastreio)
create or replace function public.gestor_expedicao_list(p_store uuid, p_stage text default 'pending', p_search text default null, p_limit integer default 25, p_offset integer default 0)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $function$
declare
  q   text := nullif(btrim(regexp_replace(coalesce(p_search, ''), '^#', '')), '');
  pat text := '%' || coalesce(nullif(btrim(coalesce(p_search, '')), ''), '') || '%';
begin
  if not public.gestor_can(p_store, 'expedicao', 'ver') then raise exception 'Sem acesso a esta loja'; end if;
  if p_stage not in ('pending','production','separating','ready','shipped','out_for_delivery','delivered','completed') then
    raise exception 'Etapa invalida';
  end if;
  return (
    with base as (
      select o.*, coalesce(o.fulfillment_status, 'pending') as stage
      from public.orders o
      where o.store_id = p_store
        and o.canceled_at is null
        and lower(o.payment_status) in ('paid','approved','authorized','captured','completed')
        and not (coalesce(o.fulfillment_status,'pending') = 'completed'
                 and o.shipping_provider is null and o.shipping_service is null)
    ),
    f as (
      select b.* from base b
      where b.stage = p_stage
        and (q is null or b.number::text = q or coalesce(b.tracking_code,'') ilike pat
          or exists (select 1 from public.customers c where c.id = b.customer_id and (c.name ilike pat or coalesce(c.email,'') ilike pat))
          or exists (select 1 from public.order_items i where i.order_id = b.id and (coalesce(i.sku,'') ilike pat or coalesce(i.name,'') ilike pat)))
    )
    select jsonb_build_object(
      'counts', (select coalesce(jsonb_object_agg(s.stage, s.n), '{}'::jsonb) from (select stage, count(*) as n from base group by stage) s),
      'total', (select count(*) from f),
      'rows', coalesce((
        select jsonb_agg(x.r) from (
          select jsonb_build_object(
            'id', f.id, 'number', f.number, 'created_at', f.created_at, 'paid_at', f.paid_at,
            'channel', f.channel, 'total', f.total, 'shipping_service', f.shipping_service,
            'shipping_provider', f.shipping_provider, 'tracking_code', f.tracking_code,
            'tracking_url', f.tracking_url, 'shipped_at', f.shipped_at, 'internal_note', f.internal_note,
            'kind', public.gestor_order_kind(f.channel, f.shipping_provider, f.shipping_service, f.shipping_cost, f.free_shipping),
            'tracked', coalesce(f.shipping_provider, '') ~* 'correios|jadlog|loggi|melhor|total express',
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
                        else -extract(epoch from coalesce(f.shipped_at, f.created_at)) end
          limit p_limit offset p_offset
        ) x
      ), '[]'::jsonb)
    )
  );
end $function$;

-- ADVANCE: permissao de Expedicao (nao mais gestor_can_write) e
-- "Saiu pra entrega"/"Entregue" somente para dono/administrador
create or replace function public.gestor_expedicao_advance(p_orders uuid[], p_status text)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare r record; n integer := 0;
begin
  if p_status not in ('pending','production','separating','ready','out_for_delivery','delivered') then
    raise exception 'Status invalido';
  end if;
  for r in select distinct store_id from public.orders where id = any(p_orders) loop
    if not public.gestor_can(r.store_id, 'expedicao', 'editar') then
      raise exception 'Sem permissao para editar';
    end if;
    if p_status in ('out_for_delivery', 'delivered') and not public.gestor_expedicao_can_finalize(r.store_id) then
      raise exception 'Somente o dono e os administradores marcam Saiu para entrega ou Entregue.';
    end if;
  end loop;
  update public.orders o set
    fulfillment_status = p_status,
    shipped_at = case when p_status = 'out_for_delivery' then coalesce(o.shipped_at, now()) else o.shipped_at end,
    delivered_at = case when p_status = 'delivered' then coalesce(o.delivered_at, now()) else o.delivered_at end,
    updated_at = now()
  where o.id = any(p_orders) and o.canceled_at is null
    and public.gestor_expedicao_can_move(
          public.gestor_order_kind(o.channel, o.shipping_provider, o.shipping_service, o.shipping_cost, o.free_shipping),
          o.shipping_provider, coalesce(o.fulfillment_status, 'pending'), p_status);
  get diagnostics n = row_count;
  return n;
end $function$;

-- DISPATCH: mesma permissao de Expedicao
create or replace function public.gestor_expedicao_dispatch(p_order uuid, p_provider text, p_service text, p_tracking text, p_tracking_url text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_store uuid; v_kind text;
begin
  select store_id,
         public.gestor_order_kind(channel, shipping_provider, shipping_service, shipping_cost, free_shipping)
    into v_store, v_kind
    from public.orders where id = p_order;
  if v_store is null then raise exception 'Pedido nao encontrado'; end if;
  if not public.gestor_can(v_store, 'expedicao', 'editar') then raise exception 'Sem permissao para editar'; end if;
  if v_kind <> 'shipping' then raise exception 'Pedido de balcao ou retirada nao tem envio.'; end if;
  update public.orders set
    fulfillment_status = case when fulfillment_status = 'out_for_delivery' then 'out_for_delivery' else 'shipped' end,
    shipped_at = coalesce(shipped_at, now()),
    shipping_provider = nullif(btrim(p_provider), ''),
    shipping_service = coalesce(nullif(btrim(p_service), ''), shipping_service),
    tracking_code = nullif(btrim(p_tracking), ''),
    tracking_url = nullif(btrim(p_tracking_url), ''),
    updated_at = now()
  where id = p_order and canceled_at is null
    and coalesce(fulfillment_status, 'pending') in ('pending','production','separating','ready','shipped','out_for_delivery');
  if not found then raise exception 'Pedido cancelado, entregue, finalizado ou inexistente'; end if;
end $function$;

-- Detalhe do pedido: mesma regra para Saiu/Entregue
create or replace function public.gestor_order_set_fulfillment(
  p_order uuid, p_status text, p_tracking text default null, p_tracking_url text default null, p_note text default null
) returns void
language plpgsql
as $function$
declare
  o public.orders;
  v_kind text;
  v_carrier boolean;
begin
  if p_status not in ('pending','production','separating','ready','shipped','out_for_delivery','delivered','completed') then
    raise exception 'Status inválido';
  end if;

  select * into o from public.orders where id = p_order;
  if not found or o.canceled_at is not null then
    raise exception 'Pedido não encontrado ou já cancelado';
  end if;

  if p_status in ('out_for_delivery', 'delivered', 'completed')
     and not public.gestor_expedicao_can_finalize(o.store_id) then
    raise exception 'Somente o dono e os administradores marcam Saiu para entrega ou Entregue.';
  end if;

  v_kind := public.gestor_order_kind(o.channel, o.shipping_provider, o.shipping_service, o.shipping_cost, o.free_shipping);
  v_carrier := coalesce(o.shipping_provider, '') ~* 'correios|jadlog|loggi|melhor|total express';

  if v_kind in ('counter', 'pickup') and p_status in ('production', 'shipped', 'out_for_delivery') then
    raise exception 'Pedido de balcão ou retirada não usa esta etapa.';
  end if;

  if v_kind = 'shipping' and v_carrier and p_status in ('out_for_delivery', 'delivered', 'completed') then
    raise exception 'Entrega por transportadora só é confirmada pelo rastreio.';
  end if;

  update public.orders set
    fulfillment_status = p_status,
    tracking_code = coalesce(nullif(trim(p_tracking), ''), tracking_code),
    tracking_url = coalesce(nullif(trim(p_tracking_url), ''), tracking_url),
    internal_note = coalesce(p_note, internal_note),
    shipped_at = case
      when p_status in ('shipped', 'out_for_delivery') then coalesce(shipped_at, now())
      when p_status in ('delivered', 'completed') and v_kind = 'shipping' then coalesce(shipped_at, now())
      else null end,
    delivered_at = case when p_status in ('delivered', 'completed') then coalesce(delivered_at, now()) else null end
  where id = p_order;
end $function$;

notify pgrst, 'reload schema';

commit;