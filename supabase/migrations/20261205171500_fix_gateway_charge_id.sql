-- Corrige: order_payments.gateway_charge_id e uuid (FK para gestor_fin_charges.id).
-- Antes as funcoes gravavam o ID de texto do Asaas (pay_... / ins_...) e davam erro de tipo.
-- Agora gravam o UUID interno da cobranca. O ID do Asaas continua em gestor_fin_charges.external_id.

create or replace function public.gestor_fin_charge_attach(p_charge uuid, p_external_id text, p_external_url text, p_pix_payload text, p_raw jsonb DEFAULT NULL::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update public.gestor_fin_charges
     set external_id = p_external_id, external_url = p_external_url, pix_payload = p_pix_payload,
         raw = coalesce(raw, '{}'::jsonb) || coalesce(p_raw, '{}'::jsonb), updated_at = now()
   where id = p_charge and status = 'pending';
  update public.order_payments op set gateway_charge_id = p_charge
    from public.gestor_fin_charges c where c.id = p_charge and op.order_id = c.order_id;
end $function$;

create or replace function public.gestor_fin_charge_apply(p_provider text, p_event_id text, p_event_type text, p_external_id text, p_payload jsonb, p_status text, p_paid_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_fee numeric DEFAULT NULL::numeric, p_net numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'erp'
AS $function$
declare
  c public.gestor_fin_charges; o public.orders; v_ev uuid; v_err text; v_exp boolean;
begin
  if p_status is null or p_status not in ('pending','confirmed','received','overdue','refunded','canceled','failed') then
    raise exception 'Status inválido: %', coalesce(p_status, 'vazio');
  end if;

  select * into c from public.gestor_fin_charges
   where provider = p_provider and external_id = p_external_id for update;
  if not found then return jsonb_build_object('ok', false, 'ignored', 'charge_not_found'); end if;

  if p_event_id is not null and exists (
    select 1 from public.gestor_fin_charge_events e
     where e.provider = p_provider and e.event_id = p_event_id and e.processed_at is not null) then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;

  insert into public.gestor_fin_charge_events (store_id, charge_id, provider, event_id, event_type, external_id, payload)
  values (c.store_id, c.id, p_provider, p_event_id, p_event_type, p_external_id, p_payload)
  returning id into v_ev;

  select * into o from public.orders where id = c.order_id for update;
  v_exp := coalesce((c.raw->>'send_to_expedition')::boolean, false);

  if p_status in ('confirmed', 'received') then
    if c.status = 'received' then
      null; -- ja paga
    elsif o.id is null or o.canceled_at is not null then
      v_err := 'Pago após o cancelamento do pedido: estornar no Asaas ou reabrir o pedido.';
      update public.gestor_fin_charges set status = 'received', paid_at = coalesce(p_paid_at, now()), updated_at = now() where id = c.id;
    else
      update public.orders set
        payment_status = 'paid',
        paid_at = coalesce(p_paid_at, now()),
        status = case when v_exp then 'paid' else 'delivered' end,
        fulfillment_status = case when v_exp then 'pending' else 'completed' end,
        delivered_at = case when v_exp then null else now() end
       where id = o.id;
      update public.order_payments set
        received_at = coalesce(p_paid_at, now()),
        gateway_provider = p_provider, gateway_charge_id = c.id,
        fee_amount = coalesce(p_fee, fee_amount),
        net_amount = case when p_net is not null then p_net
                          when p_fee is not null then round(coalesce(gross_amount, charged_amount, amount) - p_fee, 2)
                          else net_amount end,
        fee_source = case when p_fee is not null or p_net is not null then 'gateway' else fee_source end
       where order_id = o.id;
      update public.gestor_fin_charges set
        status = 'received', paid_at = coalesce(p_paid_at, now()),
        fee_amount = coalesce(p_fee, fee_amount),
        net_amount = case when p_net is not null then p_net
                          when p_fee is not null then round(gross_amount - p_fee, 2) else net_amount end,
        fee_source = case when p_fee is not null or p_net is not null then 'gateway' else fee_source end,
        updated_at = now()
       where id = c.id;
    end if;

  elsif p_status in ('overdue', 'canceled') then
    if c.status <> 'received' then
      update public.gestor_fin_charges set status = 'canceled', updated_at = now() where id = c.id;
      if o.id is not null and o.canceled_at is null and o.payment_status <> 'paid' then
        perform public.gestor_order_cancel(o.id, true,
          case when p_status = 'overdue' then 'Cobrança Asaas expirada' else 'Cobrança Asaas cancelada' end);
      end if;
    end if;

  elsif p_status = 'refunded' then
    update public.gestor_fin_charges set status = 'refunded', updated_at = now() where id = c.id;
    if o.id is not null then
      begin
        update public.orders set payment_status = 'refunded' where id = o.id;
      exception when check_violation then null;
      end;
    end if;

  elsif p_status = 'failed' then
    if c.status = 'pending' then
      update public.gestor_fin_charges set status = 'failed', updated_at = now() where id = c.id;
    end if;
  end if;

  update public.gestor_fin_charge_events set processed_at = now(), error = v_err where id = v_ev;
  return jsonb_build_object('ok', true, 'order_id', c.order_id, 'warning', v_err);
end $function$;

notify pgrst, 'reload schema';

-- Conferencia: as duas devem dar true
select
  (select prosrc ilike '%gateway_charge_id = p_charge%' from pg_proc where proname = 'gestor_fin_charge_attach') as attach_ok,
  (select prosrc ilike '%gateway_charge_id = c.id%' from pg_proc where proname = 'gestor_fin_charge_apply') as apply_ok;