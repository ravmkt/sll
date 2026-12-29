import { useCallback, useEffect, useState } from 'react';
import { Archive, BellRing, Loader2, Play, RefreshCw, Save } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';

const sb: any = supabase;

type DunningRules = {
  grace_days: number;
  block_on_day: number;
  retry_days: number[];
  channels: string[];
  notify_milestones: string[];
};

type RetentionRules = {
  operational_days: number;
  show_countdown: boolean;
  allow_free_data_export: boolean;
  fiscal_archive_years: number;
  allow_fiscal_download_without_sub: boolean;
};

const DEFAULT_DUNNING: DunningRules = {
  grace_days: 3,
  block_on_day: 4,
  retry_days: [1, 3, 5],
  channels: ['email', 'whatsapp'],
  notify_milestones: ['due_date', 'day_3', 'blocked', 'day_6', 'retention_last_day'],
};

const DEFAULT_RETENTION: RetentionRules = {
  operational_days: 90,
  show_countdown: true,
  allow_free_data_export: true,
  fiscal_archive_years: 5,
  allow_fiscal_download_without_sub: true,
};

const MILESTONE_LABELS: Record<string, string> = {
  due_date: 'Vencimento',
  day_3: 'Dia 3 (fim carência)',
  blocked: 'Dia 4 (bloqueio)',
  day_6: 'Dia 6 (retenção)',
  retention_last_day: 'Último dia retenção',
};

export default function RegrasGestorCicloCard() {
  const [dunning, setDunning] = useState<DunningRules>(DEFAULT_DUNNING);
  const [retention, setRetention] = useState<RetentionRules>(DEFAULT_RETENTION);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [runningRetryDry, setRunningRetryDry] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await sb.rpc('get_gestor_rules');
      if (error) throw new Error(error.message);
      if (data?.dunning) setDunning({ ...DEFAULT_DUNNING, ...data.dunning });
      if (data?.retention) setRetention({ ...DEFAULT_RETENTION, ...data.retention });
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao carregar regras de atraso e retenção.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    setSaving(true);
    try {
      const { error } = await sb.rpc('admin_set_gestor_lifecycle_rules', {
        p_patch: { dunning, retention },
      });
      if (error) throw new Error(error.message);
      toast.success('Regras de atraso, retentativa e retenção salvas sem deploy.');
      await load();
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao salvar regras de ciclo.');
    } finally {
      setSaving(false);
    }
  };

  const runRetryDry = async () => {
    setRunningRetryDry(true);
    try {
      const { data, error } = await supabase.functions.invoke('process-card-retries', {
        body: { dry_run: true },
      });
      if (error || data?.error) throw new Error(data?.error || error?.message || 'Erro na simulação.');
      toast.success(`Fila de retentativa (dias ${(data?.retry_days ?? [1, 3, 5]).join(', ')}): ${data?.due_count ?? 0} pendente(s).`);
    } catch (e: any) {
      toast.error(e?.message || 'Falha ao simular process-card-retries.');
    } finally {
      setRunningRetryDry(false);
    }
  };

  const cardCls = 'rounded-2xl border border-slate-800 bg-slate-900/90 p-5 text-slate-100';
  const inpCls = 'rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-[color:var(--sll-b-brand)]';

  return (
    <div className="space-y-6">
      <section className={`${cardCls} space-y-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-white">
              <BellRing className="h-4 w-4 text-[color:var(--sll-b-brand)]" />
              3. Atraso, bloqueio e retentativa de cartão
            </h2>
            <p className="text-xs text-slate-400">
              Carência com acesso normal, bloqueio no dia seguinte, régua multi-canal e tentativas em 1, 3 e 5 dias.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button" disabled={loading} onClick={() => void load()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs font-bold text-slate-200 hover:border-[color:var(--sll-b-brand)] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Atualizar
            </button>
            <button
              type="button" disabled={saving || loading} onClick={() => void save()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[color:var(--sll-b-brand)] px-4 py-2 text-xs font-bold text-white hover:bg-[color:var(--sll-b-brand-hover)] disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Salvar ciclo
            </button>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <label className="space-y-1.5 text-xs">
            <span className="block font-bold text-slate-300">Carência com acesso (dias)</span>
            <input
              type="number" min={0} max={30} value={dunning.grace_days}
              onChange={(e) => setDunning((p) => ({ ...p, grace_days: Math.max(0, Number(e.target.value) || 3) }))}
              className={`${inpCls} w-28`}
            />
          </label>
          <label className="space-y-1.5 text-xs">
            <span className="block font-bold text-slate-300">Bloqueio no dia</span>
            <input
              type="number" min={1} max={31} value={dunning.block_on_day}
              onChange={(e) => setDunning((p) => ({ ...p, block_on_day: Math.max(1, Number(e.target.value) || 4) }))}
              className={`${inpCls} w-28`}
            />
          </label>
          <label className="space-y-1.5 text-xs">
            <span className="block font-bold text-slate-300">Retentativas de cartão (dias)</span>
            <input
              value={dunning.retry_days.join(', ')}
              onChange={(e) => {
                const days = e.target.value.split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n) && n > 0 && n <= 30);
                setDunning((p) => ({ ...p, retry_days: days.length ? days : [1, 3, 5] }));
              }}
              className={`${inpCls} w-40`}
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          {dunning.notify_milestones.map((m) => (
            <span key={m} className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-200">
              {MILESTONE_LABELS[m] ?? m}
            </span>
          ))}
        </div>

        <div>
          <button
            type="button" disabled={runningRetryDry} onClick={() => void runRetryDry()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[color:var(--sll-b-brand-soft)] px-3 py-2 text-xs font-bold text-[color:var(--sll-b-brand)] hover:opacity-90 disabled:opacity-50"
          >
            {runningRetryDry ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            Simular retentativas (dry-run)
          </button>
        </div>
      </section>

      <section className={`${cardCls} space-y-4`}>
        <div className="border-b border-slate-800 pb-3">
          <h2 className="flex items-center gap-2 text-base font-bold text-white">
            <Archive className="h-4 w-4 text-[color:var(--sll-b-brand)]" />
            4. Retenção operacional (90 dias) e arquivo fiscal (5 anos)
          </h2>
          <p className="text-xs text-slate-400">
            Dados guardados para reativação com contagem visível e download livre; após a janela, mantém XML e cobrança arquivados sem assinatura.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="space-y-1.5 text-xs">
            <span className="block font-bold text-slate-300">Retenção operacional (dias)</span>
            <input
              type="number" min={7} max={365} value={retention.operational_days}
              onChange={(e) => setRetention((p) => ({ ...p, operational_days: Math.max(7, Number(e.target.value) || 90) }))}
              className={`${inpCls} w-28`}
            />
          </label>
          <label className="space-y-1.5 text-xs">
            <span className="block font-bold text-slate-300">Arquivo fiscal / cobrança (anos)</span>
            <input
              type="number" min={1} max={10} value={retention.fiscal_archive_years}
              onChange={(e) => setRetention((p) => ({ ...p, fiscal_archive_years: Math.max(1, Number(e.target.value) || 5) }))}
              className={`${inpCls} w-28`}
            />
          </label>
        </div>

        <div className="grid gap-3 text-xs md:grid-cols-3">
          {([
            ['show_countdown', 'Contagem regressiva visível'],
            ['allow_free_data_export', 'Baixar meus dados sem pagar'],
            ['allow_fiscal_download_without_sub', 'XML e cobrança baixáveis sem assinatura'],
          ] as const).map(([key, label]) => (
            <label key={key} className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5 text-slate-200">
              <span>{label}</span>
              <input
                type="checkbox" checked={Boolean(retention[key])}
                onChange={(e) => setRetention((p) => ({ ...p, [key]: e.target.checked }))}
              />
            </label>
          ))}
        </div>
      </section>
    </div>
  );
}
