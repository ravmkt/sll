-- Boleto vencido cancela o pedido (remove a tolerancia de 3 dias)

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

create or replace function public.gestor_fin_charge_expire_stale()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'erp'
AS $function$
declare r record; o public.orders; n int := 0;
begin
  for r in
    select id, order_id, external_id from public.gestor_fin_charges
     where status in ('pending', 'overdue', 'failed') and due_at is not null
       and due_at < now() - interval '30 seconds'
     order by due_at for update skip locked limit 200
  loop
    update public.gestor_fin_charges
       set status = 'canceled',
           raw = coalesce(raw, '{}'::jsonb) || jsonb_build_object('gw_cancel_pending', r.external_id is not null),
           updated_at = now()
     where id = r.id;
    select * into o from public.orders where id = r.order_id for update;
    if o.id is not null and o.canceled_at is null and o.payment_status <> 'paid' then
      perform public.gestor_order_cancel(o.id, true, 'Cobrança Asaas expirada');
    end if;
    n := n + 1;
  end loop;
  return n;
end $function$;

notify pgrst, 'reload schema';

-- Conferencia (as 3 colunas devem ser true)
select
  pg_get_functiondef('public.gestor_fin_charge_apply(text,text,text,text,jsonb,text,timestamptz,numeric,numeric)'::regprocedure) !~* 'boleto' as webhook_ok,
  pg_get_functiondef('public.gestor_fin_charge_expire_stale()'::regprocedure) !~* 'boleto|days' as expiracao_ok,
  pg_get_functiondef('public.gestor_fin_charge_apply_expiration(uuid)'::regprocedure) ~* 'boleto_expiration_days' as vencimento_ok;