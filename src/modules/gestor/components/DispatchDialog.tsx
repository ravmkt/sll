import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Printer } from 'lucide-react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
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
const selectCls = 'h-10 w-full rounded-md border bg-[color:var(--sll-b-bg-0)] px-3 text-sm text-[color:var(--sll-p-text)]';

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

  const lbl = 'mb-1 block text-sm font-medium text-[color:var(--sll-p-text)]';
  const inputCls = 'bg-[color:var(--sll-b-bg-0)] text-[color:var(--sll-p-text)]';

  return (
    <Dialog open={!!row} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg bg-[color:var(--sll-b-bg-0)] text-[color:var(--sll-p-text)]">
        <DialogHeader><DialogTitle>Enviar pedido #{row?.number}</DialogTitle></DialogHeader>

        <div className="flex gap-2">
          <Button size="sm" variant={tab === 'label' ? 'default' : 'outline'} onClick={() => setTab('label')}>Comprar etiqueta</Button>
          <Button size="sm" variant={tab === 'manual' ? 'default' : 'outline'} onClick={() => setTab('manual')}>Informar manualmente</Button>
          {info?.env === 'sandbox' && <Badge variant="outline" className="ml-auto self-center">Sandbox</Badge>}
        </div>

        {tab === 'label' && (
          <div className="space-y-3">
            {loadingInfo && <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin" /></div>}
            {!loadingInfo && infoError && <p className="text-sm text-destructive">{infoError}</p>}

            {!loadingInfo && info && label && (
              <div className="space-y-2 rounded-lg border p-3 text-sm">
                <div className="font-medium">Etiqueta comprada</div>
                <div>{label.service_name} · {label.price != null ? brl(label.price) : '-'}</div>
                <div className="text-muted-foreground">Rastreio: {label.tracking_code || 'será liberado após a geração'}</div>
                <Button size="sm" disabled={printing} onClick={() => void print()}>
                  {printing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />}
                  Imprimir etiqueta e marcar como enviado
                </Button>
              </div>
            )}

            {!loadingInfo && info && !label && (
              <>
                {info.missing.length > 0 && (
                  <div className="rounded-lg border p-3 text-sm text-destructive">
                    Complete antes de comprar: {info.missing.join('; ')}.
                  </div>
                )}

                <div>
                  <span className={lbl}>Documento do envio</span>
                  <div className="flex gap-2">
                    <Button size="sm" type="button" variant={docMode === 'invoice' ? 'default' : 'outline'} onClick={() => changeMode('invoice')}>Nota fiscal</Button>
                    <Button size="sm" type="button" variant={docMode === 'declaration' ? 'default' : 'outline'} onClick={() => changeMode('declaration')}>Declaração de conteúdo</Button>
                  </div>
                </div>

                {docMode === 'invoice' && (
                  <div>
                    <label className={lbl}>Chave da NF-e (44 dígitos) *</label>
                    <Input className={inputCls} value={invoiceKey} inputMode="numeric" maxLength={60}
                      onChange={(e) => setInvoiceKey(e.target.value)} placeholder="Somente números" />
                    {keyDigits.length > 0 && !keyOk && (
                      <p className="mt-1 text-xs text-destructive">Chave inválida ({keyDigits.length}/44 dígitos ou dígito verificador incorreto).</p>
                    )}
                  </div>
                )}

                <div>
                  <span className={lbl}>Volume (1 por pedido){info.estimated ? ' — estimado, confira' : ''}</span>
                  <div className="grid grid-cols-4 gap-2">
                    {(['weight', 'length', 'width', 'height'] as const).map((k) => (
                      <div key={k}>
                        <span className="text-xs text-muted-foreground">{{ weight: 'Peso (kg)', length: 'Comp. (cm)', width: 'Larg. (cm)', height: 'Alt. (cm)' }[k]}</span>
                        <Input className={inputCls} value={vol[k]} inputMode="decimal" onChange={(e) => setVol((v) => ({ ...v, [k]: e.target.value }))} />
                      </div>
                    ))}
                  </div>
                  <Button size="sm" variant="ghost" className="mt-1" disabled={!volOk(volume)} onClick={() => void loadInfo(docMode, volume)}>Recalcular fretes</Button>
                </div>

                <div>
                  <label className={lbl}>Serviço *</label>
                  {info.quote_error && <p className="mb-1 text-xs text-destructive">{info.quote_error}</p>}
                  <select className={selectCls} value={serviceId ?? ''} onChange={(e) => setServiceId(Number(e.target.value) || null)}>
                    {info.options.length === 0 && <option value="">Nenhum serviço disponível</option>}
                    {info.options.map((o) => (
                      <option key={o.service_id} value={o.service_id}>
                        {o.company} {o.name} · {brl(o.price)}{o.days_max ? ` · até ${o.days_max} dia(s)` : ''}{o.service_id === info.service_id ? ' · escolhido na venda' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <DialogFooter>
                  <Button variant="outline" onClick={onClose}>Cancelar</Button>
                  <Button disabled={!canBuy} onClick={() => void buy()}>
                    {buying && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Comprar etiqueta{chosen ? ` (${brl(chosen.price)})` : ''}
                  </Button>
                </DialogFooter>
              </>
            )}
          </div>
        )}

        {tab === 'manual' && (
          <>
            <div className="space-y-3">
              <div>
                <label className={lbl}>Transportadora *</label>
                <Input className={inputCls} list="exp-providers" value={provider} onChange={(e) => setProvider(e.target.value)} />
                <datalist id="exp-providers">{PROVIDERS.map((p) => <option key={p} value={p} />)}</datalist>
              </div>
              <div>
                <label className={lbl}>Serviço</label>
                <Input className={inputCls} value={service} onChange={(e) => setService(e.target.value)} placeholder="Ex.: SEDEX, PAC" />
              </div>
              <div>
                <label className={lbl}>Código de rastreio</label>
                <Input className={inputCls} value={tracking} onChange={(e) => setTracking(e.target.value)} />
              </div>
              <div>
                <label className={lbl}>Link de rastreio</label>
                <Input className={inputCls} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
              </div>
              <p className="text-xs text-muted-foreground">Retirada na loja e entrega própria podem ficar sem rastreio.</p>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={onClose}>Cancelar</Button>
              <Button onClick={() => void saveManual()} disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Confirmar envio</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}