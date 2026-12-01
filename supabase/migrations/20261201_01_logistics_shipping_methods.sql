-- ============================================================
-- Migração: estrutura base de logística + frete simples
-- Executar no: Supabase SQL Editor
-- ============================================================

create schema if not exists logistics;

-- Renomeia tabela legada, se existir
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'logistics' and table_name = 'counter_shipping_options'
  ) then
    alter table logistics.counter_shipping_options rename to shipping_methods;
  end if;
end $$;

-- Métodos de frete da loja
create table if not exists logistics.shipping_methods (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  type text not null check (type in (
    'simple',          -- Frete simples (antigo balcão)
    'spreadsheet',     -- Frete por planilha de CEP
    'api',             -- Frete por API genérica
    'pickup',          -- Retirada na loja
    'free_shipping',   -- Regra de frete grátis
    'correios',        -- Correios com contrato
    'melhor_envio',    -- Melhor Envio
    'fixed',           -- Frete fixo por região
    'international'    -- Frete internacional
  )),
  name text not null,
  price numeric(12,2),
  delivery_days int,
  is_active boolean not null default true,
  metadata jsonb default '{}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Isolamento por loja (RLS)
alter table logistics.shipping_methods enable row level security;

drop policy if exists "shipping_methods_store_isolation" on logistics.shipping_methods;

create policy "shipping_methods_store_isolation"
on logistics.shipping_methods
for all
to authenticated
using (
  store_id = coalesce(
    (select current_setting('app.current_store_id', true))::uuid,
    store_id
  )
)
with check (
  store_id = coalesce(
    (select current_setting('app.current_store_id', true))::uuid,
    store_id
  )
);

-- Trigger de updated_at
create or replace function logistics.set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists shipping_methods_updated_at on logistics.shipping_methods;
create trigger shipping_methods_updated_at
before update on logistics.shipping_methods
for each row execute function logistics.set_updated_at();

-- Índices
create index if not exists idx_shipping_methods_store on logistics.shipping_methods(store_id);
create index if not exists idx_shipping_methods_type on logistics.shipping_methods(type);