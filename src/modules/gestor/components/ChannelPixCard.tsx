import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { getChannelPix, setChannelPix } from '../services/canaisConfig';
import type { ChannelPixData, PixInfo } from '../services/canaisConfig';

const PIX_TYPES: { value: string; label: string }[] = [
  { value: 'cpf', label: 'CPF' },
  { value: 'cnpj', label: 'CNPJ' },
  { value: 'email', label: 'E-mail' },
  { value: 'phone', label: 'Telefone' },
  { value: 'random', label: 'Chave aleatória' },
];
const typeLabel = (t: string | null) => PIX_TYPES.find((x) => x.value === t)?.label ?? '-';
const EMPTY: PixInfo = { pix_key_type: 'cpf', pix_key: '', pix_receiver_name: '', pix_city: '' };

type Props = { storeId: string | null; channel: string; canEdit: boolean };

export default function ChannelPixCard({ storeId, channel, canEdit }: Props) {
  const [data, setData] = useState<ChannelPixData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<PixInfo>(EMPTY);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!storeId) return;
    try {
      setErr(null);
      const d = await getChannelPix(storeId, channel);
      setData(d);
      setEditing(d.own);
      setForm(d.own ? { ...EMPTY, ...d.effective } : { ...EMPTY, pix_receiver_name: d.general.pix_receiver_name ?? '', pix_city: d.general.pix_city ?? '' });
    } catch (e) {
      setData(null);
      setErr((e as Error).message);
    }
  }, [storeId, channel]);

  useEffect(() => { setData(null); void load(); }, [load]);

  const save = async (info: PixInfo, ok: string) => {
    if (!storeId) return;
    setBusy(true);
    try {
      await setChannelPix(storeId, channel, info);
      showSuccess(ok);
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submit = () => {
    if (!(form.pix_key ?? '').trim()) { showError('Informe a chave Pix.'); return; }
    void save(form, 'Chave Pix do canal salva.');
  };

  if (err) return <p className="text-xs text-[color:var(--sll-b-tx-400)]">{err}</p>;
  if (!data) return <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /></div>;

  if (data.is_base) {
    return <p className="text-sm text-[color:var(--sll-b-tx-400)]">Este canal usa a chave Pix geral da loja. Para alterar, vá em Financeiro.</p>;
  }

  const editable = canEdit && data.can_edit;
  const eff = data.effective;

  if (!editing) {
    return (
      <div className="space-y-3">
        <div className="rounded-xl border border-[color:var(--sll-b-card-bd)] px-3 py-2 text-sm text-[color:var(--sll-p-text)]">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-b-tx-400)]">Chave geral da loja</div>
          {eff.pix_key
            ? <div className="mt-1">{typeLabel(eff.pix_key_type)}: <span className="font-mono">{eff.pix_key}</span> · {eff.pix_receiver_name ?? '-'} · {eff.pix_city ?? '-'}</div>
            : <div className="mt-1 text-[color:var(--sll-b-tx-400)]">Nenhuma chave Pix geral cadastrada.</div>}
        </div>
        {editable && (
          <button type="button" className={sllBtnGhost} disabled={busy} onClick={() => setEditing(true)}>Usar chave própria neste canal</button>
        )}
      </div>
    );
  }

  const set = (patch: Partial<PixInfo>) => setForm((p) => ({ ...p, ...patch }));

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
      {editable && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={sllBtnPrimary} disabled={busy} onClick={submit}>
            {busy && <Loader2 size={15} className="animate-spin" />}Salvar chave
          </button>
          {data.own
            ? <button type="button" className={sllBtnGhost} disabled={busy} onClick={() => void save({ ...EMPTY, pix_key: '' }, 'Canal voltou a usar a chave geral.')}>Voltar para a chave geral</button>
            : <button type="button" className={sllBtnGhost} disabled={busy} onClick={() => setEditing(false)}>Cancelar</button>}
        </div>
      )}
    </div>
  );
}