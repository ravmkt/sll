begin;

create table if not exists public.gestor_shipping_package_defaults (
  store_id   uuid primary key references public.stores(id) on delete cascade,
  length_cm  numeric(6,2) not null default 16  check (length_cm > 0 and length_cm <= 200),
  width_cm   numeric(6,2) not null default 11  check (width_cm  > 0 and width_cm  <= 200),
  height_cm  numeric(6,2) not null default 2   check (height_cm > 0 and height_cm <= 200),
  weight_kg  numeric(7,3) not null default 0.3 check (weight_kg > 0 and weight_kg <= 100),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.gestor_shipping_package_defaults enable row level security;
revoke all on public.gestor_shipping_package_defaults from anon, authenticated;

create or replace function public.gestor_package_defaults_get(p_store uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare r public.gestor_shipping_package_defaults; v_found boolean;
begin
  if not exists (select 1 from public.store_members sm where sm.store_id = p_store and sm.user_id = auth.uid())
     and not exists (select 1 from public.stores s where s.id = p_store and s.owner_user_id = auth.uid())
     and not public.gestor_fin_can(p_store, 'ver') then
    raise exception 'Sem acesso a esta loja';
  end if;
  select * into r from public.gestor_shipping_package_defaults where store_id = p_store;
  v_found := found;
  return jsonb_build_object(
    'saved', v_found,
    'can_edit', public.gestor_fin_can(p_store, 'editar'),
    'length_cm', coalesce(r.length_cm, 16),
    'width_cm',  coalesce(r.width_cm, 11),
    'height_cm', coalesce(r.height_cm, 2),
    'weight_kg', coalesce(r.weight_kg, 0.3));
end $$;

create or replace function public.gestor_package_defaults_save(p_store uuid, p_data jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  v_l numeric := nullif(p_data->>'length_cm', '')::numeric;
  v_w numeric := nullif(p_data->>'width_cm', '')::numeric;
  v_h numeric := nullif(p_data->>'height_cm', '')::numeric;
  v_k numeric := nullif(p_data->>'weight_kg', '')::numeric;
begin
  if not public.gestor_fin_can(p_store, 'editar') then
    raise exception 'Sem permissão para editar a embalagem padrão';
  end if;
  if coalesce(v_l, 0) <= 0 or coalesce(v_w, 0) <= 0 or coalesce(v_h, 0) <= 0 or coalesce(v_k, 0) <= 0 then
    raise exception 'Informe comprimento, largura, altura e peso maiores que zero';
  end if;
  if v_l > 200 or v_w > 200 or v_h > 200 then raise exception 'Cada medida deve ter no máximo 200 cm'; end if;
  if v_k > 100 then raise exception 'O peso deve ter no máximo 100 kg'; end if;

  insert into public.gestor_shipping_package_defaults as g (store_id, length_cm, width_cm, height_cm, weight_kg, updated_at, updated_by)
  values (p_store, v_l, v_w, v_h, v_k, now(), auth.uid())
  on conflict (store_id) do update set
    length_cm = excluded.length_cm, width_cm = excluded.width_cm, height_cm = excluded.height_cm,
    weight_kg = excluded.weight_kg, updated_at = now(), updated_by = auth.uid();
end $$;

create or replace function public.gestor_products_sem_medidas(p_store uuid, p_limit int default 50)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not exists (select 1 from public.store_members sm where sm.store_id = p_store and sm.user_id = auth.uid())
     and not exists (select 1 from public.stores s where s.id = p_store and s.owner_user_id = auth.uid())
     and not public.gestor_fin_can(p_store, 'ver') then
    raise exception 'Sem acesso a esta loja';
  end if;
  return jsonb_build_object(
    'total', (select count(*) from public.products p
               where p.store_id = p_store
                 and (coalesce(p.gross_weight_kg, 0) <= 0 or coalesce(p.width_cm, 0) <= 0
                      or coalesce(p.height_cm, 0) <= 0 or coalesce(p.depth_cm, 0) <= 0)),
    'items', coalesce((
      select jsonb_agg(x) from (
        select p.id, coalesce(to_jsonb(p)->>'name', to_jsonb(p)->>'title', '(sem nome)') as name
          from public.products p
         where p.store_id = p_store
           and (coalesce(p.gross_weight_kg, 0) <= 0 or coalesce(p.width_cm, 0) <= 0
                or coalesce(p.height_cm, 0) <= 0 or coalesce(p.depth_cm, 0) <= 0)
         order by 2
         limit least(greatest(coalesce(p_limit, 50), 1), 200)
      ) x), '[]'::jsonb));
end $$;

revoke all on function public.gestor_package_defaults_get(uuid) from public, anon;
revoke all on function public.gestor_package_defaults_save(uuid, jsonb) from public, anon;
revoke all on function public.gestor_products_sem_medidas(uuid, int) from public, anon;
grant execute on function public.gestor_package_defaults_get(uuid) to authenticated;
grant execute on function public.gestor_package_defaults_save(uuid, jsonb) to authenticated;
grant execute on function public.gestor_products_sem_medidas(uuid, int) to authenticated;

notify pgrst, 'reload schema';
commit;

select to_regclass('public.gestor_shipping_package_defaults') is not null as tabela,
       (select count(*) from pg_proc where proname in ('gestor_package_defaults_get','gestor_package_defaults_save','gestor_products_sem_medidas')) as funcoes;