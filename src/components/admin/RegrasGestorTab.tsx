import { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCircle2, Loader2, Play, RefreshCw, Save, ShieldCheck, Unlock } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { invalidateTrialDays } from '@/hooks/useTrialDays';
import { invalidateGestorSalesSourceCache } from '@/hooks/useGestorSalesSource';
import RegrasGestorPagamentoCard from '@/components/admin/RegrasGestorPagamentoCard';
import RegrasGestorCicloCard from '@/components/admin/RegrasGestorCicloCard';

const sb: any = supabase;

type TrialRules = {
  days: number;
  require_card: boolean;
  one_per_doc_and_store: boolean;
  require_document: boolean;
  allow_cpf: boolean;
  notify_enabled: boolean;
  notify_day_0: boolean;
  notify_mid_day: number;
  notify_before_end_hours: number;
  notify_morning_hour_brt: number;
  notify_channels: string[];
  wa_fallback_to_email: boolean;
  charge_only_after_trial_end: boolean;
};

type ActiveTrialRow = {
  subscription_id: string;
  store_id: string;
  store_name: string;
  status: string;
  started_at: string;
  ends_at: string;
  payment_scheduled: boolean;
  has_doc: boolean;
  doc_len: number;
  has_email: boolean;
  has_whatsapp: boolean;
};

type NotifRow = {
  id: string;
  store_name: string | null;
  milestone: string;
  channel: string;
  recipient: string;
  status: string;
  error: string | null;
  sent_at: string | null;
  created_at: string;
};

const DEFAULT_TRIAL: TrialRules = {
  days: 10,
  require_card: false,
  one_per_doc_and_store: true,
  require_document: true,
  allow_cpf: true,
  notify_enabled: true,
  notify_day_0: true,
  notify_mid_day: 7,
  notify_before_end_hours: 24,
  notify_morning_hour_brt: 9,
  notify_channels: ['email', 'whatsapp'],
  wa_fallback_to_email: true,
  charge_only_after_trial_end: true,
};

const MILESTONE_LABEL: Record<string, string> = {
  day_0: 'Dia 0 (Início)',
  day_7: 'Dia 7 (Reta final)',
  before_end_24h: 'Fim (-24h / Dia 9 manhã)',
};

const STATUS_BADGE: Record<string, string> = {
  sent: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  failed: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  skipped: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  sending: 'bg-slate-700 text-slate-200 border-slate-600',
};

const fmtDt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—';

export default function RegrasGestorTab() {
  const [rules, setRules] = useState<TrialRules>(DEFAULT_TRIAL);
  const [trials, setTrials] = useState<ActiveTrialRow[]>([]);
  const [logs, setLogs] = useState<NotifRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [runningNotify, setRunningNotify] = useState(false);
  const [releaseDoc, setReleaseDoc] = useState('');
  const [releasing, setReleasing] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [rRes, tRes, lRes] = await Promise.all([
        sb.rpc('get_gestor_rules'),
        sb.rpc('admin_list_gestor_trials', { p_limit: 50 }),
        sb.rpc('admin_list_trial_notifications', { p_limit: 60 }),
      ]);
      if (rRes.data?.trial) {
        setRules({ ...DEFAULT_TRIAL, ...rRes.data.trial });
      }
      if (Array.isArray(tRes.data)) setTrials(tRes.data);
      if (Array.isArray(lRes.data)) setLogs(lRes.data);
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao carregar Regras do Gestor.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const toggleChannel = (ch: 'email' | 'whatsapp') => {
    setRules((prev) => {
      const has = prev.notify_channels.includes(ch);
      const next = has ? prev.notify_channels.filter((x) => x !== ch) : [...prev.notify_channels, ch];
      return { ...prev, notify_channels: next.length ? next : ['email'] };
    });
  };

  const saveRules = async () => {
    setSaving(true);
    try {
      const { error } = await sb.rpc('admin_set_gestor_trial_rules', { p_patch: rules });
      if (error) throw new Error(error.message);
      invalidateTrialDays();
      invalidateGestorSalesSourceCache();
      toast.success('Regras de trial do Gestor salvas sem deploy.');
      await loadAll();
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao salvar regras.');
    } finally {
      setSaving(false);
    }
  };

  const runNotifySweep = async (dryRun: boolean) => {
    setRunningNotify(true);
    try {
      const { data, error } = await supabase.functions.invoke('send-trial-notifications', {
        body: { dry_run: dryRun },
      });
      if (error) throw new Error(error.message);
      toast.success(
        dryRun
          ? `Simulação concluída: ${data?.processed ?? 0} aviso(s) elegível(is). WhatsApp Master: ${data?.wa_master_ready ? 'ativo' : 'não configurado (fallback e-mail)'}.`
          : `Execução concluída: ${data?.processed ?? 0} aviso(s) processado(s).`,
      );
      if (!dryRun) await loadAll();
    } catch (e: any) {
      toast.error(e?.message || 'Falha ao executar send-trial-notifications.');
    } finally {
      setRunningNotify(false);
    }
  };

  const releaseByDoc = async () => {
    const clean = releaseDoc.replace(/\D/g, '');
    if (![11, 14].includes(clean.length)) {
      toast.error('Informe um CPF (11 dígitos) ou CNPJ (14 dígitos).');
      return;
    }
    setReleasing(true);
    try {
      const { data, error } = await sb.rpc('admin_release_trial', {
        p_module: 'gestor',
        p_domain: null,
        p_store_doc: clean,
        p_platform_store: null,
      });
      if (error) throw new Error(error.message);
      toast.success(`Trava liberada: ${data ?? 0} registro(s) removido(s) de trial_registry.`);
      setReleaseDoc('');
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao liberar documento.');
    } finally {
      setReleasing(false);
    }
  };

  const releaseStore = async (storeId: string, name: string) => {
    if (!window.confirm(`Liberar o histórico de trial do Gestor para "${name}"?`)) return;
    try {
      const { data, error } = await sb.rpc('admin_release_trial_by_store', { p_module: 'gestor', p_store_id: storeId });
      if (error) throw new Error(error.message);
      toast.success(`${data ?? 0} registro(s) removido(s) para ${name}.`);
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao liberar loja.');
    }
  };

  const cardCls = 'rounded-2xl border border-slate-800 bg-slate-900/90 p-5 text-slate-100';
  const inpCls = 'rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-[color:var(--sll-b-brand)]';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-black text-white">
            <ShieldCheck className="h-6 w-6 text-[color:var(--sll-b-brand)]" />
            Regras do Gestor
          </h1>
          <p className="mt-0.5 text-sm text-slate-400">
            Fonte única das regras aprovadas em 27/12/2026 — Itens 1 (Trial) e 2 (Pagamento).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadAll()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs font-bold text-slate-200 hover:border-[color:var(--sll-b-brand)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
          <button
            type="button"
            disabled={saving || loading}
            onClick={() => void saveRules()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[color:var(--sll-b-brand)] px-4 py-2 text-xs font-bold text-white hover:bg-[color:var(--sll-b-brand-hover)] disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Salvar regras
          </button>
        </div>
      </div>

      {loading ? (
        <div className={`${cardCls} flex items-center gap-2 text-sm text-slate-400`}>
          <Loader2 className="h-4 w-4 animate-spin text-[color:var(--sll-b-brand)]" /> Carregando...
        </div>
      ) : (
        <>
          <section className={`${cardCls} space-y-4`}>
            <div className="border-b border-slate-800 pb-3">
              <h2 className="text-base font-bold text-white">1. Trial (Teste Grátis sem cartão)</h2>
              <p className="text-xs text-slate-400">
                Os dias definidos aqui sincronizam automaticamente com trial_settings, Planos, Landpage e Checkout.
              </p>
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              <label className="space-y-1.5 text-xs">
                <span className="block font-bold text-slate-300">Duração do trial (dias)</span>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={rules.days}
                  onChange={(e) => setRules((p) => ({ ...p, days: Math.max(1, Number(e.target.value) || 10) }))}
                  className={`${inpCls} w-28`}
                />
              </label>

              <label className="space-y-1.5 text-xs">
                <span className="block font-bold text-slate-300">Aviso intermediário (dia)</span>
                <input
                  type="number"
                  min={0}
                  max={Math.max(1, rules.days - 1)}
                  value={rules.notify_mid_day}
                  onChange={(e) => setRules((p) => ({ ...p, notify_mid_day: Math.max(0, Number(e.target.value) || 0) }))}
                  className={`${inpCls} w-28`}
                />
              </label>

              <label className="space-y-1.5 text-xs">
                <span className="block font-bold text-slate-300">Aviso final (horas antes)</span>
                <input
                  type="number"
                  min={1}
                  max={72}
                  value={rules.notify_before_end_hours}
                  onChange={(e) => setRules((p) => ({ ...p, notify_before_end_hours: Math.max(1, Number(e.target.value) || 24) }))}
                  className={`${inpCls} w-28`}
                />
              </label>

              <label className="space-y-1.5 text-xs">
                <span className="block font-bold text-slate-300">Hora da manhã (BRT, 0–23)</span>
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={rules.notify_morning_hour_brt}
                  onChange={(e) => setRules((p) => ({ ...p, notify_morning_hour_brt: Math.max(0, Math.min(23, Number(e.target.value) || 0)) }))}
                  className={`${inpCls} w-28`}
                />
              </label>

              <div className="space-y-1.5 text-xs md:col-span-2">
                <span className="block font-bold text-slate-300">Canais de aviso</span>
                <div className="flex flex-wrap gap-3 pt-1">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-slate-200">
                    <input type="checkbox" checked={rules.notify_channels.includes('email')} onChange={() => toggleChannel('email')} />
                    E-mail (Resend)
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-slate-200">
                    <input type="checkbox" checked={rules.notify_channels.includes('whatsapp')} onChange={() => toggleChannel('whatsapp')} />
                    WhatsApp (instância master; fallback e-mail)
                  </label>
                </div>
              </div>
            </div>

            <div className="grid gap-3 border-t border-slate-800 pt-4 text-xs md:grid-cols-2">
              {([
                ['one_per_doc_and_store', 'Trava: 1 trial por CNPJ/CPF e por loja'],
                ['require_document', 'Exigir CNPJ/CPF antes de ativar o trial'],
                ['allow_cpf', 'Aceitar CPF na mesma trava (além de CNPJ)'],
                ['charge_only_after_trial_end', 'Assinou no trial: cobrar só no fim sem perder dias'],
                ['notify_enabled', 'Avisos automáticos ativos'],
                ['notify_day_0', 'Enviar aviso no dia 0 (início do teste)'],
                ['wa_fallback_to_email', 'Fallback automático para e-mail se WhatsApp falhar/não estiver ativo'],
              ] as const).map(([key, label]) => (
                <label key={key} className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5 text-slate-200">
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(rules[key])}
                    onChange={(e) => setRules((p) => ({ ...p, [key]: e.target.checked }))}
                  />
                </label>
              ))}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-emerald-200">
                <span className="inline-flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="h-4 w-4" /> Sem cartão para iniciar o trial
                </span>
                <span className="font-bold">Fixo</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-4">
              <button
                type="button"
                disabled={runningNotify}
                onClick={() => void runNotifySweep(true)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs font-bold text-slate-200 hover:border-[color:var(--sll-b-brand)] disabled:opacity-50"
              >
                <Bell className="h-3.5 w-3.5" /> Simular avisos (dry-run)
              </button>
              <button
                type="button"
                disabled={runningNotify}
                onClick={() => void runNotifySweep(false)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[color:var(--sll-b-brand-soft)] px-3 py-2 text-xs font-bold text-[color:var(--sll-b-brand)] hover:opacity-90 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" /> Disparar elegíveis agora
              </button>
            </div>
          </section>

          <RegrasGestorPagamentoCard />

          <RegrasGestorCicloCard />

          <section className={`${cardCls} space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-white">Trials ativos do Gestor ({trials.length})</h2>
                <p className="text-xs text-slate-400">Mostra se o documento já está salvo e se há cobrança agendada no Asaas.</p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  value={releaseDoc}
                  onChange={(e) => setReleaseDoc(e.target.value)}
                  placeholder="Liberar CPF/CNPJ..."
                  className={`${inpCls} w-44 text-xs`}
                />
                <button
                  type="button"
                  disabled={releasing}
                  onClick={() => void releaseByDoc()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs font-bold text-slate-200 hover:border-[color:var(--sll-b-brand)] disabled:opacity-50"
                >
                  <Unlock className="h-3.5 w-3.5" /> Liberar
                </button>
              </div>
            </div>

            {trials.length === 0 ? (
              <p className="text-xs text-slate-400">Nenhuma loja em teste do Gestor agora.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-2 pr-3">Loja</th>
                      <th className="px-2 py-2">Início</th>
                      <th className="px-2 py-2">Fim</th>
                      <th className="px-2 py-2">Doc</th>
                      <th className="px-2 py-2">Canais</th>
                      <th className="px-2 py-2">Cobrança</th>
                      <th className="py-2 pl-2 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {trials.map((t) => (
                      <tr key={t.subscription_id}>
                        <td className="py-2.5 pr-3 font-semibold text-white">{t.store_name}</td>
                        <td className="px-2 py-2.5 text-slate-300">{fmtDt(t.started_at)}</td>
                        <td className="px-2 py-2.5 text-slate-300">{fmtDt(t.ends_at)}</td>
                        <td className="px-2 py-2.5">{t.has_doc ? (t.doc_len === 14 ? 'CNPJ' : 'CPF') : 'Ausente'}</td>
                        <td className="px-2 py-2.5 text-slate-300">{[t.has_email ? 'E-mail' : null, t.has_whatsapp ? 'WA' : null].filter(Boolean).join(' + ') || '—'}</td>
                        <td className="px-2 py-2.5">{t.payment_scheduled ? 'Agendada no fim' : 'Sem cartão'}</td>
                        <td className="py-2.5 pl-2 text-right">
                          <button type="button" onClick={() => void releaseStore(t.store_id, t.store_name)} className="cursor-pointer text-xs font-bold text-[color:var(--sll-b-brand)] hover:underline">
                            Liberar trava
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className={`${cardCls} space-y-3`}>
            <h2 className="text-base font-bold text-white">Histórico de avisos do trial ({logs.length})</h2>
            {logs.length === 0 ? (
              <p className="text-xs text-slate-400">Nenhum aviso disparado ainda.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-2 pr-3">Data</th>
                      <th className="px-2 py-2">Loja</th>
                      <th className="px-2 py-2">Marco</th>
                      <th className="px-2 py-2">Canal</th>
                      <th className="px-2 py-2">Status</th>
                      <th className="py-2 pl-2">Detalhe</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {logs.map((l) => (
                      <tr key={l.id}>
                        <td className="py-2 pr-3 text-slate-300">{fmtDt(l.sent_at ?? l.created_at)}</td>
                        <td className="px-2 py-2 text-white">{l.store_name || '—'}</td>
                        <td className="px-2 py-2 text-slate-300">{MILESTONE_LABEL[l.milestone] ?? l.milestone}</td>
                        <td className="px-2 py-2 uppercase text-slate-300">{l.channel}</td>
                        <td className="px-2 py-2">
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${STATUS_BADGE[l.status] ?? ''}`}>
                            {l.status}
                          </span>
                        </td>
                        <td className="py-2 pl-2 text-slate-400">{l.error || l.recipient || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
