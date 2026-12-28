import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ImagePlus, Loader2, Search, Trash2 } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import StoreEmailSettingsCard from '../components/StoreEmailSettingsCard';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { EMPTY_COMPANY, IE_INDICATORS, REGIMES, getCompany, saveCompany, requiredFields, uploadStoreLogo, validateCompany } from '../services/empresa';
import { isValidCpf } from '../services/empresa';
import type { Company, CompanyErrors, PersonType } from '../services/empresa';
import { fetchCep, fetchCnpj, fmtCep, fmtCnpjCpf, isValidCnpj, onlyDigits } from '../services/fornecedoresLookup';

const fmt = (c: Company): Company => ({ ...c, cnpj: fmtCnpjCpf(c.cnpj), zip: fmtCep(c.zip) });

// Máscara aplicada enquanto a pessoa digita (com ou sem pontos, traço e barra)
const maskCnpj = (v: string) =>
  onlyDigits(v).slice(0, 14)
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
const maskCnpjCpf = (v: string) => {
  const d = onlyDigits(v).slice(0, 14);
  if (d.length <= 11) {
    return d
      .replace(/^(\d{3})(\d)/, '$1.$2')
      .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d)/, '.$1-$2');
  }
  return d
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
};
const isValidCpf = (v: string) => {
  const d = onlyDigits(v);
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(d[i]) * (10 - i);
  let r1 = (sum * 10) % 11;
  if (r1 === 10) r1 = 0;
  if (r1 !== Number(d[9])) return false;
  sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(d[i]) * (11 - i);
  let r2 = (sum * 10) % 11;
  if (r2 === 10) r2 = 0;
  return r2 === Number(d[10]);
};
const maskCep = (v: string) => onlyDigits(v).slice(0, 8).replace(/^(\d{5})(\d)/, '$1-$2');

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800/50">
      <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{title}</h3>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

export default function EmpresaPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const [form, setForm] = useState<Company>(EMPTY_COMPANY);
  const [base, setBase] = useState<Company>(EMPTY_COMPANY);
  const [canEdit, setCanEdit] = useState(false);
  const [saved, setSaved] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [lookup, setLookup] = useState<'cnpj' | 'cep' | null>(null);
  const [errors, setErrors] = useState<CompanyErrors>({});
  const [logoBusy, setLogoBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastAutoCnpjRef = useRef<string>('');
  useEffect(() => {
    if (!canEdit || loading || lookup !== null) return;
    if (form.person_type !== 'pj') return;
    const digits = onlyDigits(form.cnpj);
    if (digits.length !== 14) { lastAutoCnpjRef.current = ''; return; }
    if (lastAutoCnpjRef.current === digits) return;
    if (!isValidCnpj(digits)) return;
    lastAutoCnpjRef.current = digits;
    void cnpjLookup(form.cnpj);
  }, [canEdit, loading, lookup, form.person_type, form.cnpj]);

  const load = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    try {
      const r = await getCompany(storeId);
      const f = fmt(r.company);
      setForm(f); setBase(f); setCanEdit(r.canEdit); setSaved(r.saved);
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar a empresa.');
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => { if (!lojaLoading) void load(); }, [lojaLoading, load]);

  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(base), [form, base]);
  const hasIssues = useMemo(() => Object.keys(validateCompany(form)).length > 0, [form]);
  const required = useMemo(() => new Set<keyof Company>(requiredFields(form)), [form]);


  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const set = <K extends keyof Company>(k: K, v: Company[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => { if (!e[k]) return e; const n = { ...e }; delete n[k]; return n; });
  };
  const errCls = (k: keyof Company) => (errors[k] ? ' !border-rose-500' : '');
  const errMsg = (k: keyof Company): ReactNode => (errors[k] ? <p className="mt-1 text-xs font-semibold text-rose-600">{errors[k]}</p> : null);
  const ro = !canEdit;

  const txt = (label: string, k: keyof Company, cls = '', extra: { max?: number; placeholder?: string; type?: string } = {}) => (
    <SllField label={label + (required.has(k) ? ' *' : '')} className={cls}>
      <input
        type={extra.type ?? 'text'} maxLength={extra.max} placeholder={extra.placeholder} disabled={ro}
        className={sllFieldCls + errCls(k)} data-invalid={errors[k] ? 'true' : undefined}
        value={String(form[k] ?? '')} onChange={(e) => set(k, e.target.value as never)}
      />
      {errMsg(k)}
    </SllField>
  );
  const cepLookup = async (raw: string) => {
    if (onlyDigits(raw).length !== 8) return;
    setLookup('cep');
    try {
      const r = await fetchCep(maskCep(raw));
      if (!r) { showError('CEP não encontrado. Preencha o endereço manualmente.'); return; }
      setForm((f) => ({
        ...f, zip: fmtCep(raw), street: r.street || f.street, district: r.district || f.district,
        city: r.city || f.city, state: r.state || f.state, ibge_code: r.ibge_code || f.ibge_code,
      }));
    } catch (e) { showError((e as Error).message); }
    finally { setLookup(null); }
  };
  const cnpjLookup = async (rawOverride?: string) => {
    const masked = maskCnpjCpf(rawOverride ?? form.cnpj);
    const digits = onlyDigits(masked);
    if (digits.length === 11) {
      if (!isValidCpf(digits)) {
        showError('CPF inválido. Confira os dígitos.');
        return;
      }
      setForm((f) => ({
        ...f,
        cnpj: masked,
        ie_indicator: f.ie_indicator || '9',
        ie_exempt: false,
        ie: '',
      }));
      showSuccess('CPF válido. Preencha ou confira os dados da pessoa física.');
      return;
    }
    if (digits.length !== 14) {
      showError('Documento incompleto. Digite 11 dígitos (CPF) ou 14 dígitos (CNPJ).');
      return;
    }
    if (!isValidCnpj(masked)) {
      showError('CNPJ inválido. Confira os dígitos.');
      return;
    }
    setLookup('cnpj');
    try {
      const r = await fetchCnpj(masked);
      if (!r) { showError('CNPJ não encontrado na Receita.'); return; }
      let ibge = r.ibge_code;
      if (!ibge && r.zip) {
        try { ibge = (await fetchCep(r.zip))?.ibge_code ?? ''; } catch { /* segue sem IBGE */ }
      }
      setForm((f) => {
        const nextIndicator = r.ie_indicator || f.ie_indicator;
        const nextExempt = nextIndicator === '2';
        return {
          ...f,
          cnpj: masked,
          legal_name: r.legal_name || f.legal_name,
          trade_name: r.trade_name || f.trade_name || r.legal_name,
          email: r.email || f.email,
          phone: r.phone || f.phone,
          website: f.website,
          zip: r.zip ? fmtCep(r.zip) : f.zip,
          street: r.street || f.street,
          number: r.number || f.number,
          complement: r.complement || f.complement,
          district: r.district || f.district,
          city: r.city || f.city,
          state: r.state || f.state,
          ibge_code: ibge || f.ibge_code,
          tax_regime: r.tax_regime || f.tax_regime,
          ie_indicator: nextIndicator,
          ie_exempt: nextExempt,
          ie: nextExempt ? '' : (r.ie || f.ie),
          im: r.im || f.im,
          cnae: r.cnae || f.cnae,
        };
      });
      showSuccess('Dados do CNPJ preenchidos. Confira antes de salvar.');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setLookup(null);
    }
  };

  const onLogo = async (file?: File) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file || !storeId) return;
    setLogoBusy(true);
    try {
      const url = await uploadStoreLogo(storeId, file);
      set('logo_url', url);
      showSuccess('Logotipo enviado. Clique em Salvar para confirmar.');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setLogoBusy(false);
    }
  };

  const save = async () => {
    if (!storeId) return;
    const errs = validateCompany(form);
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      showError('Confira os campos marcados em vermelho.');
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-invalid="true"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      return;
    }
    setSaving(true);
    try {
      await saveCompany(storeId, { ...form, state: form.state.trim().toUpperCase(), ie_indicator: form.ie_indicator || (form.ie_exempt ? '2' : form.ie.trim() ? '1' : '9') });
      showSuccess('Dados da empresa salvos.');
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (loading || lojaLoading) {
    return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" /></div>;
  }

  return (
    <div className="space-y-4">
      <SllPageHeader
        title="Empresa"
        subtitle="Dados usados em notas fiscais, etiquetas, propostas e no envio ao contador. Preencha uma vez só."
        actions={canEdit ? (
          <>
            {dirty && <button type="button" disabled={saving} onClick={() => { setForm(base); setErrors({}); }} className={sllBtnGhost}>Descartar</button>}
            <button type="button" disabled={saving || (!dirty && saved && !hasIssues)} title={!dirty && saved && !hasIssues ? 'Nenhuma alteração para salvar' : undefined} onClick={() => void save()} className={sllBtnPrimary}>
              {saving && <Loader2 size={15} className="animate-spin" />}Salvar
            </button>
          </>
        ) : undefined}
      />
      {/* ponto5-empresa-guiada */}
      <div className="rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] p-4">
        <p className="text-xs font-bold uppercase tracking-wider text-[color:var(--sll-b-brand)]">
          Cadastro em 3 passos simples
        </p>
        <p className="mt-1 text-xs text-[color:var(--sll-muted)]">
          Os campos marcados com <strong>*</strong> são obrigatórios para emitir notas fiscais e etiquetas de envio sem erro.
        </p>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3 text-xs">
          <div className="rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-surface-2)] p-2.5">
            <strong className="text-[color:var(--sll-text)]">1. Dados da empresa</strong>
            <p className="mt-0.5 text-[color:var(--sll-muted)]">Digite ou cole o CNPJ para preencher os dados da empresa automaticamente.</p>
          </div>
          <div className="rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-surface-2)] p-2.5">
            <strong className="text-[color:var(--sll-text)]">2. Endereço de origem</strong>
            <p className="mt-0.5 text-[color:var(--sll-muted)]">Informe o CEP de onde saem os pedidos para calcular frete e NF-e.</p>
          </div>
          <div className="rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-surface-2)] p-2.5">
            <strong className="text-[color:var(--sll-text)]">3. Regime e contato</strong>
            <p className="mt-0.5 text-[color:var(--sll-muted)]">Confirme regime tributário, Inscrição Estadual e e-mail da loja.</p>
          </div>
        </div>
      </div>

      {ro && <p className="rounded-xl bg-amber-50 px-4 py-2 text-sm font-medium text-amber-800">Você pode ver estes dados, mas só o dono e quem tem permissão de edição em Configurações altera.</p>}
      {!saved && canEdit && <p className="rounded-xl bg-[color:var(--sll-b-brand-soft)] px-4 py-2 text-sm font-medium text-[color:var(--sll-b-brand)]">Preenchemos o que já existia no cadastro da loja. Confira, complete o que faltar e clique em Salvar.</p>}

      <Card title="Logotipo" hint="É o mesmo logotipo da sua loja no SLL Hub. Se enviar ou trocar aqui, o cadastro lá também é atualizado ao salvar. PNG, JPG ou WebP, até 2 MB.">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex h-20 w-40 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700">
            {form.logo_url
              ? <img src={form.logo_url} alt="Logotipo da loja" className="max-h-full max-w-full object-contain" />
              : <span className="text-xs text-slate-400">Sem logotipo</span>}
          </div>
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void onLogo(e.target.files?.[0])} />
              <button type="button" disabled={logoBusy} onClick={() => fileRef.current?.click()} className={sllBtnGhost}>
                {logoBusy ? <Loader2 size={15} className="animate-spin" /> : <ImagePlus size={15} />} {form.logo_url ? 'Trocar logotipo' : 'Enviar logotipo'}
              </button>
              {form.logo_url && (
                <button type="button" disabled={logoBusy} onClick={() => set('logo_url', '')} className={sllBtnGhost}>
                  <Trash2 size={15} /> Remover
                </button>
              )}
            </div>
          )}
        </div>
      </Card>

      <Card
        title="Dados da empresa"
        hint={form.person_type === 'pf'
          ? 'Cadastro como Pessoa Física: informe CPF, nome completo e endereço.'
          : 'Digite o CNPJ e clique em Buscar: razão social, endereço e regime vêm da Receita.'}
      >
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {(['pj', 'pf'] as PersonType[]).map((tipo) => {
            const active = form.person_type === tipo;
            return (
              <button
                key={tipo}
                type="button"
                disabled={ro}
                onClick={() => {
                  setForm((f) => ({
                    ...f,
                    person_type: tipo,
                    cnpj: '',
                    ie: tipo === 'pf' ? '' : f.ie,
                    ie_exempt: tipo === 'pj' && f.ie_indicator === '2',
                    ie_indicator: tipo === 'pf' ? '9' : (f.ie_indicator || '2'),
                  }));
                  setErrors({});
                }}
                className={
                  active
                    ? 'rounded-lg border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand)] px-3.5 py-1.5 text-xs font-semibold text-white'
                    : 'rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-surface-2)] px-3.5 py-1.5 text-xs font-semibold text-[color:var(--sll-text)]'
                }
              >
                {tipo === 'pj' ? 'Pessoa Jurídica (CNPJ)' : 'Pessoa Física (CPF)'}
              </button>
            );
          })}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <SllField label={form.person_type === 'pf' ? 'CPF *' : 'CNPJ *'}>
            <div className="flex gap-2">
              <input
                className={sllFieldCls + errCls('cnpj')}
                data-invalid={errors.cnpj ? 'true' : undefined}
                disabled={ro}
                value={form.cnpj}
                placeholder={form.person_type === 'pf' ? '000.000.000-00' : '00.000.000/0000-00'}
                inputMode="numeric"
                maxLength={form.person_type === 'pf' ? 14 : 18}
                onChange={(e) => set('cnpj', form.person_type === 'pf' ? maskCnpjCpf(e.target.value).slice(0, 14) : maskCnpj(e.target.value))}
                onKeyDown={(e) => { if (e.key === 'Enter' && canEdit && form.person_type === 'pj') { e.preventDefault(); void cnpjLookup(); } }}
              />
              {canEdit && form.person_type === 'pj' && (
                <button type="button" disabled={lookup !== null || onlyDigits(form.cnpj).length !== 14} onClick={() => void cnpjLookup()} className={sllBtnGhost + ' shrink-0 !px-4 !py-2'}>
                  {lookup === 'cnpj' ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />} Buscar
                </button>
              )}
            </div>
            {errMsg('cnpj')}
          </SllField>

          {txt(form.person_type === 'pf' ? 'Nome completo' : 'Razão social', 'legal_name', 'sm:col-span-2')}
          {form.person_type === 'pj' && txt('Nome fantasia', 'trade_name', 'sm:col-span-2')}

          {form.person_type === 'pj' && (
            <>
              <SllField label="Regime tributário *">
                <select className={sllFieldCls + ' cursor-pointer' + errCls('tax_regime')} data-invalid={errors.tax_regime ? 'true' : undefined} disabled={ro} value={form.tax_regime} onChange={(e) => set('tax_regime', e.target.value)}>
                  <option value="">Selecione</option>
                  {REGIMES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
                {errMsg('tax_regime')}
              </SllField>
              <SllField label="Contribuinte *">
                <select
                  className={sllFieldCls + ' cursor-pointer' + errCls('ie_indicator')}
                  data-invalid={errors.ie_indicator ? 'true' : undefined}
                  disabled={ro}
                  value={form.ie_indicator}
                  onChange={(e) => {
                    const val = e.target.value as Company['ie_indicator'];
                    setForm((f) => ({
                      ...f,
                      ie_indicator: val,
                      ie_exempt: val === '2',
                      ie: val === '2' ? '' : f.ie,
                    }));
                    setErrors((x) => { const n = { ...x }; delete n.ie_indicator; delete n.ie; return n; });
                  }}
                >
                  <option value="">Selecione</option>
                  {IE_INDICATORS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                {errMsg('ie_indicator')}
                {form.ie_indicator && !errors.ie_indicator && <p className="mt-1 text-xs text-slate-500">{IE_INDICATORS.find((o) => o.value === form.ie_indicator)?.hint}</p>}
              </SllField>
              <SllField label={form.ie_indicator === '1' ? 'Inscrição estadual *' : 'Inscrição estadual'}>
                <input
                  className={sllFieldCls + errCls('ie')} data-invalid={errors.ie ? 'true' : undefined}
                  disabled={ro || form.ie_indicator === '2'} value={form.ie_indicator === '2' ? '' : form.ie}
                  placeholder={form.ie_indicator === '2' ? 'Isento' : form.ie_indicator === '9' ? 'Opcional' : ''}
                  onChange={(e) => set('ie', e.target.value)}
                />
                {errMsg('ie')}
              </SllField>
              {txt('Inscrição municipal', 'im')}
              {txt('CNAE (7 dígitos)', 'cnae', '', { max: 9, placeholder: '0000000' })}
            </>
          )}
        </div>
      </Card>

      <Card title="Contato">
        <div className="grid gap-3 sm:grid-cols-3">
          {txt('E-mail', 'email', '', { type: 'email' })}
          {txt('Telefone / WhatsApp', 'phone')}
          {txt('Site da loja', 'website', '', { placeholder: 'https://' })}
        </div>
      </Card>

      <Card title="Endereço" hint="Digite o CEP e o endereço é preenchido sozinho.">
        <div className="grid gap-3 sm:grid-cols-6">
          <SllField label="CEP *" className="sm:col-span-2">
            <div className="relative">
              <input
                className={sllFieldCls + errCls('zip')} data-invalid={errors.zip ? 'true' : undefined} disabled={ro} value={form.zip} maxLength={9} placeholder="00000-000"
                inputMode="numeric"
                onChange={(e) => { const m = maskCep(e.target.value); set('zip', m); if (onlyDigits(m).length === 8) void cepLookup(m); }}
                onBlur={() => set('zip', fmtCep(form.zip))}
              />
              {lookup === 'cep' && <Loader2 size={15} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-[color:var(--sll-b-brand)]" />}
            </div>
          {errMsg('zip')}
          </SllField>
          {txt('Rua', 'street', 'sm:col-span-4')}
          {txt('Número', 'number', 'sm:col-span-2')}
          {txt('Complemento', 'complement', 'sm:col-span-4')}
          {txt('Bairro', 'district', 'sm:col-span-2')}
          {txt('Cidade', 'city', 'sm:col-span-3')}
          {txt('UF', 'state', '', { max: 2 })}
        </div>
      </Card>
          {storeId && <StoreEmailSettingsCard storeId={storeId} canEdit={canEdit} />}
    </div>
  );
}







