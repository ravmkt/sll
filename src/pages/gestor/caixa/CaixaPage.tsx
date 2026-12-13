import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDownCircle,
  ArrowUpCircle,
  Building2,
  CreditCard,
  Download,
  Globe,
  RefreshCw,
  ShieldAlert,
  ShoppingBag,
  Store,
  Wallet,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { SllPageHeader } from '../../../components/sll/SllPageHeader';
import { SllCard } from '../../../components/sll/SllCard';
import { SllButton } from '../../../components/sll/SllButton';
import { useLoja } from '@/contexts/LojaContext';
import { useGestorAccess } from '../../../modules/gestor/hooks/useGestorAccess';
import {
  loadOmnichannelCashSnapshot,
  type ChannelGroup,
  type OmnichannelCashSnapshot,
} from '../../../services/gestor/caixa/omnichannelCashService';

type TabKey = 'visao-geral' | 'canais' | 'caixas-pdv' | 'movimentos';

const formatBRL = (value: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
    Number.isFinite(value) ? value : 0
  );

const formatDateTime = (iso: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
};

function todaySP(): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function GroupBadge({ group }: { group: ChannelGroup }) {
  if (group === 'pdv') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[color:var(--sll-b-brand-soft)] px-2.5 py-0.5 text-xs font-semibold text-[color:var(--sll-b-brand)]">
        <Store className="h-3.5 w-3.5" /> PDV
      </span>
    );
  }
  if (group === 'marketplace') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
        <ShoppingBag className="h-3.5 w-3.5" /> Marketplace
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
      <Globe className="h-3.5 w-3.5" /> E-commerce
    </span>
  );
}

export default function CaixaPage() {
  const { store, storeId: ctxStoreId, loading: lojaLoading } = useLoja();
  const access = useGestorAccess();
  const [searchParams, setSearchParams] = useSearchParams();

  const storeId = ctxStoreId ?? store?.id ?? null;
  const activeTab = (searchParams.get('aba') as TabKey) || 'visao-geral';
  const period = searchParams.get('periodo') || '7d';
  const startDate = searchParams.get('de') || todaySP();
  const endDate = searchParams.get('ate') || todaySP();
  const channelFilter = searchParams.get('canal') || 'all';
  const paymentFilter = searchParams.get('forma') || 'all';

  const [snapshot, setSnapshot] = useState<OmnichannelCashSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const canView =
    typeof access?.can === 'function'
      ? Boolean(access.can('financeiro', 'ver') || access.can('caixa', 'ver'))
      : true;

  const updateParam = (key: string, value: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (!value || value === 'all') next.delete(key);
      else next.set(key, value);
      return next;
    });
  };

  const handlePeriodChange = (nextPeriod: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('periodo', nextPeriod);
      if (nextPeriod === 'personalizado') {
        if (!next.get('de')) next.set('de', todaySP());
        if (!next.get('ate')) next.set('ate', todaySP());
      } else {
        next.delete('de');
        next.delete('ate');
      }
      return next;
    });
  };

  const refresh = useCallback(async () => {
    if (!storeId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await loadOmnichannelCashSnapshot({
        storeId,
        period,
        startDate: period === 'personalizado' ? startDate : undefined,
        endDate: period === 'personalizado' ? endDate : undefined,
        channelFilter,
        paymentFilter,
      });
      setSnapshot(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar o consolidado de caixa.');
    } finally {
      setLoading(false);
    }
  }, [storeId, period, startDate, endDate, channelFilter, paymentFilter]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleExportCsv = () => {
    if (!snapshot) return;
    const header = ['Data/Hora', 'Pedido', 'Canal', 'Grupo', 'Forma', 'Status', 'Valor (R$)'];
    const rows = snapshot.recentOrders.map((o) => [
      formatDateTime(o.created_at),
      o.order_number,
      o.channelLabel,
      o.group.toUpperCase(),
      o.paymentLabel,
      o.status,
      o.total_amount.toFixed(2).replace('.', ','),
    ]);
    const csv = '\uFEFF' + [header.join(';'), ...rows.map((r) => r.join(';'))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `controle-caixa-consolidado-${period}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (!canView && !access.loading) {
    return (
      <div className="sll-page mx-auto max-w-2xl py-10">
        <SllCard>
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-6 w-6 text-rose-600" />
            <div>
              <h1 className="text-lg font-bold text-[color:var(--sll-text)]">403 — Acesso restrito</h1>
              <p className="mt-1 text-sm text-[color:var(--sll-muted)]">
                Seu perfil não tem permissão para visualizar o Controle de Caixa consolidado no Financeiro.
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
        <SllPageHeader title="Controle de Caixa" />
        <div className="mt-4 h-36 animate-pulse rounded-xl bg-[color:var(--sll-surface-2)]" />
      </div>
    );
  }

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'visao-geral', label: 'Visão Geral Consolidada' },
    { key: 'canais', label: 'Por Canal (PDV, E-commerce e Marketplaces)' },
    { key: 'caixas-pdv', label: 'Caixas dos PDVs' },
    { key: 'movimentos', label: 'Entradas e Sangrias' },
  ];

  return (
    <div className="sll-page space-y-5">
      <SllPageHeader title="Controle de Caixa">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Período"
            value={period}
            onChange={(e) => handlePeriodChange(e.target.value)}
            className="min-h-[42px] rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] px-3 text-sm text-[color:var(--sll-text)]"
          >
            <option value="hoje">Hoje</option>
            <option value="7d">Últimos 7 dias</option>
            <option value="30d">Últimos 30 dias</option>
            <option value="mes">Mês atual</option>
            <option value="personalizado">Data específica...</option>
          </select>

          {period === 'personalizado' && (
            <div className="flex flex-wrap items-center gap-1.5">
              <label className="inline-flex items-center gap-1 text-xs text-[color:var(--sll-muted)]">
                De
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => updateParam('de', e.target.value)}
                  className="min-h-[42px] rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] px-2.5 text-sm text-[color:var(--sll-text)]"
                />
              </label>
              <label className="inline-flex items-center gap-1 text-xs text-[color:var(--sll-muted)]">
                Até
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => updateParam('ate', e.target.value)}
                  className="min-h-[42px] rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] px-2.5 text-sm text-[color:var(--sll-text)]"
                />
              </label>
            </div>
          )}

          <select
            aria-label="Canal de venda"
            value={channelFilter}
            onChange={(e) => updateParam('canal', e.target.value)}
            className="min-h-[42px] rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] px-3 text-sm text-[color:var(--sll-text)]"
          >
            <option value="all">Todos os canais</option>
            <option value="pdv">Apenas PDVs</option>
            <option value="ecommerce">Apenas E-commerce</option>
            <option value="marketplace">Apenas Marketplaces</option>
          </select>

          <select
            aria-label="Forma de pagamento"
            value={paymentFilter}
            onChange={(e) => updateParam('forma', e.target.value)}
            className="min-h-[42px] rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] px-3 text-sm text-[color:var(--sll-text)]"
          >
            <option value="all">Todas as formas</option>
            <option value="dinheiro">Dinheiro</option>
            <option value="pix">PIX</option>
            <option value="credito">Cartão de Crédito</option>
            <option value="debito">Cartão de Débito</option>
            <option value="boleto">Boleto</option>
          </select>

          <SllButton type="button" variant="secondary" onClick={() => void refresh()} className="min-h-[42px]">
            <RefreshCw className={`mr-1.5 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </SllButton>

          <SllButton
            type="button"
            variant="secondary"
            disabled={!snapshot || snapshot.recentOrders.length === 0}
            onClick={handleExportCsv}
            className="min-h-[42px]"
          >
            <Download className="mr-1.5 h-4 w-4" />
            Exportar CSV
          </SllButton>
        </div>
      </SllPageHeader>

      {error && (
        <SllCard>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm text-rose-600">
              <AlertCircle className="h-4 w-4" />
              <span>{error}</span>
            </div>
            <SllButton type="button" variant="secondary" onClick={() => void refresh()}>
              Tentar novamente
            </SllButton>
          </div>
        </SllCard>
      )}

      {/* Abas */}
      <div role="tablist" className="flex flex-wrap gap-2 border-b border-[color:var(--sll-border)] pb-3">
        {tabs.map((t) => {
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => updateParam('aba', t.key)}
              className={`min-h-[42px] rounded-lg px-4 text-sm font-semibold transition ${
                active
                  ? 'bg-[color:var(--sll-b-brand)] text-white'
                  : 'bg-[color:var(--sll-surface)] text-[color:var(--sll-text)] hover:bg-[color:var(--sll-surface-2)]'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* KPIs Consolidados */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SllCard className="border-[color:var(--sll-b-brand-border)]">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[color:var(--sll-muted)]">
                Receita recebida ({snapshot?.periodLabel ?? 'Últimos 7 dias'})
              </p>
              <p className="mt-2 text-2xl font-bold text-[color:var(--sll-b-brand)]">
                {formatBRL(snapshot?.totalPaid ?? 0)}
              </p>
              <p className="mt-1 text-xs text-[color:var(--sll-muted)]">
                {snapshot?.totalOrdersCount ?? 0} pedido(s) · Ticket médio {formatBRL(snapshot?.averageTicket ?? 0)}
              </p>
            </div>
            <span className="rounded-lg bg-[color:var(--sll-b-brand-soft)] p-2.5 text-[color:var(--sll-b-brand)]">
              <Building2 className="h-5 w-5" />
            </span>
          </div>
        </SllCard>

        <SllCard>
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[color:var(--sll-muted)]">
                Dinheiro nas gavetas (PDVs abertos)
              </p>
              <p className="mt-2 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                {formatBRL(snapshot?.pdvCashInDrawers ?? 0)}
              </p>
              <p className="mt-1 text-xs text-[color:var(--sll-muted)]">
                {snapshot?.openDrawersCount ?? 0} caixa(s) de PDV aberto(s) agora
              </p>
            </div>
            <span className="rounded-lg bg-emerald-500/15 p-2.5 text-emerald-600">
              <Wallet className="h-5 w-5" />
            </span>
          </div>
        </SllCard>

        <SllCard>
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[color:var(--sll-muted)]">
                Aguardando compensação
              </p>
              <p className="mt-2 text-2xl font-bold text-[color:var(--sll-text)]">
                {formatBRL(snapshot?.totalPending ?? 0)}
              </p>
              <p className="mt-1 text-xs text-[color:var(--sll-muted)]">
                Pedidos pendentes de confirmação de pagamento
              </p>
            </div>
            <span className="rounded-lg bg-[color:var(--sll-surface-2)] p-2.5 text-[color:var(--sll-text)]">
              <CreditCard className="h-5 w-5" />
            </span>
          </div>
        </SllCard>

        <SllCard>
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[color:var(--sll-muted)]">
                Diferença nos fechamentos PDV
              </p>
              <p
                className={`mt-2 text-2xl font-bold ${
                  (snapshot?.totalDrawerDifference ?? 0) === 0
                    ? 'text-[color:var(--sll-text)]'
                    : (snapshot?.totalDrawerDifference ?? 0) > 0
                      ? 'text-emerald-600'
                      : 'text-rose-600'
                }`}
              >
                {formatBRL(snapshot?.totalDrawerDifference ?? 0)}
              </p>
              <p className="mt-1 text-xs text-[color:var(--sll-muted)]">
                Soma das sobras e faltas conferidas pelos vendedores
              </p>
            </div>
            <span className="rounded-lg bg-amber-500/15 p-2.5 text-amber-600">
              <Store className="h-5 w-5" />
            </span>
          </div>
        </SllCard>
      </div>

      {/* ABA 1: VISÃO GERAL CONSOLIDADA */}
      {activeTab === 'visao-geral' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <SllCard>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="sll-section-title">Receita por canal de venda</h2>
              <button
                type="button"
                onClick={() => updateParam('aba', 'canais')}
                className="text-xs font-semibold text-[color:var(--sll-b-brand)] hover:underline"
              >
                Detalhar canais
              </button>
            </div>

            {!snapshot || snapshot.byChannel.length === 0 ? (
              <p className="py-6 text-sm text-[color:var(--sll-muted)]">
                Nenhuma venda registrada nos canais para o período selecionado.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[color:var(--sll-border)] text-xs text-[color:var(--sll-muted)]">
                      <th className="py-2 pr-3 font-medium">Canal</th>
                      <th className="px-2 py-2 text-right font-medium">Pedidos</th>
                      <th className="px-2 py-2 text-right font-medium">Recebido</th>
                      <th className="py-2 pl-2 text-right font-medium">Pendente</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[color:var(--sll-border)]">
                    {snapshot.byChannel.map((row) => (
                      <tr key={row.label}>
                        <td className="py-2.5 pr-3">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-[color:var(--sll-text)]">{row.label}</span>
                            <GroupBadge group={row.group} />
                          </div>
                        </td>
                        <td className="px-2 py-2.5 text-right text-[color:var(--sll-muted)]">{row.ordersCount}</td>
                        <td className="px-2 py-2.5 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                          {formatBRL(row.paidAmount)}
                        </td>
                        <td className="py-2.5 pl-2 text-right text-[color:var(--sll-muted)]">
                          {formatBRL(row.pendingAmount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SllCard>

          <SllCard>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="sll-section-title">Consolidado por forma de pagamento</h2>
              <span className="text-xs text-[color:var(--sll-muted)]">Todos os canais</span>
            </div>

            {!snapshot || snapshot.byPayment.length === 0 ? (
              <p className="py-6 text-sm text-[color:var(--sll-muted)]">
                Nenhum pedido registrado neste período.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[color:var(--sll-border)] text-xs text-[color:var(--sll-muted)]">
                      <th className="py-2 pr-3 font-medium">Forma</th>
                      <th className="px-2 py-2 text-right font-medium">Pedidos</th>
                      <th className="px-2 py-2 text-right font-medium">Recebido</th>
                      <th className="py-2 pl-2 text-right font-medium">Pendente</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[color:var(--sll-border)]">
                    {snapshot.byPayment.map((pm) => (
                      <tr key={pm.label}>
                        <td className="py-2.5 pr-3 font-medium text-[color:var(--sll-text)]">{pm.label}</td>
                        <td className="px-2 py-2.5 text-right text-[color:var(--sll-muted)]">{pm.count}</td>
                        <td className="px-2 py-2.5 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                          {formatBRL(pm.totalAmount)}
                        </td>
                        <td className="py-2.5 pl-2 text-right text-[color:var(--sll-muted)]">
                          {formatBRL(pm.pendingAmount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SllCard>
        </div>
      )}

      {/* ABA 2: POR CANAL */}
      {activeTab === 'canais' && (
        <SllCard>
          <h2 className="sll-section-title mb-3">Detalhamento financeiro por canal e meio de pagamento</h2>
          {!snapshot || snapshot.byChannel.length === 0 ? (
            <p className="py-6 text-sm text-[color:var(--sll-muted)]">Sem dados para os filtros atuais.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[color:var(--sll-border)] text-xs text-[color:var(--sll-muted)]">
                    <th className="py-2.5 pr-3 font-medium">Canal</th>
                    <th className="px-2 py-2.5 text-right font-medium">Pedidos</th>
                    <th className="px-2 py-2.5 text-right font-medium">Dinheiro</th>
                    <th className="px-2 py-2.5 text-right font-medium">PIX</th>
                    <th className="px-2 py-2.5 text-right font-medium">Cartões</th>
                    <th className="px-2 py-2.5 text-right font-medium">Outros</th>
                    <th className="px-2 py-2.5 text-right font-medium">Recebido</th>
                    <th className="py-2.5 pl-2 text-right font-medium">Pendente</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--sll-border)]">
                  {snapshot.byChannel.map((row) => (
                    <tr key={row.label}>
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-[color:var(--sll-text)]">{row.label}</span>
                          <GroupBadge group={row.group} />
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right">{row.ordersCount}</td>
                      <td className="px-2 py-2.5 text-right">{formatBRL(row.cashAmount)}</td>
                      <td className="px-2 py-2.5 text-right">{formatBRL(row.pixAmount)}</td>
                      <td className="px-2 py-2.5 text-right">{formatBRL(row.cardAmount)}</td>
                      <td className="px-2 py-2.5 text-right">{formatBRL(row.otherAmount)}</td>
                      <td className="px-2 py-2.5 text-right font-bold text-emerald-600 dark:text-emerald-400">
                        {formatBRL(row.paidAmount)}
                      </td>
                      <td className="py-2.5 pl-2 text-right text-[color:var(--sll-muted)]">
                        {formatBRL(row.pendingAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SllCard>
      )}

      {/* ABA 3: CAIXAS DOS PDVs */}
      {activeTab === 'caixas-pdv' && (
        <SllCard>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="sll-section-title">Turnos de caixa operados nos PDVs</h2>
              <p className="text-xs text-[color:var(--sll-muted)]">
                Abertura e fechamento são realizados pelos vendedores diretamente no módulo PDV. Aqui você acompanha e audita cada turno.
              </p>
            </div>
          </div>

          {!snapshot || snapshot.pdvSessions.length === 0 ? (
            <p className="py-6 text-sm text-[color:var(--sll-muted)]">
              Nenhum turno de caixa aberto ou fechado pelos vendedores no PDV ainda.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[color:var(--sll-border)] text-xs text-[color:var(--sll-muted)]">
                    <th className="py-2.5 pr-3 font-medium">Ponto / Loja PDV</th>
                    <th className="px-2 py-2.5 font-medium">Abertura</th>
                    <th className="px-2 py-2.5 font-medium">Fechamento</th>
                    <th className="px-2 py-2.5 font-medium">Situação</th>
                    <th className="px-2 py-2.5 text-right font-medium">Troco inicial</th>
                    <th className="px-2 py-2.5 text-right font-medium">Esperado</th>
                    <th className="px-2 py-2.5 text-right font-medium">Contado</th>
                    <th className="py-2.5 pl-2 text-right font-medium">Diferença</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--sll-border)]">
                  {snapshot.pdvSessions.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2.5 pr-3 font-medium text-[color:var(--sll-text)]">{s.channelLabel}</td>
                      <td className="px-2 py-2.5 text-xs text-[color:var(--sll-muted)]">{formatDateTime(s.opened_at)}</td>
                      <td className="px-2 py-2.5 text-xs text-[color:var(--sll-muted)]">{formatDateTime(s.closed_at)}</td>
                      <td className="px-2 py-2.5">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            s.status === 'open'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-[color:var(--sll-surface-2)] text-[color:var(--sll-muted)]'
                          }`}
                        >
                          {s.status === 'open' ? 'Aberto no PDV' : 'Fechado'}
                        </span>
                      </td>
                      <td className="px-2 py-2.5 text-right">{formatBRL(s.opening_amount)}</td>
                      <td className="px-2 py-2.5 text-right">
                        {s.expected_amount === null ? '—' : formatBRL(s.expected_amount)}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        {s.counted_amount === null ? '—' : formatBRL(s.counted_amount)}
                      </td>
                      <td
                        className={`py-2.5 pl-2 text-right font-bold ${
                          s.difference === null || s.difference === 0
                            ? 'text-[color:var(--sll-muted)]'
                            : s.difference > 0
                              ? 'text-emerald-600'
                              : 'text-rose-600'
                        }`}
                      >
                        {s.difference === null ? '—' : formatBRL(s.difference)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SllCard>
      )}

      {/* ABA 4: ENTRADAS E SANGRIAS */}
      {activeTab === 'movimentos' && (
        <div className="space-y-5">
          {snapshot && snapshot.pdvMovements.length > 0 && (
            <SllCard>
              <h2 className="sll-section-title mb-3">Sangrias e suprimentos registrados nos PDVs</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[color:var(--sll-border)] text-xs text-[color:var(--sll-muted)]">
                      <th className="py-2 pr-3 font-medium">Data/Hora</th>
                      <th className="px-2 py-2 font-medium">PDV</th>
                      <th className="px-2 py-2 font-medium">Tipo</th>
                      <th className="px-2 py-2 font-medium">Motivo</th>
                      <th className="py-2 pl-2 text-right font-medium">Valor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[color:var(--sll-border)]">
                    {snapshot.pdvMovements.map((m) => (
                      <tr key={m.id}>
                        <td className="py-2 pr-3 text-xs text-[color:var(--sll-muted)]">{formatDateTime(m.created_at)}</td>
                        <td className="px-2 py-2 font-medium text-[color:var(--sll-text)]">{m.channelLabel}</td>
                        <td className="px-2 py-2">
                          {m.kind === 'sangria' ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600">
                              <ArrowUpCircle className="h-3.5 w-3.5" /> Sangria
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600">
                              <ArrowDownCircle className="h-3.5 w-3.5" /> Suprimento
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-[color:var(--sll-muted)]">{m.reason || '—'}</td>
                        <td className="py-2 pl-2 text-right font-bold">{formatBRL(m.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SllCard>
          )}

          <SllCard>
            <h2 className="sll-section-title mb-3">Entradas recentes de pedidos (todos os canais)</h2>
            {!snapshot || snapshot.recentOrders.length === 0 ? (
              <p className="py-6 text-sm text-[color:var(--sll-muted)]">Nenhum pedido encontrado no período.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[color:var(--sll-border)] text-xs text-[color:var(--sll-muted)]">
                      <th className="py-2.5 pr-3 font-medium">Data/Hora</th>
                      <th className="px-2 py-2.5 font-medium">Pedido</th>
                      <th className="px-2 py-2.5 font-medium">Canal</th>
                      <th className="px-2 py-2.5 font-medium">Forma</th>
                      <th className="px-2 py-2.5 font-medium">Status</th>
                      <th className="py-2.5 pl-2 text-right font-medium">Valor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[color:var(--sll-border)]">
                    {snapshot.recentOrders.map((o) => (
                      <tr key={o.id}>
                        <td className="py-2.5 pr-3 text-xs text-[color:var(--sll-muted)]">{formatDateTime(o.created_at)}</td>
                        <td className="px-2 py-2.5 font-mono text-xs font-semibold text-[color:var(--sll-text)]">
                          #{o.order_number}
                        </td>
                        <td className="px-2 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="text-[color:var(--sll-text)]">{o.channelLabel}</span>
                            <GroupBadge group={o.group} />
                          </div>
                        </td>
                        <td className="px-2 py-2.5 text-xs text-[color:var(--sll-muted)]">{o.paymentLabel}</td>
                        <td className="px-2 py-2.5 text-xs">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              o.isPaid
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {o.status}
                          </span>
                        </td>
                        <td className="py-2.5 pl-2 text-right font-semibold text-[color:var(--sll-text)]">
                          {formatBRL(o.total_amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SllCard>
        </div>
      )}
    </div>
  );
}
