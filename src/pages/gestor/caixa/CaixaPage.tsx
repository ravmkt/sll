import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Search, ShieldAlert } from 'lucide-react';
import { SllPageHeader } from '../../../components/sll/SllPageHeader';
import { SllCard } from '../../../components/sll/SllCard';
import { SllButton } from '../../../components/sll/SllButton';
import { useLoja } from '@/contexts/LojaContext';
import { useGestorAccess } from '../../../modules/gestor/hooks/useGestorAccess';
import { useCashUrlState } from '../../../hooks/gestor/caixa/useCashUrlState';
import { useCashControl } from '../../../hooks/gestor/caixa/useCashControl';
import { CashStatusBar } from '../../../components/gestor/caixa/CashStatusBar';
import { CashKpiGrid } from '../../../components/gestor/caixa/CashKpiGrid';
import { PaymentMethodBreakdown } from '../../../components/gestor/caixa/PaymentMethodBreakdown';
import { CashMovementsTable } from '../../../components/gestor/caixa/CashMovementsTable';
import { CashMovementDrawer } from '../../../components/gestor/caixa/CashMovementDrawer';
import { CashOpenModal } from '../../../components/gestor/caixa/CashOpenModal';
import { CashMovementModal } from '../../../components/gestor/caixa/CashMovementModal';
import { CashCloseModal } from '../../../components/gestor/caixa/CashCloseModal';
import { CashSessionDetail } from '../../../components/gestor/caixa/CashSessionDetail';
import { CashExportMenu } from '../../../components/gestor/caixa/CashExportMenu';
import type { CashActionPermission, CashMovement, CashSession, CashTabKey } from '../../../types/cashControl';
import {
  formatBRLFromCents,
  formatDateTimeSP,
  formatTimeSP,
  MOVEMENT_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
  SESSION_STATUS_LABELS,
} from '../../../services/gestor/caixa/cashFormat';
import { createCashRegister, queryCashMovements } from '../../../services/gestor/caixa/cashService';

export default function CaixaPage() {
  const { store, storeId: ctxStoreId, loading: lojaLoading } = useLoja();
  const access = useGestorAccess();

  const storeId: string | null = ctxStoreId ?? store?.id ?? null;
  const storeName: string = store?.nome ?? store?.name ?? 'Loja';

  const canAction = useCallback(
    (action: CashActionPermission): boolean => {
      if (typeof access?.can === 'function') {
        return Boolean(access.can('caixa', action));
      }
      return true;
    },
    [access]
  );

  const { filters, setFilters, resetFilters } = useCashUrlState();
  const {
    registers,
    sessions,
    activeSession,
    summary,
    recentMovements,
    categories,
    loading,
    error,
    refresh,
  } = useCashControl({
    storeId,
    selectedRegisterId: filters.caixa,
  });

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [openModalVisible, setOpenModalVisible] = useState(false);
  const [closeModalVisible, setCloseModalVisible] = useState(false);
  const [movementModalMode, setMovementModalMode] = useState<'sangria' | 'suprimento' | 'despesa' | null>(null);
  const [selectedMovement, setSelectedMovement] = useState<CashMovement | null>(null);
  const [selectedSessionDetail, setSelectedSessionDetail] = useState<CashSession | null>(null);

  const [newRegisterName, setNewRegisterName] = useState('');
  const [newRegisterCode, setNewRegisterCode] = useState('');
  const [creatingRegister, setCreatingRegister] = useState(false);

  const [tableMovements, setTableMovements] = useState<CashMovement[]>([]);
  const [tableTotalCount, setTableTotalCount] = useState(0);
  const [tableSumIn, setTableSumIn] = useState(0);
  const [tableSumOut, setTableSumOut] = useState(0);
  const [tableLoading, setTableLoading] = useState(false);

  const searchInputRef = React.useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  // Atalhos de teclado desktop
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if (!e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'a' && !activeSession && canAction('abrir')) {
        e.preventDefault();
        setOpenModalVisible(true);
      } else if (k === 's' && activeSession && canAction('sangria')) {
        e.preventDefault();
        setMovementModalMode('sangria');
      } else if (k === 'p' && activeSession && canAction('suprimento')) {
        e.preventDefault();
        setMovementModalMode('suprimento');
      } else if (k === 'd' && activeSession && canAction('despesa')) {
        e.preventDefault();
        setMovementModalMode('despesa');
      } else if (k === 'f' && activeSession && canAction('fechar')) {
        e.preventDefault();
        setCloseModalVisible(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSession, canAction]);

  const loadFilteredMovements = useCallback(async () => {
    if (!storeId) return;
    setTableLoading(true);
    try {
      const res = await queryCashMovements({
        storeId,
        sessionId: filters.sessao,
        type: filters.tipo,
        paymentMethod: filters.forma,
        operatorId: filters.operador,
        search: filters.q,
        minCents: filters.valorMinCents,
        maxCents: filters.valorMaxCents,
        page: filters.page,
        pageSize: 50,
        sortBy: filters.sortBy,
        sortDir: filters.sortDir,
      });
      setTableMovements(res.items);
      setTableTotalCount(res.totalCount);
      setTableSumIn(res.sumInCents);
      setTableSumOut(res.sumOutCents);
    } finally {
      setTableLoading(false);
    }
  }, [
    storeId,
    filters.sessao,
    filters.tipo,
    filters.forma,
    filters.operador,
    filters.q,
    filters.valorMinCents,
    filters.valorMaxCents,
    filters.page,
    filters.sortBy,
    filters.sortDir,
  ]);

  useEffect(() => {
    if (filters.aba === 'movimentos' || filters.aba === 'fluxo') {
      void loadFilteredMovements();
    }
  }, [filters.aba, loadFilteredMovements]);

  const pendingDivergencesCount = useMemo(
    () => sessions.filter((s) => s.approval_required || s.status === 'divergent').length,
    [sessions]
  );

  const alerts = useMemo(() => {
    const list: string[] = [];
    if (activeSession) {
      const reg = registers.find((r) => r.id === activeSession.register_id);
      const maxHours = reg?.settings?.max_open_hours ?? 12;
      const openHours = (nowMs - new Date(activeSession.opened_at).getTime()) / (1000 * 3600);
      if (openHours >= maxHours) {
        list.push(`Caixa aberto há ${Math.floor(openHours)}h (limite configurado: ${maxHours}h).`);
      }
      const safeLimit = reg?.settings?.safe_cash_limit_cents ?? 150000;
      if ((summary?.expected_cash_cents ?? 0) > safeLimit) {
        list.push(`Sangria recomendada: saldo em dinheiro acima de ${formatBRLFromCents(safeLimit)}.`);
      }
    }
    if (pendingDivergencesCount > 0) {
      list.push(`${pendingDivergencesCount} sessão(ões) com divergência crítica pendente de aprovação.`);
    }
    return list;
  }, [activeSession, registers, nowMs, summary, pendingDivergencesCount]);

  if (!canAction('ver')) {
    return (
      <div className="sll-page mx-auto max-w-2xl py-10">
        <SllCard>
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-6 w-6 text-rose-600" />
            <div>
              <h1 className="text-lg font-bold text-[color:var(--sll-text)]">403 — Acesso não autorizado</h1>
              <p className="mt-1 text-sm text-[color:var(--sll-muted)]">
                Seu perfil atual não possui permissão (<code>caixa.ver</code>) para acessar o Controle de Caixa.
              </p>
            </div>
          </div>
        </SllCard>
      </div>
    );
  }

  if (lojaLoading && !storeId) {
    return (
      <div className="sll-page">
        <SllPageHeader title="Controle de Caixa" subtitle="Carregando loja..." />
        <div className="mt-4 h-32 animate-pulse rounded-xl bg-[color:var(--sll-surface-2)]" />
      </div>
    );
  }

  if (!storeId) {
    return (
      <div className="sll-page">
        <SllPageHeader title="Controle de Caixa" subtitle="Carregando loja..." />
        <div className="mt-4 h-32 animate-pulse rounded-xl bg-[color:var(--sll-surface-2)]" />
      </div>
    );
  }

  const activeRegister = activeSession
    ? registers.find((r) => r.id === activeSession.register_id)
    : registers[0];

  const handleQuickCreateRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRegisterName.trim() || !newRegisterCode.trim()) return;
    setCreatingRegister(true);
    try {
      await createCashRegister({
        storeId,
        name: newRegisterName,
        code: newRegisterCode,
        defaultOpeningCents: 20000,
        criticalDiffCents: 2000,
        safeCashLimitCents: 150000,
      });
      setNewRegisterName('');
      setNewRegisterCode('');
      await refresh();
    } finally {
      setCreatingRegister(false);
    }
  };

  const tabs: Array<{ key: CashTabKey; label: string }> = [
    { key: 'resumo', label: 'Resumo' },
    { key: 'movimentos', label: 'Movimentos' },
    { key: 'fechamentos', label: 'Fechamentos' },
    { key: 'fluxo', label: 'Fluxo de caixa' },
  ];

  return (
    <div className="sll-page space-y-5">
      <SllPageHeader
        title="Controle de Caixa"
        subtitle={`${storeName} · Atalhos: Alt+A abrir, Alt+S sangria, Alt+P suprimento, Alt+D despesa, Alt+F fechar, / buscar`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrar por caixa físico"
            value={filters.caixa}
            onChange={(e) => setFilters({ caixa: e.target.value, page: 1 })}
            className="min-h-[44px] rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] px-3 text-sm text-[color:var(--sll-text)]"
          >
            <option value="all">Todos os caixas</option>
            {registers.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} ({r.code})
              </option>
            ))}
          </select>

          <CashExportMenu
            canExport={canAction('exportar')}
            movements={tableMovements.length > 0 ? tableMovements : recentMovements}
            storeName={storeName}
            registerName={activeRegister?.name ?? 'Caixa'}
            session={activeSession}
            summary={summary}
          />
        </div>
      </SllPageHeader>

      {error && (
        <SllCard>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm text-rose-600">
              <AlertCircle className="h-4 w-4" />
              <span>{error}</span>
            </div>
            <SllButton type="button" variant="secondary" onClick={() => void refresh()} className="min-h-[44px]">
              Tentar novamente
            </SllButton>
          </div>
        </SllCard>
      )}

      {registers.length === 0 && !loading && (
        <SllCard>
          <h2 className="sll-section-title">Cadastrar primeiro caixa físico</h2>
          <p className="mt-1 text-sm text-[color:var(--sll-muted)]">
            Cadastre um caixa físico (ex.: PDV Principal) para abrir sessões e registrar movimentações.
          </p>
          <form onSubmit={handleQuickCreateRegister} className="mt-4 flex flex-wrap gap-2">
            <input
              type="text"
              value={newRegisterName}
              onChange={(e) => setNewRegisterName(e.target.value)}
              placeholder="Nome do caixa (ex.: Caixa 01)"
              className="min-h-[44px] rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-bg)] px-3 text-sm text-[color:var(--sll-text)]"
            />
            <input
              type="text"
              value={newRegisterCode}
              onChange={(e) => setNewRegisterCode(e.target.value)}
              placeholder="Código (ex.: CX01)"
              className="min-h-[44px] w-36 rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-bg)] px-3 text-sm text-[color:var(--sll-text)]"
            />
            <SllButton
              type="submit"
              disabled={creatingRegister}
              className="min-h-[44px] bg-[color:var(--sll-b-brand)] text-white hover:bg-[color:var(--sll-b-brand-hover)]"
            >
              {creatingRegister ? 'Criando...' : 'Criar caixa'}
            </SllButton>
          </form>
        </SllCard>
      )}

      <CashStatusBar
        activeSession={activeSession}
        registers={registers}
        nowMs={nowMs}
        can={canAction}
        onOpenModal={() => setOpenModalVisible(true)}
        onSangriaModal={() => setMovementModalMode('sangria')}
        onSuprimentoModal={() => setMovementModalMode('suprimento')}
        onExpenseModal={() => setMovementModalMode('despesa')}
        onCloseModal={() => setCloseModalVisible(true)}
      />

      {/* Navegação de abas */}
      <div role="tablist" aria-label="Abas do controle de caixa" className="flex flex-wrap gap-2 border-b border-[color:var(--sll-border)] pb-3">
        {tabs.map((t) => {
          const isSelected = filters.aba === t.key;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setFilters({ aba: t.key, page: 1 })}
              className={`min-h-[44px] rounded-lg px-4 text-sm font-semibold transition ${
                isSelected
                  ? 'bg-[color:var(--sll-b-brand)] text-white'
                  : 'bg-[color:var(--sll-surface)] text-[color:var(--sll-text)] hover:bg-[color:var(--sll-surface-2)]'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ABA 1 — RESUMO */}
      {filters.aba === 'resumo' && (
        <div className="space-y-5">
          <CashKpiGrid summary={summary} pendingDivergencesCount={pendingDivergencesCount} loading={loading} />

          {alerts.length > 0 && (
            <SllCard>
              <h2 className="sll-section-title mb-2">Alertas operacionais</h2>
              <ul className="space-y-1.5 text-sm text-amber-800 dark:text-amber-300">
                {alerts.map((msg, idx) => (
                  <li key={idx}>• {msg}</li>
                ))}
              </ul>
            </SllCard>
          )}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <PaymentMethodBreakdown summary={summary} />

            <SllCard>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="sll-section-title">Últimos movimentos</h2>
                <button
                  type="button"
                  onClick={() => setFilters({ aba: 'movimentos', page: 1 })}
                  className="text-xs font-semibold text-[color:var(--sll-b-brand)] hover:underline"
                >
                  Ver todos
                </button>
              </div>

              {recentMovements.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[color:var(--sll-border)] p-6 text-center text-sm text-[color:var(--sll-muted)]">
                  <p>Nenhum movimento hoje.</p>
                  {activeSession && canAction('despesa') && (
                    <SllButton type="button" variant="secondary" onClick={() => setMovementModalMode('despesa')} className="mt-3 min-h-[44px]">
                      Registrar sangria / despesa
                    </SllButton>
                  )}
                </div>
              ) : (
                <ul className="divide-y divide-[color:var(--sll-border)]">
                  {recentMovements.map((m) => (
                    <li key={m.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                      <div>
                        <p className="font-medium text-[color:var(--sll-text)]">{m.description}</p>
                        <p className="text-xs text-[color:var(--sll-muted)]">
                          {MOVEMENT_TYPE_LABELS[m.type]} · {PAYMENT_METHOD_LABELS[m.payment_method]} · {formatTimeSP(m.created_at)}
                        </p>
                      </div>
                      <span
                        className={`whitespace-nowrap font-bold ${
                          m.direction === 'in' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {m.direction === 'in' ? '+' : '−'} {formatBRLFromCents(m.amount_cents)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </SllCard>
          </div>
        </div>
      )}

      {/* ABA 2 — MOVIMENTOS */}
      {filters.aba === 'movimentos' && (
        <div className="space-y-4">
          <SllCard>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="relative lg:col-span-2">
                <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-[color:var(--sll-muted)]" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={filters.q}
                  onChange={(e) => setFilters({ q: e.target.value, page: 1 })}
                  placeholder="Buscar por descrição ou chave..."
                  className="min-h-[44px] w-full rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-bg)] pl-9 pr-3 text-sm text-[color:var(--sll-text)]"
                />
              </div>

              <select
                value={filters.tipo}
                onChange={(e) => setFilters({ tipo: e.target.value, page: 1 })}
                className="min-h-[44px] rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-bg)] px-3 text-sm text-[color:var(--sll-text)]"
              >
                <option value="all">Todos os tipos</option>
                {Object.entries(MOVEMENT_TYPE_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>

              <select
                value={filters.forma}
                onChange={(e) => setFilters({ forma: e.target.value, page: 1 })}
                className="min-h-[44px] rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-bg)] px-3 text-sm text-[color:var(--sll-text)]"
              >
                <option value="all">Todas as formas</option>
                {Object.entries(PAYMENT_METHOD_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>

              <SllButton type="button" variant="secondary" onClick={resetFilters} className="min-h-[44px]">
                Limpar filtros ({tableTotalCount})
              </SllButton>
            </div>
          </SllCard>

          {tableLoading ? (
            <div className="h-64 animate-pulse rounded-xl bg-[color:var(--sll-surface-2)]" />
          ) : (
            <CashMovementsTable
              items={tableMovements}
              totalCount={tableTotalCount}
              sumInCents={tableSumIn}
              sumOutCents={tableSumOut}
              page={filters.page}
              sortBy={filters.sortBy}
              sortDir={filters.sortDir}
              onSort={(col) =>
                setFilters({
                  sortBy: col,
                  sortDir: filters.sortBy === col && filters.sortDir === 'desc' ? 'asc' : 'desc',
                })
              }
              onPageChange={(nextPage) => setFilters({ page: nextPage })}
              onSelectMovement={(m) => setSelectedMovement(m)}
            />
          )}
        </div>
      )}

      {/* ABA 3 — FECHAMENTOS */}
      {filters.aba === 'fechamentos' && (
        <SllCard>
          <h2 className="sll-section-title mb-3">Histórico de sessões e fechamentos</h2>
          {sessions.length === 0 ? (
            <p className="py-6 text-sm text-[color:var(--sll-muted)]">Nenhuma sessão registrada ainda.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[color:var(--sll-border)] text-xs text-[color:var(--sll-muted)]">
                    <th className="py-2.5 pr-3 font-medium">Abertura</th>
                    <th className="px-3 py-2.5 font-medium">Fechamento</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                    <th className="px-3 py-2.5 text-right font-medium">Esperado</th>
                    <th className="px-3 py-2.5 text-right font-medium">Contado</th>
                    <th className="px-3 py-2.5 text-right font-medium">Divergência</th>
                    <th className="py-2.5 pl-3 text-right font-medium">Espelho</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--sll-border)]">
                  {sessions.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2.5 pr-3 text-xs text-[color:var(--sll-text)]">{formatDateTimeSP(s.opened_at)}</td>
                      <td className="px-3 py-2.5 text-xs text-[color:var(--sll-muted)]">{formatDateTimeSP(s.closed_at)}</td>
                      <td className="px-3 py-2.5 text-xs font-semibold text-[color:var(--sll-text)]">
                        {SESSION_STATUS_LABELS[s.status]}
                      </td>
                      <td className="px-3 py-2.5 text-right">{formatBRLFromCents(s.expected_cents ?? 0)}</td>
                      <td className="px-3 py-2.5 text-right">{formatBRLFromCents(s.counted_cents ?? 0)}</td>
                      <td className="px-3 py-2.5 text-right font-semibold">{formatBRLFromCents(s.difference_cents ?? 0)}</td>
                      <td className="py-2.5 pl-3 text-right">
                        <SllButton
                          type="button"
                          variant="secondary"
                          onClick={() => setSelectedSessionDetail(s)}
                          className="min-h-[36px] px-3 text-xs"
                        >
                          Ver espelho
                        </SllButton>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SllCard>
      )}

      {/* ABA 4 — FLUXO DE CAIXA */}
      {filters.aba === 'fluxo' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <SllCard className="lg:col-span-2">
            <h2 className="sll-section-title mb-3">Entradas, saídas e resultado líquido</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-[color:var(--sll-border)] p-4">
                <span className="text-xs text-[color:var(--sll-muted)]">Entradas</span>
                <p className="mt-1 text-xl font-bold text-emerald-600">{formatBRLFromCents(tableSumIn)}</p>
              </div>
              <div className="rounded-xl border border-[color:var(--sll-border)] p-4">
                <span className="text-xs text-[color:var(--sll-muted)]">Saídas</span>
                <p className="mt-1 text-xl font-bold text-rose-600">{formatBRLFromCents(tableSumOut)}</p>
              </div>
              <div className="rounded-xl border border-[color:var(--sll-border)] p-4">
                <span className="text-xs text-[color:var(--sll-muted)]">Resultado líquido</span>
                <p className="mt-1 text-xl font-bold text-[color:var(--sll-text)]">
                  {formatBRLFromCents(tableSumIn - tableSumOut)}
                </p>
              </div>
            </div>
          </SllCard>

          <SllCard>
            <h2 className="sll-section-title mb-2">Contas do período</h2>
            <p className="text-xs text-[color:var(--sll-muted)]">
              Integração direta com Contas a Pagar e Contas a Receber do ERP.
            </p>
            <div className="mt-4">
              <button
                type="button"
                disabled
                title="Disponível em breve"
                className="min-h-[44px] w-full cursor-not-allowed rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-surface-2)] px-4 text-sm font-medium text-[color:var(--sll-muted)] opacity-70"
              >
                Contas do período (Disponível em breve)
              </button>
            </div>
          </SllCard>
        </div>
      )}

      {/* Modais e Drawers */}
      <CashOpenModal
        open={openModalVisible}
        storeId={storeId}
        registers={registers}
        lastSessions={sessions}
        onClose={() => setOpenModalVisible(false)}
        onOpened={() => void refresh()}
      />

      {activeSession && movementModalMode && (
        <CashMovementModal
          open={Boolean(movementModalMode)}
          storeId={storeId}
          sessionId={activeSession.id}
          mode={movementModalMode}
          categories={categories}
          onClose={() => setMovementModalMode(null)}
          onCreated={() => {
            void refresh();
            void loadFilteredMovements();
          }}
        />
      )}

      <CashCloseModal
        open={closeModalVisible}
        storeName={storeName}
        registerName={activeRegister?.name ?? 'Caixa'}
        session={activeSession}
        onClose={() => setCloseModalVisible(false)}
        onClosed={() => void refresh()}
      />

      <CashMovementDrawer
        movement={selectedMovement}
        canAdjust={canAction('ajustar')}
        isSessionOpen={Boolean(activeSession && activeSession.status === 'open')}
        onClose={() => setSelectedMovement(null)}
        onReversed={() => {
          void refresh();
          void loadFilteredMovements();
        }}
      />

      <CashSessionDetail
        session={selectedSessionDetail}
        storeName={storeName}
        registerName={
          registers.find((r) => r.id === selectedSessionDetail?.register_id)?.name ?? 'Caixa'
        }
        canApprove={canAction('aprovar')}
        canReopen={canAction('reabrir')}
        onClose={() => setSelectedSessionDetail(null)}
        onUpdated={() => void refresh()}
      />
    </div>
  );
}