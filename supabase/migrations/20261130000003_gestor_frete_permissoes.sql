begin;

revoke all on function public.gestor_shipping_options_list(uuid) from public, anon;
revoke all on function public.gestor_shipping_options_save(uuid, jsonb) from public, anon;
grant execute on function public.gestor_shipping_options_list(uuid) to authenticated;
grant execute on function public.gestor_shipping_options_save(uuid, jsonb) to authenticated;

-- uso interno (chamada pelas funcoes security definer)
revoke all on function public.gestor_shipping_sync_settings(uuid) from public, anon, authenticated;

commit;