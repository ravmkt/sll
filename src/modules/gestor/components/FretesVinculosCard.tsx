import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { listShippingOptions } from '../services/logisticaFrete';
import {
  SHIPPING_KINDS, deleteShippingMethod, getShippingCatalog, linkShippingAlias,
  listUnlinkedShipping, saveShippingMethod, unlinkShippingAlias,
} from '../services/fretesCatalogo';
import type {
  ShippingCatalog, ShippingKind, ShippingMethodInput, UnlinkedShipping,
} from '../services/fretesCatalogo';

type Props = { storeId: string; canEdit: boolean };
type SimpleOption = { id: string; label: string };

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)] disabled:cursor-not-allowed';
const overlayCls = 'fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4';
const panelCls = 'w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-6 shadow-xl';
const iconBtn = 'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-b-tx-400)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-b-tx-200)] disabled:cursor-not-allowed disabled:opacity-50';
const dangerBtn = 'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-b-tx-400)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-danger)] disabled:cursor-not-allowed disabled:opacity-50';
const badgeOn = 'inline-flex whitespace-nowrap rounded-full bg-[color:var(--sll-b-brand-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-b-brand)]';
const badgeOff = 'inline-flex whitespace-nowrap rounded-full border border-[color:var(--sll-b-card-bd)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-b-tx-400)]';
const labelCls = 'mb-1 block text-sm font-medium text-[color:var(--sll-b-tx-200)]';

const kindLabel = (k: ShippingKind): string => SHIPPING_KINDS.find((x) => x.value === k)?.label ?? k;
const rawKey = (u: { shipping_provider: string | null; shipping_service: string }): string =>
  `${u.shipping_provider ?? ''}|${u.shipping_service}`;
const rawText = (provider: string | null, service: string): string =>
  provider && provider.trim() ? `${service} (${provider})` : service;

const emptyForm = (): ShippingMethodInput => ({
  id: null, name: '', carrier: '', kind: 'transportadora', optionId: null, trackingUrl: '', active: true,
});

export default function FretesVinculosCard({ storeId, canEdit }: Props) {
  const [cat, setCat] = useState<ShippingCatalog | null>(null);
  const [unlinked, setUnlinked] = useState<UnlinkedShipping[]>([]);
  const [simple, setSimple] = useState<SimpleOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<ShippingMethodInput | null>(null);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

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

  const methodName = useMemo(() => {
    const m = new Map<string, string>();
    (cat?.methods ?? []).forEach((x) => m.set(x.id, x.name));
    return m;
  }, [cat]);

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

  const link = async (u: UnlinkedShipping) => {
    const key = rawKey(u);
    const mid = pick[key];
    if (!mid) { showError('Escolha o frete cadastrado para vincular.'); return; }
    setBusy(key);
    try {
      await linkShippingAlias(storeId, mid, u.shipping_provider ?? '', u.shipping_service);
      showSuccess('Vínculo criado.');
      setPick((p) => { const n = { ...p }; delete n[key]; return n; });
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const unlink = async (id: string, text: string) => {
    if (!window.confirm(`Desvincular "${text}"? Os pedidos voltam a exibir o texto original.`)) return;
    setBusy(id);
    try {
      await unlinkShippingAlias(id);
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

  const methods = cat?.methods ?? [];
  const aliases = cat?.aliases ?? [];
  const needsOption = form?.kind === 'frete_simples' || form?.kind === 'retirada';

  return (
    <section className={cardCls}>
      <h3 className="sll-card-title">Fretes e vínculos</h3>
      <p className="sll-caption mb-4 mt-1">
        Catálogo de fretes da loja. Os textos que chegam nos pedidos (Yampi, PDV, etc.) são vinculados a um frete
        daqui e passam a aparecer com o nome padronizado na Expedição, inclusive nos pedidos antigos.
      </p>

      <div className="mb-2 flex items-center justify-between">
        <h4 className="text-sm font-semibold text-[color:var(--sll-b-tx-100)]">Fretes cadastrados</h4>
        {editable && (
          <button type="button" className={sllBtnGhost} onClick={() => setForm(emptyForm())}>
            <Plus size={15} /> Novo frete
          </button>
        )}
      </div>

      <div className="space-y-2">
        {methods.map((m) => (
          <div key={m.id} className="grid grid-cols-[minmax(0,1fr)_9rem_6rem_5rem_5rem] items-center gap-2 rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] px-3 py-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-[color:var(--sll-b-tx-100)]">{m.name}</p>
              <p className="sll-caption truncate">
                {m.carrier && m.carrier !== m.name ? m.carrier : ''}
                {m.option_label ? ` · Frete simples: ${m.option_label}` : ''}
              </p>
            </div>
            <span className="text-sm text-[color:var(--sll-b-tx-200)]">{kindLabel(m.kind)}</span>
            <span className="text-sm text-[color:var(--sll-b-tx-200)]">{m.aliases} vínculo(s)</span>
            <span className={m.active ? badgeOn : badgeOff}>{m.active ? 'Ativo' : 'Inativo'}</span>
            <div className="flex items-center justify-end gap-1">
              <button
                type="button" title="Editar" disabled={!editable} className={iconBtn}
                onClick={() => setForm({
                  id: m.id, name: m.name, carrier: m.carrier ?? '', kind: m.kind,
                  optionId: m.shipping_option_id, trackingUrl: m.tracking_url ?? '', active: m.active,
                })}
              >
                <Pencil size={15} />
              </button>
              <button
                type="button" title="Excluir" disabled={!editable || busy === m.id} className={dangerBtn}
                onClick={() => void remove(m.id, m.name, m.aliases)}
              >
                <Trash2 size={15} />
              </button>
            </div>
          </div>
        ))}
        {methods.length === 0 && <p className="sll-body-muted">Nenhum frete cadastrado.</p>}
      </div>

      <h4 className="mb-2 mt-6 text-sm font-semibold text-[color:var(--sll-b-tx-100)]">
        Sem vínculo ({unlinked.length})
      </h4>
      <p className="sll-caption mb-2">Textos de frete encontrados nos pedidos que ainda não pertencem a nenhum frete cadastrado.</p>
      <div className="space-y-2">
        {unlinked.map((u) => {
          const key = rawKey(u);
          return (
            <div key={key} className="grid grid-cols-[minmax(0,1fr)_5rem_14rem_5.5rem] items-center gap-2 rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] px-3 py-2">
              <p className="truncate text-sm font-medium text-[color:var(--sll-b-tx-100)]">{rawText(u.shipping_provider, u.shipping_service)}</p>
              <span className="text-sm text-[color:var(--sll-b-tx-200)]">{u.pedidos} ped.</span>
              <select
                className={sllFieldCls} disabled={!editable} value={pick[key] ?? ''} aria-label="Frete cadastrado"
                onChange={(e) => setPick((p) => ({ ...p, [key]: e.target.value }))}
              >
                <option value="">Vincular a…</option>
                {methods.filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <button
                type="button" disabled={!editable || !pick[key] || busy === key}
                className={sllBtnPrimary} onClick={() => void link(u)}
              >
                {busy === key && <Loader2 size={14} className="animate-spin" />}Vincular
              </button>
            </div>
          );
        })}
        {unlinked.length === 0 && <p className="sll-body-muted">Todos os fretes dos pedidos estão vinculados.</p>}
      </div>

      <details className="mt-6">
        <summary className="cursor-pointer text-sm font-semibold text-[color:var(--sll-b-tx-100)]">
          Vínculos existentes ({aliases.length})
        </summary>
        <div className="mt-2 space-y-2">
          {aliases.map((a) => {
            const text = rawText(a.raw_provider, a.raw_service);
            return (
              <div key={a.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5rem_2.5rem] items-center gap-2 rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] px-3 py-2">
                <p className="truncate text-sm text-[color:var(--sll-b-tx-100)]">{text}</p>
                <p className="truncate text-sm text-[color:var(--sll-b-tx-200)]">{methodName.get(a.method_id) ?? '-'}</p>
                <span className="sll-caption">{a.source}</span>
                <button
                  type="button" title="Desvincular" disabled={!editable || busy === a.id}
                  className={dangerBtn} onClick={() => void unlink(a.id, text)}
                >
                  <X size={15} />
                </button>
              </div>
            );
          })}
          {aliases.length === 0 && <p className="sll-body-muted">Nenhum vínculo criado.</p>}
        </div>
      </details>

      {form && (
        <div className={overlayCls} onClick={(e) => { if (e.target === e.currentTarget && busy !== 'form') setForm(null); }}>
          <div className={panelCls}>
            <div className="mb-5 flex items-center justify-between border-b border-[color:var(--sll-b-bd-200)] pb-3">
              <h3 className="text-lg font-semibold text-[color:var(--sll-b-tx-100)]">
                {form.id ? 'Editar frete' : 'Novo frete'}
              </h3>
              <button type="button" className={iconBtn} onClick={() => setForm(null)}><X size={18} /></button>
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