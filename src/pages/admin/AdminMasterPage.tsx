import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import ModulosTab from '@/components/admin/ModulosTab';
import PrecosTab from '@/components/admin/PrecosTab';
import TrialSettingsCard from '@/components/admin/TrialSettingsCard';
import { MasterLayout, type MasterTab } from '@/components/admin/MasterLayout';
import DashboardTab from '@/components/admin/DashboardTab';
import FxRateCard from '@/components/admin/FxRateCard';
import MetricasPage from '@/components/admin/MetricasPage';
import LojasTab from '@/components/admin/LojasTab';
import MarketingTab from '@/components/admin/MarketingTab';
import LandpageTab from '@/components/admin/LandpageTab';
import RegrasGestorTab from '@/components/admin/RegrasGestorTab';
import NoahPage from '@/components/admin/NoahPage'; import SaquesTab from '@/components/admin/SaquesTab';

export default function AdminMasterPage() {
  const [, setParams] = useSearchParams();
  const [planModule, setPlanModule] = useState<string | null>(null);
  const [tab, setTab] = useState<MasterTab>(() => { const t = new URLSearchParams(window.location.search).get('tab') as MasterTab | null; return t && ['dashboard','metricas','lojas','modulos','precos','landpage','regras_gestor','marketing','noah','insights','saques'].includes(t) ? t : 'dashboard'; });
  // Sempre abre a aba no topo da pagina
  useEffect(() => {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [tab]);

  const goTab = (t: MasterTab) => { setTab(t); setParams({ tab: t }); };

  return (
    <MasterLayout tab={tab} onTab={goTab}>
      {tab === 'dashboard' ? (
        <div className="space-y-6"><FxRateCard /><DashboardTab /></div>
      ) : tab === 'lojas' ? (
        <LojasTab />
      ) : tab === 'noah' ? (
<NoahPage />
) : tab === 'metricas' ? (<MetricasPage />) : tab === 'saques' ? (<SaquesTab />) : tab === 'marketing' ? (
        <MarketingTab />
      ) : tab === 'landpage' ? (<LandpageTab />) : tab === 'regras_gestor' ? (<RegrasGestorTab />) : tab === 'precos' ? (
        <><TrialSettingsCard /><PrecosTab initialModule={planModule} /></>
      ) : tab === 'modulos' ? (
        <ModulosTab onOpenPlans={(slug) => { setPlanModule(slug); setTab('precos'); }} onOpenStore={(id) => { setParams({ tab: 'lojas', loja: id }); setTab('lojas'); }} />
      ) : (
        <p className="text-sm text-slate-500">Esta aba foi movida para IA &amp; Suporte Noah.</p>
      )}
    </MasterLayout>
  );
}
