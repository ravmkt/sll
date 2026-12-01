begin;

create or replace function public.gestor_pdv_customer_address_get(p_store uuid, p_customer uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r public.customers%rowtype;
begin
  if not (public.gestor_can(p_store, 'pedidos', 'editar') or public.gestor_can(p_store, 'pedidos', 'ver')) then
    raise exception 'Sem acesso a esta loja' using errcode = '42501';
  end if;
  select * into r from public.customers where id = p_customer and store_id = p_store;
  if not found then return null; end if;
  return jsonb_build_object(
    'zip', r.zip, 'street', r.street, 'number', r.number, 'complement', r.complement,
    'district', r.district, 'city', r.city, 'state', r.state);
end $$;

create or replace function public.gestor_pdv_customer_address_set(p_store uuid, p_customer uuid, p_address jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_zip text;
begin
  if not public.gestor_can(p_store, 'pedidos', 'editar') then
    raise exception 'Sem permissão nesta loja' using errcode = '42501';
  end if;
  if p_address is null or jsonb_typeof(p_address) <> 'object' then
    raise exception 'Endereço inválido';
  end if;
  v_zip := regexp_replace(coalesce(p_address->>'zip', ''), '\D', '', 'g');
  if length(v_zip) <> 8 then raise exception 'CEP inválido'; end if;

  update public.customers set
    zip        = substr(v_zip, 1, 5) || '-' || substr(v_zip, 6, 3),
    street     = nullif(btrim(coalesce(p_address->>'street', '')), ''),
    number     = nullif(btrim(coalesce(p_address->>'number', '')), ''),
    complement = nullif(btrim(coalesce(p_address->>'complement', '')), ''),
    district   = nullif(btrim(coalesce(p_address->>'district', '')), ''),
    city       = nullif(btrim(coalesce(p_address->>'city', '')), ''),
    state      = nullif(upper(left(btrim(coalesce(p_address->>'state', '')), 2)), ''),
    updated_at = now()
  where id = p_customer and store_id = p_store;
  if not found then raise exception 'Cliente não encontrado nesta loja'; end if;

  return public.gestor_pdv_customer_address_get(p_store, p_customer);
end $$;

revoke all on function public.gestor_pdv_customer_address_get(uuid, uuid) from public, anon;
revoke all on function public.gestor_pdv_customer_address_set(uuid, uuid, jsonb) from public, anon;
grant execute on function public.gestor_pdv_customer_address_get(uuid, uuid) to authenticated;
grant execute on function public.gestor_pdv_customer_address_set(uuid, uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';

commit;