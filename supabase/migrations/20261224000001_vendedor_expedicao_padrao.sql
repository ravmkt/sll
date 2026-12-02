-- Vendedor com acesso a Expedicao (ver + editar).
-- So altera quem ainda NAO tem a chave "expedicao": ajustes manuais do gestor sao preservados.
update public.store_member_types
   set permissions = coalesce(permissions, '{}'::jsonb) || jsonb_build_object('expedicao', '["ver","editar"]'::jsonb)
 where role = 'vendedor'
   and not (coalesce(permissions, '{}'::jsonb) ? 'expedicao');

update public.store_members
   set permissions = coalesce(permissions, '{}'::jsonb) || jsonb_build_object('expedicao', '["ver","editar"]'::jsonb)
 where role = 'vendedor'
   and not (coalesce(permissions, '{}'::jsonb) ? 'expedicao');