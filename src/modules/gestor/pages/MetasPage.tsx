import { useShowMigrated } from '../context/ShowMigratedContext';
import { useCallback, useEffect, useState, useRef } from 'react';
import { Loader2, Pencil, Plus, Target, Trash2 } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import { listCommissionMembers, type CommissionMember } from '../services/pdvComissao';
import {
  deleteSalesGoal, getMonthOrdersActuals, listSalesGoals, upsertSalesGoal, type SalesGoal,
} from '../services/custosMetas';

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-xs';
const brl = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export default function MetasPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const [monthRef, setMonthRef] = useState(() => new Date().toISOString().slice(0, 7));
  const [goals, setGoals] = useState<SalesGoal[]>([]);
  const [members, setMembers] = useState<CommissionMember[]>([]);
  const [actualNative, setActualNative] = useState<{ totalRevenue: number; totalOrders: number; bySeller: Record<string, { revenue: number; orders: number }> }>({ totalRevenue: 0, totalOrders: 0, bySeller: {} });
  const [actualWithLegacy, setActualWithLegacy] = useState<{ totalRevenue: number; totalOrders: number; bySeller: Record<string, { revenue: number; orders: number }> }>({ totalRevenue: 0, totalOrders: 0, bySeller: {} });
  const [loading, setLoading] = useState(true);
  const metasReqRef = useRef(0);
  const prevStoreIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (prevStoreIdRef.current !== storeId) {
      prevStoreIdRef.current = storeId ?? null;
      metasReqRef.current += 1;
      setGoals([]);
      setActualNative({ totalRevenue: 0, totalOrders: 0, bySeller: {} });
      setActualWithLegacy({ totalRevenue: 0, totalOrders: 0, bySeller: {} });
      setLoading(true);
    }
  }, [storeId]);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [scopeType, setScopeType] = useState<'loja' | 'vendedor'>('loja');
  const [sellerId, setSellerId] = useState('');
  const [targetRev, setTargetRev] = useState('');
  const [targetOrd, setTargetOrd] = useState('');
  const { showMigrated: includeLegacy, setShowMigrated: setIncludeLegacy } = useShowMigrated();
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (lojaLoading) return;
    if (!storeId) { setGoals([]); setLoading(false); return; }
    const reqId = ++metasReqRef.current;
    setLoading(true);
    try {
      const [gList, mem, actNoLeg, actLeg] = await Promise.all([
        listSalesGoals(storeId, monthRef),
        listCommissionMembers(storeId).catch(() => [] as CommissionMember[]),
        getMonthOrdersActuals(storeId, monthRef, false),
        getMonthOrdersActuals(storeId, monthRef, true),
      ]);
      if (reqId !== metasReqRef.current) return;
      setGoals(gList);
      setMembers(mem.filter((m) => m.user_id));
      setActualNative(actNoLeg);
      setActualWithLegacy(actLeg);
    } catch (e) {
      if (reqId === metasReqRef.current) showError((e as Error).message || 'Erro ao carregar metas.');
    } finally {
      if (reqId === metasReqRef.current) setLoading(false);
    }
  }, [storeId, lojaLoading, monthRef]);

  useEffect(() => { if (!lojaLoading) void load(); }, [lojaLoading, load]);

  const openNew = () => {
    setEditingId(undefined);
    setScopeType('loja');
    setSellerId(members[0]?.user_id || '');
    setTargetRev('');
    setTargetOrd('');
    setIncludeLegacy(false);
    setNotes('');
    setModalOpen(true);
  };

  const openEdit = (g: SalesGoal) => {
    setEditingId(g.id);
    setScopeType(g.scope_type);
    setSellerId(g.seller_id || '');
    setTargetRev(String(g.target_revenue));
    setTargetOrd(String(g.target_orders));
    setIncludeLegacy(g.include_legacy);
    setNotes(g.notes || '');
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!storeId) return;
    if (scopeType === 'vendedor' && !sellerId) {
      showError('Selecione um vendedor.');
      return;
    }
    setSaving(true);
    try {
      const sellerObj = members.find((m) => m.user_id === sellerId);
      await upsertSalesGoal(storeId, {
        id: editingId,
        month_ref: monthRef,
        scope_type: scopeType,
        seller_id: scopeType === 'vendedor' ? sellerId : null,
        seller_name: scopeType === 'vendedor' ? (sellerObj?.name || 'Vendedor') : null,
        target_revenue: Number(targetRev.replace(',', '.') || 0),
        target_orders: Number(targetOrd || 0),
        include_legacy: includeLegacy,
        notes,
      });
      showSuccess('Meta salva.');
      setModalOpen(false);
      await load();
    } catch (e) {
      showError((e as Error).message || 'Erro ao salvar meta.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!storeId) return;
    try {
      await deleteSalesGoal(storeId, id);
      showSuccess('Meta excluída.');
      await load();
    } catch (e) {
      showError((e as Error).message || 'Erro ao excluir meta.');
    }
  };

  return (
    <div className="space-y-5 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SllPageHeader
          className="mb-0"
          title="Metas"
          subtitle="Defina metas mensais para a loja e para cada vendedor e acompanhe o atingimento em tempo real."
        />
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={monthRef}
            onChange={(e) => setMonthRef(e.target.value)}
            className={sllFieldCls + ' !w-40 !py-2 !text-xs'}
          />
          <button type="button" onClick={openNew} className={sllBtnPrimary}>
            <Plus size={15} /> Nova meta
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-[color:var(--sll-text-muted)]"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /> Carregando...</div>
      ) : goals.length === 0 ? (
        <div className={cn(cardCls, 'flex flex-col items-center justify-center py-12 text-center')}>
          <Target size={28} className="mb-2 text-[color:var(--sll-b-brand)]" />
          <p className="text-sm font-bold text-[color:var(--sll-text)]">Nenhuma meta cadastrada para {monthRef}</p>
          <p className="mt-1 text-xs text-[color:var(--sll-text-muted)]">Crie metas para a loja inteira ou individuais por vendedor.</p>
          <button type="button" onClick={openNew} className={sllBtnPrimary + ' mt-4'}>
            <Plus size={14} /> Criar primeira meta
          </button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {goals.map((g) => {
            const src = g.include_legacy ? actualWithLegacy : actualNative;
            const realizedRev = g.scope_type === 'loja' ? src.totalRevenue : (src.bySeller[g.seller_id || '']?.revenue ?? 0);
            const realizedOrd = g.scope_type === 'loja' ? src.totalOrders : (src.bySeller[g.seller_id || '']?.orders ?? 0);
            const pctRev = g.target_revenue > 0 ? Math.min(100, (realizedRev / g.target_revenue) * 100) : 0;
            const rawPctRev = g.target_revenue > 0 ? (realizedRev / g.target_revenue) * 100 : 0;
            const pctOrd = g.target_orders > 0 ? Math.min(100, (realizedOrd / g.target_orders) * 100) : 0;
            const rawPctOrd = g.target_orders > 0 ? (realizedOrd / g.target_orders) * 100 : 0;

            return (
              <div key={g.id} className={cardCls}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold uppercase', g.scope_type === 'loja' ? 'bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300')}>
                      {g.scope_type === 'loja' ? 'Meta da Loja' : 'Meta Vendedor'}
                    </span>
                    <h3 className="mt-1.5 font-bold text-[color:var(--sll-text)] text-[13px] font-bold uppercase tracking-wide text-[color:var(--sll-text)]">
                      {g.scope_type === 'loja' ? 'Faturamento Geral da Loja' : g.seller_name}
                    </h3>
                    <p className="text-[11px] text-[color:var(--sll-text-muted)]">
                      Mês {g.month_ref} · {g.include_legacy ? 'Base atual + histórico migrado' : 'Base atual'}
                    </p>
                  </div>
                  <div className="flex gap-1">
                    <button type="button" onClick={() => openEdit(g)} className={sllBtnGhost + ' !p-1.5'} title="Editar"><Pencil size={13} /></button>
                    <button type="button" onClick={() => void handleDelete(g.id)} className={sllBtnGhost + ' !p-1.5 text-rose-600'} title="Excluir"><Trash2 size={13} /></button>
                  </div>
                </div>

                {g.target_revenue > 0 && (
                  <div className="mt-4">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[color:var(--sll-text)]">Receita: {brl(realizedRev)} de {brl(g.target_revenue)}</span>
                      <span className={cn('font-black', rawPctRev >= 100 ? 'text-emerald-600' : 'text-[color:var(--sll-b-brand)]')}>{rawPctRev.toFixed(1)}%</span>
                    </div>
                    <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div className={cn('h-full rounded-full transition-all', rawPctRev >= 100 ? 'bg-emerald-500' : 'bg-[color:var(--sll-b-brand)]')} style={{ width: `${pctRev}%` }} />
                    </div>
                  </div>
                )}

                {g.target_orders > 0 && (
                  <div className="mt-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[color:var(--sll-text)]">Pedidos: {realizedOrd} de {g.target_orders}</span>
                      <span className={cn('font-black', rawPctOrd >= 100 ? 'text-emerald-600' : 'text-[color:var(--sll-b-brand)]')}>{rawPctOrd.toFixed(1)}%</span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div className={cn('h-full rounded-full transition-all', rawPctOrd >= 100 ? 'bg-emerald-500' : 'bg-[color:var(--sll-b-brand)]')} style={{ width: `${pctOrd}%` }} />
                    </div>
                  </div>
                )}

                {g.notes && <p className="mt-3 text-[11px] text-[color:var(--sll-text-muted)]">{g.notes}</p>}
              </div>
            );
          })}
        </div>
      )}

      <SllModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={editingId ? 'Editar meta' : 'Nova meta'}
        size="md"
        footer={
          <div className="flex w-full justify-end gap-2">
            <button type="button" onClick={() => setModalOpen(false)} className={sllBtnGhost}>Cancelar</button>
            <button type="button" onClick={() => void handleSave()} disabled={saving} className={sllBtnPrimary}>
              {saving ? 'Salvando...' : 'Salvar meta'}
            </button>
          </div>
        }
      >
        <div className="space-y-3 text-xs">
          <SllField label="Escopo da meta">
            <select className={sllFieldCls} value={scopeType} onChange={(e) => setScopeType(e.target.value as 'loja' | 'vendedor')}>
              <option value="loja">Loja inteira</option>
              <option value="vendedor">Vendedor específico</option>
            </select>
          </SllField>

          {scopeType === 'vendedor' && (
            <SllField label="Vendedor">
              <select className={sllFieldCls} value={sellerId} onChange={(e) => setSellerId(e.target.value)}>
                {members.map((m) => (
                  <option key={m.id} value={m.user_id || ''}>{m.name}</option>
                ))}
              </select>
            </SllField>
          )}

          <div className="grid grid-cols-2 gap-3">
            <SllField label="Meta de faturamento (R$)">
              <input type="number" step="0.01" value={targetRev} onChange={(e) => setTargetRev(e.target.value)} placeholder="50000" className={sllFieldCls} />
            </SllField>
            <SllField label="Meta de pedidos (qtd)">
              <input type="number" value={targetOrd} onChange={(e) => setTargetOrd(e.target.value)} placeholder="200" className={sllFieldCls} />
            </SllField>
          </div>

          <label className="flex cursor-pointer items-center gap-2 pt-1">
            <input type="checkbox" checked={includeLegacy} onChange={(e) => setIncludeLegacy(e.target.checked)} className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]" />
            <span>Incluir pedidos migrados (Bling/Legado) no cálculo</span>
          </label>

          <SllField label="Observação (opcional)">
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex.: Campanha de fim de ano" className={sllFieldCls} />
          </SllField>
        </div>
      </SllModal>
    </div>
  );
}

