begin;

alter table public.gestor_status_transitions
  add column if not exists extra jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'gestor_status_transitions_extra_chk') then
    alter table public.gestor_status_transitions
      add constraint gestor_status_transitions_extra_chk check (jsonb_typeof(extra) = 'object');
  end if;
end $$;

drop function if exists public.gestor_status_transitions_save(uuid, text, uuid, uuid, text, text, boolean, boolean);

create or replace function public.gestor_status_transitions_save(
  p_store uuid, p_type text, p_from uuid, p_to uuid,
  p_stock text default 'none', p_accounts text default 'none',
  p_invoice boolean default false, p_active boolean default true,
  p_extra jsonb default '{}'::jsonb
)
returns public.gestor_status_transitions
language plpgsql security definer set search_path to 'public' as $fn$
declare
  v_row public.gestor_status_transitions%rowtype;
  v_stock text := coalesce(p_stock, 'none');
  v_acc text := coalesce(p_accounts, 'none');
  v_inv boolean := coalesce(p_invoice, false);
  v_allowed text[];
  v_extra jsonb;
begin
  if not public.gestor_pdv_is_manager(p_store) then
    raise exception 'Só o dono e os administradores configuram transições.';
  end if;
  if p_type is null or p_type not in ('sale', 'purchase', 'production', 'service') then
    raise exception 'Tipo de pedido inválido.';
  end if;
  if p_from = p_to then
    raise exception 'Origem e destino não podem ser iguais.';
  end if;
  if (select count(*) from public.gestor_order_statuses
       where store_id = p_store and order_type = p_type and id in (p_from, p_to)) <> 2 then
    raise exception 'Status inválido para este tipo de pedido.';
  end if;
  if v_stock not in ('none', 'post', 'reverse') or v_acc not in ('none', 'post', 'reverse') then
    raise exception 'Ação inválida.';
  end if;

  -- Producao nao usa estoque/contas/nota genericos: tem acoes proprias
  if p_type = 'production' then v_stock := 'none'; v_acc := 'none'; end if;
  if p_type not in ('sale', 'service') then v_inv := false; end if;

  v_allowed := case p_type
    when 'sale' then array['notify_customer']
    when 'purchase' then array['update_cost']
    when 'production' then array['consume_inputs', 'receive_output', 'return_inputs', 'return_output', 'stamp_dates']
    else array['notify_customer', 'start_warranty']
  end;

  v_extra := coalesce((
    select jsonb_object_agg(e.k, true)
      from jsonb_each(case when jsonb_typeof(p_extra) = 'object' then p_extra else '{}'::jsonb end) as e(k, v)
     where e.k = any(v_allowed) and e.v = 'true'::jsonb
  ), '{}'::jsonb);

  if (v_extra ? 'consume_inputs') and (v_extra ? 'return_inputs') then
    raise exception 'Escolha só uma: baixar ou devolver insumos.';
  end if;
  if (v_extra ? 'receive_output') and (v_extra ? 'return_output') then
    raise exception 'Escolha só uma: dar entrada ou retirar o produto acabado.';
  end if;

  insert into public.gestor_status_transitions
    (store_id, order_type, from_status_id, to_status_id, stock_action, accounts_action, generate_invoice, active, extra)
  values
    (p_store, p_type, p_from, p_to, v_stock, v_acc, v_inv, coalesce(p_active, true), v_extra)
  on conflict (store_id, order_type, from_status_id, to_status_id) do update set
    stock_action = excluded.stock_action,
    accounts_action = excluded.accounts_action,
    generate_invoice = excluded.generate_invoice,
    active = excluded.active,
    extra = excluded.extra,
    updated_at = now()
  returning * into v_row;
  return v_row;
end $fn$;

revoke all on function public.gestor_status_transitions_save(uuid, text, uuid, uuid, text, text, boolean, boolean, jsonb) from public, anon;
grant execute on function public.gestor_status_transitions_save(uuid, text, uuid, uuid, text, text, boolean, boolean, jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;

select column_name, data_type from information_schema.columns
 where table_schema = 'public' and table_name = 'gestor_status_transitions' and column_name = 'extra';