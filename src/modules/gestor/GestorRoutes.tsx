import { Navigate, Route, Routes } from 'react-router-dom';
import GestorLayout from './components/GestorLayout';
import CaixaPage from '../../pages/gestor/caixa/CaixaPage';
import GestorHomePage from './pages/GestorHomePage';
import GestorPage from './pages/GestorPage';
import ProductsPage from './pages/ProductsPage';
import StockPage from './pages/StockPage';
import SuppliersPage from './pages/SuppliersPage';
import CatalogPage from './pages/CatalogPage';
import OrdersPage from './pages/OrdersPage';
import CustomersPage from './pages/CustomersPage';
import NotasFiscaisPage from './pages/NotasFiscaisPage';
import ProposalsPage from './pages/ProposalsPage';
import { secaoRoutes } from './pages/secaoRoutes';
import ExpedicaoPage from './pages/ExpedicaoPage';
import LogisticaReversaPage from './pages/LogisticaReversaPage';
import TeamPage from './pages/TeamPage';
import MeiosPagamentoRoute from './pages/MeiosPagamentoRoute';
import RedirectKeepSearch from './components/RedirectKeepSearch';
import PdvPage from './pages/PdvPage';
import ChannelsConfigPage from './pages/ChannelsConfigPage';
import IntegracoesPage from './pages/IntegracoesPage';
import EmpresaPage from './pages/EmpresaPage';
import PdvConfigPage from './pages/PdvConfigPage';
import ProductsConfigPage from './pages/ProductsConfigPage';
import LogisticaConfigPage from './pages/LogisticaConfigPage';
import OrderStatusConfigPage from './pages/OrderStatusConfigPage';
import EtiquetasConfigPage from './pages/EtiquetasConfigPage';
import CertificadoConfigPage from './pages/CertificadoConfigPage';
import NotasFiscaisConfigPage from './pages/NotasFiscaisConfigPage';
import ContabilidadeConfigPage from './pages/ContabilidadeConfigPage';
import SuprimentosConfigPage from './pages/SuprimentosConfigPage';
import BackupConfigPage from './pages/BackupConfigPage';
import MigracaoPage from './pages/MigracaoPage';
import MigracaoCompletaPage from './pages/MigracaoCompletaPage';
import FinanceiroLancamentosPage from './pages/FinanceiroLancamentosPage';
import RelatoriosPage from './pages/RelatoriosPage';
import CustosOrcamentoPage from './pages/CustosOrcamentoPage';
import MetasPage from './pages/MetasPage';

export default function GestorRoutes() {
  return (
    <Routes>
      <Route element={<GestorLayout />}>
        <Route index element={<GestorHomePage />} />
        <Route path="produtos" element={<ProductsPage />} />
        <Route path="categorias" element={<CatalogPage />} />
        <Route path="vendas" element={<OrdersPage />} />
        <Route path="pedidos" element={<Navigate to="/dashboard/modules/gestor/vendas" replace />} />
            <Route path="clientes" element={<CustomersPage />} />
        <Route path="fornecedores" element={<SuppliersPage />} />
        <Route path="expedicao" element={<ExpedicaoPage />} />
        <Route path="trocas-e-devolucoes" element={<LogisticaReversaPage />} />
        <Route path="logistica-reversa" element={<LogisticaReversaPage />} />
        <Route path="estoque" element={<Navigate to="/dashboard/modules/gestor/produtos?aba=estoque" replace />} />
        <Route path="estoque/historico" element={<GestorPage />} />
            <Route path="usuarios" element={<TeamPage />} />
            <Route path="equipe" element={<Navigate to="../usuarios" relative="path" replace />} />
            <Route path="vendedores" element={<Navigate to="../usuarios" relative="path" replace />} />
        <Route path="notas-fiscais" element={<NotasFiscaisPage />} />
        <Route path="contas-a-pagar" element={<FinanceiroLancamentosPage tipo="pagar" />} />
        <Route path="contas-a-receber" element={<FinanceiroLancamentosPage tipo="receber" />} />
        <Route path="custos-e-orcamento" element={<CustosOrcamentoPage />} />
        <Route path="comissoes" element={<Navigate to="/dashboard/modules/gestor/relatorios?aba=vendedores" replace />} />
        <Route path="metas" element={<MetasPage />} />
            <Route path="propostas" element={<ProposalsPage />} />
        <Route path="meios-pagamento" element={<MeiosPagamentoRoute />} />
<Route path="config-financeiro" element={<RedirectKeepSearch to="/dashboard/modules/gestor/integracoes?categoria=gateways" />} />
        <Route path="integracoes" element={<IntegracoesPage />} />
        <Route path="whatsapp" element={<Navigate to="/dashboard/modules/gestor/integracoes?categoria=whatsapp" replace />} />
        <Route path="canais" element={<ChannelsConfigPage />} />
        <Route path="empresa" element={<EmpresaPage />} />
        <Route path="config-pdv" element={<PdvConfigPage />} />
        <Route path="config-produtos" element={<ProductsConfigPage />} />
        <Route path="config-logistica" element={<LogisticaConfigPage />} />
        <Route path="config-status" element={<OrderStatusConfigPage />} />
        <Route path="config-etiquetas" element={<EtiquetasConfigPage />} />
        <Route path="config-certificado" element={<CertificadoConfigPage />} />
        <Route path="config-notas-fiscais" element={<NotasFiscaisConfigPage />} />
        <Route path="config-contabilidade" element={<ContabilidadeConfigPage />} />
        <Route path="config-suprimentos" element={<SuprimentosConfigPage />} />
        <Route path="config-backup" element={<BackupConfigPage />} />
        <Route path="migracao" element={<MigracaoPage />} />
        <Route path="migracao-completo" element={<MigracaoCompletaPage />} />
        <Route path="pdv" element={<PdvPage />} />
        <Route path="controle-de-caixa" element={<CaixaPage />} />
        <Route path="caixa" element={<CaixaPage />} />
        <Route path="relatorios" element={<RelatoriosPage />} />
        `{secaoRoutes}
        <Route path="*" element={<Navigate to="/dashboard/modules/gestor" replace />} />
      </Route>
    </Routes>
  );
}










