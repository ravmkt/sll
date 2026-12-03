import { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, Lock, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllTable } from '@/components/sll/SllTable';
import type { SllColumn } from '@/components/sll/SllTable';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnPrimary } from '@/components/sll/SllModal';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import OrderStatusTag from '../components/OrderStatusTag';
import { listOrderStatuses, removeOrderStatus, saveOrderStatus } from '../services/orderStatuses';
import type { BaseStage, OrderStatus, StatusTone } from '../services/orderStatuses';
import { normalizeHex } from '../services/statusColor';
import StatusTransitionsSection from '../components/StatusTransitionsSection';

const STAGES: { value: BaseStage; label: string }[] = [
  { value: 'pending', label: 'A separar' },
  { value: 'production', label: 'Em produção' },
  { value: 'separating', label: 'Separação' },
  { value: 'ready', label: 'Pronto' },
  { value: 'shipped', label: 'Enviado' },
  { value: 'out_for_delivery', label: 'Saiu para entrega' },
  { value: 'delivered', label: 'Entregue' },
  { value: 'completed', label: 'Finalizado' },
];

const stageLabel = (s: OrderStatus): string =>
  s.is_cancel ? 'Cancelamento' : (STAGES.find((x) => x.value === s.base_stage)?.label ?? '—');

type Form = {
  id: string | null; name: string; tone: StatusTone; stage: BaseStage; color: string;
  description: string; active: boolean; system: boolean; isCancel: boolean;
};

const EMPTY: Form = {
  id: null, name: '', tone: 'blue', stage: 'pending', color: '', description: '',
  active: true, system: false, isCancel: false,
};

const NEW_ID = '__new__';
const newRow = (): OrderStatus => ({
  id: NEW_ID, name: '', tone: 'blue', base_stage: 'pending', is_cancel: false, is_system: false,
  active: true, position: 9999, color_hex: null, description: null,
}) as unknown as OrderStatus;

const iconBtn =
  'cursor-pointer rounded-lg p-1.5 text-[color:var(--sll-text-muted)] transition-colors hover:bg-[color:var(--sll-primary-soft)] hover:text-[color:var(--sll-primary)] disabled:cursor-not-allowed disabled:opacity-30';
const fieldCls = `${sllFieldCls} disabled:cursor-not-allowed disabled:opacity-60`;
// Valor neutro exigido por input[type=color] (dado, nao estilo estrutural).
const PICKER_FALLBACK = `#${'808080'}`;

export default function OrderStatusConfigPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const [list, setList] = useState<OrderStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<Form | null>(null);

  const load = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    try {
      setList(await listOrderStatuses(storeId, false));
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => { if (!lojaLoading) void load(); }, [lojaLoading, load]);

  const openNew = () => setForm({ ...EMPTY });
  const openEdit = (s: OrderStatus) => setForm({
    id: s.id, name: s.name, tone: s.tone, stage: s.base_stage ?? 'pending',
    color: s.color_hex ?? '', description: s.description ?? '',
    active: s.active, system: s.is_system, isCancel: s.is_cancel,
  });
  const patchForm = (p: Partial<Form>) => setForm((f) => (f ? { ...f, ...p } : f));

  const submit = async () => {
    if (!form || !storeId) return;
    const name = form.name.trim();
    const hex = form.color ? normalizeHex(form.color) : null;
    if (!form.system && (name.length < 2 || name.length > 40)) {
      showError('O nome deve ter entre 2 e 40 caracteres.');
      return;
    }
    setBusy(true);
    try {
      await saveOrderStatus(storeId, {
        id: form.id,
        name,
        tone: form.tone,
        base_stage: form.isCancel ? null : form.stage,
        is_cancel: form.isCancel,
        active: form.active,
        color_hex: hex ?? null,
        description: form.description.trim() || null,
      });
      showSuccess(form.id ? 'Status atualizado.' : 'Status criado.');
      setForm(null);
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (s: OrderStatus) => {
    if (!storeId || s.is_system) return;
    if (!window.confirm(`Remover o status "${s.name}"?\nSe houver pedidos usando este status, ele será arquivado em vez de excluído.`)) return;
    setBusy(true);
    try {
      await removeOrderStatus(storeId, s.id);
      showSuccess('Status removido (ou arquivado, se estava em uso).');
      if (form?.id === s.id) setForm(null);
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const editingId = form ? (form.id ?? NEW_ID) : null;
  const isEditing = (s: OrderStatus) => !!form && s.id === editingId;
  const rows = form && form.id === null ? [...list, newRow()] : list;
  const previewHex = form?.color ? normalizeHex(form.color) : null;

  const columns: SllColumn<OrderStatus>[] = [
    {
      key: 'name', header: 'Nome',
      render: (s) => {
        if (!form || !isEditing(s)) {
          return (
            <div className={cn('mx-auto flex min-h-[2.75rem] w-[26rem] items-center justify-center', !s.active && 'opacity-50')}>
              <OrderStatusTag name={s.name} tone={s.tone} colorHex={s.color_hex} />
            </div>
          );
        }
        return (
          <div className="mx-auto flex min-h-[2.75rem] w-[26rem] items-center justify-center gap-2">
            <input
              type="color" aria-label="Escolher cor"
              value={previewHex ?? PICKER_FALLBACK}
              onChange={(e) => patchForm({ color: e.target.value })}
              className="h-9 w-10 shrink-0 cursor-pointer rounded-lg border border-[color:var(--sll-border)] bg-transparent"
            />
            <input
              autoFocus className={cn(fieldCls, 'min-w-0 flex-1')} value={form.name} maxLength={40}
              disabled={form.system} placeholder="Nome do status"
              onChange={(e) => patchForm({ name: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submit();
                if (e.key === 'Escape') setForm(null);
              }}
            />
            {form.color && (
              <button type="button" className={iconBtn} title="Usar cor padrão" onClick={() => patchForm({ color: '' })}>
                <RotateCcw size={15} />
              </button>
            )}
            <span className="shrink-0"><OrderStatusTag name={form.name.trim() || 'Status'} tone={form.tone} colorHex={previewHex} /></span>
          </div>
        );
      },
    },
    {
      key: 'stage', header: 'Etapa',
      render: (s) => {
        if (!form || !isEditing(s)) {
          return (
            <div className="mx-auto flex min-h-[2.75rem] w-44 items-center justify-center">
              <span className="font-medium text-[color:var(--sll-text)]">{stageLabel(s)}</span>
            </div>
          );
        }
        return (
          <select
            className={cn(fieldCls, 'mx-auto block w-44')} value={form.stage}
            disabled={form.system || form.isCancel}
            onChange={(e) => patchForm({ stage: e.target.value as BaseStage })}
          >
            {STAGES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
          </select>
        );
      },
    },
    {
      key: 'type', header: 'Tipo',
      render: (s) => (
        <div className="flex flex-col items-center gap-0.5">
          {s.is_system ? (
            <span className="inline-flex items-center gap-1 font-semibold text-[color:var(--sll-text-muted)]">
              <Lock size={12} /> Padrão
            </span>
          ) : (
            <span className="font-semibold text-[color:var(--sll-text)]">Personalizado</span>
          )}
          {form && isEditing(s) && !s.is_system ? (
            <label className="flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-[color:var(--sll-text-muted)]">
              <input
                type="checkbox" className="h-3.5 w-3.5 cursor-pointer accent-[color:var(--sll-b-brand)]"
                checked={form.active} onChange={(e) => patchForm({ active: e.target.checked })}
              />
              Ativo
            </label>
          ) : (
            !s.active && <span className="text-[10px] font-bold uppercase text-[color:var(--sll-text-muted)]">Inativo</span>
          )}
        </div>
      ),
    },
    {
      key: 'actions', header: 'Ações',
      render: (s) => {
        if (form && isEditing(s)) {
          return (
            <div className="flex items-center justify-center gap-0.5">
              <button type="button" className={iconBtn} title="Salvar" disabled={busy} onClick={() => void submit()}>
                {busy ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
              </button>
              <button type="button" className={iconBtn} title="Cancelar" disabled={busy} onClick={() => setForm(null)}>
                <X size={16} />
              </button>
            </div>
          );
        }
        return (
          <div className="flex items-center justify-center gap-0.5">
            {!s.is_system && (
              <button type="button" className={iconBtn} title="Editar" disabled={busy || !!form} onClick={() => openEdit(s)}>
              <Pencil size={16} />
            </button>
            )}
            {s.is_system ? (
              <span className="p-1.5 text-[color:var(--sll-text-muted)] opacity-60" title="Status padrão não pode ser removido">
                <Lock size={16} />
              </span>
            ) : (
              <button
                type="button" className={cn(iconBtn, 'hover:text-[color:var(--sll-tag-red)]')}
                title="Remover" disabled={busy || !!form} onClick={() => void remove(s)}
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>
        );
      },
    },
  ];

  if (lojaLoading) {
    return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" /></div>;
  }

  return (
    <div className="space-y-4">
      <SllPageHeader
        title="Status dos pedidos"
        subtitle="Defina os status usados na lista de pedidos. Os status padrão são protegidos e não podem ser editados nem removidos."
        actions={(
          <button type="button" className={sllBtnPrimary} onClick={openNew} disabled={busy || !!form}>
            <Plus size={16} /> Criar novo status
          </button>
        )}
      />
      <SllTable
        columns={columns}
        rows={rows}
        rowKey={(s) => s.id}
        loading={loading}
        empty="Nenhum status cadastrado."
        minWidth="56rem"
      />
      <StatusTransitionsSection />
    </div>
  );
}