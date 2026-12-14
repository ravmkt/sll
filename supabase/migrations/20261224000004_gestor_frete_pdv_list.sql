begin;

create or replace function public.gestor_shipping_options_pdv_list(p_store uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not (
    public.gestor_pdv_is_manager(p_store)
    or exists (
      select 1 from public.store_members m
       where m.store_id = p_store and m.user_id = auth.uid() and coalesce(m.active, true)
    )
  ) then
    raise exception 'Sem acesso a esta loja' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'can_edit', false,
    'options', coalesce((
      select jsonb_agg(
               (to_jsonb(t) - 'store_id' - 'created_at' - 'updated_at' - 'amount')
               || jsonb_build_object('value', t.amount)
               order by t.sort_order, t.label)
        from public.gestor_shipping_options t
       where t.store_id = p_store and t.active
    ), '[]'::jsonb)
  );
end $$;

revoke all on function public.gestor_shipping_options_pdv_list(uuid) from public, anon;
grant execute on function public.gestor_shipping_options_pdv_list(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;