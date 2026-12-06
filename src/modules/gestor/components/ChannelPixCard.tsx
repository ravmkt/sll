import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { getChannelPix, setChannelPix } from '../services/canaisConfig';
import type { ChannelPixData, PixInfo } from '../services/canaisConfig';
import { getFinConfig, getPaymentExpiry, savePaymentExpiry } from '../services/financeiro';
import type { PayExpiry } from '../services/financeiro';

type Option = 'gateway' | 'general' | 'own';

const PIX_TYPES: { value: string; label: string }[] = [
  { value: 'cpf', label: 'CPF' },
  { value: 'cnpj', label: 'CNPJ' },
  { value: 'email', label: 'E-mail' },
  { value: 'phone', label: 'Telefone' },
  { value: 'random', label: 'Chave aleatória' },
];
const GW_LABEL: Record<string, string> = { asaas: 'Asaas', pagarme: 'Pagar.me' };
const typeLabel = (t: string | null) => PIX_TYPES.find((x) => x.value === t)?.label ?? '-';
const EMPTY: PixInfo = { pix_key_type: 'cpf', pix_key: '', pix_receiver_name: '', pix_city: '' };

type Props = { storeId: string | null; channel: string; canEdit: boolean };

export default function ChannelPixCard({ storeId, channel, canEdit }: Props) {
  const [data, setData] = useState<ChannelPixData | null>(null);
  const [pay, setPay] = useState<PayExpiry | null>(null);
  const [gateway, setGateway] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState<Option>('general');
  const [pick, setPick] = useState<Option>('general');
  const [form, setForm] = useState<PixInfo>(EMPTY);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!storeId) return;
    try {
      setErr(null);
      const [d, p, f] = await Promise.all([
        getChannelPix(storeId, channel),
        getPaymentExpiry(storeId, channel),
        getFinConfig(storeId, channel),
      ]);
      const gw = f.gateway_provider && f.gateways.some((g) => g.provider === f.gateway_provider && g.enabled && g.has_secret)
        ? f.gateway_provider : null;
      const mode: Option = gw && p.pix_mode === 'gateway' ? 'gateway' : d.own ? 'own' : 'general';
      setData(d);
      setPay(p);
      setGateway(gw);
      setSaved(mode);
      setPick(mode);
      setForm(d.own
        ? { ...EMPTY, ...d.effective }
        : { ...EMPTY, pix_receiver_name: d.general.pix_receiver_name ?? '', pix_city: d.general.pix_city ?? '' });
    } catch (e) {
      setData(null);
      setErr((e as Error).message);
    }
  }, [storeId, channel]);

  useEffect(() => { setData(null); void load(); }, [load]);

  if (err) return <p className="text-xs text-[color:var(--sll-b-tx-400)]">{err}</p>;
  if (!data || !pay) return <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /></div>;

  const editable = canEdit && pay.can_edit;
  const ownAllowed = !data.is_base && data.can_edit;
  const general = data.general;
  const gwName = gateway ? (GW_LABEL[gateway] ?? gateway) : null;
  const set = (patch: Partial<PixInfo>) => setForm((p) => ({ ...p, ...patch }));

  const setMode = async (mode: 'gateway' | 'static') => {
    if (!storeId || pay.pix_mode === mode) return;
    await savePaymentExpiry(storeId, channel, { ...pay, pix_mode: mode });
  };

  const run = async (fn: () => Promise<void>, ok: string) => {
    if (!storeId) return;
    setBusy(true);
    try {
      await fn();
      showSuccess(ok);
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const saveChoice = () => {
    if (!storeId) return;
    void run(async () => {
      if (pick === 'gateway') {
        await setMode('gateway');
      } else {
        await setMode('static');
        if (data.own) await setChannelPix(storeId, channel, { ...EMPTY, pix_key: '' });
      }
    }, 'Pix do canal salvo.');
  };

  const saveOwn = () => {
    if (!storeId) return;
    if (!(form.pix_key ?? '').trim()) { showError('Informe a chave Pix.'); return; }
    void run(async () => {
      await setMode('static');
      await setChannelPix(storeId, channel, form);
    }, 'Chave Pix do canal salva.');
  };

  const backToGeneral = () => {
    if (!storeId) return;
    void run(async () => {
      await setMode('static');
      await setChannelPix(storeId, channel, { ...EMPTY, pix_key: '' });
    }, 'Canal voltou a usar a chave geral.');
  };

  const useGateway = () => void run(() => setMode('gateway'), 'Canal passou a usar o Pix do gateway.');

  const boxCls = (on: boolean, off: boolean) =>
    'w-full rounded-xl border px-3 py-2 text-left text-sm text-[color:var(--sll-p-text)] ' +
    (on ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)]' : 'border-[color:var(--sll-b-card-bd)]') +
    (off ? ' cursor-not-allowed opacity-50' : ' cursor-pointer');
  const labelCls = 'text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-b-tx-400)]';
  const note = (
    <p className="text-xs text-[color:var(--sll-b-tx-400)]">Cartão e boleto continuam usando o gateway do canal, independentemente do Pix.</p>
  );

  if (pick !== 'own' || !ownAllowed) {
    return (
      <div className="space-y-3">
        {gateway && (
          <button type="button" className={boxCls(pick === 'gateway', !editable)} disabled={!editable || busy} onClick={() => setPick('gateway')}>
            <div className={labelCls}>Pix do gateway{gwName ? ` (${gwName})` : ''}</div>
            <div className="mt-1">O QR é gerado pelo gateway e o pedido é baixado sozinho quando o pagamento confirmar.</div>
          </button>
        )}
        <button type="button" className={boxCls(pick === 'general', !editable)} disabled={!editable || busy} onClick={() => setPick('general')}>
          <div className={labelCls}>Chave geral da loja</div>
          {general.pix_key
            ? <div className="mt-1">{typeLabel(general.pix_key_type)}: <span className="font-mono">{general.pix_key}</span> · {general.pix_receiver_name ?? '-'} · {general.pix_city ?? '-'}. Confirmação manual.</div>
            : <div className="mt-1 text-[color:var(--sll-b-tx-400)]">Nenhuma chave Pix geral cadastrada. Cadastre em Financeiro.</div>}
        </button>
        {data.is_base && (
          <p className="text-xs text-[color:var(--sll-b-tx-400)]">Este canal usa a chave Pix geral da loja. Para alterar a chave, vá em Financeiro.</p>
        )}
        {note}
        {editable && (
          <div className="flex flex-wrap gap-2">
            {pick !== saved && (
              <button type="button" className={sllBtnPrimary} disabled={busy} onClick={saveChoice}>
                {busy && <Loader2 size={15} className="animate-spin" />}Salvar Pix
              </button>
            )}
            {ownAllowed && (
              <button type="button" className={sllBtnGhost} disabled={busy} onClick={() => setPick('own')}>Usar chave própria neste canal</button>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <SllField label="Tipo da chave">
          <select className={sllFieldCls + ' cursor-pointer'} disabled={!editable || busy} value={form.pix_key_type ?? 'cpf'} onChange={(e) => set({ pix_key_type: e.target.value })}>
            {PIX_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </SllField>
        <SllField label="Chave Pix">
          <input className={sllFieldCls} disabled={!editable || busy} value={form.pix_key ?? ''} onChange={(e) => set({ pix_key: e.target.value })} />
        </SllField>
        <SllField label="Nome do recebedor (máx. 25)">
          <input className={sllFieldCls} maxLength={25} disabled={!editable || busy} value={form.pix_receiver_name ?? ''} onChange={(e) => set({ pix_receiver_name: e.target.value })} />
        </SllField>
        <SllField label="Cidade (máx. 15)">
          <input className={sllFieldCls} maxLength={15} disabled={!editable || busy} value={form.pix_city ?? ''} onChange={(e) => set({ pix_city: e.target.value })} />
        </SllField>
      </div>
      {note}
      {editable && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={sllBtnPrimary} disabled={busy} onClick={saveOwn}>
            {busy && <Loader2 size={15} className="animate-spin" />}Salvar chave
          </button>
          {data.own
            ? <button type="button" className={sllBtnGhost} disabled={busy} onClick={backToGeneral}>Voltar para a chave geral</button>
            : <button type="button" className={sllBtnGhost} disabled={busy} onClick={() => setPick(saved === 'own' ? 'general' : saved)}>Cancelar</button>}
          {gateway && (
            <button type="button" className={sllBtnGhost} disabled={busy} onClick={useGateway}>Usar Pix do gateway</button>
          )}
        </div>
      )}
    </div>
  );
}