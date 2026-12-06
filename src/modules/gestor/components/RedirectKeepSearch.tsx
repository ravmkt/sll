import { Navigate, useLocation } from 'react-router-dom';

/** Redireciona mantendo ?canal= e &aba= (links antigos de config-financeiro). */
export default function RedirectKeepSearch({ to }: { to: string }) {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: to, search, hash }} replace />;
}