import { useEffect, useMemo, useState } from 'react';
import { Check, Film, FolderOpen, Loader2, Play, Search, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { cn } from '@/lib/utils';

export interface LibraryVideoItem {
  id: string;
  title: string;
  video_url: string;
  hls_url?: string | null;
  thumbnail_url?: string | null;
  video_source_type?: string | null;
  duration_seconds?: number | null;
  folder_id?: string | null;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  storeId: string;
  currentUrl?: string | null;
  onSelect: (video: LibraryVideoItem) => void;
}

const vidlyticsDb = (supabase as any).schema
  ? (supabase as any).schema('vidlytics')
  : supabase;

function extractYouTubeId(url?: string | null): string | null {
  if (!url) return null;
  const m = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/i);
  return m ? m[1] : null;
}

function fmtDuration(sec?: number | null): string {
  const n = Math.round(Number(sec) || 0);
  if (!n) return '';
  const m = Math.floor(n / 60);
  const r = n % 60;
  return m ? `${m}:${String(r).padStart(2, '0')}` : `${r}s`;
}

export default function LibraryVideoPickerModal({
  open,
  onOpenChange,
  storeId,
  currentUrl,
  onSelect,
}: Props) {
  const [videos, setVideos] = useState<LibraryVideoItem[]>([]);
  const [folders, setFolders] = useState<{ id: string; name: string }[]>([]);
  const [activeFolder, setActiveFolder] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState<LibraryVideoItem | null>(null);

  useEffect(() => {
    if (!open || !storeId) return;
    let alive = true;
    setLoading(true);
    setPicked(null);

    Promise.all([
      vidlyticsDb
        .from('vid_videos')
        .select('id,title,video_url,hls_url,thumbnail_url,thumb_url,video_source_type,duration_seconds,folder_id,status')
        .eq('store_id', storeId)
        .order('created_at', { ascending: false })
        .limit(500),
      vidlyticsDb
        .from('vid_folders')
        .select('id,name')
        .eq('store_id', storeId)
        .order('name', { ascending: true }),
    ])
      .then(([vRes, fRes]) => {
        if (!alive) return;
        const rows = ((vRes.data || []) as any[])
          .filter((r) => {
            const url = String(r.hls_url || r.video_url || '');
            if (!url) return false;
            if (r.video_source_type === 'image') return false;
            if (/\.(jpeg|jpg|gif|png|webp)($|\?)/i.test(url)) return false;
            return true;
          })
          .map((r) => {
            const rawUrl = String(r.hls_url || r.video_url || '');
            const yt = extractYouTubeId(rawUrl);
            const thumb =
              r.thumbnail_url ||
              r.thumb_url ||
              (yt ? `https://img.youtube.com/vi/${yt}/hqdefault.jpg` : null);
            return {
              id: String(r.id),
              title: String(r.title || 'Vídeo sem título'),
              video_url: rawUrl,
              hls_url: r.hls_url || null,
              thumbnail_url: thumb,
              video_source_type: r.video_source_type || null,
              duration_seconds: r.duration_seconds ?? null,
              folder_id: r.folder_id ?? null,
            } as LibraryVideoItem;
          });
        setVideos(rows);
        setFolders((fRes.data || []) as { id: string; name: string }[]);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [open, storeId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return videos.filter((v) => {
      if (activeFolder !== 'ALL') {
        if (activeFolder === 'NONE' && v.folder_id) return false;
        if (activeFolder !== 'NONE' && v.folder_id !== activeFolder) return false;
      }
      if (q && !v.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [videos, activeFolder, search]);

  const footer = (
    <>
      <button type="button" onClick={() => onOpenChange(false)} className={sllBtnGhost}>
        Cancelar
      </button>
      <button
        type="button"
        disabled={!picked}
        onClick={() => {
          if (!picked) return;
          onSelect(picked);
          onOpenChange(false);
        }}
        className={sllBtnPrimary}
      >
        <Check size={15} /> Usar vídeo selecionado
      </button>
    </>
  );

  return (
    <SllModal
      open={open}
      onOpenChange={onOpenChange}
      title="Escolher vídeo da Biblioteca"
      size="lg"
      footer={footer}
    >
      <div className="space-y-4">
        {/* Filtros de busca e pasta */}
        <div className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm space-y-3">
          <div className="relative">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar vídeo na biblioteca pelo título..."
              className="h-10 w-full rounded-xl border border-[color:var(--sll-b-input-border)] bg-[color:var(--sll-b-input-bg)] pl-10 pr-9 text-sm text-[color:var(--sll-b-input-text)] outline-none focus:border-[color:var(--sll-b-brand)] focus:ring-2 focus:ring-[color:var(--sll-b-brand-soft)]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer text-slate-400 hover:text-slate-600"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {folders.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {[{ id: 'ALL', name: 'Todas as pastas' }, { id: 'NONE', name: 'Sem pasta' }, ...folders].map((f) => {
                const on = activeFolder === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setActiveFolder(f.id)}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition',
                      on
                        ? 'bg-[color:var(--sll-b-brand)] text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                    )}
                  >
                    <FolderOpen size={12} />
                    {f.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Grade de vídeos da biblioteca */}
        {loading ? (
          <div className="flex flex-col items-center justify-center py-14 text-slate-400">
            <Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" />
            <p className="mt-2 text-xs">Carregando vídeos da biblioteca...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-10 text-center">
            <Film className="mx-auto mb-2 h-8 w-8 text-slate-300" />
            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">Nenhum vídeo encontrado</p>
            <p className="mt-1 text-xs text-slate-400">
              Envie seus vídeos em <strong>Vidlytics › Biblioteca</strong> para reutilizá-los nos produtos, stories e lives.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {filtered.map((v) => {
              const isSelected = picked?.id === v.id;
              const isCurrent = Boolean(currentUrl && currentUrl === v.video_url);
              const dur = fmtDuration(v.duration_seconds);

              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setPicked(v)}
                  className={cn(
                    'group flex cursor-pointer flex-col overflow-hidden rounded-2xl border bg-[color:var(--sll-b-bg-0)] text-left transition',
                    isSelected
                      ? 'border-2 border-[color:var(--sll-b-brand)] ring-2 ring-[color:var(--sll-b-brand-soft)]'
                      : 'border-[color:var(--sll-b-card-bd)] hover:border-[color:var(--sll-b-brand)]'
                  )}
                >
                  <div className="relative aspect-[9/14] w-full overflow-hidden bg-slate-900">
                    {v.thumbnail_url ? (
                      <img
                        src={v.thumbnail_url}
                        alt={v.title}
                        className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-slate-500">
                        <Film size={24} />
                      </div>
                    )}

                    <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-slate-900 shadow">
                        <Play size={14} className="ml-0.5 fill-current" />
                      </span>
                    </div>

                    {dur && (
                      <span className="absolute bottom-2 right-2 rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                        {dur}
                      </span>
                    )}

                    {isCurrent && !isSelected && (
                      <span className="absolute left-2 top-2 rounded-md bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        Atual
                      </span>
                    )}

                    {isSelected && (
                      <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-[color:var(--sll-b-brand)] text-white shadow">
                        <Check size={14} />
                      </span>
                    )}
                  </div>

                  <div className="p-2.5">
                    <p className="line-clamp-2 text-xs font-semibold text-slate-800 dark:text-slate-100" title={v.title}>
                      {v.title}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </SllModal>
  );
}
