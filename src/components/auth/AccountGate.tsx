import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';

export function AccountGate({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { storeId, accountStatus, loadError, refreshStore } = useLoja() as any;
  const [timedOut, setTimedOut] = useState(false);

  const isBypassRoute =
    pathname.startsWith('/reativar-conta') ||
    pathname.startsWith('/dashboard/planos') ||
    pathname.startsWith('/dashboard/checkout') ||
    pathname.startsWith('/planos-bloqueio');

  useEffect(() => {
    if (accountStatus !== 'loading') {
      setTimedOut(false);
      return;
    }
    const t = window.setTimeout(() => setTimedOut(true), 10000);
    return () => window.clearTimeout(t);
  }, [accountStatus]);

  if (isBypassRoute) return <>{children}</>;

  if (accountStatus === 'loading' && !timedOut) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-[#0094eb]" />
        <p className="text-xs font-semibold text-slate-500">Verificando vínculo da sua loja...</p>
      </div>
    );
  }

  if (loadError || timedOut) {
    return (
      <div className="mx-auto my-12 max-w-md rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center space-y-3">
        <p className="text-sm font-bold text-amber-900">
          {loadError || 'Não foi possível confirmar sua loja a tempo.'}
        </p>
        <button
          type="button"
          onClick={() => { setTimedOut(false); void refreshStore(); }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-amber-900 px-4 py-2 text-xs font-bold text-white cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Tentar de novo
        </button>
      </div>
    );
  }

  if (accountStatus === 'inactive_store' || accountStatus === 'no_store' || !storeId) {
    return <Navigate to="/reativar-conta" replace />;
  }

  return <>{children}</>;
}
