begin;

alter table public.gestor_order_statuses
  add column if not exists color_hex text,
  add column if not exists description text;

do $do$
begin
  if not exists (select 1 from pg_constraint where conname = 'gestor_order_statuses_color_hex_check') then
    alter table public.gestor_order_statuses
      add constraint gestor_order_statuses_color_hex_check
      check (color_hex is null or color_hex ~ '^#[0-9a-f]{6}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'gestor_order_statuses_description_check') then
    alter table public.gestor_order_statuses
      add constraint gestor_order_statuses_description_check
      check (description is null or char_length(description) <= 200);
  end if;
end $do$;

drop function if exists public.gestor_order_statuses_save(uuid, uuid, text, text, text, boolean, boolean);

create or replace function public.gestor_order_statuses_save(
  p_store uuid, p_id uuid, p_name text, p_tone text, p_base_stage text, p_is_cancel boolean,
  p_active boolean default true, p_color_hex text default null, p_description text default null
)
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
    select * into v_cur from public.gestor_order_statuses where id = p_id and store_id = p_store for update;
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
             where store_id = p_store and lower(name) = lower(v_name) and id is distinct from p_id) then
    raise exception 'Já existe um status com este nome.';
  end if;
  if p_id is null then
    insert into public.gestor_order_statuses
      (store_id, name, tone, base_stage, is_cancel, is_system, active, position, color_hex, description)
    values (p_store, v_name, p_tone, v_base, v_cancel, false, coalesce(p_active, true),
      coalesce((select max(position) from public.gestor_order_statuses where store_id = p_store), 0) + 1,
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
    where id = p_id returning * into v_row;
  end if;
  return v_row;
end $function$;

revoke all on function public.gestor_order_statuses_save(uuid, uuid, text, text, text, boolean, boolean, text, text) from public, anon;
grant execute on function public.gestor_order_statuses_save(uuid, uuid, text, text, text, boolean, boolean, text, text) to authenticated, service_role;

commit;

select column_name, data_type from information_schema.columns
 where table_schema = 'public' and table_name = 'gestor_order_statuses' and column_name in ('color_hex', 'description');
select p.proname, pg_get_function_identity_arguments(p.oid) as args
  from pg_proc p where p.proname = 'gestor_order_statuses_save';

notify pgrst, 'reload schema';