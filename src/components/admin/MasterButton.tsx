import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useIsSuperadmin } from '@/hooks/admin/useIsSuperadmin';
import { canShowMasterButton } from '@/lib/hubOverviewGuards';

export function MasterButton() {
  const isSuper = useIsSuperadmin();
  if (!canShowMasterButton({ isAuthenticated: true, isSuperadmin: isSuper, adminRole: isSuper ? 'superadmin' : null })) {
    return null;
  }

  return (
    <Link
      to="/admin-master"
      title="Acessar Painel Master (SuperAdmin)"
      aria-label="Master"
      className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[color:var(--sll-b-brand)] px-3 text-xs font-bold text-white shadow-sm transition hover:bg-[color:var(--sll-b-brand-hover)]"
    >
      <ShieldCheck className="h-4 w-4 shrink-0" />
      <span>Master</span>
    </Link>
  );
}

export default MasterButton;
