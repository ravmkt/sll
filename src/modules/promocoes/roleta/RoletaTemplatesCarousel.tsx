import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye } from 'lucide-react';
import { TEMPLATES, type TemplateKey } from './templates';
import { WheelPreview } from './WheelPreview';
import { SAMPLE_LABELS } from './RoletaPopupPreview';

const ARROW =
  'absolute top-[44%] z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border bg-card text-muted-foreground shadow-lg transition hover:scale-105 hover:text-[color:var(--sll-p-text)]';

export function RoletaTemplatesCarousel({ onView }: { onView: (key: TemplateKey) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const check = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 10);
    setCanRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 10);
  }, []);

  useEffect(() => {
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, [check]);

  const go = (dir: -1 | 1) => ref.current?.scrollBy({ left: dir * 340, behavior: 'smooth' });

  return (
    <div className="relative py-2">
      {canLeft && <button type="button" aria-label="Anterior" onClick={() => go(-1)} className={ARROW + ' -left-3'}><ChevronLeft className="h-6 w-6" /></button>}
      {canRight && <button type="button" aria-label="Próximo" onClick={() => go(1)} className={ARROW + ' -right-3'}><ChevronRight className="h-6 w-6" /></button>}

      <div ref={ref} onScroll={check} className="flex snap-x snap-mandatory gap-6 overflow-x-auto px-1 pb-4 pt-1" style={{ scrollbarWidth: 'none' }}>
        {(Object.keys(TEMPLATES) as TemplateKey[]).map((key) => {
          const t = TEMPLATES[key];
          return (
            <div key={key} className="flex w-[290px] shrink-0 snap-start flex-col gap-2 sm:w-[320px]">
              <span className="px-1 text-sm font-medium text-[color:var(--sll-p-text)]">{t.name}</span>
              <button
                type="button" onClick={() => onView(key)}
                className="relative flex aspect-[16/10] w-full cursor-pointer flex-col items-center justify-center gap-1 overflow-hidden rounded-xl border border-[color:var(--sll-tbl-border)] shadow-sm transition-all hover:shadow-md"
                style={{ background: t.style.bg, color: t.style.popup_text }}
              >
                <span className="text-xs font-bold">{t.style.title}</span>
                <div style={{ width: 130, height: 130 }}>
                  <div style={{ transform: 'scale(0.5)', transformOrigin: 'top left' }}>
                    <WheelPreview labels={SAMPLE_LABELS} style={t.style} size={260} />
                  </div>
                </div>
              </button>
              <div className="flex justify-center pt-1">
                <button type="button" onClick={() => onView(key)} className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold text-[color:var(--sll-tbl-muted)] transition-colors hover:text-[color:var(--sll-p-text)]">
                  <Eye size={15} /> Visualizar
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}