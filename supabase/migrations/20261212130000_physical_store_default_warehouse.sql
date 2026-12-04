begin;

-- PDV sem deposito escolhido passa a usar o deposito padrao da loja
-- (em vez de criar um deposito novo com o nome da loja).
create or replace function public.gestor_physical_store_create(p_store uuid, p_name text, p_inherit text DEFAULT 'yampi'::text, p_warehouse uuid DEFAULT NULL::uuid)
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

  -- NULL = sem canal-base (config propria). Vazio = 'yampi'.
  if p_inherit is null then
    v_inh := null;
  else
    v_inh := coalesce(nullif(btrim(p_inherit), ''), 'yampi');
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
    -- padrao: deposito ativo principal da loja (e-commerce primeiro)
    select w.id into v_wh
      from erp.warehouses w
     where w.store_id = p_store and w.active
     order by w.is_ecommerce desc, w.created_at, w.name
     limit 1;
    -- loja sem nenhum deposito: cria o "Padrão"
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

notify pgrst, 'reload schema';

commit;