begin;

-- Regra unica de transicao (por tipo de pedido). Mesmo conceito de gestor_order_kind.
create or replace function public.gestor_expedicao_can_move(p_kind text, p_provider text, p_from text, p_to text)
returns boolean
language sql
immutable
set search_path = public
as $fn$
  select case p_to
    when 'pending'          then p_from in ('production', 'separating')
    when 'production'       then p_kind = 'shipping' and p_from = 'pending'
    when 'separating'       then p_from in ('pending', 'ready') or (p_kind = 'shipping' and p_from = 'production')
    when 'ready'            then p_kind = 'shipping' and p_from = 'separating'
    when 'out_for_delivery' then p_kind = 'shipping' and p_from = 'shipped'
                                 and coalesce(p_provider, '') !~* 'correios|jadlog|loggi|melhor|total express'
    when 'delivered'        then (p_kind in ('counter', 'pickup') and p_from in ('separating', 'ready'))
                                 or (p_kind = 'shipping' and p_from in ('shipped', 'out_for_delivery')
                                     and coalesce(p_provider, '') !~* 'correios|jadlog|loggi|melhor|total express')
    else false
  end
$fn$;

-- LIST: novas etapas + tipo do pedido + flag de rastreio automatico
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

-- ADVANCE: transicoes por tipo; pedidos que nao podem ir para a etapa sao ignorados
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
  for r in select id, store_id from public.orders where id = any(p_orders) loop
    if not public.gestor_can_write(r.store_id) then raise exception 'Sem permissao para editar'; end if;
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

-- DISPATCH: so pedidos de envio; nao rebaixa "saiu para entrega"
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
  if not public.gestor_can_write(v_store) then raise exception 'Sem permissao para editar'; end if;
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

-- VENDA DO PDV: balcao e retirada nascem em Separacao (nao mais finalizados)
create or replace function public.gestor_pdv_sale_sync(p_store uuid, p_customer uuid, p_items jsonb, p_discount numeric, p_shipping numeric, p_payments jsonb, p_send_to_expedition boolean DEFAULT false, p_seller uuid DEFAULT NULL::uuid, p_warehouse uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text, p_idem text DEFAULT NULL::text, p_channel text DEFAULT 'pdv'::text, p_sold_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_offline_ref text DEFAULT NULL::text, p_free_shipping boolean DEFAULT false, p_shipping_provider text DEFAULT NULL::text, p_shipping_service text DEFAULT NULL::text, p_shipping_service_id integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'erp'
AS $function$
declare
  v_ch text := coalesce(nullif(btrim(p_channel), ''), 'pdv');
  v_at timestamptz := coalesce(p_sold_at, now());
  v_res jsonb; v_oid uuid; v_sess uuid; v_neg boolean := false;
  v_set public.gestor_pdv_settings%rowtype;
  v_sub numeric; v_disc numeric; v_over text := null;
  v_free boolean := coalesce(p_free_shipping, false);
  v_exp boolean;
  v_kind text;
  v_prov text := nullif(btrim(coalesce(p_shipping_provider, '')), '');
  v_serv text := nullif(btrim(coalesce(p_shipping_service, '')), '');
begin
  if not public.gestor_can(p_store, 'pedidos', 'editar') then
    raise exception 'Sem permissão para vender nesta loja';
  end if;
  if p_sold_at is not null and (p_sold_at > now() + interval '5 minutes' or p_sold_at < now() - interval '4 days') then
    raise exception 'Data da venda fora do período permitido (máximo de 3 dias offline)';
  end if;

  if v_free then p_shipping := 0; end if;

  -- tipo do pedido: counter (balcao), pickup (retirada) ou shipping (envio)
  v_kind := public.gestor_order_kind(v_ch, v_prov, v_serv, coalesce(p_shipping, 0), v_free);
  v_exp := coalesce(p_send_to_expedition, false) or v_free or coalesce(p_shipping, 0) > 0
           or v_prov is not null or v_kind = 'pickup';

  if not public.gestor_pdv_is_manager(p_store) and exists (
    select 1 from public.store_members m
     where m.store_id = p_store and m.user_id = auth.uid()
       and m.role = 'vendedor' and coalesce(m.active, true)
  ) then
    p_seller := auth.uid();
  end if;

  if not public.gestor_pdv_is_manager(p_store) then
    select * into v_set from public.gestor_pdv_settings where store_id = p_store;
    v_set := public.gestor_pdv_apply_seller_rules(v_set, p_store, auth.uid());
    select coalesce(sum((x->>'qty')::numeric * (x->>'unit_price')::numeric), 0),
           coalesce(sum(coalesce((x->>'discount')::numeric, 0)), 0)
      into v_sub, v_disc
      from jsonb_array_elements(p_items) x;
    v_disc := round(v_disc + coalesce(p_discount, 0), 2);
    if v_disc > 0 then
      if not coalesce(v_set.discount_enabled, false) then
        v_over := 'Desconto não liberado para esta loja.';
      elsif v_set.discount_max_pct is not null and v_disc > round(v_sub * v_set.discount_max_pct / 100, 2) then
        v_over := 'Desconto acima do limite de ' || v_set.discount_max_pct || '%.';
      elsif v_set.discount_max_value is not null and v_disc > v_set.discount_max_value then
        v_over := 'Desconto acima do limite de R$ ' || v_set.discount_max_value || '.';
      end if;
    end if;
    if v_over is null and v_free and not coalesce(v_set.free_shipping_allowed, false) then
      v_over := 'Frete grátis não liberado para este vendedor.';
    end if;
    if v_over is null and coalesce(p_shipping, 0) > 0 then
      if not coalesce(v_set.shipping_enabled, false) then
        v_over := 'Frete não liberado para esta loja.';
      elsif coalesce(v_set.shipping_mode, 'options') = 'options'
        and not exists (
          select 1 from jsonb_array_elements(coalesce(v_set.shipping_options, '[]'::jsonb)) o
          where round((o->>'value')::numeric, 2) = round(p_shipping, 2))
        and not exists (
          select 1 from public.gestor_pdv_freight_quotes q
          where q.store_id = p_store and q.user_id = auth.uid()
            and q.expires_at > now() and q.price = round(p_shipping, 2))
        and not exists (
          select 1 from public.gestor_shipping_options so
          where so.store_id = p_store and so.active
            and (round(so.amount, 2) = round(p_shipping, 2)
              or (so.promo_amount is not null
                  and round(so.promo_amount, 2) = round(p_shipping, 2)
                  and (so.promo_starts_at is null or so.promo_starts_at <= now())
                  and (so.promo_ends_at   is null or so.promo_ends_at   >= now())))) then
        v_over := 'Frete diferente das opções cadastradas pelo gestor.';
      end if;
    end if;
    if not coalesce(v_set.note_enabled, true) then p_note := null; end if;
    if v_over is not null and p_offline_ref is null then
      raise exception '%', v_over;
    end if;
  end if;

  perform set_config('sll.pdv_allow_negative', case when p_offline_ref is not null then '1' else '0' end, true);

  v_res := public.gestor_pdv_sale(
    p_store, p_customer, p_items, p_discount, p_shipping, p_payments, v_exp,
    p_seller, p_warehouse, p_note, p_idem, v_ch);

  perform set_config('sll.pdv_allow_negative', '0', true);

  if coalesce((v_res->>'duplicate')::boolean, false) then return v_res; end if;

  v_oid := (v_res->>'order_id')::uuid;

  select exists (select 1 from erp.stock_movements m where m.order_id = v_oid and coalesce(m.balance_after, 0) < 0)
    into v_neg;

  select s.id into v_sess from public.gestor_cash_sessions s
   where s.store_id = p_store and s.channel = v_ch and s.opened_by = auth.uid()
     and s.opened_at <= v_at and (s.closed_at is null or s.closed_at >= v_at)
   order by s.opened_at desc limit 1;

  update public.orders set
    created_at   = v_at,
    paid_at      = case when paid_at is not null then v_at else paid_at end,
    delivered_at = null,
    status       = case when v_exp then (case when payment_status = 'paid' then 'paid' else 'pending' end) else status end,
    fulfillment_status = case when v_kind = 'shipping' then 'pending' else 'separating' end,
    shipping_provider  = coalesce(v_prov, shipping_provider),
    shipping_service   = coalesce(v_serv, shipping_service),
    shipping_service_id = coalesce(p_shipping_service_id, shipping_service_id),
    cash_session_id = v_sess,
    offline_ref  = p_offline_ref,
    stock_review = v_neg,
    free_shipping = v_free,
    internal_note = nullif(trim(coalesce(internal_note || E'\n', '')
      || case when v_neg then 'Venda offline com saldo insuficiente: revisar estoque.' else '' end
      || case when v_neg and v_over is not null then E'\n' else '' end
      || case when v_over is not null then 'Venda offline fora das regras do PDV: ' || v_over else '' end), '')
  where id = v_oid;

  return v_res || jsonb_build_object('stock_review', v_neg, 'cash_session_id', v_sess, 'free_shipping', v_free, 'kind', v_kind);
end $function$;

grant execute on function public.gestor_pdv_sale_sync(uuid, uuid, jsonb, numeric, numeric, jsonb, boolean, uuid, uuid, text, text, text, timestamptz, text, boolean, text, text, integer) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;