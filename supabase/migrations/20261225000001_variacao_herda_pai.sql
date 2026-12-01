begin;

alter table public.product_variants
  add column if not exists image_url text,
  add column if not exists price_inherit boolean not null default false;

-- Variacao com price_inherit = true sempre grava o preco atual do pai
create or replace function public.trg_variant_inherit_price()
returns trigger language plpgsql as $$
begin
  if new.price_inherit then
    select p.price into new.price from public.products p where p.id = new.product_id;
  end if;
  return new;
end $$;

drop trigger if exists trg_variant_inherit_price on public.product_variants;
create trigger trg_variant_inherit_price
  before insert or update of price_inherit, price, product_id on public.product_variants
  for each row execute function public.trg_variant_inherit_price();

-- Mudou o preco do pai: propaga para as variacoes que herdam
create or replace function public.trg_product_price_to_variants()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.price is distinct from old.price then
    update public.product_variants
       set price = new.price, updated_at = now()
     where product_id = new.id and price_inherit;
  end if;
  return new;
end $$;

drop trigger if exists trg_product_price_to_variants on public.products;
create trigger trg_product_price_to_variants
  after update of price on public.products
  for each row execute function public.trg_product_price_to_variants();

-- Valor efetivo (variacao, senao pai) para PDV, frete e widget
create or replace view public.product_variants_effective
with (security_invoker = true) as
select
  v.id, v.store_id, v.product_id, v.sku,
  coalesce(v.image_url, p.image_url) as image_url,
  coalesce(v.price, p.price) as price,
  v.sale_price,
  coalesce(
    v.weight_g,
    case
      when coalesce(p.gross_weight_kg, 0) > 0 then round(p.gross_weight_kg * 1000)::int
      when coalesce(p.net_weight_kg, 0) > 0 then round(p.net_weight_kg * 1000)::int
    end
  ) as weight_g,
  coalesce(v.width_cm, p.width_cm) as width_cm,
  coalesce(v.height_cm, p.height_cm) as height_cm,
  coalesce(v.length_cm, p.depth_cm) as length_cm
from public.product_variants v
join public.products p on p.id = v.product_id;

grant select on public.product_variants_effective to authenticated;

commit;