import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';
import { RefreshCw, Save } from 'lucide-react';

const sb: any = supabase;

type ReactivateConfig = {
  retention_days: number;
  show_outros_produtos: boolean;
  show_guardado: boolean;
  show_ajuda: boolean;
  show_tryon: boolean;
};

const DEFAULT_CFG: ReactivateConfig = {
  retention_days: 7,
  show_outros_produtos: false,
  show_guardado: true,
  show_ajuda: true,
  show_tryon: false,
};

export default function ReactivationTab() {
  const [cfg, setCfg] = useState<ReactivateConfig>(DEFAULT_CFG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadConfig = async () => {
    setLoading(true);
    try {
      const { data, error } = await sb
        .from('hub_settings')
        .select('value')
        .eq('key', 'reactivate_blocks')
        .maybeSingle();
      if (!error && data?.value && typeof data.value === 'object') {
        setCfg({
          retention_days: Number(data.value.retention_days) > 0 ? Number(data.value.retention_days) : 7,
          show_outros_produtos: Boolean(data.value.show_outros_produtos),
          show_guardado: data.value.show_guardado !== false,
          show_ajuda: data.value.show_ajuda !== false,
          show_tryon: Boolean(data.value.show_tryon),
        });
      }
    } catch {
      toast.error('Nao foi possivel carregar as configuracoes de Reativacao.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadConfig();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload = {
        retention_days: Math.max(1, Math.min(90, Number(cfg.retention_days) || 7)),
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
      toast.success('Configuracoes de Reativacao salvas no Master.');
    } catch (e: any) {
      toast.error('Erro ao salvar: ' + (e?.message || 'tente novamente'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-[#1e3350] bg-[#0b192c] px-5 py-8 text-sm text-slate-300">
        <RefreshCw className="h-4 w-4 animate-spin text-[#0094EB]" /> Carregando configuracoes de Reativacao...
      </div>
    );
  }

  return (
    <div className="space-y-6 rounded-xl border border-[#1e3350] bg-[#0b192c] p-6 text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1e3350] pb-4">
        <div>
          <h3 className="text-base font-bold text-white">Reativacao da Conta</h3>
          <p className="text-sm text-slate-400">
            Controle o prazo de retencao antes da exclusao e os blocos exibidos em /reativar-conta.
          </p>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="inline-flex items-center gap-2 rounded-lg bg-[#0094EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0080cc] disabled:opacity-60 cursor-pointer"
        >
          <Save className="h-4 w-4" />
          {saving ? 'Salvando...' : 'Salvar Reativacao'}
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-2 rounded-xl border border-[#1e3350] bg-[#081322] p-4 text-sm">
          <span className="font-semibold text-white">Prazo de retencao (dias)</span>
          <span className="text-xs text-slate-400">
            Tempo que os dados da loja ficam guardados apos cancelamento, exclusao ou atraso.
          </span>
          <input
            type="number"
            min={1}
            max={90}
            value={cfg.retention_days}
            onChange={(e) => setCfg((prev) => ({ ...prev, retention_days: Number(e.target.value) || 7 }))}
            className="mt-1 w-32 rounded-lg border border-[#284469] bg-[#0b192c] px-3 py-2 text-sm font-semibold text-white outline-none focus:border-[#0094EB]"
          />
        </label>

        <div className="space-y-3 rounded-xl border border-[#1e3350] bg-[#081322] p-4 text-sm">
          <span className="block font-semibold text-white">Blocos exibidos na pagina</span>

          <label className="flex items-center justify-between gap-3 cursor-pointer text-slate-200">
            <span>Card de dados preservados</span>
            <input
              type="checkbox"
              checked={cfg.show_guardado}
              onChange={(e) => setCfg((prev) => ({ ...prev, show_guardado: e.target.checked }))}
              className="h-4 w-4 accent-[#0094EB]"
            />
          </label>

          <label className="flex items-center justify-between gap-3 cursor-pointer text-slate-200">
            <span>Exibir outros produtos (Vidlytics / Stream Sell)</span>
            <input
              type="checkbox"
              checked={cfg.show_outros_produtos}
              onChange={(e) => setCfg((prev) => ({ ...prev, show_outros_produtos: e.target.checked }))}
              className="h-4 w-4 accent-[#0094EB]"
            />
          </label>

          <label className="flex items-center justify-between gap-3 cursor-pointer text-slate-200">
            <span>Exibir Try-On dentro de outros produtos</span>
            <input
              type="checkbox"
              checked={cfg.show_tryon}
              onChange={(e) => setCfg((prev) => ({ ...prev, show_tryon: e.target.checked }))}
              className="h-4 w-4 accent-[#0094EB]"
            />
          </label>

          <label className="flex items-center justify-between gap-3 cursor-pointer text-slate-200">
            <span>Bloco de ajuda e troca de e-mail</span>
            <input
              type="checkbox"
              checked={cfg.show_ajuda}
              onChange={(e) => setCfg((prev) => ({ ...prev, show_ajuda: e.target.checked }))}
              className="h-4 w-4 accent-[#0094EB]"
            />
          </label>
        </div>
      </div>
    </div>
  );
}
