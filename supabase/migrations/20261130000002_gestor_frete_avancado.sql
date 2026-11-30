begin;

-- ===== helpers =====
create or replace function public.gestor_shipping_norm_cep(p text)
returns text language sql immutable as $$
  select case when regexp_replace(coalesce(p, ''), '\D', '', 'g') ~ '^[0-9]{8}$'
              then regexp_replace(p, '\D', '', 'g') end
$$;

create or replace function public.gestor_shipping_clean_states(p jsonb)
returns text[] language plpgsql immutable as $$
declare v text[]; x text;
begin
  if p is null or jsonb_typeof(p) <> 'array' then return '{}'; end if;
  select coalesce(array_agg(distinct upper(btrim(t))), '{}') into v from jsonb_array_elements_text(p) t;
  foreach x in array v loop
    if x <> all (array['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO']) then
      raise exception 'Estado inválido: %', x;
    end if;
  end loop;
  return v;
end $$;

create or replace function public.gestor_shipping_clean_ranges(p jsonb)
returns jsonb language plpgsql immutable as $$
declare r jsonb; a text; b text; v jsonb := '[]'::jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'array' then return '[]'::jsonb; end if;
  if jsonb_array_length(p) > 200 then raise exception 'Máximo de 200 faixas de CEP'; end if;
  for r in select value from jsonb_array_elements(p) loop
    a := public.gestor_shipping_norm_cep(r->>'from');
    b := public.gestor_shipping_norm_cep(r->>'to');
    if a is null or b is null or a > b then
      raise exception 'Faixa de CEP inválida: % a %', r->>'from', r->>'to';
    end if;
    v := v || jsonb_build_array(jsonb_build_object('from', a, 'to', b));
  end loop;
  return v;
end $$;

create or replace function public.gestor_shipping_effective_amount(p_amount numeric, p_promo numeric, p_from timestamptz, p_to timestamptz)
returns numeric language sql stable as $$
  select case when p_promo is not null
               and (p_from is null or now() >= p_from)
               and (p_to is null or now() <= p_to)
              then p_promo else p_amount end
$$;

-- ===== 1) opções fixas / promocionais / retirada =====
alter table public.gestor_shipping_options
  add column if not exists kind text not null default 'fixed' check (kind in ('fixed','pickup')),
  add column if not exists promo_amount numeric(12,2) check (promo_amount is null or promo_amount >= 0),
  add column if not exists promo_starts_at timestamptz,
  add column if not exists promo_ends_at timestamptz,
  add column if not exists days_min int check (days_min is null or days_min between 0 and 365),
  add column if not exists days_max int check (days_max is null or days_max between 0 and 365),
  add column if not exists pickup_address text,
  add column if not exists pickup_hours text,
  add column if not exists states text[] not null default '{}',
  add column if not exists cep_ranges jsonb not null default '[]'::jsonb;

-- espelho do PDV: preço efetivo (promo vigente) e só grava se mudou
create or replace function public.gestor_shipping_sync_settings(p_store uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
           'label', label,
           'value', public.gestor_shipping_effective_amount(amount, promo_amount, promo_starts_at, promo_ends_at))
         order by sort_order, label), '[]'::jsonb)
    into v
  from public.gestor_shipping_options
  where store_id = p_store and active;

  if exists (select 1 from public.gestor_pdv_settings where store_id = p_store) then
    update public.gestor_pdv_settings set shipping_options = v, updated_at = now()
    where store_id = p_store and shipping_options is distinct from v;
  else
    insert into public.gestor_pdv_settings (store_id, shipping_options) values (p_store, v);
  end if;
end $$;

create or replace function public.gestor_shipping_resync_promos()
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select distinct store_id from public.gestor_shipping_options
           where promo_amount is not null and (promo_starts_at is not null or promo_ends_at is not null) loop
    perform public.gestor_shipping_sync_settings(r.store_id);
  end loop;
end $$;
revoke all on function public.gestor_shipping_resync_promos() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'gestor-shipping-promos';
    perform cron.schedule('gestor-shipping-promos', '*/10 * * * *', 'select public.gestor_shipping_resync_promos()');
  end if;
end $$;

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
          'states', to_jsonb(states), 'cep_ranges', cep_ranges) order by sort_order, label)
        from public.gestor_shipping_options where store_id = p_store
      ), '[]'::jsonb) else '[]'::jsonb end);
end $$;

create or replace function public.gestor_shipping_options_save(p_store uuid, p_options jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o jsonb;
  cur public.gestor_shipping_options%rowtype;
  v_label text; v_val numeric; v_id uuid; v_act boolean; v_kind text;
  v_promo numeric; v_ps timestamptz; v_pe timestamptz; v_dmin int; v_dmax int;
  v_addr text; v_hours text; v_states text[]; v_cep jsonb;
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
    v_states := case when o ? 'states'     then public.gestor_shipping_clean_states(o->'states')    else coalesce(cur.states, '{}') end;
    v_cep    := case when o ? 'cep_ranges' then public.gestor_shipping_clean_ranges(o->'cep_ranges') else coalesce(cur.cep_ranges, '[]'::jsonb) end;

    if cur.id is not null then
      update public.gestor_shipping_options set
        label = v_label, amount = v_val, active = v_act, sort_order = v_i, kind = v_kind,
        promo_amount = v_promo, promo_starts_at = v_ps, promo_ends_at = v_pe,
        days_min = v_dmin, days_max = v_dmax, pickup_address = v_addr, pickup_hours = v_hours,
        states = v_states, cep_ranges = v_cep, updated_at = now()
      where id = cur.id;
      v_id := cur.id;
    else
      insert into public.gestor_shipping_options
        (store_id, label, amount, active, sort_order, kind, promo_amount, promo_starts_at, promo_ends_at,
         days_min, days_max, pickup_address, pickup_hours, states, cep_ranges)
      values (p_store, v_label, v_val, v_act, v_i, v_kind, v_promo, v_ps, v_pe,
              v_dmin, v_dmax, v_addr, v_hours, v_states, v_cep)
      returning id into v_id;
    end if;
    v_keep := v_keep || v_id;
  end loop;

  delete from public.gestor_shipping_options where store_id = p_store and not (id = any(v_keep));
  perform public.gestor_shipping_sync_settings(p_store);
  return public.gestor_shipping_options_list(p_store);
end $$;

-- ===== 2) frete por planilha de CEPs =====
create table if not exists public.gestor_shipping_tables (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  name text not null check (btrim(name) <> ''),
  active boolean not null default true,
  handling_days int not null default 0 check (handling_days between 0 and 60),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ix_gestor_shipping_tables_store on public.gestor_shipping_tables (store_id, sort_order);
alter table public.gestor_shipping_tables enable row level security;

create table if not exists public.gestor_shipping_table_rates (
  id bigserial primary key,
  store_id uuid not null,
  table_id uuid not null references public.gestor_shipping_tables(id) on delete cascade,
  cep_from text not null check (cep_from ~ '^[0-9]{8}$'),
  cep_to text not null check (cep_to ~ '^[0-9]{8}$'),
  weight_min_g int not null default 0 check (weight_min_g >= 0),
  weight_max_g int check (weight_max_g is null or weight_max_g > weight_min_g),
  price numeric(12,2) not null check (price >= 0),
  days_min int check (days_min is null or days_min >= 0),
  days_max int check (days_max is null or days_max >= 0),
  check (cep_from <= cep_to)
);
create index if not exists ix_gestor_shipping_rates_lookup on public.gestor_shipping_table_rates (table_id, cep_from, cep_to);
alter table public.gestor_shipping_table_rates enable row level security;

create or replace function public.gestor_shipping_tables_list(p_store uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.gestor_pdv_is_manager(p_store), false) then
    return jsonb_build_object('can_edit', false, 'tables', '[]'::jsonb);
  end if;
  return jsonb_build_object('can_edit', true, 'tables', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', t.id, 'name', t.name, 'active', t.active, 'handling_days', t.handling_days,
      'rates', (select count(*) from public.gestor_shipping_table_rates r where r.table_id = t.id),
      'updated_at', t.updated_at) order by t.sort_order, t.name)
    from public.gestor_shipping_tables t where t.store_id = p_store), '[]'::jsonb));
end $$;

create or replace function public.gestor_shipping_table_save(p_store uuid, p_table jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_name text; v_days int;
begin
  if not coalesce(public.gestor_pdv_is_manager(p_store), false) then
    raise exception 'Somente o dono e os administradores alteram a logística.' using errcode = '42501';
  end if;
  v_name := btrim(coalesce(p_table->>'name', ''));
  if v_name = '' then raise exception 'Informe o nome da tabela'; end if;
  begin v_days := coalesce(nullif(p_table->>'handling_days', '')::int, 0); exception when others then v_days := -1; end;
  if v_days < 0 or v_days > 60 then raise exception 'Prazo de manuseio deve ficar entre 0 e 60 dias'; end if;
  begin v_id := nullif(p_table->>'id', '')::uuid; exception when others then v_id := null; end;

  if exists (select 1 from public.gestor_shipping_tables
             where store_id = p_store and lower(name) = lower(v_name) and id is distinct from v_id) then
    raise exception 'Já existe uma tabela com o nome "%"', v_name;
  end if;

  if v_id is not null and exists (select 1 from public.gestor_shipping_tables where id = v_id and store_id = p_store) then
    update public.gestor_shipping_tables
       set name = v_name, active = coalesce((p_table->>'active')::boolean, active),
           handling_days = v_days, updated_at = now()
     where id = v_id;
  else
    if (select count(*) from public.gestor_shipping_tables where store_id = p_store) >= 10 then
      raise exception 'Máximo de 10 tabelas de frete';
    end if;
    insert into public.gestor_shipping_tables (store_id, name, active, handling_days, sort_order)
    values (p_store, v_name, coalesce((p_table->>'active')::boolean, true), v_days,
            coalesce((select max(sort_order) + 1 from public.gestor_shipping_tables where store_id = p_store), 0));
  end if;
  return public.gestor_shipping_tables_list(p_store);
end $$;

create or replace function public.gestor_shipping_table_delete(p_store uuid, p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(public.gestor_pdv_is_manager(p_store), false) then
    raise exception 'Somente o dono e os administradores alteram a logística.' using errcode = '42501';
  end if;
  delete from public.gestor_shipping_tables where id = p_id and store_id = p_store;
  return public.gestor_shipping_tables_list(p_store);
end $$;

-- p_rows: [{cep_from, cep_to, weight_min, weight_max, price, days_min, days_max}] (peso em kg)
-- Valida tudo antes de gravar: se houver erro, nada é importado.
create or replace function public.gestor_shipping_table_import(p_store uuid, p_table uuid, p_rows jsonb, p_replace boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  e jsonb; n int := 0; bad int := 0; errs jsonb := '[]'::jsonb; msg text;
  a text; b text; wmin numeric; wmax numeric; pr numeric; d1 int; d2 int; v_total int;
begin
  if not coalesce(public.gestor_pdv_is_manager(p_store), false) then
    raise exception 'Somente o dono e os administradores alteram a logística.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.gestor_shipping_tables where id = p_table and store_id = p_store) then
    raise exception 'Tabela de frete não encontrada';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then raise exception 'Linhas inválidas'; end if;
  v_total := jsonb_array_length(p_rows);
  if v_total = 0 then raise exception 'A planilha está vazia'; end if;
  if v_total > 20000 then raise exception 'Máximo de 20.000 linhas por tabela'; end if;

  for e in select value from jsonb_array_elements(p_rows) loop
    n := n + 1; msg := null;
    a := public.gestor_shipping_norm_cep(e->>'cep_from');
    b := public.gestor_shipping_norm_cep(e->>'cep_to');
    begin
      wmin := coalesce(nullif(replace(btrim(coalesce(e->>'weight_min', '')), ',', '.'), '')::numeric, 0);
      wmax := nullif(replace(btrim(coalesce(e->>'weight_max', '')), ',', '.'), '')::numeric;
      pr   := replace(btrim(coalesce(e->>'price', '')), ',', '.')::numeric;
      d1   := nullif(btrim(coalesce(e->>'days_min', '')), '')::int;
      d2   := nullif(btrim(coalesce(e->>'days_max', '')), '')::int;
    exception when others then
      msg := 'Número inválido (peso, preço ou prazo)';
    end;
    if msg is null then
      if a is null or b is null then msg := 'CEP inicial e final precisam ter 8 dígitos';
      elsif a > b then msg := 'CEP inicial maior que o final';
      elsif wmin < 0 or (wmax is not null and wmax <= wmin) then msg := 'Faixa de peso inválida';
      elsif pr < 0 or pr > 9999999 then msg := 'Preço inválido';
      elsif d1 is not null and d2 is not null and d2 < d1 then msg := 'Prazo máximo menor que o mínimo';
      end if;
    end if;
    if msg is not null then
      bad := bad + 1;
      if jsonb_array_length(errs) < 50 then
        errs := errs || jsonb_build_array(jsonb_build_object('line', n + 1, 'message', msg));
      end if;
    end if;
  end loop;

  if bad > 0 then
    return jsonb_build_object('ok', false, 'imported', 0, 'error_count', bad, 'errors', errs);
  end if;

  if coalesce(p_replace, true) then
    delete from public.gestor_shipping_table_rates where table_id = p_table;
  end if;
  insert into public.gestor_shipping_table_rates
    (store_id, table_id, cep_from, cep_to, weight_min_g, weight_max_g, price, days_min, days_max)
  select p_store, p_table,
         public.gestor_shipping_norm_cep(x->>'cep_from'), public.gestor_shipping_norm_cep(x->>'cep_to'),
         round(coalesce(nullif(replace(btrim(coalesce(x->>'weight_min', '')), ',', '.'), '')::numeric, 0) * 1000)::int,
         round(nullif(replace(btrim(coalesce(x->>'weight_max', '')), ',', '.'), '')::numeric * 1000)::int,
         round(replace(btrim(x->>'price'), ',', '.')::numeric, 2),
         nullif(btrim(coalesce(x->>'days_min', '')), '')::int,
         nullif(btrim(coalesce(x->>'days_max', '')), '')::int
  from jsonb_array_elements(p_rows) x;
  update public.gestor_shipping_tables set updated_at = now() where id = p_table;
  return jsonb_build_object('ok', true, 'imported', v_total, 'error_count', 0, 'errors', '[]'::jsonb);
end $$;

create or replace function public.gestor_shipping_table_rates(p_store uuid, p_table uuid, p_limit int default 50, p_offset int default 0, p_cep text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare q text := public.gestor_shipping_norm_cep(p_cep); v_total int; v_rows jsonb;
begin
  if not coalesce(public.gestor_pdv_is_manager(p_store), false) then
    return jsonb_build_object('total', 0, 'rows', '[]'::jsonb);
  end if;
  select count(*) into v_total from public.gestor_shipping_table_rates
   where table_id = p_table and store_id = p_store and (q is null or (cep_from <= q and cep_to >= q));
  select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) into v_rows from (
    select cep_from, cep_to, weight_min_g, weight_max_g, price, days_min, days_max
    from public.gestor_shipping_table_rates
    where table_id = p_table and store_id = p_store and (q is null or (cep_from <= q and cep_to >= q))
    order by cep_from, weight_min_g
    limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) r;
  return jsonb_build_object('total', v_total, 'rows', v_rows);
end $$;

-- ===== 3) frete grátis com regras e restrições =====
-- Vazio em estados e faixas = Brasil inteiro. option_ids vazio = todos os serviços.
create table if not exists public.gestor_shipping_free_rules (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  name text not null check (btrim(name) <> ''),
  active boolean not null default true,
  min_order numeric(12,2) not null default 0 check (min_order >= 0),
  states text[] not null default '{}',
  cep_ranges jsonb not null default '[]'::jsonb,
  option_ids uuid[] not null default '{}',
  exclude_product_ids uuid[] not null default '{}',
  starts_at timestamptz,
  ends_at timestamptz,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ix_gestor_shipping_free_store on public.gestor_shipping_free_rules (store_id, sort_order);
alter table public.gestor_shipping_free_rules enable row level security;

create or replace function public.gestor_shipping_free_list(p_store uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.gestor_pdv_is_manager(p_store), false) then
    return jsonb_build_object('can_edit', false, 'rules', '[]'::jsonb);
  end if;
  return jsonb_build_object('can_edit', true, 'rules', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', id, 'name', name, 'active', active, 'min_order', min_order,
      'states', to_jsonb(states), 'cep_ranges', cep_ranges, 'option_ids', to_jsonb(option_ids),
      'exclude_product_ids', to_jsonb(exclude_product_ids), 'starts_at', starts_at, 'ends_at', ends_at)
      order by sort_order, name)
    from public.gestor_shipping_free_rules where store_id = p_store), '[]'::jsonb));
end $$;

create or replace function public.gestor_shipping_free_save(p_store uuid, p_rules jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o jsonb; v_id uuid; v_name text; v_min numeric; v_st timestamptz; v_en timestamptz;
  v_opts uuid[]; v_ex uuid[]; v_keep uuid[] := '{}'; v_i int := 0;
begin
  if not coalesce(public.gestor_pdv_is_manager(p_store), false) then
    raise exception 'Somente o dono e os administradores alteram a logística.' using errcode = '42501';
  end if;
  if p_rules is null or jsonb_typeof(p_rules) <> 'array' then raise exception 'Regras inválidas'; end if;
  if jsonb_array_length(p_rules) > 20 then raise exception 'Máximo de 20 regras de frete grátis'; end if;

  for o in select value from jsonb_array_elements(p_rules) loop
    v_i := v_i + 1;
    v_name := btrim(coalesce(o->>'name', ''));
    if v_name = '' then raise exception 'Toda regra de frete grátis precisa de nome'; end if;
    begin
      v_min := coalesce(nullif(o->>'min_order', '')::numeric, 0);
      v_st := nullif(o->>'starts_at', '')::timestamptz;
      v_en := nullif(o->>'ends_at', '')::timestamptz;
      v_opts := coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(o->'option_ids', '[]'::jsonb)) x), '{}');
      v_ex   := coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(o->'exclude_product_ids', '[]'::jsonb)) x), '{}');
    exception when others then
      raise exception 'Dados inválidos na regra "%"', v_name;
    end;
    if v_min < 0 or v_min > 9999999 then raise exception 'Valor mínimo inválido na regra "%"', v_name; end if;
    if v_st is not null and v_en is not null and v_en < v_st then
      raise exception 'O fim da regra "%" é anterior ao início', v_name;
    end if;
    begin v_id := nullif(o->>'id', '')::uuid; exception when others then v_id := null; end;

    if v_id is not null and exists (select 1 from public.gestor_shipping_free_rules where id = v_id and store_id = p_store) then
      update public.gestor_shipping_free_rules set
        name = v_name, active = coalesce((o->>'active')::boolean, true), min_order = round(v_min, 2),
        states = public.gestor_shipping_clean_states(o->'states'),
        cep_ranges = public.gestor_shipping_clean_ranges(o->'cep_ranges'),
        option_ids = v_opts, exclude_product_ids = v_ex, starts_at = v_st, ends_at = v_en,
        sort_order = v_i, updated_at = now()
      where id = v_id;
    else
      insert into public.gestor_shipping_free_rules
        (store_id, name, active, min_order, states, cep_ranges, option_ids, exclude_product_ids, starts_at, ends_at, sort_order)
      values (p_store, v_name, coalesce((o->>'active')::boolean, true), round(v_min, 2),
              public.gestor_shipping_clean_states(o->'states'), public.gestor_shipping_clean_ranges(o->'cep_ranges'),
              v_opts, v_ex, v_st, v_en, v_i)
      returning id into v_id;
    end if;
    v_keep := v_keep || v_id;
  end loop;

  delete from public.gestor_shipping_free_rules where store_id = p_store and not (id = any(v_keep));
  return public.gestor_shipping_free_list(p_store);
end $$;

-- ===== 4) ajustes gerais =====
create table if not exists public.gestor_shipping_settings (
  store_id uuid primary key,
  handling_days int not null default 0 check (handling_days between 0 and 60),
  round_up boolean not null default false,
  sort_by text not null default 'price' check (sort_by in ('price', 'days', 'manual')),
  updated_at timestamptz not null default now()
);
alter table public.gestor_shipping_settings enable row level security;

create or replace function public.gestor_shipping_settings_get(p_store uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s public.gestor_shipping_settings%rowtype;
begin
  if not coalesce(public.gestor_pdv_is_manager(p_store), false) then
    return jsonb_build_object('can_edit', false);
  end if;
  select * into s from public.gestor_shipping_settings where store_id = p_store;
  return jsonb_build_object('can_edit', true,
    'handling_days', coalesce(s.handling_days, 0),
    'round_up', coalesce(s.round_up, false),
    'sort_by', coalesce(s.sort_by, 'price'));
end $$;

create or replace function public.gestor_shipping_settings_save(p_store uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_days int; v_sort text;
begin
  if not coalesce(public.gestor_pdv_is_manager(p_store), false) then
    raise exception 'Somente o dono e os administradores alteram a logística.' using errcode = '42501';
  end if;
  begin v_days := coalesce(nullif(p_data->>'handling_days', '')::int, 0); exception when others then v_days := -1; end;
  if v_days < 0 or v_days > 60 then raise exception 'Prazo de manuseio deve ficar entre 0 e 60 dias'; end if;
  v_sort := coalesce(nullif(p_data->>'sort_by', ''), 'price');
  if v_sort not in ('price', 'days', 'manual') then raise exception 'Ordenação inválida'; end if;
  insert into public.gestor_shipping_settings (store_id, handling_days, round_up, sort_by, updated_at)
  values (p_store, v_days, coalesce((p_data->>'round_up')::boolean, false), v_sort, now())
  on conflict (store_id) do update set
    handling_days = excluded.handling_days, round_up = excluded.round_up,
    sort_by = excluded.sort_by, updated_at = now();
  return public.gestor_shipping_settings_get(p_store);
end $$;

-- ===== permissões =====
revoke all on function public.gestor_shipping_tables_list(uuid) from public, anon;
revoke all on function public.gestor_shipping_table_save(uuid, jsonb) from public, anon;
revoke all on function public.gestor_shipping_table_delete(uuid, uuid) from public, anon;
revoke all on function public.gestor_shipping_table_import(uuid, uuid, jsonb, boolean) from public, anon;
revoke all on function public.gestor_shipping_table_rates(uuid, uuid, int, int, text) from public, anon;
revoke all on function public.gestor_shipping_free_list(uuid) from public, anon;
revoke all on function public.gestor_shipping_free_save(uuid, jsonb) from public, anon;
revoke all on function public.gestor_shipping_settings_get(uuid) from public, anon;
revoke all on function public.gestor_shipping_settings_save(uuid, jsonb) from public, anon;
grant execute on function public.gestor_shipping_tables_list(uuid) to authenticated;
grant execute on function public.gestor_shipping_table_save(uuid, jsonb) to authenticated;
grant execute on function public.gestor_shipping_table_delete(uuid, uuid) to authenticated;
grant execute on function public.gestor_shipping_table_import(uuid, uuid, jsonb, boolean) to authenticated;
grant execute on function public.gestor_shipping_table_rates(uuid, uuid, int, int, text) to authenticated;
grant execute on function public.gestor_shipping_free_list(uuid) to authenticated;
grant execute on function public.gestor_shipping_free_save(uuid, jsonb) to authenticated;
grant execute on function public.gestor_shipping_settings_get(uuid) to authenticated;
grant execute on function public.gestor_shipping_settings_save(uuid, jsonb) to authenticated;

commit;