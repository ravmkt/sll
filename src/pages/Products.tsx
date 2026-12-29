import { useTrialDays } from '@/hooks/useTrialDays';
import { Link } from 'react-router-dom';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import ProductsTabs from '@/components/products/ProductsTabs';
import ProductsCatalog from '@/components/products/ProductsCatalog';
import { useLoja } from '@/contexts/LojaContext';

export default function Products() {
  const { days: trialDays } = useTrialDays();
  const { activeModules, loadingModules } = useLoja() as any;
  const hasGestor = Array.isArray(activeModules)
    ? activeModules.includes('gestor') || activeModules.includes('erp')
    : true;

  if (!loadingModules && !hasGestor) {
    return (
      <DashboardLayout>
        <div className="mx-auto max-w-2xl p-6">
          <div className="rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] p-6 space-y-4">
            <h1 className="text-lg font-semibold text-[color:var(--sll-text)]">
              Produtos e Catálogo fazem parte do Gestor
            </h1>
            <p className="text-sm text-[color:var(--sll-text-muted)]">
              Sua loja ainda não tem o Gestor ativo. Ative o teste gratuito de {trialDays} dias ou veja os planos do Gestor para cadastrar produtos, estoque e vendas.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                to="/dashboard/planos?modulo=gestor"
                className="inline-flex items-center justify-center rounded-lg bg-[color:var(--sll-b-brand)] px-4 py-2 text-sm font-medium text-white hover:bg-[color:var(--sll-b-brand-hover)]"
              >
                Ver planos e testar Gestor
              </Link>
              <Link
                to="/dashboard"
                className="inline-flex items-center justify-center rounded-lg border border-[color:var(--sll-border)] px-4 py-2 text-sm font-medium text-[color:var(--sll-text)]"
              >
                Voltar ao início
              </Link>
            </div>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <ProductsTabs />
        <ProductsCatalog mode="hub" />
      </div>
    </DashboardLayout>
  );
}

