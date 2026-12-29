import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  ArrowLeftRight, Banknote, ChevronDown, ChevronRight, CreditCard, Loader2, Minus, Package, Plus, QrCode,
  Receipt as ReceiptIcon, Trash2, UserPlus, Wifi, WifiOff, X,
} from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { SllField, SllSearch, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { listProducts } from '@/services/productsService';
import type { CatalogProduct } from '@/services/productsService';
import { hasRealVariants, listVariantsByProduct, variantLabel } from '@/components/products/variantsData';
import type { VariantRow } from '@/components/products/variantsData';
import { showError, showSuccess } from '@/utils/toast';
import { brl } from '../services/clientes';
import { METHOD_LABEL } from '../services/financeiro';
import type { FinConfig, FinMethodKey } from '../services/financeiro';
import { createPdvSale, newSaleKey } from '../services/pdv';
import type { PdvMethod } from '../services/pdv';
import { isContingency, usePdvNet } from '../services/pdvNet';
import { cashCurrent } from '@/modules/pdv/services/caixa';
import { cacheKeys, countQueue, loadCache, saveCache } from '../services/pdvOffline';
import { companyBriefCached, finCached, loadSnapshot, saveSnapshot } from '../services/pdvCache';
import {
  buildReceiptHtml, installmentOptions, loadStockByWarehouse, norm, parseMoney, r2, searchCustomers,
} from '../services/pdvVenda';
import type { CustomerHit, Receipt, StockMap } from '../services/pdvVenda';
import type { SaleOrigin } from '../services/canaisVenda';
import PdvChannelPicker from '../components/PdvChannelPicker';
import { listChannelLinks } from '../services/vinculos';
import PdvFreightQuote, { type FreightPick } from '../components/PdvFreightQuote';
import PdvCustomerAddress from '../components/PdvCustomerAddress';
import CustomerDialog from '../components/CustomerDialog';
import PdvPixQr from '../components/PdvPixQr';
import PdvAsaasChargeModal from '../components/PdvAsaasChargeModal';
import { startAsaasSale } from '../services/asaasCharge';
import { getBaasStatus } from '../services/asaasBaas';
import type { AsaasPending } from '../services/asaasCharge';
import { pixEffectiveCached } from '../services/pdvPix';
import { useGestorAccess } from '../hooks/useGestorAccess';
import {
  CUSTOMER_FIELD_LABEL, canDiscount, canNote, canShipping, freeShipping, maxDiscount, missingCustomerFields, usePdvRules,
} from '../services/pdvSettings';

const sb: any = supabase;

type Line = { variantId: string; name: string; sku: string; price: number; qty: number; image?: string | null };
type NewCust = { name: string; phone: string; document: string };
type DoneInfo = { queued: boolean; provisional: string | null };
type PayRow = { id: string; method: FinMethodKey; amount: string; installments: number; cashGiven: string };

const PAGE = 40;

const PAY_ICON: Record<string, LucideIcon> = {
  cash: Banknote, pix: QrCode, debit: CreditCard, credit: CreditCard, transfer: ArrowLeftRight, receivable: ReceiptIcon,
};

const SHORT_METHOD_LABEL: Record<FinMethodKey, string> = {
  cash: 'Dinheiro',
  pix: 'Pix',
  debit: 'Débito',
  credit: 'Crédito',
  transfer: 'Transferência',
  receivable: 'A prazo',
  boleto: 'Boleto',
};

const fmtInputMoney = (n: number): string => (n > 0 ? r2(n).toFixed(2).replace('.', ',') : '');

const qtyBtn =
  'inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-[color:var(--sll-b-bd-200)] text-[color:var(--sll-b-tx-300)] transition hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)] disabled:cursor-not-allowed disabled:opacity-40';

export default function PdvPage() {
  const { can, isManager: accMgr } = useGestorAccess();
  const { storeId, loading: lojaLoading } = useLoja();
  const net = usePdvNet();
  const { rules: rawRules } = usePdvRules(storeId);
  const mgr = !!accMgr || rawRules.is_manager;
  const rules = useMemo(() => ({ ...rawRules, is_manager: mgr }), [rawRules, mgr]);

  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [variants, setVariants] = useState<Map<string, VariantRow[]>>(new Map());
  const [stock, setStock] = useState<StockMap>(new Map());
  const [loading, setLoading] = useState(true);

  const [channel, setChannel] = useState('');
  const [chProdMap, setChProdMap] = useState(() => new Map<string, Set<string>>());

  useEffect(() => {
    if (!storeId) return;
    let on = true;
    const cacheKey = 'sll_pdv_ch_links:' + storeId;
    const buildMap = (rows: { product_id: string; channel: string }[]) => {
      const m = new Map<string, Set<string>>();
      for (const r of rows) {
        const ch = String(r.channel || '').trim().toLowerCase();
        if (!ch || !r.product_id) continue;
        let s = m.get(ch);
        if (!s) { s = new Set<string>(); m.set(ch, s); }
        s.add(r.product_id);
      }
      return m;
    };
    listChannelLinks(storeId)
      .then((rows) => {
        if (!on) return;
        setChProdMap(buildMap(rows));
        try { localStorage.setItem(cacheKey, JSON.stringify(rows.map((r) => ({ product_id: r.product_id, channel: r.channel })))); } catch {}
      })
      .catch(() => {
        if (!on) return;
        try {
          const raw = localStorage.getItem(cacheKey);
          if (raw) setChProdMap(buildMap(JSON.parse(raw)));
        } catch {}
      });
    return () => { on = false; };
  }, [storeId]);
  const [warehouse, setWarehouse] = useState<string | null>(null);
  const [origin, setOrigin] = useState<SaleOrigin>('balcao');
  const [fin, setFin] = useState<FinConfig | null>(null);
  const [baasApproved, setBaasApproved] = useState(false);
  const [source, setSource] = useState<'online' | 'cache'>('online');
  const [cachedAt, setCachedAt] = useState<number | null>(null);
  const [flat, setFlat] = useState<Record<string, number> | null>(null);

  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [popCounts, setPopCounts] = useState<Record<string, number>>(() => ({}));

  useEffect(() => {
    if (!storeId) return;
    try {
      const raw = localStorage.getItem('sll_pdv_pop:' + storeId);
      setPopCounts(raw ? JSON.parse(raw) : {});
    } catch {
      setPopCounts({});
    }
  }, [storeId]);

  const bumpPop = useCallback((productId: string) => {
    if (!storeId || !productId) return;
    setPopCounts((prev) => {
      const next = { ...prev, [productId]: (prev[productId] ?? 0) + 1 };
      try { localStorage.setItem('sll_pdv_pop:' + storeId, JSON.stringify(next)); } catch {}
      return next;
    });
  }, [storeId]);

  useEffect(() => {
    if (!searchOpen) return;
    const onDocDown = (e: MouseEvent) => {
      const el = e.target as HTMLElement | null;
      if (!el?.closest?.('#pdv-search-wrap')) setSearchOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [searchOpen]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(PAGE);
  const [quickPickId, setQuickPickId] = useState<string | null>(null);

  const [cart, setCart] = useState<Line[]>([]);
  const [customer, setCustomer] = useState<CustomerHit | null>(null);
  const [pendingCust, setPendingCust] = useState<NewCust | null>(null);
  const [custTerm, setCustTerm] = useState('');
  const [hits, setHits] = useState<CustomerHit[]>([]);
  const [newCust, setNewCust] = useState<NewCust | null>(null);
  const [custBusy, setCustBusy] = useState(false);
  const [newCustModalOpen, setNewCustModalOpen] = useState(false);
  const [editingCustId, setEditingCustId] = useState<string | null>(null);
  const [addrRefreshKey, setAddrRefreshKey] = useState(0);

  const [note, setNote] = useState('');
  const [discount, setDiscount] = useState('');
  const [shipping, setShipping] = useState('');
  const [custZip, setCustZip] = useState('');
  useEffect(() => { if (!customer) setCustZip(''); }, [customer]);
  const [payRows, setPayRows] = useState<PayRow[]>([]);
  const [freightPick, setFreightPick] = useState<FreightPick | null>(null);
  const [asaasCharge, setAsaasCharge] = useState<AsaasPending | null>(null);

  useEffect(() => {
    if (!storeId) { setBaasApproved(false); return; }
    let on = true;
    getBaasStatus(storeId)
      .then((st) => { if (on) setBaasApproved(!!(st?.exists && st.kyc_status === 'APPROVED')); })
      .catch(() => { if (on) setBaasApproved(false); });
    return () => { on = false; };
  }, [storeId]);

  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Receipt | null>(null);
  const [doneInfo, setDoneInfo] = useState<DoneInfo | null>(null);
  const [tick, setTick] = useState(0);
  const idem = useRef(newSaleKey());

  const load = useCallback(async () => {
    if (lojaLoading) return;
    if (!storeId) { setProducts([]); setLoading(false); return; }
    setLoading(true);
    const useCache = async (): Promise<boolean> => {
      const snap = await loadSnapshot(storeId);
      if (!snap) return false;
      setProducts(snap.products);
      setVariants(snap.variants);
      setStock(snap.stock);
      setCachedAt(snap.savedAt);
      setSource('cache');
      return true;
    };
    try {
      if (!navigator.onLine || (isContingency() && (await loadSnapshot(storeId)))) {
        if (!(await useCache())) showError('Sem conexão e sem catálogo salvo neste aparelho. Conecte-se uma vez para baixar o catálogo.');
        return;
      }
      try {
        const [p, v] = await Promise.all([listProducts(storeId), listVariantsByProduct(storeId)]);
        const pList = Array.isArray(p) ? p : Array.isArray((p as any)?.items) ? (p as any).items : [];
        const active = pList.filter((x: CatalogProduct) => !!x.active);
        let st: StockMap = new Map();
        try { st = await loadStockByWarehouse(storeId); } catch { /* segue sem estoque por depósito */ }
        setProducts(active);
        setVariants(v);
        setStock(st);
        setSource('online');
        setCachedAt(null);
        void saveSnapshot(storeId, active, v, st);
        void companyBriefCached(storeId);
      } catch (e) {
        if (await useCache()) return;
        console.error('[PDV]', e);
        showError('Erro ao carregar os produtos.');
      }
    } finally {
      setLoading(false);
    }
  }, [storeId, lojaLoading]);

  useEffect(() => { if (!lojaLoading) void load(); }, [lojaLoading, load]);

  useEffect(() => {
    if (!storeId || !channel) return;
    let on = true;
    finCached(storeId, channel)
      .then((c) => {
        if (!on) return;
        if (c) setFin(c);
        else showError('Sem conexão e sem formas de pagamento salvas para esta loja. Conecte-se uma vez.');
      })
      .catch((e) => { if (on) showError((e as Error).message); });
    return () => { on = false; };
  }, [storeId, channel, source]);

  // busca de clientes: só com conexão
  useEffect(() => {
    const t = custTerm.trim();
    if (!storeId || t.length < 2 || customer || net.contingency) { setHits([]); return; }
    const h = setTimeout(() => {
      searchCustomers(storeId, t).then(setHits).catch((e) => { console.error('[PDV] busca de cliente', e); setHits([]); });
    }, 300);
    return () => clearTimeout(h);
  }, [custTerm, storeId, customer, net.contingency]);

  const stockOf = useCallback((v: VariantRow): number => {
    if (source === 'cache' && flat) return Number(flat[v.id] ?? 0);
    const m = stock.get(v.id);
    if (warehouse && m) return Number(m[warehouse] ?? 0);
    return v.stock;
  }, [stock, warehouse, source, flat]);

  // voltou a conexão ou a fila sincronizou: recarrega do servidor
  useEffect(() => {
    const h = () => { if (storeId) void load(); };
    window.addEventListener('online', h);
    window.addEventListener('sll-pdv-synced', h);
    return () => {
      window.removeEventListener('online', h);
      window.removeEventListener('sll-pdv-synced', h);
    };
  }, [storeId, load]);

  // saiu da contingência: recarrega do servidor
  useEffect(() => {
    if (!net.contingency && source === 'cache' && storeId) void load();
  }, [net.contingency, source, storeId, load]);

  // guarda o caixa aberto para liberar a venda offline
  useEffect(() => {
    if (!storeId || !channel || net.contingency) return;
    cashCurrent(storeId, channel)
      .then((s) => saveCache(cacheKeys.cash(storeId), s ? { id: s.id } : null))
      .catch(() => undefined);
  }, [storeId, channel, source, net.contingency]);

  // guarda a chave Pix do canal neste aparelho: o QR funciona offline
  useEffect(() => {
    if (!storeId || !channel || net.contingency) return;
    void pixEffectiveCached(storeId, channel).catch(() => undefined);
  }, [storeId, channel, source, net.contingency]);

  // saldo por variação do depósito escolhido (base das travas offline)
  useEffect(() => {
    if (!storeId) return;
    const key = cacheKeys.stock(storeId, warehouse);
    if (source === 'online') {
      if (variants.size === 0) return;
      setFlat(null);
      const m: Record<string, number> = {};
      variants.forEach((vs) => vs.forEach((v) => {
        const w = stock.get(v.id);
        m[v.id] = warehouse && w ? Number(w[warehouse] ?? 0) : v.stock;
      }));
      void countQueue().then((n) => { if (n === 0) void saveCache(key, m); });
    } else {
      void loadCache<Record<string, number>>(key).then((c) => setFlat(c ? c.value : null));
    }
  }, [storeId, warehouse, source, variants, stock, tick]);

  // ---------- catalogo ----------
  const q = search.trim();
  const showList = searchOpen || q.length > 0;

  const list = useMemo(() => {
    if (!showList) return [];
    const t = norm(q);
    const chKey = channel.trim().toLowerCase();
    const allowedIds = chKey ? chProdMap.get(chKey) : null;
    return products
      .filter((p) => {
        if (chKey && (!allowedIds || !allowedIds.has(p.id))) return false;
        const vs = Array.isArray(variants.get(p.id)) ? (variants.get(p.id) as VariantRow[]) : [];
        if (vs.length === 0) return false;
        if (!t) return true;
        return norm(p.name).includes(t) || norm(p.category).includes(t) || norm(p.sku).includes(t)
          || vs.some((v) => norm(variantLabel(v)).includes(t) || norm(v.sku).includes(t));
      })
      .sort((a, b) => {
        const diff = (popCounts[b.id] ?? 0) - (popCounts[a.id] ?? 0);
        if (diff !== 0) return diff;
        return a.name.localeCompare(b.name, 'pt-BR');
      });
  }, [products, variants, q, showList, channel, chProdMap, popCounts]);

    // Atalhos rápidos por Produto Pai (até 6 produtos distintos com foto e estoque)
  const quickCards = useMemo(() => {
    const out: {
      id: string;
      product: CatalogProduct;
      variants: VariantRow[];
      multi: boolean;
      title: string;
      price: number;
      minPrice: number;
      maxPrice: number;
      image: string | null;
      totalStock: number;
    }[] = [];
    if (!Array.isArray(products) || !(variants instanceof Map)) return out;
    const chKey = channel.trim().toLowerCase();
    const allowedIds = chKey ? chProdMap.get(chKey) : null;
    for (const p of products) {
      if (chKey && (!allowedIds || !allowedIds.has(p.id))) continue;
      const rawVs = variants.get(p.id);
      const vs = Array.isArray(rawVs) ? rawVs : [];
      if (vs.length === 0) continue;
      const inStockVs = vs.filter((v) => stockOf(v) > 0);
      if (inStockVs.length === 0) continue;
      const multi = hasRealVariants(vs);
      const prices = inStockVs.map((v) => Number(v.price ?? p.price ?? 0));
      const minPrice = Math.min(...prices);
      const maxPrice = Math.max(...prices);
      const totalStock = inStockVs.reduce((s, v) => s + stockOf(v), 0);
      const image = p.image_url || inStockVs.find((v) => !!v.image_url)?.image_url || null;
      out.push({
        id: p.id,
        product: p,
        variants: vs,
        multi,
        title: p.name,
        price: minPrice,
        minPrice,
        maxPrice,
        image,
        totalStock,
      });
      if (out.length >= 6) break;
    }
    return out;
  }, [products, variants, stockOf, channel, chProdMap]);

  useEffect(() => { setLimit(PAGE); }, [search]);

  const toggleOpen = (id: string) =>
    setOpen((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  // ---------- carrinho ----------
  const addVariant = (p: CatalogProduct, v: VariantRow) => {
    bumpPop(p.id);
    const avail = stockOf(v);
    if (avail <= 0) { showError('Sem estoque.'); return; }
    const price = v.price ?? p.price ?? 0;
    const name = hasRealVariants(variants.get(p.id)) ? `${p.name} — ${variantLabel(v)}` : p.name;
    setCart((prev) => {
      const cur = prev.find((l) => l.variantId === v.id);
      if (cur) {
        if (cur.qty + 1 > avail) { showError('Estoque insuficiente.'); return prev; }
        return prev.map((l) => (l.variantId === v.id ? { ...l, qty: l.qty + 1 } : l));
      }
      return [...prev, { variantId: v.id, name, sku: v.sku, price: Number(price), qty: 1, image: v.image_url || p.image_url || null }];
    });
    setSearch(''); setSearchOpen(false);
    setOpen(new Set());
    setQuickPickId(null);
  };

  const variantById = useMemo(() => {
    const m = new Map<string, VariantRow>();
    variants.forEach((vs) => vs.forEach((v) => m.set(v.id, v)));
    return m;
  }, [variants]);

  const changeQty = (id: string, delta: number) => {
    const v = variantById.get(id);
    setCart((prev) => prev.flatMap((l) => {
      if (l.variantId !== id) return [l];
      const next = l.qty + delta;
      if (next <= 0) return [];
      if (v && next > stockOf(v)) { showError('Estoque insuficiente.'); return [l]; }
      return [{ ...l, qty: next }];
    }));
  };

  // ---------- cotação de frete (Melhor Envio) ----------
  const quoteItems = useMemo(() => {
    const owner = new Map<string, string>();
    variants.forEach((vs, pid) => vs.forEach((v) => owner.set(v.id, pid)));
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    return cart.flatMap((l) => {
      const pid = owner.get(l.variantId);
      if (!pid) return [];
      return [{ product_id: pid, variant_id: uuid.test(l.variantId) ? l.variantId : null, quantity: l.qty, unit_value: l.price }];
    });
  }, [cart, variants]);

  // ---------- regras do gestor ----------
  const showDisc = canDiscount(rules);
  const showShip = canShipping(rules);
  const freeShip = freeShipping(rules);
  const showNote = canNote(rules);

  useEffect(() => { if (!showDisc && discount) setDiscount(''); }, [showDisc, discount]);
  useEffect(() => { if (!showShip && shipping) setShipping(''); }, [showShip, shipping]);
  useEffect(() => { if (!showNote && note) setNote(''); }, [showNote, note]);

  // ---------- valores ----------
  const totalItemsQty = cart.reduce((s, l) => s + l.qty, 0);
  const subtotal = r2(cart.reduce((s, l) => s + l.price * l.qty, 0));
  const maxD = maxDiscount(rules, subtotal);
  // Hierarquia: vazio => autoDiscount = true; "0" => autoDiscount = false (anula desconto do meio); > 0 => manual apenas
  const discountTrimmed = discount.trim();
  const manualDisc = parseMoney(discount);
  const autoDiscountActive = discountTrimmed === '';
  const ship = parseMoney(shipping);
  const merchNet = r2(Math.max(subtotal - manualDisc, 0));
  const preTotal = r2(merchNet + ship);

  const methods = useMemo<FinMethodKey[]>(
    () => (Array.isArray(fin?.methods) ? fin.methods : []).filter((m) => m.enabled && m.scope !== 'ecommerce' && (m.method !== 'boleto' || baasApproved || (fin?.gateway_provider === 'asaas' && !!fin?.gateways.some((g) => g.provider === 'asaas' && g.enabled && g.has_secret)))).map((m) => m.method),
    [fin, baasApproved],
  );

  const methodDiscountPctMap = useMemo(() => {
    const m = new Map<FinMethodKey, number>();
    for (const item of (Array.isArray(fin?.methods) ? fin.methods : [])) {
      if (item.enabled && item.scope !== 'ecommerce') {
        m.set(item.method, Number(item.discount_pct || 0));
      }
    }
    return m;
  }, [fin]);

  useEffect(() => {
    if (methods.length === 0) return;
    setPayRows((prev) => {
      if (prev.length === 0) {
        return [{ id: crypto.randomUUID(), method: methods[0], amount: fmtInputMoney(preTotal), installments: 1, cashGiven: '' }];
      }
      return prev.map((r) => (methods.includes(r.method) ? r : { ...r, method: methods[0], installments: 1 }));
    });
  }, [methods]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setPayRows((prev) => {
      if (prev.length !== 1) return prev;
      const target = fmtInputMoney(preTotal);
      if (prev[0].amount === target) return prev;
      return [{ ...prev[0], amount: target }];
    });
  }, [preTotal]);

  const isSplit = payRows.length > 1;
  const singleMethod = payRows.length === 1 ? payRows[0].method : null;

  const manualMethods = useMemo<FinMethodKey[]>(
    () => methods.filter((m) => m !== 'boleto'),
    [methods],
  );

  const asaasReady = baasApproved || (!!fin && fin.gateway_provider === 'asaas'
    && (Array.isArray(fin.gateways) ? fin.gateways : []).some((g) => g.provider === 'asaas' && g.enabled && g.has_secret));
  const pixViaGateway = (fin?.pix_mode ?? 'gateway') === 'gateway';
  const isRowAsaas = (m: FinMethodKey) =>
    asaasReady && !net.contingency && ((m === 'pix' && pixViaGateway) || m === 'credit' || m === 'boleto');
  const hasAsaasLine = payRows.some((r) => isRowAsaas(r.method));
  const useAsaas = hasAsaasLine;

  const computedPayments = useMemo(() => {
    const creditFees = (Array.isArray(fin?.effective_fees) ? fin.effective_fees : Array.isArray(fin?.fees) ? fin.fees : []).filter((f) => f.method === 'credit');
    let mRem = merchNet;
    let bRem = preTotal;

    return payRows.map((row, idx) => {
      const isLast = idx === payRows.length - 1;
      const gross = payRows.length === 1 ? preTotal : parseMoney(row.amount);
      const pct = autoDiscountActive && merchNet > 0 ? (methodDiscountPctMap.get(row.method) ?? 0) : 0;

      let merchPart = 0;
      if (merchNet > 0 && preTotal > 0 && gross > 0) {
        if (isLast && Math.abs(gross - bRem) < 0.015) {
          merchPart = Math.max(mRem, 0);
        } else {
          merchPart = Math.min(mRem, r2(merchNet * (gross / preTotal)));
        }
      }
      mRem = r2(mRem - merchPart);
      bRem = r2(bRem - gross);

      const methodDisc = pct > 0 && merchPart > 0 ? Math.min(merchPart, r2(merchPart * (pct / 100))) : 0;
      const netAmount = r2(Math.max(gross - methodDisc, 0));

      const gwInterestMode = fin?.gateway_provider === 'asaas' || fin?.settings.fees_source === 'gateway';
      const opts = fin && row.method === 'credit'
        ? installmentOptions(
          netAmount > 0 ? netAmount : 0,
          fin.settings.max_installments,
          fin.settings.max_interest_free,
          fin.settings.min_installment_value,
          creditFees,
          gwInterestMode,
        )
        : [];
      const instValid = row.method === 'credit' ? Math.min(Math.max(1, row.installments), Math.max(1, opts.length)) : 1;
      const pickedOpt = row.method === 'credit' ? opts[instValid - 1] : undefined;
      const charged = pickedOpt ? pickedOpt.total : netAmount;
      const interest = r2(charged - netAmount);
      const givenN = row.method === 'cash' ? parseMoney(row.cashGiven) : 0;
      const change = row.method === 'cash' && givenN > 0 ? r2(Math.max(givenN - netAmount, 0)) : 0;

      return {
        ...row,
        gross,
        pct,
        merchPart,
        methodDisc,
        netAmount,
        opts,
        instValid,
        pickedOpt,
        charged,
        interest,
        givenN,
        change,
      };
    });
  }, [payRows, fin, merchNet, preTotal, autoDiscountActive, methodDiscountPctMap]);

  const methodDiscTotal = r2(computedPayments.reduce((s, p) => s + p.methodDisc, 0));
  const totalDiscDisplay = r2(manualDisc + methodDiscTotal);
  const total = r2(Math.max(preTotal - methodDiscTotal, 0));
  const interest = r2(computedPayments.reduce((s, p) => s + p.interest, 0));
  const charged = r2(total + interest);
  const change = r2(computedPayments.reduce((s, p) => s + p.change, 0));
  const grossAllocated = r2(computedPayments.reduce((s, p) => s + p.gross, 0));
  const grossRemaining = r2(preTotal - grossAllocated);

  const addPaymentLine = () => {
    const pool = manualMethods.length ? manualMethods : methods;
    if (pool.length === 0) return;
    const used = new Set(payRows.map((r) => r.method));
    const nextMethod = pool.find((m) => !used.has(m)) ?? pool[0];
    setPayRows((prev) => {
      const rem = r2(preTotal - prev.reduce((s, r) => s + parseMoney(r.amount), 0));
      return [
        ...prev.map((r) => (r.method === 'boleto' ? { ...r, method: nextMethod, installments: 1 } : r)),
        { id: crypto.randomUUID(), method: nextMethod, amount: fmtInputMoney(Math.max(rem, 0)), installments: 1, cashGiven: '' },
      ];
    });
  };

  const removePaymentLine = (id: string) => {
    setPayRows((prev) => {
      const next = prev.filter((r) => r.id !== id);
      if (next.length === 1) {
        return [{ ...next[0], amount: fmtInputMoney(preTotal) }];
      }
      return next;
    });
  };

  const updatePaymentLine = (id: string, patch: Partial<PayRow>) => {
    setPayRows((prev) => {
      const next = prev.map((r) => {
        if (r.id !== id) return r;
        const updated = { ...r, ...patch };
        if (patch.method && patch.method !== 'credit') updated.installments = 1;
        if (patch.method && patch.method !== 'cash') updated.cashGiven = '';
        return updated;
      });
      if (patch.amount !== undefined && next.length > 1) {
        const editedIdx = next.findIndex((r) => r.id === id);
        const targetIdx = editedIdx === next.length - 1 ? 0 : next.length - 1;
        const otherSum = r2(next.reduce((s, r, idx) => (idx === targetIdx ? s : s + parseMoney(r.amount)), 0));
        const rem = r2(Math.max(preTotal - otherSum, 0));
        next[targetIdx] = { ...next[targetIdx], amount: fmtInputMoney(rem) };
      }
      return next;
    });
  };

  const fillRemainingOnLine = (id: string) => {
    setPayRows((prev) => {
      const others = r2(prev.filter((r) => r.id !== id).reduce((s, r) => s + parseMoney(r.amount), 0));
      const rem = r2(Math.max(preTotal - others, 0));
      return prev.map((r) => (r.id === id ? { ...r, amount: fmtInputMoney(rem) } : r));
    });
  };

  const clearSale = () => {
    setCart([]); setCustomer(null); setPendingCust(null); setCustTerm(''); setNewCust(null); setNote('');
    setDiscount(''); setShipping(''); setFreightPick(null); setSearch(''); setSearchOpen(false); setOpen(new Set()); setQuickPickId(null);
    setPayRows(methods.length ? [{ id: crypto.randomUUID(), method: methods[0], amount: '', installments: 1, cashGiven: '' }] : []);
  };

  // ---------- cliente ----------
  const saveNewCustomer = async () => {
    if (!storeId || !newCust) return;
    const miss = missingCustomerFields(rules, { name: newCust.name, document: newCust.document, phone: newCust.phone });
    if (miss.length) { showError('Informe: ' + miss.map((m) => CUSTOMER_FIELD_LABEL[m]).join(', ') + '.'); return; }
    if (net.contingency || !navigator.onLine) {
      setPendingCust(newCust); setNewCust(null); setCustTerm('');
      showSuccess('Cliente anotado. Os dados seguem com a venda.');
      return;
    }
    setCustBusy(true);
    try {
      const onlyDigits = (v: string | null | undefined) => String(v ?? '').replace(/\D/g, '');
      const cpfDigits = onlyDigits(newCust.document);
      const phoneDigits = onlyDigits(newCust.phone);
      const phoneTail = phoneDigits.length >= 10 ? phoneDigits.slice(-11) : phoneDigits;

      if (cpfDigits.length === 11 || phoneTail.length >= 10) {
        const orFilters: string[] = [];
        if (cpfDigits.length === 11) {
          const masked = `${cpfDigits.slice(0, 3)}.${cpfDigits.slice(3, 6)}.${cpfDigits.slice(6, 9)}-${cpfDigits.slice(9)}`;
          orFilters.push(`document.ilike.%${cpfDigits}%`, `document.ilike.%${masked}%`);
        }
        if (phoneTail.length >= 10) {
          const last8 = phoneTail.slice(-8);
          const part1 = last8.slice(0, 4);
          const part2 = last8.slice(4);
          orFilters.push(`phone.ilike.%${last8}%`, `phone.ilike.%${part1}-${part2}%`);
        }

        const { data: existingList, error: checkErr } = await sb
          .from('customers')
          .select('id, name, document, phone')
          .eq('store_id', storeId)
          .or(orFilters.join(','))
          .limit(20);

        if (checkErr) throw new Error(checkErr.message);

        const matches = (existingList ?? []) as { id: string; name: string | null; document: string | null; phone: string | null }[];
        const cpfHit = cpfDigits.length === 11
          ? matches.find((c) => onlyDigits(c.document) === cpfDigits)
          : undefined;
        const phoneHit = phoneTail.length >= 10
          ? matches.find((c) => {
              const d = onlyDigits(c.phone);
              return d.length >= 10 && d.slice(-10) === phoneTail.slice(-10);
            })
          : undefined;

        const dup = cpfHit || phoneHit;
        if (dup) {
          const fieldLabel = cpfHit && phoneHit
            ? 'CPF e WhatsApp'
            : cpfHit
              ? 'CPF'
              : 'WhatsApp';
          const dupName = (dup.name || 'Cliente sem nome').trim();
          const dupDetails = [dup.document, dup.phone].filter(Boolean).join(' · ');
          showError(
            `Não é possível cadastrar: este ${fieldLabel} já está vinculado ao cliente "${dupName}"` +
              (dupDetails ? ` (${dupDetails})` : '') +
              '. Pesquise e selecione esse cliente na lista.',
          );
          return;
        }
      }

      const { data, error } = await sb.rpc('gestor_customer_resolve', {
        p_store: storeId, p_name: newCust.name.trim(), p_document: newCust.document.trim(), p_phone: newCust.phone.trim(),
      });
      if (error) throw new Error(error.message);
      const id = (data as { id?: string | null } | null)?.id ?? null;
      if (id) {
        setCustomer({ id, name: newCust.name.trim(), phone: newCust.phone.trim(), document: newCust.document.trim() } as CustomerHit);
        showSuccess('Cliente cadastrado.');
      } else {
        setPendingCust(newCust);
        showSuccess('Cliente anotado na venda (sem CPF ou WhatsApp válido para cadastrar).');
      }
      setNewCust(null); setCustTerm(''); setHits([]);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setCustBusy(false);
    }
  };

  // ---------- cobranca Asaas (Pix / credito / boleto): meio unico ou combinado ----------
  const startAsaas = async (saleNote: string | null) => {
    if (!storeId) return;
    const asaasRows = computedPayments.filter((cp) => isRowAsaas(cp.method));
    if (asaasRows.length === 0) return;
    const primary = asaasRows[0];
    const m = primary.method;
    if (m !== 'pix' && m !== 'credit' && m !== 'boleto') return;

    if (m === 'boleto') {
      const docDigits = (customer?.document ?? pendingCust?.document ?? '').replace(/\D/g, '');
      if (docDigits.length !== 11 && docDigits.length !== 14) /* CPF opcional no PDV */;
      if (primary.netAmount < 5) throw new Error('Boleto exige valor mínimo de R$ 5,00.');
    }
    const autoExp = ship > 0 || (shipping !== '' && freightPick != null);
    try {
      const pend = await startAsaasSale({
        storeId,
        customerId: customer?.id ?? null,
        items: cart.map((l) => ({ variant_id: l.variantId, qty: l.qty, unit_price: l.price, discount: 0 })),
        discount: manualDisc,
        autoDiscount: autoDiscountActive,
        shipping: ship,
        method: m,
        installments: m === 'credit' ? primary.instValid : 1,
        payments: computedPayments.map((cp) => ({
          method: cp.method,
          amount: cp.gross,
          installments: cp.method === 'credit' ? cp.instValid : 1,
          use_asaas: isRowAsaas(cp.method),
          ...(cp.method === 'cash' ? { cash_given: cp.givenN > 0 ? cp.givenN : cp.netAmount } : {}),
        })),
        sendToExpedition: autoExp,
        shippingProvider: shipping !== '' ? (freightPick?.provider ?? null) : null,
        shippingService: shipping !== '' ? (freightPick?.service ?? null) : null,
        shippingServiceId: shipping !== '' ? (freightPick?.serviceId ?? null) : null,
        warehouseId: warehouse,
        note: saleNote,
        idemKey: idem.current,
        channel,
        origin,
        payer: {
          name: (customer?.name ?? pendingCust?.name ?? '').trim() || null,
          cpfCnpj: (customer?.document ?? pendingCust?.document ?? '').replace(/\D/g, '') || null,
        },
      });
      setAsaasCharge(pend);
    } catch (e) {
      idem.current = newSaleKey();
      throw e;
    }
  };

  const onAsaasPaid = async () => {
    const p = asaasCharge;
    if (!p || !storeId) return;
    const company = await companyBriefCached(storeId);
    const payLabel = computedPayments.length <= 1
      ? METHOD_LABEL[p.method]
      : computedPayments.map((cp) => `${METHOD_LABEL[cp.method]} (${brl(cp.charged)})`).join(' + ');
    const finalMdisc = Number(p.methodDiscountTotal ?? methodDiscTotal);
    const finalTotal = Number(p.total ?? total);
    const finalInt = Number(p.interest ?? interest);
    setDone({
      number: p.number,
      date: new Date(),
      company,
      customer: customer
        ? { name: customer.name, phone: customer.phone, document: customer.document }
        : pendingCust
          ? { name: pendingCust.name, phone: pendingCust.phone || null, document: pendingCust.document || null }
          : null,
      items: cart.map((l) => ({ name: l.name, sku: l.sku, qty: l.qty, unit: l.price })),
      subtotal, discount: r2(manualDisc + finalMdisc), shipping: ship, total: finalTotal, interest: finalInt,
      payment: {
        label: payLabel,
        installments: computedPayments.length <= 1 ? p.installments : 1,
        charged: r2(finalTotal + finalInt),
        given: null,
        change: 0,
      },
      note: note.trim(),
    } as Receipt);
    setDoneInfo({ queued: false, provisional: null });
    showSuccess(`Pagamento confirmado · pedido #${String(p.number).padStart(4, '0')}`);
    idem.current = newSaleKey();
    setAsaasCharge(null);
    clearSale();
    void load().then(() => setTick((t) => t + 1));
  };

  const onAsaasKeep = (msg: string) => {
    setAsaasCharge(null);
    idem.current = newSaleKey();
    clearSale();
    showSuccess(msg);
    void load().then(() => setTick((t) => t + 1));
  };

  const onAsaasClosed = (msg: string, tone: 'info' | 'error') => {
    setAsaasCharge(null);
    idem.current = newSaleKey();
    if (tone === 'error') showError(msg); else showSuccess(msg);
    void load().then(() => setTick((t) => t + 1));
  };

  // ---------- finalizar ----------
  const finalize = async () => {
    if (!storeId || busy) return;
    if (!channel) { showError('Escolha a loja da venda.'); return; }
    if (cart.length === 0) { showError('Venda sem produto.'); return; }
    if (showShip && !net.contingency && !freeShip && !freightPick) {
      showError('Selecione uma opção de frete ou retirada antes de finalizar a venda.');
      return;
    }

    const activeCustomerData = customer
      ? { name: customer.name, document: customer.document, phone: customer.phone }
      : pendingCust
        ? { name: pendingCust.name, document: pendingCust.document, phone: pendingCust.phone }
        : newCust
          ? { name: newCust.name, document: newCust.document, phone: newCust.phone }
          : { name: '', document: '', phone: '' };

    const missingCust = missingCustomerFields(rules, activeCustomerData);
    if (missingCust.length > 0) {
      showError(
        'Dados obrigatórios do cliente ausentes (' +
          missingCust.map((m) => CUSTOMER_FIELD_LABEL[m]).join(', ') +
          '). Selecione ou cadastre o cliente antes de finalizar.',
      );
      return;
    }
    if (manualDisc > subtotal) { showError('Desconto maior que o subtotal.'); return; }
    if (manualDisc > maxD + 0.005) { showError(`Desconto acima do limite permitido (${brl(maxD)}).`); return; }
    if (preTotal <= 0 || total <= 0) { showError('O total da venda deve ser maior que zero.'); return; }
    if (computedPayments.length === 0) { showError('Escolha a forma de pagamento.'); return; }

    for (const cp of computedPayments) {
      if (cp.gross <= 0) { showError('Informe o valor de todas as linhas de pagamento.'); return; }
      if (cp.netAmount <= 0) { showError('O desconto do meio deixou uma parcela zerada.'); return; }
      if (cp.pickedOpt?.blocked) { showError(`Parcelamento em ${cp.instValid}x abaixo da parcela mínima.`); return; }
      if (cp.method === 'cash' && cp.cashGiven.trim() && cp.givenN < cp.netAmount) {
        showError('O valor recebido em dinheiro é menor que o valor a pagar nesse meio.');
        return;
      }
    }
    if (Math.abs(grossRemaining) >= 0.01) {
      showError(grossRemaining > 0
        ? `Falta alocar ${brl(grossRemaining)} nas formas de pagamento.`
        : `A soma dos pagamentos excede o total em ${brl(Math.abs(grossRemaining))}.`);
      return;
    }

    for (const l of cart) {
      const v = variantById.get(l.variantId);
      if (!v) { showError('Produto removido. Refaça a venda.'); return; }
      if (l.qty > stockOf(v)) { showError(`Estoque insuficiente para ${l.name}.`); return; }
    }

    const extra = pendingCust
      ? '[Cliente novo para cadastrar] ' + [
        pendingCust.name.trim(),
        pendingCust.document.trim() && 'CPF ' + pendingCust.document.trim(),
        pendingCust.phone.trim() && 'WhatsApp ' + pendingCust.phone.trim(),
      ].filter(Boolean).join(' | ')
      : '';
    const saleNote = [note.trim(), extra].filter(Boolean).join('\n') || null;
    const autoExp = ship > 0 || (shipping !== '' && freightPick != null);

    setBusy(true);
    try {
      if (useAsaas) {
        await startAsaas(saleNote);
        return;
      }
      const res = await createPdvSale({
        storeId,
        customerId: customer?.id ?? null,
        items: cart.map((l) => ({ variant_id: l.variantId, qty: l.qty, unit_price: l.price, discount: 0 })),
        discount: manualDisc,
        autoDiscount: autoDiscountActive,
        shipping: ship,
        payments: computedPayments.map((cp) => ({
          method: cp.method as PdvMethod,
          amount: cp.gross,
          installments: cp.method === 'credit' ? cp.instValid : 1,
          preview_method_discount: cp.methodDisc,
          ...(cp.method === 'cash' ? { cash_given: cp.givenN > 0 ? cp.givenN : cp.netAmount } : {}),
        })),
        sendToExpedition: autoExp,
        shippingProvider: shipping !== '' ? (freightPick?.provider ?? null) : null,
        shippingService: shipping !== '' ? (freightPick?.service ?? null) : null,
        shippingServiceId: shipping !== '' ? (freightPick?.serviceId ?? null) : null,
        note: saleNote,
        idemKey: idem.current,
        warehouseId: warehouse,
        channel,
        origin,
      });
      const company = await companyBriefCached(storeId);
      const serverMdisc = Number(res.method_discount_total ?? methodDiscTotal);
      const finalDisc = r2(manualDisc + serverMdisc);
      const finalTotal = Number(res.total ?? total);
      const finalInterest = Number(res.interest_total || 0);
      const payLabel = computedPayments.length === 1
        ? METHOD_LABEL[computedPayments[0].method]
        : computedPayments.map((p) => `${METHOD_LABEL[p.method]} (${brl(p.charged)})`).join(' + ');
      const totalGiven = computedPayments.some((p) => p.method === 'cash')
        ? r2(computedPayments.reduce((s, p) => s + (p.method === 'cash' ? (p.givenN > 0 ? p.givenN : p.netAmount) : 0), 0))
        : null;

      setDone({
        number: res.number,
        date: new Date(),
        company,
        customer: customer
          ? { name: customer.name, phone: customer.phone, document: customer.document }
          : pendingCust
            ? { name: pendingCust.name, phone: pendingCust.phone || null, document: pendingCust.document || null }
            : null,
        items: cart.map((l) => ({ name: l.name, sku: l.sku, qty: l.qty, unit: l.price })),
        subtotal, discount: finalDisc, shipping: ship, total: finalTotal, interest: finalInterest,
        payment: {
          label: payLabel,
          installments: computedPayments.length === 1 && computedPayments[0].method === 'credit' ? computedPayments[0].instValid : 1,
          charged: r2(finalTotal + finalInterest),
          given: totalGiven,
          change: Number(res.change_amount || 0),
        },
        note: note.trim(),
      } as Receipt);
      setDoneInfo({ queued: !!res.queued, provisional: res.provisional ?? null });
      if (res.queued) showSuccess(`Venda salva neste aparelho (${res.provisional ?? 'pendente'}). Será enviada quando a conexão voltar.`);
      else showSuccess(`Venda registrada #${String(res.number).padStart(4, '0')}`);
      idem.current = newSaleKey();
      clearSale();
      void load().then(() => setTick((t) => t + 1));
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const printReceipt = () => {
    if (!done) return;
    const w = window.open('', '_blank');
    if (!w) { showError('Libere os pop-ups para imprimir.'); return; }
    w.document.open();
    w.document.write(withPendingBanner(buildReceiptHtml(done), doneInfo));
    w.document.close();
    w.focus();
    w.print();
    setDone(null);
  };

  if (loading || lojaLoading) {
    return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" /></div>;
  }

  if (!can('pedidos', 'editar')) {
    return (
      <div className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-card-bg)] p-10 text-center text-[color:var(--sll-b-tx-400)]">
        Seu perfil não tem permissão para registrar vendas.
      </div>
    );
  }

  const req = rules.customer_required;
  const star = (on: boolean) => (on ? ' *' : '');
  const availablePool = isSplit ? (manualMethods.length ? manualMethods : methods) : methods;

  const picker = storeId ? (
    <PdvChannelPicker
      storeId={storeId} channel={channel} origin={origin} disabled={busy} seller={!mgr}
      onChannelChange={(c, w) => {
        setChannel(c); setWarehouse(w);
        try {
          if (storeId) {
            localStorage.setItem('sll_pdv_channel:' + storeId, c);
            window.dispatchEvent(new Event('sll-pdv-channel'));
          }
        } catch { /* sem acesso ao storage */ }
      }}
      onOriginChange={setOrigin}
    />
  ) : null;

  return (
    <div className="flex min-h-0 flex-col gap-2 lg:h-[calc(100vh-4.75rem)] lg:overflow-hidden">
      {mgr && net.contingency && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">
          <span className="flex items-center gap-2">
            <WifiOff size={15} />
            {net.manual
              ? 'Modo offline manual ligado: as vendas ficam salvas neste aparelho e sobem quando você voltar ao online.'
              : 'Sem conexão com o servidor: as vendas ficam salvas neste aparelho e sobem sozinhas quando a conexão voltar.'}
          </span>
          {net.manual ? (
            <button type="button" onClick={() => net.setManual(false)} className={sllBtnGhost + ' !py-1 !text-xs'}><Wifi size={13} /> Voltar ao online</button>
          ) : (
            <button type="button" onClick={() => void net.check()} className={sllBtnGhost + ' !py-1 !text-xs'}>Testar conexão</button>
          )}
        </div>
      )}

      {source === 'cache' && (
        <p className="shrink-0 rounded-xl bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800">
          Sem conexão: usando o catálogo e o estoque salvos neste aparelho{cachedAt ? ` em ${new Date(cachedAt).toLocaleString('pt-BR')}` : ''}. Os saldos podem estar desatualizados.
        </p>
      )}

      <PdvAsaasChargeModal charge={asaasCharge} onPaid={() => void onAsaasPaid()} onClosed={onAsaasClosed} onKeep={onAsaasKeep} />

      {storeId && (
        <CustomerDialog
          storeId={storeId}
          customerId={editingCustId}
          open={newCustModalOpen || !!editingCustId}
          requiredFields={rules.customer_required}
          onClose={() => { setNewCustModalOpen(false); setEditingCustId(null); }}
          onSaved={() => { setAddrRefreshKey((k) => k + 1); }}
          onSelectCustomer={(c) => {
            if (c) {
              setCustomer(c as CustomerHit);
              setHits([]);
              setCustTerm('');
            }
            setNewCustModalOpen(false);
            setEditingCustId(null);
          }}
        />
      )}

      <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[1fr_24.5rem]">
        {/* ================= COLUNA ESQUERDA: LOJA/ORIGEM/CLIENTE + BUSCA + ATALHOS + CARRINHO ================= */}
        <div className="flex min-h-0 flex-col gap-2.5">
          {/* Card 1: Barra superior unificada (Loja + Origem + Cliente) */}
          <section className="shrink-0 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-card-bg)] p-3 shadow-sm">
            <div className={cn('grid gap-3', mgr ? 'xl:grid-cols-[24rem_1fr]' : 'xl:grid-cols-[14rem_1fr]')}>
              {picker && <div>{picker}</div>}

              <div className="min-w-0">
                {customer ? (
                  <SllField label="Cliente">
                    {storeId ? (
                      <PdvCustomerAddress
                        storeId={storeId}
                        customerId={customer.id}
                        refreshKey={addrRefreshKey}
                        onEditClick={() => setEditingCustId(customer.id)}
                        onZip={setCustZip}
                        renderHeader={(addrAction) => (
                          <div className="flex items-center gap-2">
                            <div className="flex h-[var(--sll-control-h)] min-w-0 flex-1 items-center justify-between gap-2 rounded-xl bg-[color:var(--sll-b-brand-soft)] px-3">
                              <div className="min-w-0 truncate text-xs">
                                <span className="font-bold text-[color:var(--sll-p-text)]">{customer.name}</span>
                                {(customer.document || customer.phone) && (
                                  <span className="ml-2 text-[color:var(--sll-b-tx-400)]">{[customer.document, customer.phone].filter(Boolean).join(' · ')}</span>
                                )}
                              </div>
                              <button type="button" title="Trocar cliente" onClick={() => setCustomer(null)} className={qtyBtn + ' !h-6 !w-6'}><X size={13} /></button>
                            </div>
                            {addrAction}
                          </div>
                        )}
                      />
                    ) : (
                      <div className="flex h-[var(--sll-control-h)] items-center justify-between gap-2 rounded-xl bg-[color:var(--sll-b-brand-soft)] px-3">
                        <div className="min-w-0 truncate text-xs">
                          <span className="font-bold text-[color:var(--sll-p-text)]">{customer.name}</span>
                          {(customer.document || customer.phone) && (
                            <span className="ml-2 text-[color:var(--sll-b-tx-400)]">{[customer.document, customer.phone].filter(Boolean).join(' · ')}</span>
                          )}
                        </div>
                        <button type="button" title="Trocar cliente" onClick={() => setCustomer(null)} className={qtyBtn + ' !h-6 !w-6'}><X size={13} /></button>
                      </div>
                    )}
                  </SllField>
                ) : pendingCust ? (
                  <div className="flex h-[var(--sll-control-h)] items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 dark:bg-amber-950/30">
                    <div className="min-w-0 truncate text-xs">
                      <span className="font-bold text-[color:var(--sll-p-text)]">{pendingCust.name}</span>
                      <span className="ml-2 text-amber-700 dark:text-amber-300">(cliente novo)</span>
                    </div>
                    <button type="button" title="Remover" onClick={() => setPendingCust(null)} className={qtyBtn + ' !h-6 !w-6'}><X size={13} /></button>
                  </div>
                ) : newCust ? (
                  <div className="space-y-2">
                    <div className="grid gap-2 sm:grid-cols-3">
                      <SllField label={'Nome' + star(req.name)}><input className={sllFieldCls} value={newCust.name} onChange={(e) => setNewCust({ ...newCust, name: e.target.value })} /></SllField>
                      <SllField label={'CPF' + star(req.cpf)}><input className={sllFieldCls} inputMode="numeric" value={newCust.document} onChange={(e) => setNewCust({ ...newCust, document: e.target.value })} /></SllField>
                      <SllField label={'WhatsApp' + star(req.whatsapp)}><input className={sllFieldCls} inputMode="tel" value={newCust.phone} onChange={(e) => setNewCust({ ...newCust, phone: e.target.value })} /></SllField>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" disabled={custBusy} onClick={() => void saveNewCustomer()} className={sllBtnPrimary + ' !py-1.5 !text-xs'}>
                        {custBusy && <Loader2 size={14} className="animate-spin" />}Cadastrar
                      </button>
                      <button type="button" disabled={custBusy} onClick={() => setNewCust(null)} className={sllBtnGhost + ' !py-1.5 !text-xs'}>Cancelar</button>
                    </div>
                  </div>
                ) : (
                  <div className="relative">
                    <SllField label="Cliente">
                      <div className="flex gap-2">
                        {net.contingency ? (
                          <p className="flex-1 self-center text-xs text-amber-700 dark:text-amber-300">Offline: cadastre cliente novo.</p>
                        ) : (
                          <input
                            className={sllFieldCls}
                            placeholder="Nome, CPF ou WhatsApp..."
                            value={custTerm}
                            onChange={(e) => setCustTerm(e.target.value)}
                          />
                        )}
                        <button type="button" onClick={() => { if (net.contingency) { setNewCust({ name: custTerm.trim(), phone: '', document: '' }); } else { setNewCustModalOpen(true); } }} className={sllBtnGhost + ' shrink-0'}>
                          <UserPlus size={15} /> Novo
                        </button>
                      </div>
                    </SllField>
                    {hits.length > 0 && (
                      <ul className="absolute left-0 right-0 top-[calc(100%+0.3rem)] z-40 max-h-52 divide-y divide-[color:var(--sll-b-bd-200)] overflow-auto rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-bg-0,#ffffff)] shadow-xl">
                        {hits.map((h) => (
                          <li key={h.id}>
                            <button
                              type="button"
                              onClick={() => { setCustomer(h); setHits([]); setCustTerm(''); }}
                              className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-[color:var(--sll-b-bg-100)]"
                            >
                              <span className="truncate font-semibold text-[color:var(--sll-p-text)]">{h.name}</span>
                              <span className="shrink-0 text-[11px] text-[color:var(--sll-b-tx-400)]">{[h.document, h.phone].filter(Boolean).join(' · ')}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Card 2: Busca + Atalhos Rápidos + Carrinho */}
          <section className="flex min-h-0 flex-1 flex-col rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-card-bg)] p-3 shadow-sm">
            {/* Busca com dropdown flutuante */}
            <div id="pdv-search-wrap" className="relative z-20 shrink-0" onFocus={() => setSearchOpen(true)} onClick={() => setSearchOpen(true)} onKeyDown={(e) => { if (e.key === 'Escape') { setSearch(''); setSearchOpen(false); setOpen(new Set()); } }}>
              <SllSearch value={search} onChange={setSearch} placeholder="Buscar produto, categoria, variação ou SKU..." />
              {showList && (
                <div className="absolute left-0 right-0 top-[calc(100%+0.35rem)] z-50 overflow-hidden rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-surface,#ffffff)] shadow-2xl">
                  <div className="flex items-center justify-between border-b border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100,#f1f5f9)] px-3 py-1.5 text-[11px]">
                    <span className="font-semibold text-[color:var(--sll-b-tx-400)]">{list.length} {list.length === 1 ? 'resultado' : 'resultados'}</span>
                    <button type="button" onClick={() => { setSearch(''); setSearchOpen(false); setOpen(new Set()); }} className="cursor-pointer font-semibold text-[color:var(--sll-b-tx-400)] hover:text-[color:var(--sll-p-text)]">
                      Fechar (Esc)
                    </button>
                  </div>
                  <ul className="max-h-72 divide-y divide-[color:var(--sll-b-bd-200)] overflow-auto bg-[color:var(--sll-surface,#ffffff)]">
                    {list.slice(0, limit).map((p) => {
                      const vs = Array.isArray(variants.get(p.id)) ? (variants.get(p.id) as VariantRow[]) : [];
                      const multi = hasRealVariants(vs);
                      const tot = vs.reduce((s, v) => s + stockOf(v), 0);
                      const isOpen = multi && open.has(p.id);
                      return (
                        <Fragment key={p.id}>
                          <li>
                            <div
                              className={cn('flex items-center gap-3 px-3 py-2 transition', multi && 'cursor-pointer hover:bg-[color:var(--sll-b-bg-100)]')}
                              onClick={multi ? () => toggleOpen(p.id) : undefined}
                            >
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)]">
                                {((!multi && vs[0]?.image_url) || p.image_url) ? <img src={((!multi && vs[0]?.image_url) || p.image_url) as string} alt="" className="h-full w-full object-cover" /> : <Package size={15} className="text-[color:var(--sll-b-tx-400)]" />}
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-semibold text-[color:var(--sll-p-text)]">{p.name}</p>
                                {!multi && vs[0] && <p className="text-[11px] text-[color:var(--sll-b-tx-400)]">{vs[0].sku} · {brl(vs[0].price ?? p.price ?? 0)}</p>}
                              </div>
                              {mgr && <span className="hidden text-xs text-[color:var(--sll-b-tx-400)] md:block">{p.category || '-'}</span>}
                              {multi && (isOpen ? <ChevronDown size={16} className="shrink-0 text-[color:var(--sll-b-brand)]" /> : <ChevronRight size={16} className="shrink-0 text-[color:var(--sll-b-tx-400)]" />)}
                              <span className={cn('w-8 text-center font-mono text-xs font-bold', tot <= 0 && 'text-rose-600')}>{tot}</span>
                              {!multi && vs[0] && (
                                <button type="button" disabled={tot <= 0} onClick={(e) => { e.stopPropagation(); addVariant(p, vs[0]); }} className={sllBtnPrimary + ' !px-3 !py-1 !text-[11px] uppercase'}>Adicionar</button>
                              )}
                            </div>
                            {isOpen && vs.map((v) => {
                              const st = stockOf(v);
                              return (
                                <div key={v.id} className="flex items-center gap-3 border-t border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] py-1.5 pl-12 pr-3">
                                  <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-card-bg)]">
                                    {(v.image_url || p.image_url) ? <img src={(v.image_url || p.image_url) as string} alt="" className="h-full w-full object-cover" /> : <Package size={13} className="text-[color:var(--sll-b-tx-400)]" />}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-semibold text-[color:var(--sll-p-text)]">{variantLabel(v)}</p>
                                    <p className="text-[11px] text-[color:var(--sll-b-tx-400)]">{v.sku} · {brl(v.price ?? p.price ?? 0)}</p>
                                  </div>
                                  <span className={cn('w-8 text-center font-mono text-xs font-bold', st <= 0 && 'text-rose-600')}>{st}</span>
                                  <button type="button" disabled={st <= 0} onClick={() => addVariant(p, v)} className={sllBtnPrimary + ' !px-3 !py-1 !text-[11px] uppercase'}>Adicionar</button>
                                </div>
                              );
                            })}
                          </li>
                        </Fragment>
                      );
                    })}
                    {loading ? <li className="px-3 py-6 text-center text-sm text-[color:var(--sll-b-tx-400)]">Carregando...</li> : list.length === 0 && <li className="px-3 py-6 text-center text-sm text-[color:var(--sll-b-tx-400)]">Nenhum produto encontrado.</li>}
                  </ul>
                  {list.length > limit && (
                    <div className="border-t border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] px-3 py-1.5 text-center">
                      <button type="button" onClick={() => setLimit((l) => l + PAGE)} className={sllBtnGhost + ' !py-1 !text-xs'}>Mostrar mais ({list.length - limit})</button>
                    </div>
                  )}
                </div>
              )}
            </div>

                        {/* Cards rápidos por Produto Pai com foto */}
            {quickCards.length > 0 && (
              <div className="relative z-10 mt-2.5 shrink-0">
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
                  {quickCards.map((qc) => {
                    const isPicked = quickPickId === qc.id;
                    return (
                      <button
                        key={qc.id}
                        type="button"
                        onClick={() => {
                          if (!qc.multi && qc.variants[0]) {
                            addVariant(qc.product, qc.variants[0]);
                          } else {
                            setQuickPickId(isPicked ? null : qc.id);
                          }
                        }}
                        className={cn(
                          'group flex cursor-pointer items-center gap-2.5 rounded-xl border p-2.5 text-left transition',
                          isPicked
                            ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] shadow-sm'
                            : 'border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-card-bg)] hover:border-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand-soft)]',
                        )}
                      >
                        <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)]">
                          {qc.image ? (
                            <img src={qc.image} alt={qc.title} className="h-full w-full object-cover" />
                          ) : (
                            <Package size={22} className="text-[color:var(--sll-b-tx-400)]" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="line-clamp-2 text-xs font-bold leading-snug text-[color:var(--sll-p-text)]">{qc.title}</p>
                          <p className="mt-1 font-mono text-xs font-extrabold text-[color:var(--sll-b-brand)]">
                            {qc.minPrice !== qc.maxPrice ? `A partir de ${brl(qc.minPrice)}` : brl(qc.price)}
                          </p>
                          {qc.multi && (
                            <span className="mt-0.5 inline-block text-[10px] font-semibold text-[color:var(--sll-b-tx-400)]">
                              Escolher tamanho
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Seletor rápido de variação ao clicar em produto pai com grade */}
                {quickPickId && (() => {
                  const picked = quickCards.find((x) => x.id === quickPickId);
                  if (!picked) return null;
                  return (
                    <div className="mt-2 rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-bg-100)] p-2.5 shadow-sm">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[color:var(--sll-p-text)]">
                          Selecione a variação · {picked.title}
                        </span>
                        <button
                          type="button"
                          onClick={() => setQuickPickId(null)}
                          className="cursor-pointer text-[11px] font-semibold text-[color:var(--sll-b-tx-400)] hover:text-[color:var(--sll-p-text)]"
                        >
                          Fechar
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {picked.variants.map((v) => {
                          const st = stockOf(v);
                          const vPrice = Number(v.price ?? picked.product.price ?? 0);
                          return (
                            <button
                              key={v.id}
                              type="button"
                              disabled={st <= 0}
                              onClick={() => addVariant(picked.product, v)}
                              className={cn(
                                'flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition',
                                st > 0
                                  ? 'border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-card-bg)] text-[color:var(--sll-p-text)] hover:border-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand-soft)]'
                                  : 'cursor-not-allowed border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] text-[color:var(--sll-b-tx-400)] opacity-50',
                              )}
                            >
                              <span>{variantLabel(v)}</span>
                              <span className="font-mono font-bold text-[color:var(--sll-b-brand)]">{brl(vPrice)}</span>
                              <span className="rounded bg-[color:var(--sll-b-bg-100)] px-1.5 py-0.5 font-mono text-[10px]">
                                {st} un.
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Carrinho */}
            <div className="mt-3 flex min-h-0 flex-1 flex-col border-t border-[color:var(--sll-b-bd-200)] pt-2.5">
              <div className="mb-1.5 flex shrink-0 items-center justify-between">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-b-tx-400)]">
                  CARRINHO ({totalItemsQty})
                </h3>
                {cart.length > 0 && (
                  <span className="font-mono text-xs font-bold text-[color:var(--sll-b-brand)]">
                    {brl(subtotal)}
                  </span>
                )}
              </div>

              <div className="min-h-0 flex-1 overflow-auto">
                {cart.length === 0 ? (
                  <div className="flex h-full min-h-[10rem] flex-col items-center justify-center gap-1 text-center">
                    <Package size={28} className="text-[color:var(--sll-b-tx-400)] opacity-50" />
                    <p className="text-sm font-semibold text-[color:var(--sll-b-tx-400)]">Carrinho vazio</p>
                    <p className="text-xs text-[color:var(--sll-b-tx-400)]">Busque ou toque em um produto para iniciar a venda.</p>
                  </div>
                                ) : (
                  <ul className="divide-y divide-[color:var(--sll-b-bd-200)]">
                    {cart.map((l) => (
                      <li key={l.variantId} className="flex items-center gap-3.5 py-3">
                        <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)]">
                          {l.image ? (
                            <img src={l.image} alt={l.name} className="h-full w-full object-cover" />
                          ) : (
                            <Package size={22} className="text-[color:var(--sll-b-tx-400)]" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-base font-bold text-[color:var(--sll-p-text)]">{l.name}</p>
                          <p className="mt-0.5 text-xs text-[color:var(--sll-b-tx-400)]">{l.sku} · unit. {brl(l.price)}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <button type="button" onClick={() => changeQty(l.variantId, -1)} className={qtyBtn + ' !h-8 !w-8'}><Minus size={14} /></button>
                          <span className="w-7 text-center font-mono text-base font-extrabold">{l.qty}</span>
                          <button type="button" onClick={() => changeQty(l.variantId, 1)} className={qtyBtn + ' !h-8 !w-8'}><Plus size={14} /></button>
                        </div>
                        <span className="w-28 shrink-0 text-right font-mono text-base font-extrabold text-[color:var(--sll-p-text)]">{brl(l.price * l.qty)}</span>
                        <button type="button" title="Remover" onClick={() => setCart((p) => p.filter((x) => x.variantId !== l.variantId))} className="shrink-0 cursor-pointer p-1 text-[color:var(--sll-b-tx-400)] hover:text-rose-600"><Trash2 size={17} /></button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* ================= COLUNA DIREITA: PAGAMENTO + AJUSTES + TOTAL ================= */}
        <section className="flex min-h-0 flex-col rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-card-bg)] p-3 shadow-sm">
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-0.5">
            {/* Forma de pagamento */}
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-b-tx-400)]">
                  {isSplit ? `PAGAMENTO COMBINADO (${computedPayments.length} MEIOS)` : 'FORMA DE PAGAMENTO'}
                </h3>
                {fin && methods.length > 0 && preTotal > 0 && (
                  <button
                    type="button"
                    onClick={addPaymentLine}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] px-2 py-0.5 text-[11px] font-bold text-[color:var(--sll-b-brand)] transition hover:opacity-90"
                  >
                    <Plus size={12} /> Combinar meio
                  </button>
                )}
              </div>

              {!fin ? (
                <div className="flex items-center justify-center gap-2 py-4 text-xs text-[color:var(--sll-text-muted)]"><Loader2 size={16} className="animate-spin text-[color:var(--sll-b-brand)]" /> Carregando...</div>
              ) : methods.length === 0 ? (
                <p className="text-xs text-amber-700">Nenhuma forma de pagamento liberada para esta loja.</p>
              ) : (
                <div className="space-y-2.5">
                  {!isSplit && computedPayments[0] && (
                    <>
                      <div className="grid grid-cols-4 gap-1.5">
                        {methods.map((m) => {
                          const Icon = PAY_ICON[m] ?? CreditCard;
                          const mPct = autoDiscountActive ? (methodDiscountPctMap.get(m) ?? 0) : 0;
                          const active = computedPayments[0].method === m;
                          return (
                            <button
                              key={m}
                              type="button"
                              onClick={() => updatePaymentLine(computedPayments[0].id, { method: m })}
                              className={cn(
                                'relative flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2 text-[11px] font-bold transition',
                                active
                                  ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]'
                                  : 'border-[color:var(--sll-b-bd-200)] text-[color:var(--sll-p-text)] hover:border-[color:var(--sll-b-brand)]',
                              )}
                            >
                              {mPct > 0 && (
                                <span className="absolute -top-1.5 right-1 rounded-full bg-emerald-600 px-1.5 py-0.5 text-[9px] font-extrabold leading-none text-white">
                                  -{mPct}%
                                </span>
                              )}
                              <Icon size={17} />
                              <span className="truncate leading-tight">{SHORT_METHOD_LABEL[m]}</span>
                            </button>
                          );
                        })}
                      </div>

                      {computedPayments[0].method === 'credit' && computedPayments[0].opts.length > 1 && (
                        <SllField label="Parcelas">
                          <select
                            className={sllFieldCls + ' cursor-pointer'}
                            value={computedPayments[0].instValid}
                            onChange={(e) => updatePaymentLine(computedPayments[0].id, { installments: Number(e.target.value) })}
                          >
                            {computedPayments[0].opts.map((o) => (
                              <option key={o.n} value={o.n} disabled={o.blocked}>
                                {o.n}x de {brl(o.per)} {o.withInterest ? `com juros · total ${brl(o.total)}` : o.gatewayInterest ? '+ juros Asaas' : `sem juros · total ${brl(o.total)}`}{o.blocked ? ' (abaixo da parcela mínima)' : ''}
                              </option>
                            ))}
                          </select>
                        </SllField>
                      )}

                      {computedPayments[0].method === 'cash' && (
                        <div className="grid grid-cols-2 gap-2">
                          <SllField label="Valor recebido">
                            <input
                              className={sllFieldCls + ' text-right font-mono font-bold'}
                              inputMode="decimal"
                              placeholder="0,00"
                              value={computedPayments[0].cashGiven}
                              onChange={(e) => updatePaymentLine(computedPayments[0].id, { cashGiven: e.target.value })}
                            />
                          </SllField>
                          <SllField label="Troco">
                            <div className="flex h-[var(--sll-control-h)] items-center justify-end rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] px-3 font-mono text-sm font-bold text-[color:var(--sll-p-text)]">
                              {brl(change)}
                            </div>
                          </SllField>
                        </div>
                      )}

                      {useAsaas && (
                        <p className="rounded-xl border border-[color:var(--sll-b-card-bd)] px-2.5 py-1.5 text-[11px] leading-snug text-[color:var(--sll-b-tx-400)]">
                          Cobrança Asaas: reserva o estoque e abre {singleMethod === 'pix' ? 'o QR Pix' : singleMethod === 'boleto' ? 'o boleto' : 'o QR Code e link de pagamento'}. Baixa automática após confirmação.
                        </p>
                      )}
                      {singleMethod === 'pix' && !useAsaas && storeId && channel && total > 0 && (
                        <PdvPixQr storeId={storeId} channel={channel} amount={total} />
                      )}
                    </>
                  )}

                  {isSplit && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] px-2.5 py-1 text-xs">
                        <span className="text-[color:var(--sll-b-tx-400)]">Coberto: <strong className="font-mono text-[color:var(--sll-p-text)]">{brl(grossAllocated)}</strong></span>
                        {Math.abs(grossRemaining) < 0.01 ? (
                          <span className="font-bold text-emerald-600 dark:text-emerald-400">Valor fechado</span>
                        ) : grossRemaining > 0 ? (
                          <span className="font-bold text-amber-600 dark:text-amber-400">Falta: <span className="font-mono">{brl(grossRemaining)}</span></span>
                        ) : (
                          <span className="font-bold text-rose-600">Excesso: <span className="font-mono">{brl(Math.abs(grossRemaining))}</span></span>
                        )}
                      </div>

                      {computedPayments.map((cp, idx) => (
                        <div key={cp.id} className="space-y-1.5 rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-bold uppercase tracking-wide text-[color:var(--sll-b-tx-400)]">
                              Pagamento #{idx + 1}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {grossRemaining > 0.009 && (
                                <button
                                  type="button"
                                  onClick={() => fillRemainingOnLine(cp.id)}
                                  className="cursor-pointer rounded bg-[color:var(--sll-b-brand-soft)] px-1.5 py-0.5 text-[10px] font-bold text-[color:var(--sll-b-brand)]"
                                >
                                  Completar
                                </button>
                              )}
                              <button
                                type="button"
                                title="Remover pagamento"
                                onClick={() => removePaymentLine(cp.id)}
                                className="cursor-pointer text-[color:var(--sll-b-tx-400)] hover:text-rose-600"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-[1fr_7rem] gap-1.5">
                            <select
                              className={sllFieldCls + ' cursor-pointer !text-xs'}
                              value={cp.method}
                              onChange={(e) => updatePaymentLine(cp.id, { method: e.target.value as FinMethodKey })}
                            >
                              {availablePool.map((m) => {
                                const dPct = autoDiscountActive ? (methodDiscountPctMap.get(m) ?? 0) : 0;
                                return (
                                  <option key={m} value={m}>
                                    {METHOD_LABEL[m]}{dPct > 0 ? ` (-${dPct}%)` : ''}
                                  </option>
                                );
                              })}
                            </select>
                            <input
                              className={sllFieldCls + ' text-right font-mono !text-xs font-bold'}
                              inputMode="decimal"
                              placeholder="0,00"
                              value={cp.amount}
                              onChange={(e) => updatePaymentLine(cp.id, { amount: e.target.value })}
                            />
                          </div>

                          {cp.method === 'credit' && cp.opts.length > 1 && (
                            <select
                              className={sllFieldCls + ' cursor-pointer !text-xs'}
                              value={cp.instValid}
                              onChange={(e) => updatePaymentLine(cp.id, { installments: Number(e.target.value) })}
                            >
                              {cp.opts.map((o) => (
                                <option key={o.n} value={o.n} disabled={o.blocked}>
                                  {o.n}x de {brl(o.per)} {o.withInterest ? `c/ juros · ${brl(o.total)}` : o.gatewayInterest ? '+ juros Asaas' : `s/ juros · ${brl(o.total)}`}
                                </option>
                              ))}
                            </select>
                          )}

                          {cp.method === 'cash' && (
                            <div className="flex items-center gap-2">
                              <span className="shrink-0 text-[11px] text-[color:var(--sll-b-tx-400)]">Recebido:</span>
                              <input
                                className={sllFieldCls + ' text-right font-mono !text-xs font-bold'}
                                inputMode="decimal"
                                placeholder={fmtInputMoney(cp.netAmount) || '0,00'}
                                value={cp.cashGiven}
                                onChange={(e) => updatePaymentLine(cp.id, { cashGiven: e.target.value })}
                              />
                            </div>
                          )}

                          {(cp.methodDisc > 0 || cp.interest > 0 || cp.change > 0) && (
                            <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-[color:var(--sll-b-bd-200)] pt-1 text-[10px]">
                              {cp.methodDisc > 0 && (
                                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                  Desc. ({cp.pct}%): -{brl(cp.methodDisc)}
                                </span>
                              )}
                              {cp.interest > 0 && (
                                <span className="text-[color:var(--sll-b-tx-400)]">Juros: +{brl(cp.interest)}</span>
                              )}
                              {cp.change > 0 && (
                                <span className="font-semibold text-emerald-600 dark:text-emerald-400">Troco: {brl(cp.change)}</span>
                              )}
                              <span className="ml-auto font-mono font-bold text-[color:var(--sll-p-text)]">
                                Líquido: {brl(cp.charged)}
                              </span>
                            </div>
                          )}
                        </div>
                      ))}

                      {useAsaas && (
                        <p className="rounded-xl border border-[color:var(--sll-b-card-bd)] px-2.5 py-1.5 text-[11px] leading-snug text-[color:var(--sll-b-tx-400)]">
                          Cobrança Asaas: pedido entra pendente (estoque reservado) e abre QR Code + link. Liberado só após pagamento.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Ajustes */}
            {(showDisc || showShip || showNote) && (
              <div className="border-t border-[color:var(--sll-b-bd-200)] pt-2.5">
                <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-b-tx-400)]">AJUSTES</h3>
                <div className="space-y-2">
                  <div className={cn('grid gap-2', showDisc && showShip ? 'grid-cols-2' : 'grid-cols-1')}>
                    {showDisc && (
                      <SllField label={'Desconto (R$)' + (maxD !== Infinity ? ` · máx. ${brl(maxD)}` : '')}>
                        <input
                          className={sllFieldCls}
                          inputMode="decimal"
                          placeholder="0,00"
                          title="Vazio: aplica desconto automático do meio | 0: sem desconto | >0: desconto manual"
                          value={discount}
                          onChange={(e) => setDiscount(e.target.value)}
                        />
                      </SllField>
                    )}
                    {showShip && net.contingency && (
                      <SllField label="Frete (R$)">
                        <select className={sllFieldCls + ' cursor-pointer'} value={shipping} onChange={(e) => setShipping(e.target.value)}>
                          <option value="">Sem frete</option>
                          {rules.shipping_options.map((o, i) => <option key={i} value={String(o.value).replace('.', ',')}>{o.label} · {brl(o.value)}</option>)}
                        </select>
                      </SllField>
                    )}
                    {showShip && !net.contingency && freeShip && (
                      <SllField label="Frete (R$)">
                        <input className={sllFieldCls} inputMode="decimal" placeholder="0,00" value={shipping} onChange={(e) => setShipping(e.target.value)} />
                      </SllField>
                    )}
                    {showShip && !net.contingency && !freeShip && (
                      <SllField label="Frete (R$)">
                        <div className="flex h-[var(--sll-control-h)] items-center justify-between rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] px-2.5 text-xs">
                          <span className="text-[color:var(--sll-b-tx-400)]">Cotado</span>
                          <strong className="font-mono text-[color:var(--sll-p-text)]">{shipping !== '' ? brl(ship) : '0,00'}</strong>
                        </div>
                      </SllField>
                    )}
                  </div>

                  {showShip && !net.contingency && storeId && (
                    <PdvFreightQuote
                      storeId={storeId}
                      channel={channel || null}
                      items={quoteItems}
                      orderSubtotal={merchNet}
                      presetZip={custZip}
                      disabled={busy}
                      onSelect={(price, pick) => { setShipping(price == null ? '' : price.toFixed(2).replace('.', ',')); setFreightPick(pick ?? null); }}
                    />
                  )}

                  {showNote && (
                    <SllField label="Observação">
                      <input className={sllFieldCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Sai no recibo" />
                    </SllField>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Rodapé fixo: Resumo + Visor Total + Ações */}
          <div className="mt-2 shrink-0 border-t border-[color:var(--sll-b-bd-200)] pt-2">
            <dl className="space-y-0.5 text-xs">
              <div className="flex justify-between">
                <dt className="text-[color:var(--sll-b-tx-400)]">Subtotal ({totalItemsQty} {totalItemsQty === 1 ? 'item' : 'itens'})</dt>
                <dd className="font-mono">{brl(subtotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[color:var(--sll-b-tx-400)]">Desconto</dt>
                <dd className={cn('font-mono', totalDiscDisplay > 0 && 'text-emerald-600 dark:text-emerald-400')}>
                  {totalDiscDisplay > 0 ? `- ${brl(totalDiscDisplay)}` : brl(0)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[color:var(--sll-b-tx-400)]">Frete</dt>
                <dd className="font-mono">{brl(ship)}</dd>
              </div>
              {interest > 0 && (
                <div className="flex justify-between">
                  <dt className="text-[color:var(--sll-b-tx-400)]">Juros do parcelamento</dt>
                  <dd className="font-mono">{brl(interest)}</dd>
                </div>
              )}
            </dl>

            <div className="mt-2 flex items-center justify-between rounded-xl bg-emerald-50 px-3 py-2 dark:bg-emerald-950/30">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">TOTAL</span>
                {!isSplit && computedPayments[0]?.pickedOpt && computedPayments[0].instValid > 1 && (
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                    {computedPayments[0].instValid}x de {brl(computedPayments[0].pickedOpt.per)}
                  </p>
                )}
              </div>
              <p className="font-mono text-3xl font-black leading-none text-emerald-600 dark:text-emerald-400">{brl(charged)}</p>
            </div>

            {isSplit && change > 0 && (
              <div className="mt-1.5 flex items-center justify-between rounded-lg bg-emerald-50 px-3 py-1 dark:bg-emerald-950/30">
                <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300">Troco</span>
                <span className="font-mono text-base font-black text-emerald-600 dark:text-emerald-400">{brl(change)}</span>
              </div>
            )}

            <div className="mt-2 flex gap-2">
              <button type="button" disabled={busy} onClick={clearSale} className={sllBtnGhost + ' flex-1 !py-2'}>Limpar</button>
              <button type="button" disabled={busy || cart.length === 0} onClick={() => void finalize()} className={sllBtnPrimary + ' flex-[2] !py-2.5 !text-sm'}>
                {busy && <Loader2 size={15} className="animate-spin" />}{useAsaas ? 'Gerar cobrança' : 'Finalizar venda'}
              </button>
            </div>
          </div>
        </section>
      </div>

      <SllModal
        open={!!done}
        onOpenChange={(o) => { if (!o) setDone(null); }}
        title={doneInfo?.queued ? 'Venda salva neste aparelho' : 'Venda salva com sucesso'}
        size="md"
        footer={(
          <>
            <button type="button" onClick={() => setDone(null)} className={sllBtnGhost}>Não imprimir</button>
            <button type="button" onClick={printReceipt} className={sllBtnPrimary}>Imprimir recibo</button>
          </>
        )}
      >
        {done && (
          <div className="space-y-1 text-sm text-[color:var(--sll-p-text)]">
            {doneInfo?.queued ? (
              <p>Venda <strong>{doneInfo.provisional ?? 'pendente'}</strong> guardada neste aparelho. O pedido e a baixa de estoque são criados quando a conexão voltar.</p>
            ) : (
              <p>Pedido <strong>#{String(done.number).padStart(4, '0')}</strong> registrado.</p>
            )}
            <p>Total: <strong>{brl(done.total + done.interest)}</strong> · {done.payment.label}{done.payment.installments > 1 ? ` em ${done.payment.installments}x` : ''}</p>
            {done.payment.given != null && done.payment.change > 0 && <p>Troco: <strong>{brl(done.payment.change)}</strong></p>}
          </div>
        )}
      </SllModal>
    </div>
  );
}

function withPendingBanner(html: string, info: DoneInfo | null): string {
  if (!info?.queued) return html;
  const banner = `<p style="text-align:center;font-weight:bold;border:1px dashed #000;padding:4px;margin:4px 0">VENDA PENDENTE DE ENVIO<br/>${info.provisional ?? ''}</p>`;
  return /<body[^>]*>/i.test(html) ? html.replace(/<body[^>]*>/i, (m) => m + banner) : banner + html;
}






