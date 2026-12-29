import React, { useEffect, useMemo, useState } from "react";
import { Calculator } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { CARD, ICON_BOX, LABEL, MUTED, TITLE } from "./clubeStyles";

export const REF_RATE = 0.1;
export const REF_PLANS = [
  { key: "basico", name: "Básico", price: 49.9 },
  { key: "pro", name: "Pro", price: 99.9 },
  { key: "master", name: "Master", price: 199.9 },
];

export const brl = (v: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v || 0);

type SimPlan = { id: string; name: string; price: number; module: string };

const MODULE_LABELS: Record<string, string> = {
  vidlytics: "Vidlytics",
  live: "Stream Sell",
  livecommerce: "Stream Sell",
  stream_sell: "Stream Sell",
  pdv: "Pdv",
  bundle: "Pacote completo",
};

const moduleLabel = (key: string) =>
  MODULE_LABELS[key] ?? key.charAt(0).toUpperCase() + key.slice(1).replace(/[_-]/g, " ");

const FALLBACK_PLANS: SimPlan[] = REF_PLANS.map((p) => ({
  id: p.key,
  name: `Vidlytics ${p.name}`,
  price: p.price,
  module: "vidlytics",
}));

const choice = (on: boolean) =>
  `rounded-xl border px-3 py-2.5 text-sm font-bold transition-colors cursor-pointer ${
    on
      ? "border-[color:var(--sll-b-brand)] bg-[color:color-mix(in_srgb,var(--sll-b-brand)_10%,transparent)] text-[color:var(--sll-b-brand)]"
      : "border-slate-200 dark:border-slate-700 bg-white dark:bg-transparent text-slate-600 dark:text-slate-300 hover:border-[color:color-mix(in_srgb,var(--sll-b-brand)_60%,transparent)]"
  }`;

const BOX = "rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-100 dark:border-slate-800 p-3 text-center";

export function ReferralSimulator() {
  const [count, setCount] = useState(5);
  const [plans, setPlans] = useState<SimPlan[]>(FALLBACK_PLANS);
  const [moduleKey, setModuleKey] = useState<string | null>(null);
  const [planId, setPlanId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data, error } = await supabase
        .from("dynamic_plans")
        .select("id, plan_name, module_slug, is_combo, price_monthly_cents, sort_order")
        .eq("is_active", true)
        .gt("price_monthly_cents", 0)
        .order("sort_order", { ascending: true });
      if (!alive || error || !data || data.length === 0) return;
      setPlans(
        data.map((p: any) => ({
          id: p.id,
          name: p.plan_name,
          price: Number(p.price_monthly_cents) / 100,
          module: p.is_combo || !p.module_slug ? "bundle" : String(p.module_slug),
        }))
      );
    })();
    return () => {
      alive = false;
    };
  }, []);

  const modules = useMemo(() => Array.from(new Set(plans.map((p) => p.module))), [plans]);
  const modulePlans = plans.filter((p) => p.module === moduleKey);
  const plan = modulePlans.find((p) => p.id === planId) ?? null;

  const monthly = plan ? count * plan.price * REF_RATE : 0;

  return (
    <div className={`${CARD} p-5 space-y-4 h-full flex flex-col justify-between`}>
      <div className="flex items-center gap-3">
        <div className={ICON_BOX}>
          <Calculator className="w-4 h-4" />
        </div>
        <div>
          <h3 className={TITLE}>Simule seus ganhos</h3>
          <p className={`text-xs ${MUTED}`}>Veja quanto pode receber por mês indicando mais lojas.</p>
        </div>
      </div>

      <div className="space-y-3">
        <div>
          <label className={`${LABEL} block mb-2`}>1. Escolha o módulo indicado</label>
          <div className="grid grid-cols-2 gap-2">
            {modules.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setModuleKey(m);
                  setPlanId(null);
                }}
                className={choice(moduleKey === m)}
              >
                {moduleLabel(m)}
              </button>
            ))}
          </div>
        </div>

        {moduleKey && (
          <div>
            <label className={`${LABEL} block mb-2`}>2. Escolha o plano</label>
            <div className="grid grid-cols-2 gap-2">
              {modulePlans.map((p) => (
                <button key={p.id} type="button" onClick={() => setPlanId(p.id)} className={`${choice(planId === p.id)} !py-2 !text-xs`}>
                  {p.name}
                  <span className="block text-[10px] font-medium opacity-70">{brl(p.price)}/mês</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {plan ? (
        <div className="space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className={LABEL}>Lojas indicadas</label>
              <span className="text-2xl font-black text-[color:var(--sll-b-brand)]">{count}</span>
            </div>
            <input
              type="range"
              min={1}
              max={50}
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="w-full accent-[#0094eb]"
            />
            <div className="flex justify-between text-[10px] text-slate-400 mt-1">
              <span>1</span>
              <span>25</span>
              <span>50</span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className={BOX}>
              <p className={LABEL}>Por mês</p>
              <p className="mt-1 text-base font-black text-[color:var(--sll-b-brand)]">{brl(monthly)}</p>
            </div>
            <div className={BOX}>
              <p className={LABEL}>12 meses</p>
              <p className="mt-1 text-base font-black text-[color:var(--sll-b-brand)]">{brl(monthly * 12)}</p>
            </div>
            <div className={BOX}>
              <p className={LABEL}>12 meses</p>
              <p className="mt-1 text-base font-black text-[#fd8539]">{brl(monthly * 12)}</p>
            </div>
          </div>
        </div>
      ) : (
        <div className={`rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-5 text-center text-sm ${MUTED}`}>
          {moduleKey ? "Escolha um plano para ver a simulação." : "Escolha um módulo para começar."}
        </div>
      )}

      <p className="text-[11px] text-slate-400">
        Simulação com os preços dos planos ativos e 10% de comissão recorrente, liberada 7 dias corridos após cada
        pagamento confirmado. Não é garantia de ganhos.
      </p>
    </div>
  );
}
