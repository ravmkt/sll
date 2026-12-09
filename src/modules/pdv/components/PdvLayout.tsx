import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import {
  ClipboardList, Download, FileText, Loader2, LogOut, Package, Percent,
  RefreshCw, ShieldOff, ShoppingCart, Store, Truck, Users, Wallet, Wifi, WifiOff,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import ForcePasswordChange from '@/modules/gestor/components/ForcePasswordChange';
import { GestorAccessProvider, useGestorAccess } from '@/modules/gestor/hooks/useGestorAccess';
import { usePdvOffline } from '@/modules/gestor/hooks/usePdvOffline';
import { usePdvNet } from '@/modules/gestor/services/pdvNet';
import { usePdvRules } from '@/modules/gestor/services/pdvSettings';
import { usePwaInstall } from '../hooks/usePwaInstall';
import { useLoja } from '@/contexts/LojaContext';
import { loadCompanyBrief } from '@/modules/gestor/services/pdvVenda';
import { mySaleChannels } from '@/modules/gestor/services/canaisVenda';
import type { SaleChannel } from '@/modules/gestor/services/canaisVenda';
import { loadCache } from '@/modules/gestor/services/pdvOffline';

export const PDV_BASE = '/dashboard/modules/pdv';

type Item = { to: string; label: string; icon: LucideIcon; end?: boolean; area: string; act: string };

const ITEMS: Item[] = [
  { to: PDV_BASE, label: 'Venda', icon: ShoppingCart, end: true, area: 'pedidos', act: 'editar' },
  { to: `${PDV_BASE}/caixa`, label: 'Caixa', icon: Wallet, area: 'pedidos', act: 'editar' },
  { to: `${PDV_BASE}/pedidos`, label: 'Pedidos', icon: ClipboardList, area: 'pedidos', act: 'ver' },
  { to: `${PDV_BASE}/expedicao`, label: 'Expedição', icon: Truck, area: 'expedicao', act: 'ver' },
  { to: `${PDV_BASE}/comissao`, label: 'Comissão', icon: Percent, area: 'pedidos', act: 'ver' },
  { to: `${PDV_BASE}/clientes`, label: 'Clientes', icon: Users, area: 'clientes', act: 'ver' },
  { to: `${PDV_BASE}/produtos`, label: 'Produtos', icon: Package, area: 'produtos', act: 'ver' },
];

const SELLER_TO = new Set([
  PDV_BASE,
  `${PDV_BASE}/caixa`,
  `${PDV_BASE}/pedidos`,
  `${PDV_BASE}/expedicao`,
  `${PDV_BASE}/comissao`,
  `${PDV_BASE}/clientes`,
]);

export const PDV_CHANNEL_KEY = 'sll_pdv_channel';
export const PDV_CHANNEL_EVENT = 'sll-pdv-channel';

const sellerLinkCls = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold transition-all ${
    isActive
      ? 'bg-[color:var(--sll-b-brand)] text-white'
      : 'text-slate-600 hover:bg-slate-100 hover:text-[color:var(--sll-b-brand)] dark:text-slate-300 dark:hover:bg-slate-800'
  }`;

type SellerBarProps = {
  online: boolean;
  manual: boolean;
  pending: number;
  syncing: boolean;
  expired: boolean;
  lastError: string | null;
  canSync: boolean;
  canInstall: boolean;
  items: Item[];
  onToggleManual: () => void;
  onCheck: () => void;
  onSync: () => void;
  onInstall: () => void;
  onSignOut: () => void;
  showGestor: boolean;
};

function SellerBrand() {
  const { storeId, store } = useLoja() as { storeId: string | null; store: any };
  const [brand, setBrand] = useState<{ name: string; logo: string }>({ name: '', logo: '' });
  const [channels, setChannels] = useState<SaleChannel[]>([]);
  const [active, setActive] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!storeId) return;
    let on = true;
    loadCompanyBrief(storeId)
      .then((c) => { if (on) setBrand({ name: c.name, logo: c.logo }); })
      .catch(() => { /* usa os dados da loja */ });
    mySaleChannels(storeId)
      .then((l) => { if (on) setChannels(l); })
      .catch(async () => {
        const c = await loadCache<SaleChannel[]>('channels:' + storeId);
        if (on && c) setChannels(c.value);
      });
    return () => { on = false; };
  }, [storeId]);

  useEffect(() => {
    if (!storeId) return;
    const read = () => {
      try { setActive(localStorage.getItem(`${PDV_CHANNEL_KEY}:${storeId}`) || ''); } catch { /* sem storage */ }
    };
    read();
    window.addEventListener(PDV_CHANNEL_EVENT, read);
    return () => window.removeEventListener(PDV_CHANNEL_EVENT, read);
  }, [storeId]);

  const name: string = brand.name || store?.name || 'Minha loja';
  const logo: string = brand.logo || store?.logo_url || '';
  useEffect(() => { setFailed(false); }, [logo]);

  const channel = channels.find((c) => c.channel === active) ?? channels[0];
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

  return (
    <div className="flex min-w-0 items-center gap-2.5 border-r border-slate-200 pr-3 dark:border-slate-700">
      {logo && !failed ? (
        <img
          src={logo}
          alt={name}
          onError={() => setFailed(true)}
          className="h-9 w-9 shrink-0 rounded-xl border border-slate-200 bg-white object-cover dark:border-slate-700"
        />
      ) : (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[color:var(--sll-b-brand)] text-xs font-bold text-white">
          {initials || 'L'}
        </span>
      )}
      <div className="min-w-0 max-w-[110px] leading-tight sm:max-w-[220px]">
        <p className="truncate text-sm font-bold text-slate-800 dark:text-slate-100">{name}</p>
        {channel && <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">{channel.label}</p>}
      </div>
    </div>
  );
}

function SellerBar(p: SellerBarProps) {
  return (
    <header className="flex shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
      <SellerBrand />
      <nav className="flex items-center gap-1">
        {p.items.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.end} className={sellerLinkCls} title={i.label}>
            <i.icon size={18} className="shrink-0" />
            <span className="hidden sm:inline">{i.label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="ml-auto flex items-center gap-2">
        {p.expired && (
          <span className="rounded-lg bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-600 dark:bg-red-950/40 dark:text-red-400">
            Sessão offline expirada: conecte-se
          </span>
        )}
        {p.lastError && (
          <span title={p.lastError} className="hidden rounded-lg bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-600 dark:bg-red-950/40 dark:text-red-400 md:inline">
            Erro ao sincronizar
          </span>
        )}
        {p.pending > 0 && (
          <button
            type="button"
            onClick={p.onSync}
            disabled={!p.canSync || p.syncing}
            title="Enviar as vendas guardadas"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-amber-100 px-2.5 py-1.5 text-xs font-bold text-amber-800 transition hover:bg-amber-200 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-amber-900/40 dark:text-amber-300"
          >
            {p.syncing ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            {p.pending} na fila
          </button>
        )}

        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold ${
            p.online
              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
              : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
          }`}
        >
          {p.online ? <Wifi size={14} /> : <WifiOff size={14} />}
          {p.online ? 'Online' : 'Offline'}
        </span>

        {!p.online && !p.manual && (
          <button
            type="button"
            onClick={p.onCheck}
            className="cursor-pointer rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Testar conexão
          </button>
        )}

        <button
          type="button"
          onClick={p.onToggleManual}
          className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-bold transition ${
            p.manual
              ? 'bg-[color:var(--sll-b-brand)] text-white hover:bg-[color:var(--sll-b-brand-hover)]'
              : 'border border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
          }`}
        >
          {p.manual ? 'Voltar ao online' : 'Usar modo offline'}
        </button>

        {p.canInstall && (
          <button
            type="button"
            onClick={p.onInstall}
            title="Instalar app"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download size={14} /> <span className="hidden md:inline">Instalar app</span>
          </button>
        )}

        {p.showGestor && (
          <Link
            to="/dashboard/modules/gestor"
            title="Abrir o Gestor"
            className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-[color:var(--sll-b-brand)] dark:hover:bg-slate-800"
          >
            <Store size={18} />
          </Link>
        )}

        <button
          type="button"
          onClick={p.onSignOut}
          title="Sair"
          className="cursor-pointer rounded-lg p-2 text-slate-500 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
        >
          <LogOut size={18} />
        </button>
      </div>
    </header>
  );
}

function Inner() {
  const { loading, error, access, isManager, can } = useGestorAccess();
  const { signOut } = useAuth() as { signOut: () => Promise<unknown> | void };
  const off = usePdvOffline();
  const net = usePdvNet();
  const pwa = usePwaInstall();
  const { storeId: pdvStoreId } = useLoja() as { storeId: string | null };
  const pdvRules = usePdvRules(pdvStoreId);
  const hasAccess = !loading && !error && !!access && access.active !== false;
  // Comissão: o gestor sempre vê; o vendedor só se o gestor liberou o relatório
  const hasArea = (i: Item) =>
    isManager ||
    can(i.area, i.act) ||
    ['ver', 'criar', 'editar', 'excluir', 'exportar'].some((a) => can(i.area, a)) ||
    (i.area === 'produtos' && ['ver', 'criar', 'editar', 'excluir', 'exportar'].some((a) => can('estoque', a)));
  const showItem = (i: Item) => i.to !== `${PDV_BASE}/comissao` || isManager || !!pdvRules.rules.seller_report_visible;
  const visible = ITEMS.filter((i) => hasArea(i) && showItem(i));
  const wrapStyle = { paddingTop: 'calc(var(--trial-h, 0px) + var(--notice-h, 0px))' };
  const doSignOut = () => { void signOut(); };

  // Carregando ou sem acesso: tela simples
  if (!hasAccess) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-800 dark:bg-slate-950 dark:text-slate-100" style={wrapStyle}>
        <ForcePasswordChange />
        {loading ? (
          <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" /></div>
        ) : (
          <div className="mx-auto mt-16 max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-800/50">
            <ShieldOff className="mx-auto mb-3 h-8 w-8 text-slate-400" />
            <p className="font-semibold">{error ? 'Não foi possível verificar suas permissões' : 'Sem acesso ao PDV'}</p>
            <p className="mt-1 text-sm text-slate-500">{error ? 'Recarregue a página.' : 'Peça ao administrador da loja para liberar seu acesso.'}</p>
            <button type="button" onClick={doSignOut} className="mt-4 cursor-pointer rounded-lg px-3 py-2 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">Sair</button>
          </div>
        )}
      </div>
    );
  }

  // Mesma barra superior guiada pelas permissoes do usuario (gestor ou vendedor)
  const sellerItems = visible;
  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-50 text-slate-800 dark:bg-slate-950 dark:text-slate-100" style={wrapStyle}>
      <ForcePasswordChange />
      <SellerBar
        online={!!off.online}
        manual={net.manual}
        pending={Number(off.pending) || 0}
        syncing={!!off.syncing}
        expired={!!off.expired}
        lastError={off.lastError ? String(off.lastError) : null}
        canSync={!!off.canSync}
        canInstall={pwa.canInstall}
        items={sellerItems}
        onToggleManual={() => net.setManual(!net.manual)}
        onCheck={() => { void net.check(); }}
        onSync={() => { void off.sync(true); }}
        onInstall={() => { void pwa.install(); }}
        onSignOut={doSignOut}
        showGestor={isManager}
      />
      <main className="flex min-h-0 flex-1 flex-col overflow-auto p-2 sm:p-3"><Outlet /></main>
    </div>
  );
}
export default function PdvLayout() {
  return (
    <GestorAccessProvider>
      <Inner />
    </GestorAccessProvider>
  );
}