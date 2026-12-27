import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2, RefreshCw, Store } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useLoja } from '@/contexts/LojaContext';
import { brl } from '@/components/planos/planosShared';
import { toast } from 'sonner';

const sb: any = supabase;

type MasterPlan = {
  id: string;
  plan_name: string;
  plan_tier: string | null;
  module_slug: string | null;
  price_monthly_cents: number;
  price_annual_cents: number | null;
  trial_days?: number | null;
};

type LastSubInfo = {
  module_key: string | null;
  billing_cycle: string | null;
  dynamic_plan_id: string | null;
  plan_name: string | null;
};

export default function ReativarContaPage() {
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const { accountStatus, inactiveStore, loadError, refreshStore } = useLoja() as any;

  const [plans, setPlans] = useState<MasterPlan[]>([]);
  const [lastSub, setLastSub] = useState<LastSubInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [timedOut, setTimedOut] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setTimedOut(false);
    const timer = window.setTimeout(() => {
      setTimedOut(true);
      setLoading(false);
    }, 10000);

    try {
      const res: any = await sb
        .from('dynamic_plans')
        .select('id, plan_name, plan_tier, module_slug, price_monthly_cents, price_annual_cents, trial_days')
        .eq('is_active', true)
        .eq('module_slug', 'gestor')
        .gt('price_monthly_cents', 0)
        .order('price_monthly_cents', { ascending: true });

      let dpList: MasterPlan[] = Array.isArray(res?.data) ? res.data : [];
      if (res?.error && dpList.length === 0) {
        const fb: any = await sb
          .from('dynamic_plans')
          .select('id, plan_name, plan_tier, module_slug, price_monthly_cents, price_annual_cents')
          .eq('is_active', true)
          .eq('module_slug', 'gestor')
          .gt('price_monthly_cents', 0)
          .order('price_monthly_cents', { ascending: true });
        dpList = Array.isArray(fb?.data) ? fb.data : [];
      }
      setPlans(dpList);

      if (inactiveStore?.id) {
        const { data: sub } = await sb
          .from('subscriptions')
          .select('module_key, billing_cycle, dynamic_plan_id, created_at')
          .eq('store_id', inactiveStore.id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        const match = sub?.dynamic_plan_id ? dpList.find((p) => p.id === sub.dynamic_plan_id) : null;
        setLastSub({
          module_key: sub?.module_key ?? 'gestor',
          billing_cycle: sub?.billing_cycle ?? 'monthly',
          dynamic_plan_id: sub?.dynamic_plan_id ?? null,
          plan_name: match?.plan_name ?? null,
        });
      } else {
        setLastSub(null);
      }
    } catch {
      setPlans([]);
    } finally {
      window.clearTimeout(timer);
      setLoading(false);
    }
  };

  useEffect(() => {
    try { sessionStorage.removeItem('sll_checking_store'); } catch {}
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inactiveStore?.id, accountStatus]);

  const isReturningStore = accountStatus === 'inactive_store' || !!inactiveStore;
  const storeName = inactiveStore?.name || (user?.user_metadata?.store_name as string) || 'sua loja';

  const goCheckout = (plan: MasterPlan) => {
    const qs = new URLSearchParams({
      plan: plan.id,
      cycle: lastSub?.billing_cycle === 'yearly' || lastSub?.billing_cycle === 'annual' ? 'yearly' : 'monthly',
      module: 'gestor',
      ...(isReturningStore && inactiveStore?.id ? { reactivate: String(inactiveStore.id) } : {}),
    });
    navigate(`/dashboard/checkout?${qs.toString()}`);
  };

  const handleReactivatePlan = async (plan: MasterPlan) => {
    if (!isReturningStore || !inactiveStore?.id) {
      navigate('/auth?mode=signup&module=gestor');
      return;
    }
    setBusy(true);
    try {
      const { error } = await sb.from('stores').update({ active: true }).eq('id', inactiveStore.id);
      if (error) {
        goCheckout(plan);
        return;
      }
      await refreshStore();
      toast.success(`Bem-vindo de volta! ${storeName} está ativa novamente.`);
      navigate('/dashboard', { replace: true });
    } catch {
      goCheckout(plan);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 py-10 px-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-3">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-[#0094eb]">
            {isReturningStore ? <Store className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5 text-amber-600" />}
          </div>
          <div className="space-y-1">
            <h1 className="text-2xl font-black text-slate-900">
              {isReturningStore
                ? `Olá, ${storeName}, bem-vindo de volta!`
                : 'Bem-vindo ao SLL Hub — escolha seu plano para começar'}
            </h1>
            <p className="text-sm text-slate-600">
              {isReturningStore
                ? 'Reative seu plano para voltar a usar o Gestor com os dados da sua loja.'
                : 'Este login ainda não tem uma loja ativa. Escolha um plano do Gestor abaixo ou crie sua conta grátis.'}
            </p>
            {user?.email && <p className="text-xs text-slate-500">Conta: {user.email}</p>}
          </div>
        </div>

        {(loadError || timedOut) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
            <span>{loadError || 'A consulta demorou mais que o esperado.'}</span>
            <button
              type="button"
              onClick={() => { void refreshStore(); void loadData(); }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-900 px-3 py-1.5 text-white cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Tentar de novo
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex min-h-[220px] items-center justify-center gap-2 text-sm text-slate-500">
          <RefreshCw className="h-4 w-4 animate-spin" /> Carregando planos do Gestor...
        </div>
      ) : plans.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {plans.map((p) => {
            const isPrev =
              isReturningStore &&
              (lastSub?.dynamic_plan_id === p.id || (lastSub?.plan_name && lastSub.plan_name === p.plan_name));
            return (
              <div
                key={p.id}
                className={`flex flex-col justify-between rounded-2xl border p-6 shadow-sm ${
                  isPrev ? 'border-[#0094eb] ring-2 ring-[#0094eb]/20 bg-sky-50/40' : 'border-slate-200 bg-white'
                }`}
              >
                <div className="space-y-3">
                  {isPrev && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#0094eb] px-3 py-1 text-[11px] font-bold text-white">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Seu plano anterior
                    </span>
                  )}
                  <h2 className="text-lg font-black text-slate-900">{p.plan_name}</h2>
                  <p className="text-3xl font-black text-[#0094eb]">
                    {brl(p.price_monthly_cents)}
                    <span className="text-xs font-medium text-slate-500">/mês</span>
                  </p>
                  {p.price_annual_cents && p.price_annual_cents > 0 ? (
                    <p className="text-xs font-semibold text-emerald-700">Anual: {brl(p.price_annual_cents)}/ano</p>
                  ) : null}
                  {p.trial_days && p.trial_days > 0 ? (
                    <p className="text-xs font-medium text-slate-600">Teste grátis: {p.trial_days} dias</p>
                  ) : null}
                </div>

                <div className="mt-6 space-y-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => (isReturningStore && isPrev ? void handleReactivatePlan(p) : goCheckout(p))}
                    className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold text-white cursor-pointer disabled:opacity-60 ${
                      isPrev ? 'bg-[#0094eb] hover:opacity-95' : 'bg-slate-900 hover:bg-slate-800'
                    }`}
                  >
                    {isReturningStore && isPrev ? 'Reativar neste plano' : 'Assinar este plano'}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center space-y-3">
          <p className="text-sm font-bold text-amber-900">Não foi possível carregar os planos do Gestor agora.</p>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-900 px-4 py-2 text-xs font-bold text-white cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Tentar de novo
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs text-slate-500">
        <div className="flex items-center gap-4">
          <Link to="/gestor" className="font-semibold text-[#0094eb] hover:underline">Ver planos no /gestor</Link>
          {!isReturningStore && (
            <Link to="/auth?mode=signup" className="font-semibold text-slate-700 hover:underline">Criar conta grátis</Link>
          )}
        </div>
        <button
          type="button"
          onClick={() => { void signOut(); navigate('/auth', { replace: true }); }}
          className="font-bold text-slate-700 hover:underline cursor-pointer"
        >
          Sair da conta
        </button>
      </div>
    </div>
  );
}
