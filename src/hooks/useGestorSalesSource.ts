import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { normalizeCents } from '@/lib/planSource';

export interface GestorSalesConfig {
  slug: string;
  hero_eyebrow: string;
  hero_headline: string;
  hero_subheadline: string;
  cta_primary_label: string;
  cta_secondary_label: string;
  founder_spots_total: number;
  founder_spots_claimed: number;
  implementation_price_cents: number;
  implementation_label: string;
  nfe_status_label: string;
  whatsapp_api_status_label: string;
}

export interface GestorPlanSource {
  id: string;
  plan_tier: string;
  plan_name: string;
  price_monthly_cents: number;
  price_semiannual_cents: number;
  price_annual_cents: number;
  limits_config: Record<string, unknown> | null;
  is_recommended: boolean;
  sort_order: number;
}

export interface GestorSalesSourceState {
  status: 'loading' | 'ready' | 'error';
  trialDays: number;
  config: GestorSalesConfig;
  plans: GestorPlanSource[];
  errorMessage: string | null;
  refresh: () => Promise<void>;
}

const DEFAULT_CONFIG: GestorSalesConfig = {
  slug: 'gestor',
  hero_eyebrow: 'Gestor SLL Hub · Tudo desde o Starter',
  hero_headline: 'Gestão completa sem paywall de recurso — só o que move a sua margem.',
  hero_subheadline:
    'Financeiro, DRE, relatórios, pedidos, catálogo, PDV e multi-cotação liberados desde o plano de entrada.',
  cta_primary_label: 'Testar gratuitamente',
  cta_secondary_label: 'Ver planos e implantação',
  founder_spots_total: 10,
  founder_spots_claimed: 0,
  implementation_price_cents: 0,
  implementation_label: 'Sob consulta / migração assistida',
  nfe_status_label: 'Em ativação',
  whatsapp_api_status_label: 'Em ativação',
};

let cachedPayload: { trialDays: number; config: GestorSalesConfig; plans: GestorPlanSource[] } | null = null;

export function invalidateGestorSalesSourceCache() {
  cachedPayload = null;
}

export function useGestorSalesSource(force = false): GestorSalesSourceState {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(cachedPayload ? 'ready' : 'loading');
  const [trialDays, setTrialDays] = useState<number>(cachedPayload?.trialDays ?? 14);
  const [config, setConfig] = useState<GestorSalesConfig>(cachedPayload?.config ?? DEFAULT_CONFIG);
  const [plans, setPlans] = useState<GestorPlanSource[]>(cachedPayload?.plans ?? []);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const load = useCallback(async (bypassCache = false) => {
    if (!bypassCache && cachedPayload) {
      setTrialDays(cachedPayload.trialDays);
      setConfig(cachedPayload.config);
      setPlans(cachedPayload.plans);
      setStatus('ready');
      return;
    }

    setStatus((prev) => (prev === 'ready' ? 'ready' : 'loading'));
    setErrorMessage(null);

    try {
      const { data, error } = await (supabase as any).rpc('get_gestor_sales_source');
      if (error) throw new Error(error.message);

      const rawTrial = Number(data?.trial_days);
      const nextTrial = Number.isFinite(rawTrial) && rawTrial > 0 ? Math.round(rawTrial) : 14;

      const rawCfg = (data?.config ?? {}) as Partial<GestorSalesConfig>;
      const nextConfig: GestorSalesConfig = {
        ...DEFAULT_CONFIG,
        ...rawCfg,
        founder_spots_total: Math.max(0, Number(rawCfg.founder_spots_total ?? DEFAULT_CONFIG.founder_spots_total) || 0),
        founder_spots_claimed: Math.max(0, Number(rawCfg.founder_spots_claimed ?? DEFAULT_CONFIG.founder_spots_claimed) || 0),
        implementation_price_cents: normalizeCents(rawCfg.implementation_price_cents),
        nfe_status_label: rawCfg.nfe_status_label || 'Em ativação',
        whatsapp_api_status_label: rawCfg.whatsapp_api_status_label || 'Em ativação',
      };

      const rawPlans = Array.isArray(data?.plans) ? data.plans : [];
      const nextPlans: GestorPlanSource[] = rawPlans
        .map((p: any, idx: number) => ({
          id: String(p.id),
          plan_tier: String(p.plan_tier ?? 'starter'),
          plan_name: String(p.plan_name ?? 'Gestor'),
          price_monthly_cents: normalizeCents(p.price_monthly_cents),
          price_semiannual_cents: normalizeCents(p.price_semiannual_cents),
          price_annual_cents: normalizeCents(p.price_annual_cents),
          limits_config: (p.limits_config && typeof p.limits_config === 'object' ? p.limits_config : null),
          is_recommended: Boolean(p.is_recommended),
          sort_order: Number(p.sort_order ?? idx + 1),
        }))
        .filter((p: GestorPlanSource) => p.price_monthly_cents > 0);

      cachedPayload = { trialDays: nextTrial, config: nextConfig, plans: nextPlans };
      setTrialDays(nextTrial);
      setConfig(nextConfig);
      setPlans(nextPlans);
      setStatus('ready');
    } catch (err: any) {
      setErrorMessage(err?.message || 'Não foi possível carregar os configurações do painel.');
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    void load(force);
  }, [load, force]);

  return {
    status,
    trialDays,
    config,
    plans,
    errorMessage,
    refresh: () => load(true),
  };
}
