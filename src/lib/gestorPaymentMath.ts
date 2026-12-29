export type PayMethod = 'PIX' | 'BOLETO' | 'CREDIT_CARD';

export interface PaymentRules {
  monthly_methods: PayMethod[];
  annual_free_months: number;
  annual_max_installments: number;
  installment_1x_free: boolean;
  monthly_interest_rate_pct: number;
  allow_two_cards_monthly: boolean;
  allow_two_cards_annual: boolean;
  boleto_due_days: number;
  schedule_during_trial: boolean;
}

export const DEFAULT_PAYMENT_RULES: PaymentRules = {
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

export interface InstallmentCalc {
  installments: number;
  baseCents: number;
  monthlyRatePct: number;
  installmentValueCents: number;
  totalCents: number;
  interestCents: number;
}

export function normalizePaymentRules(raw: any): PaymentRules {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawMethods = Array.isArray(src.monthly_methods)
    ? src.monthly_methods
        .map((x: unknown) => String(x).toUpperCase())
        .filter((x: string) => ['PIX', 'BOLETO', 'CREDIT_CARD'].includes(x))
    : [];
  return {
    monthly_methods: rawMethods.length
      ? (Array.from(new Set(rawMethods)) as PayMethod[])
      : DEFAULT_PAYMENT_RULES.monthly_methods,
    annual_free_months: Math.max(0, Math.min(6, Number(src.annual_free_months ?? DEFAULT_PAYMENT_RULES.annual_free_months) || 0)),
    annual_max_installments: Math.max(1, Math.min(12, Math.round(Number(src.annual_max_installments ?? DEFAULT_PAYMENT_RULES.annual_max_installments) || 12))),
    installment_1x_free: src.installment_1x_free !== false,
    monthly_interest_rate_pct: Math.max(0, Math.min(15, Number(src.monthly_interest_rate_pct ?? DEFAULT_PAYMENT_RULES.monthly_interest_rate_pct) || 0)),
    allow_two_cards_monthly: src.allow_two_cards_monthly !== false,
    allow_two_cards_annual: src.allow_two_cards_annual !== false,
    boleto_due_days: Math.max(1, Math.min(30, Math.round(Number(src.boleto_due_days ?? DEFAULT_PAYMENT_RULES.boleto_due_days) || 3))),
    schedule_during_trial: src.schedule_during_trial !== false,
  };
}

export function calcInstallment(
  baseCents: number,
  installments: number,
  monthlyRatePct: number,
  firstInstallmentFree = true,
): InstallmentCalc {
  const base = Math.max(0, Math.round(Number(baseCents) || 0));
  const n = Math.min(12, Math.max(1, Math.round(Number(installments) || 1)));
  const rate = Math.max(0, Number(monthlyRatePct) || 0);

  if (n === 1 && firstInstallmentFree) {
    return { installments: 1, baseCents: base, monthlyRatePct: 0, installmentValueCents: base, totalCents: base, interestCents: 0 };
  }
  if (rate <= 0) {
    return { installments: n, baseCents: base, monthlyRatePct: 0, installmentValueCents: Math.round(base / n), totalCents: base, interestCents: 0 };
  }
  const i = rate / 100;
  const pmt = (base * i) / (1 - Math.pow(1 + i, -n));
  const installmentValueCents = Math.round(pmt);
  const totalCents = installmentValueCents * n;
  return {
    installments: n,
    baseCents: base,
    monthlyRatePct: rate,
    installmentValueCents,
    totalCents,
    interestCents: Math.max(0, totalCents - base),
  };
}

export function brlCents(c: number): string {
  return (Math.round(c) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function centsToInput(c: number): string {
  return (Math.max(0, Math.round(c)) / 100).toFixed(2).replace('.', ',');
}

export function parseMoneyInputCents(raw: string): number {
  const clean = String(raw || '').replace(/[^\d.,]/g, '').trim();
  if (!clean) return 0;
  const norm = clean.includes(',') ? clean.replace(/\./g, '').replace(',', '.') : clean;
  const val = Number(norm);
  if (!Number.isFinite(val) || val < 0) return 0;
  return Math.round(val * 100);
}
