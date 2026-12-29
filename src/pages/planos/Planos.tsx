import { maxCycleDiscountLabel } from '@/lib/cycleDiscount';
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { useLoja } from "@/contexts/LojaContext";
import { useTrialDays } from "@/hooks/useTrialDays";
import type { PlanCycle } from "@/components/planos/VidlyticsPlanCard";
import ComboCards from "@/components/planos/ComboCards";
import ComboPlanoModal from "@/components/planos/ComboPlanoModal";
import ModuleCards from "@/components/planos/ModuleCards";
import ModuloPlanoModal from "@/components/planos/ModuloPlanoModal";
import PlanosFaq from "@/components/planos/PlanosFaq";
import { addonIcon } from "@/components/planos/addonIcon";
import { brl } from "@/components/planos/planosShared";
import { extractGestorCostLimits, normalizeAddonMonthlyReais } from "@/lib/planSource";
import { GESTOR_SALES_PROPOSAL } from "@/modules/gestor/data/gestorSalesProposal";
import { checkMyTrialDocStatus, startModuleTrial, TRIAL_DENIED_TEXT, type TrialDocMeta } from "@/services/subscriptions/startModuleTrial";
import TrialDocModal from "@/components/trial/TrialDocModal";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import {
  getCatalogCombos,
  getCatalogModules,
  getCatalogShowcase,
  type CatalogCombo,
  type CatalogModule,
  type CatalogPlan,
} from "@/services/plans/getCatalogShowcase";

const sb: any = supabase;

const CYCLES: { key: PlanCycle; label: string; badge?: string }[] = [
  { key: "monthly", label: "Mensal" },
  { key: "semiannual", label: "Semestral" },
  { key: "yearly", label: "Anual" },
];

type AddonRow = {
  id: string; name: string; description: string | null; price_monthly: number; scope: string;
  target_resource: string | null; upsell_headline: string | null;
};

export default function Planos() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { storeId } = useLoja();
  const trialDays = useTrialDays();
  const [loading, setLoading] = useState(true);
  const [plans, setPlans] = useState<CatalogPlan[]>([]);
  const [mods, setMods] = useState<CatalogModule[]>([]);
  const [combos, setCombos] = useState<CatalogCombo[]>([]);
  const [addons, setAddons] = useState<AddonRow[]>([]);
  const [cycle, setCycle] = useState<PlanCycle>("monthly");
  const [openMod, setOpenMod] = useState<string | null>(null);
  const [preAddons, setPreAddons] = useState<string[]>([]);
  const [openCombo, setOpenCombo] = useState<CatalogCombo | null>(null);
  const [comboHl, setComboHl] = useState<Record<string, string[]>>({});
  const [comboSum, setComboSum] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!combos.length) return;
    let alive = true;
    sb.from("dynamic_plans").select("id,modal_highlights,combo_summary").in("id", combos.map((c) => c.id)).then(({ data, error }: any) => {
      if (!alive || error || !data) return;
      setComboSum(Object.fromEntries((data as any[]).map((r) => [r.id, String(r.combo_summary ?? "").trim()])));
      setComboHl(Object.fromEntries((data as any[]).map((r) => [r.id, Array.isArray(r.modal_highlights) ? r.modal_highlights.map(String).filter(Boolean) : []])));
    });
    return () => { alive = false; };
  }, [combos]);
  const [badges, setBadges] = useState<Record<string, string | null>>({});

  useEffect(() => {
    let alive = true;
    sb.from("dynamic_plans")
      .select("price_monthly_cents,price_semiannual_cents,price_annual_cents")
      .eq("is_active", true)
      .gt("price_monthly_cents", 0)
      .then(({ data, error }: any) => {
        if (!alive || error || !data) return;
        const list = (data as any[]).map((r) => ({
          monthly: Number(r.price_monthly_cents) || 0,
          semiannual: Number(r.price_semiannual_cents) || 0,
          yearly: Number(r.price_annual_cents) || 0,
        }));
        setBadges({
          semiannual: maxCycleDiscountLabel(list, "semiannual"),
          yearly: maxCycleDiscountLabel(list, "yearly"),
        });
      });
    return () => { alive = false; };
  }, []);

  const [subByMod, setSubByMod] = useState<Record<string, { tier: string | null; status: string }>>({});
  const [subsLoadedForStore, setSubsLoadedForStore] = useState<string | null>(null);
  const [startingTrial, setStartingTrial] = useState(false);
  const [trialDocModal, setTrialDocModal] = useState<{ open: boolean; slug: string; allowCpf: boolean; days: number; err: string | null }>({ open: false, slug: 'gestor', allowCpf: true, days: 10, err: null });
  const requestedModule = (params.get("modulo") || "").trim().toLowerCase();
  const hasRequestedModuleInCatalog = requestedModule ? plans.some((p) => p.module_slug === requestedModule) : true;

  async function execTrialStart(slug: string, opts?: { doc: string; legalName: string; docMeta: TrialDocMeta }) {
    if (!storeId) { toast.error("Selecione uma loja para iniciar o teste."); return; }
    setStartingTrial(true);
    try {
      const res = await startModuleTrial(storeId, slug, opts);
      if (res.status === "started" || res.status === "already_active") {
        setTrialDocModal((p) => ({ ...p, open: false, err: null }));
        toast.success(`Teste grátis do ${slug === "gestor" ? "Gestor" : slug} ativado!`);
        navigate(slug === "gestor" ? "/dashboard/modules/gestor" : "/dashboard");
      } else if (res.reason === "doc_required" || res.reason === "cnpj_required") {
        setTrialDocModal({ open: true, slug, allowCpf: res.allow_cpf !== false, days: res.trial_days ?? trialDays, err: null });
      } else if (res.reason === "doc_invalid") {
        setTrialDocModal((p) => ({ ...p, open: true, err: TRIAL_DENIED_TEXT.doc_invalid }));
      } else if (res.reason === "store_url_required") {
        toast.warning("Para ativar o teste, preencha a URL da loja em Configurações > Loja.", {
          action: { label: "Abrir Configurações", onClick: () => navigate("/dashboard/settings") },
        });
      } else {
        setTrialDocModal((p) => ({ ...p, open: false, err: null }));
        toast.warning(TRIAL_DENIED_TEXT[res.reason ?? "trial_used"] || "Não foi possível iniciar o teste agora.");
      }
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível iniciar o teste agora.");
    } finally {
      setStartingTrial(false);
    }
  }

  async function handleStartModuleTrial(slug: string) {
    if (!storeId) { toast.error("Selecione uma loja para iniciar o teste."); return; }
    const st = await checkMyTrialDocStatus(storeId, slug);
    if (st && st.require_document && !st.has_valid_doc && !st.already_active && !st.store_used) {
      setTrialDocModal({ open: true, slug, allowCpf: st.allow_cpf, days: st.trial_days, err: null });
      return;
    }
    await execTrialStart(slug);
  }

  useEffect(() => {
    let alive = true;
    const timer = window.setTimeout(() => { if (alive) setLoading(false); }, 10000);
    Promise.all([
      getCatalogShowcase(),
      getCatalogModules(),
      getCatalogCombos(),
      sb.from("addons").select("id,name,description,price_monthly,scope,target_resource,upsell_headline").eq("is_active", true).order("price_monthly"),
    ]).then(([list, m, cb, ad]: any[]) => {
      if (!alive) return;
      setPlans(Array.isArray(list) ? list : []);
      setMods(Array.isArray(m) ? m : []);
      setCombos(Array.isArray(cb) ? cb : []);
      const rawAddons = (ad?.data || []) as any[];
      const filteredAddons = rawAddons.filter((r) => !/add_500|500.?v[ií]deos|29[,.]90|videos.?tste/i.test(String(r?.id||"")+String(r?.key||"")+String(r?.slug||"")+String(r?.name||"")));
      setAddons(filteredAddons.map((r) => ({ ...r, price_monthly: normalizeAddonMonthlyReais(r.price_monthly) })));
    }).catch(() => {
      if (!alive) return;
      setPlans([]);
    }).finally(() => {
      window.clearTimeout(timer);
      if (alive) setLoading(false);
    });
    return () => { alive = false; window.clearTimeout(timer); };
  }, []);

  useEffect(() => {
    if (!storeId) {
      setSubByMod({});
      setSubsLoadedForStore(null);
      return;
    }
    let alive = true;
    setSubsLoadedForStore(null);
    (async () => {
      try {
        const { data: subs } = await sb
          .from("subscriptions")
          .select("module_key, dynamic_plan_id, status")
          .eq("store_id", storeId)
          .eq("is_current", true)
          .in("status", ["active", "past_due", "lifetime", "trialing"]);
        if (!alive) return;
        const rows = (subs ?? []) as { module_key: string | null; dynamic_plan_id: string | null; status: string }[];
        const planIds = Array.from(new Set(rows.map((r) => r.dynamic_plan_id).filter(Boolean))) as string[];
        const tierMap = new Map<string, string>();
        if (planIds.length) {
          const { data: dps } = await sb.from("dynamic_plans").select("id, plan_tier").in("id", planIds);
          for (const d of (dps ?? []) as any[]) {
            if (d?.id && d?.plan_tier) tierMap.set(String(d.id), String(d.plan_tier).toLowerCase());
          }
        }
        if (!alive) return;
        const rank = (st: string) =>
          st === "active" || st === "lifetime" ? 0 : st === "past_due" ? 1 : st === "trialing" ? 2 : 3;
        const next: Record<string, { tier: string | null; status: string }> = {};
        for (const r of rows) {
          if (!r.module_key) continue;
          const prev = next[r.module_key];
          if (!prev || rank(r.status) < rank(prev.status)) {
            next[r.module_key] = {
              status: r.status,
              tier: r.dynamic_plan_id ? (tierMap.get(String(r.dynamic_plan_id)) ?? null) : null,
            };
          }
        }
        setSubByMod(next);
      } finally {
        if (alive) setSubsLoadedForStore(storeId);
      }
    })();
    return () => { alive = false; };
  }, [storeId]);

  const modBySlug = useMemo(() => new Map(mods.map((m) => [m.slug, m])), [mods]);
  const soon = useMemo(() => mods.filter((m) => m.status === "coming_soon"), [mods]);
  const byModule = useMemo(() => {
    const g = new Map<string, CatalogPlan[]>();
    plans.forEach((p) => g.set(p.module_slug, [...(g.get(p.module_slug) ?? []), p]));
    return Array.from(g.entries());
  }, [plans]);
  const shownAddons = useMemo(
    () => addons.filter((a) => a.scope === "global" || byModule.some(([s]) => s === a.scope)),
    [addons, byModule]
  );

  // /dashboard/planos?modulo=slug abre direto o modal do modulo
  useEffect(() => {
    const m = params.get("modulo");
    
if (!loading && m && byModule.some(([s]) => s === m)) setOpenMod(m);
  }, [loading, params, byModule]);

  function handleCombo(c: CatalogCombo) {
    setOpenCombo(c);
  }

  function handleAddon(a: AddonRow) {
    const slug = a.scope !== "global" && byModule.some(([s]) => s === a.scope)
      ? a.scope
      : byModule.find(([s]) => s === "vidlytics")?.[0] ?? byModule[0]?.[0];
    if (!slug) { toast.warning("Nenhum módulo disponível para este add-on."); return; }
    setPreAddons([a.id]);
    setOpenMod(slug);
  }

  function closeModal() { setOpenMod(null); setPreAddons([]); }

  if (loading) {
    return (
      <DashboardLayout>
        <div className="flex min-h-[60vh] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-[color:var(--sll-b-brand)]" />
        </div>
      </DashboardLayout>
    );
  }

  const openPlans = openMod ? byModule.find(([s]) => s === openMod)?.[1] : undefined;
  const openInfo = openMod ? modBySlug.get(openMod) : undefined;

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-6xl space-y-12 pb-20">
        <button
          type="button"
          onClick={() => navigate("/dashboard/assinaturas")}
          className="inline-flex cursor-pointer items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-500 transition-colors hover:text-[color:var(--sll-b-brand)]"
        >
          <ArrowLeft size={16} /> Voltar para Minhas Assinaturas
        </button>

        {/* 1. Topo */}
        <header className="space-y-4 text-center">
          <h1 className="text-3xl font-black tracking-tight text-slate-900 sm:text-4xl">Planos e preços do SLL Hub</h1>
          <p className="text-sm font-medium text-slate-500">Comece com {trialDays} dias grátis, sem cartão. Cancele quando quiser.</p>
          <div className="flex justify-center pt-1">
            <div className="inline-flex flex-wrap items-center justify-center gap-1 rounded-2xl border border-slate-200/50 bg-slate-100 p-1">
              {CYCLES.filter((c) => c.key === "monthly" || Boolean(badges && badges[c.key])).map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setCycle(c.key)}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-xs font-black transition-all",
                    cycle === c.key ? "bg-white text-[color:var(--sll-b-brand)] shadow-sm" : "text-slate-400 hover:text-slate-600"
                  )}
                >
                  {c.label}
                  {badges[c.key] && (
                    <span className="rounded-full bg-emerald-500 px-2 py-0.5 text-[9px] font-black uppercase tracking-wide text-white">{badges[c.key]}</span>
                  )}
                </button>
              ))}
            </div>
          </div>
        </header>

        {plans.length === 0 && combos.length === 0 && (
          <p className="pt-6 text-center text-sm text-slate-500">Nenhum plano público disponível no momento. Verifique no Admin Master → Módulos se o módulo está ativo e à venda.</p>
        )}

        {requestedModule && !hasRequestedModuleInCatalog && (
          <section className="mx-auto max-w-4xl rounded-2xl border border-[color:var(--sll-b-brand-border)] bg-white p-6 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <span className="inline-block rounded-full bg-[color:var(--sll-b-brand-soft)] px-3 py-0.5 text-[11px] font-black uppercase text-[color:var(--sll-b-brand)]">
                  Módulo: {requestedModule}
                </span>
                <h2 className="text-xl font-black text-slate-900">
                  {requestedModule === "gestor" ? "Gestor (ERP, Estoque, Pedidos e PDV)" : `Módulo ${requestedModule}`}
                </h2>
                <p className="text-sm text-slate-500">
                  Teste grátis de {trialDays} dias sem cartão. Se faltar a URL da loja, abrimos o atalho para preencher.
                </p>
              </div>
              <button
                type="button"
                disabled={startingTrial}
                onClick={() => handleStartModuleTrial(requestedModule)}
                className="cursor-pointer rounded-xl bg-[color:var(--sll-b-brand)] px-5 py-3 text-xs font-black uppercase tracking-wider text-white hover:bg-[color:var(--sll-b-brand-hover)] disabled:opacity-60"
              >
                {startingTrial ? "Ativando..." : `Testar grátis (${trialDays} dias)`}
              </button>
            </div>
          </section>
        )}
        {/* 2. Combos */}
        {combos.length > 0 && <ComboCards combos={combos} cycle={cycle} onSelect={handleCombo} highlights={comboHl} summaries={comboSum} />}

        {/* 3. Modulos avulsos */}
        <ModuleCards byModule={byModule} mods={mods} cycle={cycle} onOpen={(s) => { setPreAddons([]); setOpenMod(s); }} />

        {/* 4. Add-ons */}
        {shownAddons.length > 0 && (
          <section className="mx-auto max-w-6xl space-y-5">
            <div className="space-y-1 text-center">
              <span className="inline-block rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-black uppercase tracking-wider text-emerald-700">{"Expans\u00e3o & Limites extras"}</span>
              <h2 className="text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">Turbine sua conta com Add-ons</h2>
              <p className="text-sm font-medium text-slate-500">Mais capacidade sem trocar de plano. Adicione a qualquer momento.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {shownAddons.map((a) => {
                const Icon = addonIcon(a);
                return (
                  <div key={a.id} className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
                    <span className="flex h-11 w-11 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-600">
                      <Icon size={22} />
                    </span>
                    <h3 className="text-base font-black text-slate-900">{a.upsell_headline || a.name}</h3>
                    {a.description && <p className="text-xs font-medium leading-relaxed text-slate-500">{a.description}</p>}
                    <p className="mt-auto pt-2 text-slate-900">
                      <span className="text-2xl font-black tracking-tight">{brl(Math.round(a.price_monthly * 100))}</span>
                      <span className="ml-1 text-xs font-bold text-slate-400">/ mês</span>
                    </p>
                    <button
                      type="button"
                      onClick={() => handleAddon(a)}
                      className="cursor-pointer rounded-full bg-emerald-600 py-2.5 text-xs font-black uppercase tracking-wider text-white shadow-md shadow-emerald-600/20 transition-colors hover:bg-emerald-700"
                    >
                      Adicionar ao plano
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {soon.length > 0 && (
          <div className="mx-auto max-w-6xl space-y-3">
            <h2 className="text-center text-xs font-black uppercase tracking-wider text-slate-400">Em breve</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {soon.map((m) => (
                <div key={m.slug} className="flex items-center justify-between gap-3 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4">
                  <p className="truncate text-sm font-black uppercase text-slate-700">{m.name}</p>
                  <span className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10px] font-black uppercase text-amber-700">Em breve</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 5. FAQ */}
        <PlanosFaq />

        {openCombo && (
          <ComboPlanoModal
            key={openCombo.id}
            combo={openCombo}
            initialCycle={cycle}
            highlights={comboHl[openCombo.id] ?? []}
            summary={comboSum[openCombo.id] ?? ""}
            onClose={() => setOpenCombo(null)}
          />
        )}

        {openMod && openPlans && (
          storeId && subsLoadedForStore !== storeId ? (
            <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 p-4">
              <div className="flex items-center gap-2 rounded-2xl bg-[color:var(--sll-surface)] px-5 py-4 text-sm font-semibold text-[color:var(--sll-text)] shadow-xl">
                <Loader2 className="h-4 w-4 animate-spin text-[color:var(--sll-b-brand)]" />
                Carregando...
              </div>
            </div>
          ) : (
            <ModuloPlanoModal
              key={`${openMod}-${preAddons.join(",")}-${subByMod[openMod]?.status ?? "none"}-${subByMod[openMod]?.tier ?? "none"}`}
              slug={openMod}
              name={openInfo?.name || openMod}
              logoUrl={openInfo?.logo_url ?? null}
              plans={openPlans}
              initialCycle={cycle}
              initialAddons={preAddons}
              currentTier={subByMod[openMod] && subByMod[openMod].status !== "trialing" ? subByMod[openMod].tier : null}
              trialTier={subByMod[openMod] && subByMod[openMod].status === "trialing" ? subByMod[openMod].tier : null}
              onClose={closeModal}
            />
          )
        )}
      </div>
      <TrialDocModal
        open={trialDocModal.open}
        allowCpf={trialDocModal.allowCpf}
        trialDays={trialDocModal.days}
        busy={startingTrial}
        errorText={trialDocModal.err}
        onClose={() => setTrialDocModal((p) => ({ ...p, open: false, err: null }))}
        onConfirm={(payload) => void execTrialStart(trialDocModal.slug, payload)}
      />
    </DashboardLayout>
  );
}





