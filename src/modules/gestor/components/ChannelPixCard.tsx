import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { getChannelPix, setChannelPix } from '../services/canaisConfig';
import type { ChannelPixData, PixInfo } from '../services/canaisConfig';
import { getFinConfig, getPaymentExpiry, savePaymentExpiry } from '../services/financeiro';
import type { PayExpiry } from '../services/financeiro';

type Option = 'gateway' | 'own';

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

type Props = { storeId: string | null; channel: string; canEdit: boolean; pixEnabled?: boolean };

export default function ChannelPixCard({ storeId, channel, canEdit, pixEnabled = true }: Props) {
  const [data, setData] = useState<ChannelPixData | null>(null);
  const [pay, setPay] = useState<PayExpiry | null>(null);
  const [gateway, setGateway] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pick, setPick] = useState<Option>('gateway');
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
      setData(d);
      setPay(p);
      setGateway(gw);
      setPick(gw && p.pix_mode === 'gateway' ? 'gateway' : 'own');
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

  // Mesma regra do protótipo: marcar uma caixa desmarca a outra.
  const toggle = (opt: Option, checked: boolean) => {
    const next: Option = (opt === 'gateway') === checked ? 'gateway' : 'own';
    if (next === 'gateway' && !gateway) return;
    setPick(next);
  };

  const save = async () => {
    if (!storeId) return;
    if (pick === 'own' && ownAllowed && !(form.pix_key ?? '').trim()) { showError('Informe a chave Pix.'); return; }
    setBusy(true);
    try {
      if (pick === 'gateway') {
        await savePaymentExpiry(storeId, channel, { ...pay, pix_mode: 'gateway' });
      } else {
        if (pay.pix_mode !== 'static') await savePaymentExpiry(storeId, channel, { ...pay, pix_mode: 'static' });
        if (ownAllowed) await setChannelPix(storeId, channel, form);
      }
      showSuccess('Pix do canal salvo.');
      await load();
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

  const ownTitle = ownAllowed ? 'Pix próprio do canal' : 'Chave Pix geral da loja';
  const ownDesc = ownAllowed
    ? 'Os Pix deste canal caem em outra conta, com a chave que você informar.'
    : general.pix_key
      ? `${typeLabel(general.pix_key_type)}: ${general.pix_key} · ${general.pix_receiver_name ?? '-'} · ${general.pix_city ?? '-'}. Para alterar, vá em Financeiro.`
      : 'Nenhuma chave geral cadastrada. Cadastre em Financeiro.';

  return (
    <div className="space-y-3">
      <p className="text-xs text-[color:var(--sll-b-tx-400)]">
        {gateway
          ? `Por padrão o Pix é gerado pelo gateway (${gwName}). Para receber em outra conta, desmarque o Pix do gateway e marque o Pix próprio do canal.`
          : 'Este canal não tem gateway ativo.'}
      </p>

      {!pixEnabled && (
        <span className="inline-block rounded-full border border-[color:var(--sll-b-card-bd)] px-2 py-0.5 text-[11px] font-bold text-[color:var(--sll-b-tx-400)]">
          Pix está desativado na aba Meios de pagamento
        </span>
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
        <div className="grid gap-3 sm:grid-cols-2">
          <SllField label="Tipo da chave">
            <select className={sllFieldCls + ' cursor-pointer'} disabled={!editable || busy} value={form.pix_key_type ?? 'cpf'} onChange={(e) => set({ pix_key_type: e.target.value })}>
              {PIX_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </SllField>
          <SllField label="Chave Pix">
            <input className={sllFieldCls} disabled={!editable || busy} value={form.pix_key ?? ''} placeholder="Digite a chave" onChange={(e) => set({ pix_key: e.target.value })} />
          </SllField>
          <SllField label="Nome do recebedor (máx. 25)">
            <input className={sllFieldCls} maxLength={25} disabled={!editable || busy} value={form.pix_receiver_name ?? ''} onChange={(e) => set({ pix_receiver_name: e.target.value })} />
          </SllField>
          <SllField label="Cidade (máx. 15)">
            <input className={sllFieldCls} maxLength={15} disabled={!editable || busy} value={form.pix_city ?? ''} onChange={(e) => set({ pix_city: e.target.value })} />
          </SllField>
        </div>
      )}

      <p className="text-xs text-[color:var(--sll-b-tx-400)]">Cartão e boleto continuam usando o gateway do canal, independentemente do Pix.</p>

      {editable && (
        <button type="button" className={sllBtnPrimary} disabled={busy} onClick={() => void save()}>
          {busy && <Loader2 size={15} className="animate-spin" />}Salvar Pix
        </button>
      )}
    </div>
  );
}