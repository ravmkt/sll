import { exportGestorSection } from '@/modules/gestor/services/exportPlanilhas';
import YampiPullButton from '@/modules/gestor/components/YampiPullButton';
import MissingMeasuresBar from '@/components/products/MissingMeasuresBar';
import PageTour from '@/components/tour/PageTour';
import { produtosTour } from '@/tours/produtosTour';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ElementType } from 'react';
import {
  BadgeCheck, Ban, Check, ChevronDown, ChevronRight, ChevronUp, Copy, Edit3, ExternalLink, Link2, List, ListTree, Loader2,
  Globe, Package, PackageX, Plus, RefreshCw, Search, Tag, Trash2, Upload, X,
} from 'lucide-react';
import ConfirmDeleteDialog from '@/components/ConfirmDeleteDialog';
import { useLoja } from '@/contexts/LojaContext';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import {
  CatalogCategory,
  CatalogProduct,
  ProductMetrics,
  deleteProducts,
  getProductsMetrics,
  listCategories,
  listLinkedProductIds,
  listProductsPage,
  listStockFilterProductIds,
  setProductActive,
} from '@/services/productsService';
import ProductFormDialog from '@/shared/products/ProductFormDialog';
import CategoriesModal from '@/components/products/CategoriesModal';
import ImportModal from '@/components/products/ImportModal';
import StockEditDialog from '@/components/products/StockEditDialog';
import { Modal, inputCls } from '@/components/products/Modal';
import { listChannelLinks } from '@/modules/gestor/services/vinculos';
import { CHANNEL_META, listActiveChannelItems } from '@/modules/gestor/services/canais';
import type { ActiveChannelItem, ChannelKey } from '@/modules/gestor/services/canais';
import ChannelFavicon, { normChannel } from '@/modules/gestor/components/ChannelFavicon';
import ProductChannelsPanel from '@/modules/gestor/components/ProductChannelsPanel';
import ChannelsBulkDialog from '@/modules/gestor/components/ChannelsBulkDialog';
import { Send } from 'lucide-react';
import ProductCategoryBulkDialog from '@/modules/gestor/components/ProductCategoryBulkDialog';
import ChannelExportModal from '@/modules/gestor/components/ChannelExportModal';
import { listStockForProducts } from '@/services/productVariantsService';
import { syncYampi } from '@/services/yampiSyncService';
import { hasRealVariants, listVariantsForProducts, variantLabel } from '@/components/products/variantsData';
import type { VariantRow } from '@/components/products/variantsData';

type SortKey = 'name' | 'price' | 'category' | 'origin' | 'active' | 'stock';
type StockFilter = 'all' | 'with' | 'without' | 'nocontrol';
type ViewMode = 'parents' | 'expanded';

const VIEW_KEY = 'sll_products_view';

const brl = (v: number | string | null | undefined) =>
  Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function resolveProductStoreUrl(p: CatalogProduct, storeBaseUrl?: string | null): string | null {
  const raw = (p.link || p.product_url || p.purchase_url || '').trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw;
  const base = (storeBaseUrl || '').trim().replace(/\/+$/, '');
  if (raw.startsWith('/')) {
    return base ? `${base}${raw}` : null;
  }
  return `https://${raw}`;
}

function PlatformGlyph({ kind, size = 15 }: { kind: string; size?: number }) {
  if (kind === 'bling') {
    return (
      <span
        style={{ width: size, height: size }}
        className="inline-flex shrink-0 items-center justify-center rounded-[4px] bg-[#00A868] text-white shadow-2xs"
      >
        <svg viewBox="0 0 16 16" width={size - 3} height={size - 3} fill="none">
          <path
            d="M4.5 2.5h4.1c1.7 0 2.9.9 2.9 2.3 0 1-.6 1.7-1.5 2 1.1.3 1.8 1.1 1.8 2.3 0 1.6-1.3 2.6-3.2 2.6H4.5V2.5Zm2.1 3.5h1.7c.7 0 1.1-.3 1.1-.9s-.4-.9-1.1-.9H6.6v1.8Zm0 3.9h1.9c.8 0 1.2-.4 1.2-1s-.4-1-1.2-1H6.6v2Z"
            fill="currentColor"
          />
        </svg>
      </span>
    );
  }
  if (kind === 'tiny') {
    return (
      <span
        style={{ width: size, height: size }}
        className="inline-flex shrink-0 items-center justify-center rounded-[4px] bg-[#0066CC] text-white shadow-2xs"
      >
        <svg viewBox="0 0 16 16" width={size - 3} height={size - 3} fill="none">
          <path d="M3.5 3.2h9v2.1H9.1v7.5H6.9V5.3H3.5V3.2Z" fill="currentColor" />
        </svg>
      </span>
    );
  }
  const imgMap: Record<string, string> = {
    yampi: '/assets/platforms/fav-yampi.png',
    nuvemshop: '/assets/platforms/fav-nuvemshop.png',
    shopify: '/assets/platforms/fav-shopify.png',
    mercadolivre: '/assets/platforms/fav-mercadolivre.png',
    shopee: '/assets/platforms/fav-shopee.png',
    tiktok: '/assets/platforms/fav-tiktok.png',
  };
  if (imgMap[kind]) {
    return (
      <img
        src={imgMap[kind]}
        alt={kind}
        style={{ width: size, height: size }}
        className="shrink-0 rounded-[4px] object-cover"
      />
    );
  }
  if (kind === 'manual') {
    return <Edit3 size={size - 2} className="shrink-0 text-slate-500 dark:text-slate-400" />;
  }
  return <Upload size={size - 2} className="shrink-0 text-slate-500 dark:text-slate-400" />;
}

const ORIGIN_META: Record<string, { label: string; cls: string }> = {
  bling: { label: 'Bling', cls: 'border-emerald-200/90 bg-emerald-50/80 text-emerald-800 dark:border-emerald-800/50 dark:bg-emerald-950/30 dark:text-emerald-300' },
  tiny: { label: 'Tiny', cls: 'border-sky-200/90 bg-sky-50/80 text-sky-800 dark:border-sky-800/50 dark:bg-sky-950/30 dark:text-sky-300' },
  yampi: { label: 'Yampi', cls: 'border-violet-200/90 bg-violet-50/80 text-violet-800 dark:border-violet-800/50 dark:bg-violet-950/30 dark:text-violet-300' },
  nuvemshop: { label: 'Nuvemshop', cls: 'border-blue-200/90 bg-blue-50/80 text-blue-800' },
  shopify: { label: 'Shopify', cls: 'border-lime-200/90 bg-lime-50/80 text-lime-800' },
  mercadolivre: { label: 'Mercado Livre', cls: 'border-amber-200/90 bg-amber-50/80 text-amber-800' },
  shopee: { label: 'Shopee', cls: 'border-orange-200/90 bg-orange-50/80 text-orange-800' },
  tiktok: { label: 'TikTok Shop', cls: 'border-slate-300 bg-slate-100 text-slate-800' },
  xml: { label: 'XML / Feed', cls: 'border-amber-200/90 bg-amber-50/80 text-amber-800 dark:border-amber-800/50 dark:bg-amber-950/30 dark:text-amber-300' },
  planilha: { label: 'Planilha', cls: 'border-cyan-200/90 bg-cyan-50/80 text-cyan-800 dark:border-cyan-800/50 dark:bg-cyan-950/30 dark:text-cyan-300' },
  migracao: { label: 'Migração', cls: 'border-indigo-200/90 bg-indigo-50/80 text-indigo-800 dark:border-indigo-800/50 dark:bg-indigo-950/30 dark:text-indigo-300' },
  manual: { label: 'Manual', cls: 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300' },
};

function normOriginKey(raw?: string | null): string {
  const k = (raw || '').trim().toLowerCase();
  if (!k) return '';
  if (k.includes('yampi')) return 'yampi';
  if (k.includes('bling')) return 'bling';
  if (k.includes('tiny')) return 'tiny';
  if (k.includes('nuvem')) return 'nuvemshop';
  if (k.includes('shopify')) return 'shopify';
  if (k.includes('mercado')) return 'mercadolivre';
  if (k.includes('shopee')) return 'shopee';
  if (k.includes('tiktok')) return 'tiktok';
  if (k === 'xml') return 'xml';
  if (k.includes('planilha') || k.includes('csv')) return 'planilha';
  if (k.includes('migracao')) return 'migracao';
  if (k.includes('manual')) return 'manual';
  return k;
}

function OriginBadge({ product }: { product: CatalogProduct }) {
  const primaryKey =
    normOriginKey(product.source_platform) ||
    normOriginKey(product.origin) ||
    (product.import_source === 'migracao-manual' ? 'bling' : normOriginKey(product.import_source)) ||
    'manual';

  const updatedRaw = product.extra_fields && typeof product.extra_fields === 'object'
    ? (product.extra_fields as Record<string, any>).last_updated_platform
    : null;
  const updatedKey = normOriginKey(updatedRaw);
  const hasSecondary = Boolean(updatedKey && updatedKey !== primaryKey);

  const primary = ORIGIN_META[primaryKey] ?? { label: primaryKey, cls: ORIGIN_META.manual.cls };
  const secondary = hasSecondary ? (ORIGIN_META[updatedKey] ?? { label: updatedKey, cls: ORIGIN_META.manual.cls }) : null;

  const title = secondary
    ? `Criado via ${primary.label} · Atualizado via ${secondary.label}`
    : `Origem: ${primary.label}`;

  return (
    <div title={title} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap">
      <span className={cn('inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold', primary.cls)}>
        <PlatformGlyph kind={primaryKey} size={15} />
        <span>{primary.label}</span>
      </span>
      {secondary && (
        <span
          title={`Atualizado via ${secondary.label}`}
          className={cn('inline-flex h-6 w-6 items-center justify-center rounded-lg border', secondary.cls)}
        >
          <PlatformGlyph kind={updatedKey} size={14} />
        </span>
      )}
    </div>
  );
}
function ProductThumbPreview({
  src,
  alt,
  onClick,
  size = 'md',
}: {
  src?: string | null;
  alt: string;
  onClick?: () => void;
  size?: 'sm' | 'md';
}) {
  const triggerRef = useRef<HTMLDivElement>(null);
  const [ratioKind, setRatioKind] = useState<'square' | 'portrait' | 'landscape'>('square');
  const [broken, setBroken] = useState(false);
  const [hoverPos, setHoverPos] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    setBroken(false);
    setRatioKind('square');
  }, [src]);

  const validSrc = Boolean(src && !broken);

  const boxSizeCls = useMemo(() => {
    if (!validSrc) {
      return size === 'sm' ? 'h-10 w-10' : 'h-12 w-12';
    }
    if (ratioKind === 'portrait') {
      return size === 'sm' ? 'h-12 w-9' : 'h-14 w-10';
    }
    if (ratioKind === 'landscape') {
      return size === 'sm' ? 'h-8 w-12' : 'h-10 w-14';
    }
    return size === 'sm' ? 'h-10 w-10' : 'h-12 w-12';
  }, [validSrc, ratioKind, size]);

  const handleEnter = () => {
    if (!validSrc || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const previewW = 240;
    const previewH = 290;
    const left = Math.min(rect.right + 12, window.innerWidth - previewW - 16);
    const top = Math.max(12, Math.min(rect.top - 24, window.innerHeight - previewH - 16));
    setHoverPos({ top, left });
  };

  const handleLeave = () => setHoverPos(null);

  return (
    <>
      <div
        ref={triggerRef}
        role={onClick ? 'button' : undefined}
        tabIndex={onClick ? 0 : undefined}
        title={onClick ? 'Editar produto' : undefined}
        onClick={onClick}
        onKeyDown={onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } : undefined}
        onMouseEnter={handleEnter}
        onMouseLeave={handleLeave}
        className={cn(
          'mx-auto flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-100 transition dark:border-slate-700 dark:bg-[#111524]',
          boxSizeCls,
          onClick && 'cursor-pointer hover:border-[color:var(--sll-b-brand)]'
        )}
      >
        {validSrc ? (
          <img
            src={src as string}
            alt={alt}
            onLoad={(e) => {
              const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
              if (w > 0 && h > 0) {
                const r = w / h;
                if (r < 0.88) setRatioKind('portrait');
                else if (r > 1.15) setRatioKind('landscape');
                else setRatioKind('square');
              }
            }}
            onError={() => {
              setBroken(true);
              setHoverPos(null);
            }}
            className="h-full w-full object-cover"
          />
        ) : (
          <Package size={size === 'sm' ? 16 : 18} className="text-slate-400" />
        )}
      </div>

      {validSrc && hoverPos && typeof document !== 'undefined' &&
        createPortal(
          <div
            style={{ top: hoverPos.top, left: hoverPos.left }}
            className="pointer-events-none fixed z-[250] overflow-hidden rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-2 shadow-2xl animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex max-h-[260px] max-w-[220px] items-center justify-center overflow-hidden rounded-xl bg-slate-50 dark:bg-slate-950">
              <img
                src={src as string}
                alt={alt}
                className="max-h-[260px] max-w-[220px] object-contain"
              />
            </div>
            <p className="mt-1.5 max-w-[220px] truncate px-1 text-center text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              {alt}
            </p>
          </div>,
          document.body
        )}
    </>
  );
}

const selectCls = cn(inputCls, '!w-auto !py-2.5 cursor-pointer');

const TONES = {
  slate: { box: 'bg-slate-100 text-slate-500 dark:bg-slate-800' },
  emerald: { box: 'bg-emerald-50 text-emerald-500 dark:bg-emerald-950/30' },
  rose: { box: 'bg-rose-50 text-rose-500 dark:bg-rose-950/30' },
  sky: { box: 'bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)] dark:bg-[color:var(--sll-b-brand-soft)]' },
  amber: { box: 'bg-amber-50 text-amber-500 dark:bg-amber-950/30' },
} as const;

function MetricCard({ icon: Icon, label, value, tone, active, loading, onClick }: {
  icon: ElementType; label: string; value: number; tone: keyof typeof TONES; active: boolean; loading: boolean; onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="Clique para filtrar a lista"
      className={cn(
        'flex cursor-pointer items-center gap-4 rounded-2xl border bg-white p-5 text-left transition hover:shadow-md dark:bg-[#1a1f2c]',
        active ? 'border-2 border-[color:var(--sll-b-brand)]' : 'border-slate-200 dark:border-slate-800',
      )}
    >
      <span className={cn('flex h-12 w-12 shrink-0 items-center justify-center rounded-xl', TONES[tone].box)}><Icon size={22} /></span>
      <span>
        <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</span>
        <span className="block text-2xl font-bold text-slate-800 dark:text-white">{loading ? '—' : value.toLocaleString('pt-BR')}</span>
      </span>
    </button>
  );
}

type CatalogPerms = { create: boolean; edit: boolean; remove: boolean; stock: boolean; importar: boolean };
const ALL_PERMS: CatalogPerms = { create: true, edit: true, remove: true, stock: true, importar: true };

export default function ProductsCatalog({ mode = 'hub', perms = ALL_PERMS }: { mode?: 'hub' | 'gestor'; perms?: CatalogPerms }) {
  const isGestor = mode === 'gestor';
  const { storeId, loading: lojaLoading } = useLoja();

  const [products, setProducts] = useState([] as CatalogProduct[]);
  const [totalFiltered, setTotalFiltered] = useState(0);
  const [categories, setCategories] = useState([] as CatalogCategory[]);
  const [metrics, setMetrics] = useState({ total: 0, active: 0, inactive: 0, linked: 0, nostock: 0 } as ProductMetrics);
  const [metricsLoading, setMetricsLoading] = useState(true);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [fCat, setFCat] = useState('all');
  const [fStatus, setFStatus] = useState('all' as 'all' | 'active' | 'inactive');
  const [fOrigin, setFOrigin] = useState('all');
  const [availableOrigins, setAvailableOrigins] = useState([] as string[]);
  const [selectingAllGlobal, setSelectingAllGlobal] = useState(false);
  const [fStock, setFStock] = useState('all' as StockFilter);
  const [fLinked, setFLinked] = useState(false);
  const [sortKey, setSortKey] = useState(null as SortKey | null);
  const [asc, setAsc] = useState(true);
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(() => new Set() as Set<string>);
  const [channelExportOpen, setChannelExportOpen] = useState(false);

  const [view, setView] = useState((() => {
    try { return localStorage.getItem(VIEW_KEY) === 'expanded' ? 'expanded' : 'parents'; } catch { return 'parents'; }
  }) as ViewMode);
  const [toggled, setToggled] = useState(() => new Set() as Set<string>);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null as CatalogProduct | null);
  const [catsOpen, setCatsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [del, setDel] = useState(null as { ids: string[]; label: string } | null);
  const [stock, setStock] = useState(() => new Map() as Map<string, number>);
  const [variants, setVariants] = useState(() => new Map() as Map<string, VariantRow[]>);
  const [stockProduct, setStockProduct] = useState(null as CatalogProduct | null);
  const [syncingId, setSyncingId] = useState(null as string | null);
  const [chLinks, setChLinks] = useState(() => new Map() as Map<string, { channel: string; published: boolean }[]>);
  const [activeCh, setActiveCh] = useState([] as ActiveChannelItem[]);
  const [fChannel, setFChannel] = useState('all');
  const [chProduct, setChProduct] = useState(null as CatalogProduct | null);
  const [bulkChOpen, setBulkChOpen] = useState(false);
  const [catDialog, setCatDialog] = useState<{
    ids: string[];
    initialCategoryId?: string | null;
    suggestedNewName?: string | null;
    label?: string;
  } | null>(null);
  const [storeBaseUrl, setStoreBaseUrl] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const reqSeq = useRef(0);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search), 300);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, fCat, fStatus, fOrigin, fStock, fLinked, fChannel, pageSize]);

  const loadMeta = useCallback(async () => {
    if (!storeId) {
      setMetricsLoading(false);
      return;
    }
    setMetricsLoading(true);
    try {
      const [m, c, act] = await Promise.all([
        getProductsMetrics(storeId).catch(() => ({ total: 0, active: 0, inactive: 0, linked: 0, nostock: 0 })),
        listCategories(storeId).catch(() => [] as CatalogCategory[]),
        listActiveChannelItems(storeId).catch(() => [] as ActiveChannelItem[]),
      ]);
      setMetrics(m);
      setCategories(Array.isArray(c) ? c : []);
      setActiveCh(Array.isArray(act) ? act : []);

      try {
        const { supabase } = await import('@/lib/supabase');
        const { data: stRow } = await (supabase as any)
          .from('stores')
          .select('store_url,url')
          .eq('id', storeId)
          .maybeSingle();
        setStoreBaseUrl((stRow?.store_url || stRow?.url || '').trim() || null);
      } catch {
        setStoreBaseUrl(null);
      }

      try {
        const foundOrigins = new Set<string>();
        const { supabase } = await import('@/lib/supabase');
        for (let from = 0; ; from += 1000) {
          const { data: origRows } = await (supabase as any)
            .from('products')
            .select('source_platform, origin, import_source')
            .eq('store_id', storeId)
            .range(from, from + 999);
          if (!origRows || origRows.length === 0) break;
          for (const r of origRows) {
            const k =
              normOriginKey(r.source_platform) ||
              normOriginKey(r.origin) ||
              (r.import_source === 'migracao-manual' ? 'bling' : normOriginKey(r.import_source)) ||
              'manual';
            if (k) foundOrigins.add(k);
          }
          if (origRows.length < 1000) break;
        }
        const ordered = Array.from(foundOrigins).sort((a, b) =>
          (ORIGIN_META[a]?.label ?? a).localeCompare(ORIGIN_META[b]?.label ?? b, 'pt-BR')
        );
        setAvailableOrigins(ordered);
      } catch {
        setAvailableOrigins([]);
      }
    } finally {
      setMetricsLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    if (!lojaLoading) void loadMeta();
  }, [lojaLoading, loadMeta, reloadTick]);

  const loadPage = useCallback(async () => {
    if (lojaLoading) return;
    if (!storeId) {
      setProducts([]);
      setTotalFiltered(0);
      setLoading(false);
      return;
    }

    const seq = ++reqSeq.current;
    setLoading(true);
    try {
      let onlyIds: string[] | null = null;

      if (fLinked) {
        const linkedSet = await listLinkedProductIds(storeId).catch(() => new Set<string>());
        onlyIds = Array.from(linkedSet);
      }

      if (fStock !== 'all') {
        const stockIds = await listStockFilterProductIds(storeId, fStock).catch(() => [] as string[]);
        onlyIds = onlyIds ? onlyIds.filter((id) => stockIds.includes(id)) : stockIds;
      }

      let channelMap: Map<string, { channel: string; published: boolean }[]> | null = null;
      if (fChannel !== 'all') {
        const lk2 = await listChannelLinks(storeId).catch(() => []);
        channelMap = new Map();
        for (const l of (Array.isArray(lk2) ? lk2 : [])) {
          const ch = normChannel(l.channel) || String(l.channel || '').trim().toLowerCase();
          if (!ch) continue;
          const arr = channelMap.get(l.product_id) ?? [];
          if (!arr.some((a) => a.channel === ch)) arr.push({ channel: ch, published: l.published });
          channelMap.set(l.product_id, arr);
        }
        if (fChannel !== 'none') {
          const chIds = Array.from(channelMap.entries())
            .filter(([, arr]) => arr.some((x) => x.channel === fChannel))
            .map(([pid]) => pid);
          onlyIds = onlyIds ? onlyIds.filter((id) => chIds.includes(id)) : chIds;
        }
      }

      const res = await listProductsPage(storeId, {
        page,
        pageSize,
        search: debouncedSearch,
        category: fCat,
        status: fStatus,
        origin: fOrigin,
        onlyIds,
        sortKey,
        asc,
      });

      if (seq !== reqSeq.current) return;

      const safeItems = Array.isArray(res?.items) ? res.items : []; const pageIds = safeItems.map((p) => p.id);
      const [st, vs] = await Promise.all([
        listStockForProducts(storeId, pageIds).catch(() => new Map()),
        listVariantsForProducts(storeId, pageIds).catch(() => new Map()),
      ]);

      if (seq !== reqSeq.current) return;

      if (channelMap) {
        setChLinks(channelMap);
      } else if (pageIds.length > 0) {
        listChannelLinks(storeId)
          .then((lk2) => {
            if (seq !== reqSeq.current) return;
            const m = new Map();
            const idSet = new Set(pageIds);
            for (const l of (Array.isArray(lk2) ? lk2 : [])) {
              if (!idSet.has(l.product_id)) continue;
              const ch = normChannel(l.channel) || String(l.channel || '').trim().toLowerCase();
              if (!ch) continue;
              const arr = m.get(l.product_id) ?? [];
              if (!arr.some((a: any) => a.channel === ch)) arr.push({ channel: ch, published: l.published });
              m.set(l.product_id, arr);
            }
            setChLinks(m);
          })
          .catch(() => {});
      } else {
        setChLinks(new Map());
      }

      setProducts(safeItems);
      setTotalFiltered(res.total);
      setStock(st);
      setVariants(vs);
    } catch (e) {
      if (seq === reqSeq.current) {
        console.error('Erro ao carregar produtos:', e);
        showError('Erro ao carregar produtos.');
      }
    } finally {
      if (seq === reqSeq.current) setLoading(false);
    }
  }, [lojaLoading, storeId, page, pageSize, debouncedSearch, fCat, fStatus, fOrigin, fStock, fLinked, fChannel, sortKey, asc]);

  useEffect(() => {
    void loadPage();
  }, [loadPage, reloadTick]);

  const reload = useCallback(async () => {
    setReloadTick((n) => n + 1);
  }, []);

  const changeView = (v: ViewMode) => {
    setView(v);
    setToggled(new Set());
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* ignora */ }
  };
  const isOpen = (id: string) => (view === 'expanded') !== toggled.has(id);
  const toggleRow = (id: string) =>
    setToggled((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const isTotalOn = fStatus === 'all' && fStock === 'all' && !fLinked;
  const cardTotal = () => { setFStatus('all'); setFStock('all'); setFLinked(false); };
  const cardStatus = (s: 'active' | 'inactive') => { setFLinked(false); setFStock('all'); setFStatus(fStatus === s ? 'all' : s); };
  const cardLinked = () => { setFStatus('all'); setFStock('all'); setFLinked(!fLinked); };
  const cardNoStock = () => { setFStatus('all'); setFLinked(false); setFStock(fStock === 'without' ? 'all' : 'without'); };

  const officialCategories = useMemo(
    () => categories.filter((c) => !c.unlinkedOnly),
    [categories]
  );
  const unlinkedCategories = useMemo(
    () => categories.filter((c) => c.unlinkedOnly),
    [categories]
  );
  const categoryById = useMemo(() => {
    const m = new Map<string, CatalogCategory>();
    for (const c of officialCategories) m.set(c.id, c);
    return m;
  }, [officialCategories]);

  const copyProductLink = async (p: CatalogProduct, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedId(p.id);
    showSuccess('Link do produto copiado!');
    window.setTimeout(() => {
      setCopiedId((cur) => (cur === p.id ? null : cur));
    }, 1800);
  };

  const openBulkCategoryDialog = () => {
    if (selected.size === 0) {
      showError('Marque os produtos na lista (caixinha à esquerda) e clique de novo.');
      return;
    }
    const selProducts = products.filter((p) => selected.has(p.id));
    const distinctRaw = Array.from(
      new Set(
        selProducts
          .filter((p) => !p.category_id && (p.category || p.channel_category))
          .map((p) => (p.category || p.channel_category || '').trim())
          .filter(Boolean)
      )
    );
    setCatDialog({
      ids: Array.from(selected),
      suggestedNewName: distinctRaw.length === 1 ? distinctRaw[0] : '',
      label:
        selProducts.length === 1
          ? selProducts[0].name
          : `${selected.size.toLocaleString('pt-BR')} produtos selecionados`,
    });
  };

  const pageItems = products;
  const pages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const safePage = Math.min(page, pages);
  const allOnPage = pageItems.length > 0 && pageItems.every((p) => selected.has(p.id));

  const sortBy = (k: SortKey) => {
    if (sortKey === k) setAsc(!asc);
    else { setSortKey(k); setAsc(true); }
  };
  const togglePage = () =>
    setSelected((prev) => { const n = new Set(prev); pageItems.forEach((p) => (allOnPage ? n.delete(p.id) : n.add(p.id))); return n; });
  const toggleOne = (id: string) =>
    setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const clearSelection = () => setSelected(new Set());

  const selectAllFiltered = async () => {
    if (!storeId || selectingAllGlobal) return;
    setSelectingAllGlobal(true);
    try {
      let onlyIds: string[] | null = null;
      if (fLinked) {
        const linkedSet = await listLinkedProductIds(storeId).catch(() => new Set<string>());
        onlyIds = Array.from(linkedSet);
      }
      if (fStock !== 'all') {
        const stockIds = await listStockFilterProductIds(storeId, fStock).catch(() => [] as string[]);
        onlyIds = onlyIds ? onlyIds.filter((id) => stockIds.includes(id)) : stockIds;
      }
      if (fChannel !== 'all') {
        const lk2 = await listChannelLinks(storeId).catch(() => []);
        const channelMap = new Map<string, ChannelKey[]>();
        for (const l of (Array.isArray(lk2) ? lk2 : [])) {
          const ch = normChannel(l.channel) || String(l.channel || '').trim().toLowerCase();
          if (!ch) continue;
          const arr = channelMap.get(l.product_id) ?? [];
          if (!arr.includes(ch)) arr.push(ch);
          channelMap.set(l.product_id, arr);
        }
        if (fChannel !== 'none') {
          const chIds = Array.from(channelMap.entries())
            .filter(([, arr]) => arr.includes(fChannel as ChannelKey))
            .map(([pid]) => pid);
          onlyIds = onlyIds ? onlyIds.filter((id) => chIds.includes(id)) : chIds;
        }
      }

      const allIds = new Set<string>();
      const batchSize = 200;
      const totalPages = Math.max(1, Math.ceil(totalFiltered / batchSize));
      for (let p = 1; p <= totalPages; p++) {
        const res = await listProductsPage(storeId, {
          page: p,
          pageSize: batchSize,
          search: debouncedSearch,
          category: fCat,
          status: fStatus,
          origin: fOrigin,
          onlyIds,
          sortKey,
          asc,
        });
        for (const item of res.items) allIds.add(item.id);
        if (res.items.length < batchSize) break;
      }
      setSelected(allIds);
      showSuccess(`${allIds.size.toLocaleString('pt-BR')} produtos selecionados.`);
    } catch {
      showError('Não foi possível selecionar todos os produtos.');
    } finally {
      setSelectingAllGlobal(false);
    }
  };

  const toggleStatus = async (p: CatalogProduct) => {
    if (!storeId) return;
    const next = !p.active;
    setProducts((prev) => prev.map((x) => (x.id === p.id ? { ...x, active: next } : x)));
    setMetrics((m) => ({
      ...m,
      active: Math.max(0, m.active + (next ? 1 : -1)),
      inactive: Math.max(0, m.inactive + (next ? -1 : 1)),
    }));
    try {
      await setProductActive(storeId, p.id, next);
    } catch {
      setProducts((prev) => prev.map((x) => (x.id === p.id ? { ...x, active: p.active } : x)));
      showError('Erro ao alterar status do produto.');
    }
  };

  const confirmDelete = async () => {
    if (!del || !storeId) return;
    try {
      await deleteProducts(storeId, del.ids);
      setSelected(new Set());
      showSuccess(del.ids.length === 1 ? 'Produto removido.' : `${del.ids.length} produtos removidos.`);
      await reload();
    } catch (e) {
      console.error(e);
      showError('Erro ao remover produto(s).');
    } finally {
      setDel(null);
    }
  };

  const syncOne = async (p: CatalogProduct) => {
    if (!storeId) return;
    setSyncingId(p.id);
    try {
      const r = await syncYampi(storeId, p.id);
      await reload();
      showSuccess(r.variants_updated || r.prices_updated ? 'Produto sincronizado com a Yampi.' : 'Produto já estava atualizado.');
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao sincronizar.');
    } finally {
      setSyncingId(null);
    }
  };

  const openEdit = (p: CatalogProduct) => { if (!perms.edit) return; setEditing(p); setFormOpen(true); };

  const Th = ({ k, label, cls }: { k: SortKey; label: string; cls?: string }) => (
    <th onClick={() => sortBy(k)} className={cn('cursor-pointer select-none px-2.5 py-3', cls)}>
      <span className="inline-flex items-center gap-1">
        {label}
        {sortKey === k && (asc ? <ChevronUp size={12} /> : <ChevronDown size={12} />)}
      </span>
    </th>
  );

  const stockBtn = (p: CatalogProduct, n: number) => (
    <button
      type="button"
      onClick={() => { if (perms.stock) setStockProduct(p); }}
      title="Editar estoque"
      className={cn('cursor-pointer rounded-lg px-2.5 py-1 font-mono text-xs font-bold', n > 0 ? 'bg-slate-100 text-slate-700 dark:bg-[#111524] dark:text-white' : 'bg-rose-50 text-rose-600')}
    >
      {n}
    </button>
  );

  const viewBtn = (v: ViewMode, Icon: ElementType, title: string) => (
    <button
      type="button"
      title={title}
      onClick={() => changeView(v)}
      className={cn('cursor-pointer rounded-lg p-1.5 transition', view === v ? 'bg-[color:var(--sll-b-brand)] text-white' : 'text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700')}
    >
      <Icon size={16} />
    </button>
  );

  const btnGhost = 'inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1a1f2c] px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:border-[color:var(--sll-b-brand)] transition cursor-pointer';
  const mLoading = metricsLoading || lojaLoading;
  const listLoading = loading || lojaLoading;

  return (
    <>
      <div className="space-y-6 pb-20">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            {!isGestor && <PageTour tourKey="produtos" steps={produtosTour} />}
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              {isGestor ? 'Produtos' : 'Catálogo de Produtos'}
            </h1>
            {!isGestor && (
              <p className="text-sm text-slate-500 dark:text-slate-400">Base central de produtos, compartilhada com todos os seus módulos SLL.</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {perms.edit && !isGestor && (
              <button type="button" data-tour="prod-categorias" onClick={() => setCatsOpen(true)} className={btnGhost}>
                <Tag size={15} className="text-[color:var(--sll-b-brand)]" /> Categorias
              </button>
            )}
            {perms.importar && (
              <button type="button" data-tour="prod-importar" onClick={() => setImportOpen(true)} className={btnGhost}>
                <Upload size={15} className="text-[color:var(--sll-b-brand)]" /> Importar produtos
              </button>
            )}
            <button
              type="button"
              onClick={() => setChannelExportOpen(true)}
              className={btnGhost}
              title="Exportar produtos para planilha (Excel) ou plataformas conectadas"
            >
              <Send size={15} className="text-[color:var(--sll-b-brand)]" /> Exportar produtos
            </button>
            {isGestor && perms.edit && storeId && (
              <YampiPullButton storeId={storeId} selectedIds={Array.from(selected)} totalFiltered={totalFiltered} onDone={() => void reload()} className={btnGhost} />
            )}
            {perms.create && (
              <button type="button" data-tour="prod-novo" onClick={() => { setEditing(null); setFormOpen(true); }} className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[color:var(--sll-b-brand)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[color:var(--sll-b-brand-hover)]">
                <Plus size={16} /> Novo produto
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          <MetricCard icon={Package} label="Total de produtos" value={metrics.total} tone="slate" active={isTotalOn} loading={mLoading} onClick={cardTotal} />
          <MetricCard icon={BadgeCheck} label="Ativos" value={metrics.active} tone="emerald" active={fStatus === 'active'} loading={mLoading} onClick={() => cardStatus('active')} />
          <MetricCard icon={Ban} label="Inativos" value={metrics.inactive} tone="rose" active={fStatus === 'inactive'} loading={mLoading} onClick={() => cardStatus('inactive')} />
          <MetricCard icon={Link2} label="Vinculados a vídeo" value={metrics.linked} tone="sky" active={fLinked} loading={mLoading} onClick={cardLinked} />
          <MetricCard icon={PackageX} label="Sem estoque" value={metrics.nostock} tone="amber" active={fStock === 'without'} loading={mLoading} onClick={cardNoStock} />
        </div>

        {perms.edit && storeId && <MissingMeasuresBar storeId={storeId} onSaved={() => void reload()} />}

        <div data-tour="prod-lista" className="space-y-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1a1f2c] p-5">
          <div className="flex flex-col gap-3 lg:flex-row">
            <div className="relative flex-1">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nome ou SKU..." className={cn(inputCls, 'pl-10')} />
            </div>
            <div className="flex flex-wrap gap-2">
              <select value={fCat} onChange={(e) => setFCat(e.target.value)} className={selectCls}>
                <option value="all">Todas categorias</option>
                <option value="none">Sem categoria</option>
                {officialCategories.length > 0 && (
                  <optgroup label="Categorias cadastradas">
                    {officialCategories.map((c) => (
                      <option key={c.id} value={`cat:${c.id}:${c.name}`}>
                        {c.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                {unlinkedCategories.length > 0 && (
                  <optgroup label="Categorias dos produtos (não vinculadas)">
                    {unlinkedCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              <select value={fStock} onChange={(e) => setFStock(e.target.value as StockFilter)} className={selectCls}>
                <option value="all">Todo estoque</option>
                <option value="with">Com estoque</option>
                <option value="without">Sem estoque</option>
                <option value="nocontrol">Sem controle</option>
              </select>
              <select value={fStatus} onChange={(e) => setFStatus(e.target.value as 'all' | 'active' | 'inactive')} className={selectCls}>
                <option value="all">Todos status</option>
                <option value="active">Ativos</option>
                <option value="inactive">Inativos</option>
              </select>
              <select value={fChannel} onChange={(e) => setFChannel(e.target.value)} className={selectCls}>
                <option value="all">Todos canais</option>
                {activeCh.map((ch) => <option key={ch.key} value={ch.key}>{ch.label}</option>)}
                <option value="none">Sem canal</option>
              </select>
              <select value={fOrigin} onChange={(e) => setFOrigin(e.target.value)} className={selectCls}>
                <option value="all">Origem cadastros</option>
                {availableOrigins.map((origKey) => (
                  <option key={origKey} value={origKey}>
                    {ORIGIN_META[origKey]?.label ?? CHANNEL_META[origKey as ChannelKey]?.label ?? origKey}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-col items-center justify-between gap-3 rounded-xl bg-slate-50 dark:bg-[#111524] p-3 sm:flex-row">
            <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold text-slate-500">
              <span>{totalFiltered.toLocaleString('pt-BR')} {totalFiltered === 1 ? 'produto encontrado' : 'produtos encontrados'}</span>
              {fLinked && <span className="rounded-full bg-[color:var(--sll-b-brand-soft)] px-3 py-0.5 text-[color:var(--sll-b-brand)]">Vinculados a vídeo</span>}
              {selected.size > 0 && (
                <>
                  <span className="rounded-full bg-[color:color-mix(in_srgb,var(--sll-b-brand)_10%,transparent)] px-3 py-0.5 text-[color:var(--sll-b-brand)]">
                    {selected.size.toLocaleString('pt-BR')} {selected.size === 1 ? 'selecionado' : 'selecionados'}
                  </span>
                  {selected.size < totalFiltered && (
                    <button
                      type="button"
                      disabled={selectingAllGlobal}
                      onClick={() => void selectAllFiltered()}
                      className="cursor-pointer rounded-lg border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] px-2.5 py-1 text-[11px] font-bold text-[color:var(--sll-b-brand)] transition hover:bg-[color:var(--sll-b-brand)] hover:text-white disabled:opacity-50"
                    >
                      {selectingAllGlobal ? 'Selecionando...' : `Selecionar todos os ${totalFiltered.toLocaleString('pt-BR')}`}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={clearSelection}
                    title="Limpar todos os itens selecionados"
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 transition hover:border-rose-300 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    <X size={12} /> Desmarcar
                  </button>
                </>
              )}
            </div>
            <div className="flex items-center gap-3">
              {selected.size > 0 && perms.remove && (
                <button type="button" onClick={() => setDel({ ids: Array.from(selected), label: `${selected.size} ${selected.size === 1 ? 'produto' : 'produtos'}` })} className="inline-flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/20 cursor-pointer">
                  <Trash2 size={14} /> Excluir {selected.size}
                </button>
              )}
              {perms.edit && (
                <button
                  type="button"
                  title="Marque os produtos na lista e vincule todos a uma categoria"
                  onClick={openBulkCategoryDialog}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-[#1a1f2c] dark:text-slate-200"
                >
                  <Tag size={14} className="text-[color:var(--sll-b-brand)]" /> Vincular a categoria{selected.size > 0 ? ' (' + selected.size + ')' : ''}
                </button>
              )}
              {perms.edit && (
                <button
                  type="button"
                  title="Marque os produtos na lista e vincule todos de uma vez"
                  onClick={() => {
                    if (selected.size === 0) { showError('Marque os produtos na lista (caixinha à esquerda) e clique de novo.'); return; }
                    setBulkChOpen(true);
                  }}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[color:var(--sll-b-brand)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[color:var(--sll-b-brand-hover)]"
                >
                  <Globe size={14} /> Vincular a canais{selected.size > 0 ? ' (' + selected.size + ')' : ''}
                </button>
              )}
              <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                {viewBtn('parents', List, 'Só produtos (variações recolhidas)')}
                {viewBtn('expanded', ListTree, 'Produtos com variações expandidas')}
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-400">
                Itens por página
                <select value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} className={cn(inputCls, '!w-auto !py-1 !text-xs cursor-pointer')}>
                  <option value={10}>10</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </label>
            </div>
          </div>

          {listLoading ? (
            <div className="flex justify-center py-16"><Loader2 className="animate-spin text-[color:var(--sll-b-brand)]" /></div>
          ) : !storeId ? (
            <p className="py-12 text-center text-sm text-slate-500">Nenhuma loja vinculada à sua conta.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <th className="w-12 px-2.5 py-3 text-center"><input type="checkbox" checked={allOnPage} onChange={togglePage} className="h-4 w-4 cursor-pointer" /></th>
                    <th className="w-20 px-2.5 py-3 text-center">Foto</th>
                    <Th k="name" label="Produto" cls="text-center" />
                    <th className="px-2.5 py-3 text-center">Estoque</th>
                    <Th k="price" label="Preço" cls="text-center" />
                    <Th k="category" label="Categoria" cls="text-center" />
                    <Th k="origin" label="Origem" cls="text-center" />
                    <th className="px-2.5 py-3 text-center">Canais</th>
                    <Th k="active" label="Status" cls="text-center" />
                    <th className="whitespace-nowrap px-2.5 py-3 text-center">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pageItems.map((p) => {
                    const vs = variants.get(p.id);
                    const expandable = hasRealVariants(vs);
                    const open = expandable && isOpen(p.id);
                    const storeUrl = resolveProductStoreUrl(p, storeBaseUrl);
                    const linkedCat = p.category_id ? categoryById.get(p.category_id) : undefined;
                    const displayCategory = linkedCat?.name || p.category || p.channel_category || null;
                    const isUnlinkedCat = Boolean(displayCategory && !p.category_id);
                    return (
                      <Fragment key={p.id}>
                        <tr className={cn('transition-colors', selected.has(p.id) ? 'bg-[color:color-mix(in_srgb,var(--sll-b-brand)_5%,transparent)]' : 'hover:bg-slate-50 dark:hover:bg-white/[0.02]')}>
                          <td className="px-2.5 py-3 text-center"><input type="checkbox" checked={selected.has(p.id)} onChange={() => toggleOne(p.id)} className="h-4 w-4 cursor-pointer" /></td>
                          <td className="px-2.5 py-3">
                            <ProductThumbPreview src={p.image_url} alt={p.name} onClick={() => openEdit(p)} size="md" />
                          </td>
                          <td className="sll-left px-2.5 py-3">
                            <div className="flex items-center gap-2">
                              {expandable ? (
                                <button type="button" onClick={() => toggleRow(p.id)} title={open ? 'Recolher variações' : `Ver ${vs!.length} variações`} className="cursor-pointer rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-[color:var(--sll-b-brand)] dark:hover:bg-slate-800">
                                  {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                                </button>
                              ) : <span className="inline-block w-5" />}
                              <div className="min-w-0">
                                <p onClick={() => openEdit(p)} className="max-w-[230px] cursor-pointer truncate text-sm font-semibold text-slate-800 hover:text-[color:var(--sll-b-brand)] dark:text-white" title={p.name}>{p.name}</p>
                                {p.sku && <p className="text-[11px] text-slate-400">SKU {p.sku}</p>}
                              </div>
                              {expandable && <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500 dark:bg-slate-800">{vs!.length} var.</span>}
                            </div>
                          </td>
                          <td className="px-2.5 py-3 text-center">
                            {stock.has(p.id) ? stockBtn(p, stock.get(p.id) || 0) : <span className="text-xs text-slate-300">—</span>}
                          </td>
                          <td className="px-2.5 py-3 text-center font-mono text-xs font-bold text-slate-800 dark:text-white">{brl(p.price)}</td>
                          <td className="px-2.5 py-3 text-center">
                            <button
                              type="button"
                              disabled={!perms.edit}
                              onClick={() =>
                                setCatDialog({
                                  ids: [p.id],
                                  initialCategoryId: p.category_id ?? '',
                                  suggestedNewName: isUnlinkedCat ? displayCategory : '',
                                  label: p.name,
                                })
                              }
                              title={
                                isUnlinkedCat
                                  ? `Categoria "${displayCategory}" ainda não vinculada ao cadastro. Clique para vincular.`
                                  : 'Clique para vincular ou alterar categoria'
                              }
                              className={cn(
                                'inline-flex max-w-[155px] items-center gap-1.5 truncate rounded-lg px-2.5 py-1 text-[11px] font-semibold transition',
                                perms.edit ? 'cursor-pointer hover:ring-1 hover:ring-[color:var(--sll-b-brand)]' : 'cursor-default',
                                isUnlinkedCat
                                  ? 'border border-amber-300/80 bg-amber-50/70 text-amber-800 dark:border-amber-700/50 dark:bg-amber-950/30 dark:text-amber-300'
                                  : 'bg-slate-100 text-slate-600 dark:bg-[#111524] dark:text-slate-300'
                              )}
                            >
                              <Tag size={11} className={cn('shrink-0', isUnlinkedCat ? 'text-amber-500' : 'text-[color:var(--sll-b-brand)]')} />
                              <span className="truncate">{displayCategory || 'Sem categoria'}</span>
                            </button>
                          </td>
                          <td className="px-2.5 py-3 text-center">
                            <OriginBadge product={p} />
                          </td>
                          <td className="px-2.5 py-3 text-center">
                            <button
                              type="button"
                              disabled={!perms.edit}
                              onClick={() => setChProduct(p)}
                              title="Escolher canais de venda"
                              className="mx-auto flex min-h-[28px] cursor-pointer flex-wrap items-center justify-center gap-1 rounded-lg px-1.5 py-1 hover:bg-slate-100 disabled:cursor-default dark:hover:bg-slate-800"
                            >
                              {(chLinks.get(p.id) ?? []).map((x) => {
  const chItem = activeCh.find((a) => a.key === x.channel);
  if (chItem?.kind === 'physical' || x.channel.startsWith('pdv')) {
    return (
      <span
        key={x.channel}
        title={chItem?.label ?? x.channel}
        className="inline-flex items-center rounded-md bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-[color:var(--sll-b-brand)] dark:bg-sky-950/40"
      >
        {chItem?.label ?? x.channel}
      </span>
    );
  }
  return <ChannelFavicon key={x.channel} channel={x.channel} pending={!x.published} />;
})}
                              {!(chLinks.get(p.id)?.length) && <span className="text-xs text-slate-300">—</span>}
                            </button>
                          </td>
                          <td className="px-2.5 py-3 text-center">
                            <button type="button" onClick={() => toggleStatus(p)} disabled={!perms.edit} className={cn('h-7 w-[100px] rounded-lg border text-[10px] font-bold uppercase cursor-pointer transition', p.active ? 'border-[color:color-mix(in_srgb,var(--sll-b-brand)_30%,transparent)] bg-[color:color-mix(in_srgb,var(--sll-b-brand)_10%,transparent)] text-[color:var(--sll-b-brand)]' : 'border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-800/40 dark:bg-rose-950/30 dark:text-rose-400')}>
                              {p.active ? 'Ativo' : 'Inativo'}
                            </button>
                          </td>
                          <td className="px-2.5 py-3 text-center">
                            <div className="flex items-center justify-center gap-1">
                              {storeUrl ? (
                                <a
                                  href={storeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Ver na loja"
                                  className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-[color:var(--sll-b-brand)] dark:hover:bg-slate-800"
                                >
                                  <ExternalLink size={15} />
                                </a>
                              ) : (
                                <span
                                  title="Produto sem link na loja"
                                  className="cursor-not-allowed rounded-lg p-1.5 text-slate-300 dark:text-slate-600"
                                >
                                  <ExternalLink size={15} />
                                </span>
                              )}
                              <button
                                type="button"
                                disabled={!storeUrl}
                                title={storeUrl ? 'Copiar link do produto' : 'Produto sem link na loja'}
                                onClick={() => storeUrl && void copyProductLink(p, storeUrl)}
                                className={cn(
                                  'rounded-lg p-1.5 transition',
                                  storeUrl
                                    ? 'cursor-pointer text-slate-400 hover:bg-slate-100 hover:text-[color:var(--sll-b-brand)] dark:hover:bg-slate-800'
                                    : 'cursor-not-allowed text-slate-300 dark:text-slate-600'
                                )}
                              >
                                {copiedId === p.id ? <Check size={15} className="text-emerald-500" /> : <Copy size={15} />}
                              </button>
                              {p.origin === 'yampi' && perms.edit && (
                                <button type="button" onClick={() => syncOne(p)} disabled={syncingId === p.id} title="Sincronizar este produto" className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-[color:var(--sll-b-brand)] disabled:opacity-50 dark:hover:bg-slate-800">
                                  {syncingId === p.id ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
                                </button>
                              )}
                              {perms.edit && (
                                <button type="button" title="Vincular a canais de venda" onClick={() => setChProduct(p)} className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-[color:var(--sll-b-brand)] dark:hover:bg-slate-800"><Globe size={15} /></button>
                              )}
                              {perms.edit && (
                                <button type="button" title="Editar" onClick={() => openEdit(p)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-[color:var(--sll-b-brand)] dark:hover:bg-slate-800 cursor-pointer"><Edit3 size={15} /></button>
                              )}
                              {perms.remove && (
                                <button type="button" title="Excluir" onClick={() => setDel({ ids: [p.id], label: `"${p.name}"` })} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-500 dark:hover:bg-rose-950/40 cursor-pointer"><Trash2 size={15} /></button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {open && vs!.map((v) => (
                          <tr key={v.id} className="bg-slate-50/70 dark:bg-white/[0.02]">
                            <td className="py-2 pl-6 pr-3">
                              <ProductThumbPreview src={v.image_url || p.image_url} alt={variantLabel(v)} size="sm" />
                            </td>
                            <td />
                            <td className="sll-left py-2 pl-12 pr-4">
                              <div className="border-l-2 border-slate-200 pl-3 dark:border-slate-700">
                                <p className="max-w-xs truncate text-xs font-semibold text-slate-700 dark:text-slate-200" title={variantLabel(v)}>{variantLabel(v)}</p>
                                <p className="text-[10px] text-slate-400">SKU {v.sku}</p>
                              </div>
                            </td>
                            <td className="px-4 py-2 text-center">{stockBtn(p, v.stock)}</td>
                            <td className="px-4 py-2 text-center font-mono text-xs text-slate-600 dark:text-slate-300">{v.price != null ? brl(v.price) : '—'}</td>
                            <td colSpan={5} />
                          </tr>
                        ))}
                      </Fragment>
                    );
                  })}
                  {pageItems.length === 0 && (
                    <tr>
                      <td colSpan={10} className="px-6 py-16 text-center">
                        <Package size={40} className="mx-auto mb-3 text-slate-300 dark:text-slate-600" />
                        <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">Nenhum produto encontrado</p>
                        <p className="mt-1 text-xs text-slate-400">{metrics.total > 0 ? 'Tente ajustar os filtros.' : 'Clique em "Novo produto" ou "Importar produtos" para começar.'}</p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {pages > 1 && (
            <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800 pt-4 sm:flex-row">
              <p className="text-xs text-slate-400">Página {safePage} de {pages.toLocaleString('pt-BR')}</p>
              <div className="flex items-center gap-1.5">
                <button type="button" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)} className="rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold disabled:opacity-40 cursor-pointer">Anterior</button>
                <button type="button" disabled={safePage >= pages} onClick={() => setPage(safePage + 1)} className="rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold disabled:opacity-40 cursor-pointer">Próximo</button>
              </div>
            </div>
          )}
        </div>
      </div>

      {storeId && (
        <ProductFormDialog open={formOpen} onOpenChange={setFormOpen} storeId={storeId} productId={editing?.id ?? null} onSaved={() => void reload()} />
      )}
      {catsOpen && storeId && (
        <CategoriesModal storeId={storeId} categories={categories} onChanged={reload} onClose={() => setCatsOpen(false)} />
      )}
      {importOpen && storeId && (
        <ImportModal storeId={storeId} onImported={reload} onClose={() => setImportOpen(false)} />
      )}
      {chProduct && storeId && (
        <Modal title={`Canais: ${chProduct.name}`} onClose={() => setChProduct(null)}>
          <div className="p-6">
            <ProductChannelsPanel storeId={storeId} productId={chProduct.id} onChanged={() => void reload()} />
          </div>
        </Modal>
      )}
      {bulkChOpen && storeId && (
        <ChannelsBulkDialog storeId={storeId} productIds={Array.from(selected)} onClose={() => setBulkChOpen(false)} onDone={() => void reload()} />
      )}
      {catDialog && storeId && (
        <ProductCategoryBulkDialog
          storeId={storeId}
          productIds={catDialog.ids}
          initialCategoryId={catDialog.initialCategoryId}
          suggestedNewName={catDialog.suggestedNewName}
          productLabel={catDialog.label}
          onClose={() => setCatDialog(null)}
          onDone={() => {
            setSelected(new Set());
            void reload();
          }}
        />
      )}
      <ConfirmDeleteDialog
        isOpen={!!del}
        title="Excluir produtos"
        message={del ? `Tem certeza que deseja excluir ${del.label}? Esta ação não pode ser desfeita.` : ''}
        onConfirm={confirmDelete}
        onCancel={() => setDel(null)}
      />
      {stockProduct && storeId && (
        <StockEditDialog
          key={stockProduct.id}
          storeId={storeId}
          product={{ id: stockProduct.id, name: stockProduct.name, origin: stockProduct.origin }}
          variants={variants.get(stockProduct.id) ?? []}
          onSaved={reload}
          onClose={() => setStockProduct(null)}
        />
      )}
      {channelExportOpen && storeId && (
        <ChannelExportModal
          open={channelExportOpen}
          onOpenChange={setChannelExportOpen}
          storeId={storeId}
          entity="products"
          selectedIds={Array.from(selected)}
          categories={categories.map((c) => ({ id: c.id, name: c.name }))}
          defaultCategoryId={fCat !== 'all' ? fCat : ''}
          onExportSheet={() => {
            void exportGestorSection(storeId, 'produtos', 'xlsx')
              .then((count) => showSuccess(`Planilha de produtos exportada (${count} registros).`))
              .catch((e) => showError(`Erro ao exportar planilha: ${(e as Error).message}`));
          }}
        />
      )}
    </>
  );
}








