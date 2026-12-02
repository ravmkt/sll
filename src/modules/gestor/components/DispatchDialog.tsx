import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Printer } from 'lucide-react';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { useLoja } from '@/contexts/LojaContext';
import { showError, showSuccess } from '@/utils/toast';
import { ExpRow, dispatchOrder } from '../services/expedicao';
import { brl } from '../services/pedidos';
import {
  DocMode, LabelInfo, ShipmentLabel, Volume, buyLabel, getLabelInfo, isValidNfeKey, printLabel,
} from '../services/etiquetas';

interface Props {
  row: ExpRow | null;
  onClose: () => void;
  onDone: () => void;
}

const PROVIDERS = ['Correios', 'Jadlog', 'Loggi', 'Melhor Envio', 'Total Express', 'Entrega própria', 'Retirada na loja'];
const DOC_KEY = 'sll.gestor.label.docmode';

const pillCls = (on: boolean) =>
  'inline-flex h-9 cursor-pointer items-center whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition ' +
  (on
    ? 'bg-[color:var(--sll-b-brand)] text-white'
    : 'border border-[color:var(--sll-b-brand-border)] text-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand-soft)]');
const errCls = 'text-sm text-red-600 dark:text-red-400';
const boxCls = 'rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] p-3 text-sm';

type VolText = { weight: string; length: string; width: string; height: string };
const toText = (v: Volume): VolText => ({
  weight: String(v.weight), length: String(v.length), width: String(v.width), height: String(v.height),
});
const num = (s: string) => Number(String(s).replace(',', '.'));
const toVolume = (t: VolText): Volume => ({ weight: num(t.weight), length: num(t.length), width: num(t.width), height: num(t.height) });
const volOk = (v: Volume) => Object.values(v).every((n) => Number.isFinite(n) && n > 0);

export default function DispatchDialog({ row, onClose, onDone }: Props) {
  const { storeId } = useLoja();
  const [tab, setTab] = useState<'label' | 'manual'>('label');

  // Etiqueta
  const [info, setInfo] = useState<LabelInfo | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(false);
  const [infoError, setInfoError] = useState('');
  const [docMode, setDocMode] = useState<DocMode>('invoice');
  const [invoiceKey, setInvoiceKey] = useState('');
  const [serviceId, setServiceId] = useState<number | null>(null);
  const [vol, setVol] = useState<VolText>({ weight: '', length: '', width: '', height: '' });
  const [buying, setBuying] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [label, setLabel] = useState<ShipmentLabel | null>(null);

  // Manual
  const [provider, setProvider] = useState('');
  const [service, setService] = useState('');
  const [tracking, setTracking] = useState('');
  const [url, setUrl] = useState('');
  const [saving, setSaving] = useState(false);

  const loadInfo = useCallback(async (mode: DocMode, volume?: Volume) => {
    if (!row || !storeId) return;
    setLoadingInfo(true);
    setInfoError('');
    try {
      const r = await getLabelInfo(storeId, row.id, mode, volume);
      setInfo(r);
      setLabel(r.label);
      setVol(toText(r.volume));
      setInvoiceKey((cur) => cur || r.invoice_key || '');
      setServiceId((cur) => {
        if (cur && r.options.some((o) => o.service_id === cur)) return cur;
        if (r.service_id && r.options.some((o) => o.service_id === r.service_id)) return r.service_id;
        return r.options[0]?.service_id ?? null;
      });
    } catch (e) {
      setInfo(null);
      setInfoError((e as Error).message);
    } finally {
      setLoadingInfo(false);
    }
  }, [row, storeId]);

  useEffect(() => {
    if (!row) return;
    setTab('label');
    setInfo(null);
    setLabel(null);
    setServiceId(null);
    setInvoiceKey('');
    const saved = (typeof localStorage !== 'undefined' && localStorage.getItem(`${DOC_KEY}.${storeId}`)) as DocMode | null;
    const mode: DocMode = saved === 'declaration' ? 'declaration' : 'invoice';
    setDocMode(mode);
    setProvider(row.shipping_provider || (/retir/i.test(row.shipping_service || '') ? 'Retirada na loja' : ''));
    setService(row.shipping_service || '');
    setTracking(row.tracking_code || '');
    setUrl(row.tracking_url || '');
    void loadInfo(mode);
  }, [row, storeId, loadInfo]);

  function changeMode(m: DocMode) {
    setDocMode(m);
    try { localStorage.setItem(`${DOC_KEY}.${storeId}`, m); } catch { /* sem storage */ }
    void loadInfo(m, volOk(toVolume(vol)) ? toVolume(vol) : undefined);
  }

  const keyDigits = invoiceKey.replace(/\D/g, '');
  const keyOk = isValidNfeKey(keyDigits);
  const volume = useMemo(() => toVolume(vol), [vol]);
  const chosen = info?.options.find((o) => o.service_id === serviceId) || null;
  const canBuy = !!chosen && volOk(volume) && (docMode === 'declaration' || keyOk) && (info?.missing.length ?? 1) === 0 && !buying;

  async function buy() {
    if (!row || !storeId || !serviceId) return;
    setBuying(true);
    try {
      const l = await buyLabel({ storeId, orderId: row.id, serviceId, docMode, invoiceKey: keyDigits, volume });
      setLabel(l);
      showSuccess(`Etiqueta comprada para o pedido #${row.number}.`);
      onDone();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBuying(false);
    }
  }

  async function print() {
    if (!row || !storeId) return;
    const w = window.open('', '_blank');
    setPrinting(true);
    try {
      const r = await printLabel(storeId, row.id);
      if (w) w.location.href = r.url; else window.open(r.url, '_blank');
      if (r.warning) showError(r.warning); else showSuccess('Etiqueta gerada. Pedido marcado como enviado.');
      onDone();
    } catch (e) {
      w?.close();
      showError((e as Error).message);
    } finally {
      setPrinting(false);
    }
  }

  async function saveManual() {
    if (!row) return;
    if (!provider.trim()) { showError('Informe a transportadora.'); return; }
    setSaving(true);
    try {
      await dispatchOrder(row.id, provider, service, tracking, url);
      showSuccess(`Pedido #${row.number} marcado como enviado.`);
      onDone();
      onClose();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const buyFooter = tab === 'label' && !loadingInfo && !!info && !label;
  const footer = tab === 'manual' ? (
    <>
      <button type="button" onClick={onClose} className={sllBtnGhost}>Cancelar</button>
      <button type="button" onClick={() => void saveManual()} disabled={saving} className={sllBtnPrimary}>
        {saving && <Loader2 size={16} className="animate-spin" />} Confirmar envio
      </button>
    </>
  ) : buyFooter ? (
    <>
      <button type="button" onClick={onClose} className={sllBtnGhost}>Cancelar</button>
      <button type="button" disabled={!canBuy} onClick={() => void buy()} className={sllBtnPrimary}>
        {buying && <Loader2 size={16} className="animate-spin" />} Comprar etiqueta{chosen ? ` (${brl(chosen.price)})` : ''}
      </button>
    </>
  ) : (
    <button type="button" onClick={onClose} className={sllBtnGhost}>Fechar</button>
  );

  return (
    <SllModal
      open={!!row}
      onOpenChange={(o) => { if (!o) onClose(); }}
      title={`Enviar pedido #${row?.number ?? ''}`}
      size="md"
      footer={footer}
    >
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button type="button" className={pillCls(tab === 'label')} onClick={() => setTab('label')}>Comprar etiqueta</button>
        <button type="button" className={pillCls(tab === 'manual')} onClick={() => setTab('manual')}>Informar manualmente</button>
        {info?.env === 'sandbox' && (
          <span className="ml-auto rounded-full bg-[color:var(--sll-b-brand-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-b-brand)]">Sandbox</span>
        )}
      </div>

      {tab === 'label' && (
        <div className="space-y-3">
          {loadingInfo && <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /></div>}
          {!loadingInfo && infoError && <p className={errCls}>{infoError}</p>}

          {!loadingInfo && info && label && (
            <div className={boxCls + ' space-y-2'}>
              <div className="font-bold text-slate-800 dark:text-white">Etiqueta comprada</div>
              <div>{label.service_name} · {label.price != null ? brl(label.price) : '-'}</div>
              <div className="text-slate-500">Rastreio: {label.tracking_code || 'será liberado após a geração'}</div>
              <button type="button" disabled={printing} onClick={() => void print()} className={sllBtnPrimary}>
                {printing ? <Loader2 size={16} className="animate-spin" /> : <Printer size={16} />}
                Imprimir etiqueta e marcar como enviado
              </button>
            </div>
          )}

          {!loadingInfo && info && !label && (
            <>
              {info.missing.length > 0 && (
                <div className={'rounded-xl border border-red-300 p-3 dark:border-red-500/40 ' + errCls}>
                  Complete antes de comprar: {info.missing.join('; ')}.
                </div>
              )}

              <SllField label="Documento do envio" className="w-full">
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={pillCls(docMode === 'invoice')} onClick={() => changeMode('invoice')}>Nota fiscal</button>
                  <button type="button" className={pillCls(docMode === 'declaration')} onClick={() => changeMode('declaration')}>Declaração de conteúdo</button>
                </div>
              </SllField>

              {docMode === 'invoice' && (
                <SllField label="Chave da NF-e (44 dígitos) *" className="w-full">
                  <input className={sllFieldCls} value={invoiceKey} inputMode="numeric" maxLength={60}
                    onChange={(e) => setInvoiceKey(e.target.value)} placeholder="Somente números" />
                  {keyDigits.length > 0 && !keyOk && (
                    <p className={'mt-1 text-xs ' + errCls}>Chave inválida ({keyDigits.length}/44 dígitos ou dígito verificador incorreto).</p>
                  )}
                </SllField>
              )}

              <div>
                <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-500">
                  Volume (1 por pedido){info.estimated ? ' — estimado, confira' : ''}
                </span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(['weight', 'length', 'width', 'height'] as const).map((k) => (
                    <SllField key={k} label={{ weight: 'Peso (kg)', length: 'Comp. (cm)', width: 'Larg. (cm)', height: 'Alt. (cm)' }[k]} className="w-full">
                      <input className={sllFieldCls} value={vol[k]} inputMode="decimal" onChange={(e) => setVol((v) => ({ ...v, [k]: e.target.value }))} />
                    </SllField>
                  ))}
                </div>
                <button type="button" disabled={!volOk(volume)} onClick={() => void loadInfo(docMode, volume)}
                  className="mt-2 cursor-pointer text-sm font-semibold text-[color:var(--sll-b-brand)] hover:underline disabled:cursor-not-allowed disabled:opacity-50">
                  Recalcular fretes
                </button>
              </div>

              <SllField label="Serviço *" className="w-full">
                {info.quote_error && <p className={'mb-1 text-xs ' + errCls}>{info.quote_error}</p>}
                <select className={sllFieldCls + ' cursor-pointer'} value={serviceId ?? ''} onChange={(e) => setServiceId(Number(e.target.value) || null)}>
                  {info.options.length === 0 && <option value="">Nenhum serviço disponível</option>}
                  {info.options.map((o) => (
                    <option key={o.service_id} value={o.service_id}>
                      {o.company} {o.name} · {brl(o.price)}{o.days_max ? ` · até ${o.days_max} dia(s)` : ''}{o.service_id === info.service_id ? ' · escolhido na venda' : ''}
                    </option>
                  ))}
                </select>
              </SllField>
            </>
          )}
        </div>
      )}

      {tab === 'manual' && (
        <div className="space-y-3">
          <SllField label="Transportadora *" className="w-full">
            <input className={sllFieldCls} list="exp-providers" value={provider} onChange={(e) => setProvider(e.target.value)} />
            <datalist id="exp-providers">{PROVIDERS.map((p) => <option key={p} value={p} />)}</datalist>
          </SllField>
          <SllField label="Serviço" className="w-full">
            <input className={sllFieldCls} value={service} onChange={(e) => setService(e.target.value)} placeholder="Ex.: SEDEX, PAC" />
          </SllField>
          <SllField label="Código de rastreio" className="w-full">
            <input className={sllFieldCls} value={tracking} onChange={(e) => setTracking(e.target.value)} />
          </SllField>
          <SllField label="Link de rastreio" className="w-full">
            <input className={sllFieldCls} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
          </SllField>
          <p className="text-xs text-slate-500">Retirada na loja e entrega própria podem ficar sem rastreio.</p>
        </div>
      )}
    </SllModal>
  );
}