import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Pencil, Plus, Settings2, Trash2, X } from 'lucide-react';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { listShippingOptions } from '../services/logisticaFrete';
import { carrierProps } from '../services/carrierStyle';
import {
  SHIPPING_KINDS, deleteShippingMethod, getShippingCatalog, linkShippingAlias,
  listUnlinkedShipping, saveShippingMethod, unlinkShippingAlias,
} from '../services/fretesCatalogo';
import type {
  ShippingAlias, ShippingCatalog, ShippingKind, ShippingMethodInput, UnlinkedShipping,
} from '../services/fretesCatalogo';

type Props = { storeId: string; canEdit: boolean };
type SimpleOption = { id: string; label: string };
type MapFilter = 'all' | 'pending' | 'linked';
type Tone = 'brand' | 'success' | 'warning' | 'neutral';
type MapRow = {
  key: string;
  provider: string | null;
  service: string;
  channels: string | null;
  pedidos: number;
  alias: ShippingAlias | null;
  unlinked: UnlinkedShipping | null;
};

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)] disabled:cursor-not-allowed';
const overlayCls = 'fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4';
const panelCls = 'w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-6 shadow-xl';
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
  yampi: 'Yampi', pdv: 'PDV (Gestor)', manual: 'Gestor', gestor: 'Gestor',
};
// Origem = canal dos pedidos (orders.channel) + integracao Melhor Envio (servicos ME_*).
const originOf = (r: { provider: string | null; service: string; channels: string | null }): string => {
  const parts = (r.channels ?? '').split(',').map((c) => c.trim().toLowerCase()).filter(Boolean)
    .map((c) => CHANNEL_LABEL[c] ?? c.charAt(0).toUpperCase() + c.slice(1));
  if (/^me_/i.test(r.service) || /melhor/i.test(r.provider ?? '')) parts.push('Melhor Envio');
  return parts.length ? Array.from(new Set(parts)).join(' \u00b7 ') : 'N\u00e3o identificada';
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
  id: null, name: '', carrier: '', kind: 'transportadora', optionId: null, trackingUrl: '', active: true,
});

function Tag({ tone, children }: { tone: Tone; children: string }) {
  return <span className={tagBase + TONE_CLS[tone]}>{children}</span>;
}

function CarrierTag({ name, carrier, label }: { name: string; carrier: string | null; label: string }) {
  return <span {...carrierProps(name, carrier)}>{label}</span>;
}

export default function FretesVinculosCard({ storeId, canEdit }: Props) {
  const [cat, setCat] = useState<ShippingCatalog | null>(null);
  const [unlinked, setUnlinked] = useState<UnlinkedShipping[]>([]);
  const [simple, setSimple] = useState<SimpleOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<ShippingMethodInput | null>(null);
  const [manageOpen, setManageOpen] = useState(false);
  const [filter, setFilter] = useState<MapFilter>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const [manual, setManual] = useState<{ provider: string; service: string; methodId: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const [c, u, o] = await Promise.all([
        getShippingCatalog(storeId),
        listUnlinkedShipping(storeId).catch(() => [] as UnlinkedShipping[]),
        listShippingOptions(storeId).catch(() => null),
      ]);
      setCat(c);
      setUnlinked(u);
      setSimple((o?.options ?? []).filter((x) => !!x.id).map((x) => ({ id: x.id as string, label: x.label })));
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar os fretes.');
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => { void load(); }, [load]);

  const methods = cat?.methods ?? [];
  const methodById = useMemo(() => new Map(methods.map((m) => [m.id, m])), [methods]);

  // Sem vinculo primeiro; depois os vinculados.
  const mapRows = useMemo<MapRow[]>(() => {
    const pend: MapRow[] = unlinked.map((u) => ({
      key: `u:${rawKey(u)}`, provider: u.shipping_provider, service: u.shipping_service,
      channels: u.channels ?? null, pedidos: u.pedidos, alias: null, unlinked: u,
    }));
    const done: MapRow[] = (cat?.aliases ?? []).map((a) => ({
      key: `a:${a.id}`, provider: a.raw_provider, service: a.raw_service,
      channels: a.channels ?? null, pedidos: Number(a.pedidos ?? 0), alias: a, unlinked: null,
    }));
    return [...pend, ...done];
  }, [unlinked, cat]);

  const shown = mapRows.filter((r) => filter === 'all' || (filter === 'pending' ? !!r.unlinked : !!r.alias));
  const editable = canEdit && !!cat?.can_edit;

  const submit = async () => {
    if (!form) return;
    if (!form.name.trim()) { showError('Informe o nome do frete.'); return; }
    setBusy('form');
    try {
      await saveShippingMethod(storeId, { ...form, name: form.name.trim(), carrier: form.carrier.trim(), trackingUrl: form.trackingUrl.trim() });
      showSuccess('Frete salvo.');
      setForm(null);
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const remove = async (id: string, name: string, aliases: number) => {
    if (aliases > 0) { showError('Este frete tem vínculos. Desvincule antes de excluir (ou apenas desative).'); return; }
    if (!window.confirm(`Excluir o frete "${name}"?`)) return;
    setBusy(id);
    try {
      await deleteShippingMethod(id);
      showSuccess('Frete excluído.');
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  // Escolher no seletor ja grava: cria o vinculo (sem vinculo) ou troca o frete (vinculado).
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
    if (!manual.methodId) { showError('Escolha o frete no Gestor.'); return; }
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
    if (!window.confirm(`Desvincular "${rawText(r.provider, r.service)}"? Os pedidos voltam a exibir o texto original.`)) return;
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
            <p className="sll-caption truncate">
              Origem: {originOf(r)}
            </p>
          </div>

          <div>
            {isPending
              ? <Tag tone="warning">Sem vínculo</Tag>
              : method ? <CarrierTag name={method.name} carrier={method.carrier} label={method.name} /> : <Tag tone="neutral">-</Tag>}
          </div>

          <div className="flex items-center gap-2">
            <select
              className={sllFieldCls}
              disabled={!editable || working}
              value={r.alias?.method_id ?? ''}
              aria-label="Frete no Gestor"
              onChange={(e) => void change(r, e.target.value)}
            >
              {isPending && <option value="">Escolher frete…</option>}
              {options.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            {working && <Loader2 size={15} className="shrink-0 animate-spin text-[color:var(--sll-b-brand)]" />}
          </div>

          <div className="flex justify-end">
            {r.alias && (
              <button
                type="button" title="Desvincular" aria-label="Desvincular" disabled={!editable || working}
                className={dangerBtn} onClick={() => void unlink(r)}
              >
                <X size={15} />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <section className={cardCls}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="sll-card-title">Fretes e vínculos</h3>
          <p className="sll-caption mt-1">
            Cada linha liga o frete que chega do canal (Yampi, PDV, etc.) a um frete do Gestor. Ao escolher no seletor, o vínculo é salvo na hora e
            o nome padronizado aparece na Expedição, inclusive nos pedidos antigos.
          </p>
        </div>
        <button type="button" className={sllBtnGhost} onClick={() => setManageOpen(true)}>
          <Settings2 size={16} /> Gerenciar fretes ({methods.length})
        </button>
      </div>

      <div className="mb-3 flex gap-1.5">
        <button type="button" className={pillCls(filter === 'all')} onClick={() => setFilter('all')}>Todos ({mapRows.length})</button>
        <button type="button" className={pillCls(filter === 'pending')} onClick={() => setFilter('pending')}>Sem vínculo ({unlinked.length})</button>
        <button type="button" className={pillCls(filter === 'linked')} onClick={() => setFilter('linked')}>Vinculados ({mapRows.length - unlinked.length})</button>
        {editable && (
          <button type="button" className={sllBtnGhost + ' ml-auto'} onClick={() => setManual({ provider: '', service: '', methodId: '' })}>
            <Plus size={15} /> Novo vínculo
          </button>
        )}
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[44rem]">
          <div className={mapGrid + ' mb-1 px-3'}>
            <span className="sll-th">Frete do canal</span>
            <span className="sll-th">Tratar como</span>
            <span className="sll-th">Frete no Gestor</span>
            <span />
          </div>
          <div className="space-y-2">
            {shown.map(renderRow)}
            {shown.length === 0 && (
              <p className="sll-body-muted">
                {filter === 'pending' ? 'Todos os fretes dos pedidos estão vinculados.' : 'Nenhum frete encontrado nos pedidos.'}
              </p>
            )}
          </div>
        </div>
      </div>

      {manual && (
        <div className={overlayCls} onClick={(e) => { if (e.target === e.currentTarget && busy !== 'manual') setManual(null); }}>
          <div className={panelCls}>
            <div className="mb-4 flex items-center justify-between gap-2 border-b border-[color:var(--sll-b-bd-200)] pb-3">
              <h3 className="text-lg font-semibold text-[color:var(--sll-b-tx-100)]">Novo vínculo de frete</h3>
              <button type="button" aria-label="Fechar" className={iconBtn} onClick={() => setManual(null)}><X size={18} /></button>
            </div>
            <p className="sll-caption mb-3">
              Cadastre antes da primeira venda: informe o frete como ele chega do canal e escolha qual frete do Gestor ele representa.
            </p>
            <div className="space-y-3">
              <div>
                <label className={labelCls}>Transportadora / provedor no canal (opcional)</label>
                <input
                  className={sllFieldCls} placeholder="Ex.: JT" value={manual.provider}
                  onChange={(e) => setManual((m) => (m ? { ...m, provider: e.target.value } : m))}
                />
              </div>
              <div>
                <label className={labelCls}>Nome do frete no canal</label>
                <input
                  className={sllFieldCls} placeholder="Ex.: Frete promocional" value={manual.service}
                  onChange={(e) => setManual((m) => (m ? { ...m, service: e.target.value } : m))}
                />
              </div>
              <div>
                <label className={labelCls}>Frete no Gestor</label>
                <select
                  className={sllFieldCls} value={manual.methodId}
                  onChange={(e) => setManual((m) => (m ? { ...m, methodId: e.target.value } : m))}
                >
                  <option value="">Escolher frete…</option>
                  {methods.filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={busy === 'manual'} className={sllBtnGhost} onClick={() => setManual(null)}>Cancelar</button>
              <button type="button" disabled={busy === 'manual'} className={sllBtnPrimary} onClick={() => void submitManual()}>
                {busy === 'manual' && <Loader2 size={15} className="animate-spin" />}Criar vínculo
              </button>
            </div>
          </div>
        </div>
      )}

      {manageOpen && (
        <div className={overlayCls} onClick={(e) => { if (e.target === e.currentTarget && !form) setManageOpen(false); }}>
          <div className={panelCls + ' max-w-2xl'}>
            <div className="mb-4 flex items-center justify-between gap-2 border-b border-[color:var(--sll-b-bd-200)] pb-3">
              <h3 className="text-lg font-semibold text-[color:var(--sll-b-tx-100)]">Fretes cadastrados</h3>
              <div className="flex items-center gap-2">
                {editable && (
                  <button type="button" className={sllBtnGhost} onClick={() => setForm(emptyForm())}>
                    <Plus size={15} /> Novo frete
                  </button>
                )}
                <button type="button" aria-label="Fechar" className={iconBtn} onClick={() => setManageOpen(false)}><X size={18} /></button>
              </div>
            </div>

            <div className="space-y-2">
              {methods.map((m) => (
                <div key={m.id} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[color:var(--sll-b-tx-100)]">{m.name}</p>
                    <p className="sll-caption truncate">
                      {[
                        m.carrier && m.carrier !== m.name ? m.carrier : '',
                        m.option_label ? `Frete simples: ${m.option_label}` : '',
                        `${m.aliases} vínculo(s)`,
                      ].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <CarrierTag name={m.name} carrier={m.carrier} label={kindLabel(m.kind)} />
                    <Tag tone={m.active ? 'success' : 'neutral'}>{m.active ? 'Ativo' : 'Inativo'}</Tag>
                  </div>
                  <div className="flex items-center justify-end gap-1">
                    <button
                      type="button" title="Editar" aria-label="Editar" disabled={!editable} className={iconBtn}
                      onClick={() => setForm({
                        id: m.id, name: m.name, carrier: m.carrier ?? '', kind: m.kind,
                        optionId: m.shipping_option_id, trackingUrl: m.tracking_url ?? '', active: m.active,
                      })}
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button" title="Excluir" aria-label="Excluir" disabled={!editable || busy === m.id} className={dangerBtn}
                      onClick={() => void remove(m.id, m.name, m.aliases)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}
              {methods.length === 0 && <p className="sll-body-muted">Nenhum frete cadastrado.</p>}
            </div>
          </div>
        </div>
      )}

      {form && (
        <div className={overlayCls} onClick={(e) => { if (e.target === e.currentTarget && busy !== 'form') setForm(null); }}>
          <div className={panelCls}>
            <div className="mb-5 flex items-center justify-between border-b border-[color:var(--sll-b-bd-200)] pb-3">
              <h3 className="text-lg font-semibold text-[color:var(--sll-b-tx-100)]">
                {form.id ? 'Editar frete' : 'Novo frete'}
              </h3>
              <button type="button" aria-label="Fechar" className={iconBtn} onClick={() => setForm(null)}><X size={18} /></button>
            </div>

            <div className="space-y-4">
              <div>
                <label className={labelCls}>Nome (como aparece na Expedição)</label>
                <input
                  className={sllFieldCls} value={form.name} placeholder="Ex.: J&T Express"
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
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
                <label className={labelCls}>Transportadora (opcional)</label>
                <input
                  className={sllFieldCls} value={form.carrier} placeholder="Se vazio, usa o nome do frete"
                  onChange={(e) => setForm({ ...form, carrier: e.target.value })}
                />
              </div>
              {needsOption && (
                <div>
                  <label className={labelCls}>Opção de Frete simples ligada (opcional)</label>
                  <select
                    className={sllFieldCls} value={form.optionId ?? ''}
                    onChange={(e) => setForm({ ...form, optionId: e.target.value || null })}
                  >
                    <option value="">Nenhuma</option>
                    {simple.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </select>
                </div>
              )}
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
                Frete ativo
              </label>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button type="button" className={sllBtnGhost} disabled={busy === 'form'} onClick={() => setForm(null)}>Cancelar</button>
              <button type="button" className={sllBtnPrimary} disabled={busy === 'form'} onClick={() => void submit()}>
                {busy === 'form' && <Loader2 size={15} className="animate-spin" />}Salvar frete
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}