import { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { expiryError, getFinConfig, getPaymentExpiry, saveFinConfig, savePaymentExpiry } from '../services/financeiro';
import type { FinConfig, FinPayload, PayExpiry } from '../services/financeiro';
import { PIX_TYPES, normalizePix, pixInfoError } from '../services/pixKey';
import GatewayLogo from './GatewayLogo';

type Unit = 'min' | 'h' | 'd';
const MULT: Record<Unit, number> = { min: 1, h: 60, d: 1440 };
const UNIT_LABEL: Record<Unit, string> = { min: 'Minutos', h: 'Horas', d: 'Dias' };

function pickUnit(m: number): Unit {
  if (m > 0 && m % 1440 === 0) return 'd';
  if (m > 0 && m % 60 === 0) return 'h';
  return 'min';
}

type Props = {
  open: boolean;
  storeId: string | null;
  /** Canal-base do Financeiro (o mesmo usado em getFinConfig). */
  channel: string;
  onClose: () => void;
  onSaved?: () => void;
};

export default function PixConfigModal({ open, storeId, channel, onClose, onSaved }: Props) {
  const [cfg, setCfg] = useState<FinConfig | null>(null);
  const [pay, setPay] = useState<PayExpiry | null>(null);
  const [type, setType] = useState<string>('cpf');
  const [key, setKey] = useState('');
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [amount, setAmount] = useState('10');
  const [unit, setUnit] = useState<Unit>('min');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !storeId) return;
    let alive = true;
    setCfg(null); setPay(null); setErr(null);
    void (async () => {
      try {
        const [c, p] = await Promise.all([getFinConfig(storeId, channel), getPaymentExpiry(storeId, channel)]);
        if (!alive) return;
        const u = pickUnit(p.pix_min);
        setCfg(c); setPay(p);
        setType(c.settings.pix_key_type ?? 'cpf');
        setKey(c.settings.pix_key ?? '');
        setName(c.settings.pix_receiver_name ?? '');
        setCity(c.settings.pix_city ?? '');
        setUnit(u);
        setAmount(String(p.pix_min / MULT[u]));
      } catch (e) {
        if (alive) setErr((e as Error).message);
      }
    })();
    return () => { alive = false; };
  }, [open, storeId, channel]);

  useEffect(() => {
    if (!open) return;
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  const keyEditable = !!cfg?.can_edit && !busy;
  const expEditable = !!pay?.can_edit && !busy;
  const canSave = keyEditable || expEditable;

  const save = async () => {
    if (!storeId || !cfg || !pay) return;
    const info = pixInfoError({ type, key, name, city });
    if (info) { showError(info); return; }
    const n = Number(amount.replace(',', '.'));
    const minutes = Math.round(n * MULT[unit]);
    if (!Number.isFinite(n) || n <= 0) { showError('Informe a validade do Pix.'); return; }
    const nextPay: PayExpiry = { ...pay, pix_min: minutes };
    const expErr = expiryError(nextPay);
    if (expErr) { showError(expErr); return; }

    setBusy(true);
    try {
      if (cfg.can_edit) {
        const norm = key.trim() ? normalizePix(type, key) : null;
        const payload: FinPayload = {
          settings: {
            ...cfg.settings,
            pix_key_type: norm ? type : null,
            pix_key: norm,
            pix_receiver_name: name.trim() || null,
            pix_city: city.trim() || null,
          },
          methods: cfg.methods,
          fees: cfg.fees,
          gateways: cfg.gateways,
          platform_map: cfg.platform_map,
        };
        await saveFinConfig(storeId, payload, channel);
      }
      if (pay.can_edit && minutes !== pay.pix_min) await savePaymentExpiry(storeId, channel, nextPay);
      showSuccess('Pix salvo.');
      onSaved?.();
      onClose();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'color-mix(in srgb, var(--sll-p-text) 45%, transparent)' }}
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}
    >
      <div className="w-full max-w-xl rounded-2xl border border-[color:var(--sll-tbl-border)] bg-[color:var(--sll-tbl-bg)] p-5 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-[color:var(--sll-p-text)]"><GatewayLogo bare provider="pix" name="Pix" size={32} /></h3>
            <p className="mt-0.5 text-xs text-[color:var(--sll-b-tx-400)]">
              Chave geral da loja e validade da cobrança Pix por chave.
            </p>
          </div>
          <button
            type="button"
            aria-label="Fechar"
            disabled={busy}
            onClick={onClose}
            className="cursor-pointer rounded-lg p-1 text-[color:var(--sll-b-tx-400)] hover:text-[color:var(--sll-p-text)]"
          >
            <X size={18} />
          </button>
        </div>

        {err && <p className="text-sm text-[color:var(--sll-b-tx-400)]">{err}</p>}
        {!err && (!cfg || !pay) && (
          <div className="flex justify-center py-8">
            <Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" />
          </div>
        )}

        {cfg && pay && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <SllField label="Tipo da chave">
                <select className={sllFieldCls + ' cursor-pointer'} disabled={!keyEditable} value={type} onChange={(e) => setType(e.target.value)}>
                  {PIX_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </SllField>
              <SllField label="Chave Pix">
                <input className={sllFieldCls} disabled={!keyEditable} value={key} placeholder="Digite a chave" onChange={(e) => setKey(e.target.value)} />
              </SllField>
              <SllField label="Nome do recebedor (máx. 25)">
                <input className={sllFieldCls} maxLength={25} disabled={!keyEditable} value={name} onChange={(e) => setName(e.target.value)} />
              </SllField>
              <SllField label="Cidade (máx. 15)">
                <input className={sllFieldCls} maxLength={15} disabled={!keyEditable} value={city} onChange={(e) => setCity(e.target.value)} />
              </SllField>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <SllField label="Validade do Pix">
                <input className={sllFieldCls} inputMode="decimal" disabled={!expEditable} value={amount} onChange={(e) => setAmount(e.target.value)} />
              </SllField>
              <SllField label="Unidade">
                <select className={sllFieldCls + ' cursor-pointer'} disabled={!expEditable} value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
                  {(Object.keys(UNIT_LABEL) as Unit[]).map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}
                </select>
              </SllField>
              <SllField label="Equivale a">
                <input
                  className={sllFieldCls}
                  disabled
                  value={`${Math.round(Number(amount.replace(',', '.')) * MULT[unit]) || 0} min`}
                  readOnly
                />
              </SllField>
            </div>
            <p className="text-xs text-[color:var(--sll-b-tx-400)]">
              Vale para o Pix manual: o cliente paga direto na sua chave, pelo QR Code gerado no PDV. Prazo de 5 minutos a 30 dias. O Pix cobrado por um gateway (como o Asaas) segue a validade configurada no card do próprio gateway.
            </p>

            {canSave && (
              <div className="flex justify-end">
                <button type="button" className={sllBtnPrimary} disabled={busy} onClick={() => void save()}>
                  {busy && <Loader2 size={15} className="animate-spin" />}Salvar
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}