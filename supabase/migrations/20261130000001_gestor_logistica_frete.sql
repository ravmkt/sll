begin;

create table if not exists public.gestor_shipping_options (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  label text not null check (btrim(label) <> ''),
  amount numeric(12,2) not null check (amount >= 0),
  active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ix_gestor_shipping_options_store on public.gestor_shipping_options (store_id, sort_order);
alter table public.gestor_shipping_options enable row level security;

-- Importa as opcoes que ja estavam nas regras do PDV (sem duplicar)
insert into public.gestor_shipping_options (store_id, label, amount, sort_order)
select s.store_id, btrim(o.e->>'label'), (o.e->>'value')::numeric, (o.n - 1)::int
from public.gestor_pdv_settings s
cross join lateral jsonb_array_elements(s.shipping_options) with ordinality as o(e, n)
where jsonb_typeof(s.shipping_options) = 'array'
  and btrim(coalesce(o.e->>'label', '')) <> ''
  and (o.e->>'value') ~ '^[0-9]+(\.[0-9]+)?$'
  and not exists (
    select 1 from public.gestor_shipping_options x
    where x.store_id = s.store_id and lower(x.label) = lower(btrim(o.e->>'label'))
  );

-- Espelha as opcoes ativas em gestor_pdv_settings.shipping_options
-- (o PDV e a validacao da venda no servidor continuam lendo de la, sem mudar)
create or replace function public.gestor_shipping_sync_settings(p_store uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('label', label, 'value', amount) order by sort_order, label), '[]'::jsonb)
    into v
  from public.gestor_shipping_options
  where store_id = p_store and active;

  update public.gestor_pdv_settings set shipping_options = v, updated_at = now() where store_id = p_store;
  if not found then
    insert into public.gestor_pdv_settings (store_id, shipping_options) values (p_store, v);
  end if;
end $$;

create or replace function public.gestor_shipping_options_list(p_store uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_mgr boolean := coalesce(public.gestor_pdv_is_manager(p_store), false);
begin
  return jsonb_build_object(
    'can_edit', v_mgr,
    'options', case when v_mgr then coalesce((
        select jsonb_agg(jsonb_build_object('id', id, 'label', label, 'value', amount, 'active', active) order by sort_order, label)
        from public.gestor_shipping_options where store_id = p_store
      ), '[]'::jsonb) else '[]'::jsonb end
  );
end $$;

create or replace function public.gestor_shipping_options_save(p_store uuid, p_options jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o jsonb;
  v_label text;
  v_val numeric;
  v_id uuid;
  v_act boolean;
  v_keep uuid[] := '{}';
  v_seen text[] := '{}';
  v_i int := 0;
begin
  if not coalesce(public.gestor_pdv_is_manager(p_store), false) then
    raise exception 'Somente o dono e os administradores alteram a logística.' using errcode = '42501';
  end if;
  if p_options is null or jsonb_typeof(p_options) <> 'array' then raise exception 'Opções de frete inválidas'; end if;
  if jsonb_array_length(p_options) > 20 then raise exception 'Máximo de 20 opções de frete'; end if;

  for o in select value from jsonb_array_elements(p_options) loop
    v_label := btrim(coalesce(o->>'label', ''));
    begin v_val := (o->>'value')::numeric; exception when others then v_val := null; end;
    if v_label = '' or v_val is null or v_val < 0 or v_val > 9999999 then
      raise exception 'Cada opção de frete precisa de nome e valor (R$) válidos';
    end if;
    if lower(v_label) = any(v_seen) then raise exception 'A opção de frete "%" está repetida.', v_label; end if;
    v_seen := v_seen || lower(v_label);
  end loop;

  for o in select value from jsonb_array_elements(p_options) loop
    v_i := v_i + 1;
    v_label := btrim(o->>'label');
    v_val := round((o->>'value')::numeric, 2);
    begin v_act := coalesce((o->>'active')::boolean, true); exception when others then v_act := true; end;
    begin v_id := nullif(o->>'id', '')::uuid; exception when others then v_id := null; end;

    if v_id is not null and exists (select 1 from public.gestor_shipping_options where id = v_id and store_id = p_store) then
      update public.gestor_shipping_options
        set label = v_label, amount = v_val, active = v_act, sort_order = v_i, updated_at = now()
      where id = v_id;
    else
      insert into public.gestor_shipping_options (store_id, label, amount, active, sort_order)
      values (p_store, v_label, v_val, v_act, v_i) returning id into v_id;
    end if;
    v_keep := v_keep || v_id;
  end loop;

  delete from public.gestor_shipping_options where store_id = p_store and not (id = any(v_keep));
  perform public.gestor_shipping_sync_settings(p_store);
  return public.gestor_shipping_options_list(p_store);
end $$;

revoke all on function public.gestor_shipping_sync_settings(uuid) from public, anon, authenticated;
revoke all on function public.gestor_shipping_options_list(uuid) from public, anon;
revoke all on function public.gestor_shipping_options_save(uuid, jsonb) from public, anon;
grant execute on function public.gestor_shipping_options_list(uuid) to authenticated;
grant execute on function public.gestor_shipping_options_save(uuid, jsonb) to authenticated;

commit;