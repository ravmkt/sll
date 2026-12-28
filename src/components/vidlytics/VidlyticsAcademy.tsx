import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Play, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';

type AcademyVideo = { id: string; title: string; thumbnail: string; published: string };

export type AcademyVariant =
  | 'hub'
  | 'gestor'
  | 'vidlytics'
  | 'streamsell'
  | 'builder'
  | 'pulse'
  | 'promocoes'
  | 'medidas'
  | 'tryon';

const CHANNEL_URL =
  (import.meta.env.VITE_ACADEMY_CHANNEL_URL as string | undefined) || 'https://www.youtube.com';
const SUBSCRIBE_URL =
  CHANNEL_URL + (CHANNEL_URL.includes('?') ? '&' : '?') + 'sub_confirmation=1';

const PLAYLISTS: Record<AcademyVariant, { id: string; description: string; moreText: string }> = {
  hub: {
    id: (import.meta.env.VITE_ACADEMY_HUB_PLAYLIST_ID as string | undefined) || '',
    description:
      'Aulas e dicas do nosso canal para impulsionar o seu e-commerce: operação, tráfego, margem e vendas.',
    moreText: 'Veja mais vídeos e dicas para impulsionar o seu e-commerce no nosso canal do YouTube.',
  },
  gestor: {
    id: (import.meta.env.VITE_ACADEMY_GESTOR_PLAYLIST_ID as string | undefined) || 'PLWaadQrBagl0',
    description:
      'Aprenda a dominar o Gestor: pedidos, estoque, financeiro, PDV, etiquetas e notas fiscais.',
    moreText: 'Veja todas as aulas do Gestor na playlist oficial do SLL Academy.',
  },
  vidlytics: {
    id: (import.meta.env.VITE_VIDLYTICS_PLAYLIST_ID as string | undefined) || 'PLXIC2kT2lvP0',
    description:
      'Veja como configurar o Vidlytics, tire dúvidas e aprenda dicas para vender mais com vídeos interativos.',
    moreText: 'Veja todos os vídeos do Vidlytics na playlist oficial do SLL Academy.',
  },
  streamsell: {
    id: (import.meta.env.VITE_ACADEMY_STREAMSELL_PLAYLIST_ID as string | undefined) || 'PLXLk_7UcEE28',
    description:
      'Aprenda a configurar sua live, apresentar seus produtos e vender mais com Stream Sell.',
    moreText: 'Veja todas as aulas do Stream Sell na playlist oficial do SLL Academy.',
  },
  builder: {
    id: (import.meta.env.VITE_ACADEMY_BUILDER_PLAYLIST_ID as string | undefined) || 'PLId8mpYINIWs',
    description:
      'Aprenda a criar páginas que convertem, usar os templates e captar mais leads com o Builder.',
    moreText: 'Veja todas as aulas do Builder na playlist oficial do SLL Academy.',
  },
  pulse: {
    id: (import.meta.env.VITE_ACADEMY_PULSE_PLAYLIST_ID as string | undefined) || 'PLADOXo_f_UyM',
    description:
      'Aprenda a criar alertas, gatilhos, prova social e campanhas de alta conversão com o Pulse.',
    moreText: 'Veja todas as aulas do Pulse na playlist oficial do SLL Academy.',
  },
  promocoes: {
    id: (import.meta.env.VITE_ACADEMY_PROMOCOES_PLAYLIST_ID as string | undefined) || 'PLOKrCnSLEH2g',
    description:
      'Aprenda a montar campanhas, roletas, artes promocionais e ofertas que aumentam seu ticket médio.',
    moreText: 'Veja todas as aulas de Promoções na playlist oficial do SLL Academy.',
  },
  medidas: {
    id: (import.meta.env.VITE_ACADEMY_MEDIDAS_PLAYLIST_ID as string | undefined) || 'PLMPYkMHI8xCs',
    description:
      'Aprenda a configurar tabelas de medidas inteligentes para reduzir trocas e aumentar a conversão.',
    moreText: 'Veja todas as aulas de Medidas na playlist oficial do SLL Academy.',
  },
  tryon: {
    id: (import.meta.env.VITE_ACADEMY_TRYON_PLAYLIST_ID as string | undefined) || 'PLRkDmGTwUPNc',
    description:
      'Aprenda a ativar o provador virtual Try-On na sua loja e encantar clientes na hora da compra.',
    moreText: 'Veja todas as aulas do Try-On na playlist oficial do SLL Academy.',
  },
};

function YoutubeMark({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2C2 8.8 2 12 2 12s0 3.2.4 4.8a2.5 2.5 0 0 0 1.8 1.8C5.8 19 12 19 12 19s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8c.4-1.6.4-4.8.4-4.8s0-3.2-.4-4.8ZM10 15V9l5.2 3Z"
      />
    </svg>
  );
}

export default function VidlyticsAcademy({ variant = 'vidlytics' }: { variant?: AcademyVariant }) {
  const cfg = PLAYLISTS[variant] ?? PLAYLISTS.hub;
  const playlistId = cfg.id;
  const playlistUrl = playlistId ? `https://www.youtube.com/playlist?list=${playlistId}` : SUBSCRIBE_URL;
  const [videos, setVideos] = useState<AcademyVideo[]>([]);
  const [loading, setLoading] = useState(Boolean(playlistId));
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<AcademyVideo | null>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!playlistId) {
      setVideos([]);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    supabase.functions
      .invoke('youtube-playlist', { body: { playlist_id: playlistId } })
      .then(({ data, error: err }) => {
        if (!alive) return;
        if (err || !Array.isArray(data?.videos)) {
          setError(null);
          setVideos([]);
          return;
        }
        setVideos(data.videos as AcademyVideo[]);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [playlistId]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActive(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);

  const scrollBy = (dir: 1 | -1) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(252, el.clientWidth * 0.8), behavior: 'smooth' });
  };

  const arrowCls =
    'absolute top-[4.2rem] z-10 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] text-[color:var(--sll-b-brand)] shadow hover:bg-[color:var(--sll-surface-2)]';

  return (
    <section
      data-tour="academy"
      className="flex h-full w-full max-w-2xl flex-col gap-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm transition-shadow duration-200 hover:shadow-md"
    >
      <div className="flex flex-col items-start gap-2">
        <img
          src="/assets/sll-academy-logo-wide-transp.png"
          alt="SLL Academy"
          className="w-auto max-w-none shrink-0 object-contain object-left"
          style={{ height: 30, width: 'auto' }}
        />
        <p className="text-sm font-medium text-[color:var(--sll-muted)]">{cfg.description}</p>
      </div>

      {loading && <p className="text-sm text-[color:var(--sll-muted)]">Carregando vídeos...</p>}
      {error && <p className="text-sm text-rose-600">{error}</p>}

      {!loading && videos.length === 0 && (
        <div className="flex flex-1 flex-col justify-between gap-3 rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface-2)] p-4">
          <div className="space-y-1">
            <p className="text-sm font-bold text-[color:var(--sll-text)]">
              {playlistId ? 'Aulas práticas na playlist do módulo' : 'Aulas e novidades no canal SLL Academy'}
            </p>
            <p className="text-xs text-[color:var(--sll-muted)]">{cfg.moreText}</p>
          </div>
          <a
            href={playlistUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex w-fit items-center gap-2 rounded-lg bg-[color:var(--sll-b-brand)] px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-[color:var(--sll-b-brand-hover)]"
          >
            <YoutubeMark className="h-4 w-4" />
            {playlistId ? 'Abrir playlist no YouTube' : 'Acessar canal no YouTube'}
          </a>
        </div>
      )}

      {videos.length > 0 && (
        <div className="relative">
          {videos.length >= 2 && (
            <button type="button" aria-label="Anterior" onClick={() => scrollBy(-1)} className={`${arrowCls} left-2`}>
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}
          <div
            ref={trackRef}
            className="flex snap-x snap-mandatory items-start gap-3 overflow-x-auto scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {videos.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setActive(v)}
                className="group w-60 shrink-0 cursor-pointer snap-start text-left"
              >
                <div className="relative aspect-video overflow-hidden rounded-xl bg-slate-100">
                  <img src={v.thumbnail} alt={v.title} loading="lazy" className="h-full w-full object-cover" />
                  <div className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors group-hover:bg-black/20">
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-white/95 shadow transition-transform group-hover:scale-110">
                      <Play className="ml-0.5 h-4 w-4 fill-[color:var(--sll-b-brand)] text-[color:var(--sll-b-brand)]" />
                    </div>
                  </div>
                </div>
                <p className="mt-2 line-clamp-2 text-xs font-semibold leading-snug text-[color:var(--sll-text)]">{v.title}</p>
              </button>
            ))}

            <div className="w-60 shrink-0 snap-start">
              <a
                href={playlistUrl}
                target="_blank"
                rel="noreferrer"
                className="flex h-[135px] w-full flex-col items-center justify-center gap-1.5 overflow-hidden rounded-xl bg-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand-hover)] p-3 text-center text-white shadow-sm transition-transform hover:scale-[1.02]"
              >
                <YoutubeMark className="h-7 w-7" />
                <span className="text-sm font-black leading-tight">Quer ver mais?</span>
                <span className="line-clamp-3 text-[11px] font-medium leading-snug text-white/90">
                  {cfg.moreText}
                </span>
              </a>
              <p className="mt-2 text-xs font-semibold leading-snug text-[color:var(--sll-text)]">Ver playlist completa</p>
            </div>
          </div>
          {videos.length >= 2 && (
            <button type="button" aria-label="Próximo" onClick={() => scrollBy(1)} className={`${arrowCls} right-2`}>
              <ChevronRight className="h-5 w-5" />
            </button>
          )}
        </div>
      )}

      <a
        href={playlistUrl}
        target="_blank"
        rel="noreferrer"
        className={`mt-auto inline-flex items-center gap-1.5 self-end text-xs font-bold hover:underline ${
          variant === 'streamsell' ? 'text-red-600' : 'text-[color:var(--sll-b-brand)]'
        }`}
      >
        <Play className="h-3.5 w-3.5" /> Assistir e se inscrever <ArrowRight className="h-3 w-3" />
      </a>

      {active && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4"
          onClick={() => setActive(null)}
          role="dialog"
          aria-modal="true"
          aria-label={active.title}
        >
          <div className="w-full max-w-3xl overflow-hidden rounded-2xl bg-[color:var(--sll-surface)] shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 px-4 py-3">
              <h4 className="text-sm font-bold leading-snug text-[color:var(--sll-text)]">{active.title}</h4>
              <button type="button" aria-label="Fechar" onClick={() => setActive(null)} className="cursor-pointer p-1 text-slate-400 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="aspect-video bg-black">
              <iframe
                key={active.id}
                src={`https://www.youtube-nocookie.com/embed/${active.id}?autoplay=1&rel=0`}
                title={active.title}
                className="h-full w-full"
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                allowFullScreen
              />
            </div>
            <div className="p-4">
              <a
                href={playlistUrl}
                target="_blank"
                rel="noreferrer"
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-red-700"
              >
                <YoutubeMark className="h-4 w-4" />
                VER MAIS VÍDEOS E ASSINAR O CANAL NO YOUTUBE
              </a>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

