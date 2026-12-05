-- Asaas: cancelamento remoto das cobrancas expiradas (cron -> Edge gestor-asaas-sweeper)

create or replace function public.gestor_fin_internal_ok(p_secret text)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'vault'
as $$
  select coalesce(p_secret, '') <> '' and exists (
    select 1 from vault.decrypted_secrets s
     where s.name = 'internal_secret' and s.decrypted_secret = p_secret);
$$;

revoke all on function public.gestor_fin_internal_ok(text) from public, anon, authenticated;
grant execute on function public.gestor_fin_internal_ok(text) to service_role;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'gestor_asaas_cancel_sweep') then
    perform cron.unschedule('gestor_asaas_cancel_sweep');
  end if;
  perform cron.schedule('gestor_asaas_cancel_sweep', '*/5 * * * *', $cmd$
    select net.http_post(
      url := 'https://flivmllysdhaydhogmhg.supabase.co/functions/v1/gestor-asaas-sweeper',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-internal-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'internal_secret' limit 1)
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 60000
    );
  $cmd$);
end $$;

notify pgrst, 'reload schema';