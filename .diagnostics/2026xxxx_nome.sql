-- ============================================================================
-- SLL HUB - cria as tabelas erp que public.gestor_channels_list ja referenciava
-- Origem: funcoes de canais chamavam erp.channel_availability_rules e
-- erp.product_channels sem nenhuma migration que as criasse (erro 42P01 -> 404).
-- Idempotente: seguro em banco novo e em banco que ja tem as tabelas.
-- ============================================================================

create table if not exists erp.channel_availability_rules (
  id            uuid primary key default gen_random_uuid(),
  store_id      uuid not null,
  channel       text not null,
  ceiling       integer,
  reserve       integer not null default 0,
  active        boolean not null default false,
  warehouse_ids uuid[]  not null default '{}'::uuid[],
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint channel_availability_rules_ceiling_positive check (ceiling is null or ceiling >= 1),
  constraint channel_availability_rules_reserve_positive check (reserve >= 0)
);

create unique index if not exists uq_channel_availability_rules
  on erp.channel_availability_rules (store_id, channel);
create index if not exists idx_channel_avail_store
  on erp.channel_availability_rules (store_id);

create table if not exists erp.product_channels (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null,
  product_id uuid not null,
  channel    text not null,
  status     text not null default 'linked',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists uq_product_channels
  on erp.product_channels (store_id, product_id, channel);
create index if not exists idx_product_channels_store
  on erp.product_channels (store_id);
create index if not exists idx_product_channels_product
  on erp.product_channels (product_id);

alter table erp.channel_availability_rules enable row level security;
alter table erp.product_channels           enable row level security;

drop policy if exists car_select on erp.channel_availability_rules;
create policy car_select on erp.channel_availability_rules
  for select to authenticated using (public.is_store_owner_or_member(store_id));

drop policy if exists car_write on erp.channel_availability_rules;
create policy car_write on erp.channel_availability_rules
  for all to authenticated
  using (public.is_store_owner_or_member(store_id))
  with check (public.is_store_owner_or_member(store_id));

drop policy if exists pc_select on erp.product_channels;
create policy pc_select on erp.product_channels
  for select to authenticated using (public.is_store_owner_or_member(store_id));

drop policy if exists pc_write on erp.product_channels;
create policy pc_write on erp.product_channels
  for all to authenticated
  using (public.is_store_owner_or_member(store_id))
  with check (public.is_store_owner_or_member(store_id));

grant usage on schema erp to authenticated, service_role;
grant select, insert, update, delete on erp.channel_availability_rules to authenticated;
grant select, insert, update, delete on erp.product_channels           to authenticated;
grant all on erp.channel_availability_rules to service_role;
grant all on erp.product_channels           to service_role;

-- herda os limites que ja viviam em channel_stock_rules (display_cap -> ceiling)
insert into erp.channel_availability_rules (store_id, channel, ceiling, reserve, active, warehouse_ids)
select r.store_id, r.channel, r.display_cap, coalesce(r.reserve, 0),
       (r.channel = 'yampi'), coalesce(r.warehouse_ids, '{}'::uuid[])
from erp.channel_stock_rules r
on conflict (store_id, channel) do nothing;

notify pgrst, 'reload schema';
