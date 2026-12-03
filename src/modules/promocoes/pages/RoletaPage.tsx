import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { getMyStore } from '../studio-artes/studioService';
import { WheelList } from '../roleta/WheelList';
import { WheelEditor } from '../roleta/WheelEditor';

export function RoletaPage() {
  const [loading, setLoading] = useState(true);
  const [storeId, setStoreId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    getMyStore()
      .then((s) => {
        if (!s) toast.error('Loja não encontrada para este usuário.');
        else setStoreId(s.id);
      })
      .catch((err) => { console.error(err); toast.error('Erro ao identificar a loja.'); })
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="p-6 text-muted-foreground">Carregando...</div>;
  if (!storeId) return <div className="p-6 text-muted-foreground">Loja não identificada.</div>;

  return editingId ? (
    <WheelEditor wheelId={editingId} storeId={storeId} onBack={() => setEditingId(null)} />
  ) : (
    <WheelList storeId={storeId} onOpen={setEditingId} />
  );
}

export default RoletaPage;