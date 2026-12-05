-- Venda no PDV: frete desativado no canal nao passa na validacao do servidor
do $do$
declare
  d text;
  n text;
  v_old text := 'where so.store_id = p_store and so.active';
  v_new text := 'where so.store_id = p_store and so.active and not exists (select 1 from public.gestor_channel_shipping_off f where f.store_id = so.store_id and f.channel = v_ch and f.option_id = so.id)';
begin
  select pg_get_functiondef(
    'public.gestor_pdv_sale_sync(uuid,uuid,jsonb,numeric,numeric,jsonb,boolean,uuid,uuid,text,text,text,timestamp with time zone,text,boolean,text,text,integer)'::regprocedure
  ) into d;
  if position('gestor_channel_shipping_off' in d) > 0 then
    raise notice 'Ja aplicado.';
    return;
  end if;
  if position(v_old in d) = 0 then
    raise exception 'Trecho da funcao nao encontrado. Nada foi alterado.';
  end if;
  n := replace(d, v_old, v_new);
  execute n;
end
$do$;

notify pgrst, 'reload schema';

-- Conferencia (deve mostrar true)
select position('gestor_channel_shipping_off' in pg_get_functiondef(
  'public.gestor_pdv_sale_sync(uuid,uuid,jsonb,numeric,numeric,jsonb,boolean,uuid,uuid,text,text,text,timestamp with time zone,text,boolean,text,text,integer)'::regprocedure
)) > 0 as filtro_canal_ativo;