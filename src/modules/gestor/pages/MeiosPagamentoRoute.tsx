import { Navigate, useSearchParams } from 'react-router-dom';
import FinanceiroConfigPage from './FinanceiroConfigPage';

/** Sem parametros: redireciona para Integracoes > Gateways de Pagamento. Com ?canal= ou ?aba=: abre regras por canal. */
export default function MeiosPagamentoRoute() {
  const [qs] = useSearchParams();
  if (qs.get('canal') || qs.get('aba')) return <FinanceiroConfigPage />;
  return <Navigate to="/dashboard/modules/gestor/integracoes?categoria=gateways" replace />;
}
