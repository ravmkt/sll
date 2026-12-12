import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, CheckCircle2, Eye, Pencil, Plus, Trash2, XCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, SllFilterBar, SllSearch, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllPeriodFilter, PERIOD_ALL, periodRange } from '@/components/sll/SllPeriodFilter';
import type { PeriodValue } from '@/components/sll/SllPeriodFilter';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';

const sb: any = supabase;

const brl = (n: number | null | undefined) =>
  (n == null || !Number.isFinite(Number(n))
    ? 'R$ 0,00'
    : Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));

const brDate = (iso: string | null | undefined) => {
  if (!iso) return '-';
  const limpo = String(iso).slice(0, 10);
  const p = limpo.split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : limpo;
};

const parseMoneyBr = (raw: string): number => {
  const s = raw.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
  const v = Number(s);
  return Number.isFinite(v) ? v : 0;
};

type SortCol = 'vencimento' | 'pessoa' | 'documento' | 'categoria' | 'status' | 'valor';
type SortDir = 'asc' | 'desc';

interface Lan {
  id: string;
  external_id: string | null;
  pessoa_nome: string | null;
  pessoa_doc: string | null;
  data_emissao: string | null;
  data_vencimento: string | null;
  data_liquidacao: string | null;
  valor_documento: number | null;
  valor_pago: number | null;
  situacao: string | null;
  numero_documento: string | null;
  categoria: string | null;
  conta_financeira: string | null;
  historico: string | null;
}

interface FormState {
  id: string | null;
  pessoa_nome: string;
  pessoa_doc: string;
  numero_documento: string;
  categoria: string;
  valor_documento: string;
  data_vencimento: string;
  data_liquidacao: string;
  situacao: string;
  conta_financeira: string;
  historico: string;
}

const hojeIso = () => new Date().toISOString().slice(0, 10);

const formVazio = (): FormState => ({
  id: null,
  pessoa_nome: '',
  pessoa_doc: '',
  numero_documento: '',
  categoria: 'Operacional',
  valor_documento: '0,00',
  data_vencimento: hojeIso(),
  data_liquidacao: '',
  situacao: 'pendente',
  conta_financeira: 'Pix',
  historico: '',
});

const statusLabel = (st: string | null | undefined, vencIso: string | null | undefined): string => {
  const s = (st || '').toLowerCase();
  if (s === 'pago' || s === 'liquidado') return 'Pago';
  if (s === 'cancelada' || s === 'cancelado') return 'Cancelado';
  if (s === 'parcial') return 'Parcial';
  if (s === 'atrasada' || s === 'vencido') return 'Vencido';
  if (vencIso && vencIso.slice(0, 10) < hojeIso()) return 'Vencido';
  return 'Em aberto';
};

export default function FinanceiroLancamentosPage({ tipo }: { tipo: 'pagar' | 'receber' }) {
  const { storeId } = useLoja();
  const [lans, setLans] = useState<Lan[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [busca, setBusca] = useState('');
  const [periodo, setPeriodo] = useState<PeriodValue>(PERIOD_ALL);
  const [situacaoFiltro, setSituacaoFiltro] = useState('');
  const [sortCol, setSortCol] = useState<SortCol>('vencimento');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>(formVazio);
  const [detalhe, setDetalhe] = useState<Lan | null>(null);

  const titulo = tipo === 'pagar' ? 'Contas a Pagar' : 'Contas a Receber';
  const subtitulo =
    tipo === 'pagar'
      ? 'Lançamentos a pagar importados do Bling e cadastrados manualmente.'
      : 'Lançamentos a receber importados do Bling e cadastrados manualmente.';

  const carregar = useCallback(async () => {
    if (!storeId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await sb
        .from('gestor_fin_lancamentos')
        .select(
          'id, external_id, pessoa_nome, pessoa_doc, data_emissao, data_vencimento, data_liquidacao, valor_documento, valor_pago, situacao, numero_documento, categoria, conta_financeira, historico'
        )
        .eq('store_id', storeId)
        .eq('tipo', tipo)
        .order('data_vencimento', { ascending: false, nullsFirst: false })
        .limit(2000);
      if (error) {
        showError('Falha ao carregar lançamentos: ' + error.message);
        setLans([]);
      } else {
        setLans((data || []) as Lan[]);
      }
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar lançamentos.');
      setLans([]);
    } finally {
      setLoading(false);
    }
  }, [storeId, tipo]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const alternarOrdem = (col: SortCol) => {
    if (sortCol === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(col);
      setSortDir(col === 'valor' || col === 'vencimento' ? 'desc' : 'asc');
    }
  };

  const filtradosEOrdenados = useMemo(() => {
    const range = periodRange(periodo);
    const q = busca.trim().toLowerCase();

    const lista = lans.filter((l) => {
      const rotuloSt = statusLabel(l.situacao, l.data_vencimento).toLowerCase();
      if (situacaoFiltro) {
        const alvo = situacaoFiltro.toLowerCase();
        if (rotuloSt !== alvo && (l.situacao || '').toLowerCase() !== alvo) return false;
      }

      if (range?.from || range?.to) {
        const dRef = (l.data_vencimento || l.data_emissao || '').slice(0, 10);
        if (!dRef) return false;
        if (range.from && dRef < range.from.slice(0, 10)) return false;
        if (range.to && dRef > range.to.slice(0, 10)) return false;
      }

      if (q) {
        const match =
          (l.pessoa_nome || '').toLowerCase().includes(q) ||
          (l.numero_documento || '').toLowerCase().includes(q) ||
          (l.categoria || '').toLowerCase().includes(q) ||
          (l.historico || '').toLowerCase().includes(q);
        if (!match) return false;
      }

      return true;
    });

    const fator = sortDir === 'asc' ? 1 : -1;
    return [...lista].sort((a, b) => {
      if (sortCol === 'valor') {
        return ((Number(a.valor_documento) || 0) - (Number(b.valor_documento) || 0)) * fator;
      }
      if (sortCol === 'vencimento') {
        const da = a.data_vencimento || '';
        const db = b.data_vencimento || '';
        return da.localeCompare(db) * fator;
      }
      if (sortCol === 'pessoa') {
        return (a.pessoa_nome || '').localeCompare(b.pessoa_nome || '', 'pt-BR') * fator;
      }
      if (sortCol === 'documento') {
        return (a.numero_documento || '').localeCompare(b.numero_documento || '', 'pt-BR') * fator;
      }
      if (sortCol === 'categoria') {
        return (a.categoria || '').localeCompare(b.categoria || '', 'pt-BR') * fator;
      }
      return (
        statusLabel(a.situacao, a.data_vencimento).localeCompare(
          statusLabel(b.situacao, b.data_vencimento),
          'pt-BR'
        ) * fator
      );
    });
  }, [lans, situacaoFiltro, periodo, busca, sortCol, sortDir]);

  const totais = useMemo(() => {
    let aberto = 0;
    let liquidado = 0;
    let soma = 0;

    for (const item of filtradosEOrdenados) {
      const val = Number(item.valor_documento) || 0;
      soma += val;
      const st = (item.situacao || '').toLowerCase();
      if (st === 'pago' || st === 'cancelada' || st === 'cancelado' || st === 'liquidado') {
        liquidado += Number(item.valor_pago) || val;
      } else {
        aberto += val;
      }
    }

    return { aberto, liquidado, soma, qtd: filtradosEOrdenados.length };
  }, [filtradosEOrdenados]);

  const abrirNovo = () => {
    setForm(formVazio());
    setFormOpen(true);
  };

  const abrirEdicao = (item: Lan) => {
    setForm({
      id: item.id,
      pessoa_nome: item.pessoa_nome || '',
      pessoa_doc: item.pessoa_doc || '',
      numero_documento: item.numero_documento || '',
      categoria: item.categoria || 'Operacional',
      valor_documento: (Number(item.valor_documento) || 0).toLocaleString('pt-BR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
      data_vencimento: (item.data_vencimento || hojeIso()).slice(0, 10),
      data_liquidacao: (item.data_liquidacao || '').slice(0, 10),
      situacao: item.situacao || 'pendente',
      conta_financeira: item.conta_financeira || 'Pix',
      historico: item.historico || '',
    });
    setFormOpen(true);
  };

  const salvarLancamento = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storeId) {
      showError('Loja não selecionada.');
      return;
    }
    if (!form.pessoa_nome.trim()) {
      showError('Informe o nome do fornecedor/responsável.');
      return;
    }

    setSaving(true);
    const valorNum = parseMoneyBr(form.valor_documento);
    const isPago = form.situacao === 'pago';
    const payload: Record<string, any> = {
      store_id: storeId,
      tipo,
      pessoa_nome: form.pessoa_nome.trim(),
      pessoa_doc: form.pessoa_doc.trim() || null,
      numero_documento: form.numero_documento.trim() || null,
      categoria: form.categoria.trim() || null,
      valor_documento: valorNum,
      valor_pago: isPago ? valorNum : null,
      data_vencimento: form.data_vencimento || hojeIso(),
      data_liquidacao: isPago ? form.data_liquidacao || hojeIso() : null,
      situacao: form.situacao,
      conta_financeira: form.conta_financeira.trim() || null,
      historico: form.historico.trim() || null,
    };

    try {
      if (form.id) {
        const { error } = await sb
          .from('gestor_fin_lancamentos')
          .update(payload)
          .eq('id', form.id)
          .eq('store_id', storeId);
        if (error) throw error;
        showSuccess('Lançamento atualizado.');
      } else {
        payload.external_id = `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        payload.data_emissao = hojeIso();
        const { error } = await sb.from('gestor_fin_lancamentos').insert(payload);
        if (error) throw error;
        showSuccess('Nova conta lançada.');
      }
      setFormOpen(false);
      await carregar();
    } catch (err) {
      showError((err as Error).message || 'Erro ao salvar lançamento.');
    } finally {
      setSaving(false);
    }
  };

  const alterarSituacaoRapida = async (item: Lan, novaSit: string) => {
    if (!storeId) return;
    const isPago = novaSit === 'pago';
    const val = Number(item.valor_documento) || 0;
    try {
      const { error } = await sb
        .from('gestor_fin_lancamentos')
        .update({
          situacao: novaSit,
          valor_pago: isPago ? val : null,
          data_liquidacao: isPago ? hojeIso() : null,
        })
        .eq('id', item.id)
        .eq('store_id', storeId);
      if (error) throw error;
      showSuccess(isPago ? 'Lançamento marcado como pago.' : 'Situação atualizada.');
      await carregar();
    } catch (err) {
      showError((err as Error).message || 'Não foi possível atualizar a situação.');
    }
  };

  const excluirLancamento = async (item: Lan) => {
    if (!storeId) return;
    try {
      const { error } = await sb
        .from('gestor_fin_lancamentos')
        .delete()
        .eq('id', item.id)
        .eq('store_id', storeId);
      if (error) throw error;
      showSuccess('Lançamento excluído.');
      if (detalhe?.id === item.id) setDetalhe(null);
      await carregar();
    } catch (err) {
      showError((err as Error).message || 'Não foi possível excluir o lançamento.');
    }
  };

  const renderSortIcon = (col: SortCol) => {
    if (sortCol !== col) return <ArrowUpDown size={13} className="opacity-45" />;
    return sortDir === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />;
  };

  return (
    <div className="space-y-5">
      <SllPageHeader
        title={titulo}
        subtitle={subtitulo}
        actions={
          <button type="button" onClick={abrirNovo} className={sllBtnPrimary}>
            <Plus size={16} />
            Nova conta a pagar
          </button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
          <p className="text-xs text-[color:var(--sll-text-muted)]">Em aberto</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{brl(totais.aberto)}</p>
        </div>
        <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
          <p className="text-xs text-[color:var(--sll-text-muted)]">Liquidado / cancelado</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{brl(totais.liquidado)}</p>
        </div>
        <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
          <p className="text-xs text-[color:var(--sll-text-muted)]">Total do filtro</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{brl(totais.soma)}</p>
          <p className="mt-0.5 text-xs text-[color:var(--sll-text-muted)]">{totais.qtd} lançamento(s)</p>
        </div>
      </div>

      <SllFilterBar>
        <SllField label="Buscar">
          <SllSearch
            value={busca}
            onChange={setBusca}
            placeholder="Fornecedor, documento ou categoria..."
          />
        </SllField>

        <SllField label="Período">
          <SllPeriodFilter value={periodo} onChange={setPeriodo} />
        </SllField>

        <SllField label="Status">
          <select
            value={situacaoFiltro}
            onChange={(e) => setSituacaoFiltro(e.target.value)}
            className={sllFieldCls}
          >
            <option value="">Todos os status</option>
            <option value="Em aberto">Em aberto</option>
            <option value="Vencido">Vencido</option>
            <option value="Pago">Pago</option>
            <option value="Cancelado">Cancelado</option>
          </select>
        </SllField>
      </SllFilterBar>

      <div className="overflow-x-auto rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] shadow-sm">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[color:var(--sll-b-card-bd)] text-xs uppercase tracking-wider text-[color:var(--sll-text-muted)]">
              <th className="px-4 py-3">
                <button
                  type="button"
                  onClick={() => alternarOrdem('vencimento')}
                  className="inline-flex cursor-pointer items-center gap-1 font-bold uppercase hover:text-[color:var(--sll-b-brand)]"
                >
                  Vencimento {renderSortIcon('vencimento')}
                </button>
              </th>
              <th className="px-4 py-3">
                <button
                  type="button"
                  onClick={() => alternarOrdem('pessoa')}
                  className="inline-flex cursor-pointer items-center gap-1 font-bold uppercase hover:text-[color:var(--sll-b-brand)]"
                >
                  Fornecedor {renderSortIcon('pessoa')}
                </button>
              </th>
              <th className="px-4 py-3">
                <button
                  type="button"
                  onClick={() => alternarOrdem('documento')}
                  className="inline-flex cursor-pointer items-center gap-1 font-bold uppercase hover:text-[color:var(--sll-b-brand)]"
                >
                  Documento {renderSortIcon('documento')}
                </button>
              </th>
              <th className="px-4 py-3">
                <button
                  type="button"
                  onClick={() => alternarOrdem('categoria')}
                  className="inline-flex cursor-pointer items-center gap-1 font-bold uppercase hover:text-[color:var(--sll-b-brand)]"
                >
                  Categoria {renderSortIcon('categoria')}
                </button>
              </th>
              <th className="px-4 py-3">
                <button
                  type="button"
                  onClick={() => alternarOrdem('status')}
                  className="inline-flex cursor-pointer items-center gap-1 font-bold uppercase hover:text-[color:var(--sll-b-brand)]"
                >
                  Status {renderSortIcon('status')}
                </button>
              </th>
              <th className="px-4 py-3 text-right">
                <button
                  type="button"
                  onClick={() => alternarOrdem('valor')}
                  className="ml-auto inline-flex cursor-pointer items-center gap-1 font-bold uppercase hover:text-[color:var(--sll-b-brand)]"
                >
                  Valor {renderSortIcon('valor')}
                </button>
              </th>
              <th className="px-4 py-3 text-right">Ações</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-sm text-[color:var(--sll-text-muted)]">
                  Carregando lançamentos...
                </td>
              </tr>
            ) : filtradosEOrdenados.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-sm text-[color:var(--sll-text-muted)]">
                  Nenhum lançamento encontrado para os filtros selecionados.
                </td>
              </tr>
            ) : (
              filtradosEOrdenados.map((item) => {
                const stRotulo = statusLabel(item.situacao, item.data_vencimento);
                const estaPago = stRotulo === 'Pago';
                return (
                  <tr
                    key={item.id}
                    className="border-b border-[color:var(--sll-b-card-bd)] last:border-b-0 hover:bg-[color:var(--sll-b-brand-soft)]/30"
                  >
                    <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                      {brDate(item.data_vencimento)}
                    </td>
                    <td className="px-4 py-3 font-medium">{item.pessoa_nome || '-'}</td>
                    <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                      {item.numero_documento || '-'}
                    </td>
                    <td className="px-4 py-3">{item.categoria || '-'}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="inline-flex rounded-full border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] px-2.5 py-0.5 text-xs font-semibold text-[color:var(--sll-b-brand)]">
                        {stRotulo}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold whitespace-nowrap tabular-nums">
                      {brl(item.valor_documento)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          title="Visualizar"
                          onClick={() => setDetalhe(item)}
                          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[color:var(--sll-b-card-bd)] hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)]"
                        >
                          <Eye size={14} />
                        </button>
                        <button
                          type="button"
                          title="Editar"
                          onClick={() => abrirEdicao(item)}
                          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[color:var(--sll-b-card-bd)] hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)]"
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          title={estaPago ? 'Marcar como pendente' : 'Marcar como pago'}
                          onClick={() => void alterarSituacaoRapida(item, estaPago ? 'pendente' : 'pago')}
                          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[color:var(--sll-b-card-bd)] hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)]"
                        >
                          <CheckCircle2 size={14} />
                        </button>
                        <button
                          type="button"
                          title="Cancelar conta"
                          onClick={() => void alterarSituacaoRapida(item, 'cancelada')}
                          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[color:var(--sll-b-card-bd)] hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)]"
                        >
                          <XCircle size={14} />
                        </button>
                        <button
                          type="button"
                          title="Excluir"
                          onClick={() => void excluirLancamento(item)}
                          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[color:var(--sll-b-card-bd)] hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)]"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <SllModal
        open={formOpen}
        onOpenChange={(open) => {
          if (!saving) setFormOpen(open);
        }}
        title={form.id ? 'Editar conta a pagar' : 'Nova conta a pagar'}
        size="md"
        footer={
          <>
            <button type="button" onClick={() => setFormOpen(false)} disabled={saving} className={sllBtnGhost}>
              Cancelar
            </button>
            <button type="submit" form="sll-form-lancamento-pagar" disabled={saving} className={sllBtnPrimary}>
              {saving ? 'Salvando...' : 'Salvar lançamento'}
            </button>
          </>
        }
      >
        <form id="sll-form-lancamento-pagar" onSubmit={salvarLancamento} className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold">Fornecedor *</label>
            <input
              type="text"
              required
              value={form.pessoa_nome}
              onChange={(e) => setForm((f) => ({ ...f, pessoa_nome: e.target.value }))}
              placeholder="Nome do fornecedor"
              className={sllFieldCls}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">CPF / CNPJ</label>
            <input
              type="text"
              value={form.pessoa_doc}
              onChange={(e) => setForm((f) => ({ ...f, pessoa_doc: e.target.value }))}
              className={sllFieldCls}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Número do documento</label>
            <input
              type="text"
              value={form.numero_documento}
              onChange={(e) => setForm((f) => ({ ...f, numero_documento: e.target.value }))}
              className={sllFieldCls}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Valor (R$) *</label>
            <input
              type="text"
              required
              value={form.valor_documento}
              onChange={(e) => setForm((f) => ({ ...f, valor_documento: e.target.value }))}
              className={sllFieldCls + ' tabular-nums'}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Vencimento *</label>
            <input
              type="date"
              required
              value={form.data_vencimento}
              onChange={(e) => setForm((f) => ({ ...f, data_vencimento: e.target.value }))}
              className={sllFieldCls}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Situação</label>
            <select
              value={form.situacao}
              onChange={(e) => setForm((f) => ({ ...f, situacao: e.target.value }))}
              className={sllFieldCls}
            >
              <option value="pendente">Em aberto</option>
              <option value="pago">Pago</option>
              <option value="atrasada">Vencido</option>
              <option value="cancelada">Cancelado</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Categoria</label>
            <input
              type="text"
              value={form.categoria}
              onChange={(e) => setForm((f) => ({ ...f, categoria: e.target.value }))}
              className={sllFieldCls}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Conta / Forma</label>
            <input
              type="text"
              value={form.conta_financeira}
              onChange={(e) => setForm((f) => ({ ...f, conta_financeira: e.target.value }))}
              className={sllFieldCls}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold">Histórico / Observações</label>
            <input
              type="text"
              value={form.historico}
              onChange={(e) => setForm((f) => ({ ...f, historico: e.target.value }))}
              className={sllFieldCls}
            />
          </div>
        </form>
      </SllModal>

      <SllModal
        open={!!detalhe}
        onOpenChange={(open) => {
          if (!open) setDetalhe(null);
        }}
        title="Detalhes do lançamento"
        size="md"
        footer={
          <button type="button" onClick={() => setDetalhe(null)} className={sllBtnPrimary}>
            Fechar
          </button>
        }
      >
        {detalhe && (
          <div className="space-y-2 text-sm">
            <div><strong>Fornecedor:</strong> {detalhe.pessoa_nome || '-'}</div>
            <div><strong>Documento:</strong> {detalhe.numero_documento || '-'}</div>
            <div><strong>Categoria:</strong> {detalhe.categoria || '-'}</div>
            <div><strong>Vencimento:</strong> {brDate(detalhe.data_vencimento)}</div>
            <div><strong>Liquidação:</strong> {brDate(detalhe.data_liquidacao)}</div>
            <div><strong>Status:</strong> {statusLabel(detalhe.situacao, detalhe.data_vencimento)}</div>
            <div><strong>Valor:</strong> {brl(detalhe.valor_documento)}</div>
            {detalhe.historico && <div><strong>Histórico:</strong> {detalhe.historico}</div>}
          </div>
        )}
      </SllModal>
    </div>
  );
}