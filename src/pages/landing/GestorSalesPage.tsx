import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, Clock, ShieldCheck, ArrowRight, X } from 'lucide-react';
import { SllLogo } from '@/components/sll/SllLogo';
import { useGestorSalesSource, type GestorPlanSource } from '@/hooks/useGestorSalesSource';
import { extractGestorCostLimits, getCycleCents, type BillingCycleKey } from '@/lib/planSource';
import { GESTOR_SALES_PROPOSAL } from '@/modules/gestor/data/gestorSalesProposal';

const brl = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export default function GestorSalesPage() {
  const navigate = useNavigate();
  const { status, trialDays, config, plans, errorMessage, refresh } = useGestorSalesSource();
  const [cycle, setCycle] = useState<BillingCycleKey>('monthly');
  const [selectedPlan, setSelectedPlan] = useState<GestorPlanSource | null>(null);

  const remainingFounderSpots = Math.max(0, config.founder_spots_total - config.founder_spots_claimed);

  const cycleLabel = useMemo(() => {
    if (cycle === 'annual') return 'anual';
    if (cycle === 'semiannual') return 'semestral';
    return 'mensal';
  }, [cycle]);

  const handleStartTrialOrCheckout = (plan?: GestorPlanSource) => {
    const target = plan ?? selectedPlan ?? plans[0] ?? null;
    if (!target) {
      navigate('/auth?mode=signup&module=gestor');
      return;
    }
    const params = new URLSearchParams({
      planId: target.id,
      cycle,
      module: 'gestor',
      trialDays: String(trialDays),
    });
    navigate(`/dashboard/checkout?${params.toString()}`);
  };

  return (
    <div className="min-h-screen bg-[color:var(--sll-b-bg-0)] text-[color:var(--sll-b-tx-900)] pb-24 md:pb-12">
      {/* Header sóbrio com logo oficial */}
      <header className="sticky top-0 z-30 border-b border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)]/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <img
              src="/assets/gestor-logo-wide-transp.png"
              alt="Gestor SLL Hub"
              className="h-[var(--sll-logo-h,30px)] w-auto object-contain"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
            <SllLogo />
          </Link>
          <div className="flex items-center gap-2.5">
            <Link
              to="/auth"
              className="rounded-lg border border-[color:var(--sll-b-bd-300)] px-3.5 py-2 text-xs font-semibold text-[color:var(--sll-b-tx-800)] hover:bg-[color:var(--sll-b-bg-50)]"
            >
              Entrar
            </Link>
            <button
              type="button"
              onClick={() => handleStartTrialOrCheckout(plans[0])}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg bg-[color:var(--sll-accent)] px-4 py-2 text-xs font-semibold text-white hover:opacity-95"
            >
              {config.cta_primary_label} ({trialDays}d)
            </button>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="border-b border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-50)]">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
          <div className="inline-flex items-center gap-2 rounded-full border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] px-3 py-1 text-xs font-semibold text-[color:var(--sll-b-brand-ink)]">
            <ShieldCheck className="h-3.5 w-3.5" />
            {config.hero_eyebrow} · Trial de {trialDays} dias
          </div>

          <h1 className="mt-4 max-w-3xl text-3xl font-bold tracking-tight sm:text-5xl">
            {config.hero_headline}
          </h1>
          <p className="mt-4 max-w-2xl text-base text-[color:var(--sll-b-tx-600)] sm:text-lg">
            {config.hero_subheadline}
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => handleStartTrialOrCheckout(plans[0])}
              className="inline-flex items-center gap-2 rounded-xl bg-[color:var(--sll-accent)] px-5 py-3 text-sm font-semibold text-white shadow-sm hover:opacity-95"
            >
              {config.cta_primary_label} · {trialDays} dias
              <ArrowRight className="h-4 w-4" />
            </button>
            <a
              href="#planos"
              className="inline-flex items-center rounded-xl border border-[color:var(--sll-b-bd-300)] bg-[color:var(--sll-b-bg-0)] px-5 py-3 text-sm font-semibold text-[color:var(--sll-b-tx-800)] hover:bg-[color:var(--sll-b-bg-100)]"
            >
              {config.cta_secondary_label}
            </a>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)] p-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-[color:var(--sll-b-tx-500)]">
                Vagas de fundador
              </div>
              <div className="mt-1 text-xl font-bold">
                {remainingFounderSpots} de {config.founder_spots_total} restantes
              </div>
            </div>
            <div className="rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)] p-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-[color:var(--sll-b-tx-500)]">
                Implantação
              </div>
              <div className="mt-1 text-xl font-bold">
                {config.implementation_price_cents > 0
                  ? brl(config.implementation_price_cents)
                  : config.implementation_label}
              </div>
            </div>
            <div className="rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)] p-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-[color:var(--sll-b-tx-500)]">
                Período de teste
              </div>
              <div className="mt-1 text-xl font-bold">{trialDays} dias corridos</div>
            </div>
          </div>
        </div>
      </section>

      {/* Pilares & Status real de ativação */}
      <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <h2 className="text-2xl font-bold">Tudo desde o Starter, sem paywall artificial</h2>
        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {GESTOR_SALES_PROPOSAL.pillars.map((pillar) => (
            <div
              key={pillar.id}
              className="rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)] p-4"
            >
              <div className="flex items-center gap-2 text-sm font-semibold">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                {pillar.title}
              </div>
              <p className="mt-2 text-xs text-[color:var(--sll-b-tx-600)]">{pillar.summary}</p>
            </div>
          ))}
        </div>

        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex items-center justify-between rounded-xl border border-amber-300/60 bg-amber-50/60 px-4 py-3 text-xs text-amber-950">
            <span className="flex items-center gap-2 font-semibold">
              <Clock className="h-4 w-4 text-amber-600" />
              NF automática
            </span>
            <span className="rounded-full bg-amber-200/70 px-2.5 py-0.5 font-semibold">
              {config.nfe_status_label}
            </span>
          </div>
          <div className="flex items-center justify-between rounded-xl border border-amber-300/60 bg-amber-50/60 px-4 py-3 text-xs text-amber-950">
            <span className="flex items-center gap-2 font-semibold">
              <Clock className="h-4 w-4 text-amber-600" />
              WhatsApp API
            </span>
            <span className="rounded-full bg-amber-200/70 px-2.5 py-0.5 font-semibold">
              {config.whatsapp_api_status_label}
            </span>
          </div>
        </div>
      </section>

      {/* Planos (Fonte única: Master) */}
      <section id="planos" className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold">Planos do Gestor</h2>
            <p className="text-sm text-[color:var(--sll-b-tx-600)]">
              Valores, limites e trial sincronizados diretamente com o Painel Master.
            </p>
          </div>
          <div className="inline-flex rounded-xl border border-[color:var(--sll-b-bd-300)] bg-[color:var(--sll-b-bg-50)] p-1 text-xs font-semibold">
            {(['monthly', 'semiannual', 'annual'] as BillingCycleKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setCycle(key)}
                className={`rounded-lg px-3 py-1.5 transition ${
                  cycle === key
                    ? 'bg-[color:var(--sll-b-brand)] text-white'
                    : 'text-[color:var(--sll-b-tx-700)]'
                }`}
              >
                {key === 'monthly' ? 'Mensal' : key === 'semiannual' ? 'Semestral' : 'Anual'}
              </button>
            ))}
          </div>
        </div>

        {status === 'loading' && (
          <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-64 animate-pulse rounded-2xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)]" />
            ))}
          </div>
        )}

        {status === 'error' && (
          <div className="mt-6 rounded-2xl border border-red-300 bg-red-50 p-5 text-sm text-red-900">
            <div className="font-semibold">Não foi possível carregar os planos do Master.</div>
            <p className="mt-1 text-xs">{errorMessage}</p>
            <button
              type="button"
              onClick={() => void refresh()}
              className="mt-3 rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white"
            >
              Tentar novamente
            </button>
          </div>
        )}

        {status === 'ready' && plans.length === 0 && (
          <div className="mt-6 rounded-2xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-50)] p-6 text-sm">
            Nenhum plano ativo do Gestor retornado pelo Master no momento.
          </div>
        )}

        {status === 'ready' && plans.length > 0 && (
          <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-3">
            {plans.map((plan) => {
              const cycleCents = getCycleCents(plan, cycle);
              const limits = extractGestorCostLimits(plan.limits_config);
              return (
                <div
                  key={plan.id}
                  className={`flex flex-col justify-between rounded-2xl border p-6 ${
                    plan.is_recommended
                      ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-bg-0)] shadow-md'
                      : 'border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-lg font-bold">{plan.plan_name}</h3>
                      {plan.is_recommended && (
                        <span className="rounded-full bg-[color:var(--sll-b-brand-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[color:var(--sll-b-brand-ink)]">
                          Recomendado
                        </span>
                      )}
                    </div>
                    <div className="mt-4 text-3xl font-bold">{brl(cycleCents)}</div>
                    <div className="mt-1 text-xs text-[color:var(--sll-b-tx-500)]">
                      Ciclo {cycleLabel} · Inclui {trialDays} dias de trial
                    </div>

                    <ul className="mt-5 space-y-2 text-xs text-[color:var(--sll-b-tx-700)]">
                      <li>Usuários: {limits.users ?? 'Conforme plano'}</li>
                      <li>Armazenamento: {limits.storageGb ? `${limits.storageGb} GB` : 'Conforme plano'}</li>
                      <li>Créditos Noah: {limits.noahCredits ?? 'Conforme plano'}</li>
                      <li>Pedidos/mês: {limits.ordersPerMonth ?? 'Conforme plano'}</li>
                      <li>Franquia NF-e: {limits.nfeQuota ?? 'Conforme plano'}</li>
                      <li>CNPJs: {limits.cnpjs ?? 1}</li>
                    </ul>
                  </div>

                  <div className="mt-6 flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => handleStartTrialOrCheckout(plan)}
                      className="w-full rounded-xl bg-[color:var(--sll-accent)] px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95"
                    >
                      Iniciar trial de {trialDays} dias
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedPlan(plan)}
                      className="w-full rounded-xl border border-[color:var(--sll-b-bd-300)] px-4 py-2 text-xs font-semibold text-[color:var(--sll-b-tx-800)] hover:bg-[color:var(--sll-b-bg-50)]"
                    >
                      Ver detalhes no modal
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Modal de detalhes do plano (mesma fonte) */}
      {selectedPlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)] p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-bold">{selectedPlan.plan_name}</h3>
                <p className="text-xs text-[color:var(--sll-b-tx-500)]">
                  Ciclo {cycleLabel} · Trial de {trialDays} dias
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPlan(null)}
                aria-label="Fechar modal"
                className="rounded-lg p-1 text-[color:var(--sll-b-tx-500)] hover:bg-[color:var(--sll-b-bg-100)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 text-2xl font-bold">
              {brl(getCycleCents(selectedPlan, cycle))}
            </div>
            <p className="mt-2 text-xs text-[color:var(--sll-b-tx-600)]">
              Implantação:{' '}
              {config.implementation_price_cents > 0
                ? brl(config.implementation_price_cents)
                : config.implementation_label}
            </p>
            <div className="mt-6 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  const p = selectedPlan;
                  setSelectedPlan(null);
                  handleStartTrialOrCheckout(p);
                }}
                className="flex-1 rounded-xl bg-[color:var(--sll-accent)] px-4 py-2.5 text-sm font-semibold text-white"
              >
                Ir para checkout
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CTA fixo mobile */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)]/95 p-3 backdrop-blur md:hidden">
        <button
          type="button"
          onClick={() => handleStartTrialOrCheckout(plans[0])}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-[color:var(--sll-accent)] px-4 py-3 text-sm font-semibold text-white"
        >
          {config.cta_primary_label} · {trialDays} dias
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
