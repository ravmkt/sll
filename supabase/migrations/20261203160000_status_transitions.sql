begin;

create table if not exists public.gestor_status_transitions (
  id               uuid primary key default gen_random_uuid(),
  store_id         uuid not null references public.stores(id) on delete cascade,
  order_type       text not null check (order_type in ('sale','purchase','production','service')),
  from_status_id   uuid not null references public.gestor_order_statuses(id) on delete cascade,
  to_status_id     uuid not null references public.gestor_order_statuses(id) on delete cascade,
  stock_action     text not null default 'none' check (stock_action in ('none','post','reverse')),
  accounts_action  text not null default 'none' check (accounts_action in ('none','post','reverse')),
  generate_invoice boolean not null default false,
  active           boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (from_status_id <> to_status_id),
  unique (store_id, order_type, from_status_id, to_status_id)
);
create index if not exists gestor_status_transitions_store_idx
  on public.gestor_status_transitions (store_id, order_type);

alter table public.gestor_status_transitions enable row level security;

drop policy if exists gst_select on public.gestor_status_transitions;
create policy gst_select on public.gestor_status_transitions for select to authenticated
  using (public.gestor_can(store_id, 'pedidos', 'ver'));

drop policy if exists gst_insert on public.gestor_status_transitions;
create policy gst_insert on public.gestor_status_transitions for insert to authenticated
  with check (public.gestor_pdv_is_manager(store_id));

drop policy if exists gst_update on public.gestor_status_transitions;
create policy gst_update on public.gestor_status_transitions for update to authenticated
  using (public.gestor_pdv_is_manager(store_id))
  with check (public.gestor_pdv_is_manager(store_id));

drop policy if exists gst_delete on public.gestor_status_transitions;
create policy gst_delete on public.gestor_status_transitions for delete to authenticated
  using (public.gestor_pdv_is_manager(store_id));

create or replace function public.gestor_status_transitions_list(p_store uuid, p_type text)
returns setof public.gestor_status_transitions
language plpgsql security definer set search_path to 'public' as $fn$
begin
  if not public.gestor_can(p_store, 'pedidos', 'ver') then
    raise exception 'Sem permissão';
  end if;
  return query
    select * from public.gestor_status_transitions
     where store_id = p_store and order_type = p_type;
end $fn$;
revoke all on function public.gestor_status_transitions_list(uuid, text) from public, anon;
grant execute on function public.gestor_status_transitions_list(uuid, text) to authenticated, service_role;

create or replace function public.gestor_status_transitions_save(
  p_store uuid, p_type text, p_from uuid, p_to uuid,
  p_stock text default 'none', p_accounts text default 'none',
  p_invoice boolean default false, p_active boolean default true
)
returns public.gestor_status_transitions
language plpgsql security definer set search_path to 'public' as $fn$
declare
  v_row public.gestor_status_transitions%rowtype;
begin
  if not public.gestor_pdv_is_manager(p_store) then
    raise exception 'Só o dono e os administradores configuram transições.';
  end if;
  if p_from = p_to then
    raise exception 'Origem e destino não podem ser iguais.';
  end if;
  if not exists (select 1 from public.gestor_order_statuses where id = p_from and store_id = p_store)
     or not exists (select 1 from public.gestor_order_statuses where id = p_to and store_id = p_store) then
    raise exception 'Status inválido.';
  end if;
  insert into public.gestor_status_transitions
    (store_id, order_type, from_status_id, to_status_id, stock_action, accounts_action, generate_invoice, active)
  values
    (p_store, p_type, p_from, p_to, coalesce(p_stock, 'none'), coalesce(p_accounts, 'none'),
     coalesce(p_invoice, false), coalesce(p_active, true))
  on conflict (store_id, order_type, from_status_id, to_status_id) do update set
    stock_action = excluded.stock_action,
    accounts_action = excluded.accounts_action,
    generate_invoice = excluded.generate_invoice,
    active = excluded.active,
    updated_at = now()
  returning * into v_row;
  return v_row;
end $fn$;
revoke all on function public.gestor_status_transitions_save(uuid, text, uuid, uuid, text, text, boolean, boolean) from public, anon;
grant execute on function public.gestor_status_transitions_save(uuid, text, uuid, uuid, text, text, boolean, boolean) to authenticated, service_role;

commit;

notify pgrst, 'reload schema';

-- Conferencia (copie o resultado desta celula e me envie): definicao da RPC que muda status
select pg_get_functiondef(p.oid) as definicao
  from pg_proc p
 where p.proname = 'gestor_orders_set_status';