begin;

-- Categoria do status (os existentes ficam como venda)
alter table public.gestor_order_statuses
  add column if not exists order_type text not null default 'sale';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'gestor_order_statuses_order_type_chk') then
    alter table public.gestor_order_statuses
      add constraint gestor_order_statuses_order_type_chk
      check (order_type in ('sale', 'purchase', 'production', 'service'));
  end if;
end $$;

create index if not exists gestor_order_statuses_type_idx
  on public.gestor_order_statuses (store_id, order_type, position);

-- Status padrao das outras categorias. Nomes diferentes dos de venda e sem etapa base,
-- para nunca serem escolhidos pelas funcoes que sincronizam o status dos pedidos de venda.
create or replace function public.gestor_order_statuses_seed_types(p_store uuid)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
begin
  insert into public.gestor_order_statuses
    (store_id, name, tone, base_stage, is_cancel, is_system, active, position, order_type)
  select p_store, d.name, d.tone, null, false, true, true, d.pos, d.typ
  from (values
    ('purchase',   'Cotação',                'neutral', 1001),
    ('purchase',   'Pedido ao fornecedor',   'blue',    1002),
    ('purchase',   'Em trânsito',            'violet',  1003),
    ('purchase',   'Recebido parcialmente',  'orange',  1004),
    ('purchase',   'Recebido',               'success', 1005),
    ('purchase',   'Compra cancelada',       'danger',  1006),
    ('production', 'Na fila',                'neutral', 1001),
    ('production', 'Aguardando material',    'warning', 1002),
    ('production', 'Em fabricação',          'blue',    1003),
    ('production', 'Controle de qualidade',  'violet',  1004),
    ('production', 'Produzido',              'success', 1005),
    ('production', 'Produção cancelada',     'danger',  1006),
    ('service',    'Orçamento',              'neutral', 1001),
    ('service',    'Aguardando aprovação',   'warning', 1002),
    ('service',    'Agendado',               'info',    1003),
    ('service',    'Em atendimento',         'blue',    1004),
    ('service',    'Serviço concluído',      'success', 1005),
    ('service',    'Serviço cancelado',      'danger',  1006)
  ) as d(typ, name, tone, pos)
  where not exists (
    select 1 from public.gestor_order_statuses s
    where s.store_id = p_store and s.order_type = d.typ)
  on conflict (store_id, name) do nothing;
end $fn$;

revoke all on function public.gestor_order_statuses_seed_types(uuid) from public, anon, authenticated;

-- Listagem por categoria (venda mantem o comportamento atual)
create or replace function public.gestor_order_statuses_list_typed(p_store uuid, p_type text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if p_type not in ('sale', 'purchase', 'production', 'service') then
    raise exception 'Tipo de pedido inválido';
  end if;
  if not public.gestor_can(p_store, 'pedidos', 'ver') then
    raise exception 'Sem permissão nesta loja';
  end if;

  if p_type <> 'sale' then
    perform public.gestor_order_statuses_seed_types(p_store);
  elsif not exists (select 1 from public.gestor_order_statuses where store_id = p_store and order_type = 'sale') then
    -- loja nova: tenta o seed original (se a assinatura for outra, ignora)
    begin
      perform public.gestor_order_statuses_seed(p_store);
    exception when others then
      null;
    end;
  end if;

  return coalesce((
    select jsonb_agg(to_jsonb(s) order by s.position, s.name)
    from public.gestor_order_statuses s
    where s.store_id = p_store and s.order_type = p_type
  ), '[]'::jsonb);
end $fn$;

-- Criar/editar status das categorias compra, producao e servico
create or replace function public.gestor_order_statuses_save_typed(
  p_store uuid, p_type text, p_id uuid, p_name text, p_tone text,
  p_active boolean, p_color_hex text, p_description text)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_id uuid;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if not public.gestor_pdv_is_manager(p_store) then
    raise exception 'Só o dono e os administradores editam status.';
  end if;
  if p_type not in ('purchase', 'production', 'service') then
    raise exception 'Tipo inválido para esta função.';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 40 then
    raise exception 'O nome deve ter entre 2 e 40 caracteres.';
  end if;

  if p_id is null then
    insert into public.gestor_order_statuses
      (store_id, name, tone, base_stage, is_cancel, is_system, active, position, color_hex, description, order_type)
    values
      (p_store, v_name, coalesce(nullif(p_tone, ''), 'neutral'), null, false, false, coalesce(p_active, true),
       (select coalesce(max(position), 1000) + 1 from public.gestor_order_statuses
         where store_id = p_store and order_type = p_type),
       nullif(p_color_hex, ''), nullif(btrim(coalesce(p_description, '')), ''), p_type)
    returning id into v_id;
  else
    update public.gestor_order_statuses set
      name = v_name,
      tone = coalesce(nullif(p_tone, ''), tone),
      active = coalesce(p_active, active),
      color_hex = nullif(p_color_hex, ''),
      description = nullif(btrim(coalesce(p_description, '')), ''),
      updated_at = now()
    where id = p_id and store_id = p_store and order_type = p_type and not is_system
    returning id into v_id;
    if v_id is null then raise exception 'Status não encontrado ou protegido.'; end if;
  end if;
  return v_id;
exception when unique_violation then
  raise exception 'Já existe um status com este nome.';
end $fn$;

-- Excluir status personalizado dessas categorias (as transicoes dele saem junto)
create or replace function public.gestor_order_statuses_delete_typed(p_store uuid, p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if not public.gestor_pdv_is_manager(p_store) then
    raise exception 'Só o dono e os administradores removem status.';
  end if;
  delete from public.gestor_order_statuses
   where id = p_id and store_id = p_store and order_type <> 'sale' and not is_system;
  if not found then raise exception 'Status não encontrado ou protegido.'; end if;
end $fn$;

revoke all on function public.gestor_order_statuses_list_typed(uuid, text) from public, anon;
revoke all on function public.gestor_order_statuses_save_typed(uuid, text, uuid, text, text, boolean, text, text) from public, anon;
revoke all on function public.gestor_order_statuses_delete_typed(uuid, uuid) from public, anon;
grant execute on function public.gestor_order_statuses_list_typed(uuid, text) to authenticated, service_role;
grant execute on function public.gestor_order_statuses_save_typed(uuid, text, uuid, text, text, boolean, text, text) to authenticated, service_role;
grant execute on function public.gestor_order_statuses_delete_typed(uuid, uuid) to authenticated, service_role;

-- Carga inicial para as lojas existentes
select public.gestor_order_statuses_seed_types(id) from public.stores;

notify pgrst, 'reload schema';

commit;

-- Conferencia
select order_type, count(*) as status from public.gestor_order_statuses group by 1 order by 1;