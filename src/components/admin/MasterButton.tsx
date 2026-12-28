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
      className="inline-flex items-center gap-2 rounded-lg bg-[color:var(--sll-b-brand)] px-3 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[color:var(--sll-b-brand-hover)]"
    >
      <ShieldCheck className="h-4 w-4" />
      <span>Painel Admin</span>
    </Link>
  );
}

export default MasterButton;

