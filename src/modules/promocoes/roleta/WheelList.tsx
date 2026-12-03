import { useCallback, useEffect, useState } from 'react';
import { Copy, Pencil, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import ConfirmDeleteModal from '@/components/common/ConfirmDeleteModal';
import {
  createWheel, deleteWheel, duplicateWheel, getWheel, listWheels, saveWheel, STATUS_LABEL, type Wheel,
} from './roletaService';
import { TEMPLATES, type TemplateKey } from './templates';
import { DeviceToggle, RoletaPopupPreview, SAMPLE_LABELS, type Device } from './RoletaPopupPreview';
import { RoletaTemplatesCarousel } from './RoletaTemplatesCarousel';
import { WheelEditor } from './WheelEditor';

interface Props {
  storeId: string;
  /** Mantido por compatibilidade: o editor abre em modal aqui dentro. */
  onOpen?: (id: string) => void;
}

const BTN_PRIMARY =
  'inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-md bg-[color:var(--sll-b-brand)] px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[color:var(--sll-b-brand-hover)] disabled:cursor-not-allowed disabled:opacity-50';
const TH = 'px-5 py-3 text-center text-xs font-semibold uppercase tracking-wide text-muted-foreground';
const ICON_BTN =
  'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-[color:var(--sll-p-text)] disabled:cursor-not-allowed disabled:opacity-40';

function TemplatePreviewModal({ tplKey, busy, onClose, onUse }: { tplKey: TemplateKey; busy: boolean; onClose: () => void; onUse: () => void }) {
  const [device, setDevice] = useState<Device>('desktop');
  const t = TEMPLATES[tplKey];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="flex h-[90vh] w-full max-w-[900px] flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl">
        <div className="flex items-center justify-between gap-3 px-6 py-4">
          <div className="flex items-center gap-3">
            <h2 className="text-xl font-extrabold text-[color:var(--sll-p-text)]">Visualizar Template: {t.name}</h2>
            <span className="rounded-md border px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-muted-foreground">Somente visualização</span>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="cursor-pointer text-muted-foreground hover:text-[color:var(--sll-p-text)]"><X size={24} /></button>
        </div>
        <div className="flex flex-1 flex-col items-center gap-4 overflow-y-auto border-y bg-muted/30 p-6">
          <DeviceToggle value={device} onChange={setDevice} />
          <RoletaPopupPreview style={t.style} labels={SAMPLE_LABELS} device={device} />
        </div>
        <div className="flex items-center justify-end gap-3 px-6 py-4">
          <Button type="button" variant="outline" onClick={onClose}>Fechar</Button>
          <button type="button" disabled={busy} onClick={onUse} className={BTN_PRIMARY}>
            {busy ? 'Criando...' : 'Usar este template'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function WheelList({ storeId }: Props) {
  const [rows, setRows] = useState<Wheel[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [previewKey, setPreviewKey] = useState<TemplateKey | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Wheel | null>(null);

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
      const w = await createWheel(storeId, 'Nova roleta');
      setEditingId(w.id);
    }, 'Não foi possível criar a roleta.');

  const handleUseTemplate = (key: TemplateKey) =>
    run(async () => {
      const w = await createWheel(storeId, `Roleta ${TEMPLATES[key].name}`);
      const r = await getWheel(w.id, storeId);
      await saveWheel({ ...r.wheel, template_key: key, style: { ...TEMPLATES[key].style } }, r.prizes);
      setPreviewKey(null);
      setEditingId(w.id);
    }, 'Não foi possível criar a roleta com este template.');

  const handleDuplicate = (id: string) =>
    run(async () => { await duplicateWheel(id, storeId); toast.success('Roleta duplicada.'); await load(); }, 'Erro ao duplicar.');

  const handleDelete = () => {
    if (!deleteTarget) return;
    const w = deleteTarget;
    void run(async () => {
      await deleteWheel(w.id, storeId);
      toast.success('Roleta excluída.');
      setDeleteTarget(null);
      await load();
    }, 'Erro ao excluir.');
  };

  const closeEditor = () => { setEditingId(null); void load(); };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-9 px-6 py-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[color:var(--sll-p-text)]">Roleta</h1>
        <p className="text-sm text-muted-foreground">Crie roletas de prêmios, capture leads e entregue cupons.</p>
      </div>

      <section className="space-y-4">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[color:var(--sll-p-text)]">Suas Roletas</h2>
            <p className="text-sm text-muted-foreground">Roletas criadas e salvas por você.</p>
          </div>
          <button type="button" disabled={busy} onClick={() => void handleCreate()} className={BTN_PRIMARY}>
            <Plus className="h-4 w-4" /> Criar Nova Roleta
          </button>
        </div>

        <div className="overflow-hidden rounded-xl border border-border/60 bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className={TH}>Roleta</th>
                <th className={TH}>Cor Principal</th>
                <th className={TH}>Status</th>
                <th className={TH}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={4} className="px-5 py-6 text-center text-muted-foreground">Carregando...</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={4} className="px-5 py-6 text-center text-muted-foreground">Nenhuma roleta criada ainda.</td></tr>
              ) : (
                rows.map((w) => (
                  <tr key={w.id} className="border-t border-border/40">
                    <td className="px-5 py-5 text-left">
                      <p className="truncate font-bold text-[color:var(--sll-p-text)]">{w.name}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Template {TEMPLATES[w.template_key]?.name ?? '-'} · criada em {new Date(w.created_at).toLocaleDateString('pt-BR')}
                      </p>
                    </td>
                    <td className="px-5 py-5 text-center">
                      <span className="inline-flex items-center gap-2 text-xs text-[color:var(--sll-p-text)]">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: w.style.button_bg }} />
                        {w.style.button_bg.toLowerCase()}
                      </span>
                    </td>
                    <td className="px-5 py-5 text-center">
                      <span className={'text-xs font-semibold ' + (w.status === 'active' ? 'text-[color:var(--sll-b-brand)]' : 'text-muted-foreground')}>
                        {STATUS_LABEL[w.status]}
                      </span>
                    </td>
                    <td className="px-5 py-5">
                      <div className="flex items-center justify-center gap-1">
                        <button type="button" title="Editar" className={ICON_BTN} onClick={() => setEditingId(w.id)}><Pencil className="h-4 w-4" /></button>
                        <button type="button" title="Duplicar" disabled={busy} className={ICON_BTN} onClick={() => void handleDuplicate(w.id)}><Copy className="h-4 w-4" /></button>
                        <button type="button" title="Excluir" disabled={busy} className={ICON_BTN} onClick={() => setDeleteTarget(w)}><Trash2 className="h-4 w-4" /></button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold text-[color:var(--sll-p-text)]">Templates</h2>
        <RoletaTemplatesCarousel onView={setPreviewKey} />
      </section>

      {previewKey && (
        <TemplatePreviewModal tplKey={previewKey} busy={busy} onClose={() => setPreviewKey(null)} onUse={() => void handleUseTemplate(previewKey)} />
      )}

      {editingId && <WheelEditor wheelId={editingId} storeId={storeId} onBack={closeEditor} />}

      <ConfirmDeleteModal
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="EXCLUIR ROLETA"
        itemName={deleteTarget?.name ?? ''}
        isDeleting={busy}
      />
    </div>
  );
}