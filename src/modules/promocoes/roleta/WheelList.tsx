import { useCallback, useEffect, useState } from 'react';
import { Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { createWheel, deleteWheel, duplicateWheel, listWheels, STATUS_LABEL, type Wheel } from './roletaService';
import { TEMPLATES } from './templates';

interface Props {
  storeId: string;
  onOpen: (id: string) => void;
}

export function WheelList({ storeId, onOpen }: Props) {
  const [rows, setRows] = useState<Wheel[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await listWheels(storeId));
    } catch (err) {
      console.error(err);
      toast.error('Erro ao carregar as roletas.');
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<void>, errMsg: string) => {
    setBusy(true);
    try { await fn(); } catch (err) { console.error(err); toast.error(errMsg); } finally { setBusy(false); }
  };

  const handleCreate = () =>
    run(async () => {
      const w = await createWheel(storeId, name.trim() || 'Nova roleta');
      setName('');
      onOpen(w.id);
    }, 'Não foi possível criar a roleta.');

  const handleDuplicate = (id: string) =>
    run(async () => { await duplicateWheel(id, storeId); toast.success('Roleta duplicada.'); await load(); }, 'Erro ao duplicar.');

  const handleDelete = (w: Wheel) => {
    if (!window.confirm(`Excluir a roleta "${w.name}"? Prêmios e histórico serão apagados.`)) return;
    void run(async () => { await deleteWheel(w.id, storeId); toast.success('Roleta excluída.'); await load(); }, 'Erro ao excluir.');
  };

  return (
    <div className="space-y-6 p-6">
      <div>
        <h2 className="text-2xl font-bold text-[color:var(--sll-p-text)]">Roletas</h2>
        <p className="text-muted-foreground">Crie roletas de prêmios, capture leads e entregue cupons.</p>
      </div>

      <div className="flex max-w-xl gap-2">
        <Input placeholder="Nome da nova roleta" value={name} onChange={(e) => setName(e.target.value)} />
        <Button
          type="button" disabled={busy} onClick={() => void handleCreate()}
          className="bg-[color:var(--sll-b-brand)] text-white hover:bg-[color:var(--sll-b-brand-hover)]"
        >
          <Plus className="mr-2 h-4 w-4" /> Nova roleta
        </Button>
      </div>

      {loading ? (
        <p className="text-muted-foreground">Carregando...</p>
      ) : rows.length === 0 ? (
        <Card><CardContent className="p-6 text-muted-foreground">Nenhuma roleta criada ainda.</CardContent></Card>
      ) : (
        <div className="space-y-3">
          {rows.map((w) => (
            <Card key={w.id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-[color:var(--sll-p-text)]">{w.name}</p>
                  <p className="text-sm text-muted-foreground">
                    Template {TEMPLATES[w.template_key].name} · criada em {new Date(w.created_at).toLocaleDateString('pt-BR')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={
                      'rounded-full border px-2 py-0.5 text-xs ' +
                      (w.status === 'active'
                        ? 'border-[color:var(--sll-b-brand)] text-[color:var(--sll-b-brand)]'
                        : 'text-muted-foreground')
                    }
                  >
                    {STATUS_LABEL[w.status]}
                  </span>
                  <Button type="button" variant="outline" size="sm" onClick={() => onOpen(w.id)}>
                    <Pencil className="mr-1 h-4 w-4" /> Editar
                  </Button>
                  <Button type="button" variant="outline" size="icon" disabled={busy} title="Duplicar" onClick={() => void handleDuplicate(w.id)}>
                    <Copy className="h-4 w-4" />
                  </Button>
                  <Button type="button" variant="outline" size="icon" disabled={busy} title="Excluir" onClick={() => handleDelete(w)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}