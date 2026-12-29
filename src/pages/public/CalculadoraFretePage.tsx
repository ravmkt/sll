import { useGestorSalesSource } from '@/hooks/useGestorSalesSource';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calculator, CheckCircle2, ShieldCheck, AlertTriangle, ArrowRight, Lock, Unlock, Sparkles } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { SllLogo } from '@/components/sll/SllLogo';

type OrdersOption = {
  label: string;
  midpoint: number;
  midpointNote: string;
};

const ORDERS_OPTIONS: OrdersOption[] = [
  { label: 'Até 50', midpoint: 25, midpointNote: 'meio da faixa Até 50' },
  { label: '51–150', midpoint: 100, midpointNote: 'meio da faixa 51–150' },
  { label: '151–400', midpoint: 275, midpointNote: 'meio da faixa 151–400' },
  { label: '401–1.000', midpoint: 700, midpointNote: 'meio da faixa 401–1.000' },
  { label: 'Mais de 1.000', midpoint: 1500, midpointNote: 'referência usada para Mais de 1.000' },
];

const INTEGRATOR_OPTIONS = [
  'Só uma',
  'Duas',
  'Três ou mais',
  'Direto nos Correios/transportadora',
] as const;

type IntegratorOption = (typeof INTEGRATOR_OPTIONS)[number];

const PLATFORM_OPTIONS = [
  'Yampi',
  'Nuvemshop',
  'Shopee',
  'Mercado Livre',
  'Loja própria',
  'Outra',
] as const;

const INTEGRATOR_ERROR_MAP: Record<IntegratorOption, { title: string; detail: string }> = {
  'Só uma': {
    title: 'Erro comum de quem cota em só uma integradora',
    detail: 'Uma única tabela esconde contratos mais baratos no mesmo CEP, peso e prazo.',
  },
  Duas: {
    title: 'Erro comum de quem cota em duas integradoras',
    detail: 'Comparar duas opções na mão atrasa o despacho e deixa outras tabelas de fora.',
  },
  'Três ou mais': {
    title: 'Erro comum de quem cota em três ou mais integradoras',
    detail: 'Várias abas travam a emissão e fazem o time repetir a opção de sempre.',
  },
  'Direto nos Correios/transportadora': {
    title: 'Erro comum de quem envia direto nos Correios/transportadora',
    detail: 'Sem volume agregado, a tarifa costuma ficar acima de integradoras no mesmo serviço.',
  },
};

const CONSENT_TEXT =
  'Aceito receber o resultado e mensagens sobre o teste do Gestor. Posso sair quando quiser.';

function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function parseCurrencyInput(raw: string): number {
  const normalized = raw.replace(/[^\d.,]/g, '').replace(/\./g, '').replace(',', '.');
  const num = Number(normalized);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function isValidContact(value: string): boolean {
  const trimmed = value.trim();
  const emailOk = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(trimmed);
  if (emailOk) return true;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 13;
}

function extractOriginAndUtms(): { origin: string; utmParams: Record<string, string> } {
  if (typeof window === 'undefined') return { origin: 'direto', utmParams: {} };
  const params = new URLSearchParams(window.location.search);
  const keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
  const utmParams: Record<string, string> = {};
  for (const k of keys) {
    const v = params.get(k);
    if (v && v.trim()) utmParams[k] = v.trim();
  }
  const origin =
    utmParams.utm_source ||
    (Object.keys(utmParams).length > 0 ? Object.values(utmParams)[0] : 'direto');
  return { origin, utmParams };
}

export default function CalculadoraFretePage() {
  const { trialDays: gestorTrialDays, config: gestorSalesCfg } = useGestorSalesSource();
  const founderTotal = gestorSalesCfg.founder_spots_total || 10;
  const mountedAtRef = useRef<number>(Date.now());
  const resultRef = useRef<HTMLDivElement | null>(null);
  const captureRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Calculadora de economia de frete — SLL Hub';
    return () => {
      document.title = prevTitle;
    };
  }, []);

  const [ordersOption, setOrdersOption] = useState<OrdersOption | null>(null);
  const [avgLabelRaw, setAvgLabelRaw] = useState<string>('');
  const [integrator, setIntegrator] = useState<IntegratorOption | null>(null);
  const [platform, setPlatform] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [showResult, setShowResult] = useState<boolean>(false);

  const [leadName, setLeadName] = useState<string>('');
  const [leadContact, setLeadContact] = useState<string>('');
  const [consentAccepted, setConsentAccepted] = useState<boolean>(false);
  const [honeypot, setHoneypot] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [leadError, setLeadError] = useState<string | null>(null);
  const [savingsUnlocked, setSavingsUnlocked] = useState<boolean>(false);

  const avgLabelValue = useMemo(() => parseCurrencyInput(avgLabelRaw), [avgLabelRaw]);

  const calc = useMemo(() => {
    if (!ordersOption || avgLabelValue <= 0) return null;
    const monthlySpend = ordersOption.midpoint * avgLabelValue;
    const minMonth = monthlySpend * 0.05;
    const maxMonth = monthlySpend * 0.15;
    return {
      ordersMidpoint: ordersOption.midpoint,
      ordersLabel: ordersOption.label,
      midpointNote: ordersOption.midpointNote,
      avgLabelValue,
      monthlySpend,
      minMonth,
      maxMonth,
      minYear: minMonth * 12,
      maxYear: maxMonth * 12,
    };
  }, [ordersOption, avgLabelValue]);

  function handleCalculate(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!ordersOption) {
      setFormError('Selecione quantos pedidos você envia por mês.');
      return;
    }
    if (avgLabelValue <= 0) {
      setFormError('Informe quanto você paga em média por etiqueta hoje (ex: 24,50).');
      return;
    }
    if (!integrator) {
      setFormError('Selecione em quantas integradoras você cota hoje.');
      return;
    }
    if (!platform) {
      setFormError('Selecione qual é a sua plataforma de loja.');
      return;
    }

    setSavingsUnlocked(false);
    setShowResult(true);
    setTimeout(() => {
      resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  }

  async function handleLeadSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLeadError(null);
    if (!calc || !ordersOption || !integrator || !platform) return;

    if (Date.now() - mountedAtRef.current < 1500) {
      setLeadError('Aguarde um instante e tente enviar novamente.');
      return;
    }
    if (leadName.trim().length < 2) {
      setLeadError('Informe seu nome.');
      return;
    }
    if (!isValidContact(leadContact)) {
      setLeadError('Informe um WhatsApp com DDD ou um e-mail válido.');
      return;
    }
    if (!consentAccepted) {
      setLeadError('Marque a opção de aceite para liberar a estimativa de economia.');
      return;
    }

    setSubmitting(true);
    try {
      const { origin, utmParams } = extractOriginAndUtms();
      const integratorInsight = INTEGRATOR_ERROR_MAP[integrator];

      const { data, error } = await supabase.rpc('submit_freight_calculator_lead', {
        p_name: leadName.trim(),
        p_contact: leadContact.trim(),
        p_orders_range: ordersOption.label,
        p_orders_midpoint: ordersOption.midpoint,
        p_avg_label_cost: Number(avgLabelValue.toFixed(2)),
        p_integrators_count: integrator,
        p_store_platform: platform,
        p_estimated_monthly_spend: Number(calc.monthlySpend.toFixed(2)),
        p_savings_min_month: Number(calc.minMonth.toFixed(2)),
        p_savings_max_month: Number(calc.maxMonth.toFixed(2)),
        p_savings_min_year: Number(calc.minYear.toFixed(2)),
        p_savings_max_year: Number(calc.maxYear.toFixed(2)),
        p_result_snapshot: {
          formula: `${calc.ordersMidpoint} pedidos × ${formatBRL(calc.avgLabelValue)} = ${formatBRL(calc.monthlySpend)}`,
          midpoint_note: calc.midpointNote,
          estimate_range: '5% a 15%',
          integrator_error_title: integratorInsight.title,
        },
        p_origin: origin,
        p_utm_params: utmParams,
        p_consent_accepted: true,
        p_consent_text: CONSENT_TEXT,
        p_honeypot: honeypot,
      });

      if (error) throw error;
      if (data && data.ok) {
        setSavingsUnlocked(true);
      } else {
        setLeadError('Não foi possível registrar agora. Tente novamente em instantes.');
      }
    } catch (err: unknown) {
      setLeadError(
        err instanceof Error && err.message
          ? err.message
          : 'Não foi possível registrar seu contato. Tente novamente.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  const integratorError = integrator ? INTEGRATOR_ERROR_MAP[integrator] : null;

  return (
    <div
      className="min-h-screen w-full pb-24 md:pb-12"
      style={{ backgroundColor: 'var(--sll-calc-bg)', color: 'var(--sll-calc-navy)' }}
    >
      <header
        className="w-full border-b"
        style={{ backgroundColor: 'var(--sll-calc-surface)', borderColor: 'var(--sll-calc-border)' }}
      >
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3.5 sm:px-6">
          <SllLogo />
          <span
            className="rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide"
            style={{
              backgroundColor: 'var(--sll-calc-bg)',
              color: 'var(--sll-calc-blue)',
              border: '1px solid var(--sll-calc-border)',
            }}
          >
            Calculadora de Frete
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        <section className="space-y-3">
          <h1 className="text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">
            Quanto você está pagando a mais no frete todo mês?
          </h1>
          <p className="text-base leading-relaxed sm:text-lg" style={{ color: 'var(--sll-calc-muted)' }}>
            Responda 4 perguntas e veja uma estimativa aberta, com a conta na tela. O número real
            aparece quando o Gestor cota as suas etiquetas em várias integradoras ao mesmo tempo —
            mesmo serviço, prazo comparável.
          </p>
          <div
            className="flex items-start gap-3 rounded-2xl border p-4"
            style={{ backgroundColor: 'var(--sll-calc-surface)', borderColor: 'var(--sll-calc-border)' }}
          >
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" style={{ color: 'var(--sll-calc-blue)' }} />
            <p className="text-sm leading-relaxed">
              <strong>Como o Gestor mede:</strong> a economia compara a etiqueta escolhida com o que
              você pagaria na integradora que já usava. Nada de comparar com a opção mais cara para
              inflar o número. Só conta etiqueta emitida e enviada.
            </p>
          </div>
        </section>

        <form
          onSubmit={handleCalculate}
          className="space-y-6 rounded-2xl border p-5 shadow-sm sm:p-7"
          style={{ backgroundColor: 'var(--sll-calc-surface)', borderColor: 'var(--sll-calc-border)' }}
        >
          <div className="space-y-2.5">
            <label className="block text-base font-bold">1. Quantos pedidos você envia por mês?</label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {ORDERS_OPTIONS.map((opt) => {
                const selected = ordersOption?.label === opt.label;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setOrdersOption(opt)}
                    className="flex min-h-[48px] flex-col items-start justify-center rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition"
                    style={{
                      backgroundColor: selected ? 'var(--sll-calc-navy)' : 'var(--sll-calc-surface)',
                      color: selected ? 'var(--sll-calc-surface)' : 'var(--sll-calc-navy)',
                      borderColor: selected ? 'var(--sll-calc-navy)' : 'var(--sll-calc-border)',
                    }}
                  >
                    <span>{opt.label}</span>
                    <span className="text-xs opacity-75">usa {opt.midpoint.toLocaleString('pt-BR')}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="space-y-2">
              <label htmlFor="avg-label-cost" className="block text-base font-bold">
                2. Quanto você paga em média por etiqueta hoje?
              </label>
              <div className="relative">
                <span
                  className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-base font-bold"
                  style={{ color: 'var(--sll-calc-muted)' }}
                >
                  R$
                </span>
                <input
                  id="avg-label-cost"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="Ex: 24,50"
                  value={avgLabelRaw}
                  onChange={(e) => setAvgLabelRaw(e.target.value)}
                  className="h-12 w-full rounded-xl border pl-12 pr-4 text-base font-semibold"
                  style={{
                    backgroundColor: 'var(--sll-calc-surface)',
                    borderColor: 'var(--sll-calc-border)',
                    color: 'var(--sll-calc-navy)',
                  }}
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-base font-bold">3. Hoje você cota em quantas integradoras?</label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {INTEGRATOR_OPTIONS.map((opt) => {
                  const selected = integrator === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setIntegrator(opt)}
                      className="flex min-h-[46px] items-center rounded-xl border px-3 py-2 text-left text-sm font-semibold transition"
                      style={{
                        backgroundColor: selected ? 'var(--sll-calc-navy)' : 'var(--sll-calc-surface)',
                        color: selected ? 'var(--sll-calc-surface)' : 'var(--sll-calc-navy)',
                        borderColor: selected ? 'var(--sll-calc-navy)' : 'var(--sll-calc-border)',
                      }}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-base font-bold">4. Qual é a sua plataforma de loja?</label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {PLATFORM_OPTIONS.map((opt) => {
                const selected = platform === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setPlatform(opt)}
                    className="flex min-h-[46px] items-center justify-center rounded-xl border px-3 py-2 text-center text-sm font-semibold transition"
                    style={{
                      backgroundColor: selected ? 'var(--sll-calc-navy)' : 'var(--sll-calc-surface)',
                      color: selected ? 'var(--sll-calc-surface)' : 'var(--sll-calc-navy)',
                      borderColor: selected ? 'var(--sll-calc-navy)' : 'var(--sll-calc-border)',
                    }}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          </div>

          {formError && (
            <div
              className="rounded-xl border px-4 py-3 text-sm font-semibold"
              style={{
                backgroundColor: 'rgb(254 242 242)',
                borderColor: 'rgb(252 165 165)',
                color: 'rgb(153 27 27)',
              }}
            >
              {formError}
            </div>
          )}

          <button
            type="submit"
            className="flex h-14 w-full items-center justify-center gap-2 rounded-xl text-lg font-extrabold transition"
            style={{ backgroundColor: 'var(--sll-calc-orange)', color: 'var(--sll-b-bg-0, white)' }}
          >
            <Calculator className="h-5 w-5" />
            Ver minha estimativa aberta
          </button>
        </form>

        {showResult && calc && integratorError && (
          <div ref={resultRef} className="space-y-6">
            {/* Resultado + Captura na mesma tela */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
              <section
                className="space-y-4 rounded-2xl border p-5 shadow-sm lg:col-span-7"
                style={{ backgroundColor: 'var(--sll-calc-surface)', borderColor: 'var(--sll-calc-border)' }}
              >
                {/* Gasto de hoje (vermelho suave, sem tom de erro) */}
                <div
                  className="rounded-xl border p-4"
                  style={{ backgroundColor: 'rgb(254 242 242)', borderColor: 'rgb(254 202 202)' }}
                >
                  <p className="text-xs font-bold uppercase tracking-wide" style={{ color: 'rgb(153 27 27)' }}>
                    Gasto atual com etiquetas
                  </p>
                  <p className="mt-1 text-base font-extrabold sm:text-lg" style={{ color: 'rgb(185 28 28)' }}>
                    Você gasta hoje com etiquetas: {calc.ordersMidpoint.toLocaleString('pt-BR')} pedidos ×{' '}
                    {formatBRL(calc.avgLabelValue)} = {formatBRL(calc.monthlySpend)}/mês
                  </p>
                  <p className="mt-1 text-xs" style={{ color: 'rgb(127 29 29)' }}>
                    Conta aberta ({calc.midpointNote}).
                  </p>
                </div>

                {/* Estimativa de economia (verde suave, travada/borrada até consentimento) */}
                <div
                  className="relative rounded-xl border p-4"
                  style={{ backgroundColor: 'rgb(236 253 245)', borderColor: 'rgb(167 243 208)' }}
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wide" style={{ color: 'rgb(4 120 87)' }}>
                      Estimativa de economia (não é promessa)
                    </span>
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold"
                      style={{ backgroundColor: 'rgb(209 250 229)', color: 'rgb(6 95 70)' }}
                    >
                      {savingsUnlocked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                      {savingsUnlocked ? 'Liberada' : 'Bloqueada'}
                    </span>
                  </div>

                  <div className={savingsUnlocked ? '' : 'blur-sm select-none pointer-events-none'}>
                    <p className="text-base font-extrabold sm:text-lg" style={{ color: 'rgb(6 95 70)' }}>
                      Você pode economizar entre {formatBRL(calc.minMonth)} e {formatBRL(calc.maxMonth)}/mês (
                      {formatBRL(calc.minYear)} a {formatBRL(calc.maxYear)} em 12 meses)
                    </p>
                    <p className="mt-1 text-xs" style={{ color: 'rgb(4 120 87)' }}>
                      Conta aberta: 5% a 15% sobre {formatBRL(calc.monthlySpend)}/mês.
                    </p>
                  </div>

                  {!savingsUnlocked && (
                    <p className="mt-2 text-xs font-semibold" style={{ color: 'rgb(6 95 70)' }}>
                      Preencha nome, WhatsApp ou e-mail e aceite ao lado para liberar a faixa na tela.
                    </p>
                  )}
                </div>

                {/* Erro ligado à pergunta 3 */}
                <div
                  className="flex items-start gap-3 rounded-xl border p-3.5"
                  style={{ backgroundColor: 'var(--sll-calc-bg)', borderColor: 'var(--sll-calc-border)' }}
                >
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" style={{ color: 'var(--sll-calc-blue)' }} />
                  <div className="space-y-0.5">
                    <p className="text-sm font-bold">{integratorError.title}</p>
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--sll-calc-muted)' }}>
                      {integratorError.detail}
                    </p>
                  </div>
                </div>

                <p className="text-xs leading-relaxed" style={{ color: 'var(--sll-calc-muted)' }}>
                  Estimativa de cenário, não promessa de economia. A faixa usa 5% a 15% sobre o gasto
                  estimado com etiquetas e será substituída por dados reais conforme os casos forem
                  publicados.
                </p>
              </section>

              {/* Captura de lead */}
              <section
                id="lead-capture-form"
                ref={captureRef}
                className="rounded-2xl border p-5 shadow-sm lg:col-span-5"
                style={{ backgroundColor: 'var(--sll-calc-surface)', borderColor: 'var(--sll-calc-border)' }}
              >
                {savingsUnlocked ? (
                  <div className="space-y-3 py-4 text-center">
                    <CheckCircle2 className="mx-auto h-11 w-11" style={{ color: 'rgb(4 120 87)' }} />
                    <h3 className="text-xl font-extrabold">Estimativa liberada e registrada</h3>
                    <p className="text-sm" style={{ color: 'var(--sll-calc-muted)' }}>
                      Seu contato foi gravado na base do SLL Hub para o teste de {gestorTrialDays} dias grátis do Gestor.
                    </p>
                  </div>
                ) : (
                  <form onSubmit={handleLeadSubmit} className="space-y-3.5">
                    <h3 className="text-xl font-extrabold">Liberar minha estimativa</h3>

                    <div className="hidden" aria-hidden="true">
                      <label htmlFor="company-website">Website</label>
                      <input
                        id="company-website"
                        type="text"
                        tabIndex={-1}
                        autoComplete="off"
                        value={honeypot}
                        onChange={(e) => setHoneypot(e.target.value)}
                      />
                    </div>

                    <div>
                      <label htmlFor="lead-name" className="block text-sm font-bold">
                        Nome
                      </label>
                      <input
                        id="lead-name"
                        type="text"
                        required
                        autoComplete="off"
                        placeholder="Seu nome"
                        value={leadName}
                        onChange={(e) => setLeadName(e.target.value)}
                        className="mt-1 h-11 w-full rounded-xl border px-3.5 text-sm"
                        style={{ borderColor: 'var(--sll-calc-border)', backgroundColor: 'var(--sll-calc-surface)' }}
                      />
                    </div>

                    <div>
                      <label htmlFor="lead-contact" className="block text-sm font-bold">
                        WhatsApp ou e-mail
                      </label>
                      <input
                        id="lead-contact"
                        type="text"
                        required
                        autoComplete="off"
                        placeholder="(45) 99999-9999 ou voce@loja.com"
                        value={leadContact}
                        onChange={(e) => setLeadContact(e.target.value)}
                        className="mt-1 h-11 w-full rounded-xl border px-3.5 text-sm"
                        style={{ borderColor: 'var(--sll-calc-border)', backgroundColor: 'var(--sll-calc-surface)' }}
                      />
                    </div>

                    <label className="flex cursor-pointer items-start gap-2.5 pt-0.5">
                      <input
                        type="checkbox"
                        checked={consentAccepted}
                        onChange={(e) => setConsentAccepted(e.target.checked)}
                        className="mt-1 h-4 w-4 shrink-0"
                      />
                      <span className="text-xs leading-relaxed">{CONSENT_TEXT}</span>
                    </label>

                    {leadError && (
                      <div
                        className="rounded-xl border px-3 py-2 text-xs font-semibold"
                        style={{ backgroundColor: 'rgb(254 242 242)', borderColor: 'rgb(254 202 202)', color: 'rgb(153 27 27)' }}
                      >
                        {leadError}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="flex h-12 w-full items-center justify-center gap-2 rounded-xl text-base font-extrabold transition disabled:opacity-60"
                      style={{ backgroundColor: 'var(--sll-calc-orange)', color: 'var(--sll-b-bg-0, white)' }}
                    >
                      {submitting ? 'Liberando...' : 'Quero testar 10 dias grátis'}
                      {!submitting && <ArrowRight className="h-4 w-4" />}
                    </button>
                  </form>
                )}
              </section>
            </div>

            {/* Oferta Fundadores */}
            <section
              className="space-y-3 rounded-2xl border p-5 sm:p-6"
              style={{ backgroundColor: 'var(--sll-calc-navy)', borderColor: 'var(--sll-calc-navy)', color: 'var(--sll-b-bg-0, white)' }}
            >
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5" style={{ color: 'var(--sll-calc-orange)' }} />
                <h3 className="text-xl font-extrabold">Fundadores do Gestor — {founderTotal} vagas</h3>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl p-4" style={{ backgroundColor: 'rgba(255,255,255,0.08)' }}>
                  <p className="text-xs font-bold uppercase opacity-80">Mensal</p>
                  <p className="mt-1 text-sm leading-relaxed">
                    <strong>R$ 147/mês</strong>, preço travado por 12 meses, sem fidelidade.
                    Implantação assistida R$ 497 uma vez.
                  </p>
                </div>
                <div className="rounded-xl p-4" style={{ backgroundColor: 'rgba(255,255,255,0.08)' }}>
                  <p className="text-xs font-bold uppercase opacity-80">Anual</p>
                  <p className="mt-1 text-sm leading-relaxed">
                    <strong>R$ 1.470/ano</strong>, implantação incluída (2 meses de desconto).
                  </p>
                </div>
              </div>
              <p className="text-xs opacity-90">
                Nota fiscal e WhatsApp API em ativação, declarados como estão. Em troca: feedback
                curto e, havendo resultado, autorização de caso/depoimento.
              </p>
            </section>
          </div>
        )}
      </main>

      {/* Barra fixa no celular após o resultado aparecer */}
      {showResult && calc && !savingsUnlocked && (
        <div
          className="fixed inset-x-0 bottom-0 z-40 border-t px-4 py-2.5 shadow-lg md:hidden"
          style={{ backgroundColor: 'var(--sll-calc-surface)', borderColor: 'var(--sll-calc-border)' }}
        >
          <button
            type="button"
            onClick={() => captureRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-extrabold"
            style={{ backgroundColor: 'var(--sll-calc-orange)', color: 'var(--sll-b-bg-0, white)' }}
          >
            Liberar economia · Quero testar 10 dias grátis
          </button>
        </div>
      )}
    </div>
  );
}


