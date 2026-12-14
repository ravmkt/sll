-- Validade da cobranca (Pix e cartao) por canal, em minutos
alter table public.gestor_channel_payment_settings
  add column if not exists pix_expiration_minutes  integer not null default 10,
  add column if not exists card_expiration_minutes integer not null default 60;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'gcps_pix_exp_chk') then
    alter table public.gestor_channel_payment_settings
      add constraint gcps_pix_exp_chk check (pix_expiration_minutes between 5 and 43200);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'gcps_card_exp_chk') then
    alter table public.gestor_channel_payment_settings
      add constraint gcps_card_exp_chk check (card_expiration_minutes between 5 and 43200);
  end if;
end $$;

-- Setter com os dois prazos (parametros novos opcionais: chamadas antigas continuam valendo)
drop function if exists public.gestor_channel_payment_set(uuid, text, text, boolean);

create or replace function public.gestor_channel_payment_set(
  p_store uuid, p_channel text, p_pix_mode text, p_has_terminal boolean,
  p_pix_exp_minutes integer default null, p_card_exp_minutes integer default null)
 returns public.gestor_channel_payment_settings
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_ch  text := btrim(coalesce(p_channel, ''));
  v_row public.gestor_channel_payment_settings;
begin
  if not public.gestor_pdv_is_manager(p_store) then
    raise exception 'Sem permissao para configurar pagamentos desta loja';
  end if;
  if v_ch = '' then raise exception 'Canal obrigatorio'; end if;
  if p_pix_mode not in ('static','gateway') then raise exception 'Modo de Pix invalido'; end if;
  if p_pix_exp_minutes is not null and p_pix_exp_minutes not between 5 and 43200 then
    raise exception 'Validade do Pix deve ficar entre 5 minutos e 30 dias';
  end if;
  if p_card_exp_minutes is not null and p_card_exp_minutes not between 5 and 43200 then
    raise exception 'Validade do cartao deve ficar entre 5 minutos e 30 dias';
  end if;

  insert into public.gestor_channel_payment_settings as s
    (store_id, channel, pix_mode, has_card_terminal, pix_expiration_minutes, card_expiration_minutes)
  values (p_store, v_ch, p_pix_mode, coalesce(p_has_terminal, false),
          coalesce(p_pix_exp_minutes, 10), coalesce(p_card_exp_minutes, 60))
  on conflict (store_id, channel) do update
    set pix_mode = excluded.pix_mode,
        has_card_terminal = excluded.has_card_terminal,
        pix_expiration_minutes  = coalesce(p_pix_exp_minutes,  s.pix_expiration_minutes),
        card_expiration_minutes = coalesce(p_card_exp_minutes, s.card_expiration_minutes)
  returning * into v_row;
  return v_row;
end $function$;

grant execute on function public.gestor_channel_payment_set(uuid, text, text, boolean, integer, integer)
  to authenticated, service_role;

-- Aplica a validade configurada na cobranca recem-criada (antes de ir ao Asaas)
create or replace function public.gestor_fin_charge_apply_expiration(p_charge uuid)
 returns timestamptz
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  c public.gestor_fin_charges;
  v_min integer;
  v_due timestamptz;
begin
  select * into c from public.gestor_fin_charges where id = p_charge for update;
  if not found then raise exception 'Cobranca nao encontrada'; end if;
  if not public.gestor_can(c.store_id, 'pedidos', 'editar') then raise exception 'Sem permissao'; end if;
  if c.status <> 'pending' or c.external_id is not null then return c.due_at; end if;

  select case when c.method = 'pix' then s.pix_expiration_minutes else s.card_expiration_minutes end
    into v_min
    from public.gestor_channel_payment_settings s
   where s.store_id = c.store_id and s.channel = c.channel;

  v_min := coalesce(v_min, case when c.method = 'pix' then 10 else 60 end);
  v_due := now() + make_interval(mins => v_min);
  update public.gestor_fin_charges set due_at = v_due, updated_at = now() where id = c.id;
  return v_due;
end $function$;

grant execute on function public.gestor_fin_charge_apply_expiration(uuid) to authenticated, service_role;

-- Expiracao mais precisa: tolerancia de 30 segundos (era 2 minutos)
create or replace function public.gestor_fin_charge_expire_stale()
 returns integer
 language plpgsql
 security definer
 set search_path to 'public', 'erp'
as $function$
declare r record; o public.orders; n int := 0;
begin
  for r in
    select id, order_id, external_id from public.gestor_fin_charges
     where status in ('pending', 'overdue', 'failed') and due_at is not null
       and due_at < now() - interval '30 seconds'
     order by due_at for update skip locked limit 200
  loop
    update public.gestor_fin_charges
       set status = 'canceled',
           raw = coalesce(raw, '{}'::jsonb) || jsonb_build_object('gw_cancel_pending', r.external_id is not null),
           updated_at = now()
     where id = r.id;
    select * into o from public.orders where id = r.order_id for update;
    if o.id is not null and o.canceled_at is null and o.payment_status <> 'paid' then
      perform public.gestor_order_cancel(o.id, true, 'Cobrança Asaas expirada');
    end if;
    n := n + 1;
  end loop;
  return n;
end $function$;

-- Jobs: expirar a cada 1 min, sweeper do Asaas a cada 2 min (so altera o que existir)
do $$
declare v_id bigint; v_n int := 0;
begin
  for v_id in select jobid from cron.job where command ilike '%gestor_fin_charge_expire_stale%' loop
    perform cron.alter_job(v_id, schedule := '* * * * *'); v_n := v_n + 1;
  end loop;
  for v_id in select jobid from cron.job where jobname = 'gestor_asaas_cancel_sweep' loop
    perform cron.alter_job(v_id, schedule := '*/2 * * * *'); v_n := v_n + 1;
  end loop;
  raise notice 'jobs ajustados: %', v_n;
end $$;

notify pgrst, 'reload schema';

-- Conferencia
select column_name, data_type, column_default
  from information_schema.columns
 where table_schema = 'public' and table_name = 'gestor_channel_payment_settings'
 order by ordinal_position;
select jobid, jobname, schedule, active, left(command, 90) as command
  from cron.job
 where jobname like 'gestor%' or command ilike '%expire_stale%';