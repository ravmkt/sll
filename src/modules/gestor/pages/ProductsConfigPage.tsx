import { useCallback, useEffect, useState } from 'react';
import { Layers, Loader2, Pencil, Plus, Save, Trash2, X } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { showError, showSuccess } from '@/utils/toast';
import { useGestorAccess } from '../hooks/useGestorAccess';
import {
  deleteVariationPreset,
  listVariationPresets,
  saveVariationPreset,
  type VariationPreset,
} from '@/services/variationPresetsService';

const SUGGESTED_TEMPLATES: { name: string; values: string[] }[] = [
  { name: 'Tamanho', values: ['PP', 'P', 'M', 'G', 'GG', 'XG'] },
  { name: 'Cor', values: ['Preto', 'Branco', 'Azul Marinho', 'Verde', 'Rosa'] },
  { name: 'Voltagem', values: ['110V', '220V', 'Bivolt'] },
];

export default function ProductsConfigPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const { can } = useGestorAccess();
  const canEdit = can('configuracoes', 'editar') || can('produtos', 'editar');

  const [presets, setPresets] = useState<VariationPreset[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [values, setValues] = useState<string[]>([]);
  const [draftVal, setDraftVal] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!storeId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setPresets(await listVariationPresets(storeId));
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao carregar variações pré-criadas.');
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    if (!lojaLoading) void load();
  }, [lojaLoading, load]);

  const openNew = (template?: { name: string; values: string[] }) => {
    setEditingId(null);
    setName(template?.name ?? '');
    setValues(template?.values ? [...template.values] : []);
    setDraftVal('');
    setModalOpen(true);
  };

  const openEdit = (preset: VariationPreset) => {
    setEditingId(preset.id);
    setName(preset.name);
    setValues([...preset.values]);
    setDraftVal('');
    setModalOpen(true);
  };

  const commitDraftValues = () => {
    const next = draftVal
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean);
    if (next.length > 0) {
      setValues((prev) => Array.from(new Set([...prev, ...next])));
    }
    setDraftVal('');
  };

  const handleSave = async () => {
    if (!storeId) return;
    const extra = draftVal
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean);
    const mergedValues = Array.from(new Set([...values, ...extra]));

    setSaving(true);
    try {
      await saveVariationPreset(storeId, {
        id: editingId ?? undefined,
        name,
        values: mergedValues,
        active: true,
      });
      showSuccess(editingId ? 'Variação pré-criada atualizada!' : 'Variação pré-criada salva!');
      setModalOpen(false);
      await load();
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao salvar variação.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (preset: VariationPreset) => {
    if (!storeId) return;
    if (!window.confirm(`Excluir o grupo de variação "${preset.name}"?`)) return;
    setDeletingId(preset.id);
    try {
      await deleteVariationPreset(storeId, preset.id);
      showSuccess('Variação pré-criada excluída.');
      await load();
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao excluir.');
    } finally {
      setDeletingId(null);
    }
  };

  if (loading || lojaLoading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <SllPageHeader
        title="Configurações de Produtos"
        subtitle="Cadastre grades e variações pré-criadas (como Tamanho, Cor ou Voltagem) para aplicar em 1 clique nos produtos."
        actions={
          canEdit ? (
            <button type="button" onClick={() => openNew()} className={sllBtnPrimary}>
              <Plus size={15} /> Nova variação pré-criada
            </button>
          ) : undefined
        }
      />

      <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]">
              <Layers size={20} />
            </span>
            <div>
              <h2 className="text-base font-extrabold text-slate-800 dark:text-white">Variações Pré-criadas</h2>
              <p className="text-xs text-slate-500">
                Ao cadastrar ou editar um produto com variações, você poderá selecionar qualquer grade abaixo sem precisar digitar tudo novamente.
              </p>
            </div>
          </div>
        </div>

        {presets.length === 0 ? (
          <div className="space-y-4 rounded-2xl border border-dashed border-slate-300 p-8 text-center dark:border-slate-700">
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              Nenhuma variação pré-criada cadastrada ainda.
            </p>
            <p className="text-xs text-slate-500">
              Crie uma grade personalizada ou comece com um dos modelos prontos abaixo:
            </p>
            {canEdit && (
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                {SUGGESTED_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.name}
                    type="button"
                    onClick={() => openNew(tpl)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] px-3.5 py-2 text-xs font-bold text-[color:var(--sll-b-brand)] transition hover:bg-[color:var(--sll-b-brand)] hover:text-white"
                  >
                    <Plus size={13} /> {tpl.name} ({tpl.values.join(', ')})
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {presets.map((preset) => (
              <div
                key={preset.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-900/50"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-slate-800 dark:text-white">{preset.name}</h3>
                    <span className="rounded-full bg-slate-200/80 px-2.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {preset.values.length} {preset.values.length === 1 ? 'opção' : 'opções'}
                    </span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {preset.values.map((val) => (
                      <span
                        key={val}
                        className="rounded-full border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] px-2.5 py-0.5 text-xs font-semibold text-[color:var(--sll-b-brand)]"
                      >
                        {val}
                      </span>
                    ))}
                  </div>
                </div>

                {canEdit && (
                  <div className="flex items-center justify-end gap-2 border-t border-slate-200/70 pt-2.5 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => openEdit(preset)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-200/70 hover:text-[color:var(--sll-b-brand)] dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <Pencil size={13} /> Editar
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === preset.id}
                      onClick={() => void handleDelete(preset)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    >
                      {deletingId === preset.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                      Excluir
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <SllModal
        open={modalOpen}
        onOpenChange={(o) => { if (!o && !saving) setModalOpen(false); }}
        title={editingId ? 'Editar variação pré-criada' : 'Nova variação pré-criada'}
        footer={
          <>
            <button type="button" onClick={() => setModalOpen(false)} disabled={saving} className={sllBtnGhost}>
              Cancelar
            </button>
            <button type="button" onClick={() => void handleSave()} disabled={saving} className={sllBtnPrimary}>
              {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
              Salvar variação
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="vp-name">Nome do atributo / variação *</Label>
            <Input
              id="vp-name"
              placeholder="Ex.: Tamanho, Cor, Voltagem, Tecido"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="vp-values">Opções (digite e pressione Enter ou vírgula) *</Label>
            <div className="flex gap-2">
              <Input
                id="vp-values"
                placeholder="Ex.: PP, P, M, G, GG"
                value={draftVal}
                onChange={(e) => setDraftVal(e.target.value)}
                onBlur={commitDraftValues}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    commitDraftValues();
                  }
                }}
              />
              <Button type="button" variant="outline" onClick={commitDraftValues} className="rounded-xl">
                Adicionar
              </Button>
            </div>

            {values.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-2">
                {values.map((v) => (
                  <span
                    key={v}
                    className="inline-flex items-center gap-1 rounded-full bg-[color:var(--sll-b-brand)] px-3 py-1 text-xs font-bold text-white"
                  >
                    {v}
                    <button
                      type="button"
                      onClick={() => setValues((prev) => prev.filter((x) => x !== v))}
                      className="cursor-pointer opacity-80 hover:opacity-100"
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </SllModal>
    </div>
  );
}
