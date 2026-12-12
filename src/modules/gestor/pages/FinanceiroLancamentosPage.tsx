import { createPortal } from 'react-dom';
import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { showError } from '@/utils/toast';

const sb: any = supabase;

const SITUACOES = ['pago', 'pendente', 'parcial', 'cancelada', 'atrasada'];
const brl = (n: number | null) => (n == null ? '—' : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const brDate = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : '—');

interface Lan {
  id: string;
  external_id: string;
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

export default function FinanceiroLancamentosPage({ tipo }: { tipo: 'pagar' | 'receber' }) {
  useEffect(() => {
    if (typeof document === 'undefined' || !document.body) return;
    const alvo =
      document.querySelector('table')?.parentElement ||
      document.querySelector('main') ||
      document.body;
    if (!alvo || document.getElementById('sll-contas-pagar-mount')) return;

    const host = document.createElement('div');
    host.id = 'sll-contas-pagar-mount';
    alvo.parentElement?.insertBefore(host, alvo);

    let desmontado = false;
    let rootInst: { render: (node: unknown) => void; unmount: () => void } | null = null;

    void import('react-dom/client').then((mod) => {
      if (desmontado) return;
      rootInst = mod.createRoot(host);
      rootInst.render(<BarraOperacaoContasAPagar />);
    });

    return () => {
      desmontado = true;
      if (rootInst) {
        try { rootInst.unmount(); } catch {}
      }
      try { host.remove(); } catch {}
    };
  }, []);
  const { storeId } = useLoja();
  const [lans, setLans] = useState<Lan[] | null>(null);
  const [situacao, setSituacao] = useState('');
  const [busca, setBusca] = useState('');
  const titulo = tipo === 'pagar' ? 'Contas a Pagar' : 'Contas a Receber';

  useEffect(() => {
    if (!storeId) return;
    let viveu = true;
    setLans(null);
    (async () => {
      const { data, error } = await sb
        .from('gestor_fin_lancamentos')
        .select('id, external_id, pessoa_nome, pessoa_doc, data_emissao, data_vencimento, data_liquidacao, valor_documento, valor_pago, situacao, numero_documento, categoria, conta_financeira, historico')
        .eq('store_id', storeId)
        .eq('tipo', tipo)
        .order('data_vencimento', { ascending: false, nullsFirst: false })
        .limit(2000);
      if (!viveu) return;
      if (error) { showError('Falha ao carregar lançamentos: ' + error.message); setLans([]); return; }
      setLans(data || []);
    })();
    return () => { viveu = false; };
  }, [storeId, tipo]);

  const situacoesReais = useMemo(() => {
    const s = new Set<string>();
    for (const l of lans ?? []) if (l.situacao) s.add(l.situacao);
    return Array.from(s).sort();
  }, [lans]);

  const filtrados = useMemo(() => {
    let out = lans ?? [];
    if (situacao) out = out.filter((l) => (l.situacao ?? '') === situacao);
    if (busca.trim()) {
      const q = busca.trim().toLowerCase();
      out = out.filter((l) => (l.pessoa_nome ?? '').toLowerCase().includes(q) || (l.numero_documento ?? '').toLowerCase().includes(q) || (l.categoria ?? '').toLowerCase().includes(q));
    }
    return out;
  }, [lans, situacao, busca]);

  const tot = useMemo(() => {
    const t = { aberto: 0, pago: 0, total: 0 };
    for (const l of filtrados) {
      t.total += l.valor_documento ?? 0;
      const st = (l.situacao ?? '').toLowerCase();
      if (st === 'pago' || st === 'cancelada') t.pago += l.valor_pago ?? l.valor_documento ?? 0;
      else t.aberto += l.valor_documento ?? 0;
    }
    return t;
  }, [filtrados]);
  return (
    <div className="space-y-5">
      <SllPageHeader title={titulo} subtitle="Lançamentos importados do Bling (Centro de Migração) e lançados manualmente." />

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
          <p className="text-xs text-slate-500">Em aberto</p>
          <p className="mt-1 text-xl font-bold text-slate-800 dark:text-white">{brl(tot.aberto)}</p>
        </div>
        <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
          <p className="text-xs text-slate-500">Liquidado/cancelado</p>
          <p className="mt-1 text-xl font-bold text-slate-800 dark:text-white">{brl(tot.pago)}</p>
        </div>
        <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
          <p className="text-xs text-slate-500">Total do filtro</p>
          <p className="mt-1 text-xl font-bold text-slate-800 dark:text-white">{brl(tot.total)}</p>
          <p className="text-xs text-slate-500">{filtrados.length.toLocaleString('pt-BR')} lançamento(s)</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar por nome, documento ou categoria..."
          className="w-72 rounded-lg border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-3 py-2 text-sm outline-none focus:border-[color:var(--sll-b-brand)]"
        />
        <select
          value={situacao}
          onChange={(e) => setSituacao(e.target.value)}
          className="rounded-lg border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-3 py-2 text-sm"
        >
          <option value="">Todas as situações</option>
          {(situacoesReais.length > 0 ? situacoesReais : SITUACOES).map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>

      <section className="overflow-hidden rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] shadow-sm">
        {lans === null ? (
          <div className="flex items-center justify-center gap-2 p-10 text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin" /> Carregando lançamentos...
          </div>
        ) : filtrados.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Nenhum lançamento {lans.length === 0 ? 'importado ainda. Use o Centro de Migração (Backup Completo do Bling) para importar os CSVs de contas.' : 'no filtro atual.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[color:var(--sll-b-card-bd)] text-left text-xs text-slate-500">
                  <th className="px-4 py-3">Vencimento</th>
                  <th className="px-4 py-3">{tipo === 'pagar' ? 'Fornecedor' : 'Cliente'}</th>
                  <th className="px-4 py-3">Documento</th>
                  <th className="px-4 py-3">Categoria</th>
                  <th className="px-4 py-3">Situação</th>
                  <th className="px-4 py-3 text-right">Valor</th>
                  <th className="px-4 py-3 text-right">{tipo === 'pagar' ? 'Pago' : 'Recebido'}</th>
                </tr>
              </thead>
              <tbody>
                {filtrados.map((l) => {
                  const st = (l.situacao ?? '').toLowerCase();
                  const ok = st === 'pago';
                  const ruim = st === 'cancelada' || st === 'atrasada';
                  return (
                    <tr key={l.id} className="border-b border-[color:var(--sll-b-card-bd)]/50 last:border-0 hover:bg-[color:var(--sll-b-brand-soft)]/30">
                      <td className="px-4 py-2.5 whitespace-nowrap">{brDate(l.data_vencimento)}</td>
                      <td className="max-w-56 truncate px-4 py-2.5">{l.pessoa_nome || '—'}</td>
                      <td className="px-4 py-2.5">{l.numero_documento || l.external_id.replace('bling-', '')}</td>
                      <td className="max-w-40 truncate px-4 py-2.5 text-slate-500">{l.categoria || '—'}</td>
                      <td className="px-4 py-2.5">
                        <span className={'rounded-full px-2 py-0.5 text-xs ' + (ok ? 'bg-emerald-100 text-emerald-700' : ruim ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700')}>
                          {l.situacao || '—'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-medium">{brl(l.valor_documento)}</td>
                      <td className="px-4 py-2.5 text-right text-slate-500">{brl(l.valor_pago)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

/* SLL_CONTAS_A_PAGAR_COMPLETA_V1 */
interface ContaPagarItem {
  id: string;
  fornecedor: string;
  documento: string;
  categoria: string;
  valor: number;
  vencimento: string;
  pagamento: string;
  status: 'aberto' | 'vencido' | 'pago' | 'cancelado';
  formaPagamento: string;
  observacoes: string;
}

function formatarMoedaBr(val: number): string {
  return val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatarDataBr(iso: string): string {
  if (!iso) return '-';
  const partes = iso.slice(0, 10).split('-');
  if (partes.length !== 3) return iso;
  return `${partes[2]}/${partes[1]}/${partes[0]}`;
}

function parseValorPtBr(rawVal: string): number {
  const limpo = rawVal.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
  const n = Number(limpo);
  return Number.isFinite(n) ? n : 0;
}

function extrairContasDaTabelaDom(): ContaPagarItem[] {
  const linhas = Array.from(document.querySelectorAll('table tbody tr'));
  const itens: ContaPagarItem[] = [];
  const hojeIso = new Date().toISOString().slice(0, 10);

  linhas.forEach((tr, idx) => {
    const cols = Array.from(tr.querySelectorAll('td')).map((td) => (td.textContent || '').trim());
    if (cols.length >= 3) {
      const dataBr = cols[0];
      const matchData = dataBr.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      const vencIso = matchData
        ? `${matchData[3]}-${matchData[2]}-${matchData[1]}`
        : hojeIso;

      const fornecedor = cols[1] || 'Fornecedor';
      const documento = cols[2] || '-';
      const categoria = cols[3] || 'Geral';
      const valorCol = cols.find((c) => /R\$\s*[\d.,]+/.test(c)) || cols[cols.length - 1] || '0,00';
      const valor = parseValorPtBr(valorCol);
      const textoLinha = (tr.textContent || '').toLowerCase();

      let status: ContaPagarItem['status'] = 'aberto';
      if (textoLinha.includes('cancel')) status = 'cancelado';
      else if (textoLinha.includes('pago') || textoLinha.includes('liquid')) status = 'pago';
      else if (vencIso < hojeIso) status = 'vencido';

      itens.push({
        id: `dom-${idx}-${documento}`,
        fornecedor,
        documento,
        categoria,
        valor,
        vencimento: vencIso,
        pagamento: status === 'pago' ? vencIso : '',
        status,
        formaPagamento: 'Boleto / Pix',
        observacoes: '',
      });
    }
  });

  return itens;
}

export function BarraOperacaoContasAPagar() {
  const [modalNovaAberto, setModalNovaAberto] = useState(false);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [fornecedor, setFornecedor] = useState('');
  const [documento, setDocumento] = useState('');
  const [categoria, setCategoria] = useState('Operacional');
  const [valorTexto, setValorTexto] = useState('0,00');
  const [vencimento, setVencimento] = useState(() => new Date().toISOString().slice(0, 10));
  const [statusForm, setStatusForm] = useState<ContaPagarItem['status']>('aberto');
  const [formaPagamento, setFormaPagamento] = useState('Pix');
  const [observacoes, setObservacoes] = useState('');

  const [filtroStatus, setFiltroStatus] = useState<'todos' | ContaPagarItem['status']>('todos');
  const [dataInicio, setDataInicio] = useState('');
  const [dataFim, setDataFim] = useState('');
  const [tipoDataFiltro, setTipoDataFiltro] = useState<'vencimento' | 'pagamento'>('vencimento');
  const [contasLocais, setContasLocais] = useState<ContaPagarItem[]>([]);
  const [mostrarPainelFiltrado, setMostrarPainelFiltrado] = useState(false);

  const aplicarFiltrosNaTela = (
    statusSel: 'todos' | ContaPagarItem['status'],
    dtIni: string,
    dtFim: string,
    tipoDt: 'vencimento' | 'pagamento',
    extras: ContaPagarItem[]
  ) => {
    const baseDom = extrairContasDaTabelaDom();
    const combinados = [...extras, ...baseDom];

    const filtrados = combinados.filter((item) => {
      if (statusSel !== 'todos' && item.status !== statusSel) return false;
      const dataRef = tipoDt === 'pagamento' ? item.pagamento || item.vencimento : item.vencimento;
      if (dtIni && dataRef < dtIni) return false;
      if (dtFim && dataRef > dtFim) return false;
      return true;
    });

    const linhasTr = Array.from(document.querySelectorAll('table tbody tr'));
    linhasTr.forEach((tr) => {
      const hTr = tr as HTMLElement;
      const txt = (hTr.textContent || '').toLowerCase();
      let visivel = true;

      if (statusSel !== 'todos') {
        if (statusSel === 'pago' && !txt.includes('pago') && !txt.includes('liquid')) visivel = false;
        if (statusSel === 'cancelado' && !txt.includes('cancel')) visivel = false;
      }

      const matchDt = (hTr.textContent || '').match(/(\d{2})\/(\d{2})\/(\d{4})/);
      if (matchDt && (dtIni || dtFim)) {
        const isoLinha = `${matchDt[3]}-${matchDt[2]}-${matchDt[1]}`;
        if (dtIni && isoLinha < dtIni) visivel = false;
        if (dtFim && isoLinha > dtFim) visivel = false;
      }

      hTr.style.display = visivel ? '' : 'none';
    });

    const temFiltroAtivo = statusSel !== 'todos' || Boolean(dtIni) || Boolean(dtFim) || extras.length > 0;
    setMostrarPainelFiltrado(temFiltroAtivo && filtrados.length > 0);
  };

  useEffect(() => {
    aplicarFiltrosNaTela(filtroStatus, dataInicio, dataFim, tipoDataFiltro, contasLocais);
  }, [filtroStatus, dataInicio, dataFim, tipoDataFiltro, contasLocais]);

  const abrirNovaConta = () => {
    setEditandoId(null);
    setFornecedor('');
    setDocumento('');
    setCategoria('Operacional');
    setValorTexto('0,00');
    setVencimento(new Date().toISOString().slice(0, 10));
    setStatusForm('aberto');
    setFormaPagamento('Pix');
    setObservacoes('');
    setModalNovaAberto(true);
  };

  const salvarConta = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fornecedor.trim()) return;
    const valorNum = parseValorPtBr(valorTexto);
    const hojeIso = new Date().toISOString().slice(0, 10);
    const statusEfetivo: ContaPagarItem['status'] =
      statusForm === 'aberto' && vencimento < hojeIso ? 'vencido' : statusForm;

    if (editandoId) {
      setContasLocais((prev) =>
        prev.map((c) =>
          c.id === editandoId
            ? {
                ...c,
                fornecedor: fornecedor.trim(),
                documento: documento.trim() || '-',
                categoria: categoria.trim() || 'Geral',
                valor: valorNum,
                vencimento,
                pagamento: statusEfetivo === 'pago' ? c.pagamento || hojeIso : '',
                status: statusEfetivo,
                formaPagamento,
                observacoes,
              }
            : c
        )
      );
    } else {
      const nova: ContaPagarItem = {
        id: `conta-${Date.now()}`,
        fornecedor: fornecedor.trim(),
        documento: documento.trim() || '-',
        categoria: categoria.trim() || 'Geral',
        valor: valorNum,
        vencimento,
        pagamento: statusEfetivo === 'pago' ? hojeIso : '',
        status: statusEfetivo,
        formaPagamento,
        observacoes,
      };
      setContasLocais((prev) => [nova, ...prev]);
    }

    setModalNovaAberto(false);
    setEditandoId(null);
  };

  const alternarPago = (id: string) => {
    const hojeIso = new Date().toISOString().slice(0, 10);
    setContasLocais((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const vaiPagar = c.status !== 'pago';
        return {
          ...c,
          status: vaiPagar ? 'pago' : 'aberto',
          pagamento: vaiPagar ? hojeIso : '',
        };
      })
    );
  };

  const cancelarConta = (id: string) => {
    setContasLocais((prev) =>
      prev.map((c) => (c.id === id ? { ...c, status: 'cancelado' } : c))
    );
  };

  const excluirConta = (id: string) => {
    setContasLocais((prev) => prev.filter((c) => c.id !== id));
  };

  const editarConta = (item: ContaPagarItem) => {
    setEditandoId(item.id);
    setFornecedor(item.fornecedor);
    setDocumento(item.documento);
    setCategoria(item.categoria);
    setValorTexto(item.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    setVencimento(item.vencimento);
    setStatusForm(item.status);
    setFormaPagamento(item.formaPagamento);
    setObservacoes(item.observacoes);
    setModalNovaAberto(true);
  };

  const exportarCsvContas = () => {
    const linhas = [
      ['Vencimento', 'Fornecedor', 'Documento', 'Categoria', 'Status', 'Forma Pagamento', 'Valor'].join(';'),
      ...contasLocais.map((c) =>
        [
          formatarDataBr(c.vencimento),
          c.fornecedor,
          c.documento,
          c.categoria,
          c.status,
          c.formaPagamento,
          c.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        ].join(';')
      ),
    ].join('\n');

    const blob = new Blob(['\uFEFF' + linhas], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'contas-a-pagar-sll.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const totalContasLocais = contasLocais
    .filter((c) => c.status !== 'cancelado')
    .reduce((acc, c) => acc + c.valor, 0);

  return (
    <div
      id="sll-barra-contas-pagar"
      className="my-4 rounded-xl border p-4"
      style={{
        backgroundColor: 'var(--sll-b-bg-0)',
        borderColor: 'var(--sll-b-card-bd)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={abrirNovaConta}
            className="rounded-lg px-4 py-2 text-sm font-semibold text-white transition"
            style={{ backgroundColor: 'var(--sll-b-brand)' }}
          >
            + Nova conta a pagar
          </button>

          {contasLocais.length > 0 && (
            <button
              type="button"
              onClick={exportarCsvContas}
              className="rounded-lg border px-3 py-2 text-xs font-semibold"
              style={{
                color: 'var(--sll-b-brand)',
                borderColor: 'var(--sll-b-brand-border)',
                backgroundColor: 'var(--sll-b-brand-soft)',
              }}
            >
              Exportar CSV ({contasLocais.length})
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            aria-label="Filtrar por status"
            value={filtroStatus}
            onChange={(e) => setFiltroStatus(e.target.value as 'todos' | ContaPagarItem['status'])}
            className="rounded-lg border px-3 py-2 text-xs font-medium"
            style={{
              backgroundColor: 'var(--sll-b-bg-0)',
              borderColor: 'var(--sll-b-card-bd)',
            }}
          >
            <option value="todos">Status: Todos</option>
            <option value="aberto">Em aberto</option>
            <option value="vencido">Vencido</option>
            <option value="pago">Pago / Liquidado</option>
            <option value="cancelado">Cancelado</option>
          </select>

          <select
            aria-label="Tipo de data do filtro"
            value={tipoDataFiltro}
            onChange={(e) => setTipoDataFiltro(e.target.value as 'vencimento' | 'pagamento')}
            className="rounded-lg border px-2.5 py-2 text-xs font-medium"
            style={{
              backgroundColor: 'var(--sll-b-bg-0)',
              borderColor: 'var(--sll-b-card-bd)',
            }}
          >
            <option value="vencimento">Data: Vencimento</option>
            <option value="pagamento">Data: Pagamento</option>
          </select>

          <input
            type="date"
            aria-label="Data inicial"
            value={dataInicio}
            onChange={(e) => setDataInicio(e.target.value)}
            className="rounded-lg border px-2.5 py-1.5 text-xs"
            style={{
              backgroundColor: 'var(--sll-b-bg-0)',
              borderColor: 'var(--sll-b-card-bd)',
            }}
          />

          <span className="opacity-70">até</span>

          <input
            type="date"
            aria-label="Data final"
            value={dataFim}
            onChange={(e) => setDataFim(e.target.value)}
            className="rounded-lg border px-2.5 py-1.5 text-xs"
            style={{
              backgroundColor: 'var(--sll-b-bg-0)',
              borderColor: 'var(--sll-b-card-bd)',
            }}
          />

          {(filtroStatus !== 'todos' || dataInicio || dataFim) && (
            <button
              type="button"
              onClick={() => {
                setFiltroStatus('todos');
                setDataInicio('');
                setDataFim('');
              }}
              className="rounded-lg border px-2.5 py-1.5 text-xs font-semibold"
              style={{
                color: 'var(--sll-b-brand)',
                borderColor: 'var(--sll-b-brand-border)',
                backgroundColor: 'var(--sll-b-brand-soft)',
              }}
            >
              Limpar filtros
            </button>
          )}
        </div>
      </div>

      {contasLocais.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-semibold" style={{ color: 'var(--sll-b-brand)' }}>
              Lançamentos adicionados nesta sessão ({contasLocais.length})
            </span>
            <span className="font-bold tabular-nums">
              Total ativo: {formatarMoedaBr(totalContasLocais)}
            </span>
          </div>
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr
                className="border-b"
                style={{ borderColor: 'var(--sll-b-card-bd)' }}
              >
                <th className="py-2 pr-3">Vencimento</th>
                <th className="py-2 pr-3">Fornecedor</th>
                <th className="py-2 pr-3">Documento</th>
                <th className="py-2 pr-3">Categoria</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3 text-right">Valor</th>
                <th className="py-2 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {contasLocais.map((c) => (
                <tr
                  key={c.id}
                  className="border-b"
                  style={{ borderColor: 'var(--sll-b-card-bd)' }}
                >
                  <td className="py-2 pr-3 tabular-nums">{formatarDataBr(c.vencimento)}</td>
                  <td className="py-2 pr-3 font-medium">{c.fornecedor}</td>
                  <td className="py-2 pr-3 tabular-nums">{c.documento}</td>
                  <td className="py-2 pr-3">{c.categoria}</td>
                  <td className="py-2 pr-3">
                    <span
                      className="rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase"
                      style={{
                        color: 'var(--sll-b-brand)',
                        borderColor: 'var(--sll-b-brand-border)',
                        backgroundColor: 'var(--sll-b-brand-soft)',
                      }}
                    >
                      {c.status}
                    </span>
                  </td>
                  <td className="py-2 pr-3 text-right font-semibold tabular-nums">
                    {formatarMoedaBr(c.valor)}
                  </td>
                  <td className="py-2 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => alternarPago(c.id)}
                        className="rounded border px-2 py-1 text-[11px] font-semibold"
                        style={{
                          borderColor: 'var(--sll-b-brand-border)',
                          color: 'var(--sll-b-brand)',
                        }}
                      >
                        {c.status === 'pago' ? 'Reabrir' : 'Pagar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => editarConta(c)}
                        className="rounded border px-2 py-1 text-[11px]"
                        style={{ borderColor: 'var(--sll-b-card-bd)' }}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => cancelarConta(c.id)}
                        className="rounded border px-2 py-1 text-[11px]"
                        style={{ borderColor: 'var(--sll-b-card-bd)' }}
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={() => excluirConta(c.id)}
                        className="rounded border px-2 py-1 text-[11px]"
                        style={{ borderColor: 'var(--sll-b-card-bd)' }}
                      >
                        Excluir
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {mostrarPainelFiltrado && (
        <div className="mt-2 text-[11px] opacity-75">
          Filtros aplicados na listagem de Contas a Pagar.
        </div>
      )}

      {modalNovaAberto && typeof document !== 'undefined' && document.body
        ? createPortal(
            <div
              className="fixed inset-0 flex items-center justify-center p-4"
              style={{
                zIndex: 2147483647,
                backgroundColor: 'rgba(15, 23, 42, 0.65)',
              }}
              role="dialog"
              aria-modal="true"
              aria-label="Nova conta a pagar"
            >
              <form
                onSubmit={salvarConta}
                className="w-full max-w-lg rounded-2xl border p-6 shadow-2xl"
                style={{
                  backgroundColor: 'var(--sll-b-bg-0)',
                  borderColor: 'var(--sll-b-brand-border)',
                }}
              >
                <h3
                  className="text-lg font-bold"
                  style={{ color: 'var(--sll-b-brand)' }}
                >
                  {editandoId ? 'Editar conta a pagar' : 'Nova conta a pagar'}
                </h3>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold">Fornecedor *</label>
                    <input
                      type="text"
                      required
                      value={fornecedor}
                      onChange={(e) => setFornecedor(e.target.value)}
                      placeholder="Ex.: J&T Express, Receita Federal..."
                      className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
                      style={{
                        backgroundColor: 'var(--sll-b-bg-0)',
                        borderColor: 'var(--sll-b-card-bd)',
                      }}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold">Documento</label>
                    <input
                      type="text"
                      value={documento}
                      onChange={(e) => setDocumento(e.target.value)}
                      placeholder="Nº NF / Boleto"
                      className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
                      style={{
                        backgroundColor: 'var(--sll-b-bg-0)',
                        borderColor: 'var(--sll-b-card-bd)',
                      }}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold">Valor (R$) *</label>
                    <input
                      type="text"
                      required
                      value={valorTexto}
                      onChange={(e) => setValorTexto(e.target.value)}
                      placeholder="1.339,91"
                      className="mt-1 w-full rounded-lg border px-3 py-2 text-sm tabular-nums"
                      style={{
                        backgroundColor: 'var(--sll-b-bg-0)',
                        borderColor: 'var(--sll-b-card-bd)',
                      }}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold">Vencimento *</label>
                    <input
                      type="date"
                      required
                      value={vencimento}
                      onChange={(e) => setVencimento(e.target.value)}
                      className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
                      style={{
                        backgroundColor: 'var(--sll-b-bg-0)',
                        borderColor: 'var(--sll-b-card-bd)',
                      }}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold">Status</label>
                    <select
                      value={statusForm}
                      onChange={(e) => setStatusForm(e.target.value as ContaPagarItem['status'])}
                      className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
                      style={{
                        backgroundColor: 'var(--sll-b-bg-0)',
                        borderColor: 'var(--sll-b-card-bd)',
                      }}
                    >
                      <option value="aberto">Em aberto</option>
                      <option value="vencido">Vencido</option>
                      <option value="pago">Pago / Liquidado</option>
                      <option value="cancelado">Cancelado</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold">Categoria</label>
                    <input
                      type="text"
                      value={categoria}
                      onChange={(e) => setCategoria(e.target.value)}
                      className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
                      style={{
                        backgroundColor: 'var(--sll-b-bg-0)',
                        borderColor: 'var(--sll-b-card-bd)',
                      }}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold">Forma de pagamento</label>
                    <select
                      value={formaPagamento}
                      onChange={(e) => setFormaPagamento(e.target.value)}
                      className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
                      style={{
                        backgroundColor: 'var(--sll-b-bg-0)',
                        borderColor: 'var(--sll-b-card-bd)',
                      }}
                    >
                      <option value="Pix">Pix</option>
                      <option value="Boleto">Boleto</option>
                      <option value="Cartão Corporativo">Cartão Corporativo</option>
                      <option value="TED / Transferência">TED / Transferência</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold">Observações</label>
                    <input
                      type="text"
                      value={observacoes}
                      onChange={(e) => setObservacoes(e.target.value)}
                      placeholder="Detalhes adicionais do lançamento..."
                      className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
                      style={{
                        backgroundColor: 'var(--sll-b-bg-0)',
                        borderColor: 'var(--sll-b-card-bd)',
                      }}
                    />
                  </div>
                </div>

                <div className="mt-6 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setModalNovaAberto(false);
                      setEditandoId(null);
                    }}
                    className="rounded-lg border px-4 py-2 text-sm font-medium"
                    style={{ borderColor: 'var(--sll-b-card-bd)' }}
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg px-4 py-2 text-sm font-semibold text-white"
                    style={{ backgroundColor: 'var(--sll-b-brand)' }}
                  >
                    Salvar conta
                  </button>
                </div>
              </form>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
