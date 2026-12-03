import { useCallback, useEffect, useState } from 'react';
import { Copy, Pencil, Plus, Star, Trash2, X } from 'lucide-react';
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
  'inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[color:var(--sll-b-brand)] px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[color:var(--sll-b-brand-hover)] disabled:cursor-not-allowed disabled:opacity-50';
const TH = 'px-6 py-3 text-center';
const TD = 'px-6 py-4';
const ICON_BTN =
  'cursor-pointer p-2 text-[color:var(--sll-tbl-muted)] transition-colors disabled:cursor-not-allowed disabled:opacity-40';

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
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[color:var(--sll-p-text)]">Roleta</h1>
        <p className="text-sm text-[color:var(--sll-tbl-sub)]">Crie roletas de prêmios, capture leads e entregue cupons.</p>
      </div>

      <section>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-[color:var(--sll-p-text)]">Suas Roletas</h3>
            <p className="text-sm text-[color:var(--sll-tbl-sub)]">Roletas criadas e salvas por você.</p>
          </div>
          <button type="button" disabled={busy} onClick={() => void handleCreate()} className={BTN_PRIMARY}>
            <Plus size={16} /> Criar Nova Roleta
          </button>
        </div>

        <div className="overflow-hidden rounded-xl border border-[color:var(--sll-tbl-border)] bg-[color:var(--sll-tbl-bg)]">
          {loading ? (
            <div className="p-8 text-center text-sm text-[color:var(--sll-tbl-sub)]">Carregando...</div>
          ) : rows.length === 0 ? (
            <div className="p-8 text-center text-sm text-[color:var(--sll-tbl-sub)]">Nenhuma roleta criada ainda.</div>
          ) : (
            <table className="w-full text-left">
              <thead className="bg-[color:var(--sll-tbl-head)] text-xs font-bold uppercase text-[color:var(--sll-tbl-sub)]">
                <tr>
                  <th className={TH}>Roleta</th>
                  <th className={TH}>Cor Principal</th>
                  <th className={TH}>Status</th>
                  <th className={TH}>Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[color:var(--sll-tbl-divider)]">
                {rows.map((w) => (
                  <tr key={w.id} className="transition-colors hover:bg-[color:var(--sll-tbl-hover)]">
                    <td className={TD}>
                      <div className="truncate font-bold text-[color:var(--sll-p-text)]">{w.name}</div>
                      <div className="mt-0.5 text-xs text-[color:var(--sll-tbl-sub)]">
                        Template {TEMPLATES[w.template_key]?.name ?? '-'} · criada em {new Date(w.created_at).toLocaleDateString('pt-BR')}
                      </div>
                    </td>
                    <td className={TD + ' text-center'}>
                      <span className="inline-flex items-center gap-2 text-sm text-[color:var(--sll-tbl-text)]">
                        <span className="h-3 w-3 rounded-full shadow-sm" style={{ backgroundColor: w.style.button_bg }} />
                        {w.style.button_bg.toLowerCase()}
                      </span>
                    </td>
                    <td className={TD + ' text-center'}>
                      {w.status === 'active' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[color:var(--sll-b-brand-soft)] px-3 py-1 text-[11px] font-black uppercase text-[color:var(--sll-b-brand)]">
                          <Star size={12} className="fill-[color:var(--sll-b-brand)]" /> {STATUS_LABEL[w.status]}
                        </span>
                      ) : (
                        <span className="text-xs font-bold text-[color:var(--sll-tbl-muted)]">{STATUS_LABEL[w.status]}</span>
                      )}
                    </td>
                    <td className={TD + ' text-center'}>
                      <button type="button" title="Editar" className={ICON_BTN + ' hover:text-[color:var(--sll-b-brand)]'} onClick={() => setEditingId(w.id)}><Pencil size={16} /></button>
                      <button type="button" title="Duplicar" disabled={busy} className={ICON_BTN + ' hover:text-[color:var(--sll-b-brand)]'} onClick={() => void handleDuplicate(w.id)}><Copy size={16} /></button>
                      <button type="button" title="Excluir" disabled={busy} className={ICON_BTN + ' hover:text-[color:var(--sll-danger)]'} onClick={() => setDeleteTarget(w)}><Trash2 size={16} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section className="space-y-2">
        <div>
          <h3 className="text-lg font-bold text-[color:var(--sll-p-text)]">Templates</h3>
        </div>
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