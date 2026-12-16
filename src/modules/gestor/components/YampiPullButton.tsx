import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeftRight, ArrowRight, CheckCircle2, Info, Loader2, RefreshCw, Settings2,
} from 'lucide-react';
import { Modal, primaryBtn } from '@/components/products/Modal';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import {
  listSyncChannels,
  runBidirectionalSync,
  type AvailableSyncChannel,
  type BidirectionalSyncResult,
  type SyncDirection,
  type SyncScope,
} from '@/services/catalogSyncService';
import type { PullOptions } from '@/services/yampiService';
import ChannelLogo from './ChannelLogo';

type Props = {
  storeId: string;
  selectedIds?: string[];
  totalFiltered?: number;
  onDone?: () => void;
  className?: string;
};

const GROUPS: { key: keyof PullOptions; label: string; hint: string }[] = [
  { key: 'texts', label: 'Textos e cadastro', hint: 'Nome, descrição, categoria, status ativo e variações' },
  { key: 'media', label: 'Imagens e link', hint: 'Imagem principal, galeria e URL do produto' },
  { key: 'prices', label: 'Preços', hint: 'Preço cheio e promocional do produto e variações' },
  { key: 'stock', label: 'Estoque', hint: 'Saldo disponível por variação e total' },
  { key: 'measures', label: 'Medidas', hint: 'Peso, altura, largura e comprimento' },
];

export default function YampiPullButton({
  storeId,
  selectedIds = [],
  totalFiltered = 0,
  onDone,
  className,
}: Props) {
  const [open, setOpen] = useState(false);
  const [loadingChannels, setLoadingChannels] = useState(false);
  const [channels, setChannels] = useState<AvailableSyncChannel[]>([]);
  const [pickedChannels, setPickedChannels] = useState<Set<string>>(new Set());

  const [direction, setDirection] = useState<SyncDirection>('gestor_to_platform');
  const [scope, setScope] = useState<SyncScope>('all');
  const [opts, setOpts] = useState<PullOptions>({
    texts: true,
    media: true,
    prices: true,
    stock: true,
    measures: true,
    overwrite: false,
    createNew: true,
  });

  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState<{ pct: number; label: string } | null>(null);
  const [result, setResult] = useState<BidirectionalSyncResult | null>(null);

  useEffect(() => {
    if (!open || !storeId) return;
    let alive = true;
    setLoadingChannels(true);
    setResult(null);
    setProg(null);
    setScope(selectedIds.length > 0 ? 'selected' : 'all');

    listSyncChannels(storeId)
      .then((list) => {
        if (!alive) return;
        setChannels(list);
        const activeDefaults = list.filter((c) => c.active || c.connected).map((c) => c.key);
        setPickedChannels(new Set(activeDefaults.length ? activeDefaults : list.slice(0, 1).map((c) => c.key)));
      })
      .catch((e) => {
        if (alive) showError((e as Error).message || 'Erro ao carregar plataformas.');
      })
      .finally(() => {
        if (alive) setLoadingChannels(false);
      });

    return () => {
      alive = false;
    };
  }, [open, storeId, selectedIds.length]);

  const toggleChannel = (key: string) => {
    setPickedChannels((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const close = () => {
    if (busy) return;
    setOpen(false);
    setResult(null);
    setProg(null);
  };

  const anyGroup = opts.texts || opts.media || opts.prices || opts.stock || opts.measures || opts.createNew;
  const canSubmit =
    !busy &&
    !loadingChannels &&
    pickedChannels.size > 0 &&
    anyGroup &&
    (direction === 'platform_to_gestor' || scope === 'all' || selectedIds.length > 0);

  const handleRun = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setResult(null);
    setProg({ pct: 5, label: 'Iniciando sincronização...' });
    try {
      const res = await runBidirectionalSync({
        storeId,
        direction,
        channels: Array.from(pickedChannels),
        scope,
        selectedIds,
        options: opts,
        onProgress: (pct, label) => setProg({ pct, label }),
      });
      setResult(res);
      showSuccess('Sincronização concluída!');
      onDone?.();
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao sincronizar.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          className ??
          'inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-[#1a1f2c] dark:text-slate-200'
        }
      >
        <RefreshCw size={15} className="text-[color:var(--sll-b-brand)]" /> Sincronizar
      </button>

      {open && (
        <Modal wide title="Sincronização entre Gestor e Plataformas" onClose={close}>
          <div className="space-y-5 p-6">
            {/* AVISO DE GOVERNANÇA: O GESTOR É QUEM MANDA */}
            <div className="flex items-start gap-3 rounded-2xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] p-4">
              <Info size={18} className="mt-0.5 shrink-0 text-[color:var(--sll-b-brand)]" />
              <div className="space-y-1 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                <p className="font-bold text-[color:var(--sll-b-brand)]">
                  Regra de governança: O Gestor é o cadastro mestre (quem manda).
                </p>
                <p>
                  • <strong>Alterações feitas no Gestor</strong> são transmitidas <strong>automaticamente</strong> às plataformas vinculadas.
                </p>
                <p>
                  • <strong>Alterações feitas diretamente nas plataformas</strong> <strong>NÃO são transmitidas</strong> ao Gestor automaticamente — apenas quando você executa a sincronização manual abaixo.
                </p>
              </div>
            </div>

            {!result ? (
              <>
                {/* 1. DIREÇÃO DA SINCRONIZAÇÃO (2 VIAS) */}
                <div className="space-y-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                    1. Escolha o sentido da sincronização
                  </label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setDirection('gestor_to_platform')}
                      className={cn(
                        'flex cursor-pointer flex-col gap-1.5 rounded-2xl border p-4 text-left transition',
                        direction === 'gestor_to_platform'
                          ? 'border-2 border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)]'
                          : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-[#111524]'
                      )}
                    >
                      <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-white">
                        <span>Gestor</span>
                        <ArrowRight size={15} className="text-[color:var(--sll-b-brand)]" />
                        <span>Plataformas</span>
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        Envia produtos, preços e estoque do Gestor para os canais marcados (ex.: ao conectar uma nova loja como a Nuvemshop).
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setDirection('platform_to_gestor')}
                      className={cn(
                        'flex cursor-pointer flex-col gap-1.5 rounded-2xl border p-4 text-left transition',
                        direction === 'platform_to_gestor'
                          ? 'border-2 border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)]'
                          : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-[#111524]'
                      )}
                    >
                      <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-white">
                        <span>Plataformas</span>
                        <ArrowRight size={15} className="text-[color:var(--sll-b-brand)]" />
                        <span>Gestor</span>
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        Puxa manualmente alterações ou produtos novos cadastrados diretamente nas plataformas para o Gestor.
                      </span>
                    </button>
                  </div>
                </div>

                {/* 2. SELEÇÃO DE CANAIS / PLATAFORMAS */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                      2. Escolha os canais / plataformas
                    </label>
                    <Link
                      to="/dashboard/modules/gestor/integracoes"
                      onClick={close}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[color:var(--sll-b-brand)] hover:underline"
                    >
                      <Settings2 size={13} /> Gerenciar integrações
                    </Link>
                  </div>

                  {loadingChannels ? (
                    <div className="flex justify-center py-6">
                      <Loader2 className="animate-spin text-[color:var(--sll-b-brand)]" />
                    </div>
                  ) : channels.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500 dark:border-slate-700">
                      Nenhuma plataforma ou marketplace configurado ainda.{' '}
                      <Link
                        to="/dashboard/modules/gestor/integracoes"
                        onClick={close}
                        className="font-bold text-[color:var(--sll-b-brand)] underline"
                      >
                        Conectar plataforma em Configurações › Integrações
                      </Link>
                      .
                    </div>
                  ) : (
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {channels.map((ch) => {
                        const checked = pickedChannels.has(ch.key);
                        return (
                          <label
                            key={ch.key}
                            className={cn(
                              'flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 transition',
                              checked
                                ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)]'
                                : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-[#111524]'
                            )}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={busy}
                              onChange={() => toggleChannel(ch.key)}
                              className="h-4 w-4 cursor-pointer"
                            />
                            <ChannelLogo channel={ch.key} label={ch.label} size={26} />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-bold text-slate-800 dark:text-white">{ch.label}</p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {ch.connected ? 'Conectado' : 'Canal ativo (fila de publicação)'}
                              </p>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* 3. ESCOPO DE PRODUTOS (SELECIONADOS OU TODOS) */}
                {direction === 'gestor_to_platform' && (
                  <div className="space-y-2">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                      3. Quais produtos enviar?
                    </label>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <label
                        className={cn(
                          'flex items-start gap-2.5 rounded-xl border p-3 transition',
                          selectedIds.length === 0 ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
                          scope === 'selected' && selectedIds.length > 0
                            ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)]'
                            : 'border-slate-200 dark:border-slate-800'
                        )}
                      >
                        <input
                          type="radio"
                          name="sync_scope"
                          checked={scope === 'selected'}
                          disabled={busy || selectedIds.length === 0}
                          onChange={() => setScope('selected')}
                          className="mt-0.5 h-4 w-4 cursor-pointer"
                        />
                        <span>
                          <span className="block text-sm font-bold text-slate-800 dark:text-white">
                            Produtos selecionados ({selectedIds.length.toLocaleString('pt-BR')})
                          </span>
                          <span className="block text-xs text-slate-500 dark:text-slate-400">
                            {selectedIds.length > 0
                              ? 'Envia apenas os itens marcados na tabela.'
                              : 'Marque produtos na tabela antes de abrir para habilitar.'}
                          </span>
                        </span>
                      </label>

                      <label
                        className={cn(
                          'flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition',
                          scope === 'all'
                            ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)]'
                            : 'border-slate-200 dark:border-slate-800'
                        )}
                      >
                        <input
                          type="radio"
                          name="sync_scope"
                          checked={scope === 'all'}
                          disabled={busy}
                          onChange={() => setScope('all')}
                          className="mt-0.5 h-4 w-4 cursor-pointer"
                        />
                        <span>
                          <span className="block text-sm font-bold text-slate-800 dark:text-white">
                            Todos os produtos ({totalFiltered > 0 ? totalFiltered.toLocaleString('pt-BR') : 'catálogo completo'})
                          </span>
                          <span className="block text-xs text-slate-500 dark:text-slate-400">
                            Envia todo o catálogo ativo do Gestor para os canais escolhidos.
                          </span>
                        </span>
                      </label>
                    </div>
                  </div>
                )}

                {/* 4. DADOS A SINCRONIZAR */}
                <div className="space-y-2 rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                    {direction === 'gestor_to_platform' ? '4. Dados a enviar para a plataforma' : '3. Dados a importar da plataforma'}
                  </label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {GROUPS.map((g) => (
                      <label key={g.key} className="flex cursor-pointer items-start gap-2.5 rounded-lg p-1.5 hover:bg-slate-50 dark:hover:bg-white/5">
                        <input
                          type="checkbox"
                          className="mt-0.5 h-4 w-4 cursor-pointer"
                          checked={Boolean(opts[g.key])}
                          disabled={busy}
                          onChange={(e) => setOpts({ ...opts, [g.key]: e.target.checked })}
                        />
                        <span>
                          <span className="block text-xs font-bold text-slate-800 dark:text-slate-100">{g.label}</span>
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400">{g.hint}</span>
                        </span>
                      </label>
                    ))}
                  </div>

                  <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                    <label className="flex cursor-pointer items-start gap-2.5">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 cursor-pointer"
                        checked={opts.createNew}
                        disabled={busy}
                        onChange={(e) => setOpts({ ...opts, createNew: e.target.checked })}
                      />
                      <span>
                        <span className="block text-xs font-bold text-slate-800 dark:text-slate-100">
                          {direction === 'gestor_to_platform'
                            ? 'Criar produtos novos na plataforma se ainda não existirem lá'
                            : 'Criar produtos e variações novos no Gestor'}
                        </span>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                          {direction === 'gestor_to_platform'
                            ? 'Ideal quando você assinou uma nova plataforma (ex.: Nuvemshop) e quer publicar seu catálogo.'
                            : 'Importa itens da plataforma que ainda não existem no cadastro do Gestor.'}
                        </span>
                      </span>
                    </label>

                    {direction === 'platform_to_gestor' && (
                      <label className="flex cursor-pointer items-start gap-2.5">
                        <input
                          type="checkbox"
                          className="mt-0.5 h-4 w-4 cursor-pointer"
                          checked={opts.overwrite}
                          disabled={busy}
                          onChange={(e) => setOpts({ ...opts, overwrite: e.target.checked })}
                        />
                        <span>
                          <span className="block text-xs font-bold text-slate-800 dark:text-slate-100">
                            Sobrescrever valores já preenchidos no Gestor
                          </span>
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                            Desmarcado, só completa campos vazios e preserva o cadastro mestre do Gestor.
                          </span>
                        </span>
                      </label>
                    )}

                    {direction === 'platform_to_gestor' && opts.overwrite && (
                      <p className="flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                        <AlertTriangle size={14} className="shrink-0" />
                        Atenção: as edições atuais do Gestor nos grupos marcados serão substituídas pelos dados da plataforma.
                      </p>
                    )}
                  </div>
                </div>
              </>
            ) : (
              /* RESULTADO DA SINCRONIZAÇÃO */
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold text-emerald-600">
                  <CheckCircle2 size={18} />
                  <span>
                    {result.direction === 'gestor_to_platform'
                      ? 'Envio do Gestor para as plataformas finalizado'
                      : 'Importação das plataformas para o Gestor finalizada'}
                  </span>
                </div>

                <div className="space-y-2">
                  {result.reports.map((rep) => (
                    <div
                      key={rep.channel}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-slate-800 dark:bg-[#111524]"
                    >
                      <div className="flex items-center justify-between font-bold text-slate-800 dark:text-white">
                        <span>{rep.label}</span>
                        <span className="font-mono text-[11px] text-slate-500">
                          Criados: {rep.created} · Atualizados: {rep.updated}
                          {rep.queued > 0 ? ` · Vinculados/Enfileirados: ${rep.queued}` : ''}
                          {rep.failed > 0 ? ` · Falhas: ${rep.failed}` : ''}
                        </span>
                      </div>
                      {rep.note && (
                        <p className={cn('mt-1.5', rep.failed > 0 ? 'text-rose-600' : 'text-slate-500 dark:text-slate-400')}>
                          {rep.note}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {busy && prog && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-semibold text-slate-500">
                  <span>{prog.label}</span>
                  <span>{prog.pct}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className="h-full bg-[color:var(--sll-b-brand)] transition-all"
                    style={{ width: `${prog.pct}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={close}
                disabled={busy}
                className="cursor-pointer rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {result ? 'Fechar' : 'Cancelar'}
              </button>
              {!result && (
                <button
                  type="button"
                  onClick={() => void handleRun()}
                  disabled={!canSubmit}
                  className={primaryBtn + ' inline-flex items-center gap-2 disabled:opacity-50'}
                >
                  {busy ? <Loader2 size={15} className="animate-spin" /> : <ArrowLeftRight size={15} />}
                  {busy
                    ? 'Sincronizando...'
                    : direction === 'gestor_to_platform'
                      ? 'Enviar para plataformas'
                      : 'Trazer para o Gestor'}
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
