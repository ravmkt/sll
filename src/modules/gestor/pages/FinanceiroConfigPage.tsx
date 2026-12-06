// SLL-FIN-V2
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { KeyRound, Loader2, Plus, Trash2 } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useLoja } from '@/contexts/LojaContext';
import { cn } from '@/lib/utils';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import {
  METHOD_LABEL, METHOD_ORDER, SCOPE_LABEL, clearGatewayKey, getFinConfig, saveFinConfig, saveGatewayKey,
} from '../services/financeiro';
import type { FinConfig, FinMethodKey, FinPayload, FinScope } from '../services/financeiro';
import { channelName, getChannelsConfig } from '../services/canaisConfig';
import GatewayFeesPanel from '../components/GatewayFeesPanel';
import GatewaysPanel from '../components/GatewaysPanel';
import AsaasWebhookPanel from '../components/AsaasWebhookPanel';
import ExpirationCard from '../components/ExpirationCard';
import { expiryError, getPaymentExpiry, savePaymentExpiry } from '../services/financeiro';
import type { PayExpiry } from '../services/financeiro';

type GwKey = 'pagarme' | 'asaas';
type GwState = { exists: boolean; enabled: boolean; mode: 'test' | 'live'; has_secret: boolean };

type Form = {
  settings: { max_installments: string; max_interest_free: string; min_installment_value: string; pix_key_type: string; pix_key: string; pix_receiver_name: string; pix_city: string };
  methods: Record<FinMethodKey, { enabled: boolean; scope: FinScope; discount_pct: string; receive_days: string }>;
  debitFee: string;
  creditFees: Record<number, string>;
  gateways: Record<GwKey, GwState>;
  map: { platform_method: string; method: FinMethodKey; installments?: number | null }[];
};

const TABS = [
  { k: 'meios', l: 'Meios de pagamento' },
  { k: 'cartao', l: 'Cartão de crédito e débito' },
  { k: 'pix', l: 'Pix' },
  { k: 'boleto', l: 'Boleto' },
  { k: 'integracoes', l: 'Integrações' },
] as const;
type Tab = (typeof TABS)[number]['k'];

const CONNECT: { key: GwKey; name: string; fieldLabel: string; placeholder: string; where: string }[] = [
  {
    key: 'pagarme', name: 'Pagar.me', fieldLabel: 'Chave secreta (começa com sk_)', placeholder: 'sk_test_... ou sk_...',
    where: 'Painel do Pagar.me › Configurações › Chaves. Use a chave secreta, nunca a pública (pk_). Chave sk_test_ funciona em modo teste.',
  },
  {
    key: 'asaas', name: 'Asaas', fieldLabel: 'Chave de API (começa com $aact_)', placeholder: '$aact_...',
    where: 'Painel do Asaas › Integrações › Chave de API. A chave de sandbox ($aact_hmlg_) funciona em modo teste.',
  },
];

const SUGGESTED: { platform_method: string; method: FinMethodKey }[] = [
  { platform_method: 'pix', method: 'pix' },
  { platform_method: 'credit_card', method: 'credit' },
  { platform_method: 'pix_in_installments', method: 'credit' },
  { platform_method: 'billet', method: 'boleto' },
];

const str = (n: number) => (n ? String(n).replace('.', ',') : '');
const num = (s: string) => { const t = s.trim().replace(',', '.'); return t === '' ? 0 : Number(t); };
const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const digitsOf = (s: string) => s.replace(/\D/g, '');

function toForm(c: FinConfig): Form {
  const methods = {} as Form['methods'];
  for (const k of METHOD_ORDER) {
    const m = c.methods.find((x) => x.method === k);
    methods[k] = { enabled: m ? m.enabled : true, scope: m ? m.scope : 'both', discount_pct: str(m?.discount_pct ?? 0), receive_days: String(m?.receive_days ?? 0) };
  }
  const creditFees: Record<number, string> = {};
  for (let n = 1; n <= 24; n++) creditFees[n] = str(c.fees.find((f) => f.method === 'credit' && f.installments === n)?.fee_pct ?? 0);
  const gateways = {} as Form['gateways'];
  for (const p of CONNECT) {
    const g = c.gateways.find((x) => x.provider === p.key);
    gateways[p.key] = { exists: !!g, enabled: g?.enabled ?? false, mode: g?.mode ?? 'test', has_secret: g?.has_secret ?? false };
  }
  return {
    settings: {
      max_installments: String(c.settings.max_installments), max_interest_free: String(c.settings.max_interest_free),
      min_installment_value: str(c.settings.min_installment_value), pix_key_type: c.settings.pix_key_type ?? '',
      pix_key: c.settings.pix_key ?? '', pix_receiver_name: c.settings.pix_receiver_name ?? '', pix_city: c.settings.pix_city ?? '',
    },
    methods,
    debitFee: str(c.fees.find((f) => f.method === 'debit' && f.installments === 1)?.fee_pct ?? 0),
    creditFees,
    gateways,
    map: c.platform_map.map((p) => ({ platform_method: p.platform_method, method: p.method, installments: p.installments ?? null })),
  };
}

function normalizePix(type: string, raw: string): string | null {
  const v = raw.trim();
  if (type === 'cpf') { const d = digitsOf(v); return d.length === 11 ? d : null; }
  if (type === 'cnpj') { const d = digitsOf(v); return d.length === 14 ? d : null; }
  if (type === 'email') { const e = v.toLowerCase(); return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) ? e : null; }
  if (type === 'phone') {
    const d = digitsOf(v);
    if (d.length === 10 || d.length === 11) return '+55' + d;
    if ((d.length === 12 || d.length === 13) && d.startsWith('55')) return '+' + d;
    return null;
  }
  if (type === 'random') return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v.toLowerCase() : null;
  return null;
}

function build(f: Form): { error: string } | { payload: FinPayload } {
  const maxI = Number(f.settings.max_installments);
  if (!Number.isInteger(maxI) || maxI < 1 || maxI > 24) return { error: 'O máximo de parcelas deve ficar entre 1 e 24.' };
  const free = Number(f.settings.max_interest_free);
  if (!Number.isInteger(free) || free < 1 || free > maxI) return { error: 'As parcelas sem juros devem ficar entre 1 e o máximo de parcelas.' };
  const minV = num(f.settings.min_installment_value);
  if (!Number.isFinite(minV) || minV < 0) return { error: 'Parcela mínima inválida.' };

  const methods = [];
  for (const k of METHOD_ORDER) {
    const m = f.methods[k];
    const d = num(m.discount_pct);
    const days = Number(m.receive_days === '' ? 0 : m.receive_days);
    if (!Number.isFinite(d) || d < 0 || d >= 100) return { error: `Desconto de ${METHOD_LABEL[k]} deve ficar entre 0 e 99,99.` };
    if (!Number.isInteger(days) || days < 0 || days > 365) return { error: `Prazo de recebimento de ${METHOD_LABEL[k]} deve ficar entre 0 e 365 dias.` };
    methods.push({ method: k, enabled: m.enabled, scope: m.scope, discount_pct: d, receive_days: days });
  }

  const fees: FinPayload['fees'] = [];
  const deb = num(f.debitFee);
  if (!Number.isFinite(deb) || deb < 0 || deb >= 100) return { error: 'A taxa do débito deve ficar entre 0 e 99,999.' };
  fees.push({ method: 'debit', installments: 1, fee_pct: deb });
  for (let n = 1; n <= maxI; n++) {
    const v = num(f.creditFees[n] ?? '');
    if (!Number.isFinite(v) || v < 0 || v >= 100) return { error: `A taxa do crédito em ${n}x deve ficar entre 0 e 99,999.` };
    fees.push({ method: 'credit', installments: n, fee_pct: v });
  }

  let pixKey: string | null = null;
  const type = f.settings.pix_key_type;
  if (f.settings.pix_key.trim()) {
    if (!type) return { error: 'Escolha o tipo da chave Pix.' };
    pixKey = normalizePix(type, f.settings.pix_key);
    if (!pixKey) return { error: 'A chave Pix não confere com o tipo escolhido.' };
    if (!f.settings.pix_receiver_name.trim() || !f.settings.pix_city.trim()) return { error: 'Informe o nome do recebedor e a cidade do Pix.' };
  }
  if (f.settings.pix_receiver_name.length > 25) return { error: 'Nome do recebedor: no máximo 25 caracteres.' };
  if (f.settings.pix_city.length > 15) return { error: 'Cidade do Pix: no máximo 15 caracteres.' };

  const seen = new Set<string>();
  const map: FinPayload['platform_map'] = [];
  for (const r of f.map) {
    const pm = r.platform_method.trim();
    if (!pm) continue;
    if (seen.has(pm.toLowerCase())) return { error: `A forma "${pm}" da Yampi está repetida.` };
    seen.add(pm.toLowerCase());
    map.push({ platform: 'yampi', platform_method: pm, method: r.method, installments: r.method === 'credit' ? (r.installments ?? null) : null });
  }

  const gateways: FinPayload['gateways'] = [];
  for (const p of CONNECT) {
    const g = f.gateways[p.key];
    if (g.enabled && !g.has_secret) return { error: `Cadastre a chave do ${p.name} antes de ativar.` };
    if (g.exists || g.has_secret) gateways.push({ provider: p.key, enabled: g.enabled, mode: g.mode, has_secret: g.has_secret });
  }

  return {
    payload: {
      settings: {
        max_installments: maxI, max_interest_free: free, min_installment_value: minV,
        pix_key_type: pixKey ? type : null, pix_key: pixKey,
        pix_receiver_name: f.settings.pix_receiver_name.trim() || null, pix_city: f.settings.pix_city.trim() || null,
      },
      methods, fees, gateways,
      platform_map: map,
    },
  };
}

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-[color:var(--sll-tbl-border)] bg-[color:var(--sll-tbl-bg)] p-4 shadow-sm">
      <h3 className="sll-th">{title}</h3>
      {hint && <p className="sll-caption mb-3 mt-1">{hint}</p>}
      <div className={hint ? '' : 'mt-3'}>{children}</div>
    </section>
  );
}

const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)] disabled:cursor-not-allowed';
const dangerLink = 'cursor-pointer text-xs font-semibold text-[color:var(--sll-danger)] hover:underline disabled:cursor-not-allowed disabled:opacity-50';

export default function FinanceiroConfigPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const [qs] = useSearchParams();
  const canalQs = qs.get('canal');
  const abaQs = qs.get('aba');
  const abaInit: Tab = abaQs === 'parcelas' ? 'cartao' : (TABS.some((t) => t.k === abaQs) ? (abaQs as Tab) : 'meios');
  const [canalBase, setCanalBase] = useState<string | null>(null);
  const canal = canalQs || canalBase || '';
  const [base, setBase] = useState<Form | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<Tab>(abaInit);
  const [sample, setSample] = useState('1000');
  const [keyFor, setKeyFor] = useState<GwKey | null>(null);
  const [keyVal, setKeyVal] = useState('');
  const [keyBusy, setKeyBusy] = useState(false);
  const [gwKey, setGwKey] = useState(0);
  const [exp, setExp] = useState<PayExpiry | null>(null);
  const [expBase, setExpBase] = useState<PayExpiry | null>(null);

  /** Sem ?canal= na URL: usa o canal-base de pagamentos (is_fin_base). Se nao houver, cai no pdv. */
  useEffect(() => {
    if (canalQs || !storeId) return;
    let off = false;
    void getChannelsConfig(storeId)
      .then((cfg) => {
        if (off) return;
        const b = cfg.channels.find((c) => (c as unknown as { is_fin_base?: boolean }).is_fin_base);
        setCanalBase(b?.channel ?? 'pdv');
      })
      .catch((e: Error) => { if (!off) { setCanalBase('pdv'); showError(e.message || 'Erro ao localizar o canal-base.'); } });
    return () => { off = true; };
  }, [storeId, canalQs]);

  const load = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    if (!canal) return; // aguardando resolver o canal-base
    try {
      const c = await getFinConfig(storeId, canal);
      const f = toForm(c);
      setBase(f); setForm(f); setCanEdit(c.can_edit);
      try { const x = await getPaymentExpiry(storeId, canal); setExp(x); setExpBase(x); } catch { setExp(null); setExpBase(null); }
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar o financeiro.');
    } finally {
      setLoading(false);
    }
  }, [storeId, canal]);

  useEffect(() => { if (!lojaLoading) void load(); }, [lojaLoading, load]);

  const finDirty = useMemo(() => !!form && !!base && JSON.stringify(form) !== JSON.stringify(base), [form, base]);
  const expDirty = useMemo(() => !!exp && !!expBase && JSON.stringify(exp) !== JSON.stringify(expBase), [exp, expBase]);
  const dirty = finDirty || expDirty;

  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const maxN = useMemo(() => {
    const n = Number(form?.settings.max_installments);
    return Number.isInteger(n) ? Math.min(24, Math.max(0, n)) : 0;
  }, [form?.settings.max_installments]);

  const preview = useMemo(() => {
    if (!form) return [];
    const amount = Number(sample.replace(',', '.')) || 0;
    const free = Number(form.settings.max_interest_free) || 1;
    const minV = num(form.settings.min_installment_value) || 0;
    return Array.from({ length: maxN }, (_, i) => {
      const n = i + 1;
      const fee = num(form.creditFees[n] ?? '') || 0;
      const withInt = n > free && fee > 0;
      const total = withInt ? amount / (1 - fee / 100) : amount;
      return { n, withInt, total, per: total / n, blocked: n > 1 && amount / n < minV };
    });
  }, [form, sample, maxN]);

  if (loading || lojaLoading || !form) {
    return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" /></div>;
  }

  const ro = !canEdit;
  const set = (fn: (f: Form) => Form) => setForm((f) => (f ? fn(f) : f));
  const setSetting = (k: keyof Form['settings'], v: string) => set((f) => ({ ...f, settings: { ...f.settings, [k]: v } }));
  const setMethod = (k: FinMethodKey, patch: Partial<Form['methods'][FinMethodKey]>) =>
    set((f) => ({ ...f, methods: { ...f.methods, [k]: { ...f.methods[k], ...patch } } }));
  const setGw = (k: GwKey, patch: Partial<GwState>) =>
    set((f) => ({ ...f, gateways: { ...f.gateways, [k]: { ...f.gateways[k], ...patch } } }));
  const patchGwBoth = (k: GwKey, patch: Partial<GwState>) => {
    const fn = (f: Form | null): Form | null => (f ? { ...f, gateways: { ...f.gateways, [k]: { ...f.gateways[k], ...patch } } } : f);
    setBase(fn); setForm(fn);
  };

  const save = async () => {
    if (!storeId || !form) return;
    const r = finDirty && canEdit ? build(form) : null;
    if (r && 'error' in r) { showError(r.error); return; }
    const expErr = expDirty && exp?.can_edit ? expiryError(exp) : null;
    if (expErr) { showError(expErr); return; }
    setSaving(true);
    try {
      if (r) await saveFinConfig(storeId, r.payload, canal);
      if (expDirty && exp?.can_edit) await savePaymentExpiry(storeId, canal, exp);
      showSuccess('Configurações salvas.');
      await load();
      setGwKey((k) => k + 1);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const keyProvider = CONNECT.find((p) => p.key === keyFor) ?? null;

  const submitKey = async () => {
    if (!storeId || !keyFor || !keyProvider) return;
    if (!keyVal.trim()) { showError(`Cole a chave do ${keyProvider.name}.`); return; }
    setKeyBusy(true);
    try {
      const mode = await saveGatewayKey(storeId, keyFor, keyVal.trim());
      patchGwBoth(keyFor, { exists: true, has_secret: true, mode });
      setKeyVal(''); setKeyFor(null);
      setGwKey((k) => k + 1);
      showSuccess(`Chave do ${keyProvider.name} validada e guardada com segurança (${mode === 'live' ? 'produção' : 'teste'}).`);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setKeyBusy(false);
    }
  };

  const removeKey = async (k: GwKey) => {
    const p = CONNECT.find((x) => x.key === k);
    if (!storeId || !p || !window.confirm(`Remover a chave do ${p.name}? O gateway será desativado.`)) return;
    setKeyBusy(true);
    try {
      await clearGatewayKey(storeId, k);
      patchGwBoth(k, { has_secret: false, enabled: false });
      setGwKey((x) => x + 1);
      showSuccess('Chave removida.');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setKeyBusy(false);
    }
  };

  const tabBtn = (k: Tab, l: string) => (
    <button
      key={k} type="button" onClick={() => setTab(k)}
      className={cn('cursor-pointer rounded-xl px-4 py-2 text-sm font-semibold transition-colors',
        tab === k
          ? 'bg-[color:var(--sll-b-brand)] text-[color:var(--sll-on-primary)]'
          : 'bg-[color:var(--sll-surface-2)] text-[color:var(--sll-text-muted)] hover:bg-[color:var(--sll-b-bg-200)] hover:text-[color:var(--sll-text)]')}
    >{l}</button>
  );

  const boleto = form.methods.boleto;
  const connected = CONNECT.filter((p) => form.gateways[p.key].has_secret);

  return (
    <div className="space-y-4">
      <SllPageHeader
        title="Meios de pagamento"
        subtitle={'Canal: ' + channelName(canal) + '. Formas aceitas, cartão, Pix, boleto e integrações.'}
        actions={(canEdit || !!exp?.can_edit) ? (
          <>
            {dirty && <button type="button" disabled={saving} onClick={() => { setForm(base); setExp(expBase); }} className={sllBtnGhost}>Descartar</button>}
            <button type="button" disabled={!dirty || saving} onClick={() => void save()} className={sllBtnPrimary}>
              {saving && <Loader2 size={15} className="animate-spin" />}Salvar alterações
            </button>
          </>
        ) : undefined}
      />

      {ro && (
        <p className="rounded-xl border border-[color:var(--sll-warning)] bg-[color:var(--sll-surface-2)] px-4 py-2 text-sm font-medium text-[color:var(--sll-text)]">
          Você pode ver estas configurações, mas só o dono e quem tem permissão de edição em Configurações altera.
        </p>
      )}

      <div className="flex flex-wrap gap-2">{TABS.map((t) => tabBtn(t.k, t.l))}</div>

      {tab === 'meios' && (
        <Card title="Meios de pagamento" hint="Desative o que a loja não aceita. Descontos e prazos de recebimento ficam salvos para o PDV e o financeiro. O Boleto ainda não é oferecido no PDV: depende da emissão por um gateway.">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-sm">
              <thead>
                <tr className="sll-th">
                  <th className="py-2 text-left">Meio</th><th className="py-2">Ativo</th><th className="py-2">Onde vale</th>
                  <th className="py-2">Desconto (%)</th><th className="py-2">Recebimento (dias)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[color:var(--sll-tbl-divider)]">
                {METHOD_ORDER.map((k) => {
                  const m = form.methods[k];
                  return (
                    <tr key={k}>
                      <td className="py-2 font-semibold text-[color:var(--sll-text)]">{METHOD_LABEL[k]}</td>
                      <td className="py-2 text-center"><input type="checkbox" className={checkCls} disabled={ro} checked={m.enabled} onChange={(e) => setMethod(k, { enabled: e.target.checked })} /></td>
                      <td className="px-2 py-2">
                        <select className={sllFieldCls + ' cursor-pointer'} disabled={ro} value={m.scope} onChange={(e) => setMethod(k, { scope: e.target.value as FinScope })}>
                          {(Object.keys(SCOPE_LABEL) as FinScope[]).map((s) => <option key={s} value={s}>{SCOPE_LABEL[s]}</option>)}
                        </select>
                      </td>
                      <td className="px-2 py-2"><input className={sllFieldCls + ' text-center'} inputMode="decimal" disabled={ro} placeholder="0" value={m.discount_pct} onChange={(e) => setMethod(k, { discount_pct: e.target.value })} /></td>
                      <td className="px-2 py-2"><input className={sllFieldCls + ' text-center'} inputMode="numeric" disabled={ro} value={m.receive_days} onChange={(e) => setMethod(k, { receive_days: e.target.value.replace(/\D/g, '') })} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'cartao' && (
        <>
          <Card title="Regras do parcelamento">
            <div className="grid gap-3 sm:grid-cols-3">
              <SllField label="Máximo de parcelas (1 a 24)">
                <input className={sllFieldCls} inputMode="numeric" disabled={ro} value={form.settings.max_installments} onChange={(e) => setSetting('max_installments', e.target.value.replace(/\D/g, ''))} />
              </SllField>
              <SllField label="Parcelas sem juros (até)">
                <input className={sllFieldCls} inputMode="numeric" disabled={ro} value={form.settings.max_interest_free} onChange={(e) => setSetting('max_interest_free', e.target.value.replace(/\D/g, ''))} />
              </SllField>
              <SllField label="Parcela mínima (R$)">
                <input className={sllFieldCls} inputMode="decimal" disabled={ro} placeholder="0,00" value={form.settings.min_installment_value} onChange={(e) => setSetting('min_installment_value', e.target.value)} />
              </SllField>
            </div>
          </Card>

          {exp && (
            <ExpirationCard
              title="Validade do link de pagamento (cartão)"
              hint="Tempo que o cliente tem para pagar pelo link de cartão do gateway. Depois disso a cobrança expira. Sem Asaas conectado, este prazo não tem efeito."
              minutes={exp.card_min} disabled={!exp.can_edit}
              onChange={(m) => setExp((x) => (x ? { ...x, card_min: m } : x))}
            />
          )}

          <Card title="Taxas do cartão" hint="Acima das parcelas sem juros, a taxa vira juros para o cliente: valor ÷ (1 − taxa). No débito e nas parcelas sem juros, a taxa é custo da loja.">
            <div className="mb-3 max-w-[12rem]">
              <SllField label="Débito (1x) %">
                <input className={sllFieldCls + ' text-center'} inputMode="decimal" disabled={ro} placeholder="0" value={form.debitFee} onChange={(e) => set((f) => ({ ...f, debitFee: e.target.value }))} />
              </SllField>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
              {Array.from({ length: maxN }, (_, i) => i + 1).map((n) => (
                <SllField key={n} label={`Crédito ${n}x %`}>
                  <input className={sllFieldCls + ' text-center'} inputMode="decimal" disabled={ro} placeholder="0" value={form.creditFees[n] ?? ''} onChange={(e) => set((f) => ({ ...f, creditFees: { ...f.creditFees, [n]: e.target.value } }))} />
                </SllField>
              ))}
              {maxN === 0 && <p className="col-span-full text-sm text-[color:var(--sll-text-muted)]">Informe o máximo de parcelas acima.</p>}
            </div>
          </Card>

          <Card title="Taxas por gateway" hint="Cada gateway tem o seu conjunto de taxas. O canal que usa o gateway aplica estas taxas; canal sem gateway segue as taxas do cartão acima.">
            <GatewayFeesPanel storeId={storeId} canEdit={canEdit} maxN={maxN} reloadKey={gwKey} />
          </Card>

          <Card title="Simulação">
            <div className="mb-3 max-w-[12rem]">
              <SllField label="Valor da venda (R$)">
                <input className={sllFieldCls} inputMode="decimal" value={sample} onChange={(e) => setSample(e.target.value)} />
              </SllField>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {preview.map((r) => (
                <div key={r.n} className={cn('rounded-lg border px-3 py-2 text-xs border-[color:var(--sll-tbl-border)]', r.blocked && 'text-[color:var(--sll-tbl-muted)] line-through')}>
                  <p className="font-bold text-[color:var(--sll-text)]">{r.n}x de {brl(r.per)}</p>
                  <p className={r.withInt ? 'text-[color:var(--sll-warning)]' : 'text-[color:var(--sll-success)]'}>
                    {r.blocked ? 'abaixo da parcela mínima' : r.withInt ? `com juros · total ${brl(r.total)}` : 'sem juros'}
                  </p>
                </div>
              ))}
            </div>
          </Card>
        </>
      )}

      {tab === 'pix' && (
        <Card title="Chave Pix da loja" hint="Usada para gerar o QR e o copia-e-cola das vendas no PDV. A confirmação do recebimento é manual.">
          <div className="grid gap-3 sm:grid-cols-3">
            <SllField label="Tipo da chave">
              <select className={sllFieldCls + ' cursor-pointer'} disabled={ro} value={form.settings.pix_key_type} onChange={(e) => setSetting('pix_key_type', e.target.value)}>
                <option value="">Não informada</option>
                <option value="cpf">CPF</option>
                <option value="cnpj">CNPJ</option>
                <option value="email">E-mail</option>
                <option value="phone">Telefone</option>
                <option value="random">Chave aleatória</option>
              </select>
            </SllField>
            <SllField label="Chave" className="sm:col-span-2">
              <input className={sllFieldCls} disabled={ro} value={form.settings.pix_key} onChange={(e) => setSetting('pix_key', e.target.value)} />
            </SllField>
            <SllField label="Nome do recebedor (até 25)">
              <input className={sllFieldCls} maxLength={25} disabled={ro} value={form.settings.pix_receiver_name} onChange={(e) => setSetting('pix_receiver_name', e.target.value)} />
            </SllField>
            <SllField label="Cidade (até 15)">
              <input className={sllFieldCls} maxLength={15} disabled={ro} value={form.settings.pix_city} onChange={(e) => setSetting('pix_city', e.target.value)} />
            </SllField>
          </div>
        </Card>
      )}

      {tab === 'pix' && exp && (
        <ExpirationCard
          title="Validade da cobrança Pix"
          hint="Tempo que o cliente tem para pagar o Pix gerado pelo gateway. Depois disso a cobrança expira e a reserva de estoque é liberada. Sem Asaas conectado, este prazo não tem efeito."
          minutes={exp.pix_min} disabled={!exp.can_edit}
          onChange={(m) => setExp((x) => (x ? { ...x, pix_min: m } : x))}
        />
      )}

      {tab === 'boleto' && (
        <>
          <Card title="Boleto" hint="Regras do boleto neste canal. Descontos e prazo de recebimento ficam salvos para o financeiro.">
            <div className="grid gap-3 sm:grid-cols-4">
              <SllField label="Ativo">
                <label className="flex h-[var(--sll-control-h)] cursor-pointer items-center gap-2 text-sm font-semibold text-[color:var(--sll-text)]">
                  <input type="checkbox" className={checkCls} disabled={ro} checked={boleto.enabled} onChange={(e) => setMethod('boleto', { enabled: e.target.checked })} />
                  Aceitar boleto
                </label>
              </SllField>
              <SllField label="Onde vale">
                <select className={sllFieldCls + ' cursor-pointer'} disabled={ro} value={boleto.scope} onChange={(e) => setMethod('boleto', { scope: e.target.value as FinScope })}>
                  {(Object.keys(SCOPE_LABEL) as FinScope[]).map((s) => <option key={s} value={s}>{SCOPE_LABEL[s]}</option>)}
                </select>
              </SllField>
              <SllField label="Desconto (%)">
                <input className={sllFieldCls + ' text-center'} inputMode="decimal" disabled={ro} placeholder="0" value={boleto.discount_pct} onChange={(e) => setMethod('boleto', { discount_pct: e.target.value })} />
              </SllField>
              <SllField label="Recebimento (dias)">
                <input className={sllFieldCls + ' text-center'} inputMode="numeric" disabled={ro} value={boleto.receive_days} onChange={(e) => setMethod('boleto', { receive_days: e.target.value.replace(/\D/g, '') })} />
              </SllField>
            </div>
          </Card>

          {exp && (
            <Card title="Validade do boleto" hint="Prazo em dias para o cliente pagar o boleto gerado pelo gateway. O boleto vence às 23:59 do último dia e, depois disso, a cobrança é cancelada e a reserva de estoque é liberada. Sem Asaas conectado, este prazo não tem efeito.">
              <div className="max-w-[12rem]">
                <SllField label="Prazo (1 a 30 dias)">
                  <input
                    className={sllFieldCls + ' text-center'} inputMode="numeric" maxLength={2}
                    disabled={!exp.can_edit}
                    value={exp.boleto_days > 0 ? String(exp.boleto_days) : ''}
                    onChange={(e) => {
                      const v = Number(e.target.value.replace(/\D/g, '') || 0);
                      setExp((x) => (x ? { ...x, boleto_days: v } : x));
                    }}
                  />
                </SllField>
              </div>
            </Card>
          )}

          <Card title="Emissão do boleto" hint="Os pedidos da Yampi pagos em boleto (billet) já entram como Boleto, se a forma estiver vinculada em Integrações. A emissão de boleto no PDV depende de um gateway conectado e ainda não está disponível.">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-[color:var(--sll-text-muted)]">Gateways conectados:</span>
              {connected.length === 0
                ? <span className="font-semibold text-[color:var(--sll-text)]">nenhum</span>
                : connected.map((p) => (
                  <span key={p.key} className="inline-flex items-center gap-2 rounded-full border border-[color:var(--sll-tbl-border)] px-3 py-1 text-[11px] font-bold text-[color:var(--sll-text)]">
                    <i className="h-2 w-2 rounded-full bg-[color:var(--sll-success)]" />{p.name}
                  </span>
                ))}
            </div>
          </Card>
        </>
      )}

      {tab === 'integracoes' && (
        <>
          <Card title={'Plataforma de e-commerce: ' + channelName(canal)} hint={'Diga como cada forma de pagamento que chega de ' + channelName(canal) + ' é tratada no Gestor.'}>
            <div className="space-y-2">
              {form.map.map((r, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2">
                  <div className="w-full sm:w-64">
                    <input className={sllFieldCls} disabled={ro} placeholder={'Nome em ' + channelName(canal) + ' (ex.: credit_card)'} value={r.platform_method}
                      onChange={(e) => set((f) => ({ ...f, map: f.map.map((x, j) => (j === i ? { ...x, platform_method: e.target.value } : x)) }))} />
                  </div>
                  {r.method === 'credit' ? (
                    <div className="w-28 shrink-0">
                      <input
                        type="number" min={1} max={24}
                        className={sllFieldCls}
                        disabled={ro}
                        placeholder="Parcelas"
                        title="Parcelas fixas (opcional). Deixe em branco para usar as parcelas da venda."
                        value={r.installments ?? ''}
                        onChange={(e) => {
                          const v = e.target.value;
                          set((f) => ({ ...f, map: f.map.map((x, j) => (j === i ? { ...x, installments: v === '' ? null : Math.max(1, Math.min(24, Number(v))) } : x)) }));
                        }}
                      />
                    </div>
                  ) : (
                    <div className="hidden w-28 shrink-0 sm:block" aria-hidden="true" />
                  )}
                  <span className="shrink-0 text-xs text-[color:var(--sll-text-muted)]">vira</span>
                  <div className="w-full sm:w-56">
                    <select className={sllFieldCls + ' cursor-pointer'} disabled={ro} value={r.method}
                      onChange={(e) => set((f) => ({ ...f, map: f.map.map((x, j) => (j === i ? { ...x, method: e.target.value as FinMethodKey } : x)) }))}>
                      {METHOD_ORDER.map((k) => <option key={k} value={k}>{METHOD_LABEL[k]}</option>)}
                    </select>
                  </div>
                  {canEdit && (
                    <button type="button" title="Remover" onClick={() => set((f) => ({ ...f, map: f.map.filter((_, j) => j !== i) }))}
                      className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-text-muted)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-danger)]"><Trash2 size={15} /></button>
                  )}
                </div>
              ))}
              {form.map.length === 0 && <p className="text-sm text-[color:var(--sll-text-muted)]">Nenhuma forma vinculada.</p>}
            </div>
            {canEdit && (
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={sllBtnGhost} onClick={() => set((f) => ({ ...f, map: [...f.map, { platform_method: '', method: 'credit' }] }))}><Plus size={15} /> Adicionar forma</button>
                <button type="button" className={sllBtnGhost} onClick={() => set((f) => {
                  const have = new Set(f.map.map((x) => x.platform_method.toLowerCase()));
                  return { ...f, map: [...f.map, ...SUGGESTED.filter((s) => !have.has(s.platform_method))] };
                })}>Usar sugeridas da Yampi</button>
              </div>
            )}
          </Card>

          <Card title="Gateways cadastrados" hint="Cadastre os gateways da loja. As taxas ficam em Cartão de crédito e débito e o gateway de cada canal é escolhido em Canais.">
            <GatewaysPanel storeId={storeId} canEdit={canEdit} onChanged={() => setGwKey((k) => k + 1)} />
          </Card>

          {CONNECT.map((p) => {
            const g = form.gateways[p.key];
            return (
              <Card key={p.key} title={'Gateway de pagamento: ' + p.name} hint={`A chave é testada no ${p.name} e guardada em cofre. Ela nunca aparece nesta tela depois de salva.`}>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-2 rounded-full border border-[color:var(--sll-tbl-border)] px-3 py-1 text-[11px] font-bold text-[color:var(--sll-text)]">
                    <i className={cn('h-2 w-2 rounded-full', g.has_secret ? 'bg-[color:var(--sll-success)]' : 'bg-[color:var(--sll-text-muted)]')} />
                    {g.has_secret ? `Conectado · ${g.mode === 'live' ? 'Produção' : 'Teste'}` : 'Não conectado'}
                  </span>
                  {canEdit && (
                    <button type="button" disabled={keyBusy} className={sllBtnGhost} onClick={() => { setKeyVal(''); setKeyFor(p.key); }}>
                      <KeyRound size={15} /> {g.has_secret ? 'Trocar chave' : 'Cadastrar chave'}
                    </button>
                  )}
                  {canEdit && g.has_secret && (
                    <button type="button" disabled={keyBusy} className={dangerLink} onClick={() => void removeKey(p.key)}>Remover chave</button>
                  )}
                  <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm font-semibold text-[color:var(--sll-text)]">
                    <input type="checkbox" className={checkCls} disabled={ro || !g.has_secret} checked={g.enabled}
                      onChange={(e) => setGw(p.key, { enabled: e.target.checked })} />
                    {p.name} ativo
                  </label>
                </div>
              </Card>
            );
          })}
          {form.gateways.asaas.has_secret && <AsaasWebhookPanel storeId={storeId} canEdit={canEdit} />}
          <p className="sll-caption">Mercado Pago e Stripe: em breve.</p>
        </>
      )}

      <SllModal
        open={!!keyFor}
        onOpenChange={(o) => { if (!o && !keyBusy) setKeyFor(null); }}
        title={'Chave do ' + (keyProvider?.name ?? '')}
        size="md"
        footer={(
          <>
            <button type="button" disabled={keyBusy} onClick={() => setKeyFor(null)} className={sllBtnGhost}>Cancelar</button>
            <button type="button" disabled={keyBusy} onClick={() => void submitKey()} className={sllBtnPrimary}>
              {keyBusy && <Loader2 size={15} className="animate-spin" />}Validar e guardar
            </button>
          </>
        )}
      >
        {keyProvider && (
          <>
            <SllField label={keyProvider.fieldLabel}>
              <input type="password" autoComplete="off" className={sllFieldCls} value={keyVal} onChange={(e) => setKeyVal(e.target.value)} placeholder={keyProvider.placeholder} />
            </SllField>
            <p className="sll-caption mt-2">{keyProvider.where}</p>
          </>
        )}
      </SllModal>
    </div>
  );
}