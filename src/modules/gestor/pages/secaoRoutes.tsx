import { Route } from 'react-router-dom';
import GestorSecaoPage from './GestorSecaoPage';
import GestorCommissionPage from './GestorCommissionPage';
import { SECOES } from '../config/secoes';

export const secaoRoutes = Object.keys(SECOES).map((slug) => (
  <Route key={slug} path={slug} element={slug === 'comissoes' ? <GestorCommissionPage /> : <GestorSecaoPage slug={slug} />} />
));
