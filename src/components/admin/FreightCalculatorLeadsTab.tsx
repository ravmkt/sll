import React, { useEffect, useMemo, useState } from 'react';
import { Download, Search, ShieldOff, CheckCircle2, AlertCircle, FlaskConical } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { SllButton, SllCard } from '@/components/sll';

type LeadStage =
  | 'lead'
  | 'teste_iniciado'
  | 'ativado'
  | 'pagante_fundador'
  | 'perdido'
  | 'cancelado';

type ExitReason =
  | 'preco'
  | 'sem_volume'
  | 'ja_usa_erp'
  | 'sem_resposta'
  | 'funcao_faltando'
  | 'outro';

interface FreightLeadRow {
  id: string;
  created_at: string;
  stage: LeadStage;
  stage_updated_at: string;
  name: string;
  contact: string;
  contact_type: 'whatsapp' | 'email';
  orders_range: string;
  orders_midpoint: number;
  avg_label_cost: number;
  integrators_count: string;
  store_platform: string;
  estimated_monthly_spend: number;
  savings_min_month: number;
  savings_max_month: number;
  origin: string;
  utm_params: Record<string, string> | null;
  consent_accepted: boolean;
  consent_at: string | null;
  founder_plan: 'mensal_147' | 'anual_1470' | null;
  founder_implementation_recorded: boolean;
  exit_reason: ExitReason | null;
  exit_notes: string | null;
  marketing_opt_out: boolean;
  is_test_lead: boolean;
  test_reason: string | null;
}

type PresetView = 'todos' | 'semana_origem' | 'travados' | 'fundadores' | 'perdidos';

const STAGE_LABELS: Record<LeadStage, string> = {
  lead: 'Lead',
  teste_iniciado: 'Teste iniciado',
  ativado: 'Ativado (48h)',
  pagante_fundador: 'Pagante fundador',
  perdido: 'Perdido',
  cancelado: 'Cancelado',
};

const EXIT_REASON_LABELS: Record<ExitReason, string> = {
  preco: 'Preço',
  sem_volume: 'Sem volume',
  ja_usa_erp: 'Já usa ERP',
  sem_resposta: 'Sem resposta',
  funcao_faltando: 'Função faltando',
  outro: 'Outro',
};

function formatBRL(v: number): string {
  return Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatDatePt(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

function isStuck(row: FreightLeadRow, nowMs: number): boolean {
  const ageHours = (nowMs - new Date(row.stage_updated_at || row.created_at).getTime()) / 3600000;
  if (row.stage === 'lead' && ageHours >= 72) return true;
  if (row.stage === 'teste_iniciado' && ageHours >= 48) return true;
  return false;
}

function csvEscape(v: unknown): string {
  const s = String(v ?? '').replace(/"/g, '""');
  return `"${s}"`;
}

export default function FreightCalculatorLeadsTab({ defaultTag = 'calculadora' }: { defaultTag?: string }) {
  const [rows, setRows] = useState<FreightLeadRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [preset, setPreset] = useState<PresetView>('todos');
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [originFilter, setOriginFilter] = useState<string>('all');
  const [tagFilter, setTagFilter] = useState<string>(defaultTag);
  const [includeTests, setIncludeTests] = useState<boolean>(true);

  // Modal/painel inline de transição de etapa
  const [editingLead, setEditingLead] = useState<FreightLeadRow | null>(null);
  const [nextStage, setNextStage] = useState<LeadStage>('teste_iniciado');
  const [exitReason, setExitReason] = useState<ExitReason>('preco');
  const [exitNotes, setExitNotes] = useState('');
  const [founderPlan, setFounderPlan] = useState<'mensal_147' | 'anual_1470'>('mensal_147');
  const [founderImpl, setFounderImpl] = useState(false);
  const [saving, setSaving] = useState(false);

  async function loadLeads() {
    setLoading(true);
    setErrorMsg(null);
    const { data, error } = await supabase
      .from('freight_calculator_leads')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      setErrorMsg(error.message);
      setRows([]);
    } else {
      setRows((data || []) as FreightLeadRow[]);
    }
    setLoading(false);
  }

  useEffect(() => {
    void loadLeads();
  }, []);

  const origins = useMemo(() => {
    const set = new Set(rows.map((r) => r.origin || 'direto'));
    return Array.from(set).sort();
  }, [rows]);

  const realLeads = useMemo(() => rows.filter((r) => !r.is_test_lead), [rows]);

  const kpis = useMemo(() => {
    const nowMs = Date.now();
    const weekAgo = nowMs - 7 * 86400000;
    const newWeek = realLeads.filter((r) => new Date(r.created_at).getTime() >= weekAgo).length;
    const stuckCount = realLeads.filter((r) => isStuck(r, nowMs)).length;
    const founders = realLeads.filter((r) => r.stage === 'pagante_fundador');
    const monthlyFounders = founders.filter((r) => r.founder_plan === 'mensal_147').length;
    const annualFounders = founders.filter((r) => r.founder_plan === 'anual_1470').length;
    const lostCount = realLeads.filter((r) => r.stage === 'perdido').length;
    return {
      totalReal: realLeads.length,
      newWeek,
      stuckCount,
      foundersTotal: founders.length,
      monthlyFounders,
      annualFounders,
      lostCount,
    };
  }, [realLeads]);

  const filtered = useMemo(() => {
    const nowMs = Date.now();
    const weekAgo = nowMs - 7 * 86400000;
    const q = search.trim().toLowerCase();

    return rows.filter((r) => {
      if (!includeTests && r.is_test_lead) return false;
      if (stageFilter !== 'all' && r.stage !== stageFilter) return false;
      if (originFilter !== 'all' && (r.origin || 'direto') !== originFilter) return false;
      const rowTag = r.origin === 'calculadora' || r.origin?.startsWith('calc') ? 'calculadora' : (r.origin || 'direto');
      if (tagFilter !== 'all' && rowTag !== tagFilter) return false;

      if (preset === 'semana_origem') {
        if (r.is_test_lead || new Date(r.created_at).getTime() < weekAgo) return false;
      } else if (preset === 'travados') {
        if (r.is_test_lead || !isStuck(r, nowMs)) return false;
      } else if (preset === 'fundadores') {
        if (r.is_test_lead || r.stage !== 'pagante_fundador') return false;
      } else if (preset === 'perdidos') {
        if (r.is_test_lead || r.stage !== 'perdido') return false;
      }

      if (q) {
        const hay = `${r.name} ${r.contact} ${r.store_platform} ${r.origin}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, includeTests, stageFilter, originFilter, preset, search]);

  const lostBreakdown = useMemo(() => {
    const map: Record<string, number> = {};
    for (const r of realLeads.filter((x) => x.stage === 'perdido')) {
      const k = r.exit_reason || 'outro';
      map[k] = (map[k] || 0) + 1;
    }
    return Object.entries(map);
  }, [realLeads]);

  function openTransition(lead: FreightLeadRow) {
    setEditingLead(lead);
    setNextStage(lead.stage);
    setExitReason(lead.exit_reason || 'preco');
    setExitNotes(lead.exit_notes || '');
    setFounderPlan(lead.founder_plan || 'mensal_147');
    setFounderImpl(Boolean(lead.founder_implementation_recorded));
  }

  async function saveTransition(e: React.FormEvent) {
    e.preventDefault();
    if (!editingLead) return;
    setSaving(true);
    setErrorMsg(null);
    const { error } = await supabase.rpc('transition_freight_calculator_lead_stage', {
      p_lead_id: editingLead.id,
      p_next_stage: nextStage,
      p_reason: nextStage === 'perdido' || nextStage === 'cancelado' ? exitReason : null,
      p_notes: exitNotes.trim() || null,
      p_founder_plan: nextStage === 'pagante_fundador' ? founderPlan : null,
      p_founder_implementation: nextStage === 'pagante_fundador' ? founderImpl : null,
    });
    setSaving(false);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setEditingLead(null);
    await loadLeads();
  }

  async function toggleOptOut(lead: FreightLeadRow) {
    setErrorMsg(null);
    const { error } = await supabase.rpc('set_freight_calculator_lead_opt_out', {
      p_lead_id: lead.id,
      p_opt_out: !lead.marketing_opt_out,
    });
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    await loadLeads();
  }

  function exportCsv() {
    const headers = [
      'id', 'created_at', 'stage', 'stage_updated_at', 'is_test_lead', 'test_reason',
      'marketing_opt_out', 'name', 'contact', 'contact_type', 'store_platform',
      'orders_range', 'orders_midpoint', 'avg_label_cost', 'integrators_count',
      'estimated_monthly_spend', 'savings_min_month', 'savings_max_month',
      'origin', 'utm_params', 'consent_accepted', 'consent_at',
      'founder_plan', 'founder_implementation_recorded', 'exit_reason', 'exit_notes',
    ];
    const lines = [
      headers.map(csvEscape).join(','),
      ...filtered.map((r) =>
        [
          r.id, r.created_at, r.stage, r.stage_updated_at, r.is_test_lead, r.test_reason ?? '',
          r.marketing_opt_out, r.name, r.contact, r.contact_type, r.store_platform,
          r.orders_range, r.orders_midpoint, r.avg_label_cost, r.integrators_count,
          r.estimated_monthly_spend, r.savings_min_month, r.savings_max_month,
          r.origin, JSON.stringify(r.utm_params ?? {}), r.consent_accepted, r.consent_at ?? '',
          r.founder_plan ?? '', r.founder_implementation_recorded, r.exit_reason ?? '', r.exit_notes ?? '',
        ]
          .map(csvEscape)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `leads-calculadora-frete-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      {/* KPIs reais (excluindo testes) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <SllCard className="p-4">
          <div className="sll-kpi-label">Leads reais</div>
          <div className="sll-kpi-value mt-1">{kpis.totalReal}</div>
        </SllCard>
        <SllCard className="p-4">
          <div className="sll-kpi-label">Novos (7d)</div>
          <div className="sll-kpi-value mt-1">{kpis.newWeek}</div>
        </SllCard>
        <SllCard className="p-4">
          <div className="sll-kpi-label">Travados (3d/48h)</div>
          <div className="sll-kpi-value mt-1">{kpis.stuckCount}</div>
        </SllCard>
        <SllCard className="p-4">
          <div className="sll-kpi-label">Fundadores (10 vagas)</div>
          <div className="sll-kpi-value mt-1">{kpis.foundersTotal}/10</div>
          <div className="sll-caption mt-0.5">
            Mensal {kpis.monthlyFounders} · Anual {kpis.annualFounders}
          </div>
        </SllCard>
        <SllCard className="p-4">
          <div className="sll-kpi-label">Perdidos</div>
          <div className="sll-kpi-value mt-1">{kpis.lostCount}</div>
          <div className="sll-caption mt-0.5">
            {lostBreakdown.map(([k, c]) => `${EXIT_REASON_LABELS[k as ExitReason] || k}: ${c}`).join(' · ') || '—'}
          </div>
        </SllCard>
      </div>

      {/* Visões prontas + filtros */}
      <SllCard className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['todos', 'Todos'],
                ['semana_origem', 'Novos da semana'],
                ['travados', 'Travados'],
                ['fundadores', 'Fundadores'],
                ['perdidos', 'Perdidos por motivo'],
              ] as Array<[PresetView, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPreset(key)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  preset === key
                    ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand-ink)]'
                    : 'border-[color:var(--sll-b-bd-200)] text-[color:var(--sll-b-tx-700)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <SllButton type="button" variant="secondary" onClick={exportCsv}>
            <Download className="mr-1.5 h-4 w-4" />
            Exportar CSV ({filtered.length})
          </SllButton>
        </div>

        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-4">
          <div className="relative md:col-span-2">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--sll-b-tx-400)]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nome, WhatsApp, e-mail, plataforma ou origem..."
              className="h-10 w-full rounded-lg border border-[color:var(--sll-b-input-border)] bg-[color:var(--sll-b-input-bg)] pl-9 pr-3 text-sm"
            />
          </div>
          <select
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value)}
            className="h-10 rounded-lg border border-[color:var(--sll-b-input-border)] bg-[color:var(--sll-b-input-bg)] px-3 text-sm"
          >
            <option value="all">Todas as etapas</option>
            {Object.entries(STAGE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select
            value={originFilter}
            onChange={(e) => setOriginFilter(e.target.value)}
            className="h-10 rounded-lg border border-[color:var(--sll-b-input-border)] bg-[color:var(--sll-b-input-bg)] px-3 text-sm"
          >
            <option value="all">Todas as origens</option>
            <option value="calculadora">Tag: calculadora</option>
            {origins.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[color:var(--sll-b-tx-600)]">
          <input
            type="checkbox"
            checked={includeTests}
            onChange={(e) => setIncludeTests(e.target.checked)}
          />
          Mostrar registros marcados como teste (sempre fora das contagens reais)
        </label>
      </SllCard>

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {errorMsg}
        </div>
      )}

      {/* Editor inline de transição de etapa */}
      {editingLead && (
        <SllCard className="border-[color:var(--sll-b-brand-border)] p-4">
          <form onSubmit={saveTransition} className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="sll-card-title">
                Atualizar etapa — {editingLead.name} ({STAGE_LABELS[editingLead.stage]})
              </div>
              <button
                type="button"
                onClick={() => setEditingLead(null)}
                className="text-xs font-semibold text-[color:var(--sll-b-tx-500)]"
              >
                Fechar
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div>
                <label className="sll-label">Nova etapa</label>
                <select
                  value={nextStage}
                  onChange={(e) => setNextStage(e.target.value as LeadStage)}
                  className="h-10 w-full rounded-lg border border-[color:var(--sll-b-input-border)] bg-[color:var(--sll-b-input-bg)] px-3 text-sm"
                >
                  {Object.entries(STAGE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              {(nextStage === 'perdido' || nextStage === 'cancelado') && (
                <div>
                  <label className="sll-label">Motivo obrigatório</label>
                  <select
                    value={exitReason}
                    onChange={(e) => setExitReason(e.target.value as ExitReason)}
                    className="h-10 w-full rounded-lg border border-[color:var(--sll-b-input-border)] bg-[color:var(--sll-b-input-bg)] px-3 text-sm"
                  >
                    {Object.entries(EXIT_REASON_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {nextStage === 'pagante_fundador' && (
                <div className="space-y-2">
                  <div>
                    <label className="sll-label">Plano fundador</label>
                    <select
                      value={founderPlan}
                      onChange={(e) => setFounderPlan(e.target.value as 'mensal_147' | 'anual_1470')}
                      className="h-10 w-full rounded-lg border border-[color:var(--sll-b-input-border)] bg-[color:var(--sll-b-input-bg)] px-3 text-sm"
                    >
                      <option value="mensal_147">Mensal — R$ 147/mês</option>
                      <option value="anual_1470">Anual — R$ 1.470/ano</option>
                    </select>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={founderImpl}
                      onChange={(e) => setFounderImpl(e.target.checked)}
                    />
                    Implantação registrada
                  </label>
                </div>
              )}

              <div className={nextStage === 'perdido' || nextStage === 'cancelado' ? '' : 'md:col-span-2'}>
                <label className="sll-label">Observação curta</label>
                <input
                  value={exitNotes}
                  onChange={(e) => setExitNotes(e.target.value)}
                  placeholder="Opcional"
                  className="h-10 w-full rounded-lg border border-[color:var(--sll-b-input-border)] bg-[color:var(--sll-b-input-bg)] px-3 text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <SllButton type="button" variant="secondary" onClick={() => setEditingLead(null)}>
                Cancelar
              </SllButton>
              <SllButton type="submit" disabled={saving}>
                {saving ? 'Salvando...' : 'Salvar etapa'}
              </SllButton>
            </div>
          </form>
        </SllCard>
      )}

      {/* Tabela */}
      <SllCard className="overflow-x-auto p-0">
        <table className="w-full min-w-[1080px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[color:var(--sll-tbl-border)] bg-[color:var(--sll-tbl-head)]">
              <th className="sll-th px-3 py-2.5">Lead / Contato</th>
              <th className="sll-th px-3 py-2.5">Loja & Etiquetas</th>
              <th className="sll-th px-3 py-2.5">Resultado</th>
              <th className="sll-th px-3 py-2.5">Origem / UTM</th>
              <th className="sll-th px-3 py-2.5">Consentimento</th>
              <th className="sll-th px-3 py-2.5">Etapa & Data</th>
              <th className="sll-th px-3 py-2.5">Ações</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-[color:var(--sll-b-tx-500)]">
                  Carregando leads...
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-[color:var(--sll-b-tx-500)]">
                  Nenhum lead encontrado para o filtro atual.
                </td>
              </tr>
            ) : (
              filtered.map((r) => (
                <tr
                  key={r.id}
                  className="border-b border-[color:var(--sll-tbl-divider)] hover:bg-[color:var(--sll-tbl-hover)]"
                >
                  <td className="px-3 py-2.5 align-top">
                    <div className="flex items-center gap-1.5 font-semibold text-[color:var(--sll-b-tx-900)]">
                      <span>{r.name}</span>
                      {r.is_test_lead && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                          <FlaskConical className="h-3 w-3" />
                          TESTE
                        </span>
                      )}
                    </div>
                    <div className="text-[color:var(--sll-b-tx-500)]">
                      {r.contact_type}: {r.contact}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <div className="font-medium">{r.store_platform}</div>
                    <div className="text-[color:var(--sll-b-tx-500)]">
                      {r.orders_range} (média {r.orders_midpoint}) · {formatBRL(r.avg_label_cost)} · {r.integrators_count}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <div className="font-semibold">{formatBRL(r.estimated_monthly_spend)}/mês</div>
                    <div className="text-[color:var(--sll-b-tx-500)]">
                      {formatBRL(r.savings_min_month)}–{formatBRL(r.savings_max_month)}/mês
                    </div>
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <div className="font-medium">{r.origin || 'direto'}</div>
                    <div className="max-w-[180px] truncate text-[color:var(--sll-b-tx-500)]">
                      {r.utm_params && Object.keys(r.utm_params).length > 0
                        ? JSON.stringify(r.utm_params)
                        : 'sem UTM'}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    {r.marketing_opt_out ? (
                      <span className="inline-flex items-center gap-1 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-800">
                        <ShieldOff className="h-3 w-3" />
                        Descadastrado
                      </span>
                    ) : r.consent_accepted ? (
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                        <CheckCircle2 className="h-3 w-3" />
                        {formatDatePt(r.consent_at)}
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold text-red-700">Sem consentimento</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <div className="font-semibold">{STAGE_LABELS[r.stage]}</div>
                    <div className="text-[color:var(--sll-b-tx-500)]">
                      Atualizada: {formatDatePt(r.stage_updated_at || r.created_at)}
                    </div>
                    {r.exit_reason && (r.stage === 'perdido' || r.stage === 'cancelado') && (
                      <div className="text-[10px] text-red-700">
                        Motivo: {EXIT_REASON_LABELS[r.exit_reason]}
                      </div>
                    )}
                    {r.stage === 'pagante_fundador' && r.founder_plan && (
                      <div className="text-[10px] text-emerald-700">
                        {r.founder_plan === 'anual_1470' ? 'Anual R$ 1.470' : 'Mensal R$ 147'}
                        {r.founder_implementation_recorded ? ' · Impl. ok' : ''}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <div className="flex flex-col gap-1">
                      <button
                        type="button"
                        onClick={() => openTransition(r)}
                        className="rounded border border-[color:var(--sll-b-bd-300)] px-2 py-1 text-[11px] font-semibold hover:bg-[color:var(--sll-b-bg-hover)]"
                      >
                        Mudar etapa
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleOptOut(r)}
                        className="rounded border border-[color:var(--sll-b-bd-300)] px-2 py-1 text-[11px] text-[color:var(--sll-b-tx-600)] hover:bg-[color:var(--sll-b-bg-hover)]"
                      >
                        {r.marketing_opt_out ? 'Reativar aceite' : 'Registrar saída'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </SllCard>
    </div>
  );
}

