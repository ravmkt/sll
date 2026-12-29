import { maskDocument } from '../utils/privacy';
import { ShowMigratedToggle, useShowMigrated } from '../context/ShowMigratedContext';
import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Eye,
  FileText,
  FolderPlus,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, SllFilterBar, SllSearch, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllPeriodFilter, PERIOD_ALL, periodRange } from '@/components/sll/SllPeriodFilter';
import type { PeriodValue } from '@/components/sll/SllPeriodFilter';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { ConfirmDangerModal } from '@/components/common/AppModal';
import { showError, showSuccess } from '@/utils/toast';
import { deleteFinCategory, listFinCategories, upsertFinCategory, type FinCategoryRecord, type FinCostType } from '../services/budgetVariance';

const sb: any = supabase;


/* SLL_CATEGORIAS_SEPARADAS_PAGAR_RECEBER_V6 */
const CATEGORIAS_PADRAO_PAGAR = [
  'Operacional',
  'Fornecedores',
  'Impostos / Tributos',
  'Logística / Frete',
  'Marketing / Ads',
  'Pessoal / Folha',
  'Sistemas / Ferramentas',
];

const CATEGORIAS_PADRAO_RECEBER = [
  'Vendas de produtos',
  'Serviços / Consultoria',
  'Assinaturas / Recorrência',
  'Comissões / Parcerias',
  'Reembolsos / Estornos',
  'Outros recebimentos',
];

const categoriasPadraoPorTipo = (t: 'pagar' | 'receber'): string[] =>
  (t === 'pagar' ? CATEGORIAS_PADRAO_PAGAR : CATEGORIAS_PADRAO_RECEBER);

/* SLL_CATEGORIAS_SEPARADAS_PAGAR_RECEBER_V6 */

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

const hojeIso = () => new Date().toISOString().slice(0, 10);

const addDiasIso = (baseIso: string, dias: number): string => {
  const dt = new Date(baseIso + 'T12:00:00');
  dt.setDate(dt.getDate() + dias);
  return dt.toISOString().slice(0, 10);
};

type SortCol = 'vencimento' | 'pessoa' | 'documento' | 'categoria' | 'status' | 'valor';
type SortDir = 'asc' | 'desc';
type StatusChave = 'aberto' | 'vencido' | 'pago' | 'cancelado';

interface AnexoMeta {
  nome: string;
  mime: string;
  dataUrl: string;
}

interface Lan {
  id: string;
  external_id: string | null;
  pessoa_nome: string | null;
  pessoa_doc: string | null;
  data_emissao: string | null;
  data_vencimento: string | null;
  data_liquidacao: string | null;
  valor_documento: number | null;
  valor_previsto?: number | null;
  valor_pago: number | null;
  diferenca_valor?: number | null;
  recorrencia_tipo?: string | null;
  recorrencia_parcela?: number | null;
  recorrencia_total?: number | null;
  situacao: string | null;
  numero_documento: string | null;
  categoria: string | null;
  conta_financeira: string | null;
  historico: string | null;
  anexo?: AnexoMeta | null;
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
  recorrencia_tipo: string;
  recorrencia_qtd: string;
  anexo: AnexoMeta | null;
}

const formVazio = (catPadrao = 'Operacional'): FormState => ({
  id: null,
  pessoa_nome: '',
  pessoa_doc: '',
  numero_documento: '',
  categoria: catPadrao,
  valor_documento: '0,00',
  data_vencimento: hojeIso(),
  data_liquidacao: '',
  situacao: 'pendente',
  conta_financeira: 'Pix',
  historico: '',
  recorrencia_tipo: 'unica',
  recorrencia_qtd: '1',
  anexo: null,
});

/* SLL_FIX_EM_ABERTO_E_LISTA_CATEGORIAS_V1 */
const resolverStatusChave = (
  st: string | null | undefined,
  vencIso: string | null | undefined
): StatusChave => {
  const s = (st || '').toLowerCase().trim();
  if (s === 'pago' || s === 'liquidado') return 'pago';
  if (s === 'cancelada' || s === 'cancelado') return 'cancelado';
  if (s === 'atrasada' || s === 'vencido') return 'vencido';
  if (vencIso && vencIso.slice(0, 10) < hojeIso()) return 'vencido';
  return 'aberto';
};

const statusRotulo = (chave: StatusChave): string => {
  if (chave === 'pago') return 'Pago';
  if (chave === 'vencido') return 'Vencido';
  if (chave === 'cancelado') return 'Cancelado';
  return 'Em aberto';
};

const statusBadgeStyle = (chave: StatusChave) => {
  if (chave === 'pago') {
    return {
      backgroundColor: 'rgba(16, 185, 129, 0.14)',
      color: '#047857',
      borderColor: 'rgba(16, 185, 129, 0.4)',
    };
  }
  if (chave === 'vencido') {
    return {
      backgroundColor: 'rgba(239, 68, 68, 0.14)',
      color: '#b91c1c',
      borderColor: 'rgba(239, 68, 68, 0.4)',
    };
  }
  if (chave === 'cancelado') {
    return {
      backgroundColor: 'rgba(100, 116, 139, 0.14)',
      color: '#475569',
      borderColor: 'rgba(100, 116, 139, 0.35)',
    };
  }
/* SLL_CATEGORIAS_LISTA_EDIT_DEL_EM_ABERTO_AMARELO_V2 */
  return {
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
    color: '#b45309',
    borderColor: 'rgba(245, 158, 11, 0.45)',
  };
};

type FinCacheEntry = { lans: Lan[]; updatedAt: number };
const FIN_CACHE = new Map<string, FinCacheEntry>();
const FIN_PAGE_SIZE = 50;

export default function FinanceiroLancamentosPage({ tipo }: { tipo: 'pagar' | 'receber' }) {
  const { storeId, loading: lojaLoading } = useLoja();
  const [lans, setLans] = useState<Lan[]>([]);
  const loadReqRef = useRef(0);
  const [loading, setLoading] = useState(true);
  const [loadedStoreId, setLoadedStoreId] = useState<string | null>(null);
  const prevStoreIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (prevStoreIdRef.current !== storeId) {
      prevStoreIdRef.current = storeId ?? null;
      loadReqRef.current += 1;
      setLans([]);
      setLoadedStoreId(null);
      setLoading(true);
    }
  }, [storeId]);
  const { showMigrated } = useShowMigrated();
  const isLegacyLan = (l: { origem?: string | null; external_id?: string | null }) => { const ext = String(l.external_id ?? '').trim().toLowerCase(); if (ext.startsWith('manual-')) return false; const o = String(l.origem ?? '').trim().toLowerCase(); return o === 'bling' || o === 'migracao' || o === 'legado' || o === 'tiny'; };
  const [saving, setSaving] = useState(false);

  const [categorias, setCategorias] = useState<string[]>(() => categoriasPadraoPorTipo(tipo));
  const [modalCategoriaOpen, setModalCategoriaOpen] = useState(false);
/* SLL_CATEGORIAS_INLINE_CONFIRM_MODAL_V3 */
  const normalizarCat = (nome: string) =>
    nome
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase();

  const [novaCategoriaNome, setNovaCategoriaNome] = useState('');
  const [catEditandoOriginal, setCatEditandoOriginal] = useState<string | null>(null);
  const [catEditandoTexto, setCatEditandoTexto] = useState('');
  const [catExcluirAlvo, setCatExcluirAlvo] = useState<{ nome: string; vinculadas: number } | null>(null);

  const [busca, setBusca] = useState('');
  const [periodo, setPeriodo] = useState<PeriodValue>(PERIOD_ALL);
  const [statusFiltro, setStatusFiltro] = useState<'' | StatusChave>('');
  const [somenteProximos15Dias, setSomenteProximos15Dias] = useState(false);

  const [sortCol, setSortCol] = useState<SortCol>('vencimento');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [pagina, setPagina] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>(() => formVazio('Operacional'));
  const [detalhe, setDetalhe] = useState<Lan | null>(null);
  const [alterarStatusItem, setAlterarStatusItem] = useState<Lan | null>(null);
  const [novoStatusEscolha, setNovoStatusEscolha] = useState<string>('pago');
  const [valorPagoBaixa, setValorPagoBaixa] = useState<string>('0,00');
  const [dbCategories, setDbCategories] = useState<FinCategoryRecord[]>([]);
  const [novaCatTipo, setNovaCatTipo] = useState<FinCostType>('fixo');
  const [novaCatOrcamento, setNovaCatOrcamento] = useState<string>('0,00');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [printModalOpen, setPrintModalOpen] = useState(false);

/* SLL_FINANCEIRO_DINAMICO_PAGAR_RECEBER_V4 */
  /* SLL_FIX_ROTULOS_RECEBER_V5 */
  const isPagar = tipo === 'pagar';
  const labelPessoa = isPagar ? 'Fornecedor' : 'Cliente';
  const labelNovaConta = isPagar ? 'Nova conta a pagar' : 'Nova conta a receber';
  const labelContexto = isPagar ? 'contas a pagar' : 'contas a receber';
  const titulo = isPagar ? 'Contas a Pagar' : 'Contas a Receber';

  useEffect(() => {
    const baseCats = categoriasPadraoPorTipo(tipo);
    if (!storeId) {
      setCategorias(baseCats);
      return;
    }
    try {
      const salvo = localStorage.getItem(`sll_fin_cats_${storeId}_${tipo}`);
      if (salvo) {
        const parsed = JSON.parse(salvo);
        if (Array.isArray(parsed)) {
          setCategorias(Array.from(new Set([...baseCats, ...parsed.map(String)])));
          return;
        }
      }
    } catch {
      // ignora erro de storage
    }
    setCategorias(baseCats);
  }, [storeId, tipo]);
  const subtitulo =
    tipo === 'pagar'
      ? 'Lançamentos a pagar importados do Bling e cadastrados manualmente.'
      : 'Lançamentos a receber importados do Bling e cadastrados manualmente.';

  useEffect(() => {
    if (!storeId) return;
    try {
      const salvo = localStorage.getItem(`sll_fin_cats_${storeId}_${tipo}`);
      if (salvo) {
        const parsed = JSON.parse(salvo);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setCategorias(Array.from(new Set([...categoriasPadraoPorTipo(tipo), ...parsed.map(String)])));
        }
      }
    } catch {
      // ignora erro de storage
    }
  }, [storeId, tipo]);

  const salvarCategoriasStorage = (lista: string[]) => {
    setCategorias(lista);
    if (!storeId) return;
    try {
      localStorage.setItem(`sll_fin_cats_${storeId}_${tipo}`, JSON.stringify(lista));
    } catch {
      // ignora erro de storage
    }
  };

  const carregar = useCallback(async () => {
    const reqId = ++loadReqRef.current;
    if (lojaLoading) return;
    if (!storeId) {
      setLans([]);
      setLoadedStoreId('');
      setLoading(false);
      return;
    }
    const cacheKey = `${storeId}:${tipo}`;
    const cached = FIN_CACHE.get(cacheKey);
    if (cached && cached.lans.length > 0) {
      setLans(cached.lans);
      setLoadedStoreId(storeId);
      setLoading(false);
    } else {
      setLoading(true);
      setLans([]);
    }
    void sb.rpc('gestor_fin_summary', {
      p_store: storeId,
      p_tipo: tipo,
      p_include_legacy: showMigrated,
    });
    try {
      // Busca todo o universo em lotes de 1000 (zero truncamento silencioso)
      const PAGE_SIZE = 1000;
      const allRows: any[] = [];
      let from = 0;
      let fetchErr: { message: string } | null = null;
      while (true) {
        const { data: batch, error: batchErr } = await sb
          .from('gestor_fin_lancamentos')
          .select(
            'id, external_id, origem, pessoa_nome, pessoa_doc, data_emissao, data_vencimento, data_liquidacao, valor_documento, valor_previsto, valor_pago, diferenca_valor, situacao, numero_documento, categoria, conta_financeira, historico, recorrencia_tipo, recorrencia_parcela, recorrencia_total'
          )
          .eq('store_id', storeId)
          .eq('tipo', tipo)
          .order('data_vencimento', { ascending: false, nullsFirst: false })
          .range(from, from + PAGE_SIZE - 1);
        if (batchErr) {
          fetchErr = batchErr;
          break;
        }
        const rows = batch || [];
        allRows.push(...rows);
        if (rows.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
      }
      const data = allRows;
      const error = fetchErr;
      if (reqId !== loadReqRef.current) return;
      if (error) {
        showError('Falha ao carregar lançamentos: ' + error.message);
        setLans([]);
      } else {
        const listaBanco = (data || []) as Lan[];
        FIN_CACHE.set(`${storeId}:${tipo}`, { lans: listaBanco, updatedAt: Date.now() });
        setLans((prev) => {
          const anexosMap = new Map<string, AnexoMeta | null>();
          for (const item of prev) {
            if (item.anexo) anexosMap.set(item.id, item.anexo);
          }
          return listaBanco.map((item) => ({
            ...item,
            anexo: item.anexo ?? anexosMap.get(item.id) ?? null,
          }));
        });

        const catRows = await listFinCategories(storeId, tipo);
        if (reqId !== loadReqRef.current) return;
        setDbCategories(catRows);
        if (catRows.length > 0) {
          setCategorias((prev) => Array.from(new Set([...prev, ...catRows.map((c) => c.nome)])));
        }
        const catsBanco = listaBanco
          .map((x) => (x.categoria || '').trim())
          .filter(Boolean);
        if (catsBanco.length > 0) {
          setCategorias((prev) => Array.from(new Set([...prev, ...catsBanco])));
        }
      }
    } catch (e) {
      if (reqId === loadReqRef.current) {
        showError((e as Error).message || 'Erro ao carregar lançamentos.');
        setLans([]);
      }
    } finally {
      if (reqId === loadReqRef.current) {
        setLoadedStoreId(storeId);
        setLoading(false);
      }
    }
  }, [storeId, lojaLoading, tipo]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const isFinLoading = loading || lojaLoading || (Boolean(storeId) && loadedStoreId !== storeId);

  // Alertas de contas vencidas e contas a vencer nos próximos 15 dias
  const alertaVencidas = useMemo(() => {
    const itens = lans.filter((l) => (showMigrated || !isLegacyLan(l as any)) && resolverStatusChave(l.situacao, l.data_vencimento) === 'vencido');
    const total = itens.reduce((acc, item) => acc + (Number(item.valor_documento) || 0), 0);
    return { qtd: itens.length, total };
  }, [lans, showMigrated]);

  const alerta15Dias = useMemo(() => {
    const hoje = hojeIso();
    const limite15d = addDiasIso(hoje, 15);
    const itens = lans.filter((l) => {
      if (!showMigrated && isLegacyLan(l as any)) return false;
      const st = resolverStatusChave(l.situacao, l.data_vencimento);
      if (st === 'pago' || st === 'cancelado' || st === 'vencido') return false;
      const venc = (l.data_vencimento || '').slice(0, 10);
      return Boolean(venc) && venc >= hoje && venc <= limite15d;
    });
    const total = itens.reduce((acc, item) => acc + (Number(item.valor_documento) || 0), 0);
    return { qtd: itens.length, total };
  }, [lans, showMigrated]);

  useEffect(() => {
    setPagina(1);
  }, [tipo, storeId, busca, periodo, statusFiltro, somenteProximos15Dias, showMigrated, sortCol, sortDir]);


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
    const hoje = hojeIso();
    const limite15d = addDiasIso(hoje, 15);

    const lista = lans.filter((l) => {
      if (!showMigrated && isLegacyLan(l as any)) return false;
      const chaveSt = resolverStatusChave(l.situacao, l.data_vencimento);

      if (somenteProximos15Dias) {
        if (chaveSt === 'pago' || chaveSt === 'cancelado' || chaveSt === 'vencido') return false;
        const venc = (l.data_vencimento || '').slice(0, 10);
        if (!venc || venc < hoje || venc > limite15d) return false;
      }

      if (statusFiltro && chaveSt !== statusFiltro) {
        return false;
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
          (l.historico || '').toLowerCase().includes(q) ||
          (l.anexo?.nome || '').toLowerCase().includes(q);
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
        return (a.data_vencimento || '').localeCompare(b.data_vencimento || '') * fator;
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
        statusRotulo(resolverStatusChave(a.situacao, a.data_vencimento)).localeCompare(
          statusRotulo(resolverStatusChave(b.situacao, b.data_vencimento)),
          'pt-BR'
        ) * fator
      );
    });
  }, [lans, showMigrated, statusFiltro, somenteProximos15Dias, periodo, busca, sortCol, sortDir]);

  const totais = useMemo(() => {
    let abertoCents = 0;
    let liquidadoCents = 0;

    for (const item of filtradosEOrdenados) {
      const valCents = Math.round((Number(item.valor_documento) || 0) * 100);
      const chave = resolverStatusChave(item.situacao, item.data_vencimento);
      if (chave === 'pago' || chave === 'cancelado') {
        const pagoRaw = Number(item.valor_pago);
        const pagoCents = Number.isFinite(pagoRaw) && pagoRaw > 0 ? Math.round(pagoRaw * 100) : valCents;
        liquidadoCents += pagoCents;
      } else {
        abertoCents += valCents;
      }
    }

    const somaCents = abertoCents + liquidadoCents;
    return {
      aberto: abertoCents / 100,
      liquidado: liquidadoCents / 100,
      soma: somaCents / 100,
      qtd: filtradosEOrdenados.length,
    };
  }, [filtradosEOrdenados]);

  const totalPaginas = Math.max(1, Math.ceil(filtradosEOrdenados.length / FIN_PAGE_SIZE));

  const resumoUniverso = useMemo(() => {
    let atualQtd = 0;
    let atualCents = 0;
    let legadoQtd = 0;
    let legadoCents = 0;

    for (const item of lans) {
      const docCents = Math.round((Number(item.valor_documento) || 0) * 100);
      const chave = resolverStatusChave(item.situacao, item.data_vencimento);
      const pagoRaw = Number(item.valor_pago);
      const valCents =
        (chave === 'pago' || chave === 'cancelado') && Number.isFinite(pagoRaw) && pagoRaw > 0
          ? Math.round(pagoRaw * 100)
          : docCents;
      if (isLegacyLan(item as any)) {
        legadoQtd += 1;
        legadoCents += valCents;
      } else {
        atualQtd += 1;
        atualCents += valCents;
      }
    }

    return {
      atualQtd,
      atualTotal: atualCents / 100,
      legadoQtd,
      legadoTotal: legadoCents / 100,
      totalQtd: atualQtd + legadoQtd,
      totalGeral: (atualCents + legadoCents) / 100,
    };
  }, [lans]);

  const abrirNovo = () => {
    setForm(formVazio(categorias[0] || 'Operacional'));
    setFormOpen(true);
  };

  const abrirEdicao = (item: Lan) => {
    setForm({
      id: item.id,
      pessoa_nome: item.pessoa_nome || '',
      pessoa_doc: item.pessoa_doc || '',
      numero_documento: item.numero_documento || '',
      categoria: item.categoria || categorias[0] || 'Operacional',
      valor_documento: (Number(item.valor_documento) || 0).toLocaleString('pt-BR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
      data_vencimento: (item.data_vencimento || hojeIso()).slice(0, 10),
      data_liquidacao: (item.data_liquidacao || '').slice(0, 10),
      situacao: item.situacao || 'pendente',
      conta_financeira: item.conta_financeira || 'Pix',
      historico: item.historico || '',
      recorrencia_tipo: item.recorrencia_tipo || 'unica',
      recorrencia_qtd: String(item.recorrencia_total || 1),
      anexo: item.anexo ?? null,
    });
    setFormOpen(true);
  };

  const handleSelecionarAnexo = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      setForm((prev) => ({
        ...prev,
        anexo: {
          nome: file.name,
          mime: file.type || 'application/octet-stream',
          dataUrl,
        },
      }));
    };
    reader.readAsDataURL(file);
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
    const catLimpa = form.categoria.trim() || null;

    if (catLimpa && !categorias.includes(catLimpa)) {
      salvarCategoriasStorage([...categorias, catLimpa]);
    }

    const payload: Record<string, any> = {
      store_id: storeId,
      tipo,
      pessoa_nome: form.pessoa_nome.trim(),
      pessoa_doc: form.pessoa_doc.trim() || null,
      numero_documento: form.numero_documento.trim() || null,
      categoria: catLimpa,
      valor_documento: valorNum,
      valor_previsto: valorNum,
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
        const anexoSalvo = form.anexo;
        setLans((prev) =>
          prev.map((x) => (x.id === form.id ? { ...x, ...payload, anexo: anexoSalvo } : x))
        );
        showSuccess('Lançamento atualizado.');
      } else {
        const qtdParcelas =
          form.recorrencia_tipo !== 'unica'
            ? Math.min(36, Math.max(1, parseInt(form.recorrencia_qtd || '1', 10) || 1))
            : 1;
        const grupoId = qtdParcelas > 1 ? crypto.randomUUID() : null;
        const baseDate = new Date((form.data_vencimento || hojeIso()) + 'T12:00:00');
        const rowsToInsert = Array.from({ length: qtdParcelas }, (_, idx) => {
          const d = new Date(baseDate);
          if (idx > 0) {
            if (form.recorrencia_tipo === 'mensal') d.setMonth(d.getMonth() + idx);
            else if (form.recorrencia_tipo === 'quinzenal') d.setDate(d.getDate() + idx * 15);
            else if (form.recorrencia_tipo === 'anual') d.setFullYear(d.getFullYear() + idx);
          }
          const vencIso = d.toISOString().slice(0, 10);
          return {
            ...payload,
            external_id: `manual-${Date.now()}-${idx + 1}-${Math.random().toString(36).slice(2, 6)}`,
            data_emissao: hojeIso(),
            data_vencimento: vencIso,
            valor_previsto: valorNum,
            diferenca_valor: isPago ? 0 : null,
            recorrencia_tipo: form.recorrencia_tipo,
            recorrencia_parcela: qtdParcelas > 1 ? idx + 1 : null,
            recorrencia_total: qtdParcelas > 1 ? qtdParcelas : null,
            recorrencia_grupo_id: grupoId,
          };
        });
        const { data: inseridos, error } = await sb
          .from('gestor_fin_lancamentos')
          .insert(rowsToInsert)
          .select('*');
        if (error) throw error;
        if (inseridos && inseridos[0] && form.anexo) {
          setLans((prev) => [{ ...(inseridos[0] as Lan), anexo: form.anexo }, ...prev]);
        }
        showSuccess(qtdParcelas > 1 ? `${qtdParcelas} parcelas recorrentes lançadas.` : 'Nova conta lançada.');
      }
      setFormOpen(false);
      await carregar();
    } catch (err) {
      showError((err as Error).message || 'Erro ao salvar lançamento.');
    } finally {
      setSaving(false);
    }
  };

  const confirmarAlteracaoStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storeId || !alterarStatusItem) return;
    setSaving(true);
    const isPago = novoStatusEscolha === 'pago';
    const valPrevisto = Number(alterarStatusItem.valor_previsto ?? alterarStatusItem.valor_documento) || 0;
    const valPago = parseMoneyBr(valorPagoBaixa) > 0 ? parseMoneyBr(valorPagoBaixa) : valPrevisto;
    const dif = isPago ? Number((valPago - valPrevisto).toFixed(2)) : null;
    try {
      const { error } = await sb
        .from('gestor_fin_lancamentos')
        .update({
          situacao: novoStatusEscolha,
          valor_previsto: valPrevisto,
          valor_pago: isPago ? valPago : null,
          diferenca_valor: dif,
          data_liquidacao: isPago ? hojeIso() : null,
        })
        .eq('id', alterarStatusItem.id)
        .eq('store_id', storeId);
      if (error) throw error;
      showSuccess('Status da conta alterado.');
      setAlterarStatusItem(null);
      await carregar();
    } catch (err) {
      showError((err as Error).message || 'Não foi possível alterar o status.');
    } finally {
      setSaving(false);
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
  const criarCategoria = (e: React.FormEvent) => {
    e.preventDefault();
    const limpa = novaCategoriaNome.trim().replace(/\s+/g, ' ');
    if (!limpa) return;

    const chaveNova = normalizarCat(limpa);
    const jaExiste = categorias.some((c) => normalizarCat(c) === chaveNova);
    if (jaExiste) {
      showError('Já existe uma categoria com esse nome (considerando acentos e maiúsculas/minúsculas).');
      return;
    }

    salvarCategoriasStorage([...categorias, limpa]);
    if (storeId) {
      void upsertFinCategory(storeId, { tipo, nome: limpa, cost_type: novaCatTipo, monthly_budget: parseMoneyBr(novaCatOrcamento) }).then(() => listFinCategories(storeId, tipo).then(setDbCategories)).catch(() => undefined);
    }
    setForm((prev) => ({ ...prev, categoria: limpa }));
    setNovaCategoriaNome('');
    showSuccess(`Categoria "${limpa}" criada.`);
  };

  const salvarEdicaoInline = (catOriginal: string) => {
    const limpa = catEditandoTexto.trim().replace(/\s+/g, ' ');
    if (!limpa) {
      setCatEditandoOriginal(null);
      return;
    }

    const chaveEditada = normalizarCat(limpa);
    const colideComOutra = categorias.some(
      (c) => c !== catOriginal && normalizarCat(c) === chaveEditada
    );
    if (colideComOutra) {
      showError('Já existe outra categoria com esse nome.');
      return;
    }

    const atualizada = categorias.map((x) => (x === catOriginal ? limpa : x));
    salvarCategoriasStorage(atualizada);
    setLans((prev) =>
      prev.map((l) =>
        normalizarCat(l.categoria || '') === normalizarCat(catOriginal)
          ? { ...l, categoria: limpa }
          : l
      )
    );
    if (form.categoria === catOriginal) {
      setForm((prev) => ({ ...prev, categoria: limpa }));
    }
    setCatEditandoOriginal(null);
    setCatEditandoTexto('');
    showSuccess('Categoria atualizada.');
  };

  const confirmarExclusaoCategoria = () => {
    if (!catExcluirAlvo) return;
    const alvoNome = catExcluirAlvo.nome;
    const restantes = categorias.filter((x) => x !== alvoNome);
    salvarCategoriasStorage(restantes);
    if (form.categoria === alvoNome) {
      setForm((prev) => ({ ...prev, categoria: restantes[0] || '' }));
    }
    setCatExcluirAlvo(null);
    showSuccess('Categoria excluída.');
  };

  const visibleIds = useMemo(
    () => filtradosEOrdenados.map((item) => item.id),
    [filtradosEOrdenados]
  );

  const selectedItems = useMemo(
    () => filtradosEOrdenados.filter((item) => selectedIds.includes(item.id)),
    [filtradosEOrdenados, selectedIds]
  );

  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const imprimirLote = (itens: Lan[], modo: 'consolidado' | 'por-pagina') => {
    if (itens.length === 0) return;
    const win = window.open('', '_blank', 'width=840,height=700');
    if (!win) {
      showError('Não foi possível abrir a janela de impressão. Verifique o bloqueador de pop-ups.');
      return;
    }

    const esc = (v: string | null | undefined) =>
      String(v ?? '-')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    const totalGeral = itens.reduce((acc, it) => acc + (Number(it.valor_documento) || 0), 0);

    const renderBloco = (item: Lan, idx: number) => {
      const chaveSt = resolverStatusChave(item.situacao, item.data_vencimento);
      const quebra =
        modo === 'por-pagina' && idx < itens.length - 1 ? ' page-break' : '';
      return `
  <section class="card${quebra}">
    <div class="header">
      <div>
        <h1>${esc(titulo)}</h1>
        <div class="meta">Item ${idx + 1} de ${itens.length} · Impresso em ${new Date().toLocaleString('pt-BR')}</div>
      </div>
      <div class="status">${esc(statusRotulo(chaveSt))}</div>
    </div>
    <div class="grid">
      <div class="box full">
        <div class="label">${esc(labelPessoa)}</div>
        <div class="value">${esc(item.pessoa_nome)}</div>
      </div>
      <div class="box">
        <div class="label">CPF / CNPJ</div>
        <div class="value">${esc(maskDocument(item.pessoa_doc))}</div>
      </div>
      <div class="box">
        <div class="label">Documento</div>
        <div class="value">${esc(item.numero_documento)}</div>
      </div>
      <div class="box">
        <div class="label">Vencimento</div>
        <div class="value">${esc(brDate(item.data_vencimento))}</div>
      </div>
      <div class="box">
        <div class="label">Liquidação</div>
        <div class="value">${esc(brDate(item.data_liquidacao))}</div>
      </div>
      <div class="box">
        <div class="label">Categoria</div>
        <div class="value">${esc(item.categoria)}</div>
      </div>
      <div class="box">
        <div class="label">Conta / Forma</div>
        <div class="value">${esc(item.conta_financeira)}</div>
      </div>
      <div class="box full">
        <div class="label">Valor do documento</div>
        <div class="total">${esc(brl(item.valor_documento))}</div>
      </div>
      ${item.historico ? `<div class="box full"><div class="label">Histórico / Observações</div><div class="value">${esc(item.historico)}</div></div>` : ''}
    </div>
  </section>`;
    };

    const resumoTopo =
      modo === 'consolidado' && itens.length > 1
        ? `<div class="resumo"><strong>${esc(titulo)} — Consolidado</strong><span>${itens.length} conta(s) · Total: ${esc(brl(totalGeral))}</span></div>`
        : '';

    const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${esc(titulo)} (${itens.length})</title>
  <style>
    body { font-family: Arial, sans-serif; color: #111827; padding: 24px; margin: 0; }
    .resumo { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #111827; padding-bottom: 10px; margin-bottom: 18px; font-size: 14px; }
    .card { margin-bottom: 24px; padding-bottom: 18px; border-bottom: 1px dashed #cbd5e1; }
    .card:last-child { border-bottom: none; }
    .page-break { page-break-after: always; break-after: page; border-bottom: none; }
    .header { border-bottom: 1px solid #e5e7eb; padding-bottom: 10px; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: baseline; }
    h1 { font-size: 18px; margin: 0; }
    .meta { font-size: 11px; color: #6b7280; margin-top: 2px; }
    .status { font-size: 13px; font-weight: 700; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .box { border: 1px solid #e5e7eb; border-radius: 8px; padding: 8px 10px; }
    .label { font-size: 10px; text-transform: uppercase; color: #6b7280; margin-bottom: 3px; }
    .value { font-size: 13px; font-weight: 600; }
    .full { grid-column: 1 / -1; }
    .total { font-size: 18px; font-weight: 700; }
    @media print {
      body { padding: 12px; }
      .card { break-inside: avoid; page-break-inside: avoid; }
    }
  </style>
</head>
<body>
  ${resumoTopo}
  ${itens.map(renderBloco).join('\n')}
  <script>window.onload = function(){ window.print(); };</script>
</body>
</html>`;

    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  const acionarImprimirSelecionados = () => {
    if (selectedItems.length === 0) return;
    if (selectedItems.length === 1) {
      imprimirLote(selectedItems, 'por-pagina');
      return;
    }
    setPrintModalOpen(true);
  };

  const imprimirLancamento = (item: Lan) => {
    const win = window.open('', '_blank', 'width=760,height=640');
    if (!win) {
      showError('Não foi possível abrir a janela de impressão. Verifique o bloqueador de pop-ups.');
      return;
    }
    const chaveSt = resolverStatusChave(item.situacao, item.data_vencimento);
    const esc = (v: string | null | undefined) =>
      String(v ?? '-')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${esc(titulo)} - ${esc(item.numero_documento || item.pessoa_nome || 'Lançamento')}</title>
  <style>
    body { font-family: Arial, sans-serif; color: #111827; padding: 32px; margin: 0; }
    .header { border-bottom: 2px solid #e5e7eb; padding-bottom: 16px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: baseline; }
    h1 { font-size: 20px; margin: 0; }
    .meta { font-size: 12px; color: #6b7280; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
    .box { border: 1px solid #e5e7eb; border-radius: 8px; padding: 10px 12px; }
    .label { font-size: 11px; text-transform: uppercase; color: #6b7280; margin-bottom: 4px; }
    .value { font-size: 14px; font-weight: 600; }
    .full { grid-column: 1 / -1; }
    .total { font-size: 22px; font-weight: 700; }
    @media print { body { padding: 16px; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>${esc(titulo)}</h1>
      <div class="meta">Impresso em ${new Date().toLocaleString('pt-BR')}</div>
    </div>
    <div class="value">${esc(statusRotulo(chaveSt))}</div>
  </div>
  <div class="grid">
    <div class="box full">
      <div class="label">${esc(labelPessoa)}</div>
      <div class="value">${esc(item.pessoa_nome)}</div>
    </div>
    <div class="box">
      <div class="label">CPF / CNPJ</div>
      <div class="value">${esc(maskDocument(item.pessoa_doc))}</div>
    </div>
    <div class="box">
      <div class="label">Documento</div>
      <div class="value">${esc(item.numero_documento)}</div>
    </div>
    <div class="box">
      <div class="label">Vencimento</div>
      <div class="value">${esc(brDate(item.data_vencimento))}</div>
    </div>
    <div class="box">
      <div class="label">Liquidação</div>
      <div class="value">${esc(brDate(item.data_liquidacao))}</div>
    </div>
    <div class="box">
      <div class="label">Categoria</div>
      <div class="value">${esc(item.categoria)}</div>
    </div>
    <div class="box">
      <div class="label">Conta / Forma</div>
      <div class="value">${esc(item.conta_financeira)}</div>
    </div>
    <div class="box full">
      <div class="label">Valor do documento</div>
      <div class="total">${esc(brl(item.valor_documento))}</div>
    </div>
    ${item.historico ? `<div class="box full"><div class="label">Histórico / Observações</div><div class="value">${esc(item.historico)}</div></div>` : ''}
  </div>
  <script>window.onload = function(){ window.print(); };</script>
</body>
</html>`;
    win.document.open();
    win.document.write(html);
    win.document.close();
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
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setNovaCategoriaNome('');
                setModalCategoriaOpen(true);
              }}
              className={sllBtnGhost}
            >
              <FolderPlus size={15} />
              Nova categoria
            </button>
            <button type="button" onClick={abrirNovo} className={sllBtnPrimary}>
              <Plus size={16} />
              {labelNovaConta}
            </button>
          </div>
        }
      />

      {alertaVencidas.qtd > 0 && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 shadow-sm"
          style={{
            borderColor: 'rgba(239, 68, 68, 0.45)',
            backgroundColor: 'rgba(239, 68, 68, 0.12)',
          }}
        >
          <div className="flex items-center gap-3">
            <AlertTriangle size={20} className="shrink-0 text-red-700 dark:text-red-400" />
            <div className="text-sm">
              <strong className="font-bold text-red-900 dark:text-red-200">
                {isPagar
                  ? `Atenção: ${alertaVencidas.qtd} conta(s) vencida(s) e não paga(s)`
                  : `Pagamentos não recebidos: ${alertaVencidas.qtd} recebimento(s) em atraso`}
              </strong>
              <span className="ml-2 font-semibold tabular-nums text-red-800 dark:text-red-300">
                ({brl(alertaVencidas.total)})
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setSomenteProximos15Dias(false);
              setStatusFiltro((prev) => (prev === 'vencido' ? '' : 'vencido'));
            }}
            className={sllBtnGhost}
          >
            {statusFiltro === 'vencido'
              ? 'Mostrar todas'
              : isPagar
                ? 'Filtrar vencidas'
                : 'Filtrar não recebidos'}
          </button>
        </div>
      )}

      {alerta15Dias.qtd > 0 && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 shadow-sm"
          style={
            isPagar
              ? {
                  borderColor: 'rgba(245, 158, 11, 0.45)',
                  backgroundColor: 'rgba(245, 158, 11, 0.12)',
                }
              : {
                  borderColor: 'rgba(16, 185, 129, 0.45)',
                  backgroundColor: 'rgba(16, 185, 129, 0.12)',
                }
          }
        >
          <div className="flex items-center gap-3">
            {isPagar ? (
              <AlertTriangle size={20} className="shrink-0 text-amber-700 dark:text-amber-400" />
            ) : (
              <TrendingUp size={20} className="shrink-0 text-emerald-700 dark:text-emerald-400" />
            )}
            <div className="text-sm">
              <strong
                className={
                  isPagar
                    ? 'font-bold text-amber-900 dark:text-amber-200'
                    : 'font-bold text-emerald-900 dark:text-emerald-200'
                }
              >
                {isPagar
                  ? `Atenção: ${alerta15Dias.qtd} conta(s) vencem nos próximos 15 dias`
                  : `Previsão de entrada: ${alerta15Dias.qtd} pagamento(s) a receber nos próximos 15 dias`}
              </strong>
              <span
                className={
                  isPagar
                    ? 'ml-2 font-semibold tabular-nums text-amber-800 dark:text-amber-300'
                    : 'ml-2 font-semibold tabular-nums text-emerald-800 dark:text-emerald-300'
                }
              >
                ({brl(alerta15Dias.total)})
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setStatusFiltro('');
              setSomenteProximos15Dias((prev) => !prev);
            }}
            className={sllBtnGhost}
          >
            {somenteProximos15Dias ? 'Mostrar todas' : 'Filtrar próximos 15 dias'}
          </button>
        </div>
      )}

      <SllFilterBar>
        <SllSearch
            value={busca}
            onChange={setBusca}
            placeholder={`${labelPessoa}, documento ou categoria...`}
          />

        <SllPeriodFilter value={periodo} onChange={setPeriodo} />

        <SllField label="Status">
          <select
            value={statusFiltro}
            onChange={(e) => setStatusFiltro(e.target.value as '' | StatusChave)}
            className={sllFieldCls}
          >
            <option value="">Todos os status</option>
            <option value="aberto">Em aberto</option>
            <option value="vencido">Vencido</option>
            <option value="pago">Pago</option>
            <option value="cancelado">Cancelado</option>
          </select>
        </SllField>
      </SllFilterBar>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
          <p className="text-xs text-[color:var(--sll-text-muted)]">Em aberto</p>
          {isFinLoading ? (
            <div className="mt-2 h-7 w-28 animate-pulse rounded-lg bg-[color:var(--sll-surface-2)]" />
          ) : (
            <p className="mt-1 text-xl font-bold tabular-nums">{brl(totais.aberto)}</p>
          )}
        </div>
        <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
          <p className="text-xs text-[color:var(--sll-text-muted)]">Liquidado / cancelado</p>
          {isFinLoading ? (
            <div className="mt-2 h-7 w-28 animate-pulse rounded-lg bg-[color:var(--sll-surface-2)]" />
          ) : (
            <p className="mt-1 text-xl font-bold tabular-nums">{brl(totais.liquidado)}</p>
          )}
        </div>
        <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
          <p className="text-xs text-[color:var(--sll-text-muted)]">Total do filtro</p>
          {isFinLoading ? (
            <>
              <div className="mt-2 h-7 w-28 animate-pulse rounded-lg bg-[color:var(--sll-surface-2)]" />
              <div className="mt-1.5 h-3.5 w-24 animate-pulse rounded bg-[color:var(--sll-surface-2)]" />
            </>
          ) : (
            <>
              <p className="mt-1 text-xl font-bold tabular-nums">{brl(totais.soma)}</p>
              <p className="mt-0.5 text-xs text-[color:var(--sll-text-muted)]">{totais.qtd} lançamento(s)</p>
            </>
          )}
        </div>
      </div>
      {resumoUniverso.totalQtd > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-1)] px-3.5 py-2 text-xs text-[color:var(--sll-text-muted)]">
          <span>
            <strong className="text-[color:var(--sll-text)]">Base atual:</strong>{' '}
            {brl(resumoUniverso.atualTotal)} ({resumoUniverso.atualQtd.toLocaleString('pt-BR')} lanç.) ·{' '}
            <strong className="text-[color:var(--sll-text)]">Histórico migrado:</strong>{' '}
            {brl(resumoUniverso.legadoTotal)} ({resumoUniverso.legadoQtd.toLocaleString('pt-BR')} lanç.) ·{' '}
            <strong className="text-[color:var(--sll-text)]">Total geral:</strong>{' '}
            {brl(resumoUniverso.totalGeral)} ({resumoUniverso.totalQtd.toLocaleString('pt-BR')} lanç.)
          </span>
          <div className="flex items-center gap-3">
            <span className="font-semibold text-[color:var(--sll-text)]">
              {showMigrated ? 'Exibindo base atual + migrado' : 'Exibindo somente base atual'}
            </span>
          </div>
        </div>
      )}


      {selectedItems.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[color:var(--sll-b-brand)]/40 bg-[color:var(--sll-b-brand-soft)] px-4 py-3">
          <span className="text-sm font-semibold text-[color:var(--sll-text)]">
            {selectedItems.length} conta(s) selecionada(s)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className={sllBtnGhost}
            >
              Limpar seleção
            </button>
            <button
              type="button"
              onClick={acionarImprimirSelecionados}
              className={sllBtnPrimary}
            >
              <Printer size={15} />
              Imprimir ({selectedItems.length})
            </button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] shadow-sm">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[color:var(--sll-b-card-bd)] text-xs uppercase tracking-wider text-[color:var(--sll-text-muted)]">
              <th className="w-10 px-4 py-3">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAll}
                  aria-label="Selecionar todas as contas visíveis"
                  className="h-4 w-4 cursor-pointer rounded border-[color:var(--sll-b-card-bd)] accent-[color:var(--sll-b-brand)]"
                />
              </th>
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
                  {labelPessoa} {renderSortIcon('pessoa')}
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
            {isFinLoading ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-sm text-[color:var(--sll-text-muted)]">
                  Carregando lançamentos...
                </td>
              </tr>
            ) : filtradosEOrdenados.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-sm text-[color:var(--sll-text-muted)]">
                  Nenhum lançamento encontrado para os filtros selecionados.
                </td>
              </tr>
            ) : (
              filtradosEOrdenados.slice((pagina - 1) * FIN_PAGE_SIZE, pagina * FIN_PAGE_SIZE).map((item) => {
                const chaveSt = resolverStatusChave(item.situacao, item.data_vencimento);
                const rotuloSt = statusRotulo(chaveSt);
                return (
                  <tr
                    key={item.id}
                    className="border-b border-[color:var(--sll-b-card-bd)] last:border-b-0 hover:bg-[color:var(--sll-b-brand-soft)]/30"
                  >
                    <td className="w-10 px-4 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(item.id)}
                        onChange={() => toggleSelectOne(item.id)}
                        aria-label={`Selecionar ${item.pessoa_nome || 'conta'}`}
                        className="h-4 w-4 cursor-pointer rounded border-[color:var(--sll-b-card-bd)] accent-[color:var(--sll-b-brand)]"
                      />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                      {brDate(item.data_vencimento)}
                    </td>
                    <td className="px-4 py-3 font-medium">
                      <div>{item.pessoa_nome || '-'}</div>
                      {item.anexo?.nome && (
                        <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-[color:var(--sll-text-muted)]">
                          <FileText size={11} />
                          <span>{item.anexo.nome}</span>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                      {item.numero_documento || '-'}
                    </td>
                    <td className="px-4 py-3">{item.categoria || '-'}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className="inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold"
                        style={statusBadgeStyle(chaveSt)}
                      >
                        {rotuloSt}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold whitespace-nowrap tabular-nums">
                      <div>{brl(item.valor_previsto ?? item.valor_documento)}</div>
                      {item.valor_pago != null && item.valor_pago > 0 && Math.abs((item.valor_pago) - Number(item.valor_previsto ?? item.valor_documento ?? 0)) > 0.009 && (
                        <div className="mt-0.5 text-[10px] font-semibold">
                          <span className="text-[color:var(--sll-text-muted)]">Pago: {brl(item.valor_pago)} </span>
                          <span className={item.valor_pago - Number(item.valor_previsto ?? item.valor_documento ?? 0) > 0 ? 'text-rose-600' : 'text-emerald-600'}>
                            ({item.valor_pago - Number(item.valor_previsto ?? item.valor_documento ?? 0) > 0 ? '+' : ''}
                            {brl(item.valor_pago - Number(item.valor_previsto ?? item.valor_documento ?? 0))})
                          </span>
                        </div>
                      )}
                      {item.recorrencia_total && item.recorrencia_total > 1 && (
                        <div className="mt-0.5 text-[10px] text-[color:var(--sll-text-muted)]">
                          Parcela {item.recorrencia_parcela}/{item.recorrencia_total}
                        </div>
                      )}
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
                          title="Imprimir"
                          onClick={() => imprimirLancamento(item)}
                          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[color:var(--sll-b-card-bd)] hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)]"
                        >
                          <Printer size={14} />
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
                          title="Alterar status"
                          onClick={() => {
                            setAlterarStatusItem(item);
                            const baseV = Number(item.valor_pago ?? item.valor_previsto ?? item.valor_documento ?? 0);
                            setValorPagoBaixa(baseV.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
                            setNovoStatusEscolha(
                              chaveSt === 'pago'
                                ? 'pendente'
                                : chaveSt === 'vencido'
                                  ? 'pago'
                                  : chaveSt === 'cancelado'
                                    ? 'pendente'
                                    : 'pago'
                            );
                          }}
                          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[color:var(--sll-b-card-bd)] hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)]"
                        >
                          <RefreshCw size={14} />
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
        {filtradosEOrdenados.length > FIN_PAGE_SIZE && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--sll-b-card-bd)] px-4 py-3 text-xs text-[color:var(--sll-text-muted)]">
            <span>
              Mostrando{' '}
              <strong className="text-[color:var(--sll-text)]">
                {((pagina - 1) * FIN_PAGE_SIZE + 1).toLocaleString('pt-BR')}–{Math.min(pagina * FIN_PAGE_SIZE, filtradosEOrdenados.length).toLocaleString('pt-BR')}
              </strong>{' '}de{' '}
              <strong className="text-[color:var(--sll-text)]">
                {filtradosEOrdenados.length.toLocaleString('pt-BR')}
              </strong>{' '}lançamentos
            </span>
            <div className="flex items-center gap-2">
              <button type="button" disabled={pagina <= 1} onClick={() => setPagina((p) => Math.max(1, p - 1))} className="cursor-pointer rounded-lg border border-[color:var(--sll-b-card-bd)] px-3 py-1.5 font-semibold text-[color:var(--sll-text)] transition-colors hover:border-[color:var(--sll-b-brand)] disabled:cursor-not-allowed disabled:opacity-40">Anterior</button>
              <span className="tabular-nums font-semibold text-[color:var(--sll-text)]">{pagina} / {totalPaginas}</span>
              <button type="button" disabled={pagina >= totalPaginas} onClick={() => setPagina((p) => Math.min(totalPaginas, p + 1))} className="cursor-pointer rounded-lg border border-[color:var(--sll-b-card-bd)] px-3 py-1.5 font-semibold text-[color:var(--sll-text)] transition-colors hover:border-[color:var(--sll-b-brand)] disabled:cursor-not-allowed disabled:opacity-40">Próxima</button>
            </div>
          </div>
        )}
      </div>

      {/* Modal Nova / Editar Conta a Pagar com Anexo de Documento */}
      <SllModal
        open={formOpen}
        onOpenChange={(open) => {
          if (!saving) setFormOpen(open);
        }}
        title={form.id ? (isPagar ? 'Editar conta a pagar' : 'Editar conta a receber') : labelNovaConta}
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
            <label className="mb-1 block text-xs font-semibold">{labelPessoa} *</label>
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
            <label className="mb-1 block text-xs font-semibold">Status</label>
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
            <div className="mb-1 flex items-center justify-between gap-2">
              <label className="text-xs font-semibold">Categoria</label>
              <button
                type="button"
                onClick={() => {
                  setNovaCategoriaNome('');
                  setModalCategoriaOpen(true);
                }}
                className="cursor-pointer text-[11px] font-semibold text-[color:var(--sll-b-brand)] hover:underline"
              >
                + Criar categoria
              </button>
            </div>
            <select
              value={form.categoria}
              onChange={(e) => setForm((f) => ({ ...f, categoria: e.target.value }))}
              className={sllFieldCls}
            >
              {categorias.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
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
            <label className="mb-1 block text-xs font-semibold">Anexar documento (PDF, imagem, comprovante...)</label>
            <input
              type="file"
              accept=".pdf,image/*,.doc,.docx,.xml"
              onChange={(e) => handleSelecionarAnexo(e.target.files?.[0])}
              className={sllFieldCls}
            />
            {form.anexo && (
              <div className="mt-1.5 flex items-center justify-between rounded-lg border border-[color:var(--sll-b-card-bd)] px-3 py-1.5 text-xs">
                <span className="truncate font-medium">{form.anexo.nome}</span>
                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, anexo: null }))}
                  className="ml-2 cursor-pointer text-xs font-semibold text-[color:var(--sll-b-brand)]"
                >
                  Remover
                </button>
              </div>
            )}
          </div>

          {!form.id && (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold">Recorrência</label>
                <select
                  value={form.recorrencia_tipo}
                  onChange={(e) => setForm((f) => ({ ...f, recorrencia_tipo: e.target.value }))}
                  className={sllFieldCls}
                >
                  <option value="unica">Única</option>
                  <option value="mensal">Mensal</option>
                  <option value="quinzenal">Quinzenal</option>
                  <option value="anual">Anual</option>
                </select>
              </div>
              {form.recorrencia_tipo !== 'unica' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold">Repetir (vezes)</label>
                  <input
                    type="number"
                    min={2}
                    max={36}
                    value={form.recorrencia_qtd}
                    onChange={(e) => setForm((f) => ({ ...f, recorrencia_qtd: e.target.value }))}
                    className={sllFieldCls + ' tabular-nums'}
                  />
                </div>
              )}
            </>
          )}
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

      {/* Modal Alterar Status */}
      <SllModal
        open={!!alterarStatusItem}
        onOpenChange={(open) => {
          if (!saving && !open) setAlterarStatusItem(null);
        }}
        title="Alterar status da conta"
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setAlterarStatusItem(null)} disabled={saving} className={sllBtnGhost}>
              Cancelar
            </button>
            <button type="submit" form="sll-form-alterar-status" disabled={saving} className={sllBtnPrimary}>
              {saving ? 'Salvando...' : 'Confirmar status'}
            </button>
          </>
        }
      >
        {alterarStatusItem && (
          <form id="sll-form-alterar-status" onSubmit={confirmarAlteracaoStatus} className="space-y-3">
            <p className="text-xs text-[color:var(--sll-text-muted)]">
              {labelPessoa}: <strong>{alterarStatusItem.pessoa_nome || '-'}</strong> · Valor:{' '}
              <strong>{brl(alterarStatusItem.valor_documento)}</strong>
            </p>
            <div>
              <label className="mb-1 block text-xs font-semibold">Novo status</label>
              <select
                value={novoStatusEscolha}
                onChange={(e) => setNovoStatusEscolha(e.target.value)}
                className={sllFieldCls}
              >
                <option value="pendente">Em aberto</option>
                <option value="pago">Pago</option>
                <option value="atrasada">Vencido</option>
                <option value="cancelada">Cancelado</option>
              </select>
            </div>
            {novoStatusEscolha === 'pago' && (
              <div>
                <label className="mb-1 block text-xs font-semibold">Valor pago (R$) — pode diferir do previsto</label>
                <input
                  type="text"
                  value={valorPagoBaixa}
                  onChange={(e) => setValorPagoBaixa(e.target.value)}
                  className={sllFieldCls + ' tabular-nums'}
                />
                {(() => {
                  const prev = Number(alterarStatusItem.valor_previsto ?? alterarStatusItem.valor_documento) || 0;
                  const pago = parseMoneyBr(valorPagoBaixa);
                  const diff = pago - prev;
                  if (Math.abs(diff) < 0.01) return null;
                  return (
                    <p className={diff > 0 ? 'mt-1 text-[11px] font-bold text-rose-600' : 'mt-1 text-[11px] font-bold text-emerald-600'}>
                      Diferença vs previsto ({brl(prev)}): {diff > 0 ? `+${brl(diff)}` : brl(diff)}
                    </p>
                  );
                })()}
              </div>
            )}
          </form>
        )}
      </SllModal>

                  {/* Modal Nova Categoria */}
      <SllModal
        open={modalCategoriaOpen}
        onOpenChange={(open) => {
          setModalCategoriaOpen(open);
          if (!open) {
            setNovaCategoriaNome('');
            setCatEditandoOriginal(null);
            setCatEditandoTexto('');
          }
        }}
        title={`Categorias de ${labelContexto}`}
        size="md"
        footer={
          <button type="button" onClick={() => setModalCategoriaOpen(false)} className={sllBtnGhost}>
            Fechar
          </button>
        }
      >
        <div className="space-y-4">
          <form onSubmit={criarCategoria} className="grid gap-2 sm:grid-cols-12 sm:items-end">
            <div className="sm:col-span-5">
              <label className="mb-1 block text-xs font-semibold">Nova categoria</label>
              <input
                type="text"
                required
                value={novaCategoriaNome}
                onChange={(e) => setNovaCategoriaNome(e.target.value)}
                placeholder="Ex.: Embalagens, Energia..."
                className={sllFieldCls}
              />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold">Tipo</label>
              <select value={novaCatTipo} onChange={(e) => setNovaCatTipo(e.target.value as FinCostType)} className={sllFieldCls}>
                <option value="fixo">Fixo</option>
                <option value="variavel">Variável</option>
                <option value="imposto">Imposto</option>
                <option value="outro">Outro</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold">Orçam./mês</label>
              <input
                type="text"
                value={novaCatOrcamento}
                onChange={(e) => setNovaCatOrcamento(e.target.value)}
                placeholder="0,00"
                className={sllFieldCls + ' tabular-nums'}
              />
            </div>
            <div className="sm:col-span-2">
              <button type="submit" className={sllBtnPrimary + ' w-full justify-center'}>
                Adicionar
              </button>
            </div>
          </form>

          <div>
            <div className="mb-2 text-xs font-semibold text-[color:var(--sll-text-muted)]">
              Categorias cadastradas (ordem alfabética)
            </div>
            <div
              className="max-h-64 overflow-y-auto rounded-xl border divide-y"
              style={{
                borderColor: 'var(--sll-b-card-bd)',
                backgroundColor: 'var(--sll-b-bg-0)',
              }}
            >
              {[...categorias]
                .sort((a, bCat) => a.localeCompare(bCat, 'pt-BR', { sensitivity: 'base' }))
                .map((cat) => {
                  const qtdVinculadas = lans.filter(
                    (l) => normalizarCat(l.categoria || '') === normalizarCat(cat)
                  ).length;
                  const estaEditando = catEditandoOriginal === cat;

                  return (
                    <div
                      key={cat}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-sm"
                      style={{ borderColor: 'var(--sll-b-card-bd)' }}
                    >
                      {estaEditando ? (
                        <div className="flex flex-1 items-center gap-1.5">
                          <input
                            type="text"
                            value={catEditandoTexto}
                            onChange={(e) => setCatEditandoTexto(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                salvarEdicaoInline(cat);
                              } else if (e.key === 'Escape') {
                                setCatEditandoOriginal(null);
                              }
                            }}
                            autoFocus
                            className={sllFieldCls + ' !h-8 text-xs'}
                          />
                          <button
                            type="button"
                            onClick={() => salvarEdicaoInline(cat)}
                            className="cursor-pointer rounded-lg px-2.5 py-1 text-xs font-semibold text-white"
                            style={{ backgroundColor: 'var(--sll-b-brand)' }}
                          >
                            Salvar
                          </button>
                          <button
                            type="button"
                            onClick={() => setCatEditandoOriginal(null)}
                            className="cursor-pointer rounded-lg border border-[color:var(--sll-b-card-bd)] px-2 py-1 text-xs"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="min-w-0">
                            <span className="font-medium break-words">{cat}</span>
                            {qtdVinculadas > 0 && (
                              <span className="ml-2 text-xs text-[color:var(--sll-text-muted)]">
                                ({qtdVinculadas} conta{qtdVinculadas > 1 ? 's' : ''} vinculada{qtdVinculadas > 1 ? 's' : ''})
                              </span>
                            )}
                          </div>

                          <div className="inline-flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setCatEditandoOriginal(cat);
                                setCatEditandoTexto(cat);
                              }}
                              className="cursor-pointer rounded-lg border border-[color:var(--sll-b-card-bd)] px-2.5 py-1 text-xs font-medium hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)]"
                            >
                              Editar
                            </button>

                            <button
                              type="button"
                              onClick={() => setCatExcluirAlvo({ nome: cat, vinculadas: qtdVinculadas })}
                              className="cursor-pointer rounded-lg border border-[color:var(--sll-b-card-bd)] px-2.5 py-1 text-xs font-medium hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)]"
                            >
                              Excluir
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      </SllModal>

      <ConfirmDangerModal
        open={!!catExcluirAlvo}
        onClose={() => setCatExcluirAlvo(null)}
        onConfirm={confirmarExclusaoCategoria}
        title="EXCLUIR CATEGORIA"
        itemLabel={catExcluirAlvo?.nome || ''}
        description={
          catExcluirAlvo && catExcluirAlvo.vinculadas > 0
            ? `A categoria "${catExcluirAlvo.nome}" já está vinculada a ${catExcluirAlvo.vinculadas} conta(s). Deseja realmente excluir esta categoria?`
            : undefined
        }
        confirmText="Excluir"
      />
{/* Modal Visualizar Detalhes */}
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
            <div><strong>{labelPessoa}:</strong> {detalhe.pessoa_nome || '-'}</div>
            <div><strong>Documento:</strong> {detalhe.numero_documento || '-'}</div>
            <div><strong>Categoria:</strong> {detalhe.categoria || '-'}</div>
            <div><strong>Vencimento:</strong> {brDate(detalhe.data_vencimento)}</div>
            <div><strong>Liquidação:</strong> {brDate(detalhe.data_liquidacao)}</div>
            <div className="flex items-center gap-2">
              <strong>Status:</strong>
              <span
                className="inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold"
                style={statusBadgeStyle(resolverStatusChave(detalhe.situacao, detalhe.data_vencimento))}
              >
                {statusRotulo(resolverStatusChave(detalhe.situacao, detalhe.data_vencimento))}
              </span>
            </div>
            <div><strong>Valor:</strong> {brl(detalhe.valor_documento)}</div>
            {detalhe.historico && <div><strong>Histórico:</strong> {detalhe.historico}</div>}
            {detalhe.anexo && (
              <div className="pt-1">
                <strong>Documento anexado:</strong>{' '}
                {detalhe.anexo.dataUrl ? (
                  <a
                    href={detalhe.anexo.dataUrl}
                    download={detalhe.anexo.nome}
                    className="font-semibold text-[color:var(--sll-b-brand)] underline"
                  >
                    {detalhe.anexo.nome}
                  </a>
                ) : (
                  <span>{detalhe.anexo.nome}</span>
                )}
              </div>
            )}
          </div>
        )}
      </SllModal>

      {/* Modal Modo de Impressão em Lote */}
      <SllModal
        open={printModalOpen}
        onOpenChange={setPrintModalOpen}
        title="Como deseja imprimir as contas?"
        size="sm"
        footer={
          <button type="button" onClick={() => setPrintModalOpen(false)} className={sllBtnGhost}>
            Cancelar
          </button>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-[color:var(--sll-text-muted)]">
            Você selecionou <strong>{selectedItems.length} conta(s)</strong>. Escolha o formato de impressão:
          </p>
          <div className="grid gap-2.5">
            <button
              type="button"
              onClick={() => {
                setPrintModalOpen(false);
                imprimirLote(selectedItems, 'consolidado');
              }}
              className="flex cursor-pointer flex-col items-start rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-3.5 text-left transition hover:border-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand-soft)]/40"
            >
              <span className="text-sm font-bold text-[color:var(--sll-text)]">
                Consolidado (um embaixo do outro)
              </span>
              <span className="mt-0.5 text-xs text-[color:var(--sll-text-muted)]">
                Reúne todas as contas selecionadas em sequência com total geral no topo.
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPrintModalOpen(false);
                imprimirLote(selectedItems, 'por-pagina');
              }}
              className="flex cursor-pointer flex-col items-start rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-3.5 text-left transition hover:border-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand-soft)]/40"
            >
              <span className="text-sm font-bold text-[color:var(--sll-text)]">
                Um por página
              </span>
              <span className="mt-0.5 text-xs text-[color:var(--sll-text-muted)]">
                Gera uma ficha separada em cada folha para arquivamento individual.
              </span>
            </button>
          </div>
        </div>
      </SllModal>
    </div>
  );
}
