import React, { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  BadgeCheck,
  Barcode,
  Check,
  Copy,
  CreditCard,
  ExternalLink,
  Loader2,
  Lock,
  QrCode,
  Search,
  ShieldCheck,
  X,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useLoja } from '@/contexts/LojaContext';
import { CYCLE_MONTHS, bumpRecurring, useUpsells, type Cycle } from '@/components/checkout/OrderBumpCard';
import { brl } from '@/components/planos/planosShared';
import { extractGestorCostLimits, getCycleCents, normalizeAddonMonthlyReais } from '@/lib/planSource';
import { GESTOR_SALES_PROPOSAL } from '@/modules/gestor/data/gestorSalesProposal';
import {
  DEFAULT_PAYMENT_RULES,
  calcInstallment,
  centsToInput,
  normalizePaymentRules,
  parseMoneyInputCents,
  type PayMethod,
  type PaymentRules,
} from '@/lib/gestorPaymentMath';

const sb: any = supabase;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IN = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-[color:var(--sll-b-brand)]';
const LB = 'mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500';
const BASE_CYCLES: { key: Cycle; label: string }[] = [
  { key: 'monthly', label: 'Mensal' },
  { key: 'semiannual', label: 'Semestral' },
  { key: 'yearly', label: 'Anual' },
];
const MSG: Record<string, string> = {
  MODULE_ALREADY_SUBSCRIBED: 'Sua loja já tem este módulo ativo.',
  PLANO_INDISPONIVEL: 'Este plano não está disponível para contratação no momento.',
  ADDON_INDISPONIVEL: 'Um dos add-ons não está mais disponível. Remova-o e tente de novo.',
  CUPOM_INVALIDO: 'Cupom inválido ou esgotado.',
  PLANO_INVALIDO: 'Este plano não está disponível.',
  TRIAL_ALREADY_SCHEDULED: 'Sua assinatura já está agendada para cobrança no fim do período de teste.',
  METODO_DESABILITADO: 'Esta forma de pagamento não está habilitada no plano mensal.',
  DOIS_CARTOES_DESABILITADO: 'Pagamento com dois cartões não está ativo para este ciclo.',
  DIVISAO_INVALIDA: 'Confira a divisão dos valores entre os dois cartões.',
};

const digits = (v: string) => v.replace(/\D/g, '');
const maskDoc = (v: string) => {
  const d = digits(v).slice(0, 14);
  if (d.length <= 11) return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
  return d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2');
};
const maskCep = (v: string) => { const d = digits(v).slice(0, 8); return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d; };
const maskPhone = (v: string) => {
  const d = digits(v).slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
};
const maskCard = (v: string) => digits(v).slice(0, 19).replace(/(\d{4})(?=\d)/g, '$1 ');
const maskExp = (v: string) => { const d = digits(v).slice(0, 4); return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d; };
const luhn = (n: string) => {
  let s = 0, alt = false;
  for (let i = n.length - 1; i >= 0; i--) {
    let d = Number(n[i]);
    if (alt) { d *= 2; if (d > 9) d -= 9; }
    s += d;
    alt = !alt;
  }
  return n.length >= 13 && s % 10 === 0;
};
const expOk = (v: string) => {
  const [m, y] = v.split('/');
  if (!m || !y || y.length !== 2) return false;
  const mm = Number(m), yy = 2000 + Number(y), now = new Date();
  return mm >= 1 && mm <= 12 && (yy > now.getFullYear() || (yy === now.getFullYear() && mm >= now.getMonth() + 1));
};
const fmtDateBR = (iso?: string | null) => {
  if (!iso) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso.split('-').reverse().join('/');
  const dt = new Date(iso);
  return Number.isNaN(dt.getTime()) ? '' : dt.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
};
const fmtRate = (r: number) => r.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Plan = {
  id: string; plan_name: string; is_combo: boolean; module_slug: string | null;
  price_monthly_cents: number; price_semiannual_cents: number; price_annual_cents: number;
  limits_config?: Record<string, unknown> | null;
};
type Mod = { slug: string; name: string; logo_url: string | null };
type Pix = { payload: string; image: string; expires_at: string | null };
type BoletoRes = { line: string | null; url: string | null; due_date: string };
type CardForm = { number: string; exp: string; cvv: string; holder: string };

const EMPTY_CARD: CardForm = { number: '', exp: '', cvv: '', holder: '' };

function cycleDiscountLabel(
  prices: { monthly: number; semiannual: number; yearly: number },
  key: 'semiannual' | 'yearly',
): string | null {
  const months = key === 'semiannual' ? 6 : 12;
  const base = (prices.monthly || 0) * months;
  const current = key === 'semiannual' ? (prices.semiannual || 0) : (prices.yearly || 0);
  if (base <= 0 || current <= 0 || current >= base) return null;
  const pct = Math.round(((base - current) / base) * 100);
  return pct > 0 ? `-${pct}%` : null;
}

const safeBrl = (n: any) => { const v = Number(n); return brl(Number.isFinite(v) ? v : 0); };

function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return <div className={className}><span className={LB}>{label}</span>{children}</div>;
}

function validateCardForm(c: CardForm, prefix: string): string | null {
  if (!luhn(digits(c.number))) return `número válido do ${prefix}`;
  if (!expOk(c.exp)) return `validade (MM/AA) do ${prefix}`;
  if (digits(c.cvv).length < 3) return `CVV do ${prefix}`;
  if (c.holder.trim().length < 3) return `nome no ${prefix}`;
  return null;
}

function CheckoutPageInner() {
  const nav = useNavigate();
  const [sp, setSearchParams] = useSearchParams();
  const { user } = useAuth() as { user: any };
  const { store, storeId, loading: lojaLoading } = useLoja() as { store: any; storeId: string | null; loading: boolean };

  const planId = sp.get('plan') || '';
  const [plan, setPlan] = useState<Plan | null>(null);
  const [mods, setMods] = useState<Mod[]>([]);
  const [slugs, setSlugs] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [payRules, setPayRules] = useState<PaymentRules>(DEFAULT_PAYMENT_RULES);
  const [rulesLoading, setRulesLoading] = useState(true);

  const [cycle, setCycle] = useState<Cycle>((['monthly', 'semiannual', 'yearly'].includes(sp.get('cycle') || '') ? sp.get('cycle') : 'monthly') as Cycle);
  const [sel, setSel] = useState<Set<string>>(new Set((sp.get('addons') || '').split(',').filter((x) => UUID.test(x))));
  const upsells = useUpsells(slugs) || [];

  const [method, setMethod] = useState<PayMethod>('CREDIT_CARD');
  const [useTwoCards, setUseTwoCards] = useState(false);
  const [card, setCard] = useState<CardForm>({ ...EMPTY_CARD });
  const [card2, setCard2] = useState<CardForm>({ ...EMPTY_CARD });
  const [inst1, setInst1] = useState(1);
  const [inst2, setInst2] = useState(1);
  const [card1AmountStr, setCard1AmountStr] = useState('');

  const [f, setF] = useState({ name: '', doc: '', phone: '', cep: '', address: '', number: '', complement: '', district: '' });
  const [cityUf, setCityUf] = useState('');
  const [docLookupBusy, setDocLookupBusy] = useState(false);
  const [docLookupMsg, setDocLookupMsg] = useState<string | null>(null);
  const [agree, setAgree] = useState(false);
  const [coupon, setCoupon] = useState('');
  const [applied, setApplied] = useState<{ code: string; type: string; value: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pix, setPix] = useState<Pix | null>(null);
  const [boleto, setBoleto] = useState<BoletoRes | null>(null);
  const [subId, setSubId] = useState<string | null>(null);
  const [trialInfo, setTrialInfo] = useState<{ endsAt: string; daysLeft: number; hasAsaasSub: boolean; dateBR: string } | null>(null);
  const [trialLoading, setTrialLoading] = useState(true);
  const [trialCheckedKey, setTrialCheckedKey] = useState('');

  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));

  // Carrega regras de pagamento centralizadas do Master
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { data } = await sb.rpc('get_gestor_rules');
        if (alive && data?.payment) {
          setPayRules(normalizePaymentRules(data.payment));
        }
      } catch {
        // mantem DEFAULT_PAYMENT_RULES em falha de rede
      } finally {
        if (alive) setRulesLoading(false);
      }
    })();
    return () => { alive = false; };
  }, []);

  // Carrega plano e modulos
  useEffect(() => {
    if (!planId) { setPlan(null); setLoading(false); return; }
    let alive = true;
    (async () => {
      const modKey = sp.get('module') || 'vidlytics';
            // SLL_CHECKOUT_TIER_FALLBACK
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(planId);
      const tierParam = (sp.get('tier') || (!isUuid ? planId : '') || '').toLowerCase();
      if (!isUuid && tierParam) {
        const { data: byTier } = await sb
          .from('dynamic_plans')
          .select('id,plan_name,is_combo,module_slug,is_active,price_monthly_cents,price_semiannual_cents,price_annual_cents,limits_config')
          .eq('module_slug', 'gestor')
          .eq('plan_tier', tierParam)
          .eq('is_active', true)
          .maybeSingle();
        if (byTier) {
          setPlan(byTier as Plan);
          setLoading(false);
          return;
        }
      }
      let q = sb.from('dynamic_plans')
        .select('id,plan_name,is_combo,module_slug,is_active,price_monthly_cents,price_semiannual_cents,price_annual_cents,limits_config')
        .eq('is_active', true);
      q = UUID.test(planId) ? q.eq('id', planId) : q.eq('plan_tier', planId.toLowerCase()).eq('module_slug', modKey).eq('is_combo', false);
      const { data: p } = await q.maybeSingle();
      if (!alive) return;
      if (!p) { setLoading(false); return; }
      let list: string[] = p.module_slug ? [p.module_slug] : [];
      if (p.is_combo) {
        const { data: cm } = await sb.from('combo_modules').select('module_slug').eq('plan_id', p.id);
        list = (cm || []).map((r: any) => r.module_slug);
      }
      const { data: hm } = list.length ? await sb.from('hub_modules').select('slug,name,logo_url').in('slug', list) : { data: [] };
      if (!alive) return;
      setPlan(p as Plan); setSlugs(list); setMods((hm || []) as Mod[]); setLoading(false);
    })();
    return () => { alive = false; };
  }, [planId]);

  const lookupCnpj = async (raw: string, force = false) => {
    const d = digits(raw);
    if (d.length !== 14) return;
    setDocLookupBusy(true);
    setDocLookupMsg(null);
    try {
      const r = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${d}`);
      if (!r.ok) throw new Error('not_found');
      const j = await r.json();
      setF((p) => ({
        ...p,
        name: force || !p.name ? (j.razao_social || j.nome_fantasia || p.name) : p.name,
        phone: force || !p.phone ? (j.ddd_telefone_1 ? maskPhone(String(j.ddd_telefone_1)) : p.phone) : p.phone,
        cep: force || !p.cep ? (j.cep ? maskCep(String(j.cep)) : p.cep) : p.cep,
        address: force || !p.address ? (j.logradouro || p.address) : p.address,
        number: force || !p.number ? (j.numero || p.number) : p.number,
        complement: force || !p.complement ? (j.complemento || p.complement) : p.complement,
        district: force || !p.district ? (j.bairro || p.district) : p.district,
      }));
      if (j.municipio) {
        setCityUf((cur) => (force || !cur ? `${j.municipio}${j.uf ? ' - ' + String(j.uf).toUpperCase() : ''}` : cur));
      }
      setDocLookupMsg('Dados localizados na Receita Federal.');
    } catch {
      setDocLookupMsg('Não foi possível consultar o CNPJ automaticamente. Preencha os campos abaixo.');
    } finally {
      setDocLookupBusy(false);
    }
  };

  // Prefill seguro (sem chamar .catch() em PostgrestBuilder)
  useEffect(() => {
    if (!storeId) return;
    let alive = true;
    async function safeRun<T>(fn: () => PromiseLike<T>, label: string): Promise<T | null> {
      try {
        return await fn();
      } catch (e) {
        console.warn(`[CheckoutPage] prefill ${label}:`, e);
        return null;
      }
    }
    (async () => {
      const [biRes, gcRes, stRes] = await Promise.all([
        safeRun(() => sb.from('billing_info').select('*').eq('store_id', storeId).maybeSingle(), 'billing_info'),
        safeRun(() => sb.rpc('gestor_company_get', { p_store: storeId }), 'gestor_company_get'),
        safeRun(
          () => sb.from('stores').select('billing_data, contact_name, manager_phone, manager_whatsapp, store_whatsapp, whatsapp').eq('id', storeId).maybeSingle(),
          'stores',
        ),
      ]);
      if (!alive) return;
      const bi: any = (biRes as any)?.data ?? null;
      const gcRaw: any = (gcRes as any)?.data ?? null;
      const gc: any = gcRaw?.company ?? (gcRaw?.cnpj ? gcRaw : null);
      const stRow: any = (stRes as any)?.data ?? store ?? null;
      const bd: any = stRow?.billing_data && typeof stRow.billing_data === 'object'
        ? stRow.billing_data
        : (store?.billing_data && typeof store.billing_data === 'object' ? store.billing_data : null);

      const rawDoc = bi?.cnpj_cpf || gc?.cnpj || bd?.cnpj || '';
      const rawPhone = bi?.phone || gc?.phone || stRow?.manager_whatsapp || stRow?.store_whatsapp || stRow?.manager_phone || stRow?.whatsapp || '';
      const rawCep = bi?.cep || gc?.zip || bd?.zip || '';
      const rawName = bi?.legal_name || gc?.legal_name || gc?.trade_name || bd?.legal_name || stRow?.contact_name || '';
      const rawAddress = bi?.address || gc?.street || bd?.street || '';
      const rawNumber = bi?.number || gc?.number || bd?.number || '';
      const rawComplement = bi?.complement || gc?.complement || bd?.complement || '';
      const rawDistrict = bi?.neighborhood || gc?.district || bd?.district || '';
      const rawCity = bi?.city || gc?.city || bd?.city || '';
      const rawState = bi?.state || gc?.state || bd?.state || '';

      setF((p) => ({
        name: p.name || String(rawName || ''),
        doc: p.doc || (rawDoc ? maskDoc(String(rawDoc)) : ''),
        phone: p.phone || (rawPhone ? maskPhone(String(rawPhone)) : ''),
        cep: p.cep || (rawCep ? maskCep(String(rawCep)) : ''),
        address: p.address || String(rawAddress || ''),
        number: p.number || String(rawNumber || ''),
        complement: p.complement || String(rawComplement || ''),
        district: p.district || String(rawDistrict || ''),
      }));
      if (rawCity) {
        setCityUf((cur) => cur || `${rawCity}${rawState ? ' - ' + String(rawState).toUpperCase() : ''}`);
      }
      if (digits(String(rawDoc || '')).length === 14 && (!rawName || !rawAddress || !rawCity)) {
        void lookupCnpj(String(rawDoc));
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeId]);

  const slugsKey = [...slugs].sort().join(',');
  const currentTrialKey = storeId && slugsKey ? `${storeId}:${slugsKey}` : '';
  const isTrialChecking = Boolean(plan) && (lojaLoading || rulesLoading || (Boolean(currentTrialKey) && (trialLoading || trialCheckedKey !== currentTrialKey)));

  // Detecta trial ativo (incluindo scheduled_trial em subscription_payment_legs)
  useEffect(() => {
    if (lojaLoading) return;
    if (!storeId || !slugsKey) {
      setTrialInfo(null);
      setTrialLoading(false);
      return;
    }
    const checkKey = `${storeId}:${slugsKey}`;
    let alive = true;
    setTrialLoading(true);
    (async () => {
      try {
        const modList = slugsKey.split(',').filter(Boolean);
        const { data } = await sb.from('subscriptions')
          .select('id, status, module_key, asaas_subscription_id, current_period_end, trial_ends_at')
          .eq('store_id', storeId)
          .eq('status', 'trialing')
          .eq('is_current', true)
          .in('module_key', [...modList, 'bundle']);
        if (!alive) return;
        const live = (data || []).filter((r: any) => {
          const e = r.trial_ends_at ?? r.current_period_end;
          return e && new Date(e).getTime() > Date.now();
        });
        if (!live.length) {
          setTrialInfo(null);
          return;
        }
        live.sort((a: any, b: any) => new Date(b.trial_ends_at ?? b.current_period_end).getTime() - new Date(a.trial_ends_at ?? a.current_period_end).getTime());
        const pick = live[0];
        let hasLegSched = false;
        try {
          const { data: legs } = await sb
            .from('subscription_payment_legs')
            .select('id')
            .eq('subscription_id', pick.id)
            .in('status', ['scheduled', 'pending', 'paid'])
            .limit(1);
          hasLegSched = Boolean(legs && legs.length > 0);
        } catch { /* tabela opcional se indisponivel */ }
        if (!alive) return;
        const endIso = pick.trial_ends_at ?? pick.current_period_end;
        const ms = new Date(endIso).getTime() - Date.now();
        const dateBR = new Date(endIso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
        const todayBrt = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
        const endBrt = new Date(endIso).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
        if (endBrt <= todayBrt) {
          setTrialInfo(null);
          return;
        }
        setTrialInfo({ endsAt: endIso, daysLeft: Math.max(1, Math.ceil(ms / 86400000)), hasAsaasSub: Boolean(pick.asaas_subscription_id) || hasLegSched, dateBR });
      } catch {
        if (alive) setTrialInfo(null);
      } finally {
        if (alive) {
          setTrialCheckedKey(checkKey);
          setTrialLoading(false);
        }
      }
    })();
    return () => { alive = false; };
  }, [storeId, lojaLoading, slugsKey]);

  // PIX: aguarda confirmacao pelo webhook
  useEffect(() => {
    if (!pix || !subId) return;
    const t = setInterval(async () => {
      const { data } = await sb.from('subscriptions').select('status').eq('id', subId).maybeSingle();
      if (data && ['active', 'lifetime'].includes(data.status)) nav(`/billing/success?sub=${subId}`, { replace: true });
    }, 4000);
    return () => clearInterval(t);
  }, [pix, subId, nav]);

  const lookupCep = async () => {
    const z = digits(f.cep);
    if (z.length !== 8) return;
    try {
      const j = await (await fetch(`https://viacep.com.br/ws/${z}/json/`)).json();
      if (j.erro) return;
      setF((p) => ({ ...p, address: j.logradouro || p.address, district: j.bairro || p.district }));
      setCityUf(`${j.localidade || ''}${j.uf ? ' - ' + j.uf : ''}`);
    } catch { /* preenchimento manual */ }
  };

  // Metodos permitidos pelo Master conforme ciclo
  const allowedMethods: PayMethod[] = useMemo(() => {
    if (cycle === 'monthly') return payRules.monthly_methods;
    return ['CREDIT_CARD', 'PIX', 'BOLETO'];
  }, [cycle, payRules.monthly_methods]);

  useEffect(() => {
    if (!allowedMethods.includes(method)) setMethod(allowedMethods[0] ?? 'CREDIT_CARD');
  }, [allowedMethods, method]);

  const canTwoCards = cycle === 'monthly'
    ? payRules.allow_two_cards_monthly
    : cycle === 'yearly'
      ? payRules.allow_two_cards_annual
      : false;

  useEffect(() => {
    if (!canTwoCards && useTwoCards) setUseTwoCards(false);
  }, [canTwoCards, useTwoCards]);

  const maxInstallments = cycle === 'yearly' ? payRules.annual_max_installments : 1;
  useEffect(() => {
    if (inst1 > maxInstallments) setInst1(1);
    if (inst2 > maxInstallments) setInst2(1);
  }, [maxInstallments, inst1, inst2]);

  const months = CYCLE_MONTHS[cycle];
  const cyclePrices = plan ? { monthly: Number(plan.price_monthly_cents ?? 0), semiannual: Number(plan.price_semiannual_cents ?? 0), yearly: Number(plan.price_annual_cents ?? 0) } : null;
  const CYCLES = BASE_CYCLES.filter((c) => {
    if (c.key === 'monthly') return true;
    if (!plan) return false;
    const v = c.key === 'yearly' ? plan.price_annual_cents : plan.price_semiannual_cents;
    return Number(v || 0) > 0;
  }).map((c) => {
    const l = cyclePrices && c.key !== 'monthly' ? cycleDiscountLabel(cyclePrices, c.key) : null;
    if (c.key === 'yearly' && payRules.annual_free_months > 0) {
      return { ...c, label: `Anual (${payRules.annual_free_months} meses grátis${l ? ` · ${l}` : ''})` };
    }
    return l ? { ...c, label: `${c.label} (${l})` } : c;
  });

  const bumpIds = upsells.filter((a) => sel.has(a.id)).map((a) => a.id);
  const planCents = plan ? getCycleCents(plan, cycle === 'yearly' ? 'annual' : cycle) : 0;
  const gestorLimits = plan?.module_slug === 'gestor' ? extractGestorCostLimits(plan?.limits_config) : null;
  const discount = !applied ? 0 : applied.type === 'percentage' ? Math.round((planCents * applied.value) / 100) : Math.min(planCents, applied.value);
  const addonCents = upsells.filter((a) => sel.has(a.id)).reduce((acc, a) => acc + Math.round(normalizeAddonMonthlyReais(a.price_monthly) * 100 * (a.billing_type === 'one_time' ? 1 : months)), 0);
  const baseTotal = Math.max(0, planCents - discount + addonCents);
  const renewalCents = Math.max(0, planCents - discount + (() => { try { const n = Number(bumpRecurring(upsells, new Set(bumpIds), cycle)); return Number.isFinite(n) ? Math.round(n * 100) : 0; } catch { return 0; } })());
  const renewal = useMemo(() => { const d = trialInfo ? new Date(trialInfo.endsAt) : new Date(); d.setMonth(d.getMonth() + months); return d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }); }, [months, trialInfo]);

  // Inicializa divisao 50/50 sempre que ativa 2 cartoes ou altera baseTotal
  useEffect(() => {
    if (!useTwoCards || baseTotal < 1000) return;
    const half = Math.floor(baseTotal / 2);
    setCard1AmountStr(centsToInput(baseTotal - half));
  }, [useTwoCards, baseTotal]);

  const card1BaseCents = useMemo(() => {
    if (method !== 'CREDIT_CARD' || !useTwoCards) return baseTotal;
    return parseMoneyInputCents(card1AmountStr);
  }, [method, useTwoCards, baseTotal, card1AmountStr]);

  const card2BaseCents = useMemo(() => {
    if (method !== 'CREDIT_CARD' || !useTwoCards) return 0;
    return baseTotal - card1BaseCents;
  }, [method, useTwoCards, baseTotal, card1BaseCents]);

  const calc1 = useMemo(
    () => calcInstallment(
      card1BaseCents,
      method === 'CREDIT_CARD' ? inst1 : 1,
      payRules.monthly_interest_rate_pct,
      payRules.installment_1x_free,
    ),
    [card1BaseCents, method, inst1, payRules.monthly_interest_rate_pct, payRules.installment_1x_free],
  );

  const calc2 = useMemo(
    () => calcInstallment(
      card2BaseCents,
      method === 'CREDIT_CARD' && useTwoCards ? inst2 : 1,
      payRules.monthly_interest_rate_pct,
      payRules.installment_1x_free,
    ),
    [card2BaseCents, method, useTwoCards, inst2, payRules.monthly_interest_rate_pct, payRules.installment_1x_free],
  );

  const interestTotalCents = method === 'CREDIT_CARD'
    ? (useTwoCards ? calc1.interestCents + calc2.interestCents : calc1.interestCents)
    : 0;
  const totalWithInterestCents = baseTotal + interestTotalCents;

  const isScheduledTokenFlow = Boolean(trialInfo && payRules.schedule_during_trial && method === 'CREDIT_CARD' && (useTwoCards || cycle === 'yearly'));

  const buildInstallmentOptions = (centsAmount: number) => {
    const out = [];
    for (let n = 1; n <= maxInstallments; n++) {
      out.push(calcInstallment(centsAmount, n, payRules.monthly_interest_rate_pct, payRules.installment_1x_free));
    }
    return out;
  };

  const applyCoupon = async () => {
    const code = coupon.trim();
    if (!code || !plan) return;
    const { data, error } = await sb.rpc('validate_coupon', { p_code: code, p_plan_id: plan.id });
    if (error || !data?.valid) {
      setApplied(null);
      const R: Record<string, string> = {
        not_found: 'Cupom não encontrado.',
        expired: 'Este cupom expirou.',
        exhausted: 'Este cupom esgotou.',
        not_started: 'Este cupom ainda não está valendo.',
        plan_not_allowed: 'Este cupom não vale para este plano.',
      };
      toast.error(error ? 'Erro ao validar o cupom: ' + (error as any).message : (R[(data as any)?.reason] ?? MSG.CUPOM_INVALIDO));
      return;
    }
    setApplied({ code, type: data.type, value: Number(data.value) });
    toast.success('Cupom aplicado.');
  };

  const problem = (): string | null => {
    if (!plan) return 'plano';
    if (f.name.trim().length < 3) return 'nome do pagador';
    if (![11, 14].includes(digits(f.doc).length)) return 'CPF ou CNPJ';
    if (digits(f.phone).length < 10) return 'telefone com DDD';
    if (digits(f.cep).length !== 8) return 'CEP';
    if (!f.address.trim() || !f.number.trim()) return 'endereço e número';
    if (method === 'CREDIT_CARD') {
      if (useTwoCards) {
        if (card1BaseCents < 500 || card2BaseCents < 500 || card1BaseCents + card2BaseCents !== baseTotal) {
          return `divisão válida entre os dois cartões (mínimo R$ 5,00 em cada, soma ${safeBrl(baseTotal)})`;
        }
        const e1 = validateCardForm(card, 'Cartão 1');
        if (e1) return e1;
        const e2 = validateCardForm(card2, 'Cartão 2');
        if (e2) return e2;
      } else {
        const e1 = validateCardForm(card, 'cartão');
        if (e1) return e1;
      }
    }
    if (!agree) return 'aceite dos termos e cobrança';
    return null;
  };
  const pend = problem();

  const submit = async () => {
    if (pend || !plan || !storeId) return;
    setBusy(true);
    const [mm1, yy1] = card.exp.split('/');
    const [mm2, yy2] = card2.exp.split('/');
    const reqBody: Record<string, unknown> = {
      store_id: storeId,
      plan_id: plan.id,
      billing_cycle: cycle.toUpperCase(),
      method,
      use_two_cards: method === 'CREDIT_CARD' && useTwoCards,
      selected_addon_ids: bumpIds,
      coupon_code: applied?.code ?? null,
      payer: {
        name: f.name.trim(),
        cpfCnpj: digits(f.doc),
        email: user?.email,
        phone: digits(f.phone),
        postalCode: digits(f.cep),
        address: f.address.trim(),
        addressNumber: f.number.trim(),
        complement: f.complement.trim(),
        province: f.district.trim(),
      },
    };
    if (method === 'CREDIT_CARD') {
      if (useTwoCards) {
        reqBody.cards = [
          { holderName: card.holder.trim(), number: digits(card.number), expiryMonth: mm1, expiryYear: yy1, ccv: digits(card.cvv), amount_cents: card1BaseCents, installments: inst1 },
          { holderName: card2.holder.trim(), number: digits(card2.number), expiryMonth: mm2, expiryYear: yy2, ccv: digits(card2.cvv), amount_cents: card2BaseCents, installments: inst2 },
        ];
      } else {
        reqBody.card = { holderName: card.holder.trim(), number: digits(card.number), expiryMonth: mm1, expiryYear: yy1, ccv: digits(card.cvv) };
        reqBody.installments = inst1;
      }
    }

    const { data, error } = await supabase.functions.invoke('asaas-checkout', { body: reqBody });
    let body: any = data;
    if (error && (error as any).context) { try { body = await (error as any).context.json(); } catch { /* usa padrao */ } }
    setBusy(false);
    if (error || body?.error) {
      toast.error(body?.message || MSG[body?.error] || 'Não foi possível concluir o pagamento. Tente novamente.');
      setCard((c) => ({ ...c, cvv: '' }));
      setCard2((c) => ({ ...c, cvv: '' }));
      return;
    }
    setSubId(body.subscription_id);
    if (method === 'PIX' && body.pix) { setPix(body.pix); return; }
    if (method === 'BOLETO' && body.boleto) { setBoleto(body.boleto); return; }

    const params = new URLSearchParams({ sub: String(body.subscription_id) });
    if (body.deferred_trial && body.first_charge_date) {
      params.set('deferred', '1');
      params.set('first', String(body.first_charge_date));
    }
    if (body.scheduled_token_flow) params.set('scheduled', '1');
    if (body.use_two_cards) params.set('cards', '2');
    nav(`/billing/success?${params.toString()}`, { replace: true });
  };

  const copyText = async (text: string, msg: string) => {
    try { await navigator.clipboard.writeText(text); toast.success(msg); }
    catch { toast.error('Não foi possível copiar.'); }
  };

  if (loading) return <div className="flex min-h-screen items-center justify-center bg-slate-50"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>;
  if (!plan) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50 p-6 text-center">
        <p className="text-sm font-semibold text-slate-700">Plano não encontrado ou indisponível.</p>
        {plan?.module_slug === 'gestor' && gestorLimits && (
          <div className="mb-4 rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] p-3 text-xs text-slate-800">
            <p className="font-bold text-[color:var(--sll-b-brand)]">Tudo desde o Starter · Limites do plano</p>
            <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-3">
              <span>Usuários: <b>{gestorLimits.users ?? 'Conforme Master'}</b></span>
              <span>Storage: <b>{gestorLimits.storageGb != null ? `${gestorLimits.storageGb} GB` : 'Conforme Master'}</b></span>
              <span>Créditos Noah: <b>{gestorLimits.noahCredits ?? 'Conforme Master'}</b></span>
              <span>Pedidos/mês: <b>{gestorLimits.ordersPerMonth ?? 'Conforme Master'}</b></span>
              <span>Franquia NF-e: <b>{gestorLimits.nfeQuota ?? 'Conforme Master'}</b></span>
              <span>CNPJs: <b>{gestorLimits.cnpjs ?? 1}</b></span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {GESTOR_SALES_PROPOSAL.inActivationNotices.map((n) => (
                <span key={n.feature} className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                  {n.feature}: {n.label}
                </span>
              ))}
            </div>
          </div>
        )}
        <Link to="/dashboard/planos" className="rounded-xl bg-[color:var(--sll-b-brand)] px-5 py-2.5 text-sm font-bold text-white">Ver planos</Link>
      </div>
    );
  }

  if (isTrialChecking) {
    return (
      <div className="flex min-h-screen items-center justify-center gap-2 bg-slate-50 text-sm text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" />
        <span>Carregando condições do seu plano...</span>
      </div>
    );
  }

  const card1Cls = 'rounded-2xl border border-slate-200 bg-white p-6 shadow-sm';
  const tab = (on: boolean) =>
    `flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 px-3 py-2.5 text-sm font-bold transition-colors ${on ? 'border-[color:var(--sll-b-brand)] bg-[color:color-mix(in_srgb,var(--sll-b-brand)_5%,transparent)] text-[color:var(--sll-b-brand)]' : 'border-slate-200 text-slate-600 hover:border-slate-300'}`;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <header className="flex h-14 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-8">
        <Link to="/dashboard"><img src="/assets/sll-hub-logo-wide.png" alt="SLL Hub" className="h-8 w-auto object-contain" /></Link>
        <Link to="/dashboard/planos" className="flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-[color:var(--sll-b-brand)]"><ArrowLeft size={14} /> Voltar aos planos</Link>
      </header>

      <main className="mx-auto grid max-w-6xl gap-6 px-4 py-8 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-5">
          {upsells.length > 0 && !pix && !boleto && (
            <section className={card1Cls}>
              <h2 className="mb-4 text-lg font-black">Ofertas adicionais, selecionadas especialmente para você</h2>
              <div className="space-y-3">
                {upsells.map((a) => {
                  const on = sel.has(a.id);
                  return (
                    <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-4">
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5 text-sm font-black"><Zap size={14} className="text-[#fd8539]" /> {a.upsell_headline || a.name}</p>
                        <p className="mt-0.5 text-xs text-slate-500">{a.name}{a.description ? `: ${a.description}` : ''}</p>
                      </div>
                      <p className="text-sm font-black">{brl(Math.round(a.price_monthly * 100))}<span className="text-xs font-semibold text-slate-400">{a.billing_type === 'one_time' ? ' · único' : '/mês'}</span></p>
                      <button type="button" onClick={() => setSel((s) => { const n = new Set(s); if (n.has(a.id)) n.delete(a.id); else n.add(a.id); return n; })}
                        className={`cursor-pointer rounded-full border px-4 py-1.5 text-xs font-bold ${on ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-slate-800 text-slate-800 hover:bg-slate-50'}`}>
                        {on ? <span className="flex items-center gap-1"><Check size={13} /> Adicionado · Remover</span> : 'Selecionar'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section className={card1Cls}>
            <h2 className="mb-3 text-lg font-black">Sua conta</h2>
            <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-4 py-3 text-sm font-semibold">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-white"><Check size={12} /></span>
              {user?.email}
              <span className="ml-auto text-[11px] font-bold uppercase text-emerald-600">Verificado</span>
            </div>
          </section>

          {pix ? (
            <section className={`${card1Cls} space-y-4 text-center`}>
              <h2 className="text-lg font-black">Pague com Pix para ativar</h2>
              <img src={`data:image/png;base64,${pix.image}`} alt="QR Code Pix" className="mx-auto h-52 w-52" />
              <button type="button" onClick={() => void copyText(pix.payload, 'Código Pix copiado.')} className="mx-auto flex cursor-pointer items-center gap-2 rounded-xl bg-[color:var(--sll-b-brand)] px-5 py-2.5 text-sm font-bold text-white"><Copy size={15} /> Copiar código Pix</button>
              {trialInfo ? (
                <div className="space-y-2">
                  <p className="text-xs text-slate-600">Pagamento instantâneo via Pix: seu teste grátis segue ativo até <strong>{trialInfo.dateBR}</strong> e a cobrança só é confirmada no fim do período sem perder dias.</p>
                  <button type="button" onClick={() => nav(`/billing/success?sub=${subId}&deferred=1&first=${encodeURIComponent(trialInfo.endsAt.slice(0, 10))}`, { replace: true })} className="mx-auto block cursor-pointer rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Continuar no painel</button>
                </div>
              ) : (
                <p className="flex items-center justify-center gap-2 text-xs text-slate-500"><Loader2 size={13} className="animate-spin" /> Aguardando a confirmação do pagamento. Esta tela atualiza sozinha.</p>
              )}
            </section>
          ) : boleto ? (
            <section className={`${card1Cls} space-y-4`}>
              <div className="text-center">
                <Barcode className="mx-auto mb-2 h-10 w-10 text-[color:var(--sll-b-brand)]" />
                <h2 className="text-lg font-black">Boleto gerado com vencimento em {fmtDateBR(boleto.due_date)}</h2>
                <p className="mt-1 text-xs text-slate-600">
                  {trialInfo
                    ? `Seu teste grátis segue liberado até ${trialInfo.dateBR}. O plano pago inicia após a compensação do boleto.`
                    : 'O acesso ao plano é liberado automaticamente após a compensação bancária.'}
                </p>
              </div>
              {boleto.line && (
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[11px] font-bold uppercase text-slate-500">Linha digitável</p>
                  <p className="break-all font-mono text-xs font-bold text-slate-900">{boleto.line}</p>
                  <button type="button" onClick={() => void copyText(boleto.line!, 'Linha digitável copiada.')} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[color:var(--sll-b-brand)] px-4 py-2 text-xs font-bold text-white">
                    <Copy size={13} /> Copiar código do boleto
                  </button>
                </div>
              )}
              <div className="flex flex-wrap justify-center gap-3 pt-1">
                {boleto.url && (
                  <a href={boleto.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-bold text-slate-800 hover:bg-slate-50">
                    <ExternalLink size={14} /> Abrir / Baixar Boleto
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => nav(`/billing/success?sub=${subId}&boleto=1&first=${encodeURIComponent(boleto.due_date)}${trialInfo ? '&deferred=1' : ''}`, { replace: true })}
                  className="cursor-pointer rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
                >
                  Ir para o painel
                </button>
              </div>
            </section>
          ) : (
            <section className={`${card1Cls} space-y-5`}>
              {trialInfo && (
                <div className="rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] p-3.5 text-xs leading-relaxed text-slate-800">
                  {trialInfo.hasAsaasSub ? (
                    <p><strong>Assinatura já agendada:</strong> sua 1ª cobrança está marcada para <strong>{trialInfo.dateBR}</strong> (fim do teste grátis). Não é necessário assinar novamente.</p>
                  ) : isScheduledTokenFlow ? (
                    <p><strong>Teste grátis ativo ({trialInfo.daysLeft} {trialInfo.daysLeft === 1 ? 'dia restante' : 'dias restantes'}):</strong> você não perde seus dias. <strong>Hoje é R$ 0,00</strong> — {useTwoCards ? 'seus dois cartões serão apenas validados' : 'seu cartão será apenas validado'} agora e a cobrança (no parcelamento escolhido) acontece somente em <strong>{trialInfo.dateBR}</strong>.</p>
                  ) : (
                    <p><strong>Teste grátis ativo ({trialInfo.daysLeft} {trialInfo.daysLeft === 1 ? 'dia restante' : 'dias restantes'}):</strong> você não perde seus dias. <strong>Hoje é R$ 0,00</strong> — a 1ª cobrança acontece só em <strong>{trialInfo.dateBR}</strong>.</p>
                  )}
                </div>
              )}

              <h2 className="text-lg font-black">Insira as informações de pagamento</h2>
              <div className="flex flex-wrap gap-3">
                {allowedMethods.includes('CREDIT_CARD') && (
                  <button type="button" onClick={() => setMethod('CREDIT_CARD')} className={tab(method === 'CREDIT_CARD')}><CreditCard size={16} /> Cartão de crédito</button>
                )}
                {allowedMethods.includes('PIX') && (
                  <button type="button" onClick={() => setMethod('PIX')} className={tab(method === 'PIX')}><QrCode size={16} /> Pix</button>
                )}
                {allowedMethods.includes('BOLETO') && (
                  <button type="button" onClick={() => setMethod('BOLETO')} className={tab(method === 'BOLETO')}><Barcode size={16} /> Boleto</button>
                )}
              </div>

              {method === 'BOLETO' && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-900">
                  <p>
                    <strong>Boleto bancário:</strong> vencimento em{' '}
                    <strong>{trialInfo ? `${trialInfo.dateBR} (fim do seu teste grátis; fora do teste: ${payRules.boleto_due_days} dias corridos da emissão)` : `${payRules.boleto_due_days} dias corridos da emissão`}</strong>.
                    O acesso ao plano pago é liberado somente após a compensação bancária
                    {trialInfo ? ' — enquanto isso, seu teste grátis continua ativo normalmente.' : '.'}
                  </p>
                </div>
              )}

              {method === 'CREDIT_CARD' && (
                <div className="space-y-4">
                  {canTwoCards && (
                    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs font-bold text-slate-800">
                      <span>Usar dois cartões de crédito nesta assinatura</span>
                      <input type="checkbox" checked={useTwoCards} onChange={(e) => setUseTwoCards(e.target.checked)} className="h-4 w-4" />
                    </label>
                  )}

                  {!useTwoCards ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Número do cartão" className="sm:col-span-2"><input inputMode="numeric" autoComplete="cc-number" value={card.number} onChange={(e) => setCard({ ...card, number: maskCard(e.target.value) })} className={IN} placeholder="0000 0000 0000 0000" /></Field>
                      <Field label="Validade (MM/AA)"><input inputMode="numeric" autoComplete="cc-exp" value={card.exp} onChange={(e) => setCard({ ...card, exp: maskExp(e.target.value) })} className={IN} placeholder="MM/AA" /></Field>
                      <Field label="CVV"><input inputMode="numeric" autoComplete="cc-csc" value={card.cvv} onChange={(e) => setCard({ ...card, cvv: digits(e.target.value).slice(0, 4) })} className={IN} placeholder="123" /></Field>
                      <Field label="Nome no cartão" className="sm:col-span-2"><input autoComplete="cc-name" value={card.holder} onChange={(e) => setCard({ ...card, holder: e.target.value })} className={IN} /></Field>
                      {maxInstallments > 1 && (
                        <Field label={`Parcelas (juros da operadora: ${fmtRate(payRules.monthly_interest_rate_pct)}% a.m.)`} className="sm:col-span-2">
                          <select value={inst1} onChange={(e) => setInst1(Number(e.target.value))} className={`${IN} cursor-pointer`}>
                            {buildInstallmentOptions(baseTotal).map((opt) => (
                              <option key={opt.installments} value={opt.installments}>
                                {opt.installments}x de {safeBrl(opt.installmentValueCents)}
                                {opt.interestCents > 0
                                  ? ` · Total ${safeBrl(opt.totalCents)} (juros ${safeBrl(opt.interestCents)})`
                                  : ' (sem juros)'}
                              </option>
                            ))}
                          </select>
                        </Field>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                        <strong>Regra tudo ou nada:</strong> a soma dos dois cartões deve ser exatamente <strong>{safeBrl(baseTotal)}</strong> (mínimo R$ 5,00 em cada). Se o Cartão 2 for recusado, o Cartão 1 é estornado automaticamente.
                      </div>

                      <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-black uppercase text-slate-700">Cartão 1</p>
                          <button type="button" onClick={() => setCard1AmountStr(centsToInput(baseTotal - Math.floor(baseTotal / 2)))} className="cursor-pointer text-[11px] font-bold text-[color:var(--sll-b-brand)] hover:underline">
                            Dividir 50% / 50%
                          </button>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Field label="Valor no Cartão 1 (R$)" className="sm:col-span-2">
                            <input inputMode="decimal" value={card1AmountStr} onChange={(e) => setCard1AmountStr(e.target.value)} className={IN} placeholder="0,00" />
                          </Field>
                          <Field label="Número do cartão 1" className="sm:col-span-2"><input inputMode="numeric" value={card.number} onChange={(e) => setCard({ ...card, number: maskCard(e.target.value) })} className={IN} placeholder="0000 0000 0000 0000" /></Field>
                          <Field label="Validade (MM/AA)"><input inputMode="numeric" value={card.exp} onChange={(e) => setCard({ ...card, exp: maskExp(e.target.value) })} className={IN} placeholder="MM/AA" /></Field>
                          <Field label="CVV"><input inputMode="numeric" value={card.cvv} onChange={(e) => setCard({ ...card, cvv: digits(e.target.value).slice(0, 4) })} className={IN} placeholder="123" /></Field>
                          <Field label="Nome no cartão 1" className="sm:col-span-2"><input value={card.holder} onChange={(e) => setCard({ ...card, holder: e.target.value })} className={IN} /></Field>
                          {maxInstallments > 1 && (
                            <Field label="Parcelas no Cartão 1" className="sm:col-span-2">
                              <select value={inst1} onChange={(e) => setInst1(Number(e.target.value))} className={`${IN} cursor-pointer`}>
                                {buildInstallmentOptions(Math.max(0, card1BaseCents)).map((opt) => (
                                  <option key={opt.installments} value={opt.installments}>
                                    {opt.installments}x de {safeBrl(opt.installmentValueCents)}
                                    {opt.interestCents > 0 ? ` · Total ${safeBrl(opt.totalCents)} (juros ${safeBrl(opt.interestCents)})` : ' (sem juros)'}
                                  </option>
                                ))}
                              </select>
                            </Field>
                          )}
                        </div>
                      </div>

                      <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-black uppercase text-slate-700">Cartão 2</p>
                          <span className={`text-xs font-bold ${card2BaseCents >= 500 ? 'text-slate-700' : 'text-rose-600'}`}>
                            Valor restante: {safeBrl(card2BaseCents)}
                          </span>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Field label="Número do cartão 2" className="sm:col-span-2"><input inputMode="numeric" value={card2.number} onChange={(e) => setCard2({ ...card2, number: maskCard(e.target.value) })} className={IN} placeholder="0000 0000 0000 0000" /></Field>
                          <Field label="Validade (MM/AA)"><input inputMode="numeric" value={card2.exp} onChange={(e) => setCard2({ ...card2, exp: maskExp(e.target.value) })} className={IN} placeholder="MM/AA" /></Field>
                          <Field label="CVV"><input inputMode="numeric" value={card2.cvv} onChange={(e) => setCard2({ ...card2, cvv: digits(e.target.value).slice(0, 4) })} className={IN} placeholder="123" /></Field>
                          <Field label="Nome no cartão 2" className="sm:col-span-2"><input value={card2.holder} onChange={(e) => setCard2({ ...card2, holder: e.target.value })} className={IN} /></Field>
                          {maxInstallments > 1 && (
                            <Field label="Parcelas no Cartão 2" className="sm:col-span-2">
                              <select value={inst2} onChange={(e) => setInst2(Number(e.target.value))} className={`${IN} cursor-pointer`}>
                                {buildInstallmentOptions(Math.max(0, card2BaseCents)).map((opt) => (
                                  <option key={opt.installments} value={opt.installments}>
                                    {opt.installments}x de {safeBrl(opt.installmentValueCents)}
                                    {opt.interestCents > 0 ? ` · Total ${safeBrl(opt.totalCents)} (juros ${safeBrl(opt.interestCents)})` : ' (sem juros)'}
                                  </option>
                                ))}
                              </select>
                            </Field>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {interestTotalCents > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                      <p className="font-bold text-slate-900">Juros do parcelamento informados antes de confirmar</p>
                      <p>
                        Valor base: <strong>{safeBrl(baseTotal)}</strong> · Juros ({fmtRate(payRules.monthly_interest_rate_pct)}% a.m.):{' '}
                        <strong>+ {safeBrl(interestTotalCents)}</strong> · Total final: <strong>{safeBrl(totalWithInterestCents)}</strong>.
                      </p>
                    </div>
                  )}
                </div>
              )}

              <div className="grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 sm:col-span-2">Dados de cobrança (nota fiscal e antifraude)</p>
                <Field label="Nome ou razão social"><input value={f.name} onChange={(e) => set('name', e.target.value)} className={IN} /></Field>
                <Field label="CPF ou CNPJ">
                  <div className="flex gap-2">
                    <input
                      inputMode="numeric"
                      value={f.doc}
                      placeholder="000.000.000-00 ou 00.000.000/0000-00"
                      onChange={(e) => {
                        const m = maskDoc(e.target.value);
                        set('doc', m);
                        setDocLookupMsg(null);
                        if (digits(m).length === 14) void lookupCnpj(m);
                      }}
                      className={IN}
                    />
                    {digits(f.doc).length === 14 && (
                      <button
                        type="button"
                        disabled={docLookupBusy}
                        onClick={() => void lookupCnpj(f.doc, true)}
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-slate-300 px-3 text-xs font-bold hover:bg-slate-50 disabled:opacity-50"
                      >
                        {docLookupBusy ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
                        Buscar
                      </button>
                    )}
                  </div>
                  {docLookupMsg && <p className="mt-1 text-[11px] text-slate-500">{docLookupMsg}</p>}
                </Field>
                <Field label="Telefone"><input inputMode="tel" value={f.phone} onChange={(e) => set('phone', maskPhone(e.target.value))} className={IN} placeholder="(41) 99999-9999" /></Field>
                <Field label="CEP"><input inputMode="numeric" value={f.cep} onChange={(e) => set('cep', maskCep(e.target.value))} onBlur={lookupCep} className={IN} placeholder="00000-000" /></Field>
                <Field label="Endereço" className="sm:col-span-2"><input value={f.address} onChange={(e) => set('address', e.target.value)} className={IN} /></Field>
                <Field label="Número"><input value={f.number} onChange={(e) => set('number', e.target.value)} className={IN} /></Field>
                <Field label="Complemento"><input value={f.complement} onChange={(e) => set('complement', e.target.value)} className={IN} /></Field>
                <Field label="Bairro"><input value={f.district} onChange={(e) => set('district', e.target.value)} className={IN} /></Field>
                <Field label="Cidade / UF"><input value={cityUf} readOnly placeholder="Preenchido pelo CEP" className={`${IN} bg-slate-50 text-slate-500`} /></Field>
              </div>

              <div className="space-y-3 border-t border-slate-100 pt-4">
                <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                  <BadgeCheck size={22} className="mt-0.5 shrink-0 text-emerald-600" />
                  <div>
                    <p className="text-sm font-black text-emerald-800">Garantia incondicional de 7 dias corridos (1ª assinatura)</p>
                    <p className="text-xs text-emerald-700">Não gostou? Cancele em até 7 dias corridos da primeira assinatura e receba o reembolso integral, sem burocracia.</p>
                  </div>
                </div>
                <label className="flex cursor-pointer items-start gap-2.5 text-sm font-semibold">
                  <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1 h-4 w-4" />
                  {cycle === 'yearly'
                    ? 'Concordar com as condições do plano anual e valores exibidos acima'
                    : 'Aceitar a renovação automática para garantir acesso contínuo'}
                </label>
                <p className="text-[11px] leading-relaxed text-slate-500">
                  {trialInfo
                    ? <>Ao confirmar, <strong>nenhum valor será cobrado hoje</strong>. Você autoriza a cobrança de <strong>{safeBrl(totalWithInterestCents)}</strong>{interestTotalCents > 0 ? ` (inclui ${safeBrl(interestTotalCents)} de juros do parcelamento)` : ''} somente em <strong>{trialInfo.dateBR}</strong> (fim do seu teste grátis). </>
                    : <>Ao confirmar, você autoriza a cobrança de <strong>{safeBrl(totalWithInterestCents)}</strong>{interestTotalCents > 0 ? ` (inclui ${safeBrl(interestTotalCents)} de juros do parcelamento)` : ''} agora. </>}
                  {cycle === 'yearly'
                    ? `Renovação anual base em ${renewal} no valor de ${safeBrl(renewalCents)}. `
                    : `Renovação a cada ${months === 1 ? 'mês' : `${months} meses`} no valor de ${safeBrl(renewalCents)}, até cancelamento. `}
                  Veja os <Link to="/termos" className="underline">Termos de Serviço</Link>.
                </p>
                <button type="button" disabled={!!pend || busy || !!trialInfo?.hasAsaasSub} onClick={submit}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[color:var(--sll-b-brand)] py-3.5 text-sm font-bold text-white hover:bg-[color:var(--sll-b-brand-hover)] disabled:cursor-not-allowed disabled:opacity-40">
                  {busy ? <Loader2 size={16} className="animate-spin" /> : <Lock size={15} />}
                  {busy
                    ? 'Processando...'
                    : method === 'PIX'
                      ? 'Concordar e gerar Pix'
                      : method === 'BOLETO'
                        ? 'Concordar e gerar boleto'
                        : isScheduledTokenFlow
                          ? 'Validar cartão e agendar para o fim do teste'
                          : 'Concordar e assinar'}
                </button>
                {pend && <p className="text-center text-[11px] text-slate-400">Falta preencher: {pend}.</p>}
              </div>
            </section>
          )}
        </div>

        <aside className="h-fit space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:sticky lg:top-6">
          <h2 className="text-lg font-black">Seu carrinho</h2>
          <label className="block">
            <span className={LB}>Assinatura</span>
            <select
              value={cycle}
              onChange={(e) => {
                const nextCycle = e.target.value as Cycle;
                setCycle(nextCycle);
                const nextSp = new URLSearchParams(sp);
                nextSp.set('cycle', nextCycle);
                setSearchParams(nextSp, { replace: true });
              }}
              disabled={!!pix || !!boleto}
              className={`${IN} cursor-pointer`}
            >
              {CYCLES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
          </label>

          <div className="flex items-center gap-3 rounded-xl border border-slate-200 p-3">
            <div className="flex shrink-0 gap-1">
              {mods.map((m) => m.logo_url
                ? <img key={m.slug} src={m.logo_url} alt={m.name} className="h-9 w-9 rounded-lg object-contain" />
                : <span key={m.slug} className="flex h-9 w-9 items-center justify-center rounded-lg bg-[color:color-mix(in_srgb,var(--sll-b-brand)_10%,transparent)] text-sm font-black text-[color:var(--sll-b-brand)]">{m.name.charAt(0)}</span>)}
            </div>
            <p className="min-w-0 flex-1 text-sm font-bold leading-tight">{plan?.plan_name}</p>
            <p className="text-sm font-black">{safeBrl(planCents)}</p>
          </div>

          {upsells.filter((a) => sel.has(a.id)).map((a) => (
            <div key={a.id} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3">
              <p className="min-w-0 flex-1 text-sm font-semibold leading-tight">{a.name}</p>
              <p className="text-sm font-black">{brl(Math.round(a.price_monthly * 100 * (a.billing_type === 'one_time' ? 1 : months)))}</p>
              {!pix && !boleto && <button type="button" aria-label="Remover" onClick={() => setSel((s) => { const n = new Set(s); n.delete(a.id); return n; })} className="cursor-pointer text-slate-400 hover:text-rose-500"><X size={15} /></button>}
            </div>
          ))}

          {!pix && !boleto && (
            <div className="flex gap-2">
              <input value={coupon} onChange={(e) => setCoupon(e.target.value)} placeholder="Cupom de desconto" className={IN} />
              <button type="button" onClick={applyCoupon} className="cursor-pointer rounded-xl border border-slate-300 px-4 text-xs font-bold hover:bg-slate-50">Aplicar</button>
            </div>
          )}

          <div className="space-y-1.5 border-t border-slate-100 pt-3 text-sm">
            <div className="flex justify-between text-slate-600"><span>Subtotal</span><span>{safeBrl(planCents + addonCents)}</span></div>
            {discount > 0 && <div className="flex justify-between font-semibold text-emerald-600"><span>Desconto ({applied?.code})</span><span>- {brl(discount)}</span></div>}
            {interestTotalCents > 0 && (
              <div className="flex justify-between text-amber-800">
                <span>Juros ({fmtRate(payRules.monthly_interest_rate_pct)}% a.m.)</span>
                <span>+ {safeBrl(interestTotalCents)}</span>
              </div>
            )}
            {method === 'CREDIT_CARD' && useTwoCards && (
              <div className="space-y-1 rounded-xl bg-slate-50 p-2.5 text-[11px] text-slate-700">
                <div className="flex justify-between">
                  <span>Cartão 1 ({calc1.installments}x)</span>
                  <strong>{calc1.installments}x de {safeBrl(calc1.installmentValueCents)}</strong>
                </div>
                <div className="flex justify-between">
                  <span>Cartão 2 ({calc2.installments}x)</span>
                  <strong>{calc2.installments}x de {safeBrl(calc2.installmentValueCents)}</strong>
                </div>
              </div>
            )}
            <div className="flex items-end justify-between pt-1">
              <span className="text-base font-black">Total hoje</span>
              <span className="text-2xl font-black">{isTrialChecking ? '—' : trialInfo ? safeBrl(0) : safeBrl(totalWithInterestCents)}</span>
            </div>
            {trialInfo && (
              <p className="text-xs font-bold text-[color:var(--sll-b-brand)]">
                1ª cobrança em {trialInfo.dateBR}: {safeBrl(totalWithInterestCents)} (sem perder dias do teste).
              </p>
            )}
            {!trialInfo && baseTotal !== renewalCents ? (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
                <p className="font-black">Atenção: o valor de hoje não se repete</p>
                <p>A partir de <strong>{renewal}</strong>, a renovação base será de <strong className="text-sm">{safeBrl(renewalCents)}</strong>.</p>
              </div>
            ) : (
              <p className="text-xs font-semibold text-slate-700">
                Próxima renovação base em <strong>{renewal}</strong> no valor de <strong>{safeBrl(renewalCents)}</strong>.
              </p>
            )}
          </div>

          <ul className="space-y-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
            {['Garantia de 7 dias corridos (1ª assinatura) com reembolso integral', 'Compra 100% segura', 'Cancele a qualquer momento direto pelo painel', 'Sem multa e sem fidelidade'].map((t) => (
              <li key={t} className="flex items-center gap-2"><ShieldCheck size={14} className="shrink-0 text-emerald-500" /> {t}</li>
            ))}
          </ul>
        </aside>
      </main>
    </div>
  );
}

class CheckoutPageBoundary extends React.Component<{ children: React.ReactNode }, { err: string | null }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { err: null };
  }
  static getDerivedStateFromError(error: any) {
    return { err: String(error?.message || 'Falha ao abrir o checkout.') };
  }
  componentDidCatch(error: any) {
    console.error('[CheckoutPageBoundary]', error);
  }
  render() {
    if (this.state.err) {
      return (
        <div className="mx-auto max-w-xl p-6">
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h1 className="text-lg font-bold text-slate-900">Checkout indisponível no momento</h1>
            <p className="text-sm text-slate-600">{this.state.err}</p>
            <div className="flex flex-wrap gap-3">
              <a href="/dashboard/planos?modulo=gestor" className="rounded-lg bg-[color:var(--sll-b-brand)] px-4 py-2 text-sm font-semibold text-white">Voltar para Planos</a>
              <a href="/dashboard" className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700">Ir ao Dashboard</a>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function CheckoutPage() {
  return (
    <CheckoutPageBoundary>
      <CheckoutPageInner />
    </CheckoutPageBoundary>
  );
}



