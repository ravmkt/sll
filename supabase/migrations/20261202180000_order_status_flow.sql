-- Fluxo de status dos pedidos: balcao / retirada / envio
create or replace function public.gestor_order_kind(
  p_channel text, p_provider text, p_service text, p_shipping_cost numeric, p_free boolean
) returns text
language sql
immutable
set search_path = public
as $fn$
  select case
    when coalesce(p_service, '') ~* 'retir' or coalesce(p_provider, '') ~* 'retir' then 'pickup'
    when coalesce(p_channel, '') ~* '^pdv(-|$)'
         and nullif(btrim(coalesce(p_provider, '')), '') is null
         and coalesce(p_shipping_cost, 0) = 0
         and not coalesce(p_free, false) then 'counter'
    else 'shipping'
  end
$fn$;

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