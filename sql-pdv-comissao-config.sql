-- 1) Configurações da loja (nulo = lojista ainda não definiu)
alter table public.gestor_pdv_settings
  add column if not exists seller_report_visible boolean not null default false,
  add column if not exists commission_base text,
  add column if not exists commission_on_cancel text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'gestor_pdv_settings_commission_base_chk') then
    alter table public.gestor_pdv_settings
      add constraint gestor_pdv_settings_commission_base_chk
      check (commission_base is null or commission_base in ('items', 'items_net', 'order_total'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'gestor_pdv_settings_commission_cancel_chk') then
    alter table public.gestor_pdv_settings
      add constraint gestor_pdv_settings_commission_cancel_chk
      check (commission_on_cancel is null or commission_on_cancel in ('reverse', 'keep'));
  end if;
end $$;

comment on column public.gestor_pdv_settings.commission_base is
  'items = soma dos itens (antes do desconto) | items_net = itens menos desconto, sem frete | order_total = total do pedido com frete';
comment on column public.gestor_pdv_settings.commission_on_cancel is
  'reverse = venda cancelada não gera comissão | keep = mantém a comissão';

-- 2) Ler a configuração (gestor e vendedor da loja)
create or replace function public.gestor_pdv_commission_cfg_get(p_store uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $f$
declare
  v public.gestor_pdv_settings%rowtype;
  v_mgr boolean := public.gestor_pdv_is_manager(p_store);
begin
  if not v_mgr and not exists (
    select 1 from public.store_members m
     where m.store_id = p_store and m.user_id = auth.uid() and coalesce(m.active, true)
  ) then
    raise exception 'Sem acesso a esta loja';
  end if;

  select * into v from public.gestor_pdv_settings where store_id = p_store;

  return jsonb_build_object(
    'manager', v_mgr,
    'seller_report_visible', coalesce(v.seller_report_visible, false),
    'commission_base', v.commission_base,
    'commission_on_cancel', v.commission_on_cancel,
    'configured', (v.commission_base is not null and v.commission_on_cancel is not null)
  );
end
$f$;

-- 3) Gravar a configuração (só gestor)
create or replace function public.gestor_pdv_commission_cfg_set(
  p_store uuid,
  p_seller_report_visible boolean,
  p_commission_base text,
  p_commission_on_cancel text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $f$
begin
  if not public.gestor_pdv_is_manager(p_store) then
    raise exception 'Somente o gestor pode alterar estas regras';
  end if;
  if p_commission_base is not null and p_commission_base not in ('items', 'items_net', 'order_total') then
    raise exception 'Base de comissão inválida';
  end if;
  if p_commission_on_cancel is not null and p_commission_on_cancel not in ('reverse', 'keep') then
    raise exception 'Regra de cancelamento inválida';
  end if;

  update public.gestor_pdv_settings
     set seller_report_visible = coalesce(p_seller_report_visible, false),
         commission_base = p_commission_base,
         commission_on_cancel = p_commission_on_cancel
   where store_id = p_store;

  if not found then
    insert into public.gestor_pdv_settings (store_id, seller_report_visible, commission_base, commission_on_cancel)
    values (p_store, coalesce(p_seller_report_visible, false), p_commission_base, p_commission_on_cancel);
  end if;

  return public.gestor_pdv_commission_cfg_get(p_store);
end
$f$;

grant execute on function public.gestor_pdv_commission_cfg_get(uuid) to authenticated;
grant execute on function public.gestor_pdv_commission_cfg_set(uuid, boolean, text, text) to authenticated;

-- 4) Venda no PDV sempre grava o vendedor quando quem vende é vendedor
create or replace function public.gestor_pdv_sale_sync(p_store uuid, p_customer uuid, p_items jsonb, p_discount numeric, p_shipping numeric, p_payments jsonb, p_send_to_expedition boolean DEFAULT false, p_seller uuid DEFAULT NULL::uuid, p_warehouse uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text, p_idem text DEFAULT NULL::text, p_channel text DEFAULT 'pdv'::text, p_sold_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_offline_ref text DEFAULT NULL::text)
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
begin
  if not public.gestor_can(p_store, 'pedidos', 'editar') then
    raise exception 'Sem permissão para vender nesta loja';
  end if;
  if p_sold_at is not null and (p_sold_at > now() + interval '5 minutes' or p_sold_at < now() - interval '4 days') then
    raise exception 'Data da venda fora do período permitido (máximo de 3 dias offline)';
  end if;

  -- vendedor sempre vende em nome dele (não dá para atribuir a outra pessoa)
  if not public.gestor_pdv_is_manager(p_store) and exists (
    select 1 from public.store_members m
     where m.store_id = p_store and m.user_id = auth.uid()
       and m.role = 'vendedor' and coalesce(m.active, true)
  ) then
    p_seller := auth.uid();
  end if;

  -- regras do PDV definidas pelo gestor (o gestor não tem limite)
  if not public.gestor_pdv_is_manager(p_store) then
    select * into v_set from public.gestor_pdv_settings where store_id = p_store;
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

    if v_over is null and coalesce(p_shipping, 0) > 0 then
      if not coalesce(v_set.shipping_enabled, false) then
        v_over := 'Frete não liberado para esta loja.';
      elsif coalesce(v_set.shipping_mode, 'options') = 'options'
        and not exists (
          select 1 from jsonb_array_elements(coalesce(v_set.shipping_options, '[]'::jsonb)) o
          where round((o->>'value')::numeric, 2) = round(p_shipping, 2)) then
        v_over := 'Frete diferente das opções cadastradas pelo gestor.';
      end if;
    end if;

    if not coalesce(v_set.note_enabled, true) then p_note := null; end if;

    -- online: bloqueia. Offline: a venda já foi feita no balcão, então entra marcada para revisão.
    if v_over is not null and p_offline_ref is null then
      raise exception '%', v_over;
    end if;
  end if;

  -- saldo negativo so passa quando a venda veio da fila offline
  perform set_config('sll.pdv_allow_negative', case when p_offline_ref is not null then '1' else '0' end, true);

  v_res := public.gestor_pdv_sale(
    p_store, p_customer, p_items, p_discount, p_shipping, p_payments, p_send_to_expedition,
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
    delivered_at = case when delivered_at is not null then v_at else delivered_at end,
    cash_session_id = v_sess,
    offline_ref  = p_offline_ref,
    stock_review = v_neg,
    internal_note = nullif(trim(coalesce(internal_note || E'\n', '')
      || case when v_neg then 'Venda offline com saldo insuficiente: revisar estoque.' else '' end
      || case when v_neg and v_over is not null then E'\n' else '' end
      || case when v_over is not null then 'Venda offline fora das regras do PDV: ' || v_over else '' end), '')
  where id = v_oid;

  return v_res || jsonb_build_object('stock_review', v_neg, 'cash_session_id', v_sess);
end $function$;
