import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, FileSpreadsheet, Gift, Loader2, Plus, Trash2, Truck } from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { brl } from '../services/clientes';
import { getChannelShipping, setChannelShipping } from '../services/canaisConfig';
import {
  listFreeShippingRules, listShippingOptions, listShippingTables,
} from '../services/logisticaFrete';
import { getMelhorEnvioConnection } from '../services/melhorEnvio';

const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)] disabled:cursor-not-allowed';

type FreightCategory = 'fixed' | 'pickup' | 'table' | 'free' | 'integration';

type CatalogFreightItem = {
  id: string;
  /** Todos os UUIDs reais que esse item controla no banco (no Frete Gratis agrupado, contem os IDs de todos os estados). */
  memberIds: string[];
  label: string;
  category: FreightCategory;
  badge: string;
  detail: string;
  linked: boolean;
};

type Props = { storeId: string | null; channel: string; canEdit: boolean };

// IDs deterministicos para representar grupos/integracoes na lista de vinculos por canal
const FREE_SHIPPING_GROUP_ID = '00000000-0000-0000-0000-000000000002';
const MELHOR_ENVIO_LINK_ID = '00000000-0000-0000-0000-000000000001';

export default function ChannelShippingCard({ storeId, channel, canEdit }: Props) {
  const [items, setItems] = useState<CatalogFreightItem[] | null>(null);
  const [editable, setEditable] = useState(canEdit);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [draftSelected, setDraftSelected] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    if (!storeId) return;
    try {
      setErr(null);
      const [chShip, optRes, tblRes, freeRes, meRes] = await Promise.all([
        getChannelShipping(storeId, channel),
        listShippingOptions(storeId).catch(() => ({ can_edit: false, options: [] })),
        listShippingTables(storeId).catch(() => ({ can_edit: false, tables: [] })),
        listFreeShippingRules(storeId).catch(() => ({ can_edit: false, rules: [] })),
        getMelhorEnvioConnection(storeId).catch(() => null),
      ]);

      const disabledSet = new Set(
        chShip.options.filter((o) => !o.enabled).map((o) => o.id),
      );

      const list: CatalogFreightItem[] = [];

      // 1. Fretes fixos e retiradas ativos
      for (const o of optRes.options) {
        if (!o.id || !o.active) continue;
        const isPickup = o.kind === 'pickup';
        const daysTxt =
          o.days_min != null || o.days_max != null
            ? o.days_min != null && o.days_max != null && o.days_min !== o.days_max
              ? `${o.days_min} a ${o.days_max} dias`
              : `${o.days_max ?? o.days_min} dia(s)`
            : o.use_integration_days
              ? 'Prazo da integração'
              : null;

        list.push({
          id: o.id,
          memberIds: [o.id],
          label: o.label,
          category: isPickup ? 'pickup' : 'fixed',
          badge: isPickup ? 'RETIRADA' : 'FRETE FIXO',
          detail: [daysTxt, brl(o.value)].filter(Boolean).join(' · '),
          linked: !disabledSet.has(o.id),
        });
      }

      // 2. Fretes por planilha ativos (1 item por tabela/planilha)
      for (const t of tblRes.tables) {
        if (!t.id || !t.active) continue;
        list.push({
          id: t.id,
          memberIds: [t.id],
          label: t.name,
          category: 'table',
          badge: 'PLANILHA',
          detail: `${t.rates} faixa(s)`,
          linked: !disabledSet.has(t.id),
        });
      }

      // 3. Frete Gratis AGRUPADO em um unico item (independente de quantos estados estejam ativos)
      const activeFreeRules = freeRes.rules.filter((r) => r.active && r.id);
      if (activeFreeRules.length > 0) {
        const ruleIds = activeFreeRules.map((r) => r.id as string);
        const isFreeDisabled =
          disabledSet.has(FREE_SHIPPING_GROUP_ID) || ruleIds.every((id) => disabledSet.has(id));
        list.push({
          id: FREE_SHIPPING_GROUP_ID,
          memberIds: [FREE_SHIPPING_GROUP_ID, ...ruleIds],
          label: 'Frete Grátis',
          category: 'free',
          badge: 'FRETE GRÁTIS',
          detail: `${activeFreeRules.length} ${activeFreeRules.length === 1 ? 'estado ativo' : 'estados ativos'}`,
          linked: !isFreeDisabled,
        });
      }

      // 4. Integracao Melhor Envio (1 item agrupado)
      if (meRes && meRes.status !== 'expired') {
        list.push({
          id: MELHOR_ENVIO_LINK_ID,
          memberIds: [MELHOR_ENVIO_LINK_ID],
          label: 'Melhor Envio',
          category: 'integration',
          badge: 'INTEGRAÇÃO',
          detail: 'Correios e transportadoras',
          linked: !disabledSet.has(MELHOR_ENVIO_LINK_ID),
        });
      }

      setItems(list);
      setEditable(canEdit && chShip.can_edit);
    } catch (e) {
      setItems(null);
      setErr((e as Error).message);
    }
  }, [storeId, channel, canEdit]);

  useEffect(() => { setItems(null); void load(); }, [load]);

  const linkedItems = useMemo(() => (items ?? []).filter((i) => i.linked), [items]);

  const openLinkModal = () => {
    if (!items) return;
    setDraftSelected(new Set(items.filter((i) => i.linked).map((i) => i.id)));
    setModalOpen(true);
  };

  const toggleDraft = (id: string, checked: boolean) => {
    setDraftSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const persistSelection = async (selectedIds: Set<string>, successMsg: string) => {
    if (!storeId || !items) return;
    setBusy(true);
    try {
      const disabledIds = items
        .filter((i) => !selectedIds.has(i.id))
        .flatMap((i) => i.memberIds);
      await setChannelShipping(storeId, channel, Array.from(new Set(disabledIds)));
      setItems(items.map((i) => ({ ...i, linked: selectedIds.has(i.id) })));
      showSuccess(successMsg);
      setModalOpen(false);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const unlinkOne = async (id: string) => {
    if (!items) return;
    const next = new Set(linkedItems.filter((i) => i.id !== id).map((i) => i.id));
    await persistSelection(next, 'Frete desvinculado deste canal.');
  };

  if (err) return <p className="text-xs text-[color:var(--sll-b-tx-400)]">{err}</p>;
  if (!items) return <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /></div>;

  const groups: { key: FreightCategory; title: string }[] = [
    { key: 'fixed', title: 'Frete fixo' },
    { key: 'pickup', title: 'Retirada' },
    { key: 'table', title: 'Frete por planilha' },
    { key: 'free', title: 'Frete Grátis' },
    { key: 'integration', title: 'Integrações' },
  ];

  const renderIcon = (cat: FreightCategory) => {
    if (cat === 'table') return <FileSpreadsheet size={15} className="shrink-0 text-[color:var(--sll-b-brand)]" />;
    if (cat === 'free') return <Gift size={15} className="shrink-0 text-[color:var(--sll-b-brand)]" />;
    return <Truck size={15} className="shrink-0 text-[color:var(--sll-b-brand)]" />;
  };

  return (
    <div className="space-y-3">
      {linkedItems.length === 0 ? (
        <p className="text-sm text-[color:var(--sll-b-tx-400)]">
          Nenhum frete vinculado a este canal. Clique em <strong>Adicionar frete</strong> para selecionar os fretes cadastrados em Logística.
        </p>
      ) : (
        <div className="space-y-2">
          {linkedItems.map((item) => (
            <div
              key={item.id}
              className="flex items-center gap-3 rounded-xl border border-[color:var(--sll-b-card-bd)] px-3 py-2 text-sm"
            >
              {renderIcon(item.category)}
              <span className="min-w-0 flex-1 truncate font-semibold text-[color:var(--sll-p-text)]">
                {item.label}
                <span className="ml-2 rounded-full border border-[color:var(--sll-b-card-bd)] px-2 py-0.5 text-[10px] font-bold text-[color:var(--sll-b-tx-400)]">
                  {item.badge}
                </span>
              </span>
              <span className="shrink-0 font-mono text-xs text-[color:var(--sll-b-tx-400)]">{item.detail}</span>
              {editable && (
                <button
                  type="button"
                  title="Desvincular deste canal"
                  disabled={busy}
                  onClick={() => void unlinkOne(item.id)}
                  className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-text-muted)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-danger)]"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        {editable ? (
          <button type="button" disabled={busy} onClick={openLinkModal} className={sllBtnGhost}>
            <Plus size={15} /> Adicionar frete
          </button>
        ) : <span />}

        <Link
          to="/dashboard/modules/gestor/logistica"
          className="inline-flex items-center gap-1 text-xs font-semibold text-[color:var(--sll-b-brand)] hover:underline"
        >
          Cadastrar fretes em Logística <ExternalLink size={12} />
        </Link>
      </div>

      {modalOpen && (
        <SllModal
          open
          onOpenChange={(v) => { if (!v && !busy) setModalOpen(false); }}
          title="Vincular fretes ao canal"
          size="md"
          footer={(
            <>
              <button type="button" disabled={busy} onClick={() => setModalOpen(false)} className={sllBtnGhost}>
                Cancelar
              </button>
              <button aria-disabled={busy || draftSelected.size === 0}
                type="button"
                disabled={busy || draftSelected.size === 0}
                onClick={() => void persistSelection(draftSelected, 'Fretes vinculados ao canal salvos.')}
                className={sllBtnPrimary}
              >
                {busy && <Loader2 size={15} className="animate-spin" />}Salvar vínculos
              </button>
            </>
          )}
        >
          <div className="space-y-4">
            <p className="sll-caption">
              Selecione abaixo quais fretes cadastrados em <strong>Configurações &gt; Logística</strong> ficarão disponíveis neste canal.
            </p>

            {items.length === 0 ? (
              <div className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 text-center text-sm text-[color:var(--sll-text-muted)]">
                Nenhum frete ativo cadastrado em Logística ainda.{' '}
                <Link to="/dashboard/modules/gestor/logistica" className="font-semibold text-[color:var(--sll-b-brand)] hover:underline">
                  Ir para Logística
                </Link>
              </div>
            ) : (
              groups.map((g) => {
                const groupItems = items.filter((i) => i.category === g.key);
                if (groupItems.length === 0) return null;
                return (
                  <section
                    key={g.key}
                    className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm"
                  >
                    <h3 className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">
                      {g.title}
                    </h3>
                    <div className="space-y-2">
                      {groupItems.map((it) => (
                        <label
                          key={it.id}
                          className="flex cursor-pointer items-center gap-3 rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] px-3 py-2.5 text-sm transition hover:border-[color:var(--sll-b-brand)]"
                        >
                          <input
                            type="checkbox"
                            className={checkCls}
                            checked={draftSelected.has(it.id)}
                            onChange={(e) => toggleDraft(it.id, e.target.checked)}
                          />
                          <span className="min-w-0 flex-1 truncate font-semibold text-[color:var(--sll-b-tx-100)]">
                            {it.label}
                          </span>
                          <span className="shrink-0 font-mono text-xs text-[color:var(--sll-text-muted)]">
                            {it.detail}
                          </span>
                        </label>
                      ))}
                    </div>
                  </section>
                );
              })
            )}
          </div>
        </SllModal>
      )}
    </div>
  );
}