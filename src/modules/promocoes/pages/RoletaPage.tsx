import React, { useEffect, useState } from 'react';
import { RouletteConfig } from '../components/RouletteConfig';
// ATENÇÃO: Ajuste este import para o caminho correto do seu cliente Supabase
import { supabase } from '@/lib/supabase';

export function RoletaPage() {
  // ATENÇÃO: Substitua por seu hook real que provê o storeId da sessão do usuário
  const storeId = 'store_id_placeholder'; 

  const [loading, setLoading] = useState(true);
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [config, setConfig] = useState<any>(null);

  useEffect(() => {
    async function fetchRouletteCampaign() {
      if (storeId === 'store_id_placeholder') {
        setLoading(false);
        return;
      }

      try {
        const { data, error } = await supabase
          .from('promo_campaigns')
          .select('id, gamification_config')
          .eq('store_id', storeId)
          .eq('campaign_type', 'roulette')
          .limit(1)
          .single();

        if (error && error.code !== 'PGRST116') {
          console.error('Erro ao buscar roleta:', error);
        }

        if (data) {
          setCampaignId(data.id);
          setConfig(data.gamification_config);
        }
      } catch (err) {
        console.error('Erro inesperado:', err);
      } finally {
        setLoading(false);
      }
    }

    fetchRouletteCampaign();
  }, [storeId]);

  const handleSaveConfig = async (newConfig: any) => {
    if (!campaignId || storeId === 'store_id_placeholder') {
      console.error('Falta campaignId ou storeId');
      return;
    }
    
    const { error } = await supabase
      .from('promo_campaigns')
      .update({ gamification_config: newConfig })
      .eq('id', campaignId)
      .eq('store_id', storeId);

    if (error) {
      console.error('Erro ao salvar:', error);
      alert('Erro ao salvar configuração da Roleta.');
    } else {
      alert('Roleta salva com sucesso!');
    }
  };

  if (loading) {
    return <div className="p-6 text-[color:var(--sll-text-secondary)]">Carregando Gamificação...</div>;
  }

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[color:var(--sll-text-primary)]">Roleta de Descontos</h1>
        <p className="text-[color:var(--sll-text-secondary)]">
          Configure as regras, probabilidades e prêmios da sua roleta.
        </p>
      </div>

      {campaignId ? (
        <RouletteConfig 
          storeId={storeId} 
          campaignId={campaignId} 
          initialConfig={config} 
          onSave={handleSaveConfig} 
        />
      ) : (
        <div className="p-6 bg-[color:var(--sll-surface)] border border-[color:var(--sll-border)] rounded-md flex flex-col items-start gap-4">
          <p className="text-[color:var(--sll-text-primary)]">
            Você ainda não possui uma campanha de Roleta ativa.
          </p>
          {/* O botão abaixo no futuro chamará um INSERT no Supabase */}
          <button className="px-4 py-2 bg-[color:var(--sll-b-brand)] text-white rounded-md hover:opacity-90 font-medium transition-opacity">
            Criar Campanha de Roleta
          </button>
        </div>
      )}
    </div>
  );
}