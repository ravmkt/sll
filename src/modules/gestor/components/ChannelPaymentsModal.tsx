import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import { getChannelPix, setChannelPix } from '../services/canaisConfig';
import type { ChannelPixData, PixInfo } from '../services/canaisConfig';
import { getFinConfig, getPaymentExpiry, savePaymentExpiry } from '../services/financeiro';
import type { PayExpiry } from '../services/financeiro';

type Tab = 'meios' | 'pix';
type Option = 'gateway' | 'own';

const GW_LABEL: Record<string, string> = { asaas: 'Asaas', pagarme: 'Pagar.me' };
const EMPTY: PixInfo = { pix_key_type: 'cpf', pix_key: '', pix_receiver_name: '', pix_city: '' };

/** O tipo da chave sai da propria chave: o formulario tem um unico campo. */
function inferType(k: string): string {
  const t = k.trim();
  const d = t.replace(/\D/g, '');
  if (t.includes('@')) return 'email';
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t)) return 'random';
  if (t.startsWith('+') || t.includes('(')) return 'phone';
  if (/^[\d.\-/\s]+$/.test(t)) {
    if (d.length === 14) return 'cnpj';
    if (d.length === 11) return 'cpf';
    if (d.length === 10 || d.length === 12 || d.length === 13) return 'phone';
  }
  return 'random';
}
function normKey(k: string, type: string): string {
  const t = k.trim();
  if (type === 'cpf' || type === 'cnpj') return t.replace(/\D/g, '');
  if (type === 'phone') { const d = t.replace(/\D/g, ''); return t.startsWith('+') ? `+${d}` : `+55${d}`; }
  return t;
}

type Props = {
  storeId: string;
  channel: string;
  label: string;
  readOnly: boolean;
  pixEnabled?: boolean;
  onClose: () => void;
  onSaved: () => void;
};

export default function ChannelPaymentsModal({ storeId, channel, label, readOnly, pixEnabled = true, onClose, onSaved }: Props) {
  const [tab, setTab] = useState<Tab>('meios');
  const [data, setData] = useState<ChannelPixData | null>(null);
  const [pay, setPay] = useState<PayExpiry | null>(null);
  const [gateway, setGateway] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pick, setPick] = useState<Option>('gateway');
  const [form, setForm] = useState<PixInfo>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [pixOn, setPixOn] = useState(true);

  const load = useCallback(async () => {
    try {
      setErr(null);
      const [d, p, f] = await Promise.all([
        getChannelPix(storeId, channel),
        getPaymentExpiry(storeId, channel),
        getFinConfig(storeId, channel),
      ]);
      const gw = f.gateway_provider && f.gateways.some((g) => g.provider === f.gateway_provider && g.enabled && g.has_secret)
        ? f.gateway_provider : null;
      setData(d); setPay(p); setGateway(gw);
      setPixOn(f.methods.find((m) => m.method === 'pix')?.enabled !== false);
      setPick(gw && p.pix_mode === 'gateway' ? 'gateway' : 'own');
      setForm(d.own
        ? { ...EMPTY, ...d.effective }
        : { ...EMPTY, pix_receiver_name: d.general.pix_receiver_name ?? '', pix_city: d.general.pix_city ?? '' });
    } catch (e) {
      setData(null);
      setErr((e as Error).message);
    }
  }, [storeId, channel]);

  useEffect(() => { void load(); }, [load]);

  const editable = !readOnly && !!pay?.can_edit;
  const ownAllowed = !!data && !data.is_base && data.can_edit;
  const gwName = gateway ? (GW_LABEL[gateway] ?? gateway) : null;

  // Marcar uma caixa desmarca a outra.
  const toggle = (opt: Option, checked: boolean) => {
    const next: Option = (opt === 'gateway') === checked ? 'gateway' : 'own';
    if (next === 'gateway' && !gateway) return;
    setPick(next);
  };

  const save = async () => {
    if (!data || !pay) return;
    const key = (form.pix_key ?? '').trim();
    if (pick === 'own' && ownAllowed && !key) { showError('Informe a chave Pix.'); return; }
    setBusy(true);
    try {
      if (pick === 'gateway') {
        await savePaymentExpiry(storeId, channel, { ...pay, pix_mode: 'gateway' });
      } else {
        if (pay.pix_mode !== 'static') await savePaymentExpiry(storeId, channel, { ...pay, pix_mode: 'static' });
        if (ownAllowed) {
          const type = inferType(key);
          await setChannelPix(storeId, channel, {
            ...form,
            pix_key_type: type,
            pix_key: normKey(key, type),
            pix_receiver_name: (form.pix_receiver_name ?? '').trim() || 'LOJA',
            pix_city: (form.pix_city ?? '').trim() || 'BRASIL',
          });
        }
      }
      showSuccess('Pix do canal salvo.');
      onSaved();
      onClose();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const itemCls = (on: boolean, off: boolean) =>
    'flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-sm text-[color:var(--sll-p-text)] ' +
    (on ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)]' : 'border-[color:var(--sll-b-card-bd)]') +
    (off ? ' cursor-not-allowed opacity-50' : ' cursor-pointer');
  const chipCls = 'shrink-0 rounded-full border border-[color:var(--sll-b-brand)] px-2 py-0.5 text-[11px] font-bold text-[color:var(--sll-b-brand)]';
  const chkCls = 'mt-0.5 h-[18px] w-[18px] shrink-0 cursor-pointer accent-[color:var(--sll-b-brand)]';
  const tabCls = (on: boolean) => cn(
    'cursor-pointer border-b-2 px-4 py-2 text-sm font-semibold transition',
    on ? 'border-[color:var(--sll-b-brand)] text-[color:var(--sll-b-brand)]' : 'border-transparent text-[color:var(--sll-b-tx-400)] hover:text-[color:var(--sll-p-text)]',
  );

  const ownTitle = ownAllowed ? 'Pix próprio do canal' : 'Chave Pix geral da loja';
  const ownDesc = ownAllowed
    ? 'Os Pix deste canal caem em outra conta, com a chave que você informar.'
    : data?.general.pix_key
      ? `${data.general.pix_key}. Para alterar, vá em Financeiro.`
      : 'Nenhuma chave geral cadastrada. Cadastre em Financeiro.';

  return (
    <SllModal
      open
      onOpenChange={(o) => { if (!o) onClose(); }}
      title={`Pagamentos · ${label}`}
      size="md"
      footer={(
        <>
          <button type="button" onClick={onClose} className={sllBtnGhost}>{tab === 'pix' && editable ? 'Cancelar' : 'Fechar'}</button>
          {tab === 'pix' && editable && (
            <button type="button" disabled={busy || !data} onClick={() => void save()} className={sllBtnPrimary}>
              {busy && <Loader2 size={15} className="animate-spin" />}Salvar
            </button>
          )}
        </>
      )}
    >
      <div className="mb-4 flex gap-1 border-b border-[color:var(--sll-b-card-bd)]">
        <button type="button" className={tabCls(tab === 'meios')} onClick={() => setTab('meios')}>Meios de pagamento</button>
        <button type="button" className={tabCls(tab === 'pix')} onClick={() => setTab('pix')}>Chave Pix</button>
      </div>

      {tab === 'meios' && (
        <div className="space-y-3 text-sm text-[color:var(--sll-p-text)]">
          <p className="text-xs text-[color:var(--sll-b-tx-400)]">
            Formas aceitas, parcelas, taxas e descontos de {label} ficam em Meios de pagamento.
          </p>
          <Link
            to={`/dashboard/modules/gestor/meios-pagamento?canal=${encodeURIComponent(channel)}`}
            onClick={onClose}
            className={sllBtnGhost}
          >
            Abrir Meios de pagamento
          </Link>
        </div>
      )}

      {tab === 'pix' && (
        err ? <p className="text-xs text-[color:var(--sll-b-tx-400)]">{err}</p>
        : !data || !pay ? <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /></div>
        : (
          <div className="space-y-3">
            <p className="text-xs text-[color:var(--sll-b-tx-400)]">
              {gateway
                ? `Por padrão o Pix é gerado pelo gateway (${gwName}). Para receber em outra conta, escolha o Pix próprio do canal.`
                : 'Este canal não tem gateway ativo.'}
            </p>

            {!(pixEnabled && pixOn) && (
              <p className="rounded-xl bg-[color:color-mix(in_srgb,var(--sll-warning)_15%,transparent)] px-3 py-2 text-xs font-medium text-[color:var(--sll-text)]">
                O Pix está desativado na aba Meios de pagamento.
              </p>
            )}

            <label className={itemCls(pick === 'gateway', !gateway || !editable)}>
              <span className="flex items-start gap-2">
                <input type="checkbox" className={chkCls} checked={pick === 'gateway'} disabled={!gateway || !editable || busy} onChange={(e) => toggle('gateway', e.target.checked)} />
                <span>
                  <span className="font-bold">Pix do gateway de pagamento (padrão)</span>
                  <span className="block text-xs text-[color:var(--sll-b-tx-400)]">
                    {gateway ? `Cobranças Pix geradas pelo ${gwName}, com conciliação automática.` : 'Indisponível: o canal não tem gateway ativo.'}
                  </span>
                </span>
              </span>
              {pick === 'gateway' && <span className={chipCls}>Em uso</span>}
            </label>

            <label className={itemCls(pick === 'own', !editable || !ownAllowed)}>
              <span className="flex items-start gap-2">
                <input type="checkbox" className={chkCls} checked={pick === 'own'} disabled={!editable || !ownAllowed || busy} onChange={(e) => toggle('own', e.target.checked)} />
                <span>
                  <span className="font-bold">{ownTitle}</span>
                  <span className="block text-xs text-[color:var(--sll-b-tx-400)]">{ownDesc}</span>
                </span>
              </span>
              {pick === 'own' && <span className={chipCls}>Em uso</span>}
            </label>

            {pick === 'own' && ownAllowed && (
              <SllField label="Chave Pix">
                <input
                  className={sllFieldCls}
                  disabled={!editable || busy}
                  value={form.pix_key ?? ''}
                  placeholder="CPF, CNPJ, e-mail, telefone ou chave aleatória"
                  onChange={(e) => setForm((p) => ({ ...p, pix_key: e.target.value }))}
                />
              </SllField>
            )}

            <p className="text-xs text-[color:var(--sll-b-tx-400)]">Cartão e boleto continuam usando o gateway do canal, independentemente do Pix.</p>
          </div>
        )
      )}
    </SllModal>
  );
}