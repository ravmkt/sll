-- Catalogo de fretes do Gestor + vinculos (texto bruto da Yampi -> frete cadastrado)

create table if not exists public.gestor_shipping_methods (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null,
  carrier text,
  kind text not null default 'outro'
    check (kind in ('frete_simples','correios','jt','melhor_envio','retirada','outro')),
  shipping_option_id uuid references public.gestor_shipping_options(id) on delete set null,
  tracking_url text,            -- ex.: https://site/rastreio?codigo={code}
  active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists gestor_shipping_methods_name_uq
  on public.gestor_shipping_methods (store_id, lower(name));

create table if not exists public.gestor_shipping_aliases (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  method_id uuid not null references public.gestor_shipping_methods(id) on delete cascade,
  raw_provider text not null default '',
  raw_service text not null,
  provider_key text generated always as (lower(btrim(raw_provider))) stored,
  service_key text generated always as (lower(btrim(raw_service))) stored,
  source text not null default 'yampi',
  created_at timestamptz not null default now(),
  constraint gestor_shipping_aliases_uq unique (store_id, provider_key, service_key)
);
create index if not exists gestor_shipping_aliases_method_idx
  on public.gestor_shipping_aliases (method_id);

create or replace function public.gestor_shipping_touch()
returns trigger language plpgsql as $f$
begin new.updated_at := now(); return new; end $f$;

drop trigger if exists trg_gestor_shipping_methods_touch on public.gestor_shipping_methods;
create trigger trg_gestor_shipping_methods_touch
  before update on public.gestor_shipping_methods
  for each row execute function public.gestor_shipping_touch();

-- RLS: leitura com permissao de expedicao; escrita so gestor
alter table public.gestor_shipping_methods enable row level security;
alter table public.gestor_shipping_aliases enable row level security;

drop policy if exists gsm_sel on public.gestor_shipping_methods;
create policy gsm_sel on public.gestor_shipping_methods for select to authenticated
  using (public.gestor_can(store_id, 'expedicao', 'ver'));
drop policy if exists gsm_all on public.gestor_shipping_methods;
create policy gsm_all on public.gestor_shipping_methods for all to authenticated
  using (public.gestor_pdv_is_manager(store_id))
  with check (public.gestor_pdv_is_manager(store_id));

drop policy if exists gsa_sel on public.gestor_shipping_aliases;
create policy gsa_sel on public.gestor_shipping_aliases for select to authenticated
  using (public.gestor_can(store_id, 'expedicao', 'ver'));
drop policy if exists gsa_all on public.gestor_shipping_aliases;
create policy gsa_all on public.gestor_shipping_aliases for all to authenticated
  using (public.gestor_pdv_is_manager(store_id))
  with check (public.gestor_pdv_is_manager(store_id));

grant select, insert, update, delete on public.gestor_shipping_methods to authenticated;
grant select, insert, update, delete on public.gestor_shipping_aliases to authenticated;

-- Fretes sem vinculo (texto bruto, quantidade, pedido de exemplo)
create or replace function public.gestor_shipping_unlinked(p_store uuid)
returns table (shipping_provider text, shipping_service text, pedidos bigint, ultimo timestamptz, pedido_exemplo uuid)
language plpgsql stable security definer set search_path = public as $f$
begin
  if not public.gestor_can(p_store, 'expedicao', 'ver') then
    raise exception 'Sem permissao nesta loja';
  end if;
  return query
  select o.shipping_provider, o.shipping_service, count(*)::bigint,
         max(o.created_at), (array_agg(o.id order by o.created_at desc))[1]
    from public.orders o
   where o.store_id = p_store
     and nullif(btrim(coalesce(o.shipping_service, '')), '') is not null
     and not exists (
       select 1 from public.gestor_shipping_aliases a
        where a.store_id = p_store
          and a.provider_key = lower(btrim(coalesce(o.shipping_provider, '')))
          and a.service_key = lower(btrim(o.shipping_service)))
   group by o.shipping_provider, o.shipping_service
   order by 3 desc;
end $f$;

-- Vincula (ou re-vincula) um texto bruto a um frete cadastrado
create or replace function public.gestor_shipping_link(p_store uuid, p_provider text, p_service text, p_method uuid)
returns uuid
language plpgsql security definer set search_path = public as $f$
declare v_id uuid;
begin
  if not public.gestor_pdv_is_manager(p_store) then
    raise exception 'Apenas o gestor pode vincular fretes';
  end if;
  if nullif(btrim(coalesce(p_service, '')), '') is null then
    raise exception 'Texto do frete vazio';
  end if;
  if not exists (select 1 from public.gestor_shipping_methods where id = p_method and store_id = p_store) then
    raise exception 'Frete cadastrado nao encontrado nesta loja';
  end if;
  insert into public.gestor_shipping_aliases (store_id, method_id, raw_provider, raw_service)
  values (p_store, p_method, coalesce(btrim(p_provider), ''), btrim(p_service))
  on conflict (store_id, provider_key, service_key) do update set method_id = excluded.method_id
  returning id into v_id;
  return v_id;
end $f$;

grant execute on function public.gestor_shipping_unlinked(uuid) to authenticated;
grant execute on function public.gestor_shipping_link(uuid, text, text, uuid) to authenticated;

-- Frete normalizado de cada pedido (vale para pedidos antigos e futuros)
create or replace view public.gestor_orders_shipping_method
with (security_invoker = true) as
select o.id as order_id, o.store_id, m.id as method_id, m.name as method_name,
       m.carrier, m.kind, m.tracking_url
  from public.orders o
  join public.gestor_shipping_aliases a
    on a.store_id = o.store_id
   and a.provider_key = lower(btrim(coalesce(o.shipping_provider, '')))
   and a.service_key = lower(btrim(coalesce(o.shipping_service, '')))
  join public.gestor_shipping_methods m on m.id = a.method_id;
grant select on public.gestor_orders_shipping_method to authenticated;

-- Carga inicial da sua loja (so os vinculos claros; FRETE PADRAO e ME_STANDARD_33 ficam sem vinculo)
do $seed$
declare
  s uuid := '955ce943-52b4-4876-802c-e4afe5e9c4c8';
  m_eco uuid; m_ret uuid; m_jt uuid; m_pac uuid; m_sedex uuid;
begin
  if not exists (select 1 from public.stores where id = s) then return; end if;

  insert into public.gestor_shipping_methods (store_id, name, carrier, kind, shipping_option_id, sort_order) values
    (s, 'Frete simples Econômico', 'Própria', 'frete_simples', (select id from public.gestor_shipping_options where id = (select id from public.gestor_shipping_options where id = '8403bc11-56c7-48d5-b1f5-cc9769620cf0')), 1),
    (s, 'Retirada na loja', 'Própria', 'retirada', (select id from public.gestor_shipping_options where id = (select id from public.gestor_shipping_options where id = '4585a4ce-2277-4b39-813a-9b6fb3659d72')), 2),
    (s, 'J&T Express', 'J&T Express', 'jt', null, 3),
    (s, 'Correios PAC', 'Correios', 'correios', null, 4),
    (s, 'Correios SEDEX', 'Correios', 'correios', null, 5)
  on conflict (store_id, lower(name)) do nothing;

  select id into m_eco   from public.gestor_shipping_methods where store_id = s and lower(name) = lower('Frete simples Econômico');
  select id into m_ret   from public.gestor_shipping_methods where store_id = s and lower(name) = lower('Retirada na loja');
  select id into m_jt    from public.gestor_shipping_methods where store_id = s and lower(name) = lower('J&T Express');
  select id into m_pac   from public.gestor_shipping_methods where store_id = s and lower(name) = lower('Correios PAC');
  select id into m_sedex from public.gestor_shipping_methods where store_id = s and lower(name) = lower('Correios SEDEX');

  insert into public.gestor_shipping_aliases (store_id, method_id, raw_provider, raw_service)
  select s, v.mid, v.prov, v.serv from (values
    (m_eco,   '',              'FRETE ECONÔMICO'),
    (m_eco,   '',              'FRETE PROMOCIONAL'),
    (m_eco,   'Frete simples', 'Economico'),
    (m_ret,   '',              'RETIRADA EM RETIRE NA LOJA'),
    (m_ret,   'Frete simples', 'Retirada'),
    (m_jt,    '',              'J&T EXPRESS'),
    (m_jt,    '',              'STANDARD_JTEXPRESS'),
    (m_pac,   '',              'ME_PAC_1'),
    (m_pac,   '',              'PAC_CORREIOS'),
    (m_pac,   'Correios',      'PAC'),
    (m_sedex, '',              'ME_SEDEX_2')
  ) as v(mid, prov, serv)
  where v.mid is not null
  on conflict (store_id, provider_key, service_key) do nothing;
end $seed$;

notify pgrst, 'reload schema';