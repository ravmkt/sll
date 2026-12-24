import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { fetchActive, track, type ActiveItem } from '@/services/marketingPublic';

export default function GestorBannerCarousel({ storeId }: { storeId?: string | null }) {
  const [items, setItems] = useState([] as ActiveItem[]);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [winCols, setWinCols] = useState(5);
  const counted = useRef(new Set() as Set<string>);
  const dragStartX = useRef(null as number | null);
  const dragged = useRef(false);

  useEffect(() => {
    const updateCols = () => {
      const w = window.innerWidth;
      setWinCols(w >= 1280 ? 5 : w >= 1024 ? 4 : w >= 640 ? 2 : 1);
    };
    updateCols();
    window.addEventListener('resize', updateCols);
    return () => window.removeEventListener('resize', updateCols);
  }, []);

  useEffect(() => {
    if (!storeId) { setItems([]); return; }
    let alive = true;
    fetchActive(storeId, 'gestor')
      .then((list) => {
        if (!alive) return;
        const banners = list.filter((i) => i.kind === 'banner' && i.banner_format !== 'vertical');
        setItems(banners);
        setIndex(0);
      })
      .catch(() => { if (alive) setItems([]); });
    return () => { alive = false; };
  }, [storeId]);

  const total = items.length;
  const isSingle = items[0]?.banner_layout === 'single';
  const cols = isSingle ? 1 : winCols;
  const maxIndex = Math.max(0, total - cols);
  const safeIndex = Math.min(index, maxIndex);

  const autoplay = items[0]?.carousel_autoplay !== false;
  const intervalMs = Math.max(2000, Number(items[0]?.carousel_interval_sec || 5) * 1000);

  useEffect(() => {
    if (!autoplay || maxIndex <= 0 || paused) return;
    const t = window.setInterval(() => {
      setIndex((prev) => (prev >= maxIndex ? 0 : prev + 1));
    }, intervalMs);
    return () => window.clearInterval(t);
  }, [autoplay, maxIndex, paused, intervalMs]);

  useEffect(() => {
    if (!storeId || total === 0) return;
    const visible = items.slice(safeIndex, safeIndex + cols);
    for (const it of visible) {
      const key = `${it.id}:${it.slide ?? 0}`;
      if (!counted.current.has(key)) {
        counted.current.add(key);
        void track(it.id, storeId, 'impression');
      }
    }
  }, [items, safeIndex, cols, storeId, total]);

  if (total === 0) return null;

  const prev = () => setIndex((i) => (i <= 0 ? maxIndex : i - 1));
  const next = () => setIndex((i) => (i >= maxIndex ? 0 : i + 1));

  const openBanner = (it: ActiveItem) => {
    if (dragged.current) return;
    if (storeId) void track(it.id, storeId, 'click');
    if (!it.cta_url) return;
    if (/^https?:\/\//i.test(it.cta_url)) window.open(it.cta_url, '_blank', 'noopener');
    else window.location.assign(it.cta_url);
  };

  const onPointerDown = (clientX: number) => {
    dragStartX.current = clientX;
    dragged.current = false;
  };

  const onPointerUp = (clientX: number) => {
    if (dragStartX.current === null) return;
    const delta = clientX - dragStartX.current;
    dragStartX.current = null;
    if (Math.abs(delta) > 40) {
      dragged.current = true;
      if (delta < 0) next();
      else prev();
      window.setTimeout(() => { dragged.current = false; }, 120);
    }
  };

  const stepPct = 100 / cols;

  return (
    <section
      aria-label="Destaques e oportunidades"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onMouseDown={(e) => onPointerDown(e.clientX)}
      onMouseUp={(e) => onPointerUp(e.clientX)}
      onTouchStart={(e) => onPointerDown(e.touches[0].clientX)}
      onTouchEnd={(e) => onPointerUp(e.changedTouches[0].clientX)}
      className="group relative select-none"
    >
      <div className="overflow-hidden rounded-2xl">
        <div
          className="flex transition-transform duration-500 ease-out"
          style={{ transform: `translateX(-${safeIndex * stepPct}%)` }}
        >
          {items.map((it, n) => (
            <div
              key={`${it.id}-${it.slide ?? n}-${n}`}
              style={{ flex: `0 0 ${stepPct}%` }}
              className={cols === 1 ? 'w-full' : 'px-1.5 first:pl-0 last:pr-0'}
            >
              {it.image_url ? (
                <button
                  type="button"
                  onClick={() => openBanner(it)}
                  aria-label={it.title}
                  className={
                    'block h-full w-full overflow-hidden rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] shadow-xs transition hover:border-[color:var(--sll-b-brand)] ' +
                    (it.cta_url ? 'cursor-pointer' : 'cursor-default')
                  }
                >
                  <img
                    src={it.image_url}
                    alt={it.title}
                    draggable={false}
                    className={cols === 1 ? 'block h-auto max-h-36 w-full object-cover' : 'block h-24 w-full object-cover sm:h-28'}
                  />
                </button>
              ) : (
                <div
                  onClick={() => openBanner(it)}
                  className={
                    'flex h-24 flex-col justify-between rounded-2xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] p-3 sm:h-28 ' +
                    (it.cta_url ? 'cursor-pointer' : 'cursor-default')
                  }
                >
                  <div>
                    <p className="text-sm font-bold text-slate-800 dark:text-white">{it.title}</p>
                    {it.body && <p className="mt-1 line-clamp-2 text-xs text-slate-600 dark:text-slate-300">{it.body}</p>}
                  </div>
                  {it.cta_url && (
                    <span className="inline-flex w-fit items-center rounded-xl bg-[color:var(--sll-b-brand)] px-3 py-1.5 text-xs font-bold text-white">
                      {it.cta_label || 'Saiba mais'}
                    </span>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {maxIndex > 0 && (
        <>
          <button
            type="button"
            onClick={prev}
            aria-label="Banner anterior"
            className="absolute left-2 top-1/2 z-10 -translate-y-1/2 cursor-pointer rounded-full border border-[color:var(--sll-b-card-bd)] bg-white/90 p-1.5 text-slate-700 opacity-0 shadow-md transition hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)] group-hover:opacity-100 dark:bg-slate-900/90 dark:text-slate-200"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            onClick={next}
            aria-label="Próximo banner"
            className="absolute right-2 top-1/2 z-10 -translate-y-1/2 cursor-pointer rounded-full border border-[color:var(--sll-b-card-bd)] bg-white/90 p-1.5 text-slate-700 opacity-0 shadow-md transition hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)] group-hover:opacity-100 dark:bg-slate-900/90 dark:text-slate-200"
          >
            <ChevronRight size={16} />
          </button>

          <div className="mt-2.5 flex justify-center gap-1.5">
            {Array.from({ length: maxIndex + 1 }).map((_, dotIdx) => (
              <button
                key={dotIdx}
                type="button"
                aria-label={`Posição ${dotIdx + 1}`}
                onClick={() => setIndex(dotIdx)}
                className={
                  dotIdx === safeIndex
                    ? 'h-1.5 w-5 cursor-pointer rounded-full bg-[color:var(--sll-b-brand)] transition-all'
                    : 'h-1.5 w-1.5 cursor-pointer rounded-full bg-slate-300 transition-all hover:bg-slate-400 dark:bg-slate-700'
                }
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

