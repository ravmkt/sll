begin;

-- 1) Frete vinculado ao pedido (nulo = sem vinculo; pedidos antigos ficam como estao)
alter table public.orders
  add column if not exists shipping_method_id uuid
  references public.gestor_shipping_methods(id) on delete set null;

create index if not exists orders_shipping_method_idx
  on public.orders (store_id, shipping_method_id)
  where shipping_method_id is not null;

comment on column public.orders.shipping_method_id is
  'Frete do catalogo (gestor_shipping_methods) resolvido pelos vinculos no momento em que o pedido grava o frete. Nulo = sem vinculo.';

-- 2) Trigger: preenche so quando vazio e so se existir vinculo (nao adivinha)
create or replace function public.gestor_orders_set_shipping_method()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if new.shipping_method_id is null
     and nullif(btrim(coalesce(new.shipping_service, '')), '') is not null then
    select a.method_id into new.shipping_method_id
      from public.gestor_shipping_aliases a
     where a.store_id = new.store_id
       and a.provider_key = lower(btrim(coalesce(new.shipping_provider, '')))
       and a.service_key  = lower(btrim(new.shipping_service))
     limit 1;
  end if;
  return new;
end $fn$;

revoke all on function public.gestor_orders_set_shipping_method() from public, anon, authenticated;

drop trigger if exists trg_orders_set_shipping_method on public.orders;
create trigger trg_orders_set_shipping_method
  before insert or update of shipping_provider, shipping_service on public.orders
  for each row
  when (new.shipping_method_id is null)
  execute function public.gestor_orders_set_shipping_method();

-- 3) Expedicao: prefere o vinculo gravado no pedido; se vazio, cai no alias (como hoje).
--    Le a definicao atual da funcao e troca so o join. Aborta sem gravar se o trecho nao existir.
do $do$
declare
  d text;
  d2 text;
  old_join constant text := 'left join public.gestor_shipping_methods m on m.id = a.method_id';
  new_join constant text := 'left join public.gestor_shipping_methods m on m.id = coalesce(o.shipping_method_id, a.method_id)';
begin
  select pg_get_functiondef(p.oid) into d
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'gestor_expedicao_list' and p.prokind = 'f'
   limit 1;

  if d is null then
    raise exception 'gestor_expedicao_list nao encontrada';
  end if;

  if position('coalesce(o.shipping_method_id, a.method_id)' in d) > 0 then
    raise notice 'gestor_expedicao_list ja usa shipping_method_id (nada a fazer)';
    return;
  end if;

  if position(old_join in d) = 0 then
    raise exception 'Trecho do join de gestor_expedicao_list nao encontrado. Nada foi alterado; me envie a definicao atual.';
  end if;

  d2 := replace(d, old_join, new_join);
  execute d2;
end $do$;

notify pgrst, 'reload schema';

commit;