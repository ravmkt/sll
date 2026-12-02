-- Etapa A: CRM (public.customers, tabela do Gestor com RLS por store_id)
alter table public.customers add column if not exists profession text;
alter table public.customers add column if not exists social_links jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'customers_social_links_object_chk'
       and conrelid = 'public.customers'::regclass
  ) then
    alter table public.customers
      add constraint customers_social_links_object_chk
      check (jsonb_typeof(social_links) = 'object');
  end if;
end $$;

comment on column public.customers.profession is 'Profissao (opcional)';
comment on column public.customers.social_links is 'Redes sociais: {"instagram":"@x","facebook":"...","tiktok":"..."}';

-- Etapa B: frete no pedido (service_id da operadora; nulo em pedidos importados/antigos)
alter table public.orders add column if not exists shipping_service_id integer;
comment on column public.orders.shipping_service_id is 'ID do servico na operadora (ex: service_id do Melhor Envio)';