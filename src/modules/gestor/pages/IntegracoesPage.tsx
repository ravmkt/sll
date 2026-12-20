import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Activity, CheckCircle2, CreditCard, Globe, Loader2, MessageCircle,
  Plus, QrCode, Settings2, ShoppingBag, Smartphone, Store, Trash2, Truck,
} from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import {
  channelName, createChannel, getChannelsConfig, saveChannel, sourceName,
} from '../services/canaisConfig';
import type { ChannelRow, ChannelsConfig } from '../services/canaisConfig';
import { createPhysicalStore } from '../services/canaisVenda';
import AddChannelModal from '../components/AddChannelModal';
import type { AddChannelPayload } from '../components/AddChannelModal';
import ChannelLogo from '../components/ChannelLogo';
import ChannelInstallModal from '../components/ChannelInstallModal';
import DeleteChannelModal from '../components/DeleteChannelModal';
import MeiosPagamentoPage from './MeiosPagamentoPage';
import { useGestorAccess } from '../hooks/useGestorAccess';

import MelhorEnvioCard from '../components/MelhorEnvioCard';
import { SocialIntegrationsCard } from '@/components/integracao/SocialIntegrationsCard';

type CategoriaTab = 'plataformas' | 'marketplaces' | 'gateways' | 'logistica' | 'whatsapp' | 'redes';
type InstallInfo = { required: boolean; installed: boolean; method: string | null };

const MARKETPLACE_KEYS = new Set(['mercadolivre', 'mercado_livre', 'shopee', 'tiktok', 'amazon', 'magalu', 'shein']);

const MARKETPLACE_CATALOG: { key: string; label: string }[] = [
  { key: 'mercadolivre', label: 'Mercado Livre' },
  { key: 'shopee', label: 'Shopee' },
  { key: 'amazon', label: 'Amazon' },
  { key: 'tiktok', label: 'TikTok Shop' },
  { key: 'magalu', label: 'Magalu' },
  { key: 'shein', label: 'Shein' },
];

type WaProviderKey = 'qrcode' | 'evolution' | 'zapi' | 'meta';

const WHATSAPP_PROVIDERS: { key: WaProviderKey; label: string; subtitle: string; badge: string }[] = [
  {
    key: 'qrcode',
    label: 'QR Code',
    subtitle: 'Conecte o WhatsApp Web da loja escaneando o QR Code.',
    badge: 'Rápido',
  },
  {
    key: 'evolution',
    label: 'Evolution API',
    subtitle: 'Integração via instância própria da Evolution API.',
    badge: 'API',
  },
  {
    key: 'zapi',
    label: 'Z-API',
    subtitle: 'Conexão gerenciada via instância e token da Z-API.',
    badge: 'API',
  },
  {
    key: 'meta',
    label: 'API Oficial da Meta',
    subtitle: 'WhatsApp Business Cloud API oficial da Meta.',
    badge: 'Oficial',
  },
];

const PLATFORM_CATALOG: { key: string; label: string; native?: boolean }[] = [
  { key: 'yampi', label: 'Yampi', native: true },
  { key: 'nuvemshop', label: 'Nuvemshop', native: true },
  { key: 'shopify', label: 'Shopify' },
  { key: 'woocommerce', label: 'WooCommerce' },
  { key: 'tray', label: 'Tray' },
  { key: 'vtex', label: 'VTEX' },
  { key: 'bagy', label: 'Bagy' },
  { key: 'cartpanda', label: 'CartPanda' },
  { key: 'irroba', label: 'Irroba' },
  { key: 'lojaintegrada', label: 'Loja Integrada' },
];

const isMarketplaceChannel = (c: ChannelRow) =>
  c.kind === 'marketplace' || MARKETPLACE_KEYS.has(c.channel.toLowerCase());

const isPlatformChannel = (c: ChannelRow) =>
  c.channel !== 'legado' && c.kind !== 'physical' && !c.channel.startsWith('pdv') && !isMarketplaceChannel(c);

const channelTitle = (c: ChannelRow) =>
  c.is_fin_base ? (c.label || channelName(c.channel)) : (c.label || sourceName(c.channel));

const cardCls = 'flex h-full flex-col justify-between gap-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-5 shadow-sm';
const okChip = 'inline-flex items-center gap-1.5 rounded-full border border-[color:var(--sll-success)] bg-[color:color-mix(in_srgb,var(--sll-success)_10%,transparent)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-success)]';
const mutedChip = 'inline-flex items-center gap-1.5 rounded-full border border-[color:var(--sll-border)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-text-muted)]';
const warnChip = 'inline-flex items-center gap-1.5 rounded-full border border-[color:var(--sll-warning)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-warning)]';

export default function IntegracoesPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const { can } = useGestorAccess();
  const canEdit = can('configuracoes', 'editar');

  const [params, setParams] = useSearchParams();
  const rawTab = params.get('categoria') as CategoriaTab | null;
  const activeTab: CategoriaTab =
    rawTab && ['plataformas', 'marketplaces', 'gateways', 'logistica', 'whatsapp', 'redes'].includes(rawTab)
      ? rawTab
      : 'plataformas';

  const setTab = (tab: CategoriaTab) => {
    setParams(tab === 'plataformas' ? {} : { categoria: tab }, { replace: true });
  };

  const [cfg, setCfg] = useState<ChannelsConfig | null>(null);
  const [inst, setInst] = useState<Record<string, InstallInfo>>({});
  const [loadingChannels, setLoadingChannels] = useState(true);
  const [busyChannel, setBusyChannel] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [installFor, setInstallFor] = useState<string | null>(null);
  const [deleteFor, setDeleteFor] = useState<string | null>(null);

  const [waProvider, setWaProvider] = useState<WaProviderKey>('qrcode');
  const [waNumber, setWaNumber] = useState('');
  const [waToken, setWaToken] = useState('');
  const [waInstanceUrl, setWaInstanceUrl] = useState('');
  const [waNotifyOrders, setWaNotifyOrders] = useState(true);
  const [waSaving, setWaSaving] = useState(false);
  const [waConnected, setWaConnected] = useState(false);

  const loadChannels = useCallback(async () => {
    if (!storeId) {
      setLoadingChannels(false);
      return;
    }
    try {
      try {
        const { data: st } = await (supabase as any).rpc('gestor_channels_sync', { p_store: storeId });
        setInst((st ?? {}) as Record<string, InstallInfo>);
      } catch {
        /* sem status de instalacao */
      }
      const c = await getChannelsConfig(storeId);
      setCfg(c);
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar integrações.');
    } finally {
      setLoadingChannels(false);
    }
  }, [storeId]);

  useEffect(() => {
    if (!lojaLoading) void loadChannels();
  }, [lojaLoading, loadChannels]);

  useEffect(() => {
    if (!storeId) return;
    try {
      const raw = localStorage.getItem(`sll_gestor_whatsapp_${storeId}`);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed.provider) setWaProvider(parsed.provider);
      if (parsed.number) setWaNumber(parsed.number);
      if (parsed.token) setWaToken(parsed.token);
      if (parsed.instanceUrl) setWaInstanceUrl(parsed.instanceUrl);
      if (typeof parsed.notifyOrders === 'boolean') setWaNotifyOrders(parsed.notifyOrders);
      setWaConnected(Boolean(parsed.connected));
    } catch {
      /* ignora */
    }
  }, [storeId]);

  const platforms = useMemo(
    () => (cfg?.channels ?? []).filter(isPlatformChannel),
    [cfg],
  );

  const marketplaces = useMemo(
    () => (cfg?.channels ?? []).filter((c) => c.channel !== 'legado' && isMarketplaceChannel(c)),
    [cfg],
  );

  const toggleChannel = async (ch: ChannelRow) => {
    if (!storeId || !cfg?.can_edit) return;
    const info = inst[ch.channel];
    if (info?.required && !info.installed && !ch.active) {
      setInstallFor(ch.channel);
      return;
    }
    setBusyChannel(ch.channel);
    try {
      await saveChannel(storeId, ch.channel, !ch.active, ch.warehouse_id);
      showSuccess(`${channelTitle(ch)} ${!ch.active ? 'ativado' : 'desativado'}.`);
      await loadChannels();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusyChannel(null);
    }
  };

  const handleAddChannel = async (p: AddChannelPayload) => {
    if (!storeId) return;
    if (p.kind === 'physical') {
      await createPhysicalStore(storeId, p.label, p.inherit, p.warehouseId);
    } else {
      await createChannel(storeId, p.key ?? '', p.kind, p.label, p.warehouseId, p.inherit);
    }
    showSuccess(`${p.label} adicionado.`);
    await loadChannels();
  };

  const handleSaveWhatsApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storeId) return;
    if (waProvider !== 'qrcode' && (!waNumber.trim() || !waToken.trim())) {
      showError('Informe o número do WhatsApp e o token/chave de integração.');
      return;
    }
    if (waProvider === 'qrcode' && !waNumber.trim()) {
      showError('Informe o número do WhatsApp da loja.');
      return;
    }
    setWaSaving(true);
    try {
      localStorage.setItem(
        `sll_gestor_whatsapp_${storeId}`,
        JSON.stringify({
          provider: waProvider,
          number: waNumber.trim(),
          token: waToken.trim(),
          instanceUrl: waInstanceUrl.trim(),
          notifyOrders: waNotifyOrders,
          connected: true,
          updatedAt: new Date().toISOString(),
        }),
      );
      setWaConnected(true);
      showSuccess('Configuração do WhatsApp salva com sucesso.');
    } finally {
      setWaSaving(false);
    }
  };

  const tabs: { key: CategoriaTab; label: string; icon: typeof Globe; count?: number }[] = [
    { key: 'plataformas', label: 'Plataformas', icon: Globe, count: platforms.length },
    { key: 'marketplaces', label: 'Marketplaces', icon: ShoppingBag, count: marketplaces.length },
    { key: 'gateways', label: 'Gateways de Pagamento', icon: CreditCard },
    { key: 'logistica', label: 'Logística', icon: Truck },
    { key: 'whatsapp', label: 'WhatsApp', icon: MessageCircle },
    { key: 'redes', label: 'Redes Sociais', icon: Smartphone },
  ];

  const renderChannelCard = (ch: ChannelRow, categoryLabel: string) => {
    const info = inst[ch.channel];
    const whName = cfg?.warehouses.find((w) => w.id === ch.warehouse_id)?.name ?? 'Depósito padrão';
    const busy = busyChannel === ch.channel;

    return (
      <div key={ch.channel} className={cardCls}>
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <ChannelLogo channel={ch.channel} label={channelTitle(ch)} kind={ch.kind} size={36} />
              <div>
                <h3 className="text-sm font-bold text-[color:var(--sll-p-text)]">{channelTitle(ch)}</h3>
                <p className="text-xs text-[color:var(--sll-text-muted)]">{categoryLabel}</p>
              </div>
            </div>
            {ch.active ? (
              <span className={okChip}><CheckCircle2 size={12} /> Ativo</span>
            ) : info?.required && !info.installed ? (
              <span className={warnChip}>Pendente</span>
            ) : (
              <span className={mutedChip}>Inativo</span>
            )}
          </div>

          <div className="rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface-2)] px-3 py-2 text-xs text-[color:var(--sll-text-muted)]">
            Depósito vinculado: <strong className="text-[color:var(--sll-text)]">{whName}</strong>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[color:var(--sll-border)] pt-3">
          <Link
            to={`/dashboard/modules/gestor/canais?canal=${encodeURIComponent(ch.channel)}`}
            className={sllBtnPrimary + ' flex-1 justify-center'}
          >
            <Settings2 size={14} /> Configurar
          </Link>

          {info?.required && cfg?.can_edit && (
            <button
              type="button"
              onClick={() => setInstallFor(ch.channel)}
              title="Saúde da conexão"
              className={sllBtnGhost + ' !px-2.5'}
            >
              <Activity size={15} />
            </button>
          )}

          {cfg?.can_edit && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void toggleChannel(ch)}
              className={sllBtnGhost}
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : ch.active ? 'Desativar' : 'Ativar'}
            </button>
          )}

          {cfg?.can_edit && ch.channel !== 'pdv' && (
            <button
              type="button"
              onClick={() => setDeleteFor(ch.channel)}
              title="Excluir integração"
              className={sllBtnGhost + ' !px-2.5 !text-[color:var(--sll-danger)]'}
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <SllPageHeader
        title="Integrações"
        subtitle="Gerencie em um só lugar suas plataformas de e-commerce, marketplaces, gateways de pagamento, logística, WhatsApp e redes sociais."
        actions={
          (activeTab === 'plataformas' || activeTab === 'marketplaces') && cfg?.can_edit ? (
            <button type="button" onClick={() => setAddOpen(true)} className={sllBtnPrimary}>
              <Plus size={15} /> Adicionar {activeTab === 'marketplaces' ? 'marketplace' : 'plataforma'}
            </button>
          ) : undefined
        }
      />

      {/* Navegação por categorias */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => {
          const Icon = t.icon;
          const on = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={cn(
                'inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all',
                on
                  ? 'bg-[color:var(--sll-b-brand)] text-[color:var(--sll-on-primary)] shadow-sm'
                  : 'border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] text-[color:var(--sll-text-muted)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-text)]',
              )}
            >
              <Icon size={16} />
              <span>{t.label}</span>
              {typeof t.count === 'number' && (
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-[11px] font-bold',
                    on
                      ? 'bg-white/20 text-[color:var(--sll-on-primary)]'
                      : 'bg-[color:var(--sll-surface-2)] text-[color:var(--sll-text-muted)]',
                  )}
                >
                  {t.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* CATEGORIA 1: PLATAFORMAS */}
      {activeTab === 'plataformas' && (
        loadingChannels || lojaLoading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" />
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {PLATFORM_CATALOG.map((item) => {
              const ch = platforms.find((c) => c.channel.toLowerCase() === item.key);
              const info = ch ? inst[ch.channel] : undefined;
              const whName = ch
                ? (cfg?.warehouses.find((w) => w.id === ch.warehouse_id)?.name ?? 'Depósito padrão')
                : null;
              const busy = ch ? busyChannel === ch.channel : false;

              return (
                <div
                  key={item.key}
                  role="button"
                  tabIndex={0}
                  onClick={() => setInstallFor(ch?.channel ?? item.key)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setInstallFor(ch?.channel ?? item.key);
                    }
                  }}
                  className={cn(cardCls, 'cursor-pointer transition hover:border-[color:var(--sll-b-brand)]')}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <ChannelLogo channel={item.key} label={ch ? channelTitle(ch) : item.label} kind={ch?.kind} size={36} />
                        <div>
                          <h3 className="text-sm font-bold text-[color:var(--sll-p-text)]">
                            {ch ? channelTitle(ch) : item.label}
                          </h3>
                          <p className="text-xs text-[color:var(--sll-text-muted)]">
                            {item.native ? 'Integração nativa' : 'Integração via GTM'}
                          </p>
                        </div>
                      </div>
                      {ch?.active ? (
                        <span className={okChip}><CheckCircle2 size={12} /> Ativo</span>
                      ) : info?.required && !info.installed ? (
                        <span className={warnChip}>Pendente</span>
                      ) : (
                        <span className={mutedChip}>{ch ? 'Inativo' : (item.native ? 'Nativa' : 'Via GTM')}</span>
                      )}
                    </div>

                    <div className="rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface-2)] px-3 py-2 text-xs text-[color:var(--sll-text-muted)]">
                      {whName ? (
                        <>Depósito vinculado: <strong className="text-[color:var(--sll-text)]">{whName}</strong></>
                      ) : item.native ? (
                        <>Clique para conectar sua conta <strong>{item.label}</strong> diretamente.</>
                      ) : (
                        <>Clique para abrir as instruções de instalação no <strong>Google Tag Manager</strong>.</>
                      )}
                    </div>
                  </div>

                  {ch ? (
                    <div
                      className="flex flex-wrap items-center gap-2 border-t border-[color:var(--sll-border)] pt-3"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Link
                        to={`/dashboard/modules/gestor/canais?canal=${encodeURIComponent(ch.channel)}`}
                        className={sllBtnPrimary + ' flex-1 justify-center'}
                      >
                        <Settings2 size={14} /> Configurar
                      </Link>

                      {info?.required && cfg?.can_edit && (
                        <button
                          type="button"
                          onClick={() => setInstallFor(ch.channel)}
                          title="Saúde da conexão"
                          className={sllBtnGhost + ' !px-2.5'}
                        >
                          <Activity size={15} />
                        </button>
                      )}

                      {cfg?.can_edit && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void toggleChannel(ch)}
                          className={sllBtnGhost}
                        >
                          {busy ? <Loader2 size={14} className="animate-spin" /> : ch.active ? 'Desativar' : 'Ativar'}
                        </button>
                      )}

                      {cfg?.can_edit && ch.channel !== 'pdv' && (
                        <button
                          type="button"
                          onClick={() => setDeleteFor(ch.channel)}
                          title="Excluir integração"
                          className={sllBtnGhost + ' !px-2.5 !text-[color:var(--sll-danger)]'}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center border-t border-[color:var(--sll-border)] pt-3">
                      <span className={sllBtnPrimary + ' w-full justify-center'}>
                        {item.native ? `Conectar ${item.label}` : 'Integrar via GTM'}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}

            {platforms
              .filter((ch) => !PLATFORM_CATALOG.some((p) => p.key === ch.channel.toLowerCase()))
              .map((ch) => renderChannelCard(ch, 'Plataforma de E-commerce'))}
          </div>
        )
      )}

      {/* CATEGORIA 2: MARKETPLACES */}
      {activeTab === 'marketplaces' && (
        loadingChannels || lojaLoading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" />
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {MARKETPLACE_CATALOG.map((item) => (
              <div
                key={item.key}
                className={cn(cardCls, 'cursor-not-allowed opacity-70 grayscale select-none')}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <ChannelLogo channel={item.key} label={item.label} size={36} className="grayscale" />
                      <div>
                        <h3 className="text-sm font-bold text-[color:var(--sll-p-text)]">{item.label}</h3>
                        <p className="text-xs text-[color:var(--sll-text-muted)]">Marketplace</p>
                      </div>
                    </div>
                    <span className={mutedChip}>Em breve</span>
                  </div>

                  <div className="rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface-2)] px-3 py-2 text-xs text-[color:var(--sll-text-muted)]">
                    Integração com <strong>{item.label}</strong> em desenvolvimento.
                  </div>
                </div>

                <div className="flex items-center border-t border-[color:var(--sll-border)] pt-3">
                  <span className={sllBtnGhost + ' w-full justify-center pointer-events-none'}>
                    Em breve
                  </span>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {/* CATEGORIA 3: GATEWAYS DE PAGAMENTO (Meios de Pagamento unificados) */}
      {activeTab === 'gateways' && (
        <div className="[&>div>div:first-child]:hidden">
          <MeiosPagamentoPage />
        </div>
      )}

            {/* CATEGORIA 4: LOGÍSTICA */}
      {activeTab === 'logistica' && (
        storeId ? (
          <MelhorEnvioCard storeId={storeId} canEdit={canEdit} />
        ) : (
          <div className="flex justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" />
          </div>
        )
      )}

      {/* CATEGORIA 4: CONEXÃO COM WHATSAPP */}
      {/* CATEGORIA 6: REDES SOCIAIS */}
      {activeTab === 'redes' && (
        <div className="space-y-4">
          {storeId && <SocialIntegrationsCard storeId={storeId} variant="hub" />}
        </div>
      )}

      {activeTab === 'whatsapp' && (
        <section className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-6 shadow-sm">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--sll-border)] pb-4">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]">
                <MessageCircle size={20} />
              </span>
              <div>
                <h2 className="text-base font-bold text-[color:var(--sll-p-text)]">Conexão com WhatsApp</h2>
                <p className="text-xs text-[color:var(--sll-text-muted)]">
                  Configure o provedor de envio para mensagens de pedido, rastreio e atendimento ao cliente (respeitando o consentimento LGPD).
                </p>
              </div>
            </div>
            {waConnected ? (
              <span className={okChip}><CheckCircle2 size={12} /> Configurado</span>
            ) : (
              <span className={mutedChip}>Não conectado</span>
            )}
          </div>

          <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {WHATSAPP_PROVIDERS.map((prov) => {
              const selected = waProvider === prov.key;
              return (
                <button
                  key={prov.key}
                  type="button"
                  onClick={() => setWaProvider(prov.key)}
                  className={cn(
                    'flex cursor-pointer flex-col justify-between gap-3 rounded-2xl border p-4 text-left transition',
                    selected
                      ? 'border-2 border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] shadow-sm'
                      : 'border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] hover:border-[color:var(--sll-b-brand)]',
                  )}
                >
                  <div className="flex w-full items-start justify-between gap-2">
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/80 text-[color:var(--sll-b-brand)] shadow-sm dark:bg-slate-800">
                      {prov.key === 'qrcode' ? <QrCode size={18} /> : <Smartphone size={18} />}
                    </span>
                    <span className={selected ? okChip : mutedChip}>
                      {selected ? 'Selecionado' : prov.badge}
                    </span>
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[color:var(--sll-p-text)]">{prov.label}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-[color:var(--sll-text-muted)]">{prov.subtitle}</p>
                  </div>
                </button>
              );
            })}
          </div>

          <form onSubmit={handleSaveWhatsApp} className="grid gap-4 border-t border-[color:var(--sll-border)] pt-5 sm:grid-cols-2">
            {waProvider === 'qrcode' ? (
              <div className="sm:col-span-2 flex flex-col items-center gap-4 rounded-2xl border border-dashed border-[color:var(--sll-border)] bg-[color:var(--sll-surface-2)] p-6 text-center sm:flex-row sm:text-left">
                <div className="flex h-32 w-32 shrink-0 items-center justify-center rounded-xl border border-[color:var(--sll-border)] bg-white p-3 shadow-sm">
                  <QrCode className="h-24 w-24 text-slate-800" />
                </div>
                <div className="flex-1 space-y-2">
                  <h3 className="text-sm font-bold text-[color:var(--sll-p-text)]">Conectar via QR Code</h3>
                  <p className="text-xs text-[color:var(--sll-text-muted)]">
                    Informe o número do WhatsApp da loja abaixo e clique em <strong>Salvar conexão WhatsApp</strong> para vincular a sessão. Assim que o servidor de pareamento estiver ativo, o código será exibido aqui para leitura no celular (WhatsApp › Aparelhos conectados).
                  </p>
                </div>
              </div>
            ) : null}

            <div className={waProvider === 'qrcode' ? 'sm:col-span-2' : ''}>
              <label className="sll-label">Número conectado (com DDI + DDD)</label>
              <input
                type="text"
                disabled={!canEdit}
                placeholder="Ex.: 5545999999999"
                value={waNumber}
                onChange={(e) => setWaNumber(e.target.value)}
                className="h-10 w-full rounded-xl border border-[color:var(--sll-b-input-border)] bg-[color:var(--sll-b-input-bg)] px-3 text-sm text-[color:var(--sll-b-input-text)] outline-none focus:border-[color:var(--sll-b-brand)]"
              />
            </div>

            {waProvider !== 'qrcode' && (
              <>
                <div>
                  <label className="sll-label">URL da Instância / Endpoint (opcional para Meta)</label>
                  <input
                    type="url"
                    disabled={!canEdit}
                    placeholder="https://api.seuprovedor.com.br/instance/..."
                    value={waInstanceUrl}
                    onChange={(e) => setWaInstanceUrl(e.target.value)}
                    className="h-10 w-full rounded-xl border border-[color:var(--sll-b-input-border)] bg-[color:var(--sll-b-input-bg)] px-3 text-sm text-[color:var(--sll-b-input-text)] outline-none focus:border-[color:var(--sll-b-brand)]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="sll-label">Token / Chave de API *</label>
                  <input
                    type="password"
                    autoComplete="off"
                    disabled={!canEdit}
                    placeholder="Cole o token de acesso do provedor"
                    value={waToken}
                    onChange={(e) => setWaToken(e.target.value)}
                    className="h-10 w-full rounded-xl border border-[color:var(--sll-b-input-border)] bg-[color:var(--sll-b-input-bg)] px-3 text-sm text-[color:var(--sll-b-input-text)] outline-none focus:border-[color:var(--sll-b-brand)]"
                  />
                </div>
              </>
            )}

            <div className="sm:col-span-2">
              <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm font-medium text-[color:var(--sll-text)]">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={waNotifyOrders}
                  onChange={(e) => setWaNotifyOrders(e.target.checked)}
                  className="h-4 w-4 rounded accent-[color:var(--sll-b-brand)]"
                />
                <span>Disparar atualizações automáticas de status do pedido e código de rastreio via WhatsApp</span>
              </label>
            </div>

            {canEdit && (
              <div className="sm:col-span-2 flex justify-end pt-2">
                <button type="submit" disabled={waSaving} className={sllBtnPrimary}>
                  {waSaving && <Loader2 size={15} className="animate-spin" />}
                  Salvar conexão WhatsApp
                </button>
              </div>
            )}
          </form>
        </section>
      )}

      {addOpen && cfg && (
        <AddChannelModal
          channels={cfg.channels}
          warehouses={cfg.warehouses}
          onSubmit={handleAddChannel}
          onClose={() => setAddOpen(false)}
          onInstall={(k) => setInstallFor(k)}
        />
      )}

      {installFor && storeId && cfg && (
        <ChannelInstallModal
          storeId={storeId}
          channel={installFor}
          label={(() => {
            const c = cfg.channels.find((x) => x.channel === installFor);
            if (c) return channelTitle(c);
            return PLATFORM_CATALOG.find((x) => x.key === installFor)?.label ?? installFor;
          })()}
          onChanged={loadChannels}
          canEdit={cfg.can_edit}
          onClose={() => setInstallFor(null)}
        />
      )}

      {deleteFor && storeId && cfg && (
        <DeleteChannelModal
          storeId={storeId}
          channel={deleteFor}
          label={(() => {
            const c = cfg.channels.find((x) => x.channel === deleteFor);
            return c ? channelTitle(c) : deleteFor;
          })()}
          onDeleted={loadChannels}
          onClose={() => setDeleteFor(null)}
        />
      )}
    </div>
  );
}
