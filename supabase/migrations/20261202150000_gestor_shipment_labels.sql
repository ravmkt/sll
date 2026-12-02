-- Parte 2: etiquetas de frete (Melhor Envio). Escrita somente via edge function (service_role).
create table if not exists public.gestor_shipment_labels (
  id                uuid primary key default gen_random_uuid(),
  store_id          uuid not null references public.stores(id) on delete cascade,
  order_id          uuid not null references public.orders(id) on delete cascade,
  provider          text not null default 'melhor_envio',
  provider_order_id text,
  service_id        integer,
  service_name      text,
  price             numeric(12,2),
  status            text not null default 'cart'
                    check (status in ('cart','paid','generated','printed','posted','cancelled','error')),
  tracking_code     text,
  protocol          text,
  label_url         text,
  error_message     text,
  purchased_at      timestamptz,
  printed_at        timestamptz,
  created_by        uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists gestor_shipment_labels_store_idx
  on public.gestor_shipment_labels (store_id, created_at desc);
create index if not exists gestor_shipment_labels_order_idx
  on public.gestor_shipment_labels (order_id);

-- no maximo uma etiqueta ativa por pedido
create unique index if not exists gestor_shipment_labels_one_active
  on public.gestor_shipment_labels (order_id)
  where status not in ('cancelled','error');

alter table public.gestor_shipment_labels enable row level security;

drop policy if exists gestor_shipment_labels_select on public.gestor_shipment_labels;
create policy gestor_shipment_labels_select on public.gestor_shipment_labels
  for select to authenticated
  using (exists (
    select 1 from public.store_members m
    where m.store_id = gestor_shipment_labels.store_id
      and m.user_id = auth.uid()
      and coalesce(m.active, true)
  ));

-- sem policy de insert/update/delete para authenticated: so a edge function (service_role) escreve.
grant select on public.gestor_shipment_labels to authenticated;
grant all on public.gestor_shipment_labels to service_role;

notify pgrst, 'reload schema';