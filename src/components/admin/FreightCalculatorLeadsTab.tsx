import React, { useEffect, useMemo, useState } from 'react';
import { Download, Search, ShieldOff, CheckCircle2, AlertCircle, FlaskConical } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { SllButton } from '@/components/sll';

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

const SURFACE_CLS =
  'rounded-2xl border border-[#1e293b] bg-[#0f172a] text-[#f8fafc]';
const CONTROL_CLS =
  'rounded-xl border border-[#1e293b] bg-[#020617] text-[#f8fafc] placeholder:text-[#64748b]';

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
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [includeTests, setIncludeTests] = useState<boolean>(true);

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

      const rowTag =
        r.origin === 'calculadora' || (r.origin?.startsWith('calc') || r.origin === 'qa_teste' || r.origin === 'teste_e2e') || r.origin === 'qa_teste' || r.origin === 'teste_e2e'
          ? 'calculadora'
          : r.origin || 'direto';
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
  }, [rows, includeTests, stageFilter, originFilter, tagFilter, preset, search]);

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
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className={`${SURFACE_CLS} p-4`}>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#94a3b8]">Leads reais</div>
          <div className="mt-1 text-2xl font-bold text-[#f8fafc]">{kpis.totalReal}</div>
        </div>
        <div className={`${SURFACE_CLS} p-4`}>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#94a3b8]">Novos (7d)</div>
          <div className="mt-1 text-2xl font-bold text-[#f8fafc]">{kpis.newWeek}</div>
        </div>
        <div className={`${SURFACE_CLS} p-4`}>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#94a3b8]">Travados (3d/48h)</div>
          <div className="mt-1 text-2xl font-bold text-[#f8fafc]">{kpis.stuckCount}</div>
        </div>
        <div className={`${SURFACE_CLS} p-4`}>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#94a3b8]">Fundadores (10 vagas)</div>
          <div className="mt-1 text-2xl font-bold text-[#f8fafc]">{kpis.foundersTotal}/10</div>
          <div className="mt-0.5 text-xs text-[#94a3b8]">
            Mensal {kpis.monthlyFounders} · Anual {kpis.annualFounders}
          </div>
        </div>
        <div className={`${SURFACE_CLS} p-4`}>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#94a3b8]">Perdidos</div>
          <div className="mt-1 text-2xl font-bold text-[#f8fafc]">{kpis.lostCount}</div>
          <div className="mt-0.5 text-xs text-[#94a3b8]">
            {lostBreakdown.map(([k, c]) => `${EXIT_REASON_LABELS[k as ExitReason] || k}: ${c}`).join(' · ') || '—'}
          </div>
        </div>
      </div>

      <div className={`${SURFACE_CLS} space-y-3 p-4`}>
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
                className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  preset === key
                    ? 'border-[#fd8539] bg-[rgba(253,133,57,0.16)] text-[#fed7aa]'
                    : 'border-[#1e293b] bg-[#020617] text-[#94a3b8] hover:text-[#f8fafc]'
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

        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-5">
          <div className="relative md:col-span-2">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748b]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nome, WhatsApp, e-mail, plataforma ou origem..."
              className={`${CONTROL_CLS} h-10 w-full pl-9 pr-3 text-sm`}
            />
          </div>
          <select
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
            className={`${CONTROL_CLS} h-10 px-3 text-sm`}
          >
            <option value="all">Todas as tags</option>
            <option value="calculadora">Tag: calculadora</option>
          </select>
          <select
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value)}
            className={`${CONTROL_CLS} h-10 px-3 text-sm`}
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
            className={`${CONTROL_CLS} h-10 px-3 text-sm`}
          >
            <option value="all">Todas as origens</option>
            {origins.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#94a3b8]">
          <input
            type="checkbox"
            checked={includeTests}
            onChange={(e) => setIncludeTests(e.target.checked)}
            className="rounded border-[#334155] bg-[#020617]"
          />
          Mostrar registros marcados como teste (sempre fora das contagens reais)
        </label>
      </div>

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-950/50 px-4 py-3 text-sm text-red-200">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {errorMsg}
        </div>
      )}

      {editingLead && (
        <div className={`${SURFACE_CLS} border-[#fd8539]/50 p-4`}>
          <form onSubmit={saveTransition} className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-sm font-semibold text-[#f8fafc]">
                Atualizar etapa — {editingLead.name} ({STAGE_LABELS[editingLead.stage]})
              </div>
              <button
                type="button"
                onClick={() => setEditingLead(null)}
                className="text-xs font-semibold text-[#94a3b8] hover:text-[#f8fafc]"
              >
                Fechar
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#94a3b8]">Nova etapa</label>
                <select
                  value={nextStage}
                  onChange={(e) => setNextStage(e.target.value as LeadStage)}
                  className={`${CONTROL_CLS} h-10 w-full px-3 text-sm`}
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
                  <label className="mb-1 block text-xs font-semibold text-[#94a3b8]">Motivo obrigatório</label>
                  <select
                    value={exitReason}
                    onChange={(e) => setExitReason(e.target.value as ExitReason)}
                    className={`${CONTROL_CLS} h-10 w-full px-3 text-sm`}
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
                    <label className="mb-1 block text-xs font-semibold text-[#94a3b8]">Plano fundador</label>
                    <select
                      value={founderPlan}
                      onChange={(e) => setFounderPlan(e.target.value as 'mensal_147' | 'anual_1470')}
                      className={`${CONTROL_CLS} h-10 w-full px-3 text-sm`}
                    >
                      <option value="mensal_147">Mensal — R$ 147/mês</option>
                      <option value="anual_1470">Anual — R$ 1.470/ano</option>
                    </select>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs text-[#cbd5e1]">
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
                <label className="mb-1 block text-xs font-semibold text-[#94a3b8]">Observação curta</label>
                <input
                  value={exitNotes}
                  onChange={(e) => setExitNotes(e.target.value)}
                  placeholder="Opcional"
                  className={`${CONTROL_CLS} h-10 w-full px-3 text-sm`}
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
        </div>
      )}

      <div className={`${SURFACE_CLS} overflow-x-auto p-0`}>
        <table className="w-full min-w-[1080px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[#1e293b] bg-[#1e293b]/70">
              <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#94a3b8]">Lead / Contato</th>
              <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#94a3b8]">Loja & Etiquetas</th>
              <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#94a3b8]">Resultado</th>
              <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#94a3b8]">Origem / UTM</th>
              <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#94a3b8]">Consentimento</th>
              <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#94a3b8]">Etapa & Data</th>
              <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#94a3b8]">Ações</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-[#94a3b8]">
                  Carregando leads...
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-[#94a3b8]">
                  Nenhum lead encontrado para o filtro atual.
                </td>
              </tr>
            ) : (
              filtered.map((r) => (
                <tr
                  key={r.id}
                  className="border-b border-[#1e293b] hover:bg-[#1e293b]/40"
                >
                  <td className="px-3 py-2.5 align-top">
                    <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[#f8fafc]">
                      <span>{r.name}</span>
                      <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                        calculadora
                      </span>
                      {r.is_test_lead && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                          <FlaskConical className="h-3 w-3" />
                          TESTE
                        </span>
                      )}
                    </div>
                    <div className="text-[#94a3b8]">
                      {r.contact_type}: {r.contact}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <div className="font-medium text-[#f8fafc]">{r.store_platform}</div>
                    <div className="text-[#94a3b8]">
                      {r.orders_range} (média {r.orders_midpoint}) · {formatBRL(r.avg_label_cost)} · {r.integrators_count}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <div className="font-semibold text-[#f8fafc]">{formatBRL(r.estimated_monthly_spend)}/mês</div>
                    <div className="text-[#94a3b8]">
                      {formatBRL(r.savings_min_month)}–{formatBRL(r.savings_max_month)}/mês
                    </div>
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <div className="font-medium text-[#f8fafc]">{r.origin || 'direto'}</div>
                    <div className="max-w-[180px] truncate text-[#94a3b8]">
                      {r.utm_params && Object.keys(r.utm_params).length > 0
                        ? JSON.stringify(r.utm_params)
                        : 'sem UTM'}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    {r.marketing_opt_out ? (
                      <span className="inline-flex items-center gap-1 rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300">
                        <ShieldOff className="h-3 w-3" />
                        Descadastrado
                      </span>
                    ) : r.consent_accepted ? (
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" />
                        {formatDatePt(r.consent_at)}
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold text-red-300">Sem consentimento</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <div className="font-semibold text-[#f8fafc]">{STAGE_LABELS[r.stage]}</div>
                    <div className="text-[#94a3b8]">
                      Atualizada: {formatDatePt(r.stage_updated_at || r.created_at)}
                    </div>
                    {r.exit_reason && (r.stage === 'perdido' || r.stage === 'cancelado') && (
                      <div className="text-[10px] text-red-300">
                        Motivo: {EXIT_REASON_LABELS[r.exit_reason]}
                      </div>
                    )}
                    {r.stage === 'pagante_fundador' && r.founder_plan && (
                      <div className="text-[10px] text-emerald-300">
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
                        className="rounded-lg border border-[#334155] bg-[#020617] px-2 py-1 text-[11px] font-semibold text-[#f8fafc] hover:bg-[#1e293b]"
                      >
                        Mudar etapa
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleOptOut(r)}
                        className="rounded-lg border border-[#334155] bg-[#020617] px-2 py-1 text-[11px] text-[#94a3b8] hover:bg-[#1e293b] hover:text-[#f8fafc]"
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
      </div>
    </div>
  );
}

