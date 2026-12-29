import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight, CheckCircle2, Download, EyeOff, Link2, Loader2, Pencil, Plus,
  RefreshCw, RotateCcw, Search, Settings2, Trash2, Truck, X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { getChannelsConfig, sourceName } from '../services/canaisConfig';
import type { ChannelRow } from '../services/canaisConfig';
import { listShippingOptions } from '../services/logisticaFrete';
import { SERVICE_COLOR_PRESETS, carrierProps } from '../services/carrierStyle';
import {
  MELHOR_ENVIO_SERVICES, SHIPPING_KINDS, deleteShippingMethod, getShippingCatalog,
  linkShippingAlias, listUnlinkedShipping, saveShippingMethod, unlinkShippingAlias,
} from '../services/fretesCatalogo';
import type {
  ShippingAlias, ShippingCatalog, ShippingKind, ShippingMethodInput, UnlinkedShipping,
} from '../services/fretesCatalogo';
import ChannelLogo from './ChannelLogo';

type Props = { storeId: string; canEdit: boolean };
type SimpleOption = { id: string; label: string };
type MapFilter = 'all' | 'pending' | 'linked';
type Tone = 'brand' | 'success' | 'warning' | 'neutral';
type MapRow = {
  key: string;
  provider: string | null;
  service: string;
  channels: string | null;
  channelKeys: string[];
  pedidos: number;
  alias: ShippingAlias | null;
  unlinked: UnlinkedShipping | null;
};

type ChannelTab = {
  key: string;
  label: string;
  kind?: string;
  total: number;
  pending: number;
};

const OTHER_TAB_KEY = '__outros__';

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)] disabled:cursor-not-allowed';
const iconBtn = 'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-b-tx-400)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-b-tx-200)] disabled:cursor-not-allowed disabled:opacity-50';
const dangerBtn = 'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-b-tx-400)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-danger)] disabled:cursor-not-allowed disabled:opacity-50';
const labelCls = 'mb-1 block text-sm font-medium text-[color:var(--sll-b-tx-200)]';
const tagBase = 'inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold ';
const TONE_CLS: Record<Tone, string> = {
  brand: 'bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]',
  success: 'bg-[color:color-mix(in_srgb,var(--sll-success)_14%,transparent)] text-[color:var(--sll-success)]',
  warning: 'bg-[color:color-mix(in_srgb,var(--sll-warning)_16%,transparent)] text-[color:var(--sll-warning)]',
  neutral: 'border border-[color:var(--sll-b-card-bd)] text-[color:var(--sll-b-tx-400)]',
};

const CHANNEL_LABEL: Record<string, string> = {
  yampi: 'Yampi',
  pdv: 'PDV',
  manual: 'PDV',
  gestor: 'Gestor',
  nuvemshop: 'Nuvemshop',
  shopify: 'Shopify',
  woocommerce: 'WooCommerce',
  tray: 'Tray',
  vtex: 'VTEX',
  bagy: 'Bagy',
  cartpanda: 'CartPanda',
  irroba: 'Irroba',
  lojaintegrada: 'Loja Integrada',
};

const parseChannelKeys = (channels: string | null | undefined, provider: string | null | undefined): string[] => {
  const keys = (channels ?? '')
    .split(',')
    .map((c) => c.trim().toLowerCase())
    .filter(Boolean);
  if (keys.length > 0) return Array.from(new Set(keys));
  const prov = (provider ?? '').trim().toLowerCase();
  if (prov && prov in CHANNEL_LABEL) return [prov];
  return [OTHER_TAB_KEY];
};

const originOf = (r: { provider: string | null; service: string; channels: string | null }): string => {
  const parts = (r.channels ?? '')
    .split(',')
    .map((c) => c.trim().toLowerCase())
    .filter(Boolean)
    .map((c) => CHANNEL_LABEL[c] ?? c.charAt(0).toUpperCase() + c.slice(1));
  if (/^me_/i.test(r.service) || /melhor/i.test(r.provider ?? '')) parts.push('Melhor Envio');
  return parts.length ? Array.from(new Set(parts)).join(' · ') : 'Não identificada';
};

const mapGrid = 'grid grid-cols-[minmax(0,1.4fr)_13rem_minmax(0,1.2fr)_2.5rem] items-center gap-3';
const rowBase = 'rounded-xl border bg-[color:var(--sll-b-bg-100)] px-3 py-2 ';
const pillCls = (on: boolean) =>
  'inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition ' +
  (on
    ? 'bg-[color:var(--sll-b-brand)] text-white'
    : 'border border-[color:var(--sll-b-brand-border)] text-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand-soft)]');

const kindLabel = (k: ShippingKind): string => SHIPPING_KINDS.find((x) => x.value === k)?.label ?? k;
const rawKey = (u: { shipping_provider: string | null; shipping_service: string }): string =>
  `${u.shipping_provider ?? ''}|${u.shipping_service}`;
const rawText = (provider: string | null, service: string): string =>
  provider && provider.trim() ? `${service} (${provider})` : service;

const emptyForm = (): ShippingMethodInput => ({
  id: null,
  name: '',
  carrier: '',
  kind: 'melhor_envio',
  color: '',
  optionId: null,
  integrationProvider: 'melhorenvio',
  integrationServiceId: null,
  integrationServiceName: '',
  trackingUrl: '',
  active: true,
});

function Tag({ tone, children }: { tone: Tone; children: string }) {
  return <span className={tagBase + TONE_CLS[tone]}>{children}</span>;
}

function CarrierTag({ name, carrier, label, color }: { name: string; carrier: string | null; label: string; color?: string | null }) {
  return <span {...carrierProps(name, carrier, color)}>{label}</span>;
}

export default function FretesVinculosCard({ storeId, canEdit }: Props) {
  const [cat, setCat] = useState<ShippingCatalog | null>(null);
  const [channelsCfg, setChannelsCfg] = useState<ChannelRow[]>([]);
  const [unlinked, setUnlinked] = useState<UnlinkedShipping[]>([]);
  const [simple, setSimple] = useState<SimpleOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [dismissedKeys, setDismissedKeys] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(`sll_dismissed_ship_${storeId}`);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch { return []; }
  });
  const [form, setForm] = useState<ShippingMethodInput | null>(null);
  const [manageOpen, setManageOpen] = useState(false);
  const [selectedMethodIds, setSelectedMethodIds] = useState<string[]>([]);
  const [activeChannel, setActiveChannel] = useState<string>('');
  const [filter, setFilter] = useState<MapFilter>('all');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [manual, setManual] = useState<{ provider: string; service: string; methodId: string } | null>(null);

  const dismissPending = (rawK: string) => {
    setDismissedKeys((prev) => {
      const next = Array.from(new Set([...prev, rawK]));
      try { localStorage.setItem(`sll_dismissed_ship_${storeId}`, JSON.stringify(next)); } catch {}
      return next;
    });
    showSuccess('Frete ocultado da lista de pendentes.');
  };

  const restoreDismissed = () => {
    setDismissedKeys([]);
    try { localStorage.removeItem(`sll_dismissed_ship_${storeId}`); } catch {}
    showSuccess('Fretes ocultados restaurados na lista.');
  };

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const [c, u, o, chCfg] = await Promise.all([
        getShippingCatalog(storeId),
        listUnlinkedShipping(storeId).catch(() => [] as UnlinkedShipping[]),
        listShippingOptions(storeId).catch(() => null),
        getChannelsConfig(storeId).catch(() => null),
      ]);
      setCat(c);
      setUnlinked(u);
      setSimple((o?.options ?? []).filter((x) => !!x.id).map((x) => ({ id: x.id as string, label: x.label })));
      setChannelsCfg((chCfg?.channels ?? []).filter((ch) => ch.channel !== 'legado'));
      if (isRefresh) showSuccess('Lista de fretes atualizada.');
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar os fretes.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [storeId]);

  useEffect(() => { void load(); }, [load]);

  const methods = cat?.methods ?? [];
  const methodById = useMemo(() => new Map(methods.map((m) => [m.id, m])), [methods]);

  const visibleUnlinked = useMemo(
    () => unlinked.filter((u) => !dismissedKeys.includes(rawKey(u))),
    [unlinked, dismissedKeys],
  );

  const mapRows = useMemo<MapRow[]>(() => {
    const pend: MapRow[] = visibleUnlinked.map((u) => ({
      key: `u:${rawKey(u)}`,
      provider: u.shipping_provider,
      service: u.shipping_service,
      channels: u.channels ?? null,
      channelKeys: parseChannelKeys(u.channels, u.shipping_provider),
      pedidos: u.pedidos,
      alias: null,
      unlinked: u,
    }));
    const done: MapRow[] = (cat?.aliases ?? []).map((a) => ({
      key: `a:${a.id}`,
      provider: a.raw_provider,
      service: a.raw_service,
      channels: a.channels ?? null,
      channelKeys: parseChannelKeys(a.channels, a.raw_provider),
      pedidos: Number(a.pedidos ?? 0),
      alias: a,
      unlinked: null,
    }));
    return [...pend, ...done];
  }, [visibleUnlinked, cat]);

  const channelTabs = useMemo<ChannelTab[]>(() => {
    const tabsMap = new Map<string, ChannelTab>();

    for (const ch of channelsCfg) {
      const key = ch.channel.toLowerCase();
      tabsMap.set(key, {
        key,
        label: ch.label || CHANNEL_LABEL[key] || sourceName(ch.channel),
        kind: ch.kind,
        total: 0,
        pending: 0,
      });
    }

    for (const r of mapRows) {
      for (const k of r.channelKeys) {
        if (!tabsMap.has(k)) {
          tabsMap.set(k, {
            key: k,
            label:
              k === OTHER_TAB_KEY
                ? 'Outros / Sem origem'
                : CHANNEL_LABEL[k] ?? k.charAt(0).toUpperCase() + k.slice(1),
            kind: k.startsWith('pdv') ? 'physical' : undefined,
            total: 0,
            pending: 0,
          });
        }
        const t = tabsMap.get(k)!;
        t.total += 1;
        if (r.unlinked) t.pending += 1;
      }
    }

    const list = Array.from(tabsMap.values());
    list.sort((a, b) => {
      if (a.key === OTHER_TAB_KEY) return 1;
      if (b.key === OTHER_TAB_KEY) return -1;
      if (a.pending !== b.pending) return b.pending - a.pending;
      return a.label.localeCompare(b.label, 'pt-BR');
    });
    return list;
  }, [channelsCfg, mapRows]);

  useEffect(() => {
    if (channelTabs.length === 0) return;
    if (!activeChannel || !channelTabs.some((t) => t.key === activeChannel)) {
      setActiveChannel(channelTabs[0].key);
    }
  }, [channelTabs, activeChannel]);

  const activeTabObj = channelTabs.find((t) => t.key === activeChannel) ?? null;

  const channelRows = useMemo(
    () => (activeChannel ? mapRows.filter((r) => r.channelKeys.includes(activeChannel)) : mapRows),
    [mapRows, activeChannel],
  );

  const channelPendingCount = channelRows.filter((r) => !!r.unlinked).length;
  const channelLinkedCount = channelRows.length - channelPendingCount;
  const activeMethodsCount = methods.filter((m) => m.active).length;

  const q = search.trim().toLowerCase();
  const shown = channelRows.filter((r) => {
    if (filter === 'pending' && !r.unlinked) return false;
    if (filter === 'linked' && !r.alias) return false;
    if (!q) return true;
    const method = r.alias ? methodById.get(r.alias.method_id) : undefined;
    const hay = [
      r.service,
      r.provider ?? '',
      originOf(r),
      method?.name ?? '',
      method?.carrier ?? '',
      method?.integration_service_name ?? '',
    ].join(' ').toLowerCase();
    return hay.includes(q);
  });

  const editable = canEdit && !!cat?.can_edit;

  const submit = async () => {
    if (!form) return;
    if (!form.name.trim()) { showError('Informe o nome do serviço no Gestor.'); return; }
    setBusy('form');
    try {
      await saveShippingMethod(storeId, {
        ...form,
        name: form.name.trim(),
        carrier: form.carrier.trim(),
        trackingUrl: form.trackingUrl.trim(),
      });
      showSuccess('Serviço de entrega salvo.');
      setForm(null);
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const importMelhorEnvioPresets = async () => {
    setBusy('import-me');
    try {
      const existingNames = new Set(methods.map((m) => m.name.trim().toLowerCase()));
      const toCreate = MELHOR_ENVIO_SERVICES.filter((s) => !existingNames.has(s.name.toLowerCase()));
      if (toCreate.length === 0) {
        showSuccess('Todos os serviços padrão do Melhor Envio já estão cadastrados.');
        return;
      }
      for (const s of toCreate) {
        await saveShippingMethod(storeId, {
          id: null,
          name: s.name,
          carrier: s.carrier,
          kind: 'melhor_envio',
          color: '',
          optionId: null,
          integrationProvider: 'melhorenvio',
          integrationServiceId: s.id,
          integrationServiceName: s.name,
          trackingUrl: '',
          active: true,
        });
      }
      showSuccess(`${toCreate.length} serviço(s) do Melhor Envio importado(s).`);
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const deletableMethods = useMemo(() => methods.filter((m) => m.aliases === 0), [methods]);

  const toggleSelectMethod = (id: string) => {
    setSelectedMethodIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const toggleSelectAllMethods = (checked: boolean) => {
    setSelectedMethodIds(checked ? deletableMethods.map((m) => m.id) : []);
  };

  const removeSelectedMethods = async () => {
    const targets = methods.filter((m) => selectedMethodIds.includes(m.id) && m.aliases === 0);
    if (targets.length === 0) return;
    if (!window.confirm(`Excluir ${targets.length} serviço(s) selecionado(s)?`)) return;
    setBusy('bulk-delete');
    try {
      for (const m of targets) {
        await deleteShippingMethod(m.id);
      }
      setSelectedMethodIds([]);
      showSuccess(`${targets.length} serviço(s) excluído(s).`);
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const remove = async (id: string, name: string, aliases: number) => {
    if (aliases > 0) { showError('Este serviço tem vínculos. Desvincule antes de excluir.'); return; }
    if (!window.confirm(`Excluir o serviço "${name}"?`)) return;
    setBusy(id);
    try {
      await deleteShippingMethod(id);
      setSelectedMethodIds((prev) => prev.filter((x) => x !== id));
      showSuccess('Serviço excluído.');
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const change = async (r: MapRow, methodId: string) => {
    if (!methodId) return;
    if (r.alias && methodId === r.alias.method_id) return;
    setBusy(r.key);
    try {
      await linkShippingAlias(storeId, methodId, r.provider ?? '', r.service);
      showSuccess(r.alias ? 'Vínculo atualizado.' : 'Vínculo criado.');
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const submitManual = async () => {
    if (!manual) return;
    const service = manual.service.trim();
    if (!service) { showError('Informe o nome do frete como ele chega do canal.'); return; }
    if (!manual.methodId) { showError('Escolha o serviço no Gestor.'); return; }
    setBusy('manual');
    try {
      await linkShippingAlias(storeId, manual.methodId, manual.provider.trim(), service);
      showSuccess('Vínculo criado.');
      setManual(null);
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const unlink = async (r: MapRow) => {
    if (!r.alias) return;
    if (!window.confirm(`Desvincular "${rawText(r.provider, r.service)}"?`)) return;
    setBusy(r.key);
    try {
      await unlinkShippingAlias(r.alias.id);
      showSuccess('Vínculo removido.');
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <section className={cardCls}>
        <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /></div>
      </section>
    );
  }

  const needsOption = form?.kind === 'frete_simples' || form?.kind === 'retirada';

  const renderRow = (r: MapRow) => {
    const isPending = !!r.unlinked;
    const method = r.alias ? methodById.get(r.alias.method_id) : undefined;
    const options = methods.filter((m) => m.active || m.id === r.alias?.method_id);
    const working = busy === r.key;
    return (
      <div key={r.key} className={rowBase + (isPending ? 'border-[color:var(--sll-warning)]' : 'border-[color:var(--sll-b-bd-200)]')}>
        <div className={mapGrid}>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-[color:var(--sll-b-tx-100)]" title={rawText(r.provider, r.service)}>
              {rawText(r.provider, r.service)}
            </p>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="sll-caption truncate">Origem: {originOf(r)}</span>
              {r.pedidos > 0 && (
                <span className="rounded-md border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-1.5 py-0.5 text-[10px] font-semibold text-[color:var(--sll-b-tx-400)]">
                  {r.pedidos} {r.pedidos === 1 ? 'pedido' : 'pedidos'}
                </span>
              )}
            </div>
          </div>

          <div>
            {isPending ? (
              <Tag tone="warning">Sem vínculo</Tag>
            ) : method ? (
              <div className="flex flex-col gap-0.5">
                <CarrierTag name={method.name} carrier={method.carrier} label={method.name} color={method.color} />
                {method.integration_provider && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[color:var(--sll-b-tx-400)]">
                    <ArrowRight size={10} />
                    {method.integration_provider === 'melhorenvio' ? 'Melhor Envio' : method.integration_provider}
                    {method.integration_service_name ? ` (${method.integration_service_name})` : ''}
                  </span>
                )}
              </div>
            ) : (
              <Tag tone="neutral">-</Tag>
            )}
          </div>

          <div className="flex items-center gap-2">
            <select
              className={sllFieldCls}
              disabled={!editable || working}
              value={r.alias?.method_id ?? ''}
              aria-label="Serviço no Gestor"
              onChange={(e) => void change(r, e.target.value)}
            >
              {isPending && <option value="">Escolher serviço…</option>}
              {options.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            {working && <Loader2 size={15} className="shrink-0 animate-spin text-[color:var(--sll-b-brand)]" />}
          </div>

          <div className="flex justify-end">
            {r.alias ? (
              <button
                type="button" title="Desvincular" aria-label="Desvincular" disabled={!editable || working}
                className={dangerBtn} onClick={() => void unlink(r)}
              >
                <X size={15} />
              </button>
            ) : r.unlinked && editable ? (
              <button
                type="button" title="Ignorar frete antigo" aria-label="Ignorar frete antigo" disabled={working}
                className={iconBtn} onClick={() => dismissPending(rawKey(r.unlinked!))}
              >
                <EyeOff size={15} />
              </button>
            ) : null}
          </div>
        </div>
      </div>
    );
  };

  return (
    <section className={cardCls}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="sll-card-title">Hub de Serviços &amp; Vínculos (Expedição)</h3>
          <p className="sll-caption mt-1">
            Escolha um canal de venda abaixo para vincular os fretes recebidos a um Serviço do Gestor e definir onde a etiqueta será gerada.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void load(true)}
            className={sllBtnGhost}
            title="Atualizar lista de fretes"
          >
            <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} /> Atualizar
          </button>
          <button type="button" className={sllBtnGhost} onClick={() => setManageOpen(true)}>
            <Settings2 size={16} /> Serviços do Gestor ({methods.length})
          </button>
        </div>
      </div>

      {/* Abas por canal de venda */}
      {channelTabs.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2 border-b border-[color:var(--sll-b-bd-200)] pb-3">
          {channelTabs.map((t) => {
            const on = activeChannel === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => { setActiveChannel(t.key); setFilter('all'); setSearch(''); }}
                className={cn(
                  'inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition',
                  on
                    ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)] shadow-sm'
                    : 'border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] text-[color:var(--sll-b-tx-200)] hover:border-[color:var(--sll-b-brand)]',
                )}
              >
                {t.key !== OTHER_TAB_KEY && (
                  <ChannelLogo channel={t.key} label={t.label} kind={t.kind} size={20} />
                )}
                <span>{t.label}</span>
                {t.pending > 0 ? (
                  <span className="rounded-full bg-[color:var(--sll-warning)] px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                    {t.pending}
                  </span>
                ) : (
                  <span className="rounded-full bg-[color:var(--sll-surface-2)] px-1.5 py-0.5 text-[10px] font-bold leading-none text-[color:var(--sll-b-tx-400)]">
                    {t.total}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Resumo compacto do canal selecionado */}
      <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] px-3 py-2.5">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[color:var(--sll-b-tx-400)]">
            <span>Total no canal</span>
            <Link2 size={13} />
          </div>
          <p className="mt-1 text-lg font-bold text-[color:var(--sll-b-tx-100)]">{channelRows.length}</p>
        </div>
        <div className="rounded-xl border border-[color:var(--sll-warning)]/40 bg-[color:color-mix(in_srgb,var(--sll-warning)_8%,transparent)] px-3 py-2.5">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[color:var(--sll-warning)]">
            <span>Sem vínculo</span>
            <EyeOff size={13} />
          </div>
          <p className="mt-1 text-lg font-bold text-[color:var(--sll-warning)]">{channelPendingCount}</p>
        </div>
        <div className="rounded-xl border border-[color:var(--sll-success)]/40 bg-[color:color-mix(in_srgb,var(--sll-success)_8%,transparent)] px-3 py-2.5">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[color:var(--sll-success)]">
            <span>Vinculados</span>
            <CheckCircle2 size={13} />
          </div>
          <p className="mt-1 text-lg font-bold text-[color:var(--sll-success)]">{loading ? '—' : channelLinkedCount}</p>
        </div>
        <div className="rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] px-3 py-2.5">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[color:var(--sll-b-tx-400)]">
            <span>Serviços ativos</span>
            <Truck size={13} />
          </div>
          <p className="mt-1 text-lg font-bold text-[color:var(--sll-b-tx-100)]">{loading ? '—' : activeMethodsCount}</p>
        </div>
      </div>

      {/* Filtros e busca */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={pillCls(filter === 'all')} onClick={() => setFilter('all')}>Todos ({loading ? '—' : channelRows.length})</button>
          <button type="button" className={pillCls(filter === 'pending')} onClick={() => setFilter('pending')}>Sem vínculo ({loading ? '—' : channelPendingCount})</button>
          <button type="button" className={pillCls(filter === 'linked')} onClick={() => setFilter('linked')}>Vinculados ({loading ? '—' : channelLinkedCount})</button>
        </div>

        <div className="relative min-w-[14rem] flex-1 sm:max-w-xs">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--sll-b-tx-400)]" />
          <input
            className={sllFieldCls + ' !h-8 pl-8 pr-7 text-xs'}
            placeholder="Buscar frete ou serviço..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Limpar busca"
              className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer text-[color:var(--sll-b-tx-400)] hover:text-[color:var(--sll-b-tx-100)]"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {editable && dismissedKeys.length > 0 && (
            <button type="button" className={sllBtnGhost + ' !h-8 text-xs'} onClick={restoreDismissed}>
              <RotateCcw size={13} /> Restaurar ocultos ({dismissedKeys.length})
            </button>
          )}
          {editable && (
            <button
              type="button"
              className={sllBtnGhost + ' !h-8'}
              onClick={() => setManual({
                provider: activeChannel && activeChannel !== OTHER_TAB_KEY ? activeChannel : '',
                service: '',
                methodId: '',
              })}
            >
              <Plus size={15} /> Novo vínculo
            </button>
          )}
        </div>
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[44rem]">
          <div className={mapGrid + ' mb-1 px-3'}>
            <span className="sll-th">Frete recebido ({activeTabObj?.label ?? 'Canal'})</span>
            <span className="sll-th">Serviço &amp; Saída (Expedição)</span>
            <span className="sll-th">Vincular ao serviço</span>
            <span />
          </div>
          <div className="space-y-2">
            {loading ? (
              <p className="sll-body-muted py-4 text-center">Carregando...</p>
            ) : (
              <>{shown.map(renderRow)}</>
            )}
            {!loading && shown.length === 0 && (
              <p className="sll-body-muted py-4 text-center">
                {filter === 'pending'
                  ? `Todos os fretes de ${activeTabObj?.label ?? 'este canal'} estão vinculados.`
                  : `Nenhum frete encontrado para ${activeTabObj?.label ?? 'este canal'}.`}
              </p>
            )}
          </div>
        </div>
      </div>

      {manual && (
        <SllModal
          open
          onOpenChange={(v) => { if (!v && busy !== 'manual') setManual(null); }}
          title="Novo vínculo de frete"
          size="md"
          footer={(
            <>
              <button type="button" disabled={busy === 'manual'} className={sllBtnGhost} onClick={() => setManual(null)}>Cancelar</button>
              <button type="button" disabled={busy === 'manual'} className={sllBtnPrimary} onClick={() => void submitManual()}>
                {busy === 'manual' && <Loader2 size={15} className="animate-spin" />}Criar vínculo
              </button>
            </>
          )}
        >
          <div className="space-y-3">
            <p className="sll-caption">
              Informe o nome exato do frete como chega da plataforma e escolha qual Serviço do Gestor ele representa na Expedição.
            </p>
            <div>
              <label className={labelCls}>Transportadora / provedor no canal (opcional)</label>
              <input
                className={sllFieldCls} placeholder="Ex.: Correios ou Yampi" value={manual.provider}
                onChange={(e) => setManual((m) => (m ? { ...m, provider: e.target.value } : m))}
              />
            </div>
            <div>
              <label className={labelCls}>Nome do frete no canal *</label>
              <input
                className={sllFieldCls} placeholder="Ex.: Frete Promocional" value={manual.service}
                onChange={(e) => setManual((m) => (m ? { ...m, service: e.target.value } : m))}
              />
            </div>
            <div>
              <label className={labelCls}>Serviço no Gestor *</label>
              <select
                className={sllFieldCls} value={manual.methodId}
                onChange={(e) => setManual((m) => (m ? { ...m, methodId: e.target.value } : m))}
              >
                <option value="">Escolher serviço…</option>
                {methods.filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </div>
          </div>
        </SllModal>
      )}

      {manageOpen && (
        <SllModal
          open
          onOpenChange={(v) => { if (!v && !form && busy !== 'bulk-delete') { setManageOpen(false); setSelectedMethodIds([]); } }}
          title="Serviços de Entrega do Gestor"
          size="lg"
          footer={(
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              {editable ? (
                <button
                  type="button"
                  disabled={busy === 'import-me'}
                  onClick={() => void importMelhorEnvioPresets()}
                  className={sllBtnGhost}
                >
                  {busy === 'import-me' ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                  Importar serviços do Melhor Envio
                </button>
              ) : <span />}
              <div className="flex items-center gap-2">
                {editable && (
                  <button type="button" className={sllBtnPrimary} onClick={() => setForm(emptyForm())}>
                    <Plus size={15} /> Novo serviço
                  </button>
                )}
                <button type="button" className={sllBtnGhost} onClick={() => { setManageOpen(false); setSelectedMethodIds([]); }}>Fechar</button>
              </div>
            </div>
          )}
        >
          <div className="space-y-2">
            <p className="sll-caption mb-2">
              Cada serviço padroniza como o pedido aparece na Expedição e define qual integração vai emitir a etiqueta.
            </p>

            {editable && deletableMethods.length > 0 && (
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-3 py-2">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-[color:var(--sll-b-tx-100)]">
                  <input
                    type="checkbox"
                    className={checkCls}
                    disabled={busy === 'bulk-delete'}
                    checked={deletableMethods.length > 0 && selectedMethodIds.length === deletableMethods.length}
                    ref={(el) => {
                      if (el) {
                        el.indeterminate = selectedMethodIds.length > 0 && selectedMethodIds.length < deletableMethods.length;
                      }
                    }}
                    onChange={(e) => toggleSelectAllMethods(e.target.checked)}
                  />
                  Selecionar todos ({deletableMethods.length})
                </label>

                {selectedMethodIds.length > 0 && (
                  <button
                    type="button"
                    disabled={busy === 'bulk-delete'}
                    onClick={() => void removeSelectedMethods()}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[color:var(--sll-danger)] bg-[color:color-mix(in_srgb,var(--sll-danger)_10%,transparent)] px-3 text-xs font-semibold text-[color:var(--sll-danger)] transition hover:bg-[color:color-mix(in_srgb,var(--sll-danger)_18%,transparent)] disabled:opacity-50"
                  >
                    {busy === 'bulk-delete' ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                    Excluir selecionados ({selectedMethodIds.length})
                  </button>
                )}
              </div>
            )}

            {methods.map((m) => {
              const hasLinks = m.aliases > 0;
              const isChecked = selectedMethodIds.includes(m.id);

              return (
                <div
                  key={m.id}
                  className={
                    'grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-3 rounded-xl border px-3 py-2.5 transition ' +
                    (isChecked
                      ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)]/30'
                      : 'border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)]')
                  }
                >
                  <input
                    type="checkbox"
                    className={checkCls}
                    disabled={!editable || hasLinks || busy === 'bulk-delete'}
                    checked={isChecked}
                    title={hasLinks ? 'Desvincule antes de excluir este serviço' : `Selecionar ${m.name}`}
                    aria-label={`Selecionar ${m.name}`}
                    onChange={() => toggleSelectMethod(m.id)}
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[color:var(--sll-b-tx-100)]">{m.name}</p>
                    <p className="sll-caption truncate">
                      {[
                        m.integration_provider
                          ? `Saída: ${m.integration_provider === 'melhorenvio' ? 'Melhor Envio' : m.integration_provider}${m.integration_service_name ? ` · ${m.integration_service_name}` : ''}`
                          : 'Saída: Sem etiqueta automática',
                        m.option_label ? `PDV: ${m.option_label}` : '',
                        `${m.aliases} vínculo(s)`,
                      ].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <CarrierTag name={m.name} carrier={m.carrier} label={m.carrier?.trim() || kindLabel(m.kind)} color={m.color} />
                    <Tag tone={m.active ? 'success' : 'neutral'}>{m.active ? 'Ativo' : 'Inativo'}</Tag>
                  </div>
                  <div className="flex items-center justify-end gap-1">
                    <button
                      type="button" title="Editar" aria-label="Editar" disabled={!editable || busy === 'bulk-delete'} className={iconBtn}
                      onClick={() => setForm({
                        id: m.id,
                        name: m.name,
                        carrier: m.carrier ?? '',
                        kind: m.kind,
                        color: m.color ?? '',
                        optionId: m.shipping_option_id,
                        integrationProvider: m.integration_provider ?? '',
                        integrationServiceId: m.integration_service_id ?? null,
                        integrationServiceName: m.integration_service_name ?? '',
                        trackingUrl: m.tracking_url ?? '',
                        active: m.active,
                      })}
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button" title="Excluir" aria-label="Excluir" disabled={!editable || busy === m.id || busy === 'bulk-delete'} className={dangerBtn}
                      onClick={() => void remove(m.id, m.name, m.aliases)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
            {methods.length === 0 && (
              <p className="sll-body-muted py-4 text-center">
                Nenhum serviço cadastrado. Clique em <strong>Importar serviços do Melhor Envio</strong> para criar os principais automaticamente.
              </p>
            )}
          </div>
        </SllModal>
      )}

      {form && (
        <SllModal
          open
          onOpenChange={(v) => { if (!v && busy !== 'form') setForm(null); }}
          title={form.id ? 'Editar serviço do Gestor' : 'Novo serviço do Gestor'}
          size="md"
          footer={(
            <>
              <button type="button" className={sllBtnGhost} disabled={busy === 'form'} onClick={() => setForm(null)}>Cancelar</button>
              <button type="button" className={sllBtnPrimary} disabled={busy === 'form'} onClick={() => void submit()}>
                {busy === 'form' && <Loader2 size={15} className="animate-spin" />}Salvar serviço
              </button>
            </>
          )}
        >
          <div className="space-y-4">
            <div>
              <label className={labelCls}>Nome do serviço (como aparece na Expedição) *</label>
              <input
                className={sllFieldCls} value={form.name} placeholder="Ex.: Correios PAC ou J&T Express"
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={labelCls}>Tipo</label>
                <select
                  className={sllFieldCls} value={form.kind}
                  onChange={(e) => setForm({ ...form, kind: e.target.value as ShippingKind, optionId: null })}
                >
                  {SHIPPING_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                </select>
              </div>
              <div>
                <label className={labelCls}>Transportadora</label>
                <input
                  className={sllFieldCls} value={form.carrier} placeholder="Ex.: Correios, Jadlog, J&T"
                  onChange={(e) => setForm({ ...form, carrier: e.target.value })}
                />
              </div>
            </div>

            <section className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-100)] p-3.5 space-y-3">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">
                Saída na Expedição (Etiqueta / Integração)
              </h4>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className={labelCls}>Integração de despacho</label>
                  <select
                    className={sllFieldCls}
                    value={form.integrationProvider}
                    onChange={(e) => setForm({
                      ...form,
                      integrationProvider: e.target.value,
                      integrationServiceId: null,
                      integrationServiceName: '',
                    })}
                  >
                    <option value="">Nenhuma (entrega própria / balcão)</option>
                    <option value="melhorenvio">Melhor Envio</option>
                    <option value="marketplace">Etiqueta externa (Marketplace)</option>
                  </select>
                </div>

                {form.integrationProvider === 'melhorenvio' && (
                  <div>
                    <label className={labelCls}>Serviço no Melhor Envio</label>
                    <select
                      className={sllFieldCls}
                      value={form.integrationServiceId ?? ''}
                      onChange={(e) => {
                        const id = e.target.value ? Number(e.target.value) : null;
                        const found = MELHOR_ENVIO_SERVICES.find((s) => s.id === id);
                        setForm({
                          ...form,
                          integrationServiceId: id,
                          integrationServiceName: found?.name ?? '',
                          carrier: form.carrier || found?.carrier || '',
                        });
                      }}
                    >
                      <option value="">Escolher serviço…</option>
                      {MELHOR_ENVIO_SERVICES.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </section>

            {needsOption && (
              <div>
                <label className={labelCls}>Opção de Frete fixo do PDV ligada (opcional)</label>
                <select
                  className={sllFieldCls} value={form.optionId ?? ''}
                  onChange={(e) => setForm({ ...form, optionId: e.target.value || null })}
                >
                  <option value="">Nenhuma</option>
                  {simple.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                </select>
              </div>
            )}

            <section className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-100)] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">
                  Cor da etiqueta (Logística e Expedição)
                </span>
                <CarrierTag
                  name={form.name || 'Exemplo'}
                  carrier={form.carrier || null}
                  label={form.name.trim() || form.carrier.trim() || 'Prévia da etiqueta'}
                  color={form.color}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {SERVICE_COLOR_PRESETS.map((preset) => {
                  const selected = (form.color || '') === preset.hex;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      title={preset.label}
                      onClick={() => setForm({ ...form, color: preset.hex })}
                      className={
                        'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition ' +
                        (selected
                          ? 'border-[color:var(--sll-b-brand)] ring-2 ring-[color:var(--sll-b-brand)]/30'
                          : 'border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)]')
                      }
                    >
                      {preset.hex ? (
                        <span className="h-3.5 w-3.5 rounded-full border border-black/15" style={{ backgroundColor: preset.hex }} />
                      ) : (
                        <span className="h-3.5 w-3.5 rounded-full border border-dashed border-[color:var(--sll-text-muted)]" />
                      )}
                      {preset.hex ? '' : 'Auto'}
                    </button>
                  );
                })}

                <label className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-2.5 text-xs font-medium text-[color:var(--sll-b-tx-200)]">
                  <span>Outra cor</span>
                  <input
                    type="color"
                    value={form.color || '#2563eb'}
                    onChange={(e) => setForm({ ...form, color: e.target.value })}
                    className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
                  />
                </label>
              </div>
            </section>

            <div>
              <label className={labelCls}>URL de rastreio (opcional)</label>
              <input
                className={sllFieldCls} value={form.trackingUrl} placeholder="https://..."
                onChange={(e) => setForm({ ...form, trackingUrl: e.target.value })}
              />
            </div>

            <label className="flex items-center gap-2 text-sm text-[color:var(--sll-b-tx-200)]">
              <input
                type="checkbox" className={checkCls} checked={form.active}
                onChange={(e) => setForm({ ...form, active: e.target.checked })}
              />
              Serviço ativo
            </label>
          </div>
        </SllModal>
      )}
    </section>
  );
}