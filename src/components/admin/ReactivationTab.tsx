import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';
import { RefreshCw, Save } from 'lucide-react';

const sb: any = supabase;

type ReactivateConfig = {
  grace_days: number;
  retention_days: number;
  fiscal_archive_years: number;
  show_outros_produtos: boolean;
  show_guardado: boolean;
  show_ajuda: boolean;
  show_tryon: boolean;
};

const DEFAULT_CFG: ReactivateConfig = {
  grace_days: 3,
  retention_days: 90,
  fiscal_archive_years: 5,
  show_outros_produtos: false,
  show_guardado: true,
  show_ajuda: true,
  show_tryon: false,
};

export default function ReactivationTab() {
  const [cfg, setCfg] = useState<ReactivateConfig>(DEFAULT_CFG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data, error } = await sb
          .from('hub_settings')
          .select('value')
          .eq('key', 'reactivate_blocks')
          .maybeSingle();
        if (active && !error && data?.value && typeof data.value === 'object') {
          setCfg({
            grace_days: Number(data.value.grace_days) >= 0 ? Number(data.value.grace_days) : 3,
            retention_days: Number(data.value.retention_days) > 0 ? Number(data.value.retention_days) : 90,
            fiscal_archive_years: Number(data.value.fiscal_archive_years) >= 5 ? Number(data.value.fiscal_archive_years) : 5,
            show_outros_produtos: Boolean(data.value.show_outros_produtos),
            show_guardado: data.value.show_guardado !== false,
            show_ajuda: data.value.show_ajuda !== false,
            show_tryon: Boolean(data.value.show_tryon),
          });
        }
      } catch {
        toast.error('Nao foi possivel carregar as configuracoes de Reativacao.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload: ReactivateConfig = {
        grace_days: Math.max(0, Math.min(30, Number(cfg.grace_days) || 0)),
        retention_days: Math.max(7, Math.min(365, Number(cfg.retention_days) || 90)),
        fiscal_archive_years: Math.max(5, Math.min(15, Number(cfg.fiscal_archive_years) || 5)),
        show_outros_produtos: Boolean(cfg.show_outros_produtos),
        show_guardado: Boolean(cfg.show_guardado),
        show_ajuda: Boolean(cfg.show_ajuda),
        show_tryon: Boolean(cfg.show_tryon),
      };
      const { error } = await sb
        .from('hub_settings')
        .upsert(
          { key: 'reactivate_blocks', value: payload, updated_at: new Date().toISOString() },
          { onConflict: 'key' }
        );
      if (error) throw error;
      setCfg(payload);
      toast.success('Regras de carencia, retencao e guarda fiscal salvas.');
    } catch (e: any) {
      toast.error('Erro ao salvar: ' + (e?.message || 'tente novamente'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-[#1e3350] bg-[#0b192c] px-5 py-8 text-sm text-slate-300">
        <RefreshCw className="h-4 w-4 animate-spin text-[#0094EB]" /> Carregando configuracoes...
      </div>
    );
  }

  return (
    <div className="space-y-6 rounded-xl border border-[#1e3350] bg-[#0b192c] p-6 text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1e3350] pb-4">
        <div>
          <h3 className="text-base font-bold text-white">Reativacao, Carencia e Guarda Fiscal</h3>
          <p className="text-sm text-slate-400">
            XMLs de NF-e e registros fiscais nunca entram na limpeza dos 90 dias; vao para arquivo frio por 5 anos.
          </p>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="inline-flex items-center gap-2 rounded-lg bg-[#0094EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0080cc] disabled:opacity-60 cursor-pointer"
        >
          <Save className="h-4 w-4" />
          {saving ? 'Salvando...' : 'Salvar regras'}
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <label className="flex flex-col gap-1.5 rounded-xl border border-[#1e3350] bg-[#081322] p-4 text-sm">
          <span className="font-semibold text-white">Carencia no atraso (dias)</span>
          <span className="text-xs text-slate-400">Acesso liberado com aviso antes do bloqueio.</span>
          <input
            type="number" min={0} max={30} value={cfg.grace_days}
            onChange={(e) => setCfg((p) => ({ ...p, grace_days: Number(e.target.value) || 0 }))}
            className="mt-1 w-28 rounded-lg border border-[#284469] bg-[#0b192c] px-3 py-2 font-semibold text-white"
          />
        </label>

        <label className="flex flex-col gap-1.5 rounded-xl border border-[#1e3350] bg-[#081322] p-4 text-sm">
          <span className="font-semibold text-white">Retencao operacional (dias)</span>
          <span className="text-xs text-slate-400">Loja preservada para reativar e baixar dados.</span>
          <input
            type="number" min={7} max={365} value={cfg.retention_days}
            onChange={(e) => setCfg((p) => ({ ...p, retention_days: Number(e.target.value) || 90 }))}
            className="mt-1 w-28 rounded-lg border border-[#284469] bg-[#0b192c] px-3 py-2 font-semibold text-white"
          />
        </label>

        <label className="flex flex-col gap-1.5 rounded-xl border border-[#1e3350] bg-[#081322] p-4 text-sm">
          <span className="font-semibold text-white">Arquivo fiscal frio (anos)</span>
          <span className="text-xs text-slate-400">Minimo legal de 5 anos para XMLs e cobrancas.</span>
          <input
            type="number" min={5} max={15} value={cfg.fiscal_archive_years}
            onChange={(e) => setCfg((p) => ({ ...p, fiscal_archive_years: Number(e.target.value) || 5 }))}
            className="mt-1 w-28 rounded-lg border border-[#284469] bg-[#0b192c] px-3 py-2 font-semibold text-white"
          />
        </label>
      </div>

      <div className="space-y-3 rounded-xl border border-[#1e3350] bg-[#081322] p-4 text-sm">
        <span className="block font-semibold text-white">Blocos na pagina de reativacao</span>
        {[
          ['show_guardado', 'Card de dados preservados'],
          ['show_outros_produtos', 'Exibir outros produtos (Vidlytics / Stream Sell)'],
          ['show_tryon', 'Exibir Try-On dentro de outros produtos'],
          ['show_ajuda', 'Bloco de ajuda e troca de e-mail'],
        ].map(([key, label]) => (
          <label key={key} className="flex items-center justify-between gap-3 cursor-pointer text-slate-200">
            <span>{label}</span>
            <input
              type="checkbox"
              checked={Boolean((cfg as any)[key])}
              onChange={(e) => setCfg((p) => ({ ...p, [key]: e.target.checked }))}
              className="h-4 w-4 accent-[#0094EB]"
            />
          </label>
        ))}
      </div>
    </div>
  );
}
