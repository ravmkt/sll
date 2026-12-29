import { useCallback, useEffect, useMemo, useState } from 'react';
import { CreditCard, Loader2, Play, RefreshCw, Save, Search } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';

const sb: any = supabase;

type PayMethod = 'PIX' | 'BOLETO' | 'CREDIT_CARD';

type PaymentRules = {
  monthly_methods: PayMethod[];
  annual_free_months: number;
  annual_max_installments: number;
  installment_1x_free: boolean;
  monthly_interest_rate_pct: number;
  allow_two_cards_monthly: boolean;
  allow_two_cards_annual: boolean;
  boleto_due_days: number;
  schedule_during_trial: boolean;
};

type LegRow = {
  id: string;
  store_name: string | null;
  subscription_id: string;
  leg_index: number;
  mode: string;
  billing_type: string;
  base_amount_cents: number;
  interest_cents: number;
  total_amount_cents: number;
  installment_count: number;
  installment_value_cents: number;
  card_brand: string | null;
  card_last4: string | null;
  scheduled_for: string | null;
  due_date: string | null;
  status: string;
  error_message: string | null;
  created_at: string;
};

const DEFAULT_PAY: PaymentRules = {
  monthly_methods: ['PIX', 'BOLETO', 'CREDIT_CARD'],
  annual_free_months: 2,
  annual_max_installments: 12,
  installment_1x_free: true,
  monthly_interest_rate_pct: 2.99,
  allow_two_cards_monthly: true,
  allow_two_cards_annual: true,
  boleto_due_days: 3,
  schedule_during_trial: true,
};

const PREVIEW_PLANS = [
  { label: 'Starter (R$ 490/ano)', cents: 49000 },
  { label: 'Pro (R$ 990/ano)', cents: 99000 },
  { label: 'Scale (R$ 1.990/ano)', cents: 199000 },
];

const STATUS_CLS: Record<string, string> = {
  paid: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  scheduled: 'bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)] border-[color:var(--sll-b-brand-border)]',
  pending: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  overdue: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  failed: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  refunded: 'bg-slate-700 text-slate-200 border-slate-600',
  canceled: 'bg-slate-800 text-slate-400 border-slate-700',
};

const brl = (cents: number) => (Math.round(cents) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtDt = (iso: string | null) =>
  iso ? new Date(iso.length === 10 ? iso + 'T12:00:00Z' : iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—';

function calcPreview(baseCents: number, installments: number, monthlyRatePct: number, firstFree: boolean) {
  if (installments === 1 && firstFree) return { n: 1, rate: 0, inst: baseCents, total: baseCents, interest: 0 };
  if (monthlyRatePct <= 0) return { n: installments, rate: 0, inst: Math.round(baseCents / installments), total: baseCents, interest: 0 };
  const i = monthlyRatePct / 100;
  const pmt = (baseCents * i) / (1 - Math.pow(1 + i, -installments));
  const inst = Math.round(pmt);
  const total = inst * installments;
  return { n: installments, rate: monthlyRatePct, inst, total, interest: Math.max(0, total - baseCents) };
}

export default function RegrasGestorPagamentoCard() {
  const [rules, setRules] = useState<PaymentRules>(DEFAULT_PAY);
  const [legs, setLegs] = useState<LegRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [previewBase, setPreviewBase] = useState(99000);
  const [feesRef, setFeesRef] = useState<{ env: string; fees: any } | null>(null);
  const [loadingFees, setLoadingFees] = useState(false);
  const [runningDry, setRunningDry] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [rRes, lRes] = await Promise.all([
        sb.rpc('get_gestor_rules'),
        sb.rpc('admin_list_subscription_legs', { p_limit: 40 }),
      ]);
      if (rRes.data?.payment) setRules({ ...DEFAULT_PAY, ...rRes.data.payment });
      if (Array.isArray(lRes.data)) setLegs(lRes.data);
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao carregar regras de pagamento.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadAll(); }, [loadAll]);

  const toggleMethod = (m: PayMethod) => {
    setRules((prev) => {
      const has = prev.monthly_methods.includes(m);
      const next = has ? prev.monthly_methods.filter((x) => x !== m) : [...prev.monthly_methods, m];
      if (next.length === 0) {
        toast.warning('Mantenha ao menos um meio de pagamento ativo no mensal.');
        return prev;
      }
      return { ...prev, monthly_methods: next };
    });
  };

  const save = async () => {
    setSaving(true);
    try {
      const { error } = await sb.rpc('admin_set_gestor_payment_rules', { p_patch: rules });
      if (error) throw new Error(error.message);
      toast.success('Regras de pagamento salvas sem deploy.');
      await loadAll();
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao salvar regras de pagamento.');
    } finally {
      setSaving(false);
    }
  };

  const fetchAsaasFees = async () => {
    setLoadingFees(true);
    try {
      const { data, error } = await supabase.functions.invoke('asaas-checkout', {
        body: { action: 'get_asaas_fees' },
      });
      if (error || data?.error) throw new Error(data?.message || error?.message || 'Erro ao consultar taxas.');
      setFeesRef({ env: data.env, fees: data.fees });
      toast.success(`Taxas carregadas do Asaas (${data.env}) apenas como referência.`);
    } catch (e: any) {
      toast.error(e?.message || 'Não foi possível consultar /myAccount/fees.');
    } finally {
      setLoadingFees(false);
    }
  };

  const runScheduledDry = async () => {
    setRunningDry(true);
    try {
      const { data, error } = await supabase.functions.invoke('charge-scheduled-trials', {
        body: { dry_run: true },
      });
      if (error || data?.error) throw new Error(data?.message || error?.message || 'Erro na simulação.');
      toast.success(`Simulação concluída: ${data?.processed ?? 0} assinatura(s) pronta(s) para cobrança hoje.`);
    } catch (e: any) {
      toast.error(e?.message || 'Falha ao simular charge-scheduled-trials.');
    } finally {
      setRunningDry(false);
    }
  };

  const previewRows = useMemo(() => {
    const out = [];
    for (let n = 1; n <= rules.annual_max_installments; n++) {
      out.push(calcPreview(previewBase, n, rules.monthly_interest_rate_pct, rules.installment_1x_free));
    }
    return out;
  }, [previewBase, rules.annual_max_installments, rules.monthly_interest_rate_pct, rules.installment_1x_free]);

  const cardCls = 'rounded-2xl border border-slate-800 bg-slate-900/90 p-5 text-slate-100';
  const inpCls = 'rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-[color:var(--sll-b-brand)]';

  return (
    <div className="space-y-6">
      <section className={`${cardCls} space-y-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-white">
              <CreditCard className="h-4 w-4 text-[color:var(--sll-b-brand)]" />
              2. Pagamento (Mensal, Anual parcelado, Juros e Dois cartões)
            </h2>
            <p className="text-xs text-slate-400">
              A tabela abaixo é a fonte única de juros exibida antes de confirmar no Checkout. /myAccount/fees serve apenas como referência.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadAll()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs font-bold text-slate-200 hover:border-[color:var(--sll-b-brand)] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Atualizar
            </button>
            <button
              type="button"
              disabled={saving || loading}
              onClick={() => void save()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[color:var(--sll-b-brand)] px-4 py-2 text-xs font-bold text-white hover:bg-[color:var(--sll-b-brand-hover)] disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Salvar pagamento
            </button>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 py-4 text-sm text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-[color:var(--sll-b-brand)]" /> Carregando...
          </div>
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-4">
              <label className="space-y-1.5 text-xs">
                <span className="block font-bold text-slate-300">Meses grátis no anual</span>
                <input
                  type="number" min={0} max={6} value={rules.annual_free_months}
                  onChange={(e) => setRules((p) => ({ ...p, annual_free_months: Math.max(0, Math.min(6, Number(e.target.value) || 0)) }))}
                  className={`${inpCls} w-28`}
                />
              </label>

              <label className="space-y-1.5 text-xs">
                <span className="block font-bold text-slate-300">Máx. parcelas no anual</span>
                <input
                  type="number" min={1} max={12} value={rules.annual_max_installments}
                  onChange={(e) => setRules((p) => ({ ...p, annual_max_installments: Math.max(1, Math.min(12, Number(e.target.value) || 12)) }))}
                  className={`${inpCls} w-28`}
                />
              </label>

              <label className="space-y-1.5 text-xs">
                <span className="block font-bold text-slate-300">Juros fixo (% a.m., Price)</span>
                <input
                  type="number" step="0.01" min={0} max={15} value={rules.monthly_interest_rate_pct}
                  onChange={(e) => setRules((p) => ({ ...p, monthly_interest_rate_pct: Math.max(0, Math.min(15, Number(e.target.value) || 0)) }))}
                  className={`${inpCls} w-28`}
                />
              </label>

              <label className="space-y-1.5 text-xs">
                <span className="block font-bold text-slate-300">Venc. boleto mensal (dias)</span>
                <input
                  type="number" min={1} max={30} value={rules.boleto_due_days}
                  onChange={(e) => setRules((p) => ({ ...p, boleto_due_days: Math.max(1, Math.min(30, Number(e.target.value) || 3)) }))}
                  className={`${inpCls} w-28`}
                />
              </label>
            </div>

            <div className="space-y-1.5 text-xs">
              <span className="block font-bold text-slate-300">Meios habilitados no plano mensal</span>
              <div className="flex flex-wrap gap-4 pt-1">
                {([['PIX', 'Pix'], ['BOLETO', 'Boleto'], ['CREDIT_CARD', 'Cartão de crédito']] as const).map(([m, label]) => (
                  <label key={m} className="inline-flex cursor-pointer items-center gap-2 text-slate-200">
                    <input type="checkbox" checked={rules.monthly_methods.includes(m)} onChange={() => toggleMethod(m)} />
                    {label}
                  </label>
                ))}
              </div>
            </div>

            <div className="grid gap-3 border-t border-slate-800 pt-4 text-xs md:grid-cols-2">
              {([
                ['installment_1x_free', '1x no cartão sem juros'],
                ['allow_two_cards_monthly', 'Permitir dois cartões no mensal (tudo ou nada)'],
                ['allow_two_cards_annual', 'Permitir dois cartões no anual (parcelas independentes)'],
                ['schedule_during_trial', 'No trial, agendar parcelado / 2 cartões para o fim (tokenização)'],
              ] as const).map(([key, label]) => (
                <label key={key} className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5 text-slate-200">
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(rules[key])}
                    onChange={(e) => setRules((p) => ({ ...p, [key]: e.target.checked }))}
                  />
                </label>
              ))}
            </div>

            <div className="space-y-3 border-t border-slate-800 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-300">Prévia das parcelas anuais (1x..{rules.annual_max_installments}x)</span>
                <select value={previewBase} onChange={(e) => setPreviewBase(Number(e.target.value))} className={`${inpCls} text-xs`}>
                  {PREVIEW_PLANS.map((pl) => <option key={pl.cents} value={pl.cents}>{pl.label}</option>)}
                </select>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {previewRows.map((row) => (
                  <div key={row.n} className="rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs">
                    <p className="font-bold text-white">{row.n}x de {brl(row.inst)}</p>
                    <p className="text-[11px] text-slate-400">
                      Total {brl(row.total)} {row.interest > 0 ? `(juros ${brl(row.interest)})` : '(sem juros)'}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-4">
              <button
                type="button" disabled={loadingFees} onClick={() => void fetchAsaasFees()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs font-bold text-slate-200 hover:border-[color:var(--sll-b-brand)] disabled:opacity-50"
              >
                {loadingFees ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                Consultar taxas no Asaas (/myAccount/fees)
              </button>
              <button
                type="button" disabled={runningDry} onClick={() => void runScheduledDry()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[color:var(--sll-b-brand-soft)] px-3 py-2 text-xs font-bold text-[color:var(--sll-b-brand)] hover:opacity-90 disabled:opacity-50"
              >
                {runningDry ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                Simular cobranças pós-trial (dry-run)
              </button>
            </div>

            {feesRef && (
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-[11px] text-slate-300">
                <p className="mb-1 font-bold text-white">Referência /myAccount/fees ({feesRef.env})</p>
                <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono text-[10px] text-slate-400">
                  {JSON.stringify(feesRef.fees, null, 2)}
                </pre>
              </div>
            )}
          </>
        )}
      </section>

      <section className={`${cardCls} space-y-3`}>
        <h2 className="text-base font-bold text-white">Cobranças / pernas de pagamento recentes ({loading ? '—' : legs.length})</h2>
        {loading ? (
          <p className="text-xs text-slate-400">Carregando...</p>
        ) : legs.length === 0 ? (
          <p className="text-xs text-slate-400">Nenhuma perna registrada ainda.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-3">Loja</th>
                  <th className="px-2 py-2">Cartão/Perna</th>
                  <th className="px-2 py-2">Modo / Meio</th>
                  <th className="px-2 py-2">Base + Juros</th>
                  <th className="px-2 py-2">Parcelas</th>
                  <th className="px-2 py-2">Agend./Venc.</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="py-2 pl-2">Detalhe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {legs.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2 pr-3 font-semibold text-white">{l.store_name || '—'}</td>
                    <td className="px-2 py-2 text-slate-300">#{l.leg_index}{l.card_last4 ? ` · **** ${l.card_last4}` : ''}</td>
                    <td className="px-2 py-2 text-slate-300">{l.mode} / {l.billing_type}</td>
                    <td className="px-2 py-2 text-slate-200">{brl(l.base_amount_cents)}{l.interest_cents > 0 ? ` + ${brl(l.interest_cents)}` : ''}</td>
                    <td className="px-2 py-2 text-slate-300">{l.installment_count}x ({brl(l.installment_value_cents)})</td>
                    <td className="px-2 py-2 text-slate-300">{fmtDt(l.scheduled_for || l.due_date)}</td>
                    <td className="px-2 py-2">
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${STATUS_CLS[l.status] ?? ''}`}>{l.status}</span>
                    </td>
                    <td className="py-2 pl-2 text-slate-400">{l.error_message || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
