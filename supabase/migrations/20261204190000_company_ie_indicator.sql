begin;

alter table public.gestor_company add column if not exists ie_indicator text;

alter table public.gestor_company drop constraint if exists gestor_company_ie_indicator_chk;
alter table public.gestor_company add constraint gestor_company_ie_indicator_chk
  check (ie_indicator is null or ie_indicator in ('1','2','9'));

-- Preenche a partir do que ja existe (a empresa em branco continua sem valor)
update public.gestor_company
   set ie_indicator = case when ie_exempt then '2' else '1' end
 where ie_indicator is null
   and (ie_exempt or nullif(btrim(coalesce(ie, '')), '') is not null);

create or replace function public.gestor_company_ie_guard()
returns trigger
language plpgsql
set search_path = public
as $fn$
begin
  if new.ie_indicator is null then
    raise exception 'Selecione o tipo de contribuinte.' using errcode = '23514';
  end if;
  new.ie := nullif(btrim(coalesce(new.ie, '')), '');
  if new.ie_indicator = '2' then
    new.ie := null;
  elsif new.ie_indicator = '1' and new.ie is null then
    raise exception 'Informe a inscrição estadual (contribuinte de ICMS).' using errcode = '23514';
  end if;
  new.ie_exempt := (new.ie_indicator = '2');
  return new;
end $fn$;

drop trigger if exists gestor_company_ie_guard on public.gestor_company;
create trigger gestor_company_ie_guard
  before insert or update of ie, ie_exempt, ie_indicator on public.gestor_company
  for each row execute function public.gestor_company_ie_guard();

create or replace function public.gestor_company_save(p_store uuid, p_data jsonb)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_cnpj  text := regexp_replace(coalesce(p_data->>'cnpj', ''), '\D', '', 'g');
  v_zip   text := regexp_replace(coalesce(p_data->>'zip', ''), '\D', '', 'g');
  v_cnae  text := regexp_replace(coalesce(p_data->>'cnae', ''), '\D', '', 'g');
  v_ibge  text := regexp_replace(coalesce(p_data->>'ibge_code', ''), '\D', '', 'g');
  v_state text := upper(btrim(coalesce(p_data->>'state', '')));
  v_reg   text := nullif(btrim(coalesce(p_data->>'tax_regime', '')), '');
  v_email text := lower(btrim(coalesce(p_data->>'email', '')));
  v_ind   text := nullif(btrim(coalesce(p_data->>'ie_indicator', '')), '');
  v_ie    text := nullif(btrim(coalesce(p_data->>'ie', '')), '');
  v_exempt boolean;
  v_logo  text := nullif(btrim(coalesce(p_data->>'logo_url', '')), '');
begin
  if not public.gestor_fin_can(p_store, 'editar') then
    raise exception 'Sem permissão para editar os dados da empresa';
  end if;
  if v_ind is null or v_ind not in ('1','2','9') then
    raise exception 'Selecione o tipo de contribuinte.';
  end if;
  if v_ind = '1' and v_ie is null then
    raise exception 'Informe a inscrição estadual (contribuinte de ICMS).';
  end if;
  v_exempt := (v_ind = '2');
  if v_exempt then v_ie := null; end if;
  if v_logo is not null and v_logo !~* '^https?://' then
    raise exception 'Logotipo inválido';
  end if;
  if v_cnpj <> '' and length(v_cnpj) <> 14 then raise exception 'CNPJ deve ter 14 dígitos'; end if;
  if v_zip <> '' and length(v_zip) <> 8 then raise exception 'CEP deve ter 8 dígitos'; end if;
  if v_cnae <> '' and length(v_cnae) <> 7 then raise exception 'CNAE deve ter 7 dígitos'; end if;
  if v_state <> '' and v_state !~ '^[A-Z]{2}$' then raise exception 'UF deve ter 2 letras'; end if;
  if v_email <> '' and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'E-mail inválido'; end if;
  if v_reg is not null and v_reg not in ('mei','simples','presumido','real') then raise exception 'Regime tributário inválido'; end if;

  insert into public.gestor_company as g (
    store_id, legal_name, trade_name, cnpj, ie, ie_indicator, ie_exempt, im, cnae, tax_regime, email, phone, website,
    zip, street, number, complement, district, city, state, ibge_code, updated_at, updated_by)
  values (
    p_store,
    nullif(btrim(coalesce(p_data->>'legal_name', '')), ''),
    nullif(btrim(coalesce(p_data->>'trade_name', '')), ''),
    nullif(v_cnpj, ''),
    v_ie,
    v_ind,
    v_exempt,
    nullif(btrim(coalesce(p_data->>'im', '')), ''),
    nullif(v_cnae, ''),
    v_reg,
    nullif(v_email, ''),
    nullif(btrim(coalesce(p_data->>'phone', '')), ''),
    nullif(btrim(coalesce(p_data->>'website', '')), ''),
    nullif(v_zip, ''),
    nullif(btrim(coalesce(p_data->>'street', '')), ''),
    nullif(btrim(coalesce(p_data->>'number', '')), ''),
    nullif(btrim(coalesce(p_data->>'complement', '')), ''),
    nullif(btrim(coalesce(p_data->>'district', '')), ''),
    nullif(btrim(coalesce(p_data->>'city', '')), ''),
    nullif(v_state, ''),
    nullif(v_ibge, ''),
    now(), auth.uid())
  on conflict (store_id) do update set
    legal_name = excluded.legal_name, trade_name = excluded.trade_name, cnpj = excluded.cnpj,
    ie = excluded.ie, ie_indicator = excluded.ie_indicator, ie_exempt = excluded.ie_exempt,
    im = excluded.im, cnae = excluded.cnae,
    tax_regime = excluded.tax_regime, email = excluded.email, phone = excluded.phone, website = excluded.website,
    zip = excluded.zip, street = excluded.street, number = excluded.number, complement = excluded.complement,
    district = excluded.district, city = excluded.city, state = excluded.state, ibge_code = excluded.ibge_code,
    updated_at = now(), updated_by = auth.uid();

  -- Sincroniza com o cadastro da loja no SLL Hub
  if p_data ? 'logo_url' then
    update public.stores set logo_url = v_logo, updated_at = now() where id = p_store;
  end if;

  begin
    update public.stores s set
      store_email    = coalesce(nullif(s.store_email, ''), nullif(v_email, '')),
      store_whatsapp = coalesce(nullif(s.store_whatsapp, ''), nullif(btrim(coalesce(p_data->>'phone', '')), '')),
      store_url      = coalesce(nullif(s.store_url, ''), nullif(btrim(coalesce(p_data->>'website', '')), ''))
    where s.id = p_store;
  exception when others then
    raise notice 'Hub: contato nao sincronizado: %', sqlerrm;
  end;

  begin
    update public.stores s set billing_data =
      (case when jsonb_typeof(to_jsonb(s.billing_data)) = 'object' then to_jsonb(s.billing_data) else '{}'::jsonb end)
      || jsonb_strip_nulls(jsonb_build_object(
        'legal_name', nullif(btrim(coalesce(p_data->>'legal_name', '')), ''),
        'cnpj', nullif(v_cnpj, ''),
        'ie', v_ie,
        'zip', nullif(v_zip, ''),
        'street', nullif(btrim(coalesce(p_data->>'street', '')), ''),
        'number', nullif(btrim(coalesce(p_data->>'number', '')), ''),
        'complement', nullif(btrim(coalesce(p_data->>'complement', '')), ''),
        'district', nullif(btrim(coalesce(p_data->>'district', '')), ''),
        'city', nullif(btrim(coalesce(p_data->>'city', '')), ''),
        'state', nullif(v_state, '')))
    where s.id = p_store;
  exception when others then
    raise notice 'Hub: dados de cobranca nao sincronizados: %', sqlerrm;
  end;
end $function$;

commit;

notify pgrst, 'reload schema';

-- Conferencia: a empresa em branco deve aparecer com ie_indicator vazio ate ser escolhido na tela
select store_id, ie_indicator, ie_exempt, coalesce(ie, '') as ie from public.gestor_company;