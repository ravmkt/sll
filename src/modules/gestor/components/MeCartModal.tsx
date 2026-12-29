import QRCode from 'qrcode';
import { useEffect, useMemo, useState } from 'react';
import {
  Barcode,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  QrCode,
  RefreshCw,
  ShoppingCart,
  Trash2,
  Wallet,
} from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { showError, showSuccess } from '@/utils/toast';
import {
  checkoutMeCart,
  clearMeCart,
  getMeBalance,
  listMeCart,
  removeMeCartItem,
  topupMeBalance,
} from '../services/etiquetas';
import type { MeCartItem } from '../services/etiquetas';

export type ShippingProviderKey = 'melhorenvio' | 'superfrete' | 'connectenvios';

export interface UnifiedCartItem extends MeCartItem {
  provider: ShippingProviderKey;
}

const PROVIDER_META: Record<ShippingProviderKey, { label: string; badgeCls: string }> = {
  melhorenvio: {
    label: 'Melhor Envio',
    badgeCls:
      'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/60',
  },
  superfrete: {
    label: 'SuperFrete',
    badgeCls:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
  },
  connectenvios: {
    label: 'Connect Envios',
    badgeCls:
      'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-800/60',
  },
};

const brl = (v: number) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function MeCartModal({
  open,
  storeId,
  onClose,
  onChanged,
}: {
  open: boolean;
  storeId: string;
  onClose: () => void;
  onChanged?: (count: number) => void;
}) {
  const [items, setItems] = useState<UnifiedCartItem[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [env, setEnv] = useState<string>('production');
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [payingProvider, setPayingProvider] = useState<ShippingProviderKey | null>(null);
  const [clearingProvider, setClearingProvider] = useState<ShippingProviderKey | null>(null);

  // Recarga de carteira do Melhor Envio
  const [walletIssue, setWalletIssue] = useState<{
    balance: number | null;
    required: number | null;
    missing: number | null;
  } | null>(null);
  const [topupMethod, setTopupMethod] = useState<'pix' | 'boleto'>('pix');
  const [topupAmount, setTopupAmount] = useState('');
  const [topupBusy, setTopupBusy] = useState(false);
  const [topupErr, setTopupErr] = useState('');
  const [topupResult, setTopupResult] = useState<{
    slug: 'pix' | 'boleto';
    value: number;
    qrImg: string | null;
    copyCode: string | null;
    linkUrl: string | null;
  } | null>(null);
  const [pixModalOpen, setPixModalOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const itemKey = (it: UnifiedCartItem) => `${it.provider}:${it.id}`;

  async function load() {
    if (!storeId) return;
    setLoading(true);
    try {
      const merged: UnifiedCartItem[] = [];
      const meRes = await listMeCart(storeId);
      setEnv(meRes.env || 'production');
      for (const it of meRes.items) {
        merged.push({ ...it, provider: 'melhorenvio' });
      }
      // Futuras integradoras (SuperFrete / Connect Envios) entram aqui no mesmo formato UnifiedCartItem

      setItems(merged);
      setSelected(new Set(merged.map(itemKey)));
      onChanged?.(merged.length);
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar o carrinho de etiquetas.');
    } finally {
      setHasLoaded(true);
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!open) { setHasLoaded(false); setItems([]); }
  }, [open]);

  useEffect(() => {
    if (open) {
      void load();
    } else {
      setWalletIssue(null);
      setTopupResult(null);
      setTopupErr('');
      setPixModalOpen(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, storeId]);

  // Polling automático de saldo enquanto aguarda confirmação do Pix/Boleto
  useEffect(() => {
    if (!open || !storeId || !walletIssue || !topupResult) return;
    const target = walletIssue.required ?? 0;
    let alive = true;
    const poll = async () => {
      try {
        const b = await getMeBalance(storeId);
        if (!alive) return;
        const bal = Number(b.balance ?? 0);
        const miss = target > 0 ? Math.max(0, Math.ceil(target - bal)) : 0;
        setWalletIssue((cur) => (cur ? { ...cur, balance: bal, missing: miss } : cur));
        if (target > 0 && bal >= target) {
          showSuccess(`Saldo confirmado (${brl(bal)}). Você já pode pagar as etiquetas!`);
          setPixModalOpen(false);
          setTopupResult(null);
          setWalletIssue(null);
        }
      } catch {
        // Silencioso durante polling
      }
    };
    const id = window.setInterval(() => {
      void poll();
    }, 5000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [open, storeId, walletIssue, topupResult]);

  const groups = useMemo(() => {
    const map = new Map<ShippingProviderKey, UnifiedCartItem[]>();
    for (const it of items) {
      const arr = map.get(it.provider) ?? [];
      arr.push(it);
      map.set(it.provider, arr);
    }
    return Array.from(map.entries()).map(([provider, list]) => {
      const selectedIds = list.filter((it) => selected.has(itemKey(it))).map((it) => it.id);
      const selectedTotal = list
        .filter((it) => selected.has(itemKey(it)))
        .reduce((s, it) => s + it.price, 0);
      const groupTotal = list.reduce((s, it) => s + it.price, 0);
      return { provider, list, selectedIds, selectedTotal, groupTotal };
    });
  }, [items, selected]);

  const grandTotal = useMemo(() => items.reduce((s, it) => s + it.price, 0), [items]);

  const toggle = (k: string) => {
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  async function handleRemove(it: UnifiedCartItem) {
    const k = itemKey(it);
    setBusyKey(k);
    try {
      if (it.provider === 'melhorenvio') {
        await removeMeCartItem(storeId, it.id);
      }
      showSuccess('Etiqueta removida do carrinho.');
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleClearProvider(provider: ShippingProviderKey) {
    setClearingProvider(provider);
    try {
      if (provider === 'melhorenvio') {
        const r = await clearMeCart(storeId, '', true);
        showSuccess(
          r.removed > 0
            ? `${r.removed} etiqueta(s) removida(s) de ${PROVIDER_META[provider].label}.`
            : `Carrinho de ${PROVIDER_META[provider].label} já está vazio.`,
        );
      }
      setWalletIssue(null);
      setTopupResult(null);
      setPixModalOpen(false);
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setClearingProvider(null);
    }
  }

  async function handleCheckoutProvider(
    provider: ShippingProviderKey,
    ids: string[],
    expectedTotal: number,
  ) {
    if (ids.length === 0) return;
    setPayingProvider(provider);
    try {
      if (provider === 'melhorenvio') {
        await checkoutMeCart(storeId, ids);
      }
      setWalletIssue(null);
      setTopupResult(null);
      setPixModalOpen(false);
      showSuccess(
        `${ids.length} etiqueta(s) paga(s) e gerada(s) em ${PROVIDER_META[provider].label}!`,
      );
      await load();
    } catch (e) {
      const msg = (e as Error).message || '';
      if (
        provider === 'melhorenvio' &&
        /saldo.*insuficiente|insufficient.*balance/i.test(msg)
      ) {
        const nums = Array.from(msg.matchAll(/R\$\s*([\d.,]+)/gi)).map((m) => {
          const raw = m[1];
          return raw.includes(',')
            ? Number(raw.replace(/\./g, '').replace(',', '.'))
            : Number(raw);
        });
        const bal = Number.isFinite(nums[0]) ? nums[0] : 0;
        const req = Number.isFinite(nums[1]) ? nums[1] : expectedTotal;
        const miss = Math.max(0, Math.ceil(req - bal));
        setWalletIssue({ balance: bal, required: req, missing: miss });
        setTopupAmount(String(miss > 0 ? miss : Math.ceil(expectedTotal || 50)));
        setTopupResult(null);
        setTopupErr('');
      } else {
        showError(msg);
      }
    } finally {
      setPayingProvider(null);
    }
  }

  async function handleGenerateTopup() {
    const parsedVal = Number(String(topupAmount).replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(parsedVal) || parsedVal < 1) {
      setTopupErr('Informe um valor válido (mínimo R$ 1,00).');
      return;
    }
    setTopupBusy(true);
    setTopupErr('');
    setCopiedCode(false);
    try {
      const res = await topupMeBalance(
        storeId,
        Math.round(parsedVal * 100) / 100,
        topupMethod,
      );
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
        (typeof inner.qrcode === 'string' &&
        !/^https?:\/\//i.test(inner.qrcode) &&
        inner.qrcode.length < 400
          ? inner.qrcode
          : null) ??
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
    } catch {
      showError('Não foi possível copiar automaticamente.');
    }
  }

  const walletUrl =
    env === 'sandbox'
      ? 'https://sandbox.melhorenvio.com.br/painel/carteira'
      : 'https://app.melhorenvio.com.br/melhor-carteira';

  return (
    <>
      <SllModal
        open={open}
        onOpenChange={(o) => {
          if (!o && !payingProvider && !clearingProvider) onClose();
        }}
        size="lg"
        title="Carrinho de etiquetas"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void load()}
              className={sllBtnGhost}
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              Atualizar
            </button>

            <div className="flex items-center gap-3">
              {items.length > 0 && (
                <span className="text-xs text-slate-500">
                  Total geral:{' '}
                  <b className="text-sm text-slate-900 dark:text-slate-100">
                    {brl(grandTotal)}
                  </b>
                </span>
              )}
              <button type="button" onClick={onClose} className={sllBtnGhost}>
                Fechar
              </button>
            </div>
          </div>
        }
      >
        {(loading || !hasLoaded) && items.length === 0 ? (
          <div className="flex items-center justify-center py-10 text-sm text-slate-500">
            <Loader2
              size={18}
              className="mr-2 animate-spin text-[color:var(--sll-b-brand)]"
            />
            Consultando etiquetas pendentes...
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 py-10 text-center text-sm text-slate-500 dark:border-slate-700">
            Nenhuma etiqueta pendente no carrinho.
          </div>
        ) : (
          <div className="space-y-4">
            {walletIssue && (
              <div className="space-y-3 rounded-xl border border-amber-300/80 bg-amber-50/70 p-4 text-xs dark:border-amber-700/60 dark:bg-amber-950/30">
                <div className="flex items-start gap-2.5">
                  <Wallet
                    size={18}
                    className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400"
                  />
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-amber-900 dark:text-amber-200">
                      Saldo insuficiente na sua carteira do Melhor Envio
                    </p>
                    <p className="text-amber-800 dark:text-amber-300">
                      O saldo recarregado cai diretamente na{' '}
                      <strong>sua conta do Melhor Envio</strong>.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-lg border border-amber-200/80 bg-[color:var(--sll-b-bg-0)] p-2.5 text-center dark:border-amber-800/50">
                  <div>
                    <div className="text-[10px] font-bold uppercase text-[color:var(--sll-text-muted)]">
                      Saldo atual
                    </div>
                    <div className="mt-0.5 text-sm font-black text-[color:var(--sll-text)]">
                      {walletIssue.balance != null ? brl(walletIssue.balance) : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase text-[color:var(--sll-text-muted)]">
                      Etiquetas
                    </div>
                    <div className="mt-0.5 text-sm font-black text-[color:var(--sll-text)]">
                      {walletIssue.required != null ? brl(walletIssue.required) : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase text-[color:var(--sll-text-muted)]">
                      Falta
                    </div>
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
                        Boletos costumam levar de 1 a 3 dias úteis para compensar no Melhor Envio.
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

                    {topupErr && (
                      <p className="text-xs font-semibold text-rose-600">{topupErr}</p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={topupBusy}
                        onClick={() => void handleGenerateTopup()}
                        className={sllBtnPrimary + ' !py-2 !text-xs'}
                      >
                        {topupBusy ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : topupMethod === 'pix' ? (
                          <QrCode size={14} />
                        ) : (
                          <Barcode size={14} />
                        )}
                        {topupMethod === 'pix' ? 'Gerar Pix' : 'Gerar boleto'}
                      </button>
                      <a
                        href={walletUrl}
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
                        {topupResult.slug === 'pix' ? 'Pix gerado' : 'Boleto gerado'} ·{' '}
                        {brl(topupResult.value)}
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
                        onClick={() => {
                          setTopupResult(null);
                          setTopupErr('');
                        }}
                        className={sllBtnGhost + ' !py-1.5 !text-xs'}
                      >
                        Alterar valor / forma
                      </button>
                      <a
                        href={walletUrl}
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

            {groups.length > 1 && (
              <div className="flex flex-wrap gap-2">
                {groups.map((g) => (
                  <span
                    key={g.provider}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${PROVIDER_META[g.provider].badgeCls}`}
                  >
                    {PROVIDER_META[g.provider].label}: {g.list.length} · {brl(g.groupTotal)}
                  </span>
                ))}
              </div>
            )}

            {groups.map((g) => {
              const meta = PROVIDER_META[g.provider];
              const isPaying = payingProvider === g.provider;
              const isClearing = clearingProvider === g.provider;
              return (
                <section
                  key={g.provider}
                  className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-700 dark:bg-slate-800/60">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold ${meta.badgeCls}`}
                      >
                        {meta.label}
                      </span>
                      <span className="text-xs text-slate-500">
                        {g.list.length} etiqueta(s) · <b>{brl(g.groupTotal)}</b>
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isClearing || isPaying}
                        onClick={() => void handleClearProvider(g.provider)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:hover:bg-rose-950/40"
                      >
                        {isClearing ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <Trash2 size={12} />
                        )}
                        Limpar
                      </button>
                      <button
                        type="button"
                        disabled={isPaying || isClearing || g.selectedIds.length === 0}
                        onClick={() =>
                          void handleCheckoutProvider(
                            g.provider,
                            g.selectedIds,
                            g.selectedTotal,
                          )
                        }
                        className={sllBtnPrimary + ' !px-3 !py-1.5 !text-xs'}
                      >
                        {isPaying ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <ShoppingCart size={13} />
                        )}
                        Pagar {meta.label}{' '}
                        {g.selectedIds.length > 0
                          ? `(${g.selectedIds.length}) · ${brl(g.selectedTotal)}`
                          : ''}
                      </button>
                    </div>
                  </div>

                  <ul className="divide-y divide-slate-200 dark:divide-slate-700">
                    {g.list.map((it) => {
                      const k = itemKey(it);
                      const checked = selected.has(k);
                      return (
                        <li key={k} className="flex items-center gap-3 px-4 py-3 text-sm">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggle(k)}
                            className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-bold text-slate-800 dark:text-slate-100">
                              {it.recipient_name}
                              {it.recipient_city ? (
                                <span className="ml-1.5 text-xs font-normal text-slate-500">
                                  · {it.recipient_city}
                                </span>
                              ) : null}
                            </div>
                            <div className="truncate text-xs text-slate-500">
                              {it.service_name}
                              {it.invoice_key
                                ? ` · NF-e ...${it.invoice_key.slice(-8)}`
                                : ''}
                            </div>
                          </div>
                          <div className="shrink-0 text-right font-bold text-slate-800 dark:text-slate-100">
                            {brl(it.price)}
                          </div>
                          <button
                            type="button"
                            title="Remover do carrinho"
                            disabled={busyKey === k}
                            onClick={() => void handleRemove(it)}
                            className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                          >
                            {busyKey === k ? (
                              <Loader2 size={15} className="animate-spin" />
                            ) : (
                              <Trash2 size={15} />
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </SllModal>

      <SllModal
        open={pixModalOpen && !!topupResult && topupResult.slug === 'pix'}
        onOpenChange={(o) => {
          if (!o) setPixModalOpen(false);
        }}
        title={`Pagar Pix · ${topupResult ? brl(topupResult.value) : ''}`}
        size="sm"
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[color:var(--sll-b-brand)]">
              <Loader2 size={13} className="animate-spin" /> Aguardando pagamento...
            </span>
            <button
              type="button"
              onClick={() => setPixModalOpen(false)}
              className={sllBtnGhost}
            >
              Fechar
            </button>
          </div>
        }
      >
        {topupResult && (
          <div className="space-y-4 text-center">
            <p className="text-xs text-[color:var(--sll-text-muted)]">
              Escaneie o QR Code no app do seu banco ou copie a chave abaixo. O saldo cai
              direto na sua conta do <strong>Melhor Envio</strong>.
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
