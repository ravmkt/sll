import ClearCacheButton from '@/components/layout/ClearCacheButton';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { CreditCard, HelpCircle, Lightbulb, LogOut, Plug, Settings, User, Code } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useLoja } from '@/contexts/LojaContext';
import { MasterButton } from '@/components/admin/MasterButton';
import { ModuleSwitcher } from '@/components/layout/ModuleSwitcher';
import ThemeToggle from '@/components/ui/ThemeToggle';
import { GLOBAL_TOPBAR_EVENT, GLOBAL_TOPBAR_SLOT_ID } from '@/components/layout/GlobalTopBar';

const sb: any = supabase;

const initials = (name: string) =>
  (name || 'Loja').trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || 'L';

export function TopBarContent({ actions, fixed = false }: { actions?: ReactNode; fixed?: boolean }) {
  const { pathname } = useLocation();
  const { signOut } = useAuth() as { signOut: () => Promise<unknown> | void };
  const { store, storeId } = useLoja() as { store: any; storeId: string | null };
  const [open, setOpen] = useState(false);
  const [logo, setLogo] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [logoFailed, setLogoFailed] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!storeId) return;
    let alive = true;
    sb.from('store_settings').select('logo_url,store_name').eq('store_id', storeId).maybeSingle()
      .then(({ data }: any) => {
        if (!alive) return;
        setLogo(((data?.logo_url as string) || store?.logo_url || '').trim() || null);
        setName(((data?.store_name as string) || '').trim());
        setLogoFailed(false);
      });
    return () => { alive = false; };
  }, [storeId, store?.logo_url]);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, []);

  /* SLL-LINKS-REAIS */
  const storeName = name || store?.name || 'Minha loja';
  const item = 'flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100';
  const insightsActive = pathname === '/dashboard/dicas' || pathname.startsWith('/dashboard/dicas/') || pathname.startsWith('/dashboard/insights-noah');
  const suporteActive = pathname === '/dashboard/suporte' || pathname.startsWith('/dashboard/suporte/');

  const posCls = fixed
    ? 'fixed top-[var(--trial-h,0px)] left-0 right-0 z-40'
    : 'sticky top-[var(--trial-h,0px)] z-40';

  return (
    <header className={`${posCls} flex h-14 w-full shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 sm:px-6 dark:border-slate-800 dark:bg-slate-900`}>
      <Link to="/dashboard" aria-label="Ir para o início" className="flex min-w-0 items-center gap-2.5">
        {logo && !logoFailed ? (
          <img src={logo} alt={storeName} className="h-9 w-9 shrink-0 rounded-lg object-contain" onError={() => setLogoFailed(true)} />
        ) : (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[color:var(--sll-b-brand)] text-xs font-black text-white">{initials(storeName)}</span>
        )}
        <span className="truncate text-sm font-bold text-slate-800 dark:text-slate-100">{storeName}</span>
      </Link>

      <div className="flex items-center gap-2">
        <MasterButton />
        {actions}
        <div className="flex items-center gap-2">
          <Link
            to="/dashboard/dicas"
            title="Insights do Noah"
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
              insightsActive
                ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand)] text-white'
                : 'border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] text-[color:var(--sll-text)] hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)]'
            }`}
          >
            <Lightbulb className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">Insights</span>
          </Link>

          <Link
            to="/dashboard/suporte"
            title="Suporte e ajuda"
            aria-label="Suporte"
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
              suporteActive
                ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand)] text-white'
                : 'border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] text-[color:var(--sll-text)] hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)]'
            }`}
          >
            <HelpCircle className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">Suporte</span>
          </Link>

          <ThemeToggle />
          <ClearCacheButton />
          <ModuleSwitcher />
        </div>

        <div ref={ref} className="relative">
          <button
            type="button"
            aria-label="Menu da conta"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="flex h-9 w-9 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-100"
          >
            {/* SLL-HEADER-AVATAR */}
            {logo && !logoFailed ? (
              <img src={logo} alt={storeName} className="h-full w-full object-cover" onError={() => setLogoFailed(true)} />
            ) : (
              <User className="h-4 w-4" />
            )}
          </button>
          {open && (
            <div className="absolute right-0 top-full z-50 mt-2 w-56 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
              <p className="truncate px-3 py-2 text-xs font-bold text-slate-500">{storeName}</p>
              <Link to="/dashboard/settings" className={item} onClick={() => setOpen(false)}><Settings className="h-4 w-4" /> Configurações</Link>
              <Link to="/dashboard/integracao" className={item} onClick={() => setOpen(false)}><Plug className="h-4 w-4" /> Integrações</Link>
              <Link to="/dashboard/instalacao" className={item} onClick={() => setOpen(false)}><Code className="h-4 w-4" /> Instalação & Script</Link>
              <Link to="/dashboard/assinaturas" className={item} onClick={() => setOpen(false)}><CreditCard className="h-4 w-4" /> Assinatura e planos</Link>
              <button type="button" className={`${item} text-rose-600 hover:bg-rose-50`} onClick={() => { setOpen(false); void signOut(); }}>
                <LogOut className="h-4 w-4" /> Sair
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

// Header global: quando GlobalTopBar esta montado, apenas preserva a altura (h-14) e envia actions via portal.
export function TopBar({ actions }: { actions?: ReactNode; [k: string]: unknown }) {
  const [slot, setSlot] = useState<HTMLElement | null>(() =>
    typeof document !== 'undefined' ? document.getElementById(GLOBAL_TOPBAR_SLOT_ID) : null
  );

  useEffect(() => {
    const sync = () => setSlot(document.getElementById(GLOBAL_TOPBAR_SLOT_ID));
    sync();
    window.addEventListener(GLOBAL_TOPBAR_EVENT, sync);
    return () => window.removeEventListener(GLOBAL_TOPBAR_EVENT, sync);
  }, []);

  if (slot) {
    return (
      <>
        <div className="h-14 w-full shrink-0" aria-hidden="true" />
        {actions ? createPortal(actions, slot) : null}
      </>
    );
  }

  return <TopBarContent actions={actions} />;
}

export default TopBar;

