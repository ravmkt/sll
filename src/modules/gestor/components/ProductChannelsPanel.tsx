import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Send } from 'lucide-react';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import { runBidirectionalSync } from '@/services/catalogSyncService';
import { CHANNEL_META, listActiveChannels } from '../services/canais';
import type { ChannelKey } from '../services/canais';
import { listChannelLinks, setChannelLink } from '../services/vinculos';
import ChannelFavicon, { normChannel } from './ChannelFavicon';

type Props = { storeId: string; productId: string; onChanged?: () => void };

export default function ProductChannelsPanel({ storeId, productId, onChanged }: Props) {
  const [linked, setLinked] = useState(() => new Map<ChannelKey, boolean>());
  const [active, setActive] = useState<ChannelKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<ChannelKey | null>(null);
  const [pushing, setPushing] = useState<ChannelKey | null>(null);

  const load = useCallback(async () => {
    try {
      const [links, act] = await Promise.all([listChannelLinks(storeId), listActiveChannels(storeId)]);
      const m = new Map<ChannelKey, boolean>();
      for (const l of (Array.isArray(links) ? links : [])) {
        if (l.product_id !== productId) continue;
        const k = normChannel(l.channel);
        if (k) m.set(k, l.published);
      }
      setLinked(m);
      setActive(Array.isArray(act) ? act : []);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [storeId, productId]);

  useEffect(() => { void load(); }, [load]);

  const toggle = async (ch: ChannelKey) => {
    const on = linked.has(ch);
    setBusy(ch);
    try {
      await setChannelLink(storeId, [productId], ch, !on);
      showSuccess(on ? `Removido de ${CHANNEL_META[ch].label}.` : `Vinculado a ${CHANNEL_META[ch].label}.`);
      await load();
      onChanged?.();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const handleSendToChannel = async (ch: ChannelKey) => {
    const label = CHANNEL_META[ch].label;
    setPushing(ch);
    try {
      const res = await runBidirectionalSync({
        storeId,
        direction: 'gestor_to_platform',
        channels: [ch],
        scope: 'selected',
        selectedIds: [productId],
        options: {
          texts: true,
          media: true,
          prices: true,
          stock: true,
          measures: true,
          overwrite: true,
          createNew: true,
        },
      });
      const rep = res.reports[0];
      if (rep && rep.failed > 0) {
        showError(rep.note || `Não foi possível enviar o produto para ${label}.`);
      } else {
        showSuccess(rep?.note || `Produto enviado para ${label} com sucesso!`);
      }
      await load();
      onChanged?.();
    } catch (e) {
      showError(e instanceof Error ? e.message : `Erro ao enviar produto para ${label}.`);
    } finally {
      setPushing(null);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="animate-spin text-[color:var(--sll-b-brand)]" />
      </div>
    );
  }

  const isBusyAny = busy !== null || pushing !== null;

  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Escolha em quais canais este produto é vendido e divulgado. A alteração vale na hora, sem precisar salvar o produto.
      </p>
      <ul className="divide-y divide-slate-100 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] shadow-sm dark:divide-slate-800">
        {(Object.keys(CHANNEL_META) as ChannelKey[]).map((ch) => {
          const on = linked.has(ch);
          const pending = on && linked.get(ch) === false;
          const enabled = active.includes(ch) || on;
          const label = CHANNEL_META[ch].label;
          const isSendingThis = pushing === ch;

          return (
            <li key={ch} className="flex flex-wrap items-center gap-3 px-4 py-3.5">
              <ChannelFavicon channel={ch} size={24} pending={pending} />
              <div className="min-w-0 flex-1">
                <p className={cn('text-sm font-semibold', !enabled && 'text-slate-400')}>{label}</p>
                <p className="text-[11px] text-slate-400">
                  {!enabled ? (
                    <>
                      Canal inativo. Ative ou integre em{' '}
                      <Link
                        to="/dashboard/modules/gestor/canais"
                        className="font-semibold text-[color:var(--sll-b-brand)] underline hover:text-[color:var(--sll-b-brand-hover)]"
                      >
                        Configurações › Canais
                      </Link>
                      .
                    </>
                  ) : pending ? (
                    'Vinculado, aguardando publicação no canal.'
                  ) : on ? (
                    'Vendido neste canal.'
                  ) : (
                    'Não vendido neste canal.'
                  )}
                </p>
              </div>

              <div className="flex items-center gap-2.5">
                {enabled && on && (
                  <button
                    type="button"
                    disabled={isBusyAny}
                    onClick={() => void handleSendToChannel(ch)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--sll-b-brand)] transition hover:bg-[color:var(--sll-b-brand)] hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isSendingThis ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                    {isSendingThis ? 'Enviando...' : `Enviar para ${label}`}
                  </button>
                )}

                {busy === ch && <Loader2 size={15} className="animate-spin text-[color:var(--sll-b-brand)]" />}

                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  disabled={!enabled || isBusyAny}
                  onClick={() => void toggle(ch)}
                  className="cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span className={cn('relative block h-5 w-9 rounded-full transition-colors', on ? 'bg-emerald-500' : 'bg-slate-300')}>
                    <span className={cn('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all', on ? 'left-[18px]' : 'left-0.5')} />
                  </span>
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
