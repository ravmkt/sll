begin;

-- colunas novas: regiao de atuacao + excecoes
alter table public.gestor_shipping_options
  add column if not exists scope text not null default 'all',
  add column if not exists except_states text[] not null default '{}',
  add column if not exists except_cep_ranges jsonb not null default '[]'::jsonb;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestor_shipping_options_scope_chk') then
    alter table public.gestor_shipping_options
      add constraint gestor_shipping_options_scope_chk check (scope in ('all', 'states', 'cep_ranges'));
  end if;
end $$;

-- registros antigos: infere a regiao pelo que ja estava salvo
update public.gestor_shipping_options set scope = case
    when coalesce(cardinality(states), 0) > 0 then 'states'
    when jsonb_typeof(cep_ranges) = 'array' and jsonb_array_length(cep_ranges) > 0 then 'cep_ranges'
    else 'all' end
where scope = 'all';

-- limpa faixas de CEP: aceita {from,to} ou texto "00000-000 - 00000-000"
create or replace function public.gestor_shipping_clean_cep_ranges(p jsonb)
returns jsonb language plpgsql immutable set search_path = public as $$
declare
  r jsonb; v_from text; v_to text; v_txt text; v_out jsonb := '[]'::jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'array' then return '[]'::jsonb; end if;
  if jsonb_array_length(p) > 50 then raise exception 'Máximo de 50 faixas de CEP por lista'; end if;
  for r in select value from jsonb_array_elements(p) loop
    if jsonb_typeof(r) = 'object' then
      v_from := regexp_replace(coalesce(r->>'from', ''), '\D', '', 'g');
      v_to   := regexp_replace(coalesce(r->>'to', ''), '\D', '', 'g');
    else
      v_txt := regexp_replace(coalesce(r #>> '{}', ''), '\D', '', 'g');
      if length(v_txt) = 16 then
        v_from := left(v_txt, 8); v_to := right(v_txt, 8);
      else
        v_from := v_txt; v_to := '';
      end if;
    end if;
    if v_to = '' then v_to := v_from; end if;
    if length(v_from) <> 8 or length(v_to) <> 8 then raise exception 'CEP inválido: informe 8 números'; end if;
    if v_from::int > v_to::int then raise exception 'O CEP inicial é maior que o final'; end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object('from', v_from, 'to', v_to));
  end loop;
  return v_out;
end $$;

revoke all on function public.gestor_shipping_clean_cep_ranges(jsonb) from public, anon, authenticated;

-- LIST: passa a devolver regiao e excecoes
create or replace function public.gestor_shipping_options_list(p_store uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_mgr boolean := coalesce(public.gestor_pdv_is_manager(p_store), false);
begin
  return jsonb_build_object(
    'can_edit', v_mgr,
    'options', case when v_mgr then coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', id, 'label', label, 'value', amount, 'active', active, 'kind', kind,
          'promo_amount', promo_amount, 'promo_starts_at', promo_starts_at, 'promo_ends_at', promo_ends_at,
          'days_min', days_min, 'days_max', days_max,
          'pickup_address', pickup_address, 'pickup_hours', pickup_hours,
          'states', to_jsonb(states), 'cep_ranges', cep_ranges,
          'scope', scope, 'region_mode', scope,
          'except_states', to_jsonb(except_states), 'except_cep_ranges', except_cep_ranges) order by sort_order, label)
        from public.gestor_shipping_options where store_id = p_store
      ), '[]'::jsonb) else '[]'::jsonb end);
end $$;

-- SAVE: passa a gravar regiao e excecoes
create or replace function public.gestor_shipping_options_save(p_store uuid, p_options jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o jsonb;
  cur public.gestor_shipping_options%rowtype;
  v_label text; v_val numeric; v_id uuid; v_act boolean; v_kind text;
  v_promo numeric; v_ps timestamptz; v_pe timestamptz; v_dmin int; v_dmax int;
  v_addr text; v_hours text; v_states text[]; v_cep jsonb;
  v_scope text; v_exst text[]; v_excep jsonb;
  v_keep uuid[] := '{}'; v_seen text[] := '{}'; v_i int := 0;
begin
  if not coalesce(public.gestor_pdv_is_manager(p_store), false) then
    raise exception 'Somente o dono e os administradores alteram a logística.' using errcode = '42501';
  end if;
  if p_options is null or jsonb_typeof(p_options) <> 'array' then raise exception 'Opções de frete inválidas'; end if;
  if jsonb_array_length(p_options) > 20 then raise exception 'Máximo de 20 opções de frete'; end if;

  for o in select value from jsonb_array_elements(p_options) loop
    v_i := v_i + 1;
    cur := null;
    begin v_id := nullif(o->>'id', '')::uuid; exception when others then v_id := null; end;
    if v_id is not null then
      select * into cur from public.gestor_shipping_options where id = v_id and store_id = p_store;
    end if;

    v_label := btrim(coalesce(o->>'label', ''));
    begin v_val := (o->>'value')::numeric; exception when others then v_val := null; end;
    if v_label = '' or v_val is null or v_val < 0 or v_val > 9999999 then
      raise exception 'Cada opção de frete precisa de nome e valor (R$) válidos';
    end if;
    if lower(v_label) = any(v_seen) then raise exception 'A opção de frete "%" está repetida.', v_label; end if;
    v_seen := v_seen || lower(v_label);
    v_val := round(v_val, 2);

    begin v_act := coalesce((o->>'active')::boolean, cur.active, true); exception when others then v_act := true; end;

    v_kind := case when o ? 'kind' then coalesce(nullif(o->>'kind', ''), 'fixed') else coalesce(cur.kind, 'fixed') end;
    if v_kind not in ('fixed', 'pickup') then raise exception 'Tipo de frete inválido em "%"', v_label; end if;

    begin
      v_promo := case when o ? 'promo_amount'    then nullif(o->>'promo_amount', '')::numeric      else cur.promo_amount end;
      v_ps    := case when o ? 'promo_starts_at' then nullif(o->>'promo_starts_at', '')::timestamptz else cur.promo_starts_at end;
      v_pe    := case when o ? 'promo_ends_at'   then nullif(o->>'promo_ends_at', '')::timestamptz   else cur.promo_ends_at end;
      v_dmin  := case when o ? 'days_min'        then nullif(o->>'days_min', '')::int              else cur.days_min end;
      v_dmax  := case when o ? 'days_max'        then nullif(o->>'days_max', '')::int              else cur.days_max end;
    exception when others then
      raise exception 'Preço promocional, data ou prazo inválido em "%"', v_label;
    end;
    if v_promo is not null and (v_promo < 0 or v_promo >= v_val) then
      raise exception 'O preço promocional de "%" deve ser menor que o preço normal', v_label;
    end if;
    if v_ps is not null and v_pe is not null and v_pe < v_ps then
      raise exception 'O fim da promoção de "%" é anterior ao início', v_label;
    end if;
    if v_dmin is not null and v_dmax is not null and v_dmax < v_dmin then
      raise exception 'O prazo máximo de "%" é menor que o mínimo', v_label;
    end if;

    v_addr  := case when o ? 'pickup_address' then nullif(btrim(o->>'pickup_address'), '') else cur.pickup_address end;
    v_hours := case when o ? 'pickup_hours'   then nullif(btrim(o->>'pickup_hours'), '')   else cur.pickup_hours end;
    if v_kind = 'pickup' and v_addr is null then
      raise exception 'Informe o endereço da retirada em "%"', v_label;
    end if;

    v_states := case when o ? 'states'     then public.gestor_shipping_clean_states(o->'states')          else coalesce(cur.states, '{}') end;
    v_cep    := case when o ? 'cep_ranges' then public.gestor_shipping_clean_cep_ranges(o->'cep_ranges')  else coalesce(cur.cep_ranges, '[]'::jsonb) end;
    v_scope  := case when o ? 'scope'      then coalesce(nullif(o->>'scope', ''), 'all')                  else coalesce(cur.scope, 'all') end;
    v_exst   := case when o ? 'except_states'     then public.gestor_shipping_clean_states(o->'except_states')                else coalesce(cur.except_states, '{}') end;
    v_excep  := case when o ? 'except_cep_ranges' then public.gestor_shipping_clean_cep_ranges(o->'except_cep_ranges')        else coalesce(cur.except_cep_ranges, '[]'::jsonb) end;

    if v_scope not in ('all', 'states', 'cep_ranges') then
      raise exception 'Região de atuação inválida em "%"', v_label;
    end if;
    if v_scope = 'all' then
      v_states := '{}'; v_cep := '[]'::jsonb;
    elsif v_scope = 'states' then
      v_cep := '[]'::jsonb;
      if coalesce(cardinality(v_states), 0) = 0 then raise exception 'Selecione ao menos um estado em "%"', v_label; end if;
    else
      v_states := '{}';
      if jsonb_array_length(v_cep) = 0 then raise exception 'Adicione ao menos uma faixa de CEP em "%"', v_label; end if;
    end if;

    if cur.id is not null then
      update public.gestor_shipping_options set
        label = v_label, amount = v_val, active = v_act, sort_order = v_i, kind = v_kind,
        promo_amount = v_promo, promo_starts_at = v_ps, promo_ends_at = v_pe,
        days_min = v_dmin, days_max = v_dmax, pickup_address = v_addr, pickup_hours = v_hours,
        states = v_states, cep_ranges = v_cep,
        scope = v_scope, except_states = v_exst, except_cep_ranges = v_excep,
        updated_at = now()
      where id = cur.id;
      v_id := cur.id;
    else
      insert into public.gestor_shipping_options
        (store_id, label, amount, active, sort_order, kind, promo_amount, promo_starts_at, promo_ends_at,
         days_min, days_max, pickup_address, pickup_hours, states, cep_ranges,
         scope, except_states, except_cep_ranges)
      values (p_store, v_label, v_val, v_act, v_i, v_kind, v_promo, v_ps, v_pe,
              v_dmin, v_dmax, v_addr, v_hours, v_states, v_cep,
              v_scope, v_exst, v_excep)
      returning id into v_id;
    end if;
    v_keep := v_keep || v_id;
  end loop;

  delete from public.gestor_shipping_options where store_id = p_store and not (id = any(v_keep));
  perform public.gestor_shipping_sync_settings(p_store);
  return public.gestor_shipping_options_list(p_store);
end $$;

grant execute on function public.gestor_shipping_options_list(uuid) to authenticated;
grant execute on function public.gestor_shipping_options_save(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';

commit;