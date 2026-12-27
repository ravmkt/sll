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
  sort_order: number | null;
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
      const { data: dpList, error: dpErr } = await sb
        .from('dynamic_plans')
        .select('id, plan_name, plan_tier, module_slug, price_monthly_cents, price_annual_cents, sort_order')
        .eq('is_active', true)
        .eq('module_slug', 'gestor')
        .gt('price_monthly_cents', 0)
        .order('price_monthly_cents', { ascending: true });

      if (!dpErr && Array.isArray(dpList)) {
        setPlans(dpList as MasterPlan[]);
      } else {
        setPlans([]);
      }

      if (inactiveStore?.id) {
        const { data: sub } = await sb
          .from('subscriptions')
          .select('module_key, billing_cycle, dynamic_plan_id, created_at')
          .eq('store_id', inactiveStore.id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        let planName: string | null = null;
        if (sub?.dynamic_plan_id) {
          const match = (dpList || []).find((p: any) => p.id === sub.dynamic_plan_id);
          planName = match?.plan_name ?? null;
        }

        setLastSub({
          module_key: sub?.module_key ?? 'gestor',
          billing_cycle: sub?.billing_cycle ?? 'monthly',
          dynamic_plan_id: sub?.dynamic_plan_id ?? null,
          plan_name: planName,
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
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inactiveStore?.id, accountStatus]);

  const isInactiveStore = accountStatus === 'inactive_store' || !!inactiveStore;

  const handleSelectPlan = (plan: MasterPlan) => {
    if (!isInactiveStore) {
      navigate('/auth?mode=signup&module=gestor');
      return;
    }
    const qs = new URLSearchParams({
      plan: plan.id,
      cycle: lastSub?.billing_cycle === 'yearly' || lastSub?.billing_cycle === 'annual' ? 'yearly' : 'monthly',
      module: 'gestor',
      reactivate: inactiveStore?.id ? String(inactiveStore.id) : '1',
    });
    navigate(`/dashboard/checkout?${qs.toString()}`);
  };

  const handleReactivateDirect = async (plan: MasterPlan) => {
    if (!inactiveStore?.id) return handleSelectPlan(plan);
    setBusy(true);
    try {
      const { error } = await sb.from('stores').update({ active: true }).eq('id', inactiveStore.id);
      if (error) {
        handleSelectPlan(plan);
        return;
      }
      await refreshStore();
      toast.success('Conta reativada com os dados da sua loja!');
      navigate('/dashboard', { replace: true });
    } catch {
      handleSelectPlan(plan);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 py-10 px-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-3">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
            {isInactiveStore ? <Store className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
          </div>
          <div className="space-y-1">
            <h1 className="text-2xl font-black text-slate-900">
              {isInactiveStore ? 'Reative sua loja no SLL Hub' : 'Escolha seu plano para começar'}
            </h1>
            <p className="text-sm text-slate-600">
              {isInactiveStore
                ? `Encontramos sua loja anterior (${inactiveStore?.name || 'Loja'}). Escolha o plano para reativar e voltar com todos os seus dados.`
                : 'Este login ainda não possui uma loja ativa. Crie sua conta grátis ou escolha um plano do Gestor abaixo.'}
            </p>
            {user?.email && <p className="text-xs text-slate-500">Login: {user.email}</p>}
          </div>
        </div>

        {(loadError || timedOut) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
            <span>{loadError || 'A consulta dos planos demorou mais que o esperado.'}</span>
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
        <div className="flex min-h-[200px] items-center justify-center gap-2 text-sm text-slate-500">
          <RefreshCw className="h-4 w-4 animate-spin" /> Carregando planos do Master...
        </div>
      ) : plans.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {plans.map((p) => {
            const isPrev = isInactiveStore && (lastSub?.dynamic_plan_id === p.id || (lastSub?.plan_name && lastSub.plan_name === p.plan_name));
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
                      <CheckCircle2 className="h-3.5 w-3.5" /> Seu plano anterior — recomendado para reativar
                    </span>
                  )}
                  <h2 className="text-lg font-black text-slate-900">{p.plan_name}</h2>
                  <p className="text-3xl font-black text-[#0094eb]">
                    {brl(p.price_monthly_cents)}
                    <span className="text-xs font-medium text-slate-500">/mês</span>
                  </p>
                  {p.price_annual_cents && p.price_annual_cents > 0 ? (
                    <p className="text-xs font-semibold text-emerald-700">
                      Anual: {brl(p.price_annual_cents)}/ano
                    </p>
                  ) : null}
                </div>

                <div className="mt-6 space-y-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => (isInactiveStore ? void handleReactivateDirect(p) : handleSelectPlan(p))}
                    className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold text-white cursor-pointer disabled:opacity-60 ${
                      isPrev ? 'bg-[#0094eb] hover:opacity-95' : 'bg-slate-900 hover:bg-slate-800'
                    }`}
                  >
                    {isInactiveStore
                      ? isPrev ? 'Reativar neste plano' : 'Trocar para este plano'
                      : 'Criar conta / Assinar'}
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
        <Link to="/gestor" className="font-semibold text-[#0094eb] hover:underline">
          Ver comparativo completo dos planos
        </Link>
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
