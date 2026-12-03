// SLL-STATUS-VISUAL-V1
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
import OrderTypeTabs from '../components/OrderTypeTabs';
import type { OrderType } from '../services/statusTransitions';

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
  description: string; active: boolean; isCancel: boolean;
};

const EMPTY: Form = {
  id: null, name: '', tone: 'blue', stage: 'pending', color: '', description: '',
  active: true, isCancel: false,
};

const NEW_ID = '__new__';
const newRow = (): OrderStatus => ({
  id: NEW_ID, name: '', tone: 'blue', base_stage: 'pending', is_cancel: false, is_system: false,
  active: true, position: 9999, color_hex: null, description: null,
}) as unknown as OrderStatus;

// Toda celula tem a mesma altura e fica centralizada: a linha nao muda de tamanho ao editar.
const CELL = 'flex min-h-[2.5rem] items-center justify-center gap-2';
const iconBtn =
  'cursor-pointer rounded-lg p-1.5 text-[color:var(--sll-text-muted)] transition-colors hover:bg-[color:var(--sll-primary-soft)] hover:text-[color:var(--sll-primary)] disabled:cursor-not-allowed disabled:opacity-30';
const fieldCls = `${sllFieldCls} disabled:cursor-not-allowed disabled:opacity-60`;
// Valor neutro exigido por input[type=color] (dado, nao estilo estrutural).
const PICKER_FALLBACK = `#${'808080'}`;

const SUBTITLE: Record<OrderType, string> = {
  sale: 'Defina os status usados na lista de pedidos de venda. Os status padrão são protegidos e não podem ser editados nem removidos.',
  purchase: 'Status dos pedidos de compra (mercadoria comprada de fornecedores). Os status padrão são protegidos; crie os seus quando precisar.',
  production: 'Status dos pedidos de produção (fabricação). Os status padrão são protegidos; crie os seus quando precisar.',
  service: 'Status dos pedidos de serviço (orçamento, agendamento e execução). Os status padrão são protegidos; crie os seus quando precisar.',
};

export default function OrderStatusConfigPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const [list, setList] = useState<OrderStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<Form | null>(null);
  const [type, setType] = useState<OrderType>('sale');

  const load = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    try {
      setList(await listOrderStatuses(storeId, false, type));
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [storeId, type]);

  useEffect(() => { if (!lojaLoading) void load(); }, [lojaLoading, load]);
  useEffect(() => { setForm(null); setLoading(true); }, [type]);

  const openNew = () => setForm({ ...EMPTY });
  const openEdit = (s: OrderStatus) => {
    if (s.is_system) return;
    setForm({
      id: s.id, name: s.name, tone: s.tone, stage: s.base_stage ?? 'pending',
      color: s.color_hex ?? '', description: s.description ?? '',
      active: s.active, isCancel: s.is_cancel,
    });
  };
  const patchForm = (p: Partial<Form>) => setForm((f) => (f ? { ...f, ...p } : f));

  const submit = async () => {
    if (!form || !storeId) return;
    const name = form.name.trim();
    const hex = form.color ? normalizeHex(form.color) : null;
    if (name.length < 2 || name.length > 40) {
      showError('O nome deve ter entre 2 e 40 caracteres.');
      return;
    }
    setBusy(true);
    try {
      await saveOrderStatus(storeId, {
        id: form.id,
        name,
        tone: form.tone,
        base_stage: form.isCancel || type !== 'sale' ? null : form.stage,
        is_cancel: form.isCancel,
        active: form.active,
        color_hex: hex ?? null,
        description: form.description.trim() || null,
      }, type);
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
      await removeOrderStatus(storeId, s.id, type);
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
      key: 'name', header: 'Nome', className: 'w-[38%]',
      render: (s) => {
        if (!form || !isEditing(s)) {
          return (
            <div className={cn(CELL, !s.active && 'opacity-50')}>
              <OrderStatusTag name={s.name} tone={s.tone} colorHex={s.color_hex} />
            </div>
          );
        }
        return (
          <div className={CELL}>
            <input
              type="color" aria-label="Escolher cor"
              value={previewHex ?? PICKER_FALLBACK}
              onChange={(e) => patchForm({ color: e.target.value })}
              className="h-9 w-10 shrink-0 cursor-pointer rounded-lg border border-[color:var(--sll-b-input-border)] bg-transparent"
            />
            <input
              autoFocus className={cn(fieldCls, 'min-w-[10rem] max-w-[10rem]')} value={form.name} maxLength={40}
              placeholder="Nome do status"
              onChange={(e) => patchForm({ name: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submit();
                if (e.key === 'Escape') setForm(null);
              }}
            />
            <button
              type="button" className={cn(iconBtn, !form.color && 'invisible')} tabIndex={form.color ? 0 : -1}
              title="Usar cor padrão" onClick={() => patchForm({ color: '' })}
            >
              <RotateCcw size={15} />
            </button>
            <OrderStatusTag name={form.name.trim() || 'Status'} tone={form.tone} colorHex={previewHex} />
          </div>
        );
      },
    },
    {
      key: 'stage', header: 'Etapa', className: 'w-[26%]',
      render: (s) => {
        if (!form || !isEditing(s)) {
          return <div className={CELL}><span className="font-medium text-[color:var(--sll-text)]">{stageLabel(s)}</span></div>;
        }
        if (type !== 'sale') return <div className={CELL}><span className="text-[color:var(--sll-text-muted)]">—</span></div>;
        return (
          <div className={CELL}>
            <select
              className={cn(fieldCls, 'min-w-[9rem] max-w-[12rem]')} value={form.stage}
              disabled={form.isCancel}
              onChange={(e) => patchForm({ stage: e.target.value as BaseStage })}
            >
              {STAGES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
            </select>
          </div>
        );
      },
    },
    {
      key: 'type', header: 'Tipo', className: 'w-[20%]',
      render: (s) => (
        <div className={CELL}>
          {s.is_system ? (
            <span className="inline-flex items-center gap-1 font-semibold text-[color:var(--sll-text-muted)]">
              <Lock size={12} /> Padrão
            </span>
          ) : (
            <span className="font-semibold text-[color:var(--sll-text)]">Personalizado</span>
          )}
          {form && isEditing(s) ? (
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
      key: 'actions', header: 'Ações', className: 'w-[16%]',
      render: (s) => {
        if (form && isEditing(s)) {
          return (
            <div className={cn(CELL, 'gap-0.5')}>
              <button type="button" className={iconBtn} title="Salvar" disabled={busy} onClick={() => void submit()}>
                {busy ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
              </button>
              <button type="button" className={iconBtn} title="Cancelar" disabled={busy} onClick={() => setForm(null)}>
                <X size={16} />
              </button>
            </div>
          );
        }
        if (s.is_system) {
          return (
            <div className={CELL}>
              <span className="p-1.5 text-[color:var(--sll-text-muted)] opacity-60" title="Status padrão: protegido">
                <Lock size={16} />
              </span>
            </div>
          );
        }
        return (
          <div className={cn(CELL, 'gap-0.5')}>
            <button type="button" className={iconBtn} title="Editar" disabled={busy || !!form} onClick={() => openEdit(s)}>
              <Pencil size={16} />
            </button>
            <button
              type="button" className={cn(iconBtn, 'hover:text-[color:var(--sll-tag-red)]')}
              title="Remover" disabled={busy || !!form} onClick={() => void remove(s)}
            >
              <Trash2 size={16} />
            </button>
          </div>
        );
      },
    },
  ];

  if (lojaLoading) {
    return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" /></div>;
  }

  return (
    <div className="space-y-6">
      <SllPageHeader
        title="Status dos pedidos"
        subtitle={SUBTITLE[type]}
        actions={(
          <div className="flex flex-wrap items-center justify-end gap-2">
          <OrderTypeTabs value={type} onChange={setType} disabled={busy || !!form} />
          <button type="button" className={sllBtnPrimary} onClick={openNew} disabled={busy || !!form}>
            <Plus size={16} /> Criar novo status
          </button>
          </div>
        )}
      />
      {/* table-fixed: as colunas mantem a largura ao criar/editar */}
      <div className="[&_table]:table-fixed">
        <SllTable
          columns={columns}
          rows={rows}
          rowKey={(s) => s.id}
          loading={loading}
          empty="Nenhum status cadastrado."
          minWidth="56rem"
        />
      </div>
      <StatusTransitionsSection type={type} onTypeChange={setType} />
    </div>
  );
}