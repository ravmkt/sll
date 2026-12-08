import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, FileSpreadsheet, Loader2, Plus, Truck } from 'lucide-react';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { brl } from '../services/clientes';
import { getChannelShipping, setChannelShipping } from '../services/canaisConfig';
import type { ChannelShippingData } from '../services/canaisConfig';
import {
  listShippingOptions, listShippingTables, saveShippingOptions,
} from '../services/logisticaFrete';
import type { ShippingTable } from '../services/logisticaFrete';
import { getMelhorEnvioConnection } from '../services/melhorEnvio';
import type { MelhorEnvioConnection } from '../services/melhorEnvio';

const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)] disabled:cursor-not-allowed';

type Props = { storeId: string | null; channel: string; canEdit: boolean };

export default function ChannelShippingCard({ storeId, channel, canEdit }: Props) {
  const [data, setData] = useState<ChannelShippingData | null>(null);
  const [tables, setTables] = useState<ShippingTable[]>([]);
  const [meConn, setMeConn] = useState<MelhorEnvioConnection | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Modal de adicao rapida de frete no canal
  const [addOpen, setAddOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [valueStr, setValueStr] = useState('0,00');
  const [useIntegrationDays, setUseIntegrationDays] = useState(false);
  const [savingNew, setSavingNew] = useState(false);

  const load = useCallback(async () => {
    if (!storeId) return;
    try {
      setErr(null);
      const [chShip, tblRes, meRes] = await Promise.all([
        getChannelShipping(storeId, channel),
        listShippingTables(storeId).catch(() => ({ can_edit: false, tables: [] as ShippingTable[] })),
        getMelhorEnvioConnection(storeId).catch(() => null),
      ]);
      setData(chShip);
      setTables(tblRes.tables.filter((t) => t.active));
      setMeConn(meRes && meRes.status !== 'expired' ? meRes : null);
    } catch (e) {
      setData(null);
      setErr((e as Error).message);
    }
  }, [storeId, channel]);

  useEffect(() => { setData(null); void load(); }, [load]);

  const toggle = async (id: string, enabled: boolean) => {
    if (!storeId || !data) return;
    const prev = data;
    const next = data.options.map((o) => (o.id === id ? { ...o, enabled } : o));
    setData({ ...data, options: next });
    setBusy(true);
    try {
      await setChannelShipping(storeId, channel, next.filter((o) => !o.enabled).map((o) => o.id));
      showSuccess('Fretes do canal salvos.');
    } catch (e) {
      setData(prev);
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const openAddModal = () => {
    setLabel('');
    setValueStr('0,00');
    setUseIntegrationDays(false);
    setAddOpen(true);
  };

  const submitNewFreight = async () => {
    if (!storeId || !data) return;
    const cleanLabel = label.trim();
    if (!cleanLabel) { showError('Informe o nome do frete.'); return; }
    const numVal = Number(valueStr.trim().replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(numVal) || numVal < 0) { showError('Informe um valor válido (use 0 para retirada ou grátis).'); return; }

    setSavingNew(true);
    try {
      const current = await listShippingOptions(storeId);
      const saved = await saveShippingOptions(storeId, [
        ...current.options,
        {
          id: null,
          label: cleanLabel,
          value: Math.round(numVal * 100) / 100,
          active: true,
          kind: 'fixed',
          use_integration_days: useIntegrationDays,
          scope: 'all',
          states: [],
          cep_ranges: [],
          except_states: [],
          except_cep_ranges: [],
        },
      ]);

      const created = saved.options.find((o) => o.label.toLowerCase() === cleanLabel.toLowerCase());
      const disabledIds = data.options.filter((o) => !o.enabled).map((o) => o.id);
      if (created?.id) {
        await setChannelShipping(storeId, channel, disabledIds.filter((id) => id !== created.id));
      }

      showSuccess(`Frete "${cleanLabel}" adicionado ao canal.`);
      setAddOpen(false);
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSavingNew(false);
    }
  };

  if (err) return <p className="text-xs text-[color:var(--sll-b-tx-400)]">{err}</p>;
  if (!data) return <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /></div>;

  const editable = canEdit && data.can_edit;
  const hasAny = data.options.length > 0 || tables.length > 0 || !!meConn;

  return (
    <div className="space-y-3">
      {!hasAny ? (
        <p className="text-sm text-[color:var(--sll-b-tx-400)]">
          Nenhuma opção de frete cadastrada ainda. Clique em <strong>Adicionar frete</strong> abaixo para criar agora.
        </p>
      ) : (
        <div className="space-y-2">
          {data.options.map((o) => (
            <label
              key={o.id}
              className="flex cursor-pointer items-center gap-3 rounded-xl border border-[color:var(--sll-b-card-bd)] px-3 py-2 text-sm"
            >
              <input
                type="checkbox"
                className={checkCls}
                disabled={!editable || busy}
                checked={o.enabled}
                onChange={(e) => void toggle(o.id, e.target.checked)}
              />
              <span className="flex-1 font-semibold text-[color:var(--sll-p-text)]">
                {o.label}
                <span className="ml-2 rounded-full border border-[color:var(--sll-b-card-bd)] px-2 py-0.5 text-[10px] font-bold text-[color:var(--sll-b-tx-400)]">
                  {o.kind === 'pickup' ? 'RETIRADA' : 'FRETE FIXO'}
                </span>
              </span>
              {(o.days_min != null || o.days_max != null) && (
                <span className="text-xs text-[color:var(--sll-b-tx-400)]">
                  {o.days_min != null && o.days_max != null && o.days_min !== o.days_max ? `${o.days_min} a ${o.days_max} dias` : `${o.days_max ?? o.days_min} dia(s)`}
                </span>
              )}
              <span className="font-mono text-[color:var(--sll-p-text)]">{brl(o.value)}</span>
            </label>
          ))}

          {tables.map((t) => (
            <div
              key={t.id}
              className="flex items-center gap-3 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-100)] px-3 py-2 text-sm"
            >
              <FileSpreadsheet size={16} className="shrink-0 text-[color:var(--sll-b-brand)]" />
              <span className="flex-1 font-semibold text-[color:var(--sll-p-text)]">
                {t.name}
                <span className="ml-2 rounded-full bg-[color:var(--sll-b-brand-soft)] px-2 py-0.5 text-[10px] font-bold text-[color:var(--sll-b-brand)]">
                  PLANILHA ({t.rates} faixas)
                </span>
              </span>
              <span className="text-xs font-semibold text-[color:var(--sll-success)]">Ativa</span>
            </div>
          ))}

          {meConn && (
            <div className="flex items-center gap-3 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-100)] px-3 py-2 text-sm">
              <Truck size={16} className="shrink-0 text-[color:var(--sll-b-brand)]" />
              <span className="flex-1 font-semibold text-[color:var(--sll-p-text)]">
                Melhor Envio
                <span className="ml-2 rounded-full bg-[color:var(--sll-b-brand-soft)] px-2 py-0.5 text-[10px] font-bold text-[color:var(--sll-b-brand)]">
                  INTEGRAÇÃO
                </span>
              </span>
              <span className="text-xs font-semibold text-[color:var(--sll-success)]">Conectado</span>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        {editable ? (
          <button type="button" onClick={openAddModal} className={sllBtnGhost}>
            <Plus size={15} /> Adicionar frete
          </button>
        ) : <span />}

        <Link
          to="/dashboard/modules/gestor/logistica"
          className="inline-flex items-center gap-1 text-xs font-semibold text-[color:var(--sll-b-brand)] hover:underline"
        >
          Gerenciar todas as regras em Logística <ExternalLink size={12} />
        </Link>
      </div>

      {addOpen && (
        <SllModal
          open
          onOpenChange={(v) => { if (!v && !savingNew) setAddOpen(false); }}
          title="Adicionar frete ao canal"
          size="md"
          footer={(
            <>
              <button type="button" disabled={savingNew} onClick={() => setAddOpen(false)} className={sllBtnGhost}>
                Cancelar
              </button>
              <button type="button" disabled={savingNew} onClick={() => void submitNewFreight()} className={sllBtnPrimary}>
                {savingNew && <Loader2 size={15} className="animate-spin" />}Salvar e ativar
              </button>
            </>
          )}
        >
          <div className="space-y-4">
            <section className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
              <h3 className="mb-3 text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">
                Novo frete fixo / retirada
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <SllField label="Nome do frete *">
                  <input
                    className={sllFieldCls}
                    placeholder="Ex.: Motoboy local ou Retirada"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                  />
                </SllField>
                <SllField label="Valor fixo (R$) *">
                  <input
                    className={sllFieldCls}
                    inputMode="decimal"
                    placeholder="0,00"
                    value={valueStr}
                    onChange={(e) => setValueStr(e.target.value)}
                  />
                </SllField>
              </div>

              <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-3 text-sm text-[color:var(--sll-b-tx-100)]">
                <input
                  type="checkbox"
                  className={checkCls + ' mt-0.5'}
                  checked={useIntegrationDays}
                  onChange={(e) => setUseIntegrationDays(e.target.checked)}
                />
                <span>
                  <strong className="block font-semibold">Usar prazo de entrega da integração</strong>
                  <span className="sll-caption block">
                    Cobra o valor fixo definido acima, mas puxa o prazo estimado da integração ativa.
                  </span>
                </span>
              </label>
            </section>
          </div>
        </SllModal>
      )}
    </div>
  );
}