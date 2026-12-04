-- Canais 27 · Parte 2: canal-base dinamico (is_fin_base) + PDV nunca excluivel

-- 1) Checagem de exclusao
CREATE OR REPLACE FUNCTION public.gestor_channel_delete_check(p_store uuid, p_channel text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'erp'
AS $function$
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

  -- PDV: canal do sistema, guarda as regras fixas da loja
  if p_channel = 'pdv' then
    v_reasons := v_reasons || jsonb_build_array('O PDV é um canal do sistema e não pode ser excluído.');
  end if;

  -- Yampi: so pode sair depois de desconectada
  if p_channel = 'yampi'
     and coalesce((public.gestor_channel_install_state(p_store, 'yampi') ->> 'installed')::boolean, false) then
    v_reasons := v_reasons || jsonb_build_array('A Yampi ainda está conectada. Desconecte-a antes de excluir este canal.');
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

-- 2) Exclusao: se o canal-base sair, o PDV (ou o 1o canal sem heranca) assume
CREATE OR REPLACE FUNCTION public.gestor_channel_delete(p_store uuid, p_channel text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'erp'
AS $function$
declare
  v_chk jsonb; t text; v_n bigint; v_removed jsonb := '{}'::jsonb; v_new text;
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

  -- garante sempre um canal-base na loja
  if not exists (select 1 from public.gestor_channels b where b.store_id = p_store and b.is_fin_base) then
    select c.channel into v_new
      from public.gestor_channels c
     where c.store_id = p_store and c.inherit_from is null
     order by (c.channel = 'pdv') desc, c.created_at, c.channel
     limit 1;
    if v_new is not null then
      update public.gestor_channels set is_fin_base = true
       where store_id = p_store and channel = v_new;
    end if;
  end if;

  return jsonb_build_object('deleted', true, 'channel', p_channel, 'removed', v_removed);
end $function$;

-- 3) Nova loja fisica: sem 'yampi' fixo (NULL = config propria; '' = canal-base atual)
DROP FUNCTION IF EXISTS public.gestor_physical_store_create(uuid, text, text, uuid);

CREATE OR REPLACE FUNCTION public.gestor_physical_store_create(p_store uuid, p_name text, p_inherit text DEFAULT NULL::text, p_warehouse uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'erp'
AS $function$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_slug text; v_key text; v_i int := 1; v_wh uuid; v_inh text;
begin
  if not public.gestor_fin_can(p_store, 'editar') then
    raise exception 'Sem permissão para criar lojas';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 40 then
    raise exception 'O nome da loja deve ter de 2 a 40 caracteres';
  end if;

  v_slug := regexp_replace(
              lower(translate(v_name, 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn')),
              '[^a-z0-9]+', '-', 'g');
  v_slug := btrim(v_slug, '-');
  v_slug := btrim(left(v_slug, 20), '-');
  if v_slug = '' then v_slug := 'loja'; end if;

  v_key := 'pdv-' || v_slug;
  while exists (select 1 from public.gestor_channels c where c.store_id = p_store and c.channel = v_key) loop
    v_i := v_i + 1;
    v_key := 'pdv-' || v_slug || '-' || v_i;
  end loop;

  -- NULL = config propria. Vazio = canal-base atual da loja. Texto = esse canal.
  if p_inherit is null then
    v_inh := null;
  elsif btrim(p_inherit) = '' then
    select c.channel into v_inh
      from public.gestor_channels c
     where c.store_id = p_store and c.is_fin_base
     limit 1;
  else
    v_inh := btrim(p_inherit);
    perform 1 from public.gestor_channels c
     where c.store_id = p_store and c.channel = v_inh and c.inherit_from is null;
    if not found then
      raise exception 'Canal de pagamentos "%" não existe ou herda de outro canal', v_inh;
    end if;
  end if;

  if p_warehouse is not null then
    perform 1 from erp.warehouses w where w.id = p_warehouse and w.store_id = p_store and w.active;
    if not found then raise exception 'Depósito inválido ou inativo'; end if;
    v_wh := p_warehouse;
  else
    select w.id into v_wh
      from erp.warehouses w
     where w.store_id = p_store and w.active
     order by w.is_ecommerce desc, w.created_at, w.name
     limit 1;
    if v_wh is null then
      insert into erp.warehouses (store_id, name, kind, is_ecommerce)
      values (p_store, 'Padrão', 'physical', true)
      returning id into v_wh;
    end if;
  end if;

  insert into public.gestor_channels (store_id, channel, active, warehouse_id, inherit_from, kind, label)
  values (p_store, v_key, true, v_wh, v_inh, 'physical', v_name);

  return jsonb_build_object('channel', v_key, 'warehouse_id', v_wh, 'label', v_name);
end $function$;

GRANT EXECUTE ON FUNCTION public.gestor_physical_store_create(uuid, text, text, uuid) TO authenticated, service_role;

-- 4) Leitura de canais devolve is_fin_base
CREATE OR REPLACE FUNCTION public.gestor_channels_get(p_store uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'erp'
AS $function$
begin
  if not exists (select 1 from public.store_members sm where sm.store_id = p_store and sm.user_id = auth.uid())
     and not public.gestor_fin_can(p_store, 'ver') then
    raise exception 'Sem acesso a esta loja';
  end if;

  return jsonb_build_object(
    'can_edit', public.gestor_fin_can(p_store, 'editar'),
    'channels', coalesce((
      select jsonb_agg(jsonb_build_object(
               'channel', c.channel, 'active', c.active, 'warehouse_id', c.warehouse_id,
               'inherit_from', c.inherit_from, 'kind', c.kind, 'label', c.label,
               'is_fin_base', c.is_fin_base)
             order by c.created_at, c.channel)
        from public.gestor_channels c where c.store_id = p_store), '[]'::jsonb),
    'status_map', coalesce((
      select jsonb_agg(jsonb_build_object(
               'channel', m.channel, 'external_status', m.external_status, 'gestor_status', m.gestor_status,
               'payment_status', m.payment_status, 'returns_stock', m.returns_stock)
             order by m.channel, m.external_status)
        from public.gestor_channel_status_map m where m.store_id = p_store), '[]'::jsonb),
    'warehouses', coalesce((
      select jsonb_agg(to_jsonb(w))
        from erp.warehouses w where w.store_id = p_store and w.active), '[]'::jsonb)
  );
end $function$;

NOTIFY pgrst, 'reload schema';

-- 5) Conferencia: cada loja deve ter 1 base e o canal pdv
SELECT c.store_id,
       count(*) FILTER (WHERE c.is_fin_base) AS bases,
       bool_or(c.channel = 'pdv') AS tem_pdv,
       string_agg(c.channel || CASE WHEN c.is_fin_base THEN ' (base)' ELSE '' END, ', ' ORDER BY c.created_at) AS canais
  FROM public.gestor_channels c
 GROUP BY c.store_id;