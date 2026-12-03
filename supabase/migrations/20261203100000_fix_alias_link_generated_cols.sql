create or replace function public.gestor_shipping_alias_link(p_store uuid, p_method uuid, p_provider text, p_service text, p_source text default 'manual'::text)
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
  -- provider_key e service_key sao colunas geradas: nao podem ser informadas
  insert into public.gestor_shipping_aliases (store_id, method_id, raw_provider, raw_service, source)
  values (p_store, p_method, v_prov, v_serv, v_src)
  on conflict (store_id, provider_key, service_key)
  do update set method_id = excluded.method_id, source = excluded.source
  returning id into v_id;
  return v_id;
end $function$;

notify pgrst, 'reload schema';