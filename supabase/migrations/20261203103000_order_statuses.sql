-- ETAPA 1: status de pedidos por loja + orders.order_status_id/external_status + RPC gestor_order_update

create table if not exists public.gestor_order_statuses (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  name        text not null,
  tone        text not null default 'neutral'
              check (tone in ('neutral','info','success','warning','danger','brand')),
  base_stage  text null
              check (base_stage is null or base_stage in ('pending','production','separating','ready','shipped','out_for_delivery','delivered','completed')),
  is_cancel   boolean not null default false,
  is_system   boolean not null default false,
  active      boolean not null default true,
  position    integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (store_id, name)
);
create index if not exists gestor_order_statuses_store_idx on public.gestor_order_statuses (store_id, position);

alter table public.gestor_order_statuses enable row level security;

drop policy if exists gos_select on public.gestor_order_statuses;
create policy gos_select on public.gestor_order_statuses for select to authenticated
  using (public.gestor_can(store_id, 'pedidos', 'ver'));

drop policy if exists gos_insert on public.gestor_order_statuses;
create policy gos_insert on public.gestor_order_statuses for insert to authenticated
  with check (public.gestor_pdv_is_manager(store_id) and is_system = false);

drop policy if exists gos_update on public.gestor_order_statuses;
create policy gos_update on public.gestor_order_statuses for update to authenticated
  using (public.gestor_pdv_is_manager(store_id))
  with check (public.gestor_pdv_is_manager(store_id));

drop policy if exists gos_delete on public.gestor_order_statuses;
create policy gos_delete on public.gestor_order_statuses for delete to authenticated
  using (public.gestor_pdv_is_manager(store_id) and is_system = false);

-- colunas em orders
alter table public.orders add column if not exists order_status_id uuid null references public.gestor_order_statuses(id) on delete set null;
alter table public.orders add column if not exists external_status text null;
create index if not exists orders_order_status_idx on public.orders (store_id, order_status_id);

-- seed dos 8 status padrao (idempotente)
create or replace function public.gestor_order_statuses_seed(p_store uuid)
returns void language plpgsql security definer set search_path to 'public' as $fn$
begin
  insert into public.gestor_order_statuses (store_id, name, tone, base_stage, is_cancel, is_system, position)
  values
    (p_store, 'Pendente',          'warning', 'pending',    false, true, 1),
    (p_store, 'Cancelado',         'danger',  null,         true,  true, 2),
    (p_store, 'Aprovado',          'info',    'pending',    false, true, 3),
    (p_store, 'Pronto pra Retirar','brand',   'ready',      false, true, 4),
    (p_store, 'Retirado',          'success', 'completed',  false, true, 5),
    (p_store, 'Expedição',         'info',    'separating', false, true, 6),
    (p_store, 'Enviado',           'brand',   'shipped',    false, true, 7),
    (p_store, 'Finalizado',        'success', 'completed',  false, true, 8)
  on conflict (store_id, name) do nothing;
end $fn$;
revoke all on function public.gestor_order_statuses_seed(uuid) from public, anon, authenticated;

select public.gestor_order_statuses_seed(s.id) from public.stores s;

-- lista (semeia sozinha para lojas novas)
create or replace function public.gestor_order_statuses_list(p_store uuid)
returns setof public.gestor_order_statuses
language plpgsql security definer set search_path to 'public' as $fn$
begin
  if not public.gestor_can(p_store, 'pedidos', 'ver') then
    raise exception 'Sem permissão';
  end if;
  if not exists (select 1 from public.gestor_order_statuses where store_id = p_store) then
    perform public.gestor_order_statuses_seed(p_store);
  end if;
  return query select * from public.gestor_order_statuses where store_id = p_store order by position, name;
end $fn$;
grant execute on function public.gestor_order_statuses_list(uuid) to authenticated, service_role;

-- atualizacao de pedido
create or replace function public.gestor_order_update(p_store uuid, p_order uuid, p_patch jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $fn$
declare
  v_sid uuid;
  v_st  public.gestor_order_statuses%rowtype;
begin
  if not public.gestor_can(p_store, 'pedidos', 'editar') then
    raise exception 'Sem permissão para editar pedidos';
  end if;
  if not exists (select 1 from public.orders where id = p_order and store_id = p_store) then
    raise exception 'Pedido não encontrado';
  end if;

  if p_patch ? 'order_status_id' then
    v_sid := nullif(p_patch->>'order_status_id', '')::uuid;
    if v_sid is not null then
      select * into v_st from public.gestor_order_statuses
       where id = v_sid and store_id = p_store and active;
      if not found then raise exception 'Status inválido'; end if;
    end if;
    update public.orders set
      order_status_id    = v_sid,
      fulfillment_status = case when v_sid is not null and v_st.base_stage is not null then v_st.base_stage else fulfillment_status end,
      canceled_at        = case when v_sid is null then canceled_at
                                when v_st.is_cancel then coalesce(canceled_at, now())
                                else null end
     where id = p_order and store_id = p_store;
  end if;

  if p_patch ? 'internal_note' then
    update public.orders set internal_note = nullif(btrim(p_patch->>'internal_note'), '')
     where id = p_order and store_id = p_store;
  end if;

  return jsonb_build_object('ok', true, 'order_id', p_order);
end $fn$;
grant execute on function public.gestor_order_update(uuid, uuid, jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';