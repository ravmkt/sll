begin;

create or replace function public.gestor_company_ie_guard()
returns trigger
language plpgsql
set search_path = public
as $fn$
begin
  if coalesce(new.ie_exempt, false) then
    new.ie := null;
  else
    new.ie := nullif(btrim(coalesce(new.ie, '')), '');
    if new.ie is null then
      raise exception 'Informe a inscrição estadual ou marque "Isento de IE".' using errcode = '23514';
    end if;
  end if;
  return new;
end $fn$;

drop trigger if exists gestor_company_ie_guard on public.gestor_company;
create trigger gestor_company_ie_guard
  before insert or update of ie, ie_exempt on public.gestor_company
  for each row execute function public.gestor_company_ie_guard();

commit;

notify pgrst, 'reload schema';

-- Conferência: empresas ainda fora da regra (a existente aparece até ser corrigida na tela)
select store_id, ie_exempt, coalesce(ie, '') as ie
from public.gestor_company
where (not ie_exempt and coalesce(btrim(ie), '') = '')
   or (ie_exempt and coalesce(btrim(ie), '') <> '');