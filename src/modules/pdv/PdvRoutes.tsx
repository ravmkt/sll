import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { ShieldOff } from 'lucide-react';
import { useGestorAccess } from '@/modules/gestor/hooks/useGestorAccess';
import PdvPage from '@/modules/gestor/pages/PdvPage';
import OrdersPage from '@/modules/gestor/pages/OrdersPage';
import ExpedicaoPage from '@/modules/gestor/pages/ExpedicaoPage';
import LogisticaReversaPage from '@/modules/gestor/pages/LogisticaReversaPage';
import ProductsPage from '@/modules/gestor/pages/ProductsPage';
import CustomersPage from '@/modules/gestor/pages/CustomersPage';
import NotasFiscaisPage from '@/modules/gestor/pages/NotasFiscaisPage';
import GestorSecaoPage from '@/modules/gestor/pages/GestorSecaoPage';
import PdvLayout, { PDV_BASE } from './components/PdvLayout';
import CashPage from './pages/CashPage';
import CommissionPage from './pages/CommissionPage';

function Need({ area, action, children }: { area: string; action: string; children: ReactNode }) {
  const { can } = useGestorAccess();
  const allowed =
    can(area, action) ||
    (action === 'ver' &&
      (['ver', 'criar', 'editar', 'excluir', 'exportar'].some((a) => can(area, a)) ||
        (area === 'produtos' && ['ver', 'criar', 'editar', 'excluir', 'exportar'].some((a) => can('estoque', a)))));
  if (allowed) return <>{children}</>;
  return (
    <div className="mx-auto mt-16 max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-800/50">
      <ShieldOff className="mx-auto mb-3 h-8 w-8 text-slate-400" />
      <p className="font-semibold">Sem acesso a esta área</p>
      <p className="mt-1 text-sm text-slate-500">Seu perfil não tem permissão para ver esta tela.</p>
    </div>
  );
}

export default function PdvRoutes() {
  return (
    <Routes>
      <Route element={<PdvLayout />}>
        <Route index element={<Need area="pedidos" action="editar"><PdvPage /></Need>} />
        <Route path="caixa" element={<Need area="pedidos" action="editar"><CashPage /></Need>} />
        <Route path="pedidos" element={<Need area="pedidos" action="ver"><OrdersPage /></Need>} />
        <Route path="expedicao" element={<Need area="expedicao" action="ver"><ExpedicaoPage /></Need>} />
        <Route path="trocas-e-devolucoes" element={<Need area="expedicao" action="ver"><LogisticaReversaPage /></Need>} />
        <Route path="logistica-reversa" element={<Need area="expedicao" action="ver"><LogisticaReversaPage /></Need>} />
        <Route path="clientes" element={<Need area="clientes" action="ver"><CustomersPage /></Need>} />
        <Route path="produtos" element={<Need area="produtos" action="ver"><ProductsPage /></Need>} />
        <Route path="notas-fiscais" element={<Need area="notas_fiscais" action="ver"><NotasFiscaisPage /></Need>} />
        <Route path="relatorios" element={<Need area="relatorios" action="ver"><GestorSecaoPage slug="relatorios" /></Need>} />
        <Route path="comissao" element={<Need area="pedidos" action="ver"><CommissionPage /></Need>} />
        <Route path="*" element={<Navigate to={PDV_BASE} replace />} />
      </Route>
    </Routes>
  );
}