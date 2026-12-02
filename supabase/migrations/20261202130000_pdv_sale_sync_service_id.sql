-- A+B: grava orders.shipping_service_id na venda do PDV (RPC com novo parametro)
drop function if exists public.gestor_pdv_sale_sync(uuid, uuid, jsonb, numeric, numeric, jsonb, boolean, uuid, uuid, text, text, text, timestamptz, text, boolean, text, text);
drop function if exists public.gestor_pdv_sale_sync(uuid, uuid, jsonb, numeric, numeric, jsonb, boolean, uuid, uuid, text, text, text, timestamptz, text, boolean);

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
  v_prov text := nullif(btrim(coalesce(p_shipping_provider, '')), '');
  v_serv text := nullif(btrim(coalesce(p_shipping_service, '')), '');
begin
  if not public.gestor_can(p_store, 'pedidos', 'editar') then
    raise exception 'Sem permissão para vender nesta loja';
  end if;
  if p_sold_at is not null and (p_sold_at > now() + interval '5 minutes' or p_sold_at < now() - interval '4 days') then
    raise exception 'Data da venda fora do período permitido (máximo de 3 dias offline)';
  end if;
  -- frete gratis: o cliente nao paga frete, a loja absorve
  if v_free then p_shipping := 0; end if;
  -- qualquer venda com frete (pago, gratis ou retirada) vai para a expedicao
  v_exp := coalesce(p_send_to_expedition, false) or v_free or coalesce(p_shipping, 0) > 0 or v_prov is not null;
  -- vendedor sempre vende em nome dele
  if not public.gestor_pdv_is_manager(p_store) and exists (
    select 1 from public.store_members m
     where m.store_id = p_store and m.user_id = auth.uid()
       and m.role = 'vendedor' and coalesce(m.active, true)
  ) then
    p_seller := auth.uid();
  end if;
  -- regras do PDV definidas pelo gestor (o gestor nao tem limite)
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
    -- online: bloqueia. Offline: entra marcada para revisao.
    if v_over is not null and p_offline_ref is null then
      raise exception '%', v_over;
    end if;
  end if;
  -- saldo negativo so passa quando a venda veio da fila offline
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
    delivered_at = case when v_exp then null when delivered_at is not null then v_at else delivered_at end,
    status       = case when v_exp then (case when payment_status = 'paid' then 'paid' else 'pending' end) else status end,
    fulfillment_status = case when v_exp then 'pending' else 'completed' end,
    shipping_provider  = case when v_exp then v_prov else shipping_provider end,
    shipping_service   = case when v_exp then v_serv else shipping_service end,
    shipping_service_id = case when v_exp then p_shipping_service_id else shipping_service_id end,
    cash_session_id = v_sess,
    offline_ref  = p_offline_ref,
    stock_review = v_neg,
    free_shipping = v_free,
    internal_note = nullif(trim(coalesce(internal_note || E'\n', '')
      || case when v_neg then 'Venda offline com saldo insuficiente: revisar estoque.' else '' end
      || case when v_neg and v_over is not null then E'\n' else '' end
      || case when v_over is not null then 'Venda offline fora das regras do PDV: ' || v_over else '' end), '')
  where id = v_oid;
  return v_res || jsonb_build_object('stock_review', v_neg, 'cash_session_id', v_sess, 'free_shipping', v_free);
end $function$;

grant execute on function public.gestor_pdv_sale_sync(uuid, uuid, jsonb, numeric, numeric, jsonb, boolean, uuid, uuid, text, text, text, timestamptz, text, boolean, text, text, integer) to authenticated, service_role;
notify pgrst, 'reload schema';