import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useSellerOnly } from '@/hooks/useSellerOnly';

const PDV_BASE = '/dashboard/modules/pdv';
const OPEN_PATHS = ['/termos', '/privacidade', '/sobre', '/exclusao-de-dados'];

const under = (path: string, base: string) => path === base || path.startsWith(base + '/');

export default function SellerGate({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { loading, isSeller } = useSellerOnly();
  const { pathname } = useLocation();

  if (user && loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-[color:var(--sll-b-brand)]" />
      </div>
    );
  }

  if (user && isSeller) {
    const allowed = under(pathname, PDV_BASE) || OPEN_PATHS.some((p) => under(pathname, p));
    if (!allowed) return <Navigate to={PDV_BASE} replace />;
  }

  return <>{children}</>;
}

export function HideForSeller({ children }: { children: ReactNode }) {
  const { isSeller } = useSellerOnly();
  return isSeller ? null : <>{children}</>;
}