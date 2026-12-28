import QRCode from 'qrcode';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Barcode, Check, Copy, ExternalLink, FileUp, Loader2, Printer, QrCode, RefreshCw, Trash2, Wallet, X } from 'lucide-react';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { supabase } from '@/lib/supabase';
import { useLoja } from '@/contexts/LojaContext';
import { isStoredXml, nfXmlDownloadUrl, parseNfeXml, validateXmlFile } from '../services/notasXml';
import { showError, showSuccess } from '@/utils/toast';
import { ExpRow, dispatchOrder } from '../services/expedicao';
import { MultiQuotePanel, quoteKey } from './MultiQuotePanel';
import { recordShippingSavingsEvent } from '../services/shippingSavings';
import {
  logSelectedQuote,
  runMultiQuote,
  type NormalizedQuote,
  type ProviderQuoteError,
} from '../services/shippingMultiQuote';
import { brl } from '../services/pedidos';
import {
  DocMode, LabelInfo, ShipmentLabel, Volume, buyLabel, buySuperFreteLabel, clearMeCart, getLabelInfo, getMeBalance, isValidNfeKey, printLabel, topupMeBalance,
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
  const [invoiceXml, setInvoiceXml] = useState('');
  const [xmlName, setXmlName] = useState('');
  const [xmlFromSystem, setXmlFromSystem] = useState(false);
  const [loadingXml, setLoadingXml] = useState(false);
  const [serviceId, setServiceId] = useState<number | null>(null);
  const [vol, setVol] = useState<VolText>({ weight: '', length: '', width: '', height: '' });
  const [mqQuotes, setMqQuotes] = useState<NormalizedQuote[]>([]);
  const [mqErrors, setMqErrors] = useState<ProviderQuoteError[]>([]);
  const [mqLoading, setMqLoading] = useState(false);
  const [mqCached, setMqCached] = useState(false);
  const [mqExpiresAt, setMqExpiresAt] = useState<string | null>(null);
  const [mqBaseline, setMqBaseline] = useState<string | null>(null);
  const [mqSelected, setMqSelected] = useState<NormalizedQuote | null>(null);
  const [fromZip, setFromZip] = useState<string>('');
  const [buying, setBuying] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [label, setLabel] = useState<ShipmentLabel | null>(null);
  const [dupCartError, setDupCartError] = useState(false);
  const [clearingCart, setClearingCart] = useState(false);
  const [topupAmount, setTopupAmount] = useState('');
  const [topupMethod, setTopupMethod] = useState<'pix' | 'boleto'>('pix');
  const [topupBusy, setTopupBusy] = useState(false);
  const [topupErr, setTopupErr] = useState('');
  const [topupResult, setTopupResult] = useState<{
    slug: 'pix' | 'boleto';
    value: number;
    qrImg: string | null;
    copyCode: string | null;
    linkUrl: string | null;
    raw: Record<string, any>;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [pixModalOpen, setPixModalOpen] = useState(false);
  const [walletIssue, setWalletIssue] = useState<{
    balance: number | null;
    required: number | null;
    missing: number | null;
    rawMessage: string;
  } | null>(null);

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
    setWalletIssue(null);
    setTopupResult(null);
    setPixModalOpen(false);
    setTopupErr('');
    setTopupMethod('pix');
    setCopiedCode(false);
    setDupCartError(false);
    setServiceId(null);
    setInvoiceKey('');
    setInvoiceXml('');
    setXmlName('');
    setXmlFromSystem(false);
    if (storeId && row.id) {
      setLoadingXml(true);
      (supabase as any)
        .from('gestor_nf_notas')
        .select('number, serie, access_key, xml_url')
        .eq('store_id', storeId)
        .eq('order_id', row.id)
        .neq('status', 'cancelada')
        .order('created_at', { ascending: false })
        .limit(1)
        .then(async ({ data: nfRows }: any) => {
          const nf = nfRows?.[0];
          if (!nf) return;
          if (nf.access_key) setInvoiceKey((cur) => cur || String(nf.access_key));
          if (nf.xml_url) {
            try {
              const dl = isStoredXml(nf.xml_url) ? await nfXmlDownloadUrl(nf.xml_url) : String(nf.xml_url);
              const resp = await fetch(dl);
              if (resp.ok) {
                const txt = await resp.text();
                setInvoiceXml(txt);
                setXmlName(`NF-e ${nf.number}/s${nf.serie} (Gestor)`);
                setXmlFromSystem(true);
                const parsed = parseNfeXml(txt);
                if (parsed?.accessKey) setInvoiceKey(parsed.accessKey);
              }
            } catch (e) { /* sem xml baixavel */ }
          }
        })
        .finally(() => setLoadingXml(false));
    }
    const saved = (typeof localStorage !== 'undefined' && localStorage.getItem(`${DOC_KEY}.${storeId}`)) as DocMode | null;
    const mode: DocMode = saved === 'declaration' ? 'declaration' : 'invoice';
    setDocMode(mode);
    setProvider(row.shipping_provider || (/retir/i.test(row.shipping_service || '') ? 'Retirada na loja' : ''));
    setService(row.shipping_service || '');
    setTracking(row.tracking_code || '');
    setUrl(row.tracking_url || '');
    void loadInfo(mode);
  }, [row, storeId, loadInfo]);

  async function handlePickXml(file: File | undefined) {
    if (!file) return;
    const bad = validateXmlFile(file);
    if (bad) { showError(bad); return; }
    try {
      const txt = await file.text();
      const parsed = parseNfeXml(txt);
      if (!parsed) {
        showError('Não consegui ler os dados deste XML. Confira se é uma NF-e válida.');
        return;
      }
      setInvoiceXml(txt);
      setXmlName(file.name);
      setXmlFromSystem(false);
      if (parsed.accessKey) {
        setInvoiceKey(parsed.accessKey);
        showSuccess('XML anexado e chave da NF-e preenchida automaticamente.');
      } else {
        showSuccess('XML anexado. Confira a chave da NF-e.');
      }
    } catch (e) {
      showError((e as Error).message || 'Erro ao ler o arquivo XML.');
    }
  }

  function changeMode(m: DocMode) {
    setDocMode(m);
    try { localStorage.setItem(`${DOC_KEY}.${storeId}`, m); } catch (e) { /* sem storage */ }
    void loadInfo(m, volOk(toVolume(vol)) ? toVolume(vol) : undefined);
  }

  const keyDigits = invoiceKey.replace(/\D/g, '');
  const keyOk = isValidNfeKey(keyDigits);
  const volume = useMemo(() => toVolume(vol), [vol]);
  const chosen = info?.options.find((o) => o.service_id === serviceId) || null;
  const canBuy = !!chosen && volOk(volume) && (docMode === 'declaration' || keyOk) && (info?.missing.length ?? 1) === 0 && !buying;

  async function handleClearCart(all = false) {
    if (!storeId) return;
    setClearingCart(true);
    try {
      const r = await clearMeCart(storeId, keyDigits, all);
      if (r.removed > 0) {
        showSuccess(`${r.removed} item(ns) removido(s) do carrinho do Melhor Envio.`);
        setDupCartError(false);
      } else if (r.warning) {
        showError(r.warning);
      } else {
        showSuccess('Carrinho do Melhor Envio já está vazio.');
        setDupCartError(false);
      }
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setClearingCart(false);
    }
  }

  useEffect(() => {
    if (!row || !storeId || !walletIssue || !topupResult) return;
    const target = walletIssue.required ?? chosen?.price ?? 0;
    let alive = true;
    const poll = async () => {
      try {
        const b = await getMeBalance(storeId);
        if (!alive) return;
        const bal = Number(b.balance ?? 0);
        const miss = target > 0 ? Math.max(0, Math.ceil(target - bal)) : 0;
        setWalletIssue((cur) => (cur ? { ...cur, balance: bal, missing: miss } : cur));
        if (target > 0 && bal >= target) {
          showSuccess(`Saldo confirmado (${brl(bal)}). Você já pode comprar a etiqueta!`);
          setPixModalOpen(false);
          setTopupResult(null);
          setWalletIssue(null);
        }
      } catch (e) {
        // Silencioso durante polling
      }
    };
    const id = window.setInterval(() => { void poll(); }, 5000);
    return () => { alive = false; window.clearInterval(id); };
  }, [row, storeId, walletIssue, topupResult, chosen]);

  async function handleGenerateTopup() {
    if (!storeId) return;
    const parsedVal = Number(String(topupAmount).replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(parsedVal) || parsedVal < 1) {
      setTopupErr('Informe um valor válido (mínimo R$ 1,00).');
      return;
    }
    setTopupBusy(true);
    setTopupErr('');
    setCopiedCode(false);
    try {
      const res = await topupMeBalance(storeId, Math.round(parsedVal * 100) / 100, topupMethod);
      const d = (res?.data && typeof res.data === 'object' ? res.data : {}) as Record<string, any>;
      const inner = (d.data && typeof d.data === 'object' ? d.data : d) as Record<string, any>;

      const rawQr =
        inner.qrcode_base64 ??
        inner.qr_code_base64 ??
        inner.qrcode_image ??
        inner.qrcode ??
        inner.qr_code ??
        inner.payment?.qrcode ??
        null;
      const qrImg =
        typeof rawQr === 'string' && (/^data:image\//i.test(rawQr) || /^https?:\/\//i.test(rawQr))
          ? rawQr
          : typeof rawQr === 'string' && rawQr.length > 200
            ? `data:image/png;base64,${rawQr}`
            : null;

      const copyCode =
        inner.pix_code ??
        inner.copy_paste ??
        inner.digitable ??
        inner.digitable_line ??
        inner.barcode ??
        inner.payload ??
        inner.emv ??
        inner.payment?.pix_code ??
        (typeof inner.qrcode === 'string' && !/^https?:\/\//i.test(inner.qrcode) && inner.qrcode.length < 400 ? inner.qrcode : null) ??
        null;

      const linkUrl =
        inner.redirect ??
        inner.url ??
        inner.payment_url ??
        inner.link ??
        inner.boleto_url ??
        inner.payment?.url ??
        null;

      const codeStr = copyCode ? String(copyCode) : null;
      const finalQrImg =
        qrImg ||
        (topupMethod === 'pix' && codeStr
          ? await QRCode.toDataURL(codeStr, { width: 240, margin: 1, errorCorrectionLevel: 'M' }).catch(() => null)
          : null);

      setTopupResult({
        slug: topupMethod,
        value: res.value,
        qrImg: finalQrImg,
        copyCode: codeStr,
        linkUrl: linkUrl ? String(linkUrl) : null,
        raw: inner,
      });
      if (topupMethod === 'pix' && (finalQrImg || codeStr)) {
        setPixModalOpen(true);
      }
    } catch (e) {
      setTopupErr((e as Error).message || 'Não foi possível gerar a recarga agora.');
    } finally {
      setTopupBusy(false);
    }
  }

  async function handleCopyCode(txt: string) {
    try {
      await navigator.clipboard.writeText(txt);
      setCopiedCode(true);
      showSuccess('Código copiado!');
      window.setTimeout(() => setCopiedCode(false), 2500);
    } catch (e) {
      showError('Não foi possível copiar automaticamente.');
    }
  }

  useEffect(() => {
    let alive = true;
    if (!storeId) return;
    supabase
      .from('gestor_company')
      .select('zip')
      .eq('store_id', storeId)
      .maybeSingle()
      .then(({ data }) => {
        if (!alive) return;
        const z = String(data?.zip ?? '').replace(/\D/g, '');
        setFromZip(z);
      });
    return () => { alive = false; };
  }, [storeId]);

  const loadMultiQuote = useCallback(async (forceRefresh = false) => {
    if (!row || !storeId) return;
    const toZip = String(row.address?.zip_code ?? row.address?.zipcode ?? '').replace(/\D/g, '');
    const v = toVolume(vol);
    if (!volOk(v)) return;
    if (toZip.length !== 8) {
      setMqErrors([{
        provider: 'multiquote',
        provider_label: 'Multi-cotação',
        message: `CEP de destino inválido ou ausente (${toZip || 'vazio'}).`,
      }]);
      return;
    }
    setMqLoading(true);
    try {
      const res = await runMultiQuote({
        store_id: storeId,
        order_id: row.id,
        from_zip: fromZip,
        to_zip: toZip,
        weight_kg: v.weight,
        length_cm: v.length,
        width_cm: v.width,
        height_cm: v.height,
        insurance_value: Number(row.total ?? 0),
        force_refresh: forceRefresh,
      });
      setMqQuotes(res.quotes ?? []);
      setMqErrors(res.errors ?? []);
      setMqCached(Boolean(res.cached));
      setMqExpiresAt(res.expires_at ?? null);
      setMqBaseline(res.baseline_provider ?? null);
      setMqSelected((cur) => {
        if (cur) {
          const match = (res.quotes ?? []).find((q) => quoteKey(q) === quoteKey(cur));
          if (match) return match;
        }
        return (res.quotes ?? []).find((q) => q.recommended) ?? (res.quotes ?? [])[0] ?? null;
      });
    } catch (e) {
      setMqErrors([{ provider: 'multiquote', provider_label: 'Multi-cotação', message: (e as Error)?.message || 'Não foi possível consultar todas as integradoras agora.' }]);
    } finally {
      setMqLoading(false);
    }
  }, [row, storeId, fromZip, vol]);

  useEffect(() => {
    if (!row || !storeId) return;
    if (!volOk(toVolume(vol))) return;
    void loadMultiQuote(false);
  }, [row?.id, storeId, fromZip, vol.weight, vol.length, vol.width, vol.height]);
  async function buy() {
    if (!row || !storeId) return;
    const isSuperFrete = mqSelected?.provider === 'superfrete';
    if (!isSuperFrete && !serviceId) return;
    setBuying(true);
    try {
      let l: ShipmentLabel;
      if (isSuperFrete && mqSelected) {
        const sfServiceId = Number(mqSelected.service_code);
        if (!Number.isInteger(sfServiceId) || sfServiceId < 1) {
          throw new Error('Serviço da SuperFrete inválido. Recote o frete.');
        }
        l = await buySuperFreteLabel({
          storeId,
          orderId: row.id,
          serviceId: sfServiceId,
          serviceName: `${mqSelected.carrier} ${mqSelected.service_name}`.trim(),
          price: mqSelected.price,
          docMode,
          invoiceKey: keyDigits,
          volume,
          baselineProvider: mqBaseline,
        });
      } else {
        l = await buyLabel({ storeId, orderId: row.id, serviceId: serviceId!, docMode, invoiceKey: keyDigits, invoiceXml: invoiceXml || undefined, volume });
      }
      setLabel(l);
      if (mqSelected) {
        void recordShippingSavingsEvent({
          store_id: storeId,
          order_id: row.id,
          order_number: row.number != null ? String(row.number) : null,
          provider: mqSelected.provider,
          carrier: mqSelected.carrier,
          service_name: mqSelected.service_name,
          paid_price: Number(l?.price ?? mqSelected.price ?? 0),
          savings_min_amount: mqSelected.savings_min_amount ?? mqSelected.savings_amount ?? 0,
          savings_max_amount: mqSelected.savings_max_amount ?? mqSelected.savings_amount ?? 0,
          tracking_code: l?.tracking_code ?? null,
          source: 'label',
        });
        void logSelectedQuote({
          store_id: storeId,
          order_id: row.id,
          shipment_label_id: l.id,
          quote: mqSelected,
          rule_applied: 'manual',
        });
      }
      showSuccess(`Etiqueta comprada para o pedido #${row.number}.`);
      onDone();
    } catch (e) {
      const msg = (e as Error).message || '';
      if (/j[aá]\s+est[aá]\s+em\s+outro\s+item\s+do\s+seu\s+carrinho|envio\s+duplicado/i.test(msg)) {
        setDupCartError(true);
      } else if (/saldo.*insuficiente|insufficient.*balance/i.test(msg)) {
        const nums = Array.from(msg.matchAll(/R\$\s*([\d.,]+)/gi)).map((m) => {
          const raw = m[1];
          return raw.includes(',') ? Number(raw.replace(/\./g, '').replace(',', '.')) : Number(raw);
        });
        const bal = Number.isFinite(nums[0]) ? nums[0] : null;
        const req = Number.isFinite(nums[1]) ? nums[1] : (chosen?.price ?? null);
        const miss = bal != null && req != null ? Math.max(0, Math.ceil(req - bal)) : null;
        setWalletIssue({ balance: bal, required: req, missing: miss, rawMessage: msg });
        setTopupAmount(String(miss != null && miss > 0 ? miss : Math.ceil(chosen?.price ?? 50)));
        setTopupResult(null);
        setTopupErr('');
      } else {
        showError(msg);
      }
    } finally {
      setBuying(false);
    }
  }

  async function print() {
    if (!row || !storeId) return;
    const w = window.open('', '_blank');
    setPrinting(true);
    try {
      if (label?.label_url) {
        if (w) w.location.href = label.label_url; else window.open(label.label_url, '_blank');
        showSuccess('Etiqueta aberta para impressão.');
        onDone();
        return;
      }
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
      if (storeId && mqSelected) {
        void recordShippingSavingsEvent({
          store_id: storeId,
          order_id: row.id,
          order_number: row.number != null ? String(row.number) : null,
          provider: provider.trim() || mqSelected.provider,
          carrier: mqSelected.carrier,
          service_name: service.trim() || mqSelected.service_name,
          paid_price: Number(mqSelected.price ?? 0),
          savings_min_amount: mqSelected.savings_min_amount ?? mqSelected.savings_amount ?? 0,
          savings_max_amount: mqSelected.savings_max_amount ?? mqSelected.savings_amount ?? 0,
          tracking_code: tracking.trim() || null,
          source: 'manual_dispatch',
        });
      }
      if (storeId && tracking.trim()) {
        void supabase.functions.invoke('store-email-manage', {
          body: {
            action: 'send_tracking',
            store_id: storeId,
            order_id: row.id,
            tracking_code: tracking.trim(),
            tracking_url: url.trim() || undefined,
          },
        }).catch(() => null);
      }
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
  const isPickupOrder = /retir|pickup|balc[aã]o/i.test((row?.shipping_service ?? '') + ' ' + (row?.shipping_provider ?? ''));
  const effectiveTab = isPickupOrder ? 'manual' : tab;
  const footer = effectiveTab === 'manual' ? (
    <>
      <button type="button" onClick={onClose} className={sllBtnGhost}>Cancelar</button>
      <button type="button" onClick={() => void saveManual()} disabled={saving} className={sllBtnPrimary}>
        {saving && <Loader2 size={16} className="animate-spin" />} Confirmar envio
      </button>
    </>
  ) : buyFooter ? (
    <>
      <button type="button" onClick={onClose} className={sllBtnGhost}>Cancelar</button>
      {mqSelected && mqSelected.provider === 'frenet' ? (
        <a
          href="https://painel.frenet.com.br/"
          target="_blank"
          rel="noopener noreferrer"
          className={sllBtnPrimary + ' inline-flex items-center gap-1.5'}
        >
          Emitir na Frenet ({brl(mqSelected.price)})
        </a>
      ) : (
        <button
          type="button"
          disabled={buying || (mqSelected?.provider === 'superfrete' ? (!volOk(volume) || (docMode === 'invoice' && !keyOk)) : !canBuy)}
          onClick={() => void buy()}
          className={sllBtnPrimary}
        >
          {buying && <Loader2 size={16} className="animate-spin" />} Comprar etiqueta{mqSelected ? ` (${brl(mqSelected.price)})` : chosen ? ` (${brl(chosen.price)})` : ''}
        </button>
      )}
    </>
  ) : (
    <button type="button" onClick={onClose} className={sllBtnGhost}>Fechar</button>
  );
  return (
    <>
    <SllModal
      open={!!row}
      onOpenChange={(o) => { if (!o) onClose(); }}
      title={`Enviar pedido #${row?.number ?? ''}`}
      size="md"
      footer={footer}
    >
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {!isPickupOrder && (<button type="button" className={pillCls(effectiveTab === 'label')} onClick={() => setTab('label')}>Comprar etiqueta</button>)}
        <button type="button" className={pillCls(tab === 'manual')} onClick={() => setTab('manual')}>Informar manualmente</button>
        {info?.env === 'sandbox' && (
          <span className="ml-auto rounded-full bg-[color:var(--sll-b-brand-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-b-brand)]">Sandbox</span>
        )}
      </div>

      {isPickupOrder && (
        <div className="mb-3 rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-surface-2)] px-3 py-2 text-xs text-[color:var(--sll-text)]">
          <strong>Retirada no local:</strong> este pedido será retirado pelo cliente, por isso não oferece geração de etiqueta. Confirme a retirada abaixo.
        </div>
      )}
      {!isPickupOrder && effectiveTab === 'label' && (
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
              {dupCartError && (
                <div className="space-y-2.5 rounded-xl border border-amber-300/80 bg-amber-50/70 p-3.5 text-xs dark:border-amber-700/60 dark:bg-amber-950/30">
                  <p className="font-bold text-amber-900 dark:text-amber-200">
                    Esta chave de NF-e já ficou salva em um item pendente no carrinho do Melhor Envio.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={clearingCart}
                      onClick={() => void handleClearCart(false)}
                      className={sllBtnPrimary + ' !py-2 !text-xs'}
                    >
                      {clearingCart ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                      Limpar chave do carrinho
                    </button>
                    <button
                      type="button"
                      disabled={clearingCart}
                      onClick={() => void handleClearCart(true)}
                      className={sllBtnGhost + ' !py-2 !text-xs'}
                    >
                      Esvaziar carrinho inteiro
                    </button>
                  </div>
                </div>
              )}

              {walletIssue && (
                <div className="space-y-3 rounded-xl border border-amber-300/80 bg-amber-50/70 p-4 text-xs dark:border-amber-700/60 dark:bg-amber-950/30">
                  <div className="flex items-start gap-2.5">
                    <Wallet size={18} className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-amber-900 dark:text-amber-200">
                        Saldo insuficiente na sua carteira do Melhor Envio
                      </p>
                      <p className="text-amber-800 dark:text-amber-300">
                        O saldo recarregado cai diretamente na <strong>sua conta do Melhor Envio</strong>.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-lg border border-amber-200/80 bg-[color:var(--sll-b-bg-0)] p-2.5 text-center dark:border-amber-800/50">
                    <div>
                      <div className="text-[10px] font-bold uppercase text-[color:var(--sll-text-muted)]">Saldo atual</div>
                      <div className="mt-0.5 text-sm font-black text-[color:var(--sll-text)]">
                        {walletIssue.balance != null ? brl(walletIssue.balance) : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase text-[color:var(--sll-text-muted)]">Etiqueta</div>
                      <div className="mt-0.5 text-sm font-black text-[color:var(--sll-text)]">
                        {walletIssue.required != null ? brl(walletIssue.required) : (chosen ? brl(chosen.price) : '—')}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase text-[color:var(--sll-text-muted)]">Falta</div>
                      <div className="mt-0.5 text-sm font-black text-rose-600 dark:text-rose-400">
                        {walletIssue.missing != null ? brl(walletIssue.missing) : '—'}
                      </div>
                    </div>
                  </div>

                  {!topupResult ? (
                    <div className="space-y-2.5 rounded-lg border border-amber-200/80 bg-[color:var(--sll-b-bg-0)] p-3 dark:border-amber-800/50">
                      <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-800/80">
                        <button
                          type="button"
                          onClick={() => setTopupMethod('pix')}
                          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                            topupMethod === 'pix'
                              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                              : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                          }`}
                        >
                          <QrCode size={13} /> Pix (cai na hora)
                        </button>
                        <button
                          type="button"
                          onClick={() => setTopupMethod('boleto')}
                          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                            topupMethod === 'boleto'
                              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                              : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                          }`}
                        >
                          <Barcode size={13} /> Boleto
                        </button>
                      </div>

                      {topupMethod === 'boleto' && (
                        <p className="text-[11px] text-amber-800 dark:text-amber-300">
                          Aviso: boletos costumam levar de 1 a 3 dias úteis para compensar no Melhor Envio.
                        </p>
                      )}

                      <div className="flex flex-wrap items-end gap-2">
                        <SllField label="Valor da recarga (R$)" className="w-36">
                          <input
                            className={sllFieldCls + ' !h-9'}
                            inputMode="decimal"
                            value={topupAmount}
                            onChange={(e) => setTopupAmount(e.target.value)}
                          />
                        </SllField>
                        <div className="flex gap-1.5">
                          {[50, 100, 200].map((v) => (
                            <button
                              key={v}
                              type="button"
                              onClick={() => setTopupAmount(String(v))}
                              className="h-9 cursor-pointer rounded-lg border border-slate-200 px-2.5 text-xs font-bold text-slate-700 hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)] dark:border-slate-700 dark:text-slate-200"
                            >
                              R$ {v}
                            </button>
                          ))}
                        </div>
                      </div>

                      {topupErr && <p className={errCls + ' !text-xs'}>{topupErr}</p>}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={topupBusy}
                          onClick={() => void handleGenerateTopup()}
                          className={sllBtnPrimary + ' !py-2 !text-xs'}
                        >
                          {topupBusy ? <Loader2 size={14} className="animate-spin" /> : topupMethod === 'pix' ? <QrCode size={14} /> : <Barcode size={14} />}
                          {topupMethod === 'pix' ? 'Gerar Pix' : 'Gerar boleto'}
                        </button>
                        <a
                          href={
                            info.env === 'sandbox'
                              ? 'https://sandbox.melhorenvio.com.br/painel/carteira'
                              : 'https://app.melhorenvio.com.br/melhor-carteira'
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className={sllBtnGhost + ' !py-2 !text-xs'}
                        >
                          <ExternalLink size={14} /> Abrir Melhor Carteira
                        </a>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2.5 rounded-lg border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-bg-0)] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[color:var(--sll-text)]">
                          {topupResult.slug === 'pix' ? 'Pix gerado' : 'Boleto gerado'} · {brl(topupResult.value)}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[color:var(--sll-b-brand)]">
                          <Loader2 size={12} className="animate-spin" /> Aguardando confirmação...
                        </span>
                      </div>

                                            {topupResult.slug === 'pix' ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setPixModalOpen(true)}
                            className={sllBtnPrimary + ' !py-2 !text-xs'}
                          >
                            <QrCode size={14} /> Ver QR Code do Pix
                          </button>
                          {topupResult.copyCode && (
                            <button
                              type="button"
                              onClick={() => void handleCopyCode(topupResult.copyCode!)}
                              className={sllBtnGhost + ' !py-2 !text-xs'}
                            >
                              {copiedCode ? <Check size={14} /> : <Copy size={14} />}
                              {copiedCode ? 'Copiado' : 'Copiar chave'}
                            </button>
                          )}
                        </div>
                      ) : (
                        <>
                          {topupResult.copyCode && (
                            <div className="flex items-center gap-2">
                              <input
                                readOnly
                                value={topupResult.copyCode}
                                className={sllFieldCls + ' !h-9 font-mono text-[11px]'}
                              />
                              <button
                                type="button"
                                onClick={() => void handleCopyCode(topupResult.copyCode!)}
                                className={sllBtnGhost + ' !h-9 shrink-0 !px-3 !text-xs'}
                              >
                                {copiedCode ? <Check size={14} /> : <Copy size={14} />}
                                {copiedCode ? 'Copiado' : 'Copiar'}
                              </button>
                            </div>
                          )}
                          {topupResult.linkUrl && (
                            <a
                              href={topupResult.linkUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={sllBtnPrimary + ' !py-2 !text-xs'}
                            >
                              <ExternalLink size={14} /> Abrir boleto
                            </a>
                          )}
                        </>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => { setTopupResult(null); setTopupErr(''); }}
                          className={sllBtnGhost + ' !py-1.5 !text-xs'}
                        >
                          Alterar valor / forma
                        </button>
                        <button
                          type="button"
                          disabled={!canBuy}
                          onClick={() => { setWalletIssue(null); setTopupResult(null); void buy(); }}
                          className={sllBtnGhost + ' !py-1.5 !text-xs'}
                        >
                          <RefreshCw size={13} /> Já paguei, tentar comprar
                        </button>
                        <a
                          href={
                            info.env === 'sandbox'
                              ? 'https://sandbox.melhorenvio.com.br/painel/carteira'
                              : 'https://app.melhorenvio.com.br/melhor-carteira'
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className={sllBtnGhost + ' !py-1.5 !text-xs'}
                        >
                          <ExternalLink size={13} /> Abrir Melhor Carteira
                        </a>
                      </div>
                    </div>
                  )}
                </div>
              )}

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
                <div className="space-y-2.5">
                  <SllField label="XML da NF-e (opcional p/ Correios · obrigatório p/ Azul Cargo)" className="w-full">
                    {loadingXml ? (
                      <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-[color:var(--sll-b-bg-0)] px-3 py-2 text-xs text-slate-500 dark:border-slate-700">
                        <Loader2 size={14} className="animate-spin text-[color:var(--sll-b-brand)]" /> Verificando nota no Gestor...
                      </div>
                    ) : invoiceXml ? (
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] px-3 py-2 text-xs">
                        <span className="flex min-w-0 items-center gap-2 font-semibold text-slate-800 dark:text-slate-100">
                          <FileUp size={15} className="shrink-0 text-[color:var(--sll-b-brand)]" />
                          <span className="truncate">{xmlName || 'XML anexado'}</span>
                          {xmlFromSystem && (
                            <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                              Do Gestor
                            </span>
                          )}
                        </span>
                        <button
                          type="button"
                          title="Remover XML"
                          onClick={() => { setInvoiceXml(''); setXmlName(''); setXmlFromSystem(false); }}
                          className="cursor-pointer rounded p-1 text-slate-500 hover:bg-white/60 hover:text-rose-600"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ) : (
                      <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-[color:var(--sll-b-bg-0)] px-3 py-3 text-xs font-semibold text-slate-600 transition hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)] dark:border-slate-700 dark:text-slate-300">
                        <FileUp size={15} className="text-[color:var(--sll-b-brand)]" />
                        <span>Anexar arquivo XML da NF-e (preenche a chave automaticamente)</span>
                        <input
                          type="file"
                          accept=".xml,text/xml,application/xml"
                          className="hidden"
                          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void handlePickXml(f); }}
                        />
                      </label>
                    )}
                  </SllField>

                  <SllField label={invoiceXml ? 'Chave da NF-e (lida do XML)' : 'Chave da NF-e (44 dígitos) *'} className="w-full">
                    <input className={sllFieldCls} value={invoiceKey} inputMode="numeric" maxLength={60}
                      onChange={(e) => setInvoiceKey(e.target.value)} placeholder="Somente números ou anexe o XML acima" />
                    {keyDigits.length > 0 && !keyOk && (
                      <p className={'mt-1 text-xs ' + errCls}>Chave inválida ({keyDigits.length}/44 dígitos ou dígito verificador incorreto).</p>
                    )}
                  </SllField>
                </div>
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
                <button type="button" disabled={!volOk(volume)} onClick={() => { void loadInfo(docMode, volume); void loadMultiQuote(true); }}
                  className="mt-2 cursor-pointer text-sm font-semibold text-[color:var(--sll-b-brand)] hover:underline disabled:cursor-not-allowed disabled:opacity-50">
                  Recalcular fretes
                </button>
              </div>

              <SllField label="Serviço *" className="w-full">
                {info.quote_error && <p className={'mb-1 text-xs ' + errCls}>{info.quote_error}</p>}
                <div className="rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] px-3 py-2 text-xs text-[color:var(--sll-b-tx-200)]">
                  {mqSelected ? (
                    <span>
                      Selecionado: <strong className="text-[color:var(--sll-b-tx-100)]">{mqSelected.carrier} · {mqSelected.service_name}</strong> ({mqSelected.provider_label}) · <strong>{brl(mqSelected.price)}</strong>
                    </span>
                  ) : (
                    <span>Selecione uma opção de frete nos cards abaixo.</span>
                  )}
                </div>
              </SllField>

              <MultiQuotePanel
                quotes={mqQuotes}
                errors={mqErrors}
                selectedKey={mqSelected ? quoteKey(mqSelected) : null}
                onSelect={(q) => {
                  setMqSelected(q);
                  if (q.provider === 'melhor_envio' && Number(q.service_code) > 0) {
                    setServiceId(Number(q.service_code));
                  }
                }}
                onRefresh={() => void loadMultiQuote(true)}
                loading={mqLoading}
                cached={mqCached}
                expiresAt={mqExpiresAt}
                baselineProvider={mqBaseline}
              />
            </>
          )}
        </div>
      )}

      {effectiveTab === 'manual' && (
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

    <SllModal
      open={pixModalOpen && !!topupResult && topupResult.slug === 'pix'}
      onOpenChange={(o) => { if (!o) setPixModalOpen(false); }}
      title={`Pagar Pix · ${topupResult ? brl(topupResult.value) : ''}`}
      size="sm"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[color:var(--sll-b-brand)]">
            <Loader2 size={13} className="animate-spin" /> Aguardando pagamento...
          </span>
          <button type="button" onClick={() => setPixModalOpen(false)} className={sllBtnGhost}>
            Fechar
          </button>
        </div>
      }
    >
      {topupResult && (
        <div className="space-y-4 text-center">
          <p className="text-xs text-[color:var(--sll-text-muted)]">
            Escaneie o QR Code no app do seu banco ou copie a chave abaixo. O saldo cai direto na sua conta do <strong>Melhor Envio</strong>.
          </p>

          {topupResult.qrImg && (
            <div className="flex justify-center">
              <img
                src={topupResult.qrImg}
                alt="QR Code Pix"
                className="h-56 w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-sm"
              />
            </div>
          )}

          {topupResult.copyCode && (
            <div className="space-y-2 text-left">
              <label className="block text-[11px] font-bold uppercase tracking-wide text-[color:var(--sll-text-muted)]">
                Pix Copia e Cola
              </label>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={topupResult.copyCode}
                  className={sllFieldCls + ' !h-10 font-mono text-xs'}
                />
                <button
                  type="button"
                  onClick={() => void handleCopyCode(topupResult.copyCode!)}
                  className={sllBtnPrimary + ' !h-10 shrink-0 !px-3.5 !text-xs'}
                >
                  {copiedCode ? <Check size={14} /> : <Copy size={14} />}
                  {copiedCode ? 'Copiado' : 'Copiar'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </SllModal>
  </>
  );
}








