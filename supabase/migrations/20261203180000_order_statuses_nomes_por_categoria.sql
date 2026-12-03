begin;

-- 1) Seed de venda: conflito por (loja, categoria, nome)
create or replace function public.gestor_order_statuses_seed(p_store uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  insert into public.gestor_order_statuses (store_id, order_type, name, tone, base_stage, is_cancel, is_system, position)
  values
    (p_store, 'sale', 'Pendente',          'warning', 'pending',    false, true, 1),
    (p_store, 'sale', 'Cancelado',         'danger',  null,         true,  true, 2),
    (p_store, 'sale', 'Aprovado',          'info',    'pending',    false, true, 3),
    (p_store, 'sale', 'Pronto pra Retirar','brand',   'ready',      false, true, 4),
    (p_store, 'sale', 'Retirado',          'success', 'completed',  false, true, 5),
    (p_store, 'sale', 'Expedição',         'info',    'separating', false, true, 6),
    (p_store, 'sale', 'Enviado',           'brand',   'shipped',    false, true, 7),
    (p_store, 'sale', 'Finalizado',        'success', 'completed',  false, true, 8)
  on conflict (store_id, order_type, name) do nothing;
end $function$;

-- 2) Seed das outras categorias (padroes protegidos, sem etapa base)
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
    ('purchase',   'Em aberto',               'neutral', 1001),
    ('purchase',   'Em andamento',            'blue',    1002),
    ('purchase',   'Atendido',                'success', 1003),
    ('purchase',   'Cancelado',               'danger',  1004),
    ('production', 'Não iniciado',            'neutral', 1001),
    ('production', 'Em produção',             'blue',    1002),
    ('production', 'Pausado',                 'warning', 1003),
    ('production', 'Finalizado parcial',      'orange',  1004),
    ('production', 'Finalizado',              'success', 1005),
    ('production', 'Cancelado',               'danger',  1006),
    ('service',    'Em aberto',               'neutral', 1001),
    ('service',    'Orçada',                  'info',    1002),
    ('service',    'Aprovada',                'teal',    1003),
    ('service',    'Não aprovada',            'danger',  1004),
    ('service',    'Em andamento',            'blue',    1005),
    ('service',    'Aguardando componentes',  'warning', 1006),
    ('service',    'Serviço concluído',       'success', 1007),
    ('service',    'Finalizada',              'success', 1008),
    ('service',    'Finalizada sem conserto', 'orange',  1009)
  ) as d(typ, name, tone, pos)
  on conflict (store_id, order_type, name) do nothing;
end $fn$;

revoke all on function public.gestor_order_statuses_seed_types(uuid) from public, anon, authenticated;

-- 3) Listagem antiga: somente status de venda
create or replace function public.gestor_order_statuses_list(p_store uuid)
returns setof public.gestor_order_statuses
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if not public.gestor_can(p_store, 'pedidos', 'ver') then
    raise exception 'Sem permissão';
  end if;
  if not exists (select 1 from public.gestor_order_statuses where store_id = p_store and order_type = 'sale') then
    perform public.gestor_order_statuses_seed(p_store);
  end if;
  return query select * from public.gestor_order_statuses
    where store_id = p_store and order_type = 'sale' order by position, name;
end $function$;

-- 4) Salvar status de venda: nome unico so dentro da categoria de venda
create or replace function public.gestor_order_statuses_save(p_store uuid, p_id uuid, p_name text, p_tone text, p_base_stage text, p_is_cancel boolean, p_active boolean DEFAULT true, p_color_hex text DEFAULT NULL::text, p_description text DEFAULT NULL::text)
 returns public.gestor_order_statuses
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_base text := nullif(btrim(coalesce(p_base_stage, '')), '');
  v_cancel boolean := coalesce(p_is_cancel, false);
  v_hex text := lower(nullif(btrim(coalesce(p_color_hex, '')), ''));
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
  v_cur public.gestor_order_statuses%rowtype;
  v_row public.gestor_order_statuses%rowtype;
begin
  if not public.gestor_pdv_is_manager(p_store) then
    raise exception 'Só o dono e os administradores configuram status.';
  end if;
  if p_tone is null or p_tone not in ('warning','danger','info','brand','success','neutral','blue','orange','violet','pink','lime','teal') then
    raise exception 'Cor inválida.';
  end if;
  if p_id is not null then
    select * into v_cur from public.gestor_order_statuses
     where id = p_id and store_id = p_store and order_type = 'sale' for update;
    if not found then raise exception 'Status não encontrado.'; end if;
    if v_cur.is_system then
      update public.gestor_order_statuses set tone = p_tone, updated_at = now()
      where id = p_id returning * into v_row;
      return v_row;
    end if;
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 40 then
    raise exception 'O nome precisa ter entre 2 e 40 caracteres.';
  end if;
  if v_hex is not null and v_hex !~ '^#[0-9a-f]{6}$' then
    raise exception 'Cor inválida.';
  end if;
  if v_desc is not null and char_length(v_desc) > 200 then
    raise exception 'A descrição pode ter até 200 caracteres.';
  end if;
  if v_base is not null and v_base not in
    ('pending','production','separating','ready','shipped','out_for_delivery','delivered','completed') then
    raise exception 'Etapa base inválida.';
  end if;
  if v_cancel then v_base := null; end if;
  if exists (select 1 from public.gestor_order_statuses
             where store_id = p_store and order_type = 'sale'
               and lower(name) = lower(v_name) and id is distinct from p_id) then
    raise exception 'Já existe um status com este nome.';
  end if;
  if p_id is null then
    insert into public.gestor_order_statuses
      (store_id, order_type, name, tone, base_stage, is_cancel, is_system, active, position, color_hex, description)
    values (p_store, 'sale', v_name, p_tone, v_base, v_cancel, false, coalesce(p_active, true),
      coalesce((select max(position) from public.gestor_order_statuses where store_id = p_store and order_type = 'sale'), 0) + 1,
      v_hex, v_desc)
    returning * into v_row;
  else
    if (v_cur.is_cancel is distinct from v_cancel or v_cur.base_stage is distinct from v_base)
       and exists (select 1 from public.orders where order_status_id = p_id) then
      raise exception 'Status em uso: não dá para mudar a etapa ou o cancelamento. Crie outro e arquive este.';
    end if;
    update public.gestor_order_statuses set
      name = v_name, tone = p_tone, base_stage = v_base, is_cancel = v_cancel,
      active = coalesce(p_active, true), color_hex = v_hex, description = v_desc, updated_at = now()
    where id = p_id and store_id = p_store returning * into v_row;
  end if;
  return v_row;
end $function$;

-- 5) Pedido de venda so aceita status de venda (edicao individual)
create or replace function public.gestor_order_update(p_store uuid, p_order uuid, p_patch jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  o public.orders;
  v_sid uuid;
  v_st public.gestor_order_statuses%rowtype;
begin
  if not public.gestor_can(p_store, 'pedidos', 'editar') then
    raise exception 'Sem permissão para editar pedidos';
  end if;
  select * into o from public.orders where id = p_order and store_id = p_store for update;
  if not found then raise exception 'Pedido não encontrado'; end if;

  if p_patch ? 'order_status_id' then
    if public.is_seller_only() and o.seller_id is distinct from auth.uid() then
      raise exception 'Vendedor só pode alterar o status dos próprios pedidos';
    end if;
    v_sid := nullif(p_patch->>'order_status_id', '')::uuid;

    if v_sid is not null then
      select * into v_st from public.gestor_order_statuses
       where id = v_sid and store_id = p_store and order_type = 'sale' and active;
      if not found then raise exception 'Status inválido'; end if;

      if v_st.is_cancel then
        if o.canceled_at is null then  -- fluxo oficial: devolve estoque (padrão) e estorna PDV
          perform public.gestor_order_cancel(p_order,
            coalesce((p_patch->>'restock')::boolean, true), nullif(p_patch->>'reason', ''));
        end if;
      else
        if o.canceled_at is not null then
          if o.restocked_at is not null or o.payment_status = 'refunded' then
            raise exception 'Pedido cancelado com estoque devolvido ou reembolsado não pode ser reaberto. Crie um novo pedido.';
          end if;
          update public.orders set canceled_at = null where id = p_order;
        end if;
        if v_st.base_stage is not null
           and coalesce(o.fulfillment_status, 'pending') <> v_st.base_stage then
          perform public.gestor_order_set_fulfillment(p_order, v_st.base_stage);  -- aplica as travas
        end if;
      end if;
    end if;

    update public.orders set order_status_id = v_sid where id = p_order;
  end if;

  if p_patch ? 'internal_note' then
    update public.orders set internal_note = nullif(btrim(p_patch->>'internal_note'), '')
     where id = p_order and store_id = p_store;
  end if;

  return jsonb_build_object('ok', true, 'order_id', p_order);
end $function$;

-- 6) Alterar status em lote: so status de venda
create or replace function public.gestor_orders_set_status(p_store uuid, p_orders uuid[], p_status uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_st public.gestor_order_statuses%rowtype;
  o public.orders%rowtype;
  v_ok int := 0;
  v_fail jsonb := '[]'::jsonb;
begin
  if not public.gestor_can(p_store, 'pedidos', 'editar') then
    raise exception 'Sem permissão nesta loja' using errcode = '42501';
  end if;
  if p_orders is null or coalesce(cardinality(p_orders), 0) = 0 then
    raise exception 'Nenhum pedido selecionado';
  end if;
  if cardinality(p_orders) > 200 then
    raise exception 'Máximo de 200 pedidos por vez';
  end if;

  select * into v_st from public.gestor_order_statuses
   where id = p_status and store_id = p_store and order_type = 'sale' and active;
  if not found then raise exception 'Status não encontrado ou inativo'; end if;
  if v_st.is_cancel then
    raise exception 'Para cancelar, use a ação Cancelar pedido (estoque e financeiro).';
  end if;

  for o in select * from public.orders where store_id = p_store and id = any(p_orders) loop
    begin
      if o.canceled_at is not null then raise exception 'Pedido cancelado'; end if;
      if v_st.base_stage is not null
         and v_st.base_stage is distinct from coalesce(o.fulfillment_status, 'pending') then
        perform public.gestor_order_set_fulfillment(o.id, v_st.base_stage);
      end if;
      update public.orders set order_status_id = v_st.id where id = o.id;
      v_ok := v_ok + 1;
    exception when others then
      v_fail := v_fail || jsonb_build_object('id', o.id, 'number', o.number, 'reason', sqlerrm);
    end;
  end loop;

  return jsonb_build_object('updated', v_ok, 'failed', v_fail);
end $function$;

-- 7) Trigger de sincronizacao: so escolhe equivalentes de venda
create or replace function public.gestor_orders_sync_status()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_cur public.gestor_order_statuses%rowtype;
  v_stage text := coalesce(new.fulfillment_status, 'pending');
  v_new uuid; v_fix boolean := false; v_pref text := null;
begin
  if new.order_status_id is null then return new; end if;
  select * into v_cur from public.gestor_order_statuses where id = new.order_status_id;
  if not found then return new; end if;
  if v_cur.order_type <> 'sale' then return new; end if;

  if new.canceled_at is not null then
    v_fix := not v_cur.is_cancel;
    if v_fix then
      select id into v_new from public.gestor_order_statuses
       where store_id = new.store_id and order_type = 'sale' and active and is_cancel
       order by is_system desc, position limit 1;
    end if;
  else
    v_fix := v_cur.is_cancel or (v_cur.base_stage is not null and v_cur.base_stage <> v_stage);
    if v_fix then
      if v_stage = 'completed' then
        v_pref := case when public.gestor_order_kind(new.channel, new.shipping_provider, new.shipping_service,
                                                     new.shipping_cost, new.free_shipping) = 'shipping'
                       then 'Finalizado' else 'Retirado' end;
      end if;
      select id into v_new from public.gestor_order_statuses
       where store_id = new.store_id and order_type = 'sale' and active and not is_cancel and base_stage = v_stage
       order by (name = v_pref) desc nulls last, is_system desc, position limit 1;
    end if;
  end if;
  if v_fix then new.order_status_id := v_new; end if;  -- sem equivalente: null (a tela deriva da etapa)
  return new;
end $function$;

-- 8) Trava: nenhuma outra funcao pode depender do unique antigo (store_id, name)
do $guard$
declare v text;
begin
  select string_agg(distinct p.proname, ', ') into v
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind = 'f'
    and p.prosrc ilike '%gestor_order_statuses%'
    and regexp_replace(lower(p.prosrc), '\s+', '', 'g') ~ 'onconflict\(store_id,name\)|onconflictonconstraint';
  if v is not null then
    raise exception 'Nada foi alterado. Estas funcoes ainda dependem do unique antigo (store_id, name): %. Me envie as definicoes.', v;
  end if;
end $guard$;

-- 9) Remove o unique antigo em (store_id, name)
do $drop$
declare r record;
begin
  for r in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.gestor_order_statuses'::regclass
      and c.contype = 'u'
      and (select array_agg(a.attname::text order by a.attname::text)
             from pg_attribute a
            where a.attrelid = c.conrelid and a.attnum = any(c.conkey)) = array['name', 'store_id']
  loop
    execute format('alter table public.gestor_order_statuses drop constraint %I', r.conname);
  end loop;

  for r in
    select i.indexrelid::regclass::text as idx
    from pg_index i
    where i.indrelid = 'public.gestor_order_statuses'::regclass
      and i.indisunique and not i.indisprimary
      and not exists (select 1 from pg_constraint c where c.conindid = i.indexrelid)
      and regexp_replace(pg_get_indexdef(i.indexrelid), '\s+', '', 'g') ~* '\(store_id,(lower\()?name\)?\)'
  loop
    execute 'drop index ' || r.idx;
  end loop;
end $drop$;

-- 10) Novo unique: nome unico por loja e por categoria
create unique index if not exists gestor_order_statuses_store_type_name_uq
  on public.gestor_order_statuses (store_id, order_type, name);

-- 11) Remove padroes antigos inventados (so os sem transicao configurada)
delete from public.gestor_order_statuses s
where s.is_system
  and s.order_type <> 'sale'
  and s.name in (
    'Cotação', 'Pedido ao fornecedor', 'Em trânsito', 'Recebido parcialmente', 'Recebido', 'Compra cancelada',
    'Na fila', 'Aguardando material', 'Em fabricação', 'Controle de qualidade', 'Produzido', 'Produção cancelada',
    'Orçamento', 'Aguardando aprovação', 'Agendado', 'Em atendimento', 'Serviço cancelado')
  and not exists (
    select 1 from public.gestor_status_transitions t
    where t.from_status_id = s.id or t.to_status_id = s.id);

-- 12) Carga para as lojas existentes
select public.gestor_order_statuses_seed_types(id) from public.stores;

notify pgrst, 'reload schema';

commit;

-- Conferencia (um unico resultado)
select jsonb_pretty(jsonb_build_object(
  'status_por_categoria', (select jsonb_object_agg(order_type, n) from (
      select order_type, count(*) as n from public.gestor_order_statuses group by 1) x),
  'indice_novo', (select indexdef from pg_indexes
                   where schemaname = 'public' and tablename = 'gestor_order_statuses'
                     and indexname = 'gestor_order_statuses_store_type_name_uq'),
  'indices_unicos', (select jsonb_agg(indexname) from pg_indexes
                      where schemaname = 'public' and tablename = 'gestor_order_statuses' and indexdef ilike '%unique%')
)) as conferencia;