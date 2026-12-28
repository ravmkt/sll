import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { TopBarContent } from '@/components/layout/TopBar';

export const GLOBAL_TOPBAR_SLOT_ID = 'sll-global-topbar-actions';
export const GLOBAL_TOPBAR_EVENT = 'sll:topbar-slot';

function isBuilderEditor(pathname: string): boolean {
  const m = pathname.match(/^\/dashboard\/modules\/builder\/([^/]+)\/?$/i);
  if (!m) return false;
  const seg = m[1].toLowerCase();
  return seg !== 'paginas' && seg !== 'templates';
}

function shouldShowGlobalTopBar(pathname: string): boolean {
  if (!pathname.startsWith('/dashboard')) return false;
  if (pathname === '/dashboard/modules/pdv' || pathname.startsWith('/dashboard/modules/pdv/')) return false;
  if (isBuilderEditor(pathname)) return false;
  return true;
}

export function GlobalTopBar() {
  const { pathname } = useLocation();
  const visible = shouldShowGlobalTopBar(pathname);

  useEffect(() => {
    window.dispatchEvent(new Event(GLOBAL_TOPBAR_EVENT));
    return () => {
      window.dispatchEvent(new Event(GLOBAL_TOPBAR_EVENT));
    };
  }, [visible]);

  if (!visible) return null;

  return (
    <TopBarContent
      fixed
      actions={<div id={GLOBAL_TOPBAR_SLOT_ID} className="contents" />}
    />
  );
}
