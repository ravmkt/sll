import { useEffect, useRef, useState } from 'react';
import { Download, FileSpreadsheet, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useLoja } from '@/contexts/LojaContext';

type GestorPlanItem = {
  id: string;
  tier: string;
  name: string;
  monthly: number;
  annual: number;
  is_recommended: boolean;
};

export default function ReativarContaPage() {
  const { storeId } = useLoja() as { storeId: string | null };
  const loggingOutRef = useRef(false);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const plansRef = useRef<GestorPlanItem[]>([]);

  const [loggingOut, setLoggingOut] = useState(false);
  const [exportingScope, setExportingScope] = useState<'operational_data' | 'fiscal_archive' | null>(null);
  const [retentionDaysLeft, setRetentionDaysLeft] = useState<number>(90);
  const [retentionTotalDays, setRetentionTotalDays] = useState<number>(90);
  const [fiscalYears, setFiscalYears] = useState<number>(5);
  const [storeName, setStoreName] = useState<string>('');
  const [expiresAtIso, setExpiresAtIso] = useState<string>('');
  const [accessToken, setAccessToken] = useState<string>('');
  const [gestorPlansPayload, setGestorPlansPayload] = useState<GestorPlanItem[]>([]);

  const postPlansToIframe = () => {
    const win = iframeRef.current?.contentWindow;
    const plans = plansRef.current;
    if (!win || !plans.length) return;
    win.postMessage({ type: 'SLL_REACTIVATE_SYNC_PLANS', payload: { plans } }, '*');
  };

  useEffect(() => {
    plansRef.current = gestorPlansPayload;
    postPlansToIframe();
  }, [gestorPlansPayload]);

  // Busca planos reais do Gestor independente de storeId
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { data } = await (supabase as any)
          .from('dynamic_plans')
          .select('id, plan_tier, plan_name, price_monthly_cents, price_annual_cents, is_recommended, sort_order')
          .eq('module_slug', 'gestor')
          .eq('is_combo', false)
          .eq('is_active', true)
          .gt('price_monthly_cents', 0)
          .order('sort_order', { ascending: true });
        if (!alive || !Array.isArray(data) || !data.length) return;
        setGestorPlansPayload(
          data.map((p: any) => ({
            id: String(p.id),
            tier: String(p.plan_tier || 'starter').toLowerCase(),
            name: String(p.plan_name || 'Gestor'),
            monthly: Number(p.price_monthly_cents || 0) / 100,
            annual: Number(p.price_annual_cents || 0) / 100,
            is_recommended: Boolean(p.is_recommended),
          }))
        );
      } catch {}
    })();
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (alive) setAccessToken(data?.session?.access_token ?? '');
    });
    if (!storeId) return;
    (async () => {
      try {
        const [retRes, rulesRes, stRes] = await Promise.all([
          (supabase as any).from('store_retention_state').select('retention_expires_at, days_remaining').eq('store_id', storeId).maybeSingle(),
          (supabase as any).rpc('get_gestor_rules'),
          (supabase as any).from('stores').select('name').eq('id', storeId).maybeSingle(),
        ]);
        if (!alive) return;
        if (stRes?.data?.name) setStoreName(String(stRes.data.name));
        const ruleDays = Number(rulesRes?.data?.retention?.operational_days);
        const baseDays = Number.isFinite(ruleDays) && ruleDays > 0 ? ruleDays : 90;
        setRetentionTotalDays(baseDays);
        const ruleFiscal = Number(rulesRes?.data?.retention?.fiscal_archive_years);
        if (Number.isFinite(ruleFiscal) && ruleFiscal >= 5) setFiscalYears(ruleFiscal);
        const data = retRes?.data;
        if (!alive || !data) return;
        if (typeof data.days_remaining === 'number') {
          setRetentionDaysLeft(Math.max(0, data.days_remaining));
        } else if (data.retention_expires_at) {
          setExpiresAtIso(String(data.retention_expires_at));
          const diff = Math.ceil((Date.parse(data.retention_expires_at) - Date.now()) / 86400000);
          setRetentionDaysLeft(Math.max(0, Math.min(baseDays, diff)));
        } else {
          setRetentionDaysLeft(baseDays);
        }
      } catch { /* fallback 90 dias */ }
    })();
    return () => { alive = false; };
  }, [storeId]);

  const resolveEffectiveStoreId = async (): Promise<string | null> => {
    if (storeId) return storeId;
    try {
      const qsId = new URLSearchParams(window.location.search).get('store_id');
      if (qsId) return qsId;
    } catch {}
    try {
      const { data: authData } = await supabase.auth.getUser();
      const uid = authData?.user?.id;
      if (!uid) return null;
      const { data: owned } = await (supabase as any)
        .from('stores')
        .select('id')
        .eq('owner_user_id', uid)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (owned?.id) return String(owned.id);
      const { data: member } = await (supabase as any)
        .from('store_members')
        .select('store_id')
        .eq('user_id', uid)
        .limit(1)
        .maybeSingle();
      return member?.store_id ? String(member.store_id) : null;
    } catch {
      return null;
    }
  };

  const handleDownload = async (scope: 'operational_data' | 'fiscal_archive') => {
    const targetStoreId = await resolveEffectiveStoreId();
    if (!targetStoreId) {
      toast.error('Loja não identificada para exportação.');
      return;
    }
    setExportingScope(scope);
    try {
      const { data, error } = await supabase.functions.invoke('export-store-retention', {
        body: { store_id: targetStoreId, scope },
      });
      if (error || data?.error) throw new Error(data?.error || error?.message || 'Falha ao exportar.');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = scope === 'fiscal_archive' ? `arquivo-fiscal-5anos-${targetStoreId}.json` : `meus-dados-90d-${targetStoreId}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(scope === 'fiscal_archive' ? 'Arquivo fiscal/cobrança baixado sem assinatura.' : 'Dados da loja baixados sem custo.');
    } catch (e: any) {
      toast.error(e?.message || 'Não foi possível baixar os dados.');
    } finally {
      setExportingScope(null);
    }
  };

  const handleLogout = async () => {
    if (loggingOutRef.current) return;
    loggingOutRef.current = true;
    setLoggingOut(true);

    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      try { await supabase.auth.signOut(); } catch {}
    }

    try {
      Object.keys(localStorage).forEach((k) => {
        if (k.startsWith('sb-') || k.includes('supabase')) localStorage.removeItem(k);
      });
      sessionStorage.clear();
      localStorage.removeItem('sll_saved_login');
      localStorage.removeItem('sll_login_creds');
    } catch {}
    window.location.replace('/auth?switch=1');
  };

  useEffect(() => {
    const onMessage = async (event: MessageEvent) => {
      const t = event?.data?.type;
      if (t === 'SLL_REACTIVATE_READY') {
        postPlansToIframe();
      } else if (t === 'SLL_REACTIVATE_LOGOUT') {
        await handleLogout();
      } else if (t === 'SLL_REACTIVATE_CHECKOUT' || t === 'SLL_REACTIVATE_GO_PAYMENT') {
        const p = event?.data?.payload || {};
        const tier = String(p.tier || 'starter').toLowerCase();
        const matched = plansRef.current.find((x) => x.id === p.planId || x.tier === tier);
        const qs = new URLSearchParams();
        qs.set('plan', matched?.id || String(p.planId || tier));
        qs.set('tier', matched?.tier || tier);
        qs.set('cycle', String(p.cycle || 'monthly'));
        qs.set('module', 'gestor');
        qs.set('reactivate', '1');
        window.top?.location.assign('/dashboard/checkout?' + qs.toString());
      } else if (t === 'SLL_REACTIVATE_EXPORT_DATA') {
        const scope = event?.data?.payload?.includeXml ? 'fiscal_archive' : 'operational_data';
        await handleDownload(scope);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  return (
    <div className="fixed inset-0 flex h-screen w-screen flex-col bg-[color:var(--sll-b-bg-50)]">
      <style>{"/* SLL_HIDE_TRIAL_BANNER_REACTIVATE */ [data-trial-banner], .trial-banner, .top-trial-banner, [class*='trial-banner'] { display: none !important; }"}</style>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2 text-xs text-slate-700">
        <span>
          Retenção operacional: <strong>{retentionDaysLeft} dia(s) restantes</strong> de {retentionTotalDays} para reativar · XML e cobrança guardados por <strong>{fiscalYears} anos</strong>.
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button" disabled={exportingScope !== null} onClick={() => void handleDownload('operational_data')}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            {exportingScope === 'operational_data' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            Baixar meus dados
          </button>
          <button
            type="button" disabled={exportingScope !== null} onClick={() => void handleDownload('fiscal_archive')}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[color:var(--sll-b-brand)] px-3 py-1.5 font-bold text-white hover:bg-[color:var(--sll-b-brand-hover)] disabled:opacity-50"
          >
            {exportingScope === 'fiscal_archive' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileSpreadsheet className="h-3.5 w-3.5" />}
            XML e cobrança ({fiscalYears} anos)
          </button>
        </div>
      </div>

      <iframe
        ref={iframeRef}
        onLoad={postPlansToIframe}
        src={`/reativar-conta.html?store_id=${encodeURIComponent(storeId || '')}&store_name=${encodeURIComponent(storeName)}&days_left=${retentionDaysLeft}&retention_days=${retentionTotalDays}&fiscal_years=${fiscalYears}${expiresAtIso ? `&expires_at=${encodeURIComponent(expiresAtIso)}` : ''}${accessToken ? `&token=${encodeURIComponent(accessToken)}` : ''}`}
        title="Reativar conta — Gestor SLL Hub"
        className={
          loggingOut
            ? 'h-full w-full flex-1 border-0 bg-[color:var(--sll-b-bg-50)] opacity-0 transition-none'
            : 'h-full w-full flex-1 border-0 bg-[color:var(--sll-b-bg-50)]'
        }
      />
      {loggingOut && <div aria-hidden="true" className="fixed inset-0 z-[9999] bg-[color:var(--sll-b-bg-50)]" />}
    </div>
  );
}
