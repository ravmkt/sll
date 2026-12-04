begin;

-- 0) Trava: todas as tabelas abaixo precisam ter store_id e channel
do $$
declare t text; v_missing text := '';
begin
  foreach t in array array[
    'public.orders','public.gestor_cash_sessions','erp.stock_movements','public.gestor_nf_notas','public.gestor_seller_channels',
    'erp.category_mappings','erp.channel_availability_rules','erp.channel_stock_rules','erp.product_channels',
    'public.gestor_channel_status_map','public.gestor_fin_card_fees','public.gestor_fin_methods','public.gestor_fin_settings'
  ] loop
    if (select count(*) from information_schema.columns c
         where c.table_schema = split_part(t, '.', 1) and c.table_name = split_part(t, '.', 2)
           and c.column_name in ('store_id', 'channel')) <> 2 then
      v_missing := v_missing || t || ' ';
    end if;
  end loop;
  if v_missing <> '' then raise exception 'Tabelas sem store_id/channel: %', v_missing; end if;
end $$;

-- 1) Verificacao: diz se pode excluir e o que seria apagado junto
create or replace function public.gestor_channel_delete_check(p_store uuid, p_channel text)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'public', 'erp'
as $function$
declare
  v_hist text[] := array['public.orders','public.gestor_cash_sessions','erp.stock_movements','public.gestor_nf_notas','public.gestor_seller_channels'];
  v_cfg text[] := array['erp.category_mappings','erp.channel_availability_rules','erp.channel_stock_rules','erp.product_channels',
                        'public.gestor_channel_status_map','public.gestor_fin_card_fees','public.gestor_fin_methods','public.gestor_fin_settings'];
  v_lbl jsonb := jsonb_build_object(
    'public.orders', 'pedido(s)',
    'public.gestor_cash_sessions', 'sessão(ões) de caixa',
    'erp.stock_movements', 'movimentação(ões) de estoque',
    'public.gestor_nf_notas', 'nota(s) fiscal(is)',
    'public.gestor_seller_channels', 'vendedor(es) restrito(s) a este canal');
  t text; v_n bigint; v_reasons jsonb := '[]'::jsonb; v_cfgc jsonb := '{}'::jsonb; v_inh text;
begin
  if not public.gestor_fin_can(p_store, 'editar') then
    raise exception 'Sem permissão para excluir canais';
  end if;
  perform 1 from public.gestor_channels c where c.store_id = p_store and c.channel = p_channel;
  if not found then raise exception 'Canal não encontrado'; end if;

  if p_channel in ('yampi', 'pdv') then
    v_reasons := v_reasons || jsonb_build_array('Este é um canal do sistema e não pode ser excluído.');
  end if;

  select string_agg(coalesce(c.label, c.channel), ', ' order by c.channel) into v_inh
    from public.gestor_channels c where c.store_id = p_store and c.inherit_from = p_channel;
  if v_inh is not null then
    v_reasons := v_reasons || jsonb_build_array('Outros canais usam os pagamentos deste canal: ' || v_inh || '. Desvincule-os antes.');
  end if;

  foreach t in array v_hist loop
    execute format('select count(*) from %I.%I where store_id = $1 and channel = $2', split_part(t, '.', 1), split_part(t, '.', 2))
      into v_n using p_store, p_channel;
    if v_n > 0 then
      v_reasons := v_reasons || jsonb_build_array(format('Há %s %s neste canal.', v_n, v_lbl ->> t));
    end if;
  end loop;

  foreach t in array v_cfg loop
    execute format('select count(*) from %I.%I where store_id = $1 and channel = $2', split_part(t, '.', 1), split_part(t, '.', 2))
      into v_n using p_store, p_channel;
    if v_n > 0 then v_cfgc := v_cfgc || jsonb_build_object(t, v_n); end if;
  end loop;

  return jsonb_build_object('can_delete', jsonb_array_length(v_reasons) = 0, 'reasons', v_reasons, 'config', v_cfgc);
end $function$;

-- 2) Exclusao: so passa se a verificacao liberar; apaga a configuracao e o canal
create or replace function public.gestor_channel_delete(p_store uuid, p_channel text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'erp'
as $function$
declare
  v_chk jsonb; t text; v_n bigint; v_removed jsonb := '{}'::jsonb;
  v_cfg text[] := array['erp.category_mappings','erp.channel_availability_rules','erp.channel_stock_rules','erp.product_channels',
                        'public.gestor_channel_status_map','public.gestor_fin_card_fees','public.gestor_fin_methods','public.gestor_fin_settings'];
begin
  v_chk := public.gestor_channel_delete_check(p_store, p_channel);
  if not coalesce((v_chk ->> 'can_delete')::boolean, false) then
    raise exception '%', (select string_agg(x, ' ') from jsonb_array_elements_text(v_chk -> 'reasons') x);
  end if;

  begin
    foreach t in array v_cfg loop
      execute format('delete from %I.%I where store_id = $1 and channel = $2', split_part(t, '.', 1), split_part(t, '.', 2))
        using p_store, p_channel;
      get diagnostics v_n = row_count;
      if v_n > 0 then v_removed := v_removed || jsonb_build_object(t, v_n); end if;
    end loop;
    delete from public.gestor_channels where store_id = p_store and channel = p_channel;
  exception when foreign_key_violation then
    raise exception 'Este canal ainda é referenciado por outro cadastro e não pôde ser excluído. Desative-o.';
  end;

  return jsonb_build_object('deleted', true, 'channel', p_channel, 'removed', v_removed);
end $function$;

revoke all on function public.gestor_channel_delete_check(uuid, text) from public, anon;
revoke all on function public.gestor_channel_delete(uuid, text) from public, anon;
grant execute on function public.gestor_channel_delete_check(uuid, text) to authenticated, service_role;
grant execute on function public.gestor_channel_delete(uuid, text) to authenticated, service_role;

commit;
notify pgrst, 'reload schema';