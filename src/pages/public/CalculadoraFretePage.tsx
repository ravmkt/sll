import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calculator, CheckCircle2, ShieldCheck, AlertTriangle, ArrowRight, Sparkles } from 'lucide-react';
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
    detail:
      'Você fica refém de uma única tabela. Para o mesmo CEP, peso e prazo, outra integradora frequentemente tem contrato mais barato — mas sem comparar na hora da emissão, a diferença passa batida em cada etiqueta.',
  },
  Duas: {
    title: 'Erro comum de quem cota em duas integradoras',
    detail:
      'Comparar duas opções manualmente toma tempo e ainda deixa contratos melhores de fora. Na correria do despacho, o time acaba repetindo a integradora de sempre mesmo quando outra está mais barata.',
  },
  'Três ou mais': {
    title: 'Erro comum de quem cota em três ou mais integradoras',
    detail:
      'Abrir várias abas para cada pedido trava a operação. Sem cotação simultânea no mesmo lugar, o custo do tempo gasto (ou o atalho de escolher sem conferir todas) come parte da economia.',
  },
  'Direto nos Correios/transportadora': {
    title: 'Erro comum de quem envia direto nos Correios/transportadora',
    detail:
      'Balcão ou contrato próprio de volume menor costuma pagar tabela cheia. Integradoras negociam volume agregado e conseguem tarifas menores no mesmo serviço e prazo comparável.',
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
  const mountedAtRef = useRef<number>(Date.now());
  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Calculadora de economia de frete — SLL Hub';
    return () => {
      document.title = prevTitle;
    };
  }, []);
  const resultRef = useRef<HTMLDivElement | null>(null);

  // 4 perguntas
  const [ordersOption, setOrdersOption] = useState<OrdersOption | null>(null);
  const [avgLabelRaw, setAvgLabelRaw] = useState<string>('');
  const [integrator, setIntegrator] = useState<IntegratorOption | null>(null);
  const [platform, setPlatform] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [showResult, setShowResult] = useState<boolean>(false);

  // Captura de lead (só após resultado)
  const [leadName, setLeadName] = useState<string>('');
  const [leadContact, setLeadContact] = useState<string>('');
  const [consentAccepted, setConsentAccepted] = useState<boolean>(false);
  const [honeypot, setHoneypot] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [leadError, setLeadError] = useState<string | null>(null);
  const [leadSaved, setLeadSaved] = useState<boolean>(false);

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
      setFormError('Informe quanto você paga em média por etiqueta hoje (ex: 22,50).');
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

    setShowResult(true);
    setTimeout(() => {
      resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  }

  async function handleLeadSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLeadError(null);

    if (!calc || !ordersOption || !integrator || !platform) return;

    // Anti-spam silencioso por tempo mínimo de interação (1.5s)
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
      setLeadError('Marque a opção de aceite para registrar seu contato.');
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
          scenario_range: '5% a 15%',
          integrator_error_title: integratorInsight.title,
        },
        p_origin: origin,
        p_utm_params: utmParams,
        p_consent_accepted: true,
        p_consent_text: CONSENT_TEXT,
        p_honeypot: honeypot,
      });

      if (error) {
        throw error;
      }

      if (data && data.ok) {
        setLeadSaved(true);
      } else {
        setLeadError('Não foi possível registrar agora. Tente novamente em instantes.');
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Não foi possível registrar seu contato. Tente novamente.';
      setLeadError(msg);
    } finally {
      setSubmitting(false);
    }
  }

  const integratorError = integrator ? INTEGRATOR_ERROR_MAP[integrator] : null;

  return (
    <div
      className="min-h-screen w-full"
      style={{
        backgroundColor: 'var(--sll-calc-bg)',
        color: 'var(--sll-calc-navy)',
      }}
    >
      {/* Topo limpo com marca SLL Hub */}
      <header
        className="w-full border-b"
        style={{
          backgroundColor: 'var(--sll-calc-surface)',
          borderColor: 'var(--sll-calc-border)',
        }}
      >
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-4 sm:px-6">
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

      <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
        {/* Hero com textos aprovados */}
        <section className="space-y-4">
          <h1
            className="text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl"
            style={{ color: 'var(--sll-calc-navy)' }}
          >
            Quanto você está pagando a mais no frete todo mês?
          </h1>
          <p
            className="text-base leading-relaxed sm:text-lg"
            style={{ color: 'var(--sll-calc-muted)' }}
          >
            Responda 4 perguntas e veja uma estimativa aberta, com a conta na tela. O número real
            aparece quando o Gestor cota as suas etiquetas em várias integradoras ao mesmo tempo —
            mesmo serviço, prazo comparável.
          </p>

          {/* Bloco de confiança */}
          <div
            className="flex items-start gap-3 rounded-2xl border p-4 sm:p-5"
            style={{
              backgroundColor: 'var(--sll-calc-surface)',
              borderColor: 'var(--sll-calc-border)',
            }}
          >
            <ShieldCheck
              className="mt-0.5 h-6 w-6 shrink-0"
              style={{ color: 'var(--sll-calc-blue)' }}
            />
            <p className="text-sm leading-relaxed sm:text-base" style={{ color: 'var(--sll-calc-navy)' }}>
              <strong>Como o Gestor mede:</strong> a economia compara a etiqueta escolhida com o que
              você pagaria na integradora que já usava. Nada de comparar com a opção mais cara para
              inflar o número. Só conta etiqueta emitida e enviada.
            </p>
          </div>
        </section>

        {/* Formulário das 4 perguntas */}
        <form
          onSubmit={handleCalculate}
          className="space-y-7 rounded-2xl border p-5 shadow-sm sm:p-7"
          style={{
            backgroundColor: 'var(--sll-calc-surface)',
            borderColor: 'var(--sll-calc-border)',
          }}
        >
          {/* Pergunta 1 */}
          <div className="space-y-3">
            <label className="block text-base font-bold sm:text-lg" style={{ color: 'var(--sll-calc-navy)' }}>
              1. Quantos pedidos você envia por mês?
            </label>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {ORDERS_OPTIONS.map((opt) => {
                const selected = ordersOption?.label === opt.label;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setOrdersOption(opt)}
                    className="flex min-h-[52px] items-center justify-between rounded-xl border px-4 py-3 text-left text-base font-semibold transition"
                    style={{
                      backgroundColor: selected ? 'var(--sll-calc-navy)' : 'var(--sll-calc-surface)',
                      color: selected ? 'var(--sll-calc-surface)' : 'var(--sll-calc-navy)',
                      borderColor: selected ? 'var(--sll-calc-navy)' : 'var(--sll-calc-border)',
                    }}
                  >
                    <span>{opt.label}</span>
                    <span className="text-xs opacity-80">
                      usa {opt.midpoint.toLocaleString('pt-BR')}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Pergunta 2 */}
          <div className="space-y-2.5">
            <label
              htmlFor="avg-label-cost"
              className="block text-base font-bold sm:text-lg"
              style={{ color: 'var(--sll-calc-navy)' }}
            >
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
                placeholder="Ex: 24,50"
                value={avgLabelRaw}
                onChange={(e) => setAvgLabelRaw(e.target.value)}
                className="h-14 w-full rounded-xl border pl-12 pr-4 text-lg font-semibold"
                style={{
                  backgroundColor: 'var(--sll-calc-surface)',
                  borderColor: 'var(--sll-calc-border)',
                  color: 'var(--sll-calc-navy)',
                }}
              />
            </div>
          </div>

          {/* Pergunta 3 */}
          <div className="space-y-3">
            <label className="block text-base font-bold sm:text-lg" style={{ color: 'var(--sll-calc-navy)' }}>
              3. Hoje você cota em quantas integradoras?
            </label>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {INTEGRATOR_OPTIONS.map((opt) => {
                const selected = integrator === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setIntegrator(opt)}
                    className="flex min-h-[52px] items-center rounded-xl border px-4 py-3 text-left text-base font-semibold transition"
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

          {/* Pergunta 4 */}
          <div className="space-y-3">
            <label className="block text-base font-bold sm:text-lg" style={{ color: 'var(--sll-calc-navy)' }}>
              4. Qual é a sua plataforma de loja?
            </label>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {PLATFORM_OPTIONS.map((opt) => {
                const selected = platform === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setPlatform(opt)}
                    className="flex min-h-[52px] items-center justify-center rounded-xl border px-3 py-3 text-center text-base font-semibold transition"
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
                backgroundColor: 'var(--sll-calc-bg)',
                borderColor: 'var(--sll-calc-orange)',
                color: 'var(--sll-calc-navy)',
              }}
            >
              {formError}
            </div>
          )}

          <button
            type="submit"
            className="flex h-14 w-full items-center justify-center gap-2 rounded-xl text-lg font-extrabold transition"
            style={{
              backgroundColor: 'var(--sll-calc-blue)',
              color: 'var(--sll-calc-surface)',
            }}
          >
            <Calculator className="h-5 w-5" />
            Ver minha estimativa aberta
          </button>
        </form>

        {/* RESULTADO NA TELA */}
        {showResult && calc && integratorError && (
          <div ref={resultRef} className="space-y-6">
            <section
              className="space-y-5 rounded-2xl border p-5 shadow-sm sm:p-7"
              style={{
                backgroundColor: 'var(--sll-calc-surface)',
                borderColor: 'var(--sll-calc-border)',
              }}
            >
              <div className="space-y-1">
                <span
                  className="text-xs font-extrabold uppercase tracking-wider"
                  style={{ color: 'var(--sll-calc-blue)' }}
                >
                  Estimativa aberta (conta na tela)
                </span>
                <h2 className="text-2xl font-extrabold" style={{ color: 'var(--sll-calc-navy)' }}>
                  Gasto estimado com etiquetas
                </h2>
              </div>

              {/* Conta aberta */}
              <div
                className="rounded-xl border p-4 sm:p-5"
                style={{
                  backgroundColor: 'var(--sll-calc-bg)',
                  borderColor: 'var(--sll-calc-border)',
                }}
              >
                <p className="text-sm font-semibold" style={{ color: 'var(--sll-calc-muted)' }}>
                  Conta usada ({calc.midpointNote}):
                </p>
                <p className="mt-1 text-lg font-bold sm:text-xl" style={{ color: 'var(--sll-calc-navy)' }}>
                  {calc.ordersMidpoint.toLocaleString('pt-BR')} pedidos ×{' '}
                  {formatBRL(calc.avgLabelValue)} ={' '}
                  <span style={{ color: 'var(--sll-calc-blue)' }}>
                    {formatBRL(calc.monthlySpend)}/mês
                  </span>
                </p>
              </div>

              {/* Faixa de economia potencial 5% a 15% */}
              <div className="space-y-2">
                <p className="text-sm font-bold uppercase tracking-wide" style={{ color: 'var(--sll-calc-muted)' }}>
                  Estimativa de cenário (5% a 15% — não é promessa)
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div
                    className="rounded-xl border p-4"
                    style={{
                      backgroundColor: 'var(--sll-calc-surface)',
                      borderColor: 'var(--sll-calc-blue)',
                    }}
                  >
                    <p className="text-xs font-bold uppercase" style={{ color: 'var(--sll-calc-muted)' }}>
                      Cenário por mês (5% a 15%)
                    </p>
                    <p className="mt-1 text-2xl font-extrabold" style={{ color: 'var(--sll-calc-navy)' }}>
                      {formatBRL(calc.minMonth)} a {formatBRL(calc.maxMonth)}
                    </p>
                  </div>
                  <div
                    className="rounded-xl border p-4"
                    style={{
                      backgroundColor: 'var(--sll-calc-navy)',
                      borderColor: 'var(--sll-calc-navy)',
                      color: 'var(--sll-calc-surface)',
                    }}
                  >
                    <p className="text-xs font-bold uppercase opacity-80">
                      Cenário em 12 meses (5% a 15%)
                    </p>
                    <p className="mt-1 text-2xl font-extrabold">
                      {formatBRL(calc.minYear)} a {formatBRL(calc.maxYear)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Erro ligado à pergunta 3 */}
              <div
                className="flex items-start gap-3 rounded-xl border p-4"
                style={{
                  backgroundColor: 'var(--sll-calc-bg)',
                  borderColor: 'var(--sll-calc-orange)',
                }}
              >
                <AlertTriangle
                  className="mt-0.5 h-5 w-5 shrink-0"
                  style={{ color: 'var(--sll-calc-orange)' }}
                />
                <div className="space-y-1">
                  <p className="text-sm font-extrabold" style={{ color: 'var(--sll-calc-navy)' }}>
                    {integratorError.title}
                  </p>
                  <p className="text-sm leading-relaxed" style={{ color: 'var(--sll-calc-muted)' }}>
                    {integratorError.detail}
                  </p>
                </div>
              </div>

              {/* Rodapé honesto */}
              <p className="text-xs leading-relaxed" style={{ color: 'var(--sll-calc-muted)' }}>
                Estimativa de cenário, não promessa de economia. A faixa usa 5% a 15% sobre o gasto
                estimado com etiquetas e será substituída por dados reais conforme os casos forem
                publicados.
              </p>
            </section>

            {/* CAPTURA DE LEAD (só depois do resultado) */}
            <section
              className="rounded-2xl border p-5 shadow-sm sm:p-7"
              style={{
                backgroundColor: 'var(--sll-calc-surface)',
                borderColor: 'var(--sll-calc-border)',
              }}
            >
              {leadSaved ? (
                <div className="space-y-3 py-2 text-center">
                  <CheckCircle2
                    className="mx-auto h-12 w-12"
                    style={{ color: 'var(--sll-calc-blue)' }}
                  />
                  <h3 className="text-2xl font-extrabold" style={{ color: 'var(--sll-calc-navy)' }}>
                    Cadastro registrado com sucesso
                  </h3>
                  <p className="text-base" style={{ color: 'var(--sll-calc-muted)' }}>
                    Recebemos sua simulação e seu pedido para testar o Gestor por 10 dias grátis.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleLeadSubmit} className="space-y-4">
                  <div className="space-y-1">
                    <h3 className="text-xl font-extrabold sm:text-2xl" style={{ color: 'var(--sll-calc-navy)' }}>
                      Quer medir o número real na sua loja?
                    </h3>
                    <p className="text-sm sm:text-base" style={{ color: 'var(--sll-calc-muted)' }}>
                      Deixe seu contato para liberar o teste de 10 dias grátis do Gestor.
                    </p>
                  </div>

                  {/* Honeypot anti-spam invisível para humanos */}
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

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="lead-name"
                        className="block text-sm font-bold"
                        style={{ color: 'var(--sll-calc-navy)' }}
                      >
                        Seu nome
                      </label>
                      <input
                        id="lead-name"
                        type="text"
                        required
                        placeholder="Como podemos te chamar?"
                        value={leadName}
                        onChange={(e) => setLeadName(e.target.value)}
                        className="h-12 w-full rounded-xl border px-4 text-base"
                        style={{
                          backgroundColor: 'var(--sll-calc-surface)',
                          borderColor: 'var(--sll-calc-border)',
                          color: 'var(--sll-calc-navy)',
                        }}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="lead-contact"
                        className="block text-sm font-bold"
                        style={{ color: 'var(--sll-calc-navy)' }}
                      >
                        WhatsApp ou e-mail
                      </label>
                      <input
                        id="lead-contact"
                        type="text"
                        required
                        placeholder="(11) 99999-9999 ou voce@loja.com"
                        value={leadContact}
                        onChange={(e) => setLeadContact(e.target.value)}
                        className="h-12 w-full rounded-xl border px-4 text-base"
                        style={{
                          backgroundColor: 'var(--sll-calc-surface)',
                          borderColor: 'var(--sll-calc-border)',
                          color: 'var(--sll-calc-navy)',
                        }}
                      />
                    </div>
                  </div>

                  {/* Aceite explícito desmarcado por padrão */}
                  <label className="flex cursor-pointer items-start gap-3 pt-1">
                    <input
                      type="checkbox"
                      checked={consentAccepted}
                      onChange={(e) => setConsentAccepted(e.target.checked)}
                      className="mt-1 h-5 w-5 shrink-0 rounded"
                    />
                    <span className="text-sm leading-relaxed" style={{ color: 'var(--sll-calc-navy)' }}>
                      {CONSENT_TEXT}
                    </span>
                  </label>

                  {leadError && (
                    <div
                      className="rounded-xl border px-4 py-3 text-sm font-semibold"
                      style={{
                        backgroundColor: 'var(--sll-calc-bg)',
                        borderColor: 'var(--sll-calc-orange)',
                        color: 'var(--sll-calc-navy)',
                      }}
                    >
                      {leadError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex h-14 w-full items-center justify-center gap-2 rounded-xl text-lg font-extrabold transition disabled:opacity-60"
                    style={{
                      backgroundColor: 'var(--sll-calc-orange)',
                      color: 'var(--sll-calc-surface)',
                    }}
                  >
                    {submitting ? 'Registrando...' : 'Quero testar 10 dias grátis'}
                    {!submitting && <ArrowRight className="h-5 w-5" />}
                  </button>
                </form>
              )}
            </section>

            {/* OFERTA ABAIXO DO RESULTADO */}
            <section
              className="space-y-4 rounded-2xl border p-5 sm:p-7"
              style={{
                backgroundColor: 'var(--sll-calc-navy)',
                borderColor: 'var(--sll-calc-navy)',
                color: 'var(--sll-calc-surface)',
              }}
            >
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5" style={{ color: 'var(--sll-calc-orange)' }} />
                <h3 className="text-xl font-extrabold sm:text-2xl">
                  Fundadores do Gestor — 10 vagas
                </h3>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div
                  className="rounded-xl p-4"
                  style={{
                    backgroundColor: 'rgba(255,255,255,0.08)',
                    border: '1px solid rgba(255,255,255,0.16)',
                  }}
                >
                  <p className="text-sm font-extrabold uppercase tracking-wide opacity-80">Mensal</p>
                  <p className="mt-1 text-base leading-relaxed">
                    <strong>R$ 147/mês</strong>, preço travado por 12 meses, sem fidelidade.
                    Implantação assistida R$ 497 uma vez.
                  </p>
                </div>

                <div
                  className="rounded-xl p-4"
                  style={{
                    backgroundColor: 'rgba(255,255,255,0.08)',
                    border: '1px solid rgba(255,255,255,0.16)',
                  }}
                >
                  <p className="text-sm font-extrabold uppercase tracking-wide opacity-80">Anual</p>
                  <p className="mt-1 text-base leading-relaxed">
                    <strong>R$ 1.470/ano</strong>, implantação incluída (2 meses de desconto).
                  </p>
                </div>
              </div>

              <div className="space-y-1.5 text-sm opacity-90">
                <p>Nota fiscal e WhatsApp API em ativação, declarados como estão.</p>
                <p>
                  Em troca: feedback curto e, havendo resultado, autorização de caso/depoimento.
                </p>
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

