-- Formas de pagamento: meio Boleto + gateways alinhados (idempotente, com travas)
begin;

do $do$
declare r record; d text; n text;
begin
  -- 1) CHECKs de meios (methods e platform_map) e de provedores (gateways)
  for r in
    select c.conrelid::regclass as tbl, c.conname
      from pg_constraint c
     where c.contype = 'c'
       and c.conrelid in ('public.gestor_fin_methods'::regclass, 'public.gestor_fin_platform_map'::regclass)
       and pg_get_constraintdef(c.oid) like '%receivable%'
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;

  for r in
    select c.conname
      from pg_constraint c
     where c.contype = 'c'
       and c.conrelid = 'public.gestor_fin_gateways'::regclass
       and pg_get_constraintdef(c.oid) like '%pagarme%'
  loop
    execute format('alter table public.gestor_fin_gateways drop constraint %I', r.conname);
  end loop;

  alter table public.gestor_fin_methods
    add constraint gestor_fin_methods_method_check
    check (method = any (array['cash','pix','debit','credit','transfer','receivable','boleto']));

  alter table public.gestor_fin_platform_map
    add constraint gestor_fin_platform_map_method_check
    check (method = any (array['cash','pix','debit','credit','transfer','receivable','boleto']));

  alter table public.gestor_fin_gateways
    add constraint gestor_fin_gateways_provider_check
    check (provider = any (array['pagarme','mercadopago','asaas','stripe','vindi','pagseguro','paypal']));

  -- 2) gestor_fin_get: inclui boleto na lista de meios
  d := pg_get_functiondef('public.gestor_fin_get(uuid,text)'::regprocedure);
  if position('(''boleto'',1,7)' in d) = 0 then
    n := replace(d, '(''receivable'',30,6)', '(''receivable'',30,6),(''boleto'',1,7)');
    if n = d then raise exception 'Trecho nao encontrado em gestor_fin_get'; end if;
    execute n;
  end if;

  -- 3) gestor_fin_save: boleto nos meios e vinculos; novos gateways
  d := pg_get_functiondef('public.gestor_fin_save(uuid,jsonb,text)'::regprocedure);
  n := d;
  if position('''receivable'',''boleto''' in n) = 0 then
    n := replace(n, '''cash'',''pix'',''debit'',''credit'',''transfer'',''receivable''',
                    '''cash'',''pix'',''debit'',''credit'',''transfer'',''receivable'',''boleto''');
    if position('''receivable'',''boleto''' in n) = 0 then raise exception 'Lista de meios nao encontrada em gestor_fin_save'; end if;
  end if;
  if position('''vindi''' in n) = 0 then
    n := replace(n, '''pagarme'',''mercadopago'',''asaas'',''stripe''',
                    '''pagarme'',''mercadopago'',''asaas'',''stripe'',''vindi'',''pagseguro'',''paypal''');
    if position('''vindi''' in n) = 0 then raise exception 'Lista de gateways nao encontrada em gestor_fin_save'; end if;
  end if;
  if n <> d then execute n; end if;
end
$do$;

commit;

-- Conferencia: as 3 constraints novas e as 2 funcoes com os novos valores
select conrelid::regclass as tabela, conname, pg_get_constraintdef(oid) as regra
from pg_constraint
where conname in ('gestor_fin_methods_method_check','gestor_fin_platform_map_method_check','gestor_fin_gateways_provider_check');

select proname,
       prosrc like '%boleto%'  as tem_boleto,
       prosrc like '%vindi%'   as tem_vindi
from pg_proc
where pronamespace = 'public'::regnamespace and proname in ('gestor_fin_get','gestor_fin_save');

notify pgrst, 'reload schema';