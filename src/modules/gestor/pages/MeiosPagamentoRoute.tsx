import { useSearchParams } from 'react-router-dom';
import FinanceiroConfigPage from './FinanceiroConfigPage';
import MeiosPagamentoPage from './MeiosPagamentoPage';

/** Sem parametros: cards de gateways. Com ?canal=, ?aba= ou ?legado=: tela antiga de regras por canal (links de Canais continuam funcionando). */
export default function MeiosPagamentoRoute() {
  const [qs] = useSearchParams();
  if (qs.get('canal') || qs.get('aba') || qs.get('legado')) return <FinanceiroConfigPage />;
  return <MeiosPagamentoPage />;
}