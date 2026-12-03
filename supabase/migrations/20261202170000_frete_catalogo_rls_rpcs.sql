-- PARTE 1: RLS + view segura + RPCs do catalogo de fretes
-- Escrita somente via RPC, restrita a dono/administradores (gestor_pdv_is_manager)

-- 1) RLS
alter table public.gestor_shipping_methods enable row level security;
alter table public.gestor_shipping_aliases enable row level security;

do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies
            where schemaname = 'public'
              and tablename in ('gestor_shipping_methods', 'gestor_shipping_aliases') loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy gestor_shipping_methods_sel on public.gestor_shipping_methods
  for select to authenticated
  using (public.gestor_can(store_id, 'expedicao', 'ver') or public.gestor_can(store_id, 'pedidos', 'ver'));

create policy gestor_shipping_aliases_sel on public.gestor_shipping_aliases
  for select to authenticated
  using (public.gestor_can(store_id, 'expedicao', 'ver') or public.gestor_can(store_id, 'pedidos', 'ver'));

revoke all on public.gestor_shipping_methods from anon, authenticated;
revoke all on public.gestor_shipping_aliases from anon, authenticated;
grant select on public.gestor_shipping_methods to authenticated;
grant select on public.gestor_shipping_aliases to authenticated;

-- 2) view respeitando o RLS de quem consulta
alter view public.gestor_orders_shipping_method set (security_invoker = true);
revoke all on public.gestor_orders_shipping_method from anon;
grant select on public.gestor_orders_shipping_method to authenticated;

-- 3) constraints de kind/source (troca as antigas por listas mais amplas)
do $$
declare r record;
begin
  for r in select c.conname, c.conrelid::regclass::text as t
             from pg_constraint c
            where c.contype = 'c'
              and ((c.conrelid = 'public.gestor_shipping_methods'::regclass and pg_get_constraintdef(c.oid) ilike '%kind%')
                or (c.conrelid = 'public.gestor_shipping_aliases'::regclass and pg_get_constraintdef(c.oid) ilike '%source%')) loop
    execute format('alter table %s drop constraint %I', r.t, r.conname);
  end loop;
end $$;

alter table public.gestor_shipping_methods
  add constraint gestor_shipping_methods_kind_chk
  check (kind in ('frete_simples', 'retirada', 'correios', 'jt', 'melhor_envio', 'transportadora', 'outro'));

alter table public.gestor_shipping_aliases
  add constraint gestor_shipping_aliases_source_chk
  check (source in ('yampi', 'manual', 'sugestao', 'pdv'));

create unique index if not exists gestor_shipping_aliases_key_uq
  on public.gestor_shipping_aliases (store_id, provider_key, service_key);

-- 4) listar catalogo + vinculos
create or replace function public.gestor_shipping_catalog(p_store uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  if not (public.gestor_can(p_store, 'expedicao', 'ver') or public.gestor_can(p_store, 'pedidos', 'ver')) then
    raise exception 'Sem permissao nesta loja';
  end if;
  return jsonb_build_object(
    'can_edit', public.gestor_pdv_is_manager(p_store),
    'methods', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'name', m.name, 'carrier', m.carrier, 'kind', m.kind,
        'shipping_option_id', m.shipping_option_id, 'option_label', so.label, 'option_amount', so.amount,
        'tracking_url', m.tracking_url, 'active', m.active, 'sort_order', m.sort_order,
        'aliases', (select count(*) from public.gestor_shipping_aliases a where a.method_id = m.id)
      ) order by m.sort_order, m.name)
      from public.gestor_shipping_methods m
      left join public.gestor_shipping_options so on so.id = m.shipping_option_id
      where m.store_id = p_store), '[]'::jsonb),
    'aliases', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'method_id', a.method_id, 'raw_provider', a.raw_provider,
        'raw_service', a.raw_service, 'source', a.source
      ) order by a.raw_service, a.raw_provider)
      from public.gestor_shipping_aliases a where a.store_id = p_store), '[]'::jsonb)
  );
end $function$;

-- 5) salvar frete (id nulo = criar)
create or replace function public.gestor_shipping_method_save(
  p_store uuid, p_id uuid, p_name text, p_carrier text, p_kind text,
  p_option_id uuid, p_tracking_url text, p_active boolean, p_sort integer)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_id uuid; v_name text := nullif(btrim(coalesce(p_name, '')), '');
begin
  if not public.gestor_pdv_is_manager(p_store) then
    raise exception 'Somente o dono e os administradores editam fretes.';
  end if;
  if v_name is null then raise exception 'Informe o nome do frete.'; end if;
  if p_kind not in ('frete_simples', 'retirada', 'correios', 'jt', 'melhor_envio', 'transportadora', 'outro') then
    raise exception 'Tipo de frete invalido.';
  end if;
  if p_option_id is not null and not exists (
       select 1 from public.gestor_shipping_options o where o.id = p_option_id and o.store_id = p_store) then
    raise exception 'Frete simples nao encontrado nesta loja.';
  end if;

  if p_id is null then
    insert into public.gestor_shipping_methods
      (store_id, name, carrier, kind, shipping_option_id, tracking_url, active, sort_order)
    values (p_store, v_name, coalesce(nullif(btrim(coalesce(p_carrier, '')), ''), v_name), p_kind, p_option_id,
            nullif(btrim(coalesce(p_tracking_url, '')), ''), coalesce(p_active, true),
            coalesce(p_sort, (select coalesce(max(sort_order), 0) + 1 from public.gestor_shipping_methods where store_id = p_store)))
    returning id into v_id;
  else
    update public.gestor_shipping_methods set
      name = v_name,
      carrier = coalesce(nullif(btrim(coalesce(p_carrier, '')), ''), v_name),
      kind = p_kind,
      shipping_option_id = p_option_id,
      tracking_url = nullif(btrim(coalesce(p_tracking_url, '')), ''),
      active = coalesce(p_active, true),
      sort_order = coalesce(p_sort, sort_order),
      updated_at = now()
    where id = p_id and store_id = p_store
    returning id into v_id;
    if v_id is null then raise exception 'Frete nao encontrado.'; end if;
  end if;
  return v_id;
end $function$;

-- 6) excluir frete (so sem vinculos)
create or replace function public.gestor_shipping_method_delete(p_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_store uuid;
begin
  select store_id into v_store from public.gestor_shipping_methods where id = p_id;
  if v_store is null then raise exception 'Frete nao encontrado.'; end if;
  if not public.gestor_pdv_is_manager(v_store) then
    raise exception 'Somente o dono e os administradores excluem fretes.';
  end if;
  if exists (select 1 from public.gestor_shipping_aliases where method_id = p_id) then
    raise exception 'Este frete ainda tem vinculos. Desvincule antes de excluir (ou apenas desative).';
  end if;
  delete from public.gestor_shipping_methods where id = p_id;
end $function$;

-- 7) vincular texto bruto (transportadora + servico) a um frete
create or replace function public.gestor_shipping_alias_link(
  p_store uuid, p_method uuid, p_provider text, p_service text, p_source text default 'manual')
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_prov text := coalesce(btrim(p_provider), '');
  v_serv text := nullif(btrim(coalesce(p_service, '')), '');
  v_src  text := case when p_source in ('yampi', 'manual', 'sugestao', 'pdv') then p_source else 'manual' end;
  v_id uuid;
begin
  if not public.gestor_pdv_is_manager(p_store) then
    raise exception 'Somente o dono e os administradores vinculam fretes.';
  end if;
  if v_serv is null then raise exception 'Servico de frete vazio.'; end if;
  if not exists (select 1 from public.gestor_shipping_methods m where m.id = p_method and m.store_id = p_store) then
    raise exception 'Frete nao encontrado nesta loja.';
  end if;
  insert into public.gestor_shipping_aliases
    (store_id, method_id, raw_provider, raw_service, provider_key, service_key, source)
  values (p_store, p_method, v_prov, v_serv, lower(v_prov), lower(v_serv), v_src)
  on conflict (store_id, provider_key, service_key)
  do update set method_id = excluded.method_id, source = excluded.source
  returning id into v_id;
  return v_id;
end $function$;

-- 8) desvincular
create or replace function public.gestor_shipping_alias_unlink(p_alias uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_store uuid;
begin
  select store_id into v_store from public.gestor_shipping_aliases where id = p_alias;
  if v_store is null then raise exception 'Vinculo nao encontrado.'; end if;
  if not public.gestor_pdv_is_manager(v_store) then
    raise exception 'Somente o dono e os administradores desvinculam fretes.';
  end if;
  delete from public.gestor_shipping_aliases where id = p_alias;
end $function$;

-- 9) permissoes de execucao
revoke execute on function public.gestor_shipping_catalog(uuid) from public, anon;
revoke execute on function public.gestor_shipping_method_save(uuid, uuid, text, text, text, uuid, text, boolean, integer) from public, anon;
revoke execute on function public.gestor_shipping_method_delete(uuid) from public, anon;
revoke execute on function public.gestor_shipping_alias_link(uuid, uuid, text, text, text) from public, anon;
revoke execute on function public.gestor_shipping_alias_unlink(uuid) from public, anon;
grant execute on function public.gestor_shipping_catalog(uuid) to authenticated, service_role;
grant execute on function public.gestor_shipping_method_save(uuid, uuid, text, text, text, uuid, text, boolean, integer) to authenticated, service_role;
grant execute on function public.gestor_shipping_method_delete(uuid) to authenticated, service_role;
grant execute on function public.gestor_shipping_alias_link(uuid, uuid, text, text, text) to authenticated, service_role;
grant execute on function public.gestor_shipping_alias_unlink(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';