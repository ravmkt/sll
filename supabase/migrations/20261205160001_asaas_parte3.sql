begin;

-- Funcoes sensiveis: so service_role (Edge Functions)
revoke all on function public.gestor_fin_charge_apply(text, text, text, text, jsonb, text, timestamptz, numeric, numeric) from public, anon, authenticated;
grant execute on function public.gestor_fin_charge_apply(text, text, text, text, jsonb, text, timestamptz, numeric, numeric) to service_role;
revoke all on function public.gestor_fin_charge_attach(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.gestor_fin_charge_attach(uuid, text, text, text, jsonb) to service_role;
revoke all on function public.gestor_fin_secret_get(uuid, text) from public, anon, authenticated;
grant execute on function public.gestor_fin_secret_get(uuid, text) to service_role;

-- Checadores de permissao (usados pela Edge Function com o JWT do usuario)
create or replace function public.gestor_fin_can_sell(p_store uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.gestor_can(p_store, 'pedidos', 'editar');
$$;
create or replace function public.gestor_fin_can_admin(p_store uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.gestor_pdv_is_manager(p_store);
$$;
grant execute on function public.gestor_fin_can_sell(uuid) to authenticated;
grant execute on function public.gestor_fin_can_admin(uuid) to authenticated;

-- Token do webhook por loja (Vault). So service_role.
create or replace function public.gestor_fin_webhook_token_ensure(p_store uuid)
returns text language plpgsql security definer set search_path to 'public', 'vault' as $$
declare v_name text := 'fin_asaas_webhook_' || p_store::text; v_tok text;
begin
  if not exists (select 1 from vault.secrets where name = v_name) then
    perform vault.create_secret(
      replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
      v_name, 'Token do webhook Asaas (por loja)');
  end if;
  select decrypted_secret::text into v_tok from vault.decrypted_secrets where name = v_name;
  return v_tok;
end $$;

create or replace function public.gestor_fin_webhook_token_check(p_store uuid, p_token text)
returns boolean language sql stable security definer set search_path to 'public', 'vault' as $$
  select coalesce(p_token, '') <> '' and exists (
    select 1 from vault.decrypted_secrets
     where name = 'fin_asaas_webhook_' || p_store::text and decrypted_secret = p_token);
$$;

revoke all on function public.gestor_fin_webhook_token_ensure(uuid) from public, anon, authenticated;
revoke all on function public.gestor_fin_webhook_token_check(uuid, text) from public, anon, authenticated;
grant execute on function public.gestor_fin_webhook_token_ensure(uuid) to service_role;
grant execute on function public.gestor_fin_webhook_token_check(uuid, text) to service_role;

-- View financeira: taxa real (fee_amount) quando existir; senao estimada
create or replace view public.gestor_order_financials as
SELECT o.id AS order_id,
    o.store_id,
    o.number,
    o.channel,
    o.created_at,
    o.paid_at,
    o.canceled_at,
    o.payment_status,
    o.subtotal,
    o.discount,
    o.shipping_cost,
    o.total AS base_total,
    COALESCE(o.interest_total, 0::numeric) AS interest_total,
    round(COALESCE(o.total, 0::numeric) + COALESCE(o.interest_total, 0::numeric), 2) AS paid_total,
    COALESCE(p.fee_total, 0::numeric) AS fee_total,
    round(COALESCE(o.total, 0::numeric) + COALESCE(o.interest_total, 0::numeric) - COALESCE(p.fee_total, 0::numeric), 2) AS net_received,
    COALESCE(i.cogs, 0::numeric) AS cogs,
    COALESCE(i.items_missing_cost, 0::bigint) AS items_missing_cost,
    round(COALESCE(o.total, 0::numeric) + COALESCE(o.interest_total, 0::numeric) - COALESCE(i.cogs, 0::numeric), 2) AS gross_profit,
    round(COALESCE(o.total, 0::numeric) + COALESCE(o.interest_total, 0::numeric) - COALESCE(i.cogs, 0::numeric) - COALESCE(p.fee_total, 0::numeric), 2) AS net_profit_partial
   FROM orders o
     LEFT JOIN LATERAL ( SELECT round(sum(COALESCE(x.fee_amount, COALESCE(x.charged_amount, x.amount, 0::numeric) * COALESCE(x.fee_pct, 0::numeric) / 100::numeric)), 2) AS fee_total
           FROM order_payments x
          WHERE x.order_id = o.id) p ON true
     LEFT JOIN LATERAL ( SELECT round(sum(COALESCE(t.qty, 0)::numeric * COALESCE(t.cost_price, 0::numeric)), 2) AS cogs,
            count(*) FILTER (WHERE t.cost_price IS NULL) AS items_missing_cost
           FROM order_items t
          WHERE t.order_id = o.id) i ON true;

commit;

-- Conferencia: quem pode executar as funcoes sensiveis (esperado: so service_role/postgres)
select p.proname,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_executa,
       has_function_privilege('service_role',  p.oid, 'execute') as service_role_executa
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('gestor_fin_charge_apply','gestor_fin_charge_attach','gestor_fin_secret_get',
                    'gestor_fin_webhook_token_ensure','gestor_fin_webhook_token_check')
order by 1;

notify pgrst, 'reload schema';