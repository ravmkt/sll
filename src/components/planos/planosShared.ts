import type { PlanCycle } from "@/components/planos/VidlyticsPlanCard";

export const CYCLE_MONTHS: Record<PlanCycle, number> = { monthly: 1, semiannual: 6, yearly: 12 };

export const brl = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function cycleCents(
  p: { price_monthly_cents: number; price_semiannual_cents: number; price_annual_cents: number },
  c: PlanCycle
) {
  return c === "monthly" ? p.price_monthly_cents : c === "semiannual" ? p.price_semiannual_cents : p.price_annual_cents;
}
export type CyclePriceSource = {
  price_monthly_cents?: number | null;
  price_semiannual_cents?: number | null;
  price_annual_cents?: number | null;
  monthly_cents?: number | null;
  semiannual_cents?: number | null;
  annual_cents?: number | null;
};

export function cycleAmountCents(src: CyclePriceSource | null | undefined, cycle: PlanCycle): number {
  if (!src) return 0;
  if (cycle === "monthly") return Number(src.price_monthly_cents ?? src.monthly_cents ?? 0) || 0;
  if (cycle === "semiannual") return Number(src.price_semiannual_cents ?? src.semiannual_cents ?? 0) || 0;
  return Number(src.price_annual_cents ?? src.annual_cents ?? 0) || 0;
}

export function getAvailableCycles(src: CyclePriceSource | null | undefined): PlanCycle[] {
  const list: PlanCycle[] = [];
  if (cycleAmountCents(src, "monthly") > 0) list.push("monthly");
  if (cycleAmountCents(src, "semiannual") > 0) list.push("semiannual");
  if (cycleAmountCents(src, "yearly") > 0) list.push("yearly");
  return list.length ? list : ["monthly"];
}

export function resolveSafeCycle(src: CyclePriceSource | null | undefined, requested?: string | null): PlanCycle {
  const avail = getAvailableCycles(src);
  if (requested && avail.includes(requested as PlanCycle)) return requested as PlanCycle;
  return avail[0];
}
