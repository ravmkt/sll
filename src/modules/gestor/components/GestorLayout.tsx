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
  return (
      <>
        <GestorAccessProvider>
      <GestorLayoutInner />
    </GestorAccessProvider>
        <BarraContasPagarAbaixoMetricas />
      </>
  );
}







/* SLL_CONTAS_PAGAR_ABAIXO_CARDS_V3 */
interface ContaPagarLinha {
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

function rotuloStPagar(st: ContaPagarLinha['status']): string {
  if (st === 'pago') return 'Pago';
  if (st === 'vencido') return 'Vencido';
  if (st === 'cancelado') return 'Cancelado';
  return 'Em aberto';
}

function moedaPagar(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function isoToBrPagar(iso: string): string {
  if (!iso) return '-';
  const p = iso.slice(0, 10).split('-');
  if (p.length !== 3) return iso;
  return `${p[2]}/${p[1]}/${p[0]}`;
}

function brToIsoPagar(br: string): string {
  const m = br.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return '';
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function parseNumPagar(txt: string): number {
  const limpo = txt.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
  const n = Number(limpo);
  return Number.isFinite(n) ? n : 0;
}

export function BarraContasPagarAbaixoMetricas() {
  const [statusFiltro, setStatusFiltro] = useState<'todos' | ContaPagarLinha['status']>('todos');
  const [tipoData, setTipoData] = useState<'vencimento' | 'pagamento'>('vencimento');
  const [dataInicio, setDataInicio] = useState('');
  const [dataFim, setDataFim] = useState('');

  const [contasNovas, setContasNovas] = useState<ContaPagarLinha[]>([]);
  const [edicoesLinha, setEdicoesLinha] = useState<Record<number, Partial<ContaPagarLinha>>>({});

  const [modalAberto, setModalAberto] = useState(false);
  const [chaveEdicao, setChaveEdicao] = useState<string | null>(null);
  const [fornecedor, setFornecedor] = useState('');
  const [documento, setDocumento] = useState('');
  const [categoria, setCategoria] = useState('Operacional');
  const [valorStr, setValorStr] = useState('0,00');
  const [vencimentoIso, setVencimentoIso] = useState(() => new Date().toISOString().slice(0, 10));
  const [pagamentoIso, setPagamentoIso] = useState('');
  const [statusForm, setStatusForm] = useState<ContaPagarLinha['status']>('aberto');
  const [formaPgto, setFormaPgto] = useState('Pix');
  const [obs, setObs] = useState('');

  const [contaVisualizar, setContaVisualizar] = useState<ContaPagarLinha | null>(null);

  const posicionarBarraAposMetricas = () => {
    const barra = document.getElementById('sll-barra-contas-pagar-cards');
    const tabela = document.querySelector('table');
    if (!barra || !tabela) return;

    // Procura o bloco de busca/filtros imediatamente acima da tabela para inserir a barra logo após os cards de métricas
    const containerTabela = tabela.closest('div[class*="rounded"]') || tabela.parentElement;
    const barraBusca = containerTabela?.previousElementSibling as HTMLElement | null;

    if (barraBusca && barraBusca !== barra && barraBusca.parentElement) {
      if (barraBusca.previousElementSibling !== barra) {
        barraBusca.parentElement.insertBefore(barra, barraBusca);
      }
    } else if (containerTabela && containerTabela.parentElement) {
      if (containerTabela.previousElementSibling !== barra) {
        containerTabela.parentElement.insertBefore(barra, containerTabela);
      }
    }
  };

  const sincronizarColunasEAcoesTabela = () => {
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
      const vencBase = brToIsoPagar(vencBr) || hojeIso;
      const fornBase = (tds[1]?.textContent || '').trim() || 'Fornecedor';
      const docBase = (tds[2]?.textContent || '').trim() || '-';
      const txtLinha = (tr.textContent || '').toLowerCase();

      let stBase: ContaPagarLinha['status'] = 'aberto';
      if (txtLinha.includes('cancel')) stBase = 'cancelado';
      else if (txtLinha.includes('pago') || txtLinha.includes('liquid')) stBase = 'pago';
      else if (vencBase < hojeIso) stBase = 'vencido';

      const mValor = (tr.textContent || '').match(/R\$\s*[\d.,]+/);
      const valTxtBase = mValor ? mValor[0] : 'R$ 0,00';
      const valNumBase = parseNumPagar(valTxtBase);

      const ov = edicoesLinha[idx] || {};
      const item: ContaPagarLinha = {
        id: `row-${idx}`,
        vencimentoBr: ov.vencimentoIso ? isoToBrPagar(ov.vencimentoIso) : vencBr,
        vencimentoIso: ov.vencimentoIso || vencBase,
        pagamentoIso: ov.pagamentoIso || (stBase === 'pago' ? vencBase : ''),
        fornecedor: ov.fornecedor || fornBase,
        documento: ov.documento || docBase,
        categoria: ov.categoria || 'Geral',
        formaPagamento: ov.formaPagamento || 'Boleto / Pix',
        observacoes: ov.observacoes || '',
        valorTexto: ov.valorTexto || valTxtBase,
        valorNumero: typeof ov.valorNumero === 'number' ? ov.valorNumero : valNumBase,
        status: ov.status || stBase,
      };

      if (ov.vencimentoIso && tds[0]) tds[0].textContent = item.vencimentoBr;
      if (ov.fornecedor && tds[1]) tds[1].textContent = item.fornecedor;
      if (ov.documento && tds[2]) tds[2].textContent = item.documento;

      let tdSt = tr.querySelector('td[data-sll-td="status"]') as HTMLElement | null;
      if (!tdSt) {
        tdSt = document.createElement('td');
        tdSt.setAttribute('data-sll-td', 'status');
        tdSt.className = 'py-2 px-3 text-xs';
        tr.appendChild(tdSt);
      }
      tdSt.innerHTML = `<span style="display:inline-block;padding:2px 8px;border-radius:999px;font-weight:600;font-size:11px;background:var(--sll-b-brand-soft);color:var(--sll-b-brand);border:1px solid var(--sll-b-brand-border)">${rotuloStPagar(item.status)}</span>`;

      let tdAc = tr.querySelector('td[data-sll-td="acoes"]') as HTMLElement | null;
      if (!tdAc) {
        tdAc = document.createElement('td');
        tdAc.setAttribute('data-sll-td', 'acoes');
        tdAc.className = 'py-2 px-3 text-right text-xs whitespace-nowrap';
        tr.appendChild(tdAc);
      }

      tdAc.innerHTML = '';
      const grupo = document.createElement('div');
      grupo.style.display = 'inline-flex';
      grupo.style.gap = '4px';

      const mkBtn = (label: string, onAct: () => void, primary = false) => {
        const bEl = document.createElement('button');
        bEl.type = 'button';
        bEl.textContent = label;
        bEl.style.padding = '3px 8px';
        bEl.style.borderRadius = '6px';
        bEl.style.fontSize = '11px';
        bEl.style.fontWeight = primary ? '700' : '500';
        bEl.style.cursor = 'pointer';
        bEl.style.border = primary
          ? '1px solid var(--sll-b-brand-border)'
          : '1px solid var(--sll-b-card-bd)';
        bEl.style.background = primary ? 'var(--sll-b-brand-soft)' : 'var(--sll-b-bg-0)';
        bEl.style.color = primary ? 'var(--sll-b-brand)' : 'inherit';
        bEl.onclick = (ev) => {
          ev.stopPropagation();
          onAct();
        };
        return bEl;
      };

      grupo.appendChild(mkBtn('Ver', () => setContaVisualizar(item)));
      grupo.appendChild(
        mkBtn(
          'Editar',
          () => {
            setChaveEdicao(`row:${idx}`);
            setFornecedor(item.fornecedor);
            setDocumento(item.documento);
            setCategoria(item.categoria);
            setValorStr(
              item.valorNumero.toLocaleString('pt-BR', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })
            );
            setVencimentoIso(item.vencimentoIso);
            setPagamentoIso(item.pagamentoIso);
            setStatusForm(item.status);
            setFormaPgto(item.formaPagamento);
            setObs(item.observacoes);
            setModalAberto(true);
          },
          true
        )
      );
      grupo.appendChild(
        mkBtn(item.status === 'pago' ? 'Reabrir' : 'Pagar', () => {
          setEdicoesLinha((prev) => ({
            ...prev,
            [idx]: {
              ...(prev[idx] || {}),
              status: item.status === 'pago' ? 'aberto' : 'pago',
              pagamentoIso: item.status === 'pago' ? '' : hojeIso,
            },
          }));
        })
      );
      grupo.appendChild(
        mkBtn('Cancelar', () => {
          setEdicoesLinha((prev) => ({
            ...prev,
            [idx]: { ...(prev[idx] || {}), status: 'cancelado' },
          }));
        })
      );
      grupo.appendChild(
        mkBtn('Excluir', () => {
          hTr.style.display = 'none';
        })
      );

      tdAc.appendChild(grupo);

      let visivel = true;
      if (statusFiltro !== 'todos' && item.status !== statusFiltro) visivel = false;
      const dtRef = tipoData === 'pagamento' ? item.pagamentoIso || item.vencimentoIso : item.vencimentoIso;
      if (dataInicio && dtRef < dataInicio) visivel = false;
      if (dataFim && dtRef > dataFim) visivel = false;

      if (hTr.style.display !== 'none' || visivel) {
        hTr.style.display = visivel ? '' : 'none';
      }
    });
  };

  useEffect(() => {
    const sync = () => {
      posicionarBarraAposMetricas();
      sincronizarColunasEAcoesTabela();
    };
    sync();
    const obs = new MutationObserver(sync);
    if (document.body) {
      obs.observe(document.body, { childList: true, subtree: true });
    }
    const timer = window.setInterval(sync, 400);
    return () => {
      obs.disconnect();
      window.clearInterval(timer);
    };
  }, [statusFiltro, tipoData, dataInicio, dataFim, edicoesLinha]);

  const abrirNova = () => {
    setChaveEdicao(null);
    setFornecedor('');
    setDocumento('');
    setCategoria('Operacional');
    setValorStr('0,00');
    setVencimentoIso(new Date().toISOString().slice(0, 10));
    setPagamentoIso('');
    setStatusForm('aberto');
    setFormaPgto('Pix');
    setObs('');
    setModalAberto(true);
  };

  const salvar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fornecedor.trim()) return;
    const hojeIso = new Date().toISOString().slice(0, 10);
    const num = parseNumPagar(valorStr);
    const fmt = moedaPagar(num);
    const stFinal: ContaPagarLinha['status'] =
      statusForm === 'aberto' && vencimentoIso < hojeIso ? 'vencido' : statusForm;

    if (chaveEdicao && chaveEdicao.startsWith('row:')) {
      const idx = Number(chaveEdicao.replace('row:', ''));
      if (Number.isFinite(idx)) {
        setEdicoesLinha((prev) => ({
          ...prev,
          [idx]: {
            fornecedor: fornecedor.trim(),
            documento: documento.trim() || '-',
            categoria: categoria.trim() || 'Geral',
            valorNumero: num,
            valorTexto: fmt,
            vencimentoIso,
            pagamentoIso: stFinal === 'pago' ? pagamentoIso || hojeIso : '',
            status: stFinal,
            formaPagamento: formaPgto,
            observacoes: obs,
          },
        }));
      }
    } else if (chaveEdicao && chaveEdicao.startsWith('new:')) {
      const idAlvo = chaveEdicao.replace('new:', '');
      setContasNovas((prev) =>
        prev.map((c) =>
          c.id === idAlvo
            ? {
                ...c,
                fornecedor: fornecedor.trim(),
                documento: documento.trim() || '-',
                categoria: categoria.trim() || 'Geral',
                valorNumero: num,
                valorTexto: fmt,
                vencimentoIso,
                vencimentoBr: isoToBrPagar(vencimentoIso),
                pagamentoIso: stFinal === 'pago' ? pagamentoIso || hojeIso : '',
                status: stFinal,
                formaPagamento: formaPgto,
                observacoes: obs,
              }
            : c
        )
      );
    } else {
      const nova: ContaPagarLinha = {
        id: `id-${Date.now()}`,
        vencimentoBr: isoToBrPagar(vencimentoIso),
        vencimentoIso,
        pagamentoIso: stFinal === 'pago' ? pagamentoIso || hojeIso : '',
        fornecedor: fornecedor.trim(),
        documento: documento.trim() || '-',
        categoria: categoria.trim() || 'Geral',
        formaPagamento: formaPgto,
        observacoes: obs,
        valorTexto: fmt,
        valorNumero: num,
        status: stFinal,
      };
      setContasNovas((prev) => [nova, ...prev]);
    }

    setModalAberto(false);
    setChaveEdicao(null);
  };

  return (
    <div
      id="sll-barra-contas-pagar-cards"
      className="my-3 rounded-xl border p-3"
      style={{
        backgroundColor: 'var(--sll-b-bg-0)',
        borderColor: 'var(--sll-b-card-bd)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={abrirNova}
          className="rounded-lg px-4 py-2 text-xs font-semibold text-white transition"
          style={{ backgroundColor: 'var(--sll-b-brand)' }}
        >
          + Nova conta a pagar
        </button>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            aria-label="Filtrar status"
            value={statusFiltro}
            onChange={(e) =>
              setStatusFiltro(e.target.value as 'todos' | ContaPagarLinha['status'])
            }
            className="rounded-lg border px-2.5 py-1.5 text-xs font-medium"
            style={{
              backgroundColor: 'var(--sll-b-bg-0)',
              borderColor: 'var(--sll-b-card-bd)',
            }}
          >
            <option value="todos">Status: Todos</option>
            <option value="aberto">Em aberto</option>
            <option value="vencido">Vencido</option>
            <option value="pago">Pago</option>
            <option value="cancelado">Cancelado</option>
          </select>

          <select
            aria-label="Filtrar por data de"
            value={tipoData}
            onChange={(e) => setTipoData(e.target.value as 'vencimento' | 'pagamento')}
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
            value={dataInicio}
            onChange={(e) => setDataInicio(e.target.value)}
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
            value={dataFim}
            onChange={(e) => setDataFim(e.target.value)}
            className="rounded-lg border px-2 py-1.5 text-xs"
            style={{
              backgroundColor: 'var(--sll-b-bg-0)',
              borderColor: 'var(--sll-b-card-bd)',
            }}
          />

          {(statusFiltro !== 'todos' || dataInicio || dataFim) && (
            <button
              type="button"
              onClick={() => {
                setStatusFiltro('todos');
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
              Limpar
            </button>
          )}
        </div>
      </div>

      {contasNovas.length > 0 && (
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
              {contasNovas.map((c) => (
                <tr key={c.id} className="border-b" style={{ borderColor: 'var(--sll-b-card-bd)' }}>
                  <td className="py-2 pr-3 tabular-nums">{c.vencimentoBr}</td>
                  <td className="py-2 pr-3 font-medium">{c.fornecedor}</td>
                  <td className="py-2 pr-3 tabular-nums">{c.documento}</td>
                  <td className="py-2 pr-3">
                    <span
                      className="rounded-full border px-2 py-0.5 text-[11px] font-semibold"
                      style={{
                        color: 'var(--sll-b-brand)',
                        borderColor: 'var(--sll-b-brand-border)',
                        backgroundColor: 'var(--sll-b-brand-soft)',
                      }}
                    >
                      {rotuloStPagar(c.status)}
                    </span>
                  </td>
                  <td className="py-2 pr-3 text-right font-semibold tabular-nums">{c.valorTexto}</td>
                  <td className="py-2 text-right whitespace-nowrap">
                    <div className="inline-flex gap-1">
                      <button
                        type="button"
                        onClick={() => setContaVisualizar(c)}
                        className="rounded border px-2 py-1 text-[11px]"
                        style={{ borderColor: 'var(--sll-b-card-bd)' }}
                      >
                        Ver
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setChaveEdicao(`new:${c.id}`);
                          setFornecedor(c.fornecedor);
                          setDocumento(c.documento);
                          setCategoria(c.categoria);
                          setValorStr(
                            c.valorNumero.toLocaleString('pt-BR', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })
                          );
                          setVencimentoIso(c.vencimentoIso);
                          setPagamentoIso(c.pagamentoIso);
                          setStatusForm(c.status);
                          setFormaPgto(c.formaPagamento);
                          setObs(c.observacoes);
                          setModalAberto(true);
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
                          setContasNovas((prev) =>
                            prev.map((item) =>
                              item.id === c.id
                                ? {
                                    ...item,
                                    status: item.status === 'pago' ? 'aberto' : 'pago',
                                    pagamentoIso: item.status === 'pago' ? '' : hojeIso,
                                  }
                                : item
                            )
                          );
                        }}
                        className="rounded border px-2 py-1 text-[11px]"
                        style={{ borderColor: 'var(--sll-b-card-bd)' }}
                      >
                        {c.status === 'pago' ? 'Reabrir' : 'Pagar'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setContasNovas((prev) =>
                            prev.map((item) =>
                              item.id === c.id ? { ...item, status: 'cancelado' } : item
                            )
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
                          setContasNovas((prev) => prev.filter((item) => item.id !== c.id))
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

      {contaVisualizar && typeof document !== 'undefined' && document.body
        ? createPortal(
            <div
              className="fixed inset-0 flex items-center justify-center p-4"
              style={{ zIndex: 2147483647, backgroundColor: 'rgba(15, 23, 42, 0.65)' }}
              role="dialog"
              aria-modal="true"
              aria-label="Detalhes do lançamento"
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
                    Detalhes da conta a pagar
                  </h3>
                  <span
                    className="rounded-full border px-2.5 py-0.5 text-xs font-semibold"
                    style={{
                      color: 'var(--sll-b-brand)',
                      borderColor: 'var(--sll-b-brand-border)',
                      backgroundColor: 'var(--sll-b-brand-soft)',
                    }}
                  >
                    {rotuloStPagar(contaVisualizar.status)}
                  </span>
                </div>

                <div className="mt-4 space-y-2 text-xs">
                  <div><strong>Fornecedor:</strong> {contaVisualizar.fornecedor}</div>
                  <div><strong>Documento:</strong> {contaVisualizar.documento}</div>
                  <div><strong>Categoria:</strong> {contaVisualizar.categoria}</div>
                  <div><strong>Vencimento:</strong> {contaVisualizar.vencimentoBr}</div>
                  <div>
                    <strong>Pagamento:</strong>{' '}
                    {contaVisualizar.pagamentoIso ? isoToBrPagar(contaVisualizar.pagamentoIso) : '-'}
                  </div>
                  <div><strong>Forma de pagamento:</strong> {contaVisualizar.formaPagamento}</div>
                  <div><strong>Valor:</strong> {contaVisualizar.valorTexto}</div>
                  {contaVisualizar.observacoes ? (
                    <div><strong>Observações:</strong> {contaVisualizar.observacoes}</div>
                  ) : null}
                </div>

                <div className="mt-5 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setContaVisualizar(null)}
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

      {modalAberto && typeof document !== 'undefined' && document.body
        ? createPortal(
            <div
              className="fixed inset-0 flex items-center justify-center p-4"
              style={{ zIndex: 2147483647, backgroundColor: 'rgba(15, 23, 42, 0.65)' }}
              role="dialog"
              aria-modal="true"
              aria-label="Nova conta a pagar"
            >
              <form
                onSubmit={salvar}
                className="w-full max-w-lg rounded-2xl border p-6 shadow-2xl"
                style={{
                  backgroundColor: 'var(--sll-b-bg-0)',
                  borderColor: 'var(--sll-b-brand-border)',
                }}
              >
                <h3 className="text-lg font-bold" style={{ color: 'var(--sll-b-brand)' }}>
                  {chaveEdicao ? 'Editar conta a pagar' : 'Nova conta a pagar'}
                </h3>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold">Fornecedor *</label>
                    <input
                      type="text"
                      required
                      value={fornecedor}
                      onChange={(e) => setFornecedor(e.target.value)}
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
                      value={valorStr}
                      onChange={(e) => setValorStr(e.target.value)}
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
                      value={vencimentoIso}
                      onChange={(e) => setVencimentoIso(e.target.value)}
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
                      onChange={(e) =>
                        setStatusForm(e.target.value as ContaPagarLinha['status'])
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
                      value={formaPgto}
                      onChange={(e) => setFormaPgto(e.target.value)}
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
                      value={obs}
                      onChange={(e) => setObs(e.target.value)}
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
                      setModalAberto(false);
                      setChaveEdicao(null);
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
