import { useSearchParams } from 'react-router-dom';
import FinanceiroConfigPage from './FinanceiroConfigPage';
import MeiosPagamentoPage from './MeiosPagamentoPage';

/** Sem parametros: cards de gateways. Com ?canal= ou ?aba=: tela de regras por canal de regras por canal (links de Canais continuam funcionando). */
export default function MeiosPagamentoRoute() {
  const [qs] = useSearchParams();
  if (qs.get('canal') || qs.get('aba')) return <FinanceiroConfigPage />;
  return <MeiosPagamentoPage />;
}