begin;

-- 1) Renomeia o deposito principal de cada loja para "Padrao" (so onde nao ha conflito de nome)
update erp.warehouses w
   set name = 'Padr' || chr(227) || 'o'
 where (w.is_ecommerce or lower(w.name) in ('estoque principal', 'padrao'))
   and w.name <> 'Padr' || chr(227) || 'o'
   and not exists (
     select 1 from erp.warehouses x
      where x.store_id = w.store_id and x.id <> w.id
        and lower(x.name) = 'padr' || chr(227) || 'o');

-- 2) Funcoes que criam o deposito inicial passam a usar "Padrao"
do $do$
declare
  r record; v_def text; v_new text;
  v_pad text := 'Padr' || chr(227) || 'o';
begin
  for r in
    select p.oid, n.nspname, p.proname
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'erp') and p.prokind = 'f'
       and (p.prosrc like '%Estoque Principal%'
            or p.prosrc like '%''Padrao''%'
            or (n.nspname = 'erp' and p.proname = 'ecommerce_warehouse'))
  loop
    v_def := pg_get_functiondef(r.oid);
    v_new := replace(v_def, 'Estoque Principal', v_pad);
    v_new := replace(v_new, 'estoque principal', lower(v_pad));
    v_new := replace(v_new, '''Padrao''', '''' || v_pad || '''');
    if r.nspname = 'erp' and r.proname = 'ecommerce_warehouse' then
      v_new := replace(v_new, '''E-commerce''', '''' || v_pad || '''');
    end if;
    if v_new <> v_def then
      execute v_new;
      raise notice 'Funcao atualizada: %.%', r.nspname, r.proname;
    end if;
  end loop;
end $do$;

commit;

notify pgrst, 'reload schema';

-- 3) Conferencia: cada loja deve ter o deposito "Padrao"
select w.store_id::text as loja, string_agg(w.name || case when w.is_ecommerce then ' (principal)' else '' end, ' | ' order by w.name) as depositos
  from erp.warehouses w group by w.store_id;