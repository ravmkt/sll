begin;

-- Helper temporario: troca 1 trecho exato numa funcao (aborta se nao achar exatamente 1 vez)
create or replace function pg_temp.sll_patch(p_fn text, p_old text, p_new text, p_marker text)
returns text language plpgsql as $f$
declare d text; cnt int;
begin
  select pg_get_functiondef(p.oid) into d
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = p_fn limit 1;
  if d is null then raise exception 'Funcao % nao encontrada', p_fn; end if;
  if position(p_marker in d) > 0 then return p_fn || ': ja aplicado'; end if;
  cnt := (length(d) - length(replace(d, p_old, ''))) / length(p_old);
  if cnt <> 1 then
    raise exception 'Funcao %: trecho encontrado % vez(es), esperado 1. Nada foi alterado.', p_fn, cnt;
  end if;
  execute replace(d, p_old, p_new);
  return p_fn || ': aplicado';
end $f$;

-- 1) Venda pendente: o registro em order_payments grava 'transfer' para boleto
--    (orders.payment_method e gestor_fin_charges.method continuam 'boleto')
select pg_temp.sll_patch(
  'gestor_pdv_sale_pending',
  $a$values (p_store, v_oid, p_method, v_total, v_n,$a$,
  $a$values (p_store, v_oid, case when p_method = 'boleto' then 'transfer' else p_method end, v_total, v_n,$a$,
  $a$then 'transfer' else p_method end$a$);

-- 2) Webhook: boleto vencido continua pagavel. So marca 'overdue'; o cancelamento fica
--    para a expiracao (apos a tolerancia). Pix e cartao seguem como antes.
select pg_temp.sll_patch(
  'gestor_fin_charge_apply',
  $a$elsif p_status in ('overdue', 'canceled') then$a$,
  $a$elsif p_status = 'overdue' and c.method = 'boleto' then
    if c.status = 'pending' then
      update public.gestor_fin_charges set status = 'overdue', updated_at = now() where id = c.id;
    end if;
  elsif p_status in ('overdue', 'canceled') then$a$,
  $a$c.method = 'boleto' then$a$);

-- 3) Expiracao: boleto so cancela 3 dias depois do vencimento (demais: 30 segundos como hoje)
select pg_temp.sll_patch(
  'gestor_fin_charge_expire_stale',
  $a$and due_at < now() - interval '30 seconds'$a$,
  $a$and due_at < now() - (case when method = 'boleto' then interval '3 days' else interval '30 seconds' end)$a$,
  $a$interval '3 days'$a$);

commit;

notify pgrst, 'reload schema';

-- Conferencia: as 3 colunas devem ser true
select
  position($a$then 'transfer' else p_method end$a$ in pg_get_functiondef('public.gestor_pdv_sale_pending'::regproc)) > 0 as pendente_ok,
  position($a$c.method = 'boleto' then$a$ in pg_get_functiondef('public.gestor_fin_charge_apply'::regproc)) > 0 as webhook_ok,
  position($a$interval '3 days'$a$ in pg_get_functiondef('public.gestor_fin_charge_expire_stale'::regproc)) > 0 as expiracao_ok;