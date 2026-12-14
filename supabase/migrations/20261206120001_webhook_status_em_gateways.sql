-- 1) Coluna nova em gestor_fin_gateways
alter table public.gestor_fin_gateways
  add column if not exists webhook_status text not null default 'pending';

alter table public.gestor_fin_gateways
  drop constraint if exists gestor_fin_gateways_webhook_status_check;
alter table public.gestor_fin_gateways
  add constraint gestor_fin_gateways_webhook_status_check
  check (webhook_status in ('pending','active','error'));

-- 2) Copia o valor atual da tabela antiga
update public.gestor_fin_gateways g
   set webhook_status = p.webhook_status
  from public.gestor_fin_provider_settings p
 where p.store_id = g.store_id and p.provider = g.provider;

-- 3) Leitura (front): mesma regra de acesso da policy antiga
create or replace function public.gestor_fin_webhook_status_get(p_store uuid, p_provider text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $fn$
declare v text;
begin
  if not public.gestor_can(p_store, 'pedidos', 'editar') then
    raise exception 'Sem permissao nesta loja';
  end if;
  select g.webhook_status into v
    from public.gestor_fin_gateways g
   where g.store_id = p_store and g.provider = p_provider;
  return v;
end $fn$;

revoke all on function public.gestor_fin_webhook_status_get(uuid, text) from public, anon;
grant execute on function public.gestor_fin_webhook_status_get(uuid, text) to authenticated, service_role;

-- 4) Gravacao (somente Edge Function, via service_role)
create or replace function public.gestor_fin_webhook_status_set(p_store uuid, p_provider text, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if p_status not in ('pending','active','error') then
    raise exception 'Status invalido';
  end if;
  update public.gestor_fin_gateways
     set webhook_status = p_status, updated_at = now()
   where store_id = p_store and provider = p_provider;
end $fn$;

revoke all on function public.gestor_fin_webhook_status_set(uuid, text, text) from public, anon, authenticated;
grant execute on function public.gestor_fin_webhook_status_set(uuid, text, text) to service_role;

notify pgrst, 'reload schema';

-- Conferencia: asaas deve estar com webhook_status = active
select store_id, provider, enabled, has_secret, webhook_status
  from public.gestor_fin_gateways
 order by store_id, provider;