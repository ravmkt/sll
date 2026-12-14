begin;

create table if not exists public.gestor_pdv_seller_rules (
  store_id uuid not null references public.stores(id) on delete cascade,
  user_id uuid not null,
  discount_enabled boolean,
  discount_max_pct numeric,
  discount_max_value numeric,
  shipping_enabled boolean,
  shipping_mode text check (shipping_mode in ('options','free')),
  note_enabled boolean,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (store_id, user_id)
);
alter table public.gestor_pdv_seller_rules enable row level security;
revoke all on public.gestor_pdv_seller_rules from anon, authenticated;

-- aplica as regras do vendedor sobre as da loja (campo nulo = herda)
create or replace function public.gestor_pdv_apply_seller_rules(s public.gestor_pdv_settings, p_store uuid, p_user uuid)
returns public.gestor_pdv_settings
language plpgsql stable security definer set search_path = public as $$
declare o public.gestor_pdv_seller_rules%rowtype;
begin
  select * into o from public.gestor_pdv_seller_rules where store_id = p_store and user_id = p_user;
  if not found then return s; end if;
  s.discount_enabled   := coalesce(o.discount_enabled, s.discount_enabled);
  s.discount_max_pct   := coalesce(o.discount_max_pct, s.discount_max_pct);
  s.discount_max_value := coalesce(o.discount_max_value, s.discount_max_value);
  s.shipping_enabled   := coalesce(o.shipping_enabled, s.shipping_enabled);
  s.shipping_mode      := coalesce(o.shipping_mode, s.shipping_mode);
  s.note_enabled       := coalesce(o.note_enabled, s.note_enabled);
  return s;
end $$;
revoke all on function public.gestor_pdv_apply_seller_rules(public.gestor_pdv_settings, uuid, uuid) from public, anon, authenticated;

-- lista (gestor): vendedores com suas regras proprias
create or replace function public.gestor_pdv_seller_rules_list(p_store uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.gestor_pdv_is_manager(p_store) then
    raise exception 'Somente o gestor pode ver as regras por vendedor';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'member_id', m.id, 'user_id', m.user_id,
      'name', coalesce(nullif(m.display_name, ''), m.email), 'email', m.email,
      'active', m.active,
      'discount_enabled', r.discount_enabled, 'discount_max_pct', r.discount_max_pct,
      'discount_max_value', r.discount_max_value, 'shipping_enabled', r.shipping_enabled,
      'shipping_mode', r.shipping_mode, 'note_enabled', r.note_enabled
    ) order by coalesce(nullif(m.display_name, ''), m.email))
    from public.store_members m
    left join public.gestor_pdv_seller_rules r on r.store_id = m.store_id and r.user_id = m.user_id
    where m.store_id = p_store and m.role = 'vendedor'
  ), '[]'::jsonb);
end $$;

-- salva (gestor): chave ausente = nao mexe; null ou vazio = volta a herdar da loja
create or replace function public.gestor_pdv_seller_rules_save(p_store uuid, p_member uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_user uuid; o public.gestor_pdv_seller_rules%rowtype;
begin
  if not public.gestor_pdv_is_manager(p_store) then
    raise exception 'Somente o gestor pode alterar as regras por vendedor';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then raise exception 'Dados inválidos'; end if;
  select m.user_id into v_user from public.store_members m
   where m.id = p_member and m.store_id = p_store and m.role = 'vendedor';
  if v_user is null then raise exception 'Vendedor não encontrado nesta loja'; end if;

  select * into o from public.gestor_pdv_seller_rules where store_id = p_store and user_id = v_user;
  if not found then o.store_id := p_store; o.user_id := v_user; end if;

  if p_data ? 'discount_enabled'   then o.discount_enabled   := nullif(p_data->>'discount_enabled', '')::boolean; end if;
  if p_data ? 'discount_max_pct'   then o.discount_max_pct   := nullif(p_data->>'discount_max_pct', '')::numeric; end if;
  if p_data ? 'discount_max_value' then o.discount_max_value := nullif(p_data->>'discount_max_value', '')::numeric; end if;
  if p_data ? 'shipping_enabled'   then o.shipping_enabled   := nullif(p_data->>'shipping_enabled', '')::boolean; end if;
  if p_data ? 'shipping_mode'      then o.shipping_mode      := nullif(p_data->>'shipping_mode', ''); end if;
  if p_data ? 'note_enabled'       then o.note_enabled       := nullif(p_data->>'note_enabled', '')::boolean; end if;

  if o.discount_max_pct is not null and (o.discount_max_pct < 0 or o.discount_max_pct > 100) then
    raise exception 'O limite em porcentagem deve ficar entre 0 e 100';
  end if;
  if o.discount_max_value is not null and o.discount_max_value < 0 then
    raise exception 'O limite em R$ não pode ser negativo';
  end if;
  if o.shipping_mode is not null and o.shipping_mode not in ('options','free') then
    raise exception 'Modo de frete inválido';
  end if;

  if o.discount_enabled is null and o.discount_max_pct is null and o.discount_max_value is null
     and o.shipping_enabled is null and o.shipping_mode is null and o.note_enabled is null then
    delete from public.gestor_pdv_seller_rules where store_id = p_store and user_id = v_user;
  else
    insert into public.gestor_pdv_seller_rules (store_id, user_id, discount_enabled, discount_max_pct,
      discount_max_value, shipping_enabled, shipping_mode, note_enabled, updated_by, updated_at)
    values (p_store, v_user, o.discount_enabled, o.discount_max_pct, o.discount_max_value,
      o.shipping_enabled, o.shipping_mode, o.note_enabled, auth.uid(), now())
    on conflict (store_id, user_id) do update set
      discount_enabled = excluded.discount_enabled, discount_max_pct = excluded.discount_max_pct,
      discount_max_value = excluded.discount_max_value, shipping_enabled = excluded.shipping_enabled,
      shipping_mode = excluded.shipping_mode, note_enabled = excluded.note_enabled,
      updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  end if;
  return public.gestor_pdv_seller_rules_list(p_store);
end $$;

revoke all on function public.gestor_pdv_seller_rules_list(uuid) from public, anon;
revoke all on function public.gestor_pdv_seller_rules_save(uuid, uuid, jsonb) from public, anon;
grant execute on function public.gestor_pdv_seller_rules_list(uuid) to authenticated;
grant execute on function public.gestor_pdv_seller_rules_save(uuid, uuid, jsonb) to authenticated;

-- patch em gestor_pdv_settings_get (vendedor recebe as regras efetivas)
do $do$
declare d text; a text := 'select * into s from public.gestor_pdv_settings where store_id = p_store;';
begin
  d := pg_get_functiondef('public.gestor_pdv_settings_get(uuid)'::regprocedure);
  if position('gestor_pdv_apply_seller_rules' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'Trecho de gestor_pdv_settings_get nao encontrado'; end if;
  execute replace(d, a, a || E'\n  if not public.gestor_pdv_is_manager(p_store) then s := public.gestor_pdv_apply_seller_rules(s, p_store, auth.uid()); end if;');
end $do$;

-- patch em gestor_pdv_sale_sync (a validacao usa as regras efetivas do vendedor)
do $do$
declare d text; a text := 'select * into v_set from public.gestor_pdv_settings where store_id = p_store;';
begin
  d := pg_get_functiondef('public.gestor_pdv_sale_sync(uuid,uuid,jsonb,numeric,numeric,jsonb,boolean,uuid,uuid,text,text,text,timestamptz,text)'::regprocedure);
  if position('gestor_pdv_apply_seller_rules' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'Trecho de gestor_pdv_sale_sync nao encontrado'; end if;
  execute replace(d, a, a || E'\n    v_set := public.gestor_pdv_apply_seller_rules(v_set, p_store, auth.uid());');
end $do$;

commit;