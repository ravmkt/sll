-- Pix: tolerancia de 5 min + pagamento tardio reabre o pedido (ou deixa alerta)

create or replace function public.gestor_fin_charge_expire_stale()
 returns integer
 language plpgsql
 security definer
 set search_path to 'public', 'erp'
as $function$
declare r record; o public.orders; n int := 0;
begin
  for r in
    select id, order_id, external_id from public.gestor_fin_charges
     where status in ('pending', 'overdue', 'failed') and due_at is not null
       and due_at < now() - (case when method = 'pix' then interval '5 minutes' else interval '30 seconds' end)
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

create or replace function public.gestor_fin_charge_apply(p_provider text, p_event_id text, p_event_type text, p_external_id text, p_payload jsonb, p_status text, p_paid_at timestamp with time zone default null::timestamp with time zone, p_fee numeric default null::numeric, p_net numeric default null::numeric)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'erp'
as $function$
declare
  c public.gestor_fin_charges; o public.orders; v_ev uuid; v_err text; v_exp boolean;
  v_reop boolean := false;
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
    else
      -- pagamento tardio: tenta reabrir o pedido cancelado
      if o.id is not null and o.canceled_at is not null then
        begin
          perform public.gestor_order_reopen(o.id, 'Pagamento recebido após o cancelamento (tolerância Pix)');
          v_reop := true;
        exception when others then
          v_err := 'ALERTA: pago após o cancelamento e o pedido não pôde ser reaberto (' || sqlerrm || '). Reabra manualmente ou estorne no Asaas.';
        end;
      end if;

      if o.id is null or (o.canceled_at is not null and not v_reop) then
        if v_err is null then
          v_err := 'ALERTA: pago após o cancelamento e o pedido não existe mais. Estorne no Asaas.';
        end if;
        update public.gestor_fin_charges set
          status = 'received', paid_at = coalesce(p_paid_at, now()),
          raw = coalesce(raw, '{}'::jsonb) || jsonb_build_object('late_payment_alert', true, 'late_payment_msg', v_err),
          updated_at = now()
         where id = c.id;
        if o.id is not null then
          update public.orders set internal_note = nullif(trim(coalesce(internal_note || E'\n', '') || v_err), '')
           where id = o.id;
        end if;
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
          raw = case when v_reop then coalesce(raw, '{}'::jsonb) || jsonb_build_object('late_payment_reopened', true) else raw end,
          updated_at = now()
         where id = c.id;
      end if;
    end if;

  elsif p_status in ('overdue', 'canceled') then
    if c.status <> 'received' then
      if p_status = 'overdue' and c.method = 'pix' and c.due_at is not null
         and c.due_at > now() - interval '5 minutes' then
        null; -- tolerancia: o job de expiracao cancela depois dos 5 min
      else
        update public.gestor_fin_charges set status = 'canceled', updated_at = now() where id = c.id;
        if o.id is not null and o.canceled_at is null and o.payment_status <> 'paid' then
          perform public.gestor_order_cancel(o.id, true,
            case when p_status = 'overdue' then 'Cobrança Asaas expirada' else 'Cobrança Asaas cancelada' end);
        end if;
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
  return jsonb_build_object('ok', true, 'order_id', c.order_id, 'reopened', v_reop, 'warning', v_err);
end $function$;

notify pgrst, 'reload schema';