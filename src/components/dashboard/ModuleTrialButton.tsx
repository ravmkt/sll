import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useLoja } from '@/contexts/LojaContext';
import { checkMyTrialDocStatus, startModuleTrial, TRIAL_DENIED_TEXT, type TrialDocMeta } from '@/services/subscriptions/startModuleTrial';
import TrialDocModal from '@/components/trial/TrialDocModal';
import SubscribeModalButton from '@/components/dashboard/SubscribeModalButton';

export default function ModuleTrialButton({ slug, route }: { slug: string; route?: string }) {
  const navigate = useNavigate();
  const { storeId } = useLoja();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [used, setUsed] = useState(false);
  const [docModal, setDocModal] = useState<{ open: boolean; allowCpf: boolean; days: number; err: string | null }>({ open: false, allowCpf: true, days: 10, err: null });

  useEffect(() => {
    if (!storeId) return;
    let alive = true;
    const db = supabase as any;
    Promise.all([
      db.from('trial_registry').select('*').eq('store_id', storeId),
      db.from('subscriptions').select('module_key,status').eq('store_id', storeId).eq('module_key', slug).neq('status', 'incomplete'),
    ]).then(([reg, subs]: any[]) => {
      if (!alive) return;
      const inReg = (reg?.data ?? []).some((r: any) => Object.values(r).includes(slug));
      const inSubs = (subs?.data ?? []).length > 0;
      if (inReg || inSubs) setUsed(true);
    });
    return () => { alive = false; };
  }, [storeId, slug]);

  const goPlans = () => navigate(`/dashboard/planos?modulo=${slug}`);

  const execStart = async (opts?: { doc: string; legalName: string; docMeta: TrialDocMeta }) => {
    if (!storeId || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await startModuleTrial(storeId, slug, opts);
      if (r.status === 'denied') {
        if (r.reason === 'doc_required' || r.reason === 'cnpj_required') {
          setDocModal({ open: true, allowCpf: r.allow_cpf !== false, days: r.trial_days ?? 10, err: null });
          return;
        }
        if (r.reason === 'doc_invalid') {
          setDocModal((p) => ({ ...p, open: true, err: TRIAL_DENIED_TEXT.doc_invalid }));
          return;
        }
        if (r.reason === 'store_url_required') {
          setMsg(TRIAL_DENIED_TEXT.store_url_required);
          return;
        }
        setDocModal((p) => ({ ...p, open: false, err: null }));
        setUsed(true);
        setMsg(TRIAL_DENIED_TEXT[r.reason ?? 'trial_used']);
        return;
      }
      setDocModal((p) => ({ ...p, open: false, err: null }));
      window.location.assign(route || '/dashboard');
    } catch (err: any) {
      const detail = err?.message || err?.error_description || err?.details || '';
      setMsg(detail ? `Não foi possível iniciar o teste: ${detail}` : 'Não foi possível iniciar o teste. Tente novamente.');
    } finally {
      setBusy(false);
    }
  };

  const start = async () => {
    if (!storeId || busy) return;
    const st = await checkMyTrialDocStatus(storeId, slug);
    if (st && st.require_document && !st.has_valid_doc && !st.already_active && !st.store_used) {
      setDocModal({ open: true, allowCpf: st.allow_cpf, days: st.trial_days, err: null });
      return;
    }
    await execStart();
  };

  if (used) {
    return (
      <div className="flex flex-col gap-2">
        <div className="rounded-2xl border border-[color:color-mix(in_srgb,var(--sll-b-brand)_30%,transparent)] bg-gradient-to-b from-sky-50 to-white p-4 text-center">
          <p className="text-sm font-black text-slate-900">Volte a usar e impulsione suas vendas!</p>
          <p className="mt-1 text-xs font-semibold text-slate-600">Seu teste grátis já foi utilizado. Assine para ter este módulo de volta na sua loja.</p>
        </div>
        <SubscribeModalButton slug={slug} className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#fd8539] px-4 py-2.5 text-xs font-black uppercase tracking-wide text-white hover:bg-[#e07128]">
          Assinar <ArrowRight className="h-3.5 w-3.5" />
        </SubscribeModalButton>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={start}
        disabled={busy || !storeId}
        className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[color:var(--sll-b-brand)] px-4 py-2.5 text-xs font-bold text-white hover:bg-[color:var(--sll-b-brand-hover)] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {busy ? (
          <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Iniciando teste...</>
        ) : (
          <>Testar grátis <ArrowRight className="h-3.5 w-3.5" /></>
        )}
      </button>
      {msg && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">{msg}</p>}
      <button
        type="button"
        onClick={goPlans}
        className="cursor-pointer text-center text-xs font-bold text-slate-500 hover:text-[color:var(--sll-b-brand)] hover:underline"
      >
        Ver planos
      </button>
      <TrialDocModal
        open={docModal.open}
        allowCpf={docModal.allowCpf}
        trialDays={docModal.days}
        busy={busy}
        errorText={docModal.err}
        onClose={() => setDocModal((p) => ({ ...p, open: false, err: null }))}
        onConfirm={(payload) => void execStart(payload)}
      />
    </div>
  );
}
