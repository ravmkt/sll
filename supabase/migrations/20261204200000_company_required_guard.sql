begin;

create or replace function public.gestor_company_required_guard()
returns trigger
language plpgsql
set search_path = public
as $fn$
declare v_miss text[] := '{}';
begin
  if nullif(btrim(coalesce(new.legal_name, '')), '') is null then v_miss := array_append(v_miss, 'Razão social'); end if;
  if length(regexp_replace(coalesce(new.cnpj, ''), '\D', '', 'g')) <> 14 then v_miss := array_append(v_miss, 'CNPJ'); end if;
  if new.tax_regime is null then v_miss := array_append(v_miss, 'Regime tributário'); end if;
  if nullif(btrim(coalesce(new.email, '')), '') is null then v_miss := array_append(v_miss, 'E-mail'); end if;
  if length(regexp_replace(coalesce(new.zip, ''), '\D', '', 'g')) <> 8 then v_miss := array_append(v_miss, 'CEP'); end if;
  if nullif(btrim(coalesce(new.street, '')), '') is null then v_miss := array_append(v_miss, 'Rua'); end if;
  if nullif(btrim(coalesce(new.number, '')), '') is null then v_miss := array_append(v_miss, 'Número'); end if;
  if nullif(btrim(coalesce(new.district, '')), '') is null then v_miss := array_append(v_miss, 'Bairro'); end if;
  if nullif(btrim(coalesce(new.city, '')), '') is null then v_miss := array_append(v_miss, 'Cidade'); end if;
  if length(btrim(coalesce(new.state, ''))) <> 2 then v_miss := array_append(v_miss, 'UF'); end if;
  if new.ie_indicator = '9' then
    if nullif(btrim(coalesce(new.im, '')), '') is null then v_miss := array_append(v_miss, 'Inscrição municipal'); end if;
    if nullif(btrim(coalesce(new.cnae, '')), '') is null then v_miss := array_append(v_miss, 'CNAE'); end if;
  end if;
  if array_length(v_miss, 1) is not null then
    raise exception 'Preencha os campos obrigatórios: %', array_to_string(v_miss, ', ') using errcode = '23514';
  end if;
  return new;
end $fn$;

drop trigger if exists gestor_company_required_guard on public.gestor_company;
create trigger gestor_company_required_guard
  before insert or update of legal_name, cnpj, tax_regime, email, zip, street, number, district, city, state, im, cnae, ie_indicator
  on public.gestor_company
  for each row execute function public.gestor_company_required_guard();

commit;

notify pgrst, 'reload schema';

-- Conferencia: o que falta em cada empresa ja cadastrada (so aparece como erro no proximo salvamento)
select store_id,
  nullif(concat_ws(', ',
    case when nullif(btrim(coalesce(legal_name, '')), '') is null then 'Razão social' end,
    case when length(regexp_replace(coalesce(cnpj, ''), '\D', '', 'g')) <> 14 then 'CNPJ' end,
    case when tax_regime is null then 'Regime tributário' end,
    case when nullif(btrim(coalesce(email, '')), '') is null then 'E-mail' end,
    case when length(regexp_replace(coalesce(zip, ''), '\D', '', 'g')) <> 8 then 'CEP' end,
    case when nullif(btrim(coalesce(street, '')), '') is null then 'Rua' end,
    case when nullif(btrim(coalesce(number, '')), '') is null then 'Número' end,
    case when nullif(btrim(coalesce(district, '')), '') is null then 'Bairro' end,
    case when nullif(btrim(coalesce(city, '')), '') is null then 'Cidade' end,
    case when length(btrim(coalesce(state, ''))) <> 2 then 'UF' end,
    case when ie_indicator = '1' and nullif(btrim(coalesce(ie, '')), '') is null then 'Inscrição estadual' end,
    case when ie_indicator = '9' and nullif(btrim(coalesce(im, '')), '') is null then 'Inscrição municipal' end,
    case when ie_indicator = '9' and nullif(btrim(coalesce(cnae, '')), '') is null then 'CNAE' end,
    case when ie_indicator is null then 'Contribuinte' end), '') as faltando
from public.gestor_company;