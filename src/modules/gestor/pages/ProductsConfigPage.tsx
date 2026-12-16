import { useCallback, useEffect, useState } from 'react';
import { Check, Layers, Loader2, Pencil, Plus, Save, Tag, Trash2, Warehouse as WarehouseIcon, X } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { cn } from '@/lib/utils';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { showError, showSuccess } from '@/utils/toast';
import { listWarehouses, saveWarehouse, type Warehouse } from '@/shared/products/lookups';
import CategoriesPanel from '../components/CategoriesPanel';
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
  const canEditStock = can('configuracoes', 'editar') || can('estoque', 'editar');

  const [presets, setPresets] = useState<VariationPreset[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [values, setValues] = useState<string[]>([]);
  const [draftVal, setDraftVal] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [whName, setWhName] = useState('');
  const [whKind, setWhKind] = useState<'physical' | 'other'>('physical');
  const [whBusy, setWhBusy] = useState(false);
  const [whEditId, setWhEditId] = useState<string | null>(null);
  const [whEditName, setWhEditName] = useState('');

  const load = useCallback(async () => {
    if (!storeId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [presetList, whList] = await Promise.all([
        listVariationPresets(storeId),
        listWarehouses(storeId),
      ]);
      setPresets(presetList);
      setWarehouses(whList);
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao carregar configurações de produtos.');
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

  const runWarehouseAction = async (fn: () => Promise<void>, successMsg: string) => {
    setWhBusy(true);
    try {
      await fn();
      showSuccess(successMsg);
      await load();
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao atualizar depósito.');
    } finally {
      setWhBusy(false);
    }
  };

  const handleAddWarehouse = () => {
    if (!storeId || !whName.trim()) return;
    void runWarehouseAction(async () => {
      await saveWarehouse(storeId, whName.trim(), whKind, null, true);
      setWhName('');
    }, 'Depósito adicionado com sucesso!');
  };

  const handleRenameWarehouse = (w: Warehouse) => {
    if (!storeId || !whEditName.trim()) return;
    void runWarehouseAction(async () => {
      await saveWarehouse(storeId, whEditName.trim(), w.kind, w.id, w.active);
      setWhEditId(null);
    }, 'Depósito renomeado!');
  };

  const handleToggleWarehouse = (w: Warehouse) => {
    if (!storeId) return;
    void runWarehouseAction(
      () => saveWarehouse(storeId, w.name, w.kind, w.id, !w.active),
      w.active ? 'Depósito desativado.' : 'Depósito ativado.',
    );
  };

  if (loading || lojaLoading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <SllPageHeader
        title="Configurações de Produtos"
        subtitle="Gerencie categorias do catálogo, grades de variações pré-criadas e os depósitos físicos onde o estoque é armazenado."
        actions={
          canEdit ? (
            <button type="button" onClick={() => openNew()} className={sllBtnPrimary}>
              <Plus size={15} /> Nova variação pré-criada
            </button>
          ) : undefined
        }
      />

      {/* ==================== SEÇÃO 1: CATEGORIAS ==================== */}
      <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]">
              <Tag size={20} />
            </span>
            <div>
              <h2 className="text-base font-extrabold text-slate-800 dark:text-white">Categorias de Produtos</h2>
              <p className="text-xs text-slate-500">
                Organize o catálogo, vincule categorias dos canais de venda, regras fiscais e tags de clientes.
              </p>
            </div>
          </div>
        </div>

        <CategoriesPanel canEdit={canEdit} embedded />
      </section>

      {/* ==================== SEÇÃO 2: VARIAÇÕES PRÉ-CRIADAS ==================== */}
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

      {/* ==================== SEÇÃO 3: DEPÓSITOS DE ESTOQUE ==================== */}
      <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]">
              <WarehouseIcon size={20} />
            </span>
            <div>
              <h2 className="text-base font-extrabold text-slate-800 dark:text-white">Depósitos de Estoque</h2>
              <p className="text-xs text-slate-500">
                Locais físicos onde os produtos ficam armazenados (estoque principal, loja física, consignado).
              </p>
            </div>
          </div>
        </div>

        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {warehouses.map((w) => (
            <li key={w.id} className="flex flex-wrap items-center gap-3 p-3.5">
              {whEditId === w.id ? (
                <>
                  <Input
                    autoFocus
                    value={whEditName}
                    onChange={(e) => setWhEditName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleRenameWarehouse(w);
                      if (e.key === 'Escape') setWhEditId(null);
                    }}
                    className="h-9 max-w-sm"
                  />
                  <button
                    type="button"
                    disabled={whBusy}
                    onClick={() => handleRenameWarehouse(w)}
                    className="cursor-pointer rounded-lg p-1.5 text-emerald-600 hover:bg-emerald-50"
                    title="Salvar"
                  >
                    <Check size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setWhEditId(null)}
                    className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                    title="Cancelar"
                  >
                    <X size={16} />
                  </button>
                </>
              ) : (
                <>
                  <div className="min-w-0 flex-1">
                    <p className={cn('truncate text-sm font-semibold text-slate-800 dark:text-white', !w.active && 'text-slate-400 line-through')}>
                      {w.name}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {w.is_ecommerce ? 'Depósito principal (alimenta o e-commerce)' : w.kind === 'physical' ? 'Loja física' : 'Outro local'}
                    </p>
                  </div>
                  {canEditStock && (
                    <button
                      type="button"
                      onClick={() => {
                        setWhEditId(w.id);
                        setWhEditName(w.name);
                      }}
                      className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-[color:var(--sll-b-brand)] dark:hover:bg-slate-800"
                      title="Renomear depósito"
                    >
                      <Pencil size={15} />
                    </button>
                  )}
                  {canEditStock && !w.is_ecommerce && (
                    <button
                      type="button"
                      disabled={whBusy}
                      onClick={() => handleToggleWarehouse(w)}
                      className={cn(
                        'cursor-pointer rounded-lg border px-2.5 py-1 text-[10px] font-bold uppercase transition',
                        w.active
                          ? 'border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]'
                          : 'border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-800/40 dark:bg-rose-950/30 dark:text-rose-400',
                      )}
                    >
                      {w.active ? 'Ativo' : 'Inativo'}
                    </button>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>

        {canEditStock && (
          <div className="flex flex-wrap items-end gap-2 pt-1">
            <div className="min-w-[14rem] flex-1 space-y-1.5">
              <Label htmlFor="wh-new-name">Novo depósito</Label>
              <Input
                id="wh-new-name"
                value={whName}
                placeholder="Ex.: Loja Centro, Estoque Secundário"
                onChange={(e) => setWhName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddWarehouse();
                  }
                }}
              />
            </div>
            <div className="w-44 space-y-1.5">
              <Label htmlFor="wh-new-kind">Tipo</Label>
              <select
                id="wh-new-kind"
                value={whKind}
                onChange={(e) => setWhKind(e.target.value as 'physical' | 'other')}
                className="h-10 w-full cursor-pointer rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="physical">Loja física</option>
                <option value="other">Outro</option>
              </select>
            </div>
            <button
              type="button"
              disabled={whBusy || !whName.trim()}
              onClick={handleAddWarehouse}
              className={sllBtnPrimary}
            >
              {whBusy ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
              Adicionar depósito
            </button>
          </div>
        )}

        <p className="text-[11px] text-slate-400">
          Para desativar um depósito secundário, transfira o saldo dele antes na tela de Estoque.
        </p>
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
