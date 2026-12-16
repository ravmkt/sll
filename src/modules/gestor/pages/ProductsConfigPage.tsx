import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Check, Layers, Loader2, Lock, Pencil, Plus, Save, Tag, Trash2, Warehouse as WarehouseIcon, X,
} from 'lucide-react';
import type { ElementType } from 'react';
import { useLoja } from '@/contexts/LojaContext';
import { cn } from '@/lib/utils';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { inputCls } from '@/components/products/Modal';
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

type ConfigTab = 'categorias' | 'variacoes' | 'depositos';

const SUGGESTED_TEMPLATES: { name: string; values: string[] }[] = [
  { name: 'Tamanho', values: ['PP', 'P', 'M', 'G', 'GG', 'XG'] },
  { name: 'Cor', values: ['Preto', 'Branco', 'Azul Marinho', 'Verde', 'Rosa'] },
  { name: 'Voltagem', values: ['110V', '220V', 'Bivolt'] },
];

export default function ProductsConfigPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const { can } = useGestorAccess();
  const [params, setParams] = useSearchParams();

  const canEdit = can('configuracoes', 'editar') || can('produtos', 'editar');
  const canEditStock = can('configuracoes', 'editar') || can('estoque', 'editar');

  const asked = params.get('aba') as ConfigTab | null;
  const tab: ConfigTab = asked === 'variacoes' || asked === 'depositos' ? asked : 'categorias';
  const setTab = (next: ConfigTab) => setParams(next === 'categorias' ? {} : { aba: next }, { replace: true });

  const [catCount, setCatCount] = useState<number | null>(null);
  const [catCreateOpen, setCatCreateOpen] = useState(false);

  const [presets, setPresets] = useState<VariationPreset[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal de Variações Pré-criadas
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [values, setValues] = useState<string[]>([]);
  const [draftVal, setDraftVal] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Modal & ações de Depósitos
  const [whModalOpen, setWhModalOpen] = useState(false);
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

  const openNewPreset = (template?: { name: string; values: string[] }) => {
    setEditingId(null);
    setName(template?.name ?? '');
    setValues(template?.values ? [...template.values] : []);
    setDraftVal('');
    setModalOpen(true);
  };

  const openEditPreset = (preset: VariationPreset) => {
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

  const handleSavePreset = async () => {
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

  const handleDeletePreset = async (preset: VariationPreset) => {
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
      setWhKind('physical');
      setWhModalOpen(false);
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

  const tabs: { key: ConfigTab; label: string; icon: ElementType; count: number | null }[] = [
    { key: 'categorias', label: 'Categorias', icon: Tag, count: catCount },
    { key: 'variacoes', label: 'Variações pré-criadas', icon: Layers, count: presets.length },
    { key: 'depositos', label: 'Depósitos', icon: WarehouseIcon, count: warehouses.length },
  ];

  const headerAction = () => {
    if (tab === 'categorias' && canEdit) {
      return (
        <button type="button" onClick={() => setCatCreateOpen(true)} className={sllBtnPrimary}>
          <Plus size={15} /> Nova categoria
        </button>
      );
    }
    if (tab === 'variacoes' && canEdit) {
      return (
        <button type="button" onClick={() => openNewPreset()} className={sllBtnPrimary}>
          <Plus size={15} /> Nova variação
        </button>
      );
    }
    if (tab === 'depositos' && canEditStock) {
      return (
        <button
          type="button"
          onClick={() => {
            setWhName('');
            setWhKind('physical');
            setWhModalOpen(true);
          }}
          className={sllBtnPrimary}
        >
          <Plus size={15} /> Novo depósito
        </button>
      );
    }
    return undefined;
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
        className="mb-0"
        title="Configurações de Produtos"
        subtitle="Organize categorias, grades de variações pré-criadas e depósitos físicos do seu catálogo."
        actions={headerAction()}
      />

      {/* Abas de navegação */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={cn(
                'inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition',
                active
                  ? 'bg-[color:var(--sll-b-brand)] text-white shadow-sm'
                  : 'border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-card-bg)] text-[color:var(--sll-p-text)] hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)]',
              )}
            >
              <Icon size={16} />
              <span>{t.label}</span>
              {t.count !== null && (
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-[11px] font-bold',
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-[color:var(--sll-b-bg-100)] text-[color:var(--sll-b-tx-400)]',
                  )}
                >
                  {t.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ==================== ABA 1: CATEGORIAS ==================== */}
      {tab === 'categorias' && (
        <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-card-bg)] p-5 shadow-sm">
          <div className="flex items-center gap-3 border-b border-[color:var(--sll-b-bd-200)] pb-4">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]">
              <Tag size={20} />
            </span>
            <div>
              <h2 className="text-base font-extrabold text-[color:var(--sll-p-text)]">Categorias do Catálogo</h2>
              <p className="text-xs text-[color:var(--sll-b-tx-400)]">
                Gerencie a árvore de categorias, vincule categorias dos canais de venda, regras fiscais e tags de clientes.
              </p>
            </div>
          </div>

          <CategoriesPanel
            canEdit={canEdit}
            embedded
            externalCreateOpen={catCreateOpen}
            onExternalCreateOpenChange={setCatCreateOpen}
            onCountChange={setCatCount}
          />
        </section>
      )}

      {/* ==================== ABA 2: VARIAÇÕES PRÉ-CRIADAS ==================== */}
      {tab === 'variacoes' && (
        <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-card-bg)] p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--sll-b-bd-200)] pb-4">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]">
                <Layers size={20} />
              </span>
              <div>
                <h2 className="text-base font-extrabold text-[color:var(--sll-p-text)]">Variações Pré-criadas</h2>
                <p className="text-xs text-[color:var(--sll-b-tx-400)]">
                  Grades reutilizáveis para aplicar em 1 clique ao cadastrar ou editar produtos com variação.
                </p>
              </div>
            </div>
          </div>

          {presets.length === 0 ? (
            <div className="space-y-4 rounded-2xl border border-dashed border-[color:var(--sll-b-bd-200)] p-8 text-center">
              <p className="text-sm font-semibold text-[color:var(--sll-p-text)]">
                Nenhuma variação pré-criada cadastrada ainda.
              </p>
              <p className="text-xs text-[color:var(--sll-b-tx-400)]">
                Crie uma grade personalizada ou comece com um dos modelos prontos abaixo:
              </p>
              {canEdit && (
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  {SUGGESTED_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.name}
                      type="button"
                      onClick={() => openNewPreset(tpl)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] px-3.5 py-2 text-xs font-bold text-[color:var(--sll-b-brand)] transition hover:bg-[color:var(--sll-b-brand)] hover:text-white"
                    >
                      <Plus size={13} /> {tpl.name} ({tpl.values.join(', ')})
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {presets.map((preset) => (
                <div
                  key={preset.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-extrabold text-[color:var(--sll-p-text)]">{preset.name}</h3>
                      <span className="rounded-full bg-[color:var(--sll-b-bg-0)] px-2.5 py-0.5 text-[10px] font-bold text-[color:var(--sll-b-tx-400)]">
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
                    <div className="flex items-center justify-end gap-2 border-t border-[color:var(--sll-b-bd-200)] pt-2.5">
                      <button
                        type="button"
                        onClick={() => openEditPreset(preset)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-[color:var(--sll-b-tx-300)] transition hover:bg-[color:var(--sll-b-bg-0)] hover:text-[color:var(--sll-b-brand)]"
                      >
                        <Pencil size={13} /> Editar
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === preset.id}
                        onClick={() => void handleDeletePreset(preset)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 dark:hover:bg-rose-950/30"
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
      )}

      {/* ==================== ABA 3: DEPÓSITOS ==================== */}
      {tab === 'depositos' && (
        <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-card-bg)] p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--sll-b-bd-200)] pb-4">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]">
                <WarehouseIcon size={20} />
              </span>
              <div>
                <h2 className="text-base font-extrabold text-[color:var(--sll-p-text)]">Depósitos de Estoque</h2>
                <p className="text-xs text-[color:var(--sll-b-tx-400)]">
                  Locais físicos de armazenamento. Por padrão, todo produto usa o depósito principal; depósitos extras são vinculados individualmente no produto.
                </p>
              </div>
            </div>
          </div>

          <div className="divide-y divide-[color:var(--sll-b-bd-200)] overflow-hidden rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)]">
            {warehouses.map((w) => (
              <div key={w.id} className="flex flex-wrap items-center gap-3 p-4">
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
                      className="cursor-pointer rounded-lg p-1.5 text-[color:var(--sll-b-tx-400)] hover:bg-[color:var(--sll-b-bg-100)]"
                      title="Cancelar"
                    >
                      <X size={16} />
                    </button>
                  </>
                ) : (
                  <>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p
                          className={cn(
                            'truncate text-sm font-bold text-[color:var(--sll-p-text)]',
                            !w.active && 'text-[color:var(--sll-b-tx-400)] line-through',
                          )}
                        >
                          {w.name}
                        </p>
                        {w.is_ecommerce && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[color:var(--sll-b-brand-soft)] px-2.5 py-0.5 text-[10px] font-bold text-[color:var(--sll-b-brand)]">
                            <Lock size={10} /> Principal · E-commerce
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-[color:var(--sll-b-tx-400)]">
                        {w.is_ecommerce
                          ? 'Aplicado automaticamente a todos os produtos da loja'
                          : w.kind === 'physical'
                            ? 'Loja física · vinculado sob demanda na aba Estoque do produto'
                            : 'Outro local · vinculado sob demanda na aba Estoque do produto'}
                      </p>
                    </div>

                    {canEditStock && (
                      <button
                        type="button"
                        onClick={() => {
                          setWhEditId(w.id);
                          setWhEditName(w.name);
                        }}
                        className="cursor-pointer rounded-lg p-1.5 text-[color:var(--sll-b-tx-400)] transition hover:bg-[color:var(--sll-b-bg-100)] hover:text-[color:var(--sll-b-brand)]"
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
              </div>
            ))}
          </div>

          <p className="text-[11px] text-[color:var(--sll-b-tx-400)]">
            Para desativar um depósito secundário, transfira o saldo dele antes na página de Estoque.
          </p>
        </section>
      )}

      {/* Modal: Nova / Editar Variação Pré-criada */}
      <SllModal
        open={modalOpen}
        onOpenChange={(o) => {
          if (!o && !saving) setModalOpen(false);
        }}
        title={editingId ? 'Editar variação pré-criada' : 'Nova variação pré-criada'}
        footer={
          <>
            <button type="button" onClick={() => setModalOpen(false)} disabled={saving} className={sllBtnGhost}>
              Cancelar
            </button>
            <button type="button" onClick={() => void handleSavePreset()} disabled={saving} className={sllBtnPrimary}>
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

      {/* Modal: Novo Depósito */}
      <SllModal
        open={whModalOpen}
        onOpenChange={(o) => {
          if (!o && !whBusy) setWhModalOpen(false);
        }}
        title="Novo depósito de estoque"
        footer={
          <>
            <button type="button" onClick={() => setWhModalOpen(false)} disabled={whBusy} className={sllBtnGhost}>
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleAddWarehouse}
              disabled={whBusy || !whName.trim()}
              className={sllBtnPrimary}
            >
              {whBusy ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
              Salvar depósito
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="wh-modal-name">Nome do depósito *</Label>
            <Input
              id="wh-modal-name"
              autoFocus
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

          <div className="space-y-1.5">
            <Label htmlFor="wh-modal-kind">Tipo de local</Label>
            <select
              id="wh-modal-kind"
              value={whKind}
              onChange={(e) => setWhKind(e.target.value as 'physical' | 'other')}
              className={cn(inputCls, 'cursor-pointer')}
            >
              <option value="physical">Loja física</option>
              <option value="other">Outro local</option>
            </select>
          </div>
        </div>
      </SllModal>
    </div>
  );
}

