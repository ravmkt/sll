import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, Lock, Pencil, Plus, Trash2 } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllTable } from '@/components/sll/SllTable';
import type { SllColumn } from '@/components/sll/SllTable';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import OrderStatusTag, { TONE_BG, TONE_LABEL, TONE_ORDER } from '../components/OrderStatusTag';
import {
  listOrderStatuses, removeOrderStatus, reorderOrderStatuses, saveOrderStatus,
} from '../services/orderStatuses';
import type { BaseStage, OrderStatus, StatusTone } from '../services/orderStatuses';
import { normalizeHex, parseColorInput } from '../services/statusColor';

const STAGES: { value: BaseStage; label: string }[] = [
  { value: 'pending', label: 'Pendente' },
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

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const iconBtn =
  'cursor-pointer rounded-lg p-1.5 text-[color:var(--sll-text-muted)] transition-colors hover:bg-[color:var(--sll-primary-soft)] hover:text-[color:var(--sll-primary)] disabled:cursor-not-allowed disabled:opacity-30';
const fieldCls = `${sllFieldCls} disabled:cursor-not-allowed disabled:opacity-60`;

export default function OrderStatusConfigPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const [rows, setRows] = useState<OrderStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<Form | null>(null);

  const load = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    try {
      setRows(await listOrderStatuses(storeId, false));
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
    const description = form.description.trim();
    const colorTxt = form.color.trim();
    const hex = colorTxt ? parseColorInput(colorTxt) : null;
    if (!form.system) {
      if (name.length < 2 || name.length > 40) { showError('O nome deve ter entre 2 e 40 caracteres.'); return; }
      if (description.length > 200) { showError('A descrição pode ter no máximo 200 caracteres.'); return; }
      if (colorTxt && !hex) { showError('Cor inválida. Use HEX (#ff8800) ou RGB (255,136,0).'); return; }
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
        color_hex: form.system ? (normalizeHex(form.color) ?? null) : hex,
        description: description || null,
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

  const move = async (idx: number, dir: -1 | 1) => {
    if (!storeId) return;
    const j = idx + dir;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[idx], next[j]] = [next[j], next[idx]];
    setRows(next);
    try {
      await reorderOrderStatuses(storeId, next.map((r) => r.id));
    } catch (e) {
      showError((e as Error).message);
      await load();
    }
  };

  const columns: SllColumn<OrderStatus>[] = [
    {
      key: 'name', header: 'Nome',
      render: (s) => (
        <div className={cn('flex justify-center', !s.active && 'opacity-50')}>
          <OrderStatusTag name={s.name} tone={s.tone} colorHex={s.color_hex} />
        </div>
      ),
    },
    { key: 'stage', header: 'Etapa', render: (s) => <span className="font-medium text-[color:var(--sll-text)]">{stageLabel(s)}</span> },
    {
      key: 'desc', header: 'Descrição', className: 'max-w-[22rem]',
      render: (s) => <span className="text-[color:var(--sll-text-muted)]">{s.description?.trim() || '—'}</span>,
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
          {!s.active && <span className="text-[10px] font-bold uppercase text-[color:var(--sll-text-muted)]">Inativo</span>}
        </div>
      ),
    },
    {
      key: 'actions', header: 'Ações',
      render: (s) => {
        const idx = rows.findIndex((r) => r.id === s.id);
        return (
          <div className="flex items-center justify-center gap-0.5">
            <button type="button" className={iconBtn} title="Subir" disabled={busy || idx <= 0} onClick={() => void move(idx, -1)}><ChevronUp size={16} /></button>
            <button type="button" className={iconBtn} title="Descer" disabled={busy || idx >= rows.length - 1} onClick={() => void move(idx, 1)}><ChevronDown size={16} /></button>
            <button type="button" className={iconBtn} title="Editar" disabled={busy} onClick={() => openEdit(s)}><Pencil size={16} /></button>
            {s.is_system ? (
              <span className="p-1.5 text-[color:var(--sll-text-muted)] opacity-60" title="Status padrão não pode ser removido"><Lock size={16} /></span>
            ) : (
              <button type="button" className={cn(iconBtn, 'hover:text-[color:var(--sll-tag-red)]')} title="Remover" disabled={busy} onClick={() => void remove(s)}><Trash2 size={16} /></button>
            )}
          </div>
        );
      },
    },
  ];

  if (lojaLoading) {
    return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" /></div>;
  }

  const previewHex = form ? normalizeHex(parseColorInput(form.color)) : null;

  return (
    <div className="space-y-4">
      <SllPageHeader
        title="Status dos pedidos"
        subtitle="Defina os status usados na lista de pedidos. Os status padrão são protegidos: só a cor da tag pode ser alterada."
        actions={(
          <button type="button" className={sllBtnPrimary} onClick={openNew} disabled={busy || !!form}>
            <Plus size={16} /> Criar novo status
          </button>
        )}
      />

      {form && (
        <section className={cardCls}>
          <h3 className="sll-card-title">{form.id ? (form.system ? 'Editar status padrão' : 'Editar status') : 'Novo status'}</h3>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <SllField label="Nome (2 a 40 caracteres)">
              <input className={fieldCls} value={form.name} maxLength={40} disabled={form.system}
                onChange={(e) => patchForm({ name: e.target.value })} placeholder="Ex.: Aguardando arte" />
            </SllField>
            <SllField label="Etapa base">
              <select className={fieldCls} value={form.stage} disabled={form.system || form.isCancel}
                onChange={(e) => patchForm({ stage: e.target.value as BaseStage })}>
                {STAGES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </SllField>
            <SllField label={`Descrição (${form.description.length}/200)`} className="md:col-span-2">
              <textarea className={fieldCls} rows={2} maxLength={200} value={form.description} disabled={form.system}
                onChange={(e) => patchForm({ description: e.target.value })} placeholder="Quando este status deve ser usado" />
            </SllField>
          </div>

          <div className="mt-3">
            <span className="text-sm font-semibold text-[color:var(--sll-text)]">Cor da tag</span>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {TONE_ORDER.map((t) => (
                <button key={t} type="button" title={TONE_LABEL[t]}
                  onClick={() => patchForm({ tone: t, color: '' })}
                  className={cn(
                    'h-7 w-7 cursor-pointer rounded-full border border-[color:var(--sll-border)] transition',
                    TONE_BG[t],
                    form.tone === t && !previewHex && 'ring-2 ring-[color:var(--sll-b-brand)] ring-offset-2',
                  )}
                />
              ))}
            </div>
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <SllField label="Cor personalizada (HEX ou RGB)" className="w-60">
                <input className={fieldCls} value={form.color} disabled={form.system}
                  onChange={(e) => patchForm({ color: e.target.value })} placeholder="#ff8800 ou 255,136,0" />
              </SllField>
              <input type="color" aria-label="Escolher cor" disabled={form.system}
                value={previewHex ?? '#808080'}
                onChange={(e) => patchForm({ color: e.target.value })}
                className="h-9 w-12 cursor-pointer rounded-lg border border-[color:var(--sll-border)] bg-transparent disabled:cursor-not-allowed disabled:opacity-60" />
              {form.color && !form.system && (
                <button type="button" className={sllBtnGhost} onClick={() => patchForm({ color: '' })}>Usar cor padrão</button>
              )}
              <div className="ml-auto flex items-center gap-2">
                <span className="text-xs font-semibold text-[color:var(--sll-text-muted)]">Prévia</span>
                <OrderStatusTag name={form.name.trim() || 'Status'} tone={form.tone} colorHex={previewHex} />
              </div>
            </div>
          </div>

          {!form.system && (
            <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm font-semibold text-[color:var(--sll-text)]">
              <input type="checkbox" className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
                checked={form.active} onChange={(e) => patchForm({ active: e.target.checked })} />
              Ativo (disponível para selecionar nos pedidos)
            </label>
          )}

          {form.id && (
            <p className="mt-3 text-xs text-[color:var(--sll-text-muted)]">
              A etapa base não pode ser alterada quando já existem pedidos com este status.
            </p>
          )}

          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className={sllBtnGhost} disabled={busy} onClick={() => setForm(null)}>Cancelar</button>
            <button type="button" className={sllBtnPrimary} disabled={busy} onClick={() => void submit()}>
              {busy && <Loader2 size={15} className="animate-spin" />}Salvar
            </button>
          </div>
        </section>
      )}

      <SllTable
        columns={columns}
        rows={rows}
        rowKey={(s) => s.id}
        loading={loading}
        empty="Nenhum status cadastrado."
        minWidth="48rem"
      />
    </div>
  );
}