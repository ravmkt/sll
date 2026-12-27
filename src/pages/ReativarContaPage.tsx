import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, RefreshCw, Store, Sparkles } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useLoja } from '@/contexts/LojaContext';
import { getCatalogShowcase, type CatalogPlan } from '@/services/plans/getCatalogShowcase';
import { brl } from '@/components/planos/planosShared';
import { toast } from 'sonner';

const sb: any = supabase;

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

  const [lastSub, setLastSub] = useState<LastSubInfo | null>(null);
  const [gestorPlans, setGestorPlans] = useState<CatalogPlan[]>([]);
  const [loadingInfo, setLoadingInfo] = useState(true);
  const [timedOut, setTimedOut] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadContext = async () => {
    setLoadingInfo(true);
    setTimedOut(false);
    const timer = window.setTimeout(() => {
      setTimedOut(true);
      setLoadingInfo(false);
    }, 10000);

    try {
      const showcase = await getCatalogShowcase().catch(() => []);
      const plansList = Array.isArray(showcase) ? showcase : [];
      setGestorPlans(plansList.filter((p) => p.module_slug === 'gestor'));

      const storeId = inactiveStore?.id;
      if (storeId) {
        const { data: sub } = await sb
          .from('subscriptions')
          .select('module_key, billing_cycle, dynamic_plan_id, created_at')
          .eq('store_id', storeId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        let planName: string | null = null;
        if (sub?.dynamic_plan_id) {
          const { data: dp } = await sb
            .from('dynamic_plans')
            .select('plan_name')
            .eq('id', sub.dynamic_plan_id)
            .maybeSingle();
          planName = dp?.plan_name ?? null;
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
      setLastSub(null);
    } finally {
      window.clearTimeout(timer);
      setLoadingInfo(false);
    }
  };

  useEffect(() => {
    void loadContext();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inactiveStore?.id, accountStatus]);

  const handleReactivateCheckout = (plan?: CatalogPlan) => {
    const targetPlan = plan || gestorPlans[0];
    if (!targetPlan) {
      navigate('/dashboard/planos?modulo=gestor');
      return;
    }
    const qs = new URLSearchParams({
      plan: targetPlan.slug || targetPlan.id,
      cycle: lastSub?.billing_cycle === 'yearly' || lastSub?.billing_cycle === 'annual' ? 'yearly' : 'monthly',
      module: targetPlan.module_slug || 'gestor',
      reactivate: inactiveStore?.id ? String(inactiveStore.id) : '1',
    });
    navigate(`/dashboard/checkout?${qs.toString()}`);
  };

  const handleQuickReactivate = async () => {
    if (!inactiveStore?.id) return handleReactivateCheckout();
    setBusy(true);
    try {
      const { error } = await sb
        .from('stores')
        .update({ active: true })
        .eq('id', inactiveStore.id);
      if (error) {
        handleReactivateCheckout();
        return;
      }
      await refreshStore();
      toast.success('Loja reativada! Carregando seus dados...');
      navigate('/dashboard', { replace: true });
    } catch {
      handleReactivateCheckout();
    } finally {
      setBusy(false);
    }
  };

  const isInactiveStore = accountStatus === 'inactive_store' || !!inactiveStore;

  return (
    <div className="mx-auto max-w-3xl space-y-6 py-10 px-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
            {isInactiveStore ? <Store className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
          </div>
          <div className="space-y-1">
            <h1 className="text-xl font-black text-slate-900">
              {isInactiveStore ? 'Reativar a conta da sua loja' : 'Nenhuma loja vinculada a este login'}
            </h1>
            <p className="text-sm text-slate-600">
              {isInactiveStore
                ? 'Encontramos o histórico da sua loja anterior, mas ela está desativada. Reative o plano para voltar com seus dados sem depender de suporte manual.'
                : 'Este login ainda não possui uma loja ativa no SLL Hub. Escolha como deseja continuar.'}
            </p>
          </div>
        </div>

        {(loadError || timedOut) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
            <span>{loadError || 'A consulta demorou mais que o esperado.'}</span>
            <button
              type="button"
              onClick={() => { void refreshStore(); void loadContext(); }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-900 px-3 py-1.5 text-white cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Tentar de novo
            </button>
          </div>
        )}

        {isInactiveStore ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-slate-50 p-4 text-sm space-y-1">
              <p className="font-bold text-slate-900">
                Loja anterior: {inactiveStore?.name || 'Loja sem nome'}
              </p>
              <p className="text-slate-600">
                Último plano/módulo: {lastSub?.plan_name || lastSub?.module_key || 'Gestor'} ({lastSub?.billing_cycle || 'monthly'})
              </p>
              {user?.email && <p className="text-xs text-slate-500">Conta: {user.email}</p>}
            </div>

            {loadingInfo ? (
              <p className="text-xs text-slate-500">Carregando preços e trial do Master...</p>
            ) : gestorPlans.length > 0 ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {gestorPlans.map((p) => (
                  <div key={p.id} className="rounded-xl border border-slate-200 p-4 flex flex-col justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-slate-900">{p.name}</p>
                      <p className="mt-1 text-lg font-black text-[#0094eb]">
                        {brl(p.price_monthly_cents || 0)}<span className="text-xs font-medium text-slate-500">/mês</span>
                      </p>
                      {p.trial_days ? (
                        <p className="text-[11px] font-semibold text-emerald-700">Trial: {p.trial_days} dias</p>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleReactivateCheckout(p)}
                      className="w-full rounded-lg bg-[#0094eb] px-3 py-2 text-xs font-bold text-white hover:opacity-95 cursor-pointer disabled:opacity-60"
                    >
                      Reativar neste plano
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">Planos em atualização no Master.</p>
            )}

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleQuickReactivate()}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-60"
              >
                <Sparkles className="h-4 w-4" /> {busy ? 'Reativando...' : 'Reativar conta e continuar'}
              </button>
              <Link
                to="/dashboard/planos?modulo=gestor"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-5 py-3 text-sm font-bold text-slate-800 hover:bg-slate-50"
              >
                Trocar de plano <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 pt-2">
            <Link
              to="/auth?mode=signup"
              className="flex items-center justify-center gap-2 rounded-2xl bg-[#0094eb] px-6 py-4 text-base font-black text-white shadow-sm hover:opacity-95"
            >
              Criar conta grátis
            </Link>
            <Link
              to="/dashboard/planos?modulo=gestor"
              className="flex items-center justify-center gap-2 rounded-2xl border-2 border-[#0094eb] bg-white px-6 py-4 text-base font-black text-[#0094eb] hover:bg-sky-50"
            >
              Ver planos do Gestor
            </Link>
          </div>
        )}

        <div className="pt-3 border-t border-slate-100 flex justify-between items-center text-xs text-slate-500">
          <span>Precisa trocar de e-mail?</span>
          <button
            type="button"
            onClick={() => { void signOut(); navigate('/auth', { replace: true }); }}
            className="font-bold text-slate-700 hover:underline cursor-pointer"
          >
            Sair da conta
          </button>
        </div>
      </div>
    </div>
  );
}
