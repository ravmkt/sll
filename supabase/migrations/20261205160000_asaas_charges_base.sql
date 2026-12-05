begin;

-- 0) Conferidor: aborta se faltar base
do $$
begin
  if to_regclass('public.stores') is null then raise exception 'Falta public.stores'; end if;
  if to_regclass('public.orders') is null then raise exception 'Falta public.orders'; end if;
  if to_regclass('public.order_payments') is null then raise exception 'Falta public.order_payments'; end if;
  if to_regprocedure('public.gestor_can(uuid,text,text)') is null then raise exception 'Falta public.gestor_can(uuid,text,text)'; end if;
  if to_regprocedure('public.gestor_pdv_is_manager(uuid)') is null then raise exception 'Falta public.gestor_pdv_is_manager(uuid)'; end if;
end $$;

-- 1) updated_at
create or replace function public.gestor_fin_touch_updated_at()
returns trigger language plpgsql as $f$
begin
  new.updated_at := now();
  return new;
end $f$;

-- 2) Cobrancas do gateway (escrita so por service_role / Edge Function)
create table if not exists public.gestor_fin_charges (
  id               uuid primary key default gen_random_uuid(),
  store_id         uuid not null references public.stores(id) on delete cascade,
  order_id         uuid references public.orders(id) on delete set null,
  channel          text not null default 'pdv',
  provider         text not null default 'asaas',
  environment      text not null default 'sandbox' check (environment in ('sandbox','production')),
  method           text not null check (method in ('pix','card','boleto','link')),
  installments     integer not null default 1 check (installments >= 1),
  external_id      text,
  external_url     text,
  pix_payload      text,
  gross_amount     numeric(14,2) not null check (gross_amount > 0),
  fee_amount       numeric(14,2) check (fee_amount is null or fee_amount >= 0),
  net_amount       numeric(14,2),
  fee_source       text check (fee_source in ('gateway','estimated','manual')),
  status           text not null default 'pending'
                   check (status in ('pending','confirmed','received','overdue','refunded','canceled','failed')),
  due_at           timestamptz,
  paid_at          timestamptz,
  raw              jsonb,
  created_by       uuid default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create unique index if not exists ux_fin_charges_external
  on public.gestor_fin_charges (store_id, provider, external_id) where external_id is not null;
create index if not exists ix_fin_charges_store_status on public.gestor_fin_charges (store_id, status, created_at desc);
create index if not exists ix_fin_charges_order on public.gestor_fin_charges (order_id) where order_id is not null;

drop trigger if exists trg_fin_charges_touch on public.gestor_fin_charges;
create trigger trg_fin_charges_touch before update on public.gestor_fin_charges
  for each row execute function public.gestor_fin_touch_updated_at();

-- 3) Eventos de webhook (idempotencia por provider + event_id). Tabela propria: nao usa erp.webhook_events
create table if not exists public.gestor_fin_charge_events (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid references public.stores(id) on delete cascade,
  charge_id    uuid references public.gestor_fin_charges(id) on delete set null,
  provider     text not null default 'asaas',
  event_id     text not null,
  event_type   text not null,
  external_id  text,
  payload      jsonb not null,
  received_at  timestamptz not null default now(),
  processed_at timestamptz,
  error        text
);
create unique index if not exists ux_fin_events_idem on public.gestor_fin_charge_events (provider, event_id);
create index if not exists ix_fin_events_charge on public.gestor_fin_charge_events (charge_id);

-- 4) Config do provedor por loja (sem segredos: a chave fica no Vault)
create table if not exists public.gestor_fin_provider_settings (
  store_id        uuid not null references public.stores(id) on delete cascade,
  provider        text not null,
  environment     text not null default 'sandbox' check (environment in ('sandbox','production')),
  enabled         boolean not null default false,
  webhook_status  text not null default 'pending' check (webhook_status in ('pending','active','error')),
  fees_source     text check (fees_source in ('gateway','manual')),
  fees_synced_at  timestamptz,
  updated_at      timestamptz not null default now(),
  primary key (store_id, provider)
);
drop trigger if exists trg_fin_provider_touch on public.gestor_fin_provider_settings;
create trigger trg_fin_provider_touch before update on public.gestor_fin_provider_settings
  for each row execute function public.gestor_fin_touch_updated_at();

-- 5) Config de pagamento por canal (Pix fixo x gateway; marcador de maquininha)
create table if not exists public.gestor_channel_payment_settings (
  store_id          uuid not null references public.stores(id) on delete cascade,
  channel           text not null,
  pix_mode          text not null default 'static' check (pix_mode in ('static','gateway')),
  has_card_terminal boolean not null default false,
  updated_at        timestamptz not null default now(),
  primary key (store_id, channel)
);
drop trigger if exists trg_channel_pay_touch on public.gestor_channel_payment_settings;
create trigger trg_channel_pay_touch before update on public.gestor_channel_payment_settings
  for each row execute function public.gestor_fin_touch_updated_at();

-- 6) Valor pago, taxa e liquido em cada pagamento
alter table public.order_payments
  add column if not exists gross_amount numeric(14,2),
  add column if not exists fee_amount numeric(14,2),
  add column if not exists net_amount numeric(14,2),
  add column if not exists fee_source text,
  add column if not exists gateway_provider text,
  add column if not exists gateway_charge_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'order_payments_fee_source_chk') then
    alter table public.order_payments
      add constraint order_payments_fee_source_chk
      check (fee_source is null or fee_source in ('gateway','estimated','manual'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'order_payments_gateway_charge_fk') then
    alter table public.order_payments
      add constraint order_payments_gateway_charge_fk
      foreign key (gateway_charge_id) references public.gestor_fin_charges(id) on delete set null;
  end if;
end $$;

create index if not exists ix_order_payments_gateway_charge
  on public.order_payments (gateway_charge_id) where gateway_charge_id is not null;

-- 7) RLS (todas as tabelas novas)
alter table public.gestor_fin_charges            enable row level security;
alter table public.gestor_fin_charge_events      enable row level security;
alter table public.gestor_fin_provider_settings  enable row level security;
alter table public.gestor_channel_payment_settings enable row level security;

drop policy if exists fin_charges_select on public.gestor_fin_charges;
create policy fin_charges_select on public.gestor_fin_charges
  for select to authenticated using (public.gestor_can(store_id, 'pedidos', 'editar'));

drop policy if exists fin_events_select on public.gestor_fin_charge_events;
create policy fin_events_select on public.gestor_fin_charge_events
  for select to authenticated using (store_id is not null and public.gestor_pdv_is_manager(store_id));

drop policy if exists fin_provider_select on public.gestor_fin_provider_settings;
create policy fin_provider_select on public.gestor_fin_provider_settings
  for select to authenticated using (public.gestor_can(store_id, 'pedidos', 'editar'));

drop policy if exists channel_pay_select on public.gestor_channel_payment_settings;
create policy channel_pay_select on public.gestor_channel_payment_settings
  for select to authenticated using (public.gestor_can(store_id, 'pedidos', 'editar'));

-- Escrita: nenhuma policy para authenticated (so service_role e RPCs abaixo)
revoke all on public.gestor_fin_charges, public.gestor_fin_charge_events,
              public.gestor_fin_provider_settings, public.gestor_channel_payment_settings from anon, authenticated;
grant select on public.gestor_fin_charges, public.gestor_fin_charge_events,
                public.gestor_fin_provider_settings, public.gestor_channel_payment_settings to authenticated;
grant all on public.gestor_fin_charges, public.gestor_fin_charge_events,
             public.gestor_fin_provider_settings, public.gestor_channel_payment_settings to service_role;

-- 8) RPC: configurar pagamento do canal (so gestor)
create or replace function public.gestor_channel_payment_set(
  p_store uuid, p_channel text, p_pix_mode text, p_has_terminal boolean)
returns public.gestor_channel_payment_settings
language plpgsql security definer set search_path = public as $f$
declare
  v_ch  text := btrim(coalesce(p_channel, ''));
  v_row public.gestor_channel_payment_settings;
begin
  if not public.gestor_pdv_is_manager(p_store) then
    raise exception 'Sem permissao para configurar pagamentos desta loja';
  end if;
  if v_ch = '' then raise exception 'Canal obrigatorio'; end if;
  if p_pix_mode not in ('static','gateway') then raise exception 'Modo de Pix invalido'; end if;

  insert into public.gestor_channel_payment_settings (store_id, channel, pix_mode, has_card_terminal)
  values (p_store, v_ch, p_pix_mode, coalesce(p_has_terminal, false))
  on conflict (store_id, channel) do update
    set pix_mode = excluded.pix_mode,
        has_card_terminal = excluded.has_card_terminal
  returning * into v_row;
  return v_row;
end $f$;

revoke all on function public.gestor_channel_payment_set(uuid, text, text, boolean) from public, anon;
grant execute on function public.gestor_channel_payment_set(uuid, text, text, boolean) to authenticated, service_role;

commit;
notify pgrst, 'reload schema';

-- 9) Conferencia (somente leitura): me envie este resultado
select item, detalhe from (
  select 1 as o, 'tabelas novas' as item,
         (select string_agg(c.relname || ' rls=' || c.relrowsecurity, ' | ' order by c.relname)
            from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public'
             and c.relname in ('gestor_fin_charges','gestor_fin_charge_events','gestor_fin_provider_settings','gestor_channel_payment_settings')) as detalhe
  union all
  select 2, 'order_payments colunas',
         (select string_agg(column_name || ':' || data_type, ', ' order by ordinal_position)
            from information_schema.columns where table_schema = 'public' and table_name = 'order_payments')
  union all
  select 3, 'tabelas de taxas/gateways',
         (select string_agg(table_name, ', ' order by table_name)
            from information_schema.tables
           where table_schema = 'public' and (table_name ilike '%fee%' or table_name ilike '%gateway%' or table_name ilike '%fin_%'))
  union all
  select 4, 'gestor_fin_secret_put',
         (select string_agg(pg_get_functiondef(p.oid), E'\n----\n')
            from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('gestor_fin_secret_put','gestor_fin_secret_get','gestor_fin_secret_status'))
) t order by o;