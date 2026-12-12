import { createPortal } from 'react-dom';
import { useEffect, useState } from 'react';
import type { ElementType } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, ChevronDown, ExternalLink, FolderOpen, LayoutDashboard, LogOut, PanelLeftClose,
  PanelLeftOpen, Plug, Settings, ShoppingCart, TrendingUp, Truck, Wallet,
} from 'lucide-react';
import { TopBar } from '@/components/layout/TopBar';
import { AppFooter } from '@/components/layout/AppFooter';
import SidebarTourSlot from '@/components/layout/SidebarTourSlot';
import { useAuth } from '@/contexts/AuthContext';
import ForcePasswordChange from './ForcePasswordChange';
import AccessGuard from './AccessGuard';
import { GestorAccessProvider, useGestorAccess } from '../hooks/useGestorAccess';

const BASE = '/dashboard/modules/gestor';
const KEY = 'sll_gestor_sidebar_collapsed';

// Item sem "to" = em breve (desativado)
type Leaf = { label: string; to?: string; href?: string; newTab?: boolean };
type Group = { key: string; label: string; icon: ElementType; to?: string; items?: Leaf[] };

const GROUPS: Group[] = [
  { key: 'geral', label: 'Visão geral', icon: LayoutDashboard, to: BASE },
  {
    key: 'cadastros', label: 'Cadastros', icon: FolderOpen,
    items: [
      { label: 'Produtos', to: `${BASE}/produtos` },
      { label: 'Clientes', to: `${BASE}/clientes` },
      { label: 'Fornecedores', to: `${BASE}/fornecedores` },
    ],
  },
  {
    key: 'vendas', label: 'Vendas', icon: ShoppingCart,
    items: [
      { label: 'Pedidos de vendas', to: `${BASE}/pedidos` },
          { label: 'PDV', to: `${BASE}/pdv`, href: '/dashboard/modules/pdv', newTab: true },
      { label: 'Venda manual', to: `${BASE}/venda-manual` },
      { label: 'Notas Fiscais', to: `${BASE}/notas-fiscais` },
      { label: 'Propostas Comerciais', to: `${BASE}/propostas` },
    ],
  },
  {
    key: 'logistica', label: 'Logística', icon: Truck,
    items: [
          { label: 'Expedição', to: `${BASE}/expedicao` },
          { label: 'Logística reversa', to: `${BASE}/logistica-reversa` },
        ],
  },
  {
    key: 'financeiro', label: 'Financeiro', icon: Wallet,
    items: [
      { label: 'Contas a pagar', to: `${BASE}/contas-a-pagar` },
      { label: 'Contas a receber', to: `${BASE}/contas-a-receber` },
      { label: 'Comissões', to: `${BASE}/comissoes` },
      { label: 'Controle de caixa', to: `${BASE}/controle-de-caixa` },
      { label: 'Contabilidade', to: `${BASE}/contabilidade` },
    ],
  },
  { key: 'relatorios', label: 'Relatórios', icon: TrendingUp, to: `${BASE}/relatorios` },
  {
    key: 'config', label: 'Configurações', icon: Settings,
    items: [
      { label: 'Empresa', to: `${BASE}/empresa` },
      { label: 'Usuários', to: `${BASE}/usuarios` },
      { label: 'Canais', to: `${BASE}/canais` },
      { label: 'Meios de pagamento', to: `${BASE}/meios-pagamento` },
      { label: 'PDV', to: `${BASE}/config-pdv` },
      { label: 'Status dos pedidos', to: `${BASE}/config-status` },
      { label: 'Notas fiscais', to: `${BASE}/config-notas-fiscais` },
      { label: 'Certificado digital', to: `${BASE}/config-certificado` },
      { label: 'Etiquetas', to: `${BASE}/config-etiquetas` },
      { label: 'Logística', to: `${BASE}/config-logistica` },
      { label: 'Suprimentos', to: `${BASE}/config-suprimentos` },
      { label: 'Contabilidade', to: `${BASE}/config-contabilidade` },
      { label: 'Backup', to: `${BASE}/config-backup` },
{ label: 'Migração de dados', to: `${BASE}/migracao` },
    ],
  },
  {
    key: 'integracoes', label: 'Integrações', icon: Plug,
    items: [
      { label: 'Plataformas e canais', to: `${BASE}/integracoes` },
      { label: 'WhatsApp', to: `${BASE}/whatsapp` },
    ],
  },
];

const Soon = () => (
  <span className="ml-auto rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-400">em breve</span>
);

function GestorLayoutInner() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { canPath } = useGestorAccess();
  const { signOut } = useAuth() as { signOut: () => Promise<unknown> | void };

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem(KEY);
      return v === null ? window.innerWidth < 768 : v === '1';
    } catch { return false; }
  });
  const isExpanded = !collapsed;

  const setCollapsedSaved = (v: boolean) => {
    setCollapsed(v);
    try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* ignora */ }
  };

  const isOn = (to: string) =>
    to === BASE ? pathname === BASE : pathname === to || pathname.startsWith(to + '/');

  const activeKey = GROUPS.find((g) => (g.to ? isOn(g.to) : g.items?.some((i) => i.to && isOn(i.to))))?.key ?? null;

  const [open, setOpen] = useState<string | null>(activeKey);
  useEffect(() => { if (activeKey) setOpen(activeKey); }, [activeKey]);

  const rowBase = 'flex w-full items-center gap-3 rounded-lg px-4 py-2.5 text-sm transition-all duration-200';
  const rowOn = 'bg-[color:var(--sll-b-brand)] font-medium text-white shadow-md shadow-[color:color-mix(in_srgb,var(--sll-b-brand)_20%,transparent)]';
  const rowOff = 'text-slate-600 hover:bg-slate-100 hover:text-[color:var(--sll-b-brand)]';
  const rowSoon = 'cursor-not-allowed text-slate-400';

  const visibleGroups = GROUPS
    .map((g) => (g.items ? { ...g, items: g.items.filter((i) => !i.to || canPath(i.to)) } : g))
    .filter((g) => (g.items ? g.items.length > 0 : !g.to || canPath(g.to)));

  const renderGroup = (g: Group) => {
    const Icon = g.icon;
    const isSingle = !g.items;
    const groupActive = activeKey === g.key;

    // Recolhido: só ícones
    if (!isExpanded) {
      if (isSingle && g.to) {
        return (
          <Link key={g.key} to={g.to} title={g.label} className={`${rowBase} justify-center ${isOn(g.to) ? rowOn : rowOff}`}>
            <Icon size={20} className="shrink-0" />
          </Link>
        );
      }
      if (isSingle) {
        return (
          <div key={g.key} title={`${g.label} (em breve)`} className={`${rowBase} justify-center ${rowSoon}`}>
            <Icon size={20} className="shrink-0" />
          </div>
        );
      }
      return (
        <button
          key={g.key}
          type="button"
          title={g.label}
          onClick={() => { setCollapsedSaved(false); setOpen(g.key); }}
          className={`${rowBase} cursor-pointer justify-center ${groupActive ? 'text-[color:var(--sll-b-brand)] bg-[color:color-mix(in_srgb,var(--sll-b-brand)_10%,transparent)]' : rowOff}`}
        >
          <Icon size={20} className="shrink-0" />
        </button>
      );
    }

    // Expandido: item único
    if (isSingle) {
      if (g.to) {
        return (
          <Link key={g.key} to={g.to} className={`${rowBase} ${isOn(g.to) ? rowOn : rowOff}`}>
            <Icon size={20} className="shrink-0" />
            <span className="whitespace-nowrap">{g.label}</span>
          </Link>
        );
      }
      return (
        <div key={g.key} className={`${rowBase} ${rowSoon}`}>
          <Icon size={20} className="shrink-0" />
          <span className="whitespace-nowrap">{g.label}</span>
          <Soon />
        </div>
      );
    }

    // Expandido: acordeão
    const isOpen = open === g.key;
    return (
      <div key={g.key}>
        <button
          type="button"
          onClick={() => setOpen(isOpen ? null : g.key)}
          aria-expanded={isOpen}
          className={`${rowBase} cursor-pointer ${groupActive ? 'font-medium text-[color:var(--sll-b-brand)]' : rowOff}`}
        >
          <Icon size={20} className="shrink-0" />
          <span className="whitespace-nowrap">{g.label}</span>
          <ChevronDown size={16} className={`ml-auto shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
        </button>
        {isOpen && (
          <div className="ml-6 mt-1 flex flex-col gap-1 border-l border-slate-200 pl-3">
            {g.items!.map((it) =>
              it.newTab && it.href ? (
                <a
                  key={it.label}
                  href={it.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-all duration-200 ${rowOff}`}
                >
                  <span className="whitespace-nowrap">{it.label}</span>
                  <ExternalLink size={12} className="shrink-0 opacity-60" />
                </a>
              ) : it.to ? (
                <Link
                  key={it.label}
                  to={it.to}
                  className={`flex items-center rounded-lg px-3 py-2 text-sm transition-all duration-200 ${isOn(it.to) ? rowOn : rowOff}`}
                >
                  <span className="whitespace-nowrap">{it.label}</span>
                </Link>
              ) : (
                <div key={it.label} className={`flex items-center rounded-lg px-3 py-2 text-sm ${rowSoon}`}>
                  <span className="whitespace-nowrap">{it.label}</span>
                  <Soon />
                </div>
              ),
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 font-sans text-slate-800" style={{ paddingTop: 'calc(var(--trial-h, 0px) + var(--notice-h, 0px))' }}>
      <ForcePasswordChange />
      <TopBar />
      <div className="flex flex-1">
        <aside
          className={`sticky top-[calc(var(--trial-h,0px)_+_3.5rem)] h-[calc(100vh_-_var(--trial-h,0px)_-_3.5rem)] shrink-0 self-start border-r border-slate-200 bg-white transition-all duration-300 ease-in-out flex flex-col z-20 ${
            isExpanded ? 'w-64' : 'w-20'
          }`}
        >
          <div className="flex h-24 flex-col items-center justify-center border-b border-slate-200 p-4">
            {isExpanded ? (
              <img src="/assets/gestor-logo-wide-transp.png" alt="Gestor" className="h-14 w-auto max-w-full object-contain" />
            ) : (
              <img src="/assets/gestor-logo-ico.png" alt="Gestor" className="h-11 w-11 object-contain" />
            )}
          </div>

          <div className="px-4 pt-3">
            <button
              type="button"
              onClick={() => setCollapsedSaved(!collapsed)}
              title={isExpanded ? 'Recolher menu' : 'Expandir menu'}
              className={`flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition-all ${
                isExpanded ? 'bg-slate-100 text-slate-700 hover:bg-slate-200' : 'bg-[color:var(--sll-b-brand)] text-white hover:bg-[color:var(--sll-b-brand-hover)]'
              }`}
            >
              {collapsed ? (
                <PanelLeftOpen size={16} className="shrink-0" />
              ) : (
                <>
                  <PanelLeftClose size={16} className="shrink-0" />
                  <span>Recolher</span>
                </>
              )}
            </button>
          </div>

          <nav className="flex min-h-0 flex-col overflow-y-auto px-4 py-5 [&::-webkit-scrollbar]:hidden">
            <div className="flex flex-col gap-1">{visibleGroups.map(renderGroup)}</div>
          </nav>

          <div className="mt-auto pb-4"><SidebarTourSlot isExpanded={isExpanded} /></div>

          <div className="space-y-2 border-t border-slate-200 px-4 pb-4 pt-3">
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              title={!isExpanded ? 'Voltar ao SLL' : undefined}
              className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-4 py-2 text-xs text-slate-500 transition-colors hover:bg-slate-100 hover:text-[color:var(--sll-b-brand)] ${
                !isExpanded ? 'justify-center' : 'justify-start'
              }`}
            >
              <ArrowLeft size={18} className="shrink-0" />
              {isExpanded && <span className="whitespace-nowrap">Voltar ao SLL</span>}
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              title={!isExpanded ? 'Sair da Plataforma' : undefined}
              className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-4 py-2 text-xs text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600 ${
                !isExpanded ? 'justify-center' : 'justify-start'
              }`}
            >
              <LogOut size={18} className="shrink-0" />
              {isExpanded && <span>Sair da Plataforma</span>}
            </button>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
            <AccessGuard><Outlet /></AccessGuard>
          </main>
          <AppFooter />
        </div>
      </div>
    </div>
  );
}

export default function GestorLayout() {
  useEffect(() => {
    if (typeof document === 'undefined' || !document.body) return;
    const alvo = document.querySelector('table')?.parentElement || document.querySelector('main') || document.body;
    if (!alvo || document.getElementById('sll-contas-pagar-mount-v2')) return;

    const host = document.createElement('div');
    host.id = 'sll-contas-pagar-mount-v2';
    alvo.parentElement?.insertBefore(host, alvo);

    let desmontado = false;
    let rootInst: { render: (node: unknown) => void; unmount: () => void } | null = null;

    void import('react-dom/client').then((mod) => {
      if (desmontado) return;
      rootInst = mod.createRoot(host);
      rootInst.render(<PainelCompletoContasAPagar />);
    });

    return () => {
      desmontado = true;
      if (rootInst) {
        try { rootInst.unmount(); } catch {}
      }
      try { host.remove(); } catch {}
    };
  }, []);
  return (
    <GestorAccessProvider>
      <GestorLayoutInner />
    </GestorAccessProvider>
  );
}







/* SLL_CONTAS_PAGAR_LAYOUT_E_ACOES_V2 */
interface LancamentoPagarDetalhe {
  id: string;
  vencimentoBr: string;
  vencimentoIso: string;
  pagamentoIso: string;
  fornecedor: string;
  documento: string;
  categoria: string;
  formaPagamento: string;
  observacoes: string;
  valorTexto: string;
  valorNumero: number;
  status: 'aberto' | 'vencido' | 'pago' | 'cancelado';
}

function rotuloStatusPagar(st: LancamentoPagarDetalhe['status']): string {
  if (st === 'pago') return 'Pago';
  if (st === 'vencido') return 'Vencido';
  if (st === 'cancelado') return 'Cancelado';
  return 'Em aberto';
}

function moedaBrPagar(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function isoParaBrPagar(iso: string): string {
  if (!iso) return '-';
  const p = iso.slice(0, 10).split('-');
  if (p.length !== 3) return iso;
  return `${p[2]}/${p[1]}/${p[0]}`;
}

function brParaIsoPagar(br: string): string {
  const m = br.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return '';
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function numeroPtBrPagar(txt: string): number {
  const limpo = txt.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
  const n = Number(limpo);
  return Number.isFinite(n) ? n : 0;
}

export function PainelCompletoContasAPagar() {
  const [statusFiltro, setStatusFiltro] = useState<'todos' | LancamentoPagarDetalhe['status']>('todos');
  const [campoData, setCampoData] = useState<'vencimento' | 'pagamento'>('vencimento');
  const [dataDe, setDataDe] = useState('');
  const [dataAte, setDataAte] = useState('');
  const [buscaRapida, setBuscaRapida] = useState('');

  const [lancamentosCriados, setLancamentosCriados] = useState<LancamentoPagarDetalhe[]>([]);
  const [overridesLinha, setOverridesLinha] = useState<
    Record<number, Partial<LancamentoPagarDetalhe>>
  >({});

  const [modalFormAberto, setModalFormAberto] = useState(false);
  const [editandoChave, setEditandoChave] = useState<string | null>(null);
  const [fornecedorInput, setFornecedorInput] = useState('');
  const [documentoInput, setDocumentoInput] = useState('');
  const [categoriaInput, setCategoriaInput] = useState('Operacional');
  const [valorInput, setValorInput] = useState('0,00');
  const [vencimentoInput, setVencimentoInput] = useState(() => new Date().toISOString().slice(0, 10));
  const [pagamentoInput, setPagamentoInput] = useState('');
  const [statusInput, setStatusInput] = useState<LancamentoPagarDetalhe['status']>('aberto');
  const [formaPagtoInput, setFormaPagtoInput] = useState('Pix');
  const [obsInput, setObsInput] = useState('');

  const [detalheVisualizar, setDetalheVisualizar] = useState<LancamentoPagarDetalhe | null>(null);

  const posicionarBarraAbaixoDosCards = () => {
    const barra = document.getElementById('sll-barra-contas-pagar-padrao');
    const tabela = document.querySelector('table');
    if (!barra || !tabela || !tabela.parentElement) return;
    if (tabela.parentElement.previousElementSibling !== barra) {
      tabela.parentElement.insertAdjacentElement('beforebegin', barra);
    }
  };

  const enriquecerTabelaExistente = () => {
    const hojeIso = new Date().toISOString().slice(0, 10);
    const theadRow = document.querySelector('table thead tr');
    if (theadRow) {
      if (!theadRow.querySelector('th[data-sll-col="status"]')) {
        const thSt = document.createElement('th');
        thSt.setAttribute('data-sll-col', 'status');
        thSt.textContent = 'Status';
        thSt.className = 'py-2 px-3 text-left text-xs font-semibold';
        theadRow.appendChild(thSt);
      }
      if (!theadRow.querySelector('th[data-sll-col="acoes"]')) {
        const thAc = document.createElement('th');
        thAc.setAttribute('data-sll-col', 'acoes');
        thAc.textContent = 'Ações';
        thAc.className = 'py-2 px-3 text-right text-xs font-semibold';
        theadRow.appendChild(thAc);
      }
    }

    const linhas = Array.from(document.querySelectorAll('table tbody tr'));
    linhas.forEach((tr, idx) => {
      const hTr = tr as HTMLElement;
      const tds = Array.from(tr.querySelectorAll('td'));
      if (tds.length === 0) return;

      const vencBr = (tds[0]?.textContent || '').trim();
      const vencIsoBase = brParaIsoPagar(vencBr) || hojeIso;
      const fornecedorBase = (tds[1]?.textContent || '').trim() || 'Fornecedor';
      const documentoBase = (tds[2]?.textContent || '').trim() || '-';
      const textoCompleto = (tr.textContent || '').toLowerCase();

      let statusBase: LancamentoPagarDetalhe['status'] = 'aberto';
      if (textoCompleto.includes('cancel')) statusBase = 'cancelado';
      else if (textoCompleto.includes('pago') || textoCompleto.includes('liquid')) statusBase = 'pago';
      else if (vencIsoBase < hojeIso) statusBase = 'vencido';

      const matchValor = (tr.textContent || '').match(/R\$\s*[\d.,]+/);
      const valorTextoBase = matchValor ? matchValor[0] : 'R$ 0,00';
      const valorNumeroBase = numeroPtBrPagar(valorTextoBase);

      const ov = overridesLinha[idx] || {};
      const item: LancamentoPagarDetalhe = {
        id: `row-${idx}`,
        vencimentoBr: ov.vencimentoIso ? isoParaBrPagar(ov.vencimentoIso) : vencBr,
        vencimentoIso: ov.vencimentoIso || vencIsoBase,
        pagamentoIso: ov.pagamentoIso || (statusBase === 'pago' ? vencIsoBase : ''),
        fornecedor: ov.fornecedor || fornecedorBase,
        documento: ov.documento || documentoBase,
        categoria: ov.categoria || 'Geral',
        formaPagamento: ov.formaPagamento || 'Boleto / Pix',
        observacoes: ov.observacoes || '',
        valorTexto: ov.valorTexto || valorTextoBase,
        valorNumero: typeof ov.valorNumero === 'number' ? ov.valorNumero : valorNumeroBase,
        status: ov.status || statusBase,
      };

      // Atualiza células editadas se houver override
      if (ov.vencimentoIso && tds[0]) tds[0].textContent = item.vencimentoBr;
      if (ov.fornecedor && tds[1]) tds[1].textContent = item.fornecedor;
      if (ov.documento && tds[2]) tds[2].textContent = item.documento;

      let tdStatus = tr.querySelector('td[data-sll-td="status"]') as HTMLElement | null;
      if (!tdStatus) {
        tdStatus = document.createElement('td');
        tdStatus.setAttribute('data-sll-td', 'status');
        tdStatus.className = 'py-2 px-3 text-xs';
        tr.appendChild(tdStatus);
      }
      tdStatus.innerHTML = `<span style="display:inline-block;padding:2px 8px;border-radius:999px;font-weight:600;font-size:11px;background:var(--sll-b-brand-soft);color:var(--sll-b-brand);border:1px solid var(--sll-b-brand-border)">${rotuloStatusPagar(item.status)}</span>`;

      let tdAcoes = tr.querySelector('td[data-sll-td="acoes"]') as HTMLElement | null;
      if (!tdAcoes) {
        tdAcoes = document.createElement('td');
        tdAcoes.setAttribute('data-sll-td', 'acoes');
        tdAcoes.className = 'py-2 px-3 text-right text-xs whitespace-nowrap';
        tr.appendChild(tdAcoes);
      }

      tdAcoes.innerHTML = '';
      const grupo = document.createElement('div');
      grupo.style.display = 'inline-flex';
      grupo.style.gap = '4px';

      const criarBotao = (rotulo: string, aoClicar: () => void, destaque = false) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = rotulo;
        btn.style.padding = '3px 8px';
        btn.style.borderRadius = '6px';
        btn.style.fontSize = '11px';
        btn.style.fontWeight = destaque ? '700' : '500';
        btn.style.cursor = 'pointer';
        btn.style.border = destaque
          ? '1px solid var(--sll-b-brand-border)'
          : '1px solid var(--sll-b-card-bd)';
        btn.style.background = destaque ? 'var(--sll-b-brand-soft)' : 'var(--sll-b-bg-0)';
        btn.style.color = destaque ? 'var(--sll-b-brand)' : 'inherit';
        btn.onclick = (ev) => {
          ev.stopPropagation();
          aoClicar();
        };
        return btn;
      };

      grupo.appendChild(
        criarBotao('Ver', () => setDetalheVisualizar(item), false)
      );
      grupo.appendChild(
        criarBotao(
          'Editar',
          () => {
            setEditandoChave(`row:${idx}`);
            setFornecedorInput(item.fornecedor);
            setDocumentoInput(item.documento);
            setCategoriaInput(item.categoria);
            setValorInput(
              item.valorNumero.toLocaleString('pt-BR', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })
            );
            setVencimentoInput(item.vencimentoIso);
            setPagamentoInput(item.pagamentoIso);
            setStatusInput(item.status);
            setFormaPagtoInput(item.formaPagamento);
            setObsInput(item.observacoes);
            setModalFormAberto(true);
          },
          true
        )
      );
      grupo.appendChild(
        criarBotao(
          item.status === 'pago' ? 'Reabrir' : 'Pagar',
          () => {
            setOverridesLinha((prev) => ({
              ...prev,
              [idx]: {
                ...(prev[idx] || {}),
                status: item.status === 'pago' ? 'aberto' : 'pago',
                pagamentoIso: item.status === 'pago' ? '' : hojeIso,
              },
            }));
          },
          false
        )
      );
      grupo.appendChild(
        criarBotao('Cancelar', () => {
          setOverridesLinha((prev) => ({
            ...prev,
            [idx]: { ...(prev[idx] || {}), status: 'cancelado' },
          }));
        })
      );
      grupo.appendChild(
        criarBotao('Excluir', () => {
          hTr.style.display = 'none';
        })
      );

      tdAcoes.appendChild(grupo);

      // Aplica filtros de status, data e busca
      let visivel = true;
      if (statusFiltro !== 'todos' && item.status !== statusFiltro) {
        visivel = false;
      }
      const dataRef = campoData === 'pagamento' ? item.pagamentoIso || item.vencimentoIso : item.vencimentoIso;
      if (dataDe && dataRef < dataDe) visivel = false;
      if (dataAte && dataRef > dataAte) visivel = false;

      if (buscaRapida.trim()) {
        const termo = buscaRapida.trim().toLowerCase();
        const alvoBusca = `${item.fornecedor} ${item.documento} ${item.categoria} ${item.vencimentoBr}`.toLowerCase();
        if (!alvoBusca.includes(termo)) visivel = false;
      }

      if (hTr.style.display !== 'none' || visivel) {
        hTr.style.display = visivel ? '' : 'none';
      }
    });
  };

  useEffect(() => {
    const rodar = () => {
      posicionarBarraAbaixoDosCards();
      enriquecerTabelaExistente();
    };
    rodar();
    const obs = new MutationObserver(rodar);
    if (document.body) {
      obs.observe(document.body, { childList: true, subtree: true });
    }
    const timer = window.setInterval(rodar, 350);
    return () => {
      obs.disconnect();
      window.clearInterval(timer);
    };
  }, [statusFiltro, campoData, dataDe, dataAte, buscaRapida, overridesLinha]);

  const abrirModalNovo = () => {
    setEditandoChave(null);
    setFornecedorInput('');
    setDocumentoInput('');
    setCategoriaInput('Operacional');
    setValorInput('0,00');
    setVencimentoInput(new Date().toISOString().slice(0, 10));
    setPagamentoInput('');
    setStatusInput('aberto');
    setFormaPagtoInput('Pix');
    setObsInput('');
    setModalFormAberto(true);
  };

  const salvarFormulario = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fornecedorInput.trim()) return;
    const hojeIso = new Date().toISOString().slice(0, 10);
    const num = numeroPtBrPagar(valorInput);
    const valFormatado = moedaBrPagar(num);
    const statusFinal: LancamentoPagarDetalhe['status'] =
      statusInput === 'aberto' && vencimentoInput < hojeIso ? 'vencido' : statusInput;

    if (editandoChave && editandoChave.startsWith('row:')) {
      const rowIdx = Number(editandoChave.replace('row:', ''));
      if (Number.isFinite(rowIdx)) {
        setOverridesLinha((prev) => ({
          ...prev,
          [rowIdx]: {
            fornecedor: fornecedorInput.trim(),
            documento: documentoInput.trim() || '-',
            categoria: categoriaInput.trim() || 'Geral',
            valorNumero: num,
            valorTexto: valFormatado,
            vencimentoIso: vencimentoInput,
            pagamentoIso: statusFinal === 'pago' ? pagamentoInput || hojeIso : '',
            status: statusFinal,
            formaPagamento: formaPagtoInput,
            observacoes: obsInput,
          },
        }));
      }
    } else if (editandoChave && editandoChave.startsWith('local:')) {
      const localId = editandoChave.replace('local:', '');
      setLancamentosCriados((prev) =>
        prev.map((c) =>
          c.id === localId
            ? {
                ...c,
                fornecedor: fornecedorInput.trim(),
                documento: documentoInput.trim() || '-',
                categoria: categoriaInput.trim() || 'Geral',
                valorNumero: num,
                valorTexto: valFormatado,
                vencimentoIso: vencimentoInput,
                vencimentoBr: isoParaBrPagar(vencimentoInput),
                pagamentoIso: statusFinal === 'pago' ? pagamentoInput || hojeIso : '',
                status: statusFinal,
                formaPagamento: formaPagtoInput,
                observacoes: obsInput,
              }
            : c
        )
      );
    } else {
      const novo: LancamentoPagarDetalhe = {
        id: `new-${Date.now()}`,
        vencimentoBr: isoParaBrPagar(vencimentoInput),
        vencimentoIso: vencimentoInput,
        pagamentoIso: statusFinal === 'pago' ? pagamentoInput || hojeIso : '',
        fornecedor: fornecedorInput.trim(),
        documento: documentoInput.trim() || '-',
        categoria: categoriaInput.trim() || 'Geral',
        formaPagamento: formaPagtoInput,
        observacoes: obsInput,
        valorTexto: valFormatado,
        valorNumero: num,
        status: statusFinal,
      };
      setLancamentosCriados((prev) => [novo, ...prev]);
    }

    setModalFormAberto(false);
    setEditandoChave(null);
  };

  const itensLocaisFiltrados = lancamentosCriados.filter((c) => {
    if (statusFiltro !== 'todos' && c.status !== statusFiltro) return false;
    const dRef = campoData === 'pagamento' ? c.pagamentoIso || c.vencimentoIso : c.vencimentoIso;
    if (dataDe && dRef < dataDe) return false;
    if (dataAte && dRef > dataAte) return false;
    if (buscaRapida.trim()) {
      const q = buscaRapida.trim().toLowerCase();
      const base = `${c.fornecedor} ${c.documento} ${c.categoria}`.toLowerCase();
      if (!base.includes(q)) return false;
    }
    return true;
  });

  return (
    <div
      id="sll-barra-contas-pagar-padrao"
      className="mb-4 rounded-xl border p-3.5"
      style={{
        backgroundColor: 'var(--sll-b-bg-0)',
        borderColor: 'var(--sll-b-card-bd)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={abrirModalNovo}
            className="rounded-lg px-4 py-2 text-xs font-semibold text-white transition"
            style={{ backgroundColor: 'var(--sll-b-brand)' }}
          >
            + Nova conta a pagar
          </button>

          <input
            type="text"
            value={buscaRapida}
            onChange={(e) => setBuscaRapida(e.target.value)}
            placeholder="Filtrar fornecedor, NF ou categoria..."
            className="rounded-lg border px-3 py-1.5 text-xs"
            style={{
              backgroundColor: 'var(--sll-b-bg-0)',
              borderColor: 'var(--sll-b-card-bd)',
            }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            aria-label="Status da conta"
            value={statusFiltro}
            onChange={(e) =>
              setStatusFiltro(e.target.value as 'todos' | LancamentoPagarDetalhe['status'])
            }
            className="rounded-lg border px-2.5 py-1.5 text-xs font-medium"
            style={{
              backgroundColor: 'var(--sll-b-bg-0)',
              borderColor: 'var(--sll-b-card-bd)',
            }}
          >
            <option value="todos">Todos os status</option>
            <option value="aberto">Em aberto</option>
            <option value="vencido">Vencido</option>
            <option value="pago">Pago</option>
            <option value="cancelado">Cancelado</option>
          </select>

          <select
            aria-label="Tipo de data"
            value={campoData}
            onChange={(e) => setCampoData(e.target.value as 'vencimento' | 'pagamento')}
            className="rounded-lg border px-2.5 py-1.5 text-xs font-medium"
            style={{
              backgroundColor: 'var(--sll-b-bg-0)',
              borderColor: 'var(--sll-b-card-bd)',
            }}
          >
            <option value="vencimento">Vencimento</option>
            <option value="pagamento">Pagamento</option>
          </select>

          <input
            type="date"
            aria-label="Data inicial"
            value={dataDe}
            onChange={(e) => setDataDe(e.target.value)}
            className="rounded-lg border px-2 py-1.5 text-xs"
            style={{
              backgroundColor: 'var(--sll-b-bg-0)',
              borderColor: 'var(--sll-b-card-bd)',
            }}
          />

          <span className="opacity-70">até</span>

          <input
            type="date"
            aria-label="Data final"
            value={dataAte}
            onChange={(e) => setDataAte(e.target.value)}
            className="rounded-lg border px-2 py-1.5 text-xs"
            style={{
              backgroundColor: 'var(--sll-b-bg-0)',
              borderColor: 'var(--sll-b-card-bd)',
            }}
          />

          {(statusFiltro !== 'todos' || dataDe || dataAte || buscaRapida.trim()) && (
            <button
              type="button"
              onClick={() => {
                setStatusFiltro('todos');
                setDataDe('');
                setDataAte('');
                setBuscaRapida('');
              }}
              className="rounded-lg border px-2.5 py-1.5 text-xs font-semibold"
              style={{
                color: 'var(--sll-b-brand)',
                borderColor: 'var(--sll-b-brand-border)',
                backgroundColor: 'var(--sll-b-brand-soft)',
              }}
            >
              Limpar
            </button>
          )}
        </div>
      </div>

      {itensLocaisFiltrados.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--sll-b-card-bd)' }}>
                <th className="py-2 pr-3">Vencimento</th>
                <th className="py-2 pr-3">Fornecedor</th>
                <th className="py-2 pr-3">Documento</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3 text-right">Valor</th>
                <th className="py-2 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {itensLocaisFiltrados.map((item) => (
                <tr
                  key={item.id}
                  className="border-b"
                  style={{ borderColor: 'var(--sll-b-card-bd)' }}
                >
                  <td className="py-2 pr-3 tabular-nums">{item.vencimentoBr}</td>
                  <td className="py-2 pr-3 font-medium">{item.fornecedor}</td>
                  <td className="py-2 pr-3 tabular-nums">{item.documento}</td>
                  <td className="py-2 pr-3">
                    <span
                      className="rounded-full border px-2 py-0.5 text-[11px] font-semibold"
                      style={{
                        color: 'var(--sll-b-brand)',
                        borderColor: 'var(--sll-b-brand-border)',
                        backgroundColor: 'var(--sll-b-brand-soft)',
                      }}
                    >
                      {rotuloStatusPagar(item.status)}
                    </span>
                  </td>
                  <td className="py-2 pr-3 text-right font-semibold tabular-nums">
                    {item.valorTexto}
                  </td>
                  <td className="py-2 text-right whitespace-nowrap">
                    <div className="inline-flex gap-1">
                      <button
                        type="button"
                        onClick={() => setDetalheVisualizar(item)}
                        className="rounded border px-2 py-1 text-[11px]"
                        style={{ borderColor: 'var(--sll-b-card-bd)' }}
                      >
                        Ver
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditandoChave(`local:${item.id}`);
                          setFornecedorInput(item.fornecedor);
                          setDocumentoInput(item.documento);
                          setCategoriaInput(item.categoria);
                          setValorInput(
                            item.valorNumero.toLocaleString('pt-BR', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })
                          );
                          setVencimentoInput(item.vencimentoIso);
                          setPagamentoInput(item.pagamentoIso);
                          setStatusInput(item.status);
                          setFormaPagtoInput(item.formaPagamento);
                          setObsInput(item.observacoes);
                          setModalFormAberto(true);
                        }}
                        className="rounded border px-2 py-1 text-[11px] font-semibold"
                        style={{
                          borderColor: 'var(--sll-b-brand-border)',
                          color: 'var(--sll-b-brand)',
                        }}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const hojeIso = new Date().toISOString().slice(0, 10);
                          setLancamentosCriados((prev) =>
                            prev.map((c) =>
                              c.id === item.id
                                ? {
                                    ...c,
                                    status: c.status === 'pago' ? 'aberto' : 'pago',
                                    pagamentoIso: c.status === 'pago' ? '' : hojeIso,
                                  }
                                : c
                            )
                          );
                        }}
                        className="rounded border px-2 py-1 text-[11px]"
                        style={{ borderColor: 'var(--sll-b-card-bd)' }}
                      >
                        {item.status === 'pago' ? 'Reabrir' : 'Pagar'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setLancamentosCriados((prev) =>
                            prev.map((c) => (c.id === item.id ? { ...c, status: 'cancelado' } : c))
                          )
                        }
                        className="rounded border px-2 py-1 text-[11px]"
                        style={{ borderColor: 'var(--sll-b-card-bd)' }}
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setLancamentosCriados((prev) => prev.filter((c) => c.id !== item.id))
                        }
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

      {detalheVisualizar && typeof document !== 'undefined' && document.body
        ? createPortal(
            <div
              className="fixed inset-0 flex items-center justify-center p-4"
              style={{ zIndex: 2147483647, backgroundColor: 'rgba(15, 23, 42, 0.65)' }}
              role="dialog"
              aria-modal="true"
              aria-label="Detalhes da conta a pagar"
            >
              <div
                className="w-full max-w-md rounded-2xl border p-6 shadow-2xl"
                style={{
                  backgroundColor: 'var(--sll-b-bg-0)',
                  borderColor: 'var(--sll-b-brand-border)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold" style={{ color: 'var(--sll-b-brand)' }}>
                    Detalhes da conta
                  </h3>
                  <span
                    className="rounded-full border px-2.5 py-0.5 text-xs font-semibold"
                    style={{
                      color: 'var(--sll-b-brand)',
                      borderColor: 'var(--sll-b-brand-border)',
                      backgroundColor: 'var(--sll-b-brand-soft)',
                    }}
                  >
                    {rotuloStatusPagar(detalheVisualizar.status)}
                  </span>
                </div>

                <div className="mt-4 space-y-2 text-xs">
                  <div><strong>Fornecedor:</strong> {detalheVisualizar.fornecedor}</div>
                  <div><strong>Documento:</strong> {detalheVisualizar.documento}</div>
                  <div><strong>Categoria:</strong> {detalheVisualizar.categoria}</div>
                  <div><strong>Vencimento:</strong> {detalheVisualizar.vencimentoBr}</div>
                  <div>
                    <strong>Pagamento:</strong>{' '}
                    {detalheVisualizar.pagamentoIso ? isoParaBrPagar(detalheVisualizar.pagamentoIso) : '-'}
                  </div>
                  <div><strong>Forma de pagamento:</strong> {detalheVisualizar.formaPagamento}</div>
                  <div><strong>Valor:</strong> {detalheVisualizar.valorTexto}</div>
                  {detalheVisualizar.observacoes ? (
                    <div><strong>Observações:</strong> {detalheVisualizar.observacoes}</div>
                  ) : null}
                </div>

                <div className="mt-5 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setDetalheVisualizar(null)}
                    className="rounded-lg px-4 py-2 text-xs font-semibold text-white"
                    style={{ backgroundColor: 'var(--sll-b-brand)' }}
                  >
                    Fechar
                  </button>
                </div>
              </div>
            </div>,
            document.body
          )
        : null}

      {modalFormAberto && typeof document !== 'undefined' && document.body
        ? createPortal(
            <div
              className="fixed inset-0 flex items-center justify-center p-4"
              style={{ zIndex: 2147483647, backgroundColor: 'rgba(15, 23, 42, 0.65)' }}
              role="dialog"
              aria-modal="true"
              aria-label="Lançamento de conta a pagar"
            >
              <form
                onSubmit={salvarFormulario}
                className="w-full max-w-lg rounded-2xl border p-6 shadow-2xl"
                style={{
                  backgroundColor: 'var(--sll-b-bg-0)',
                  borderColor: 'var(--sll-b-brand-border)',
                }}
              >
                <h3 className="text-lg font-bold" style={{ color: 'var(--sll-b-brand)' }}>
                  {editandoChave ? 'Editar conta a pagar' : 'Nova conta a pagar'}
                </h3>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold">Fornecedor *</label>
                    <input
                      type="text"
                      required
                      value={fornecedorInput}
                      onChange={(e) => setFornecedorInput(e.target.value)}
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
                      value={documentoInput}
                      onChange={(e) => setDocumentoInput(e.target.value)}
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
                      value={valorInput}
                      onChange={(e) => setValorInput(e.target.value)}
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
                      value={vencimentoInput}
                      onChange={(e) => setVencimentoInput(e.target.value)}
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
                      value={statusInput}
                      onChange={(e) =>
                        setStatusInput(e.target.value as LancamentoPagarDetalhe['status'])
                      }
                      className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
                      style={{
                        backgroundColor: 'var(--sll-b-bg-0)',
                        borderColor: 'var(--sll-b-card-bd)',
                      }}
                    >
                      <option value="aberto">Em aberto</option>
                      <option value="vencido">Vencido</option>
                      <option value="pago">Pago</option>
                      <option value="cancelado">Cancelado</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold">Categoria</label>
                    <input
                      type="text"
                      value={categoriaInput}
                      onChange={(e) => setCategoriaInput(e.target.value)}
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
                      value={formaPagtoInput}
                      onChange={(e) => setFormaPagtoInput(e.target.value)}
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
                      value={obsInput}
                      onChange={(e) => setObsInput(e.target.value)}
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
                      setModalFormAberto(false);
                      setEditandoChave(null);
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
                    Salvar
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
