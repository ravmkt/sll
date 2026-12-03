import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { getMyStore } from '../studio-artes/studioService';
import {
  RouletteConfig,
  DEFAULT_ROULETTE_CONFIG,
  normalizeRouletteConfig,
  type RouletteConfigValue,
} from '../components/RouletteConfig';

const sb: any = supabase;

export function RoletaPage() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [storeId, setStoreId] = useState<string | null>(null);
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [config, setConfig] = useState<RouletteConfigValue>(DEFAULT_ROULETTE_CONFIG);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const store = await getMyStore();
      if (!store) {
        toast.error('Loja não encontrada para este usuário.');
        return;
      }
      setStoreId(store.id);

      const { data, error } = await sb
        .from('promo_campaigns')
        .select('id, gamification_config')
        .eq('store_id', store.id)
        .eq('campaign_type', 'roulette')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;

      if (data) {
        setCampaignId(data.id as string);
        setConfig(normalizeRouletteConfig(data.gamification_config));
      }
    } catch (err) {
      console.error('Erro ao carregar Roleta:', err);
      toast.error('Erro ao carregar a Roleta.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async () => {
    if (!storeId) {
      toast.error('Loja não identificada.');
      return;
    }
    setBusy(true);
    try {
      const { data, error } = await sb
        .from('promo_campaigns')
        .insert({
          store_id: storeId,
          name: 'Roleta de Descontos',
          campaign_type: 'roulette',
          message_template: '',
          gamification_config: DEFAULT_ROULETTE_CONFIG,
        })
        .select('id, gamification_config')
        .single();
      if (error) throw error;
      setCampaignId(data.id as string);
      setConfig(normalizeRouletteConfig(data.gamification_config));
      toast.success('Campanha de Roleta criada.');
    } catch (err) {
      console.error('Erro ao criar Roleta:', err);
      toast.error('Não foi possível criar a campanha de Roleta.');
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async (next: RouletteConfigValue) => {
    if (!campaignId || !storeId) return;
    setBusy(true);
    try {
      const { error } = await sb
        .from('promo_campaigns')
        .update({ gamification_config: next, updated_at: new Date().toISOString() })
        .eq('id', campaignId)
        .eq('store_id', storeId);
      if (error) throw error;
      setConfig(next);
      toast.success('Roleta salva com sucesso.');
    } catch (err) {
      console.error('Erro ao salvar Roleta:', err);
      toast.error('Erro ao salvar a configuração da Roleta.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="p-6 text-muted-foreground">Carregando Gamificação...</div>;
  }

  return (
    <div className="space-y-6 p-6">
      <div>
        <h2 className="text-2xl font-bold text-[color:var(--sll-p-text)]">Roleta de Descontos</h2>
        <p className="text-muted-foreground">Configure as regras, probabilidades e prêmios da sua roleta.</p>
      </div>

      {campaignId ? (
        <RouletteConfig initialConfig={config} saving={busy} onSave={handleSave} />
      ) : (
        <div className="flex flex-col items-start gap-4 rounded-md border p-6">
          <p className="text-[color:var(--sll-p-text)]">Você ainda não possui uma campanha de Roleta ativa.</p>
          <button
            type="button"
            onClick={() => void handleCreate()}
            disabled={busy || !storeId}
            className="rounded-md bg-[color:var(--sll-b-brand)] px-4 py-2 font-medium text-white transition-colors hover:bg-[color:var(--sll-b-brand-hover)] disabled:opacity-60"
          >
            {busy ? 'Criando...' : 'Criar Campanha de Roleta'}
          </button>
        </div>
      )}
    </div>
  );
}

export default RoletaPage;