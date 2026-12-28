import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { setChannelInherit, sourceName } from '../services/canaisConfig';
import { METHOD_LABEL, METHOD_ORDER, getFinConfig, saveFinConfig } from '../services/financeiro';
import type { FinConfig, FinMethod, FinMethodKey } from '../services/financeiro';

type Props = {
  storeId: string;
  channel: string;
  readOnly: boolean;
  onChanged?: () => void;
};

const chkCls = 'h-[18px] w-[18px] shrink-0 cursor-pointer accent-[color:var(--sll-b-brand)]';

export default function ChannelMethodsPanel({ storeId, channel, readOnly, onChanged }: Props) {
  const [cfg, setCfg] = useState<FinConfig | null>(null);
  const [methods, setMethods] = useState<FinMethod[]>([]);
  const [free, setFree] = useState(1);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setErr(null);
      const c = await getFinConfig(storeId, channel);
      setCfg(c);
      setMethods(c.methods);
      setFree(c.settings.max_interest_free);
    } catch (e) {
      setCfg(null);
      setErr((e as Error).message);
    }
  }, [storeId, channel]);

  useEffect(() => { void load(); }, [load]);

  const patchMethod = (key: FinMethodKey, p: Partial<FinMethod>) =>
    setMethods((prev) => prev.map((m) => (m.method === key ? { ...m, ...p } : m)));

  const personalize = async () => {
    setBusy(true);
    try {
      await setChannelInherit(storeId, channel, null);
      showSuccess('Canal personalizado. Agora ele tem configuração própria.');
      await load();
      onChanged?.();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!cfg) return;
    const max = cfg.settings.max_installments;
    if (!Number.isInteger(free) || free < 0 || free > max) { showError(`Parcelas sem juros: use de 0 a ${max}.`); return; }
    if (methods.some((m) => !(m.discount_pct >= 0 && m.discount_pct <= 100))) { showError('Desconto: use de 0 a 100%.'); return; }
    setBusy(true);
    try {
      await saveFinConfig(storeId, {
        settings: { ...cfg.settings, max_interest_free: free },
        methods,
        fees: cfg.fees,
        gateways: cfg.gateways,
        platform_map: cfg.platform_map,
      }, channel);
      showSuccess('Meios de pagamento do canal salvos.');
      await load();
      onChanged?.();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (err) return <p className="text-xs text-[color:var(--sll-b-tx-400)]">{err}</p>;
  if (!cfg) return <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /></div>;

  const inherits = !!cfg.inherits_from;
  const canEdit = !readOnly && cfg.can_edit && !inherits;
  const creditOn = methods.find((m) => m.method === 'credit')?.enabled !== false;
  const sorted = [...methods].sort((a, b) => METHOD_ORDER.indexOf(a.method) - METHOD_ORDER.indexOf(b.method));

  return (
    <div className="space-y-3 text-sm text-[color:var(--sll-p-text)]">
      {inherits ? (
        <div className="space-y-2 rounded-xl border border-[color:var(--sll-b-card-bd)] px-3 py-2.5">
          <p className="text-xs text-[color:var(--sll-b-tx-400)]">
            Este canal segue <strong>{sourceName(cfg.inherits_from as string)}</strong>. Para ajustar parcelas, descontos ou desativar meios só aqui, personalize o canal (a configuração atual é copiada).
          </p>
          {!readOnly && cfg.can_edit && (
            <button type="button" disabled={busy} onClick={() => void personalize()} className={sllBtnGhost}>
              {busy && <Loader2 size={15} className="animate-spin" />}Personalizar este canal
            </button>
          )}
        </div>
      ) : (
        <p className="text-xs text-black dark:text-white">
          Os meios partem de Configurações › Meios de pagamento. Aqui você ajusta só este canal.
        </p>
      )}

      <div className="divide-y divide-[color:var(--sll-b-card-bd)] rounded-xl border border-[color:var(--sll-b-card-bd)]">
        {sorted.map((m) => (
          <div key={m.method} className="flex items-center justify-between gap-3 px-3 py-2.5">
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" className={chkCls} checked={m.enabled} disabled={!canEdit || busy}
                onChange={(e) => patchMethod(m.method, { enabled: e.target.checked })} />
              <span className={m.enabled ? 'font-semibold' : 'text-[color:var(--sll-b-tx-400)]'}>{METHOD_LABEL[m.method]}</span>
            </label>
            <label className="flex items-center gap-1.5 text-xs text-black dark:text-white">
              Desconto
              <input type="number" min={0} max={100} step={0.5}
                className={sllFieldCls + ' w-20 text-right'}
                disabled={!canEdit || busy || !m.enabled}
                value={m.discount_pct}
                onChange={(e) => patchMethod(m.method, { discount_pct: Number(e.target.value) })} />
              %
            </label>
          </div>
        ))}
      </div>

      {creditOn && (
        <label className="flex items-center justify-between gap-3 rounded-xl border border-[color:var(--sll-b-card-bd)] px-3 py-2.5">
          <span>
            <span className="font-semibold">Parcelas sem juros (cartão de crédito)</span>
            <span className="block text-xs text-[color:var(--sll-b-tx-400)]">Máximo de {cfg.settings.max_installments}x. Acima disso, os juros da operadora de pagamento são repassados.</span>
          </span>
          <input type="number" min={0} max={cfg.settings.max_installments} step={1}
            className={sllFieldCls + ' w-20 text-right'}
            disabled={!canEdit || busy}
            value={free}
            onChange={(e) => setFree(Number(e.target.value))} />
        </label>
      )}

      {canEdit && (
        <div className="flex justify-end">
          <button type="button" disabled={busy} onClick={() => void save()} className={sllBtnPrimary}>
            {busy && <Loader2 size={15} className="animate-spin" />}Salvar meios
          </button>
        </div>
      )}
    </div>
  );
}
