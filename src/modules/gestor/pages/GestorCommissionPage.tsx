import { Loader2 } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import CommissionReportPage from './CommissionReportPage';

export default function GestorCommissionPage() {
  const { storeId, loading } = useLoja();

  if (loading || !storeId) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" />
      </div>
    );
  }

  return <CommissionReportPage storeId={storeId} />;
}