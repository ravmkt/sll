import React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Boxes, CheckCircle2, FileUp, Loader2, Package, Play, Receipt, ShoppingCart, Users, XCircle } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { showError } from '@/utils/toast';
import { detectarArquivos, ordenarParaImportacao } from '../services/migracaoBackupCompleto';
import type { BackupFileType, DetectedFile } from '../services/migracaoBackupCompleto';
import { migracaoFundo } from '../services/migracaoFundo';
import type { EstadoFundo } from '../services/migracaoFundo';

const iconeDe = (type: BackupFileType): ReactNode => {
  const cls = 'h-5 w-5 text-[color:var(--sll-b-brand)]';
  switch (type) {
    case 'produtos': return <Boxes className={cls} />;
    case 'pedidos': return <ShoppingCart className={cls} />;
    case 'nfs': return <Receipt className={cls} />;
    case 'clientes': return <Users className={cls} />;
    case 'saldos': return <Package className={cls} />;
    default: return <FileUp className={cls} />;
  }
};

export default function MigracaoCompletaPage() {
  /* SLL_MODAL_ANALISANDO_ARQUIVOS_VISIVEL_V2 */
  const [modalAnaliseAtivo, setModalAnaliseAtivo] = React.useState(false);
  const [textoAnaliseModal, setTextoAnaliseModal] = React.useState('Analisando arquivos...');

  React.useEffect(() => {
    const checarAnalise = () => {
      const raiz = document.body;
      if (!raiz) return;
      const texto = raiz.innerText || '';
      const idx = texto.indexOf('Analisando arquivos');
      if (idx !== -1) {
        const trecho = texto.slice(idx, idx + 80).split('\n')[0].trim();
        setTextoAnaliseModal(trecho || 'Analisando arquivos...');
        setModalAnaliseAtivo(true);
      } else {
        setModalAnaliseAtivo(false);
      }
    };

    checarAnalise();
    const obs = new MutationObserver(checarAnalise);
    obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    const timer = window.setInterval(checarAnalise, 250);

    return () => {
      obs.disconnect();
      window.clearInterval(timer);
    };
  }, []);
  const { storeId } = useLoja();
  const inputRef = useRef<HTMLInputElement>(null);
  const [ef, setEf] = useState<EstadoFundo>(migracaoFundo.getEstado());
  const [reading, setReading] = useState(false);
  const [readingProgress, setReadingProg] = useState({ done: 0, total: 0 });

  useEffect(() => migracaoFundo.inscrever(setEf), []);

  const arquivos = ef.arquivos;
  const resultados = ef.resultados;
  const importando = ef.importando;
  const progresso = ef.progresso;

  const handleFiles = async (list: File[]) => {
    setReading(true);
    setReadingProg({ done: 0, total: list.length });
    try {
      const det = await detectarArquivos(list, (idx, t) => setReadingProg({ done: idx, total: t }));
      migracaoFundo.definirArquivos(list, det);
    } catch (e) {
      showError((e as Error).message || 'Falha ao analisar os arquivos.');
    } finally {
      setReading(false);
    }
  };

  const onImportarCard = (card: DetectedFile) => {
    if (!storeId) { showError('Loja não selecionada.'); return; }
    void migracaoFundo.importarCards(storeId, [card], 'bling');
  };

  const onImportarTudo = () => {
    if (!storeId || !arquivos) return;
    const fila = ordenarParaImportacao(arquivos).filter((c) => c.type !== 'desconhecido' && c.rows > 0 && !resultados[c.name]?.ok);
    if (fila.length === 0) return;
    void migracaoFundo.importarCards(storeId, fila, 'bling');
  };

  const pronto = arquivos !== null && arquivos.length > 0;
  const total = (arquivos ?? []).reduce((s, a) => s + (a.rows || 0), 0);
  const pendentes = (arquivos ?? []).filter((c) => c.type !== 'desconhecido' && c.rows > 0 && !resultados[c.name]?.ok);
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-bold">Backup Completo do Bling</h1>
        <p className="mt-1 text-sm text-gray-500">
          O jeito mais rápido de migrar: gere o backup no Bling (Backup → Gerar arquivo, formato CSV), extraia o ZIP e envie todos os CSVs aqui de uma vez. Importe tudo de uma vez ou card por card — a importação roda em segundo plano e você pode continuar navegando pelo sistema.
        </p>
      </div>

      <button
        onClick={() => inputRef.current?.click()}
        disabled={reading}
        className="w-full rounded-xl border-2 border-dashed border-gray-300 p-10 text-center transition hover:border-[color:var(--sll-b-brand)] disabled:opacity-60"
      >
        <FileUp className="mx-auto h-10 w-10 text-[color:var(--sll-b-brand)]" />
        <span className="mt-3 block font-semibold">
          {reading
            ? 'Analisando arquivos (' + readingProgress.done + '/' + readingProgress.total + ')...'
            : 'Clique para escolher os CSVs do backup do Bling (pode selecionar vários)'}
        </span>
        <span className="mt-1 block text-xs text-gray-500">
          No Bling: Configurações → Backup → tudo ativado → Formato CSV → Gerar arquivo. Extraia o ZIP, extraia também o nfe.zip e envie os CSVs + XMLs aqui de uma vez.
        </span>
      </button>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".csv,.xml"
        className="hidden"
        onChange={(e) => { const l = Array.from(e.target.files ?? []); if (l.length > 0) void handleFiles(l); e.target.value = ''; }}
      />

      {ef.concluidoMsg && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {ef.concluidoMsg}
        </div>
      )}

      {pronto && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold">
              Arquivos identificados ({arquivos!.length}) · {total.toLocaleString('pt-BR')} registro(s) prontos para importar
            </h2>
            <button
              onClick={onImportarTudo}
              disabled={importando !== null || pendentes.length === 0}
              className="inline-flex items-center gap-2 rounded-lg bg-[color:var(--sll-b-brand)] px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
            >
              {importando !== null ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
              Importar tudo
            </button>
          </div>

          {importando !== null && progresso !== null && (
            <div>
              <div className="mb-1 text-xs text-gray-500">Importando: {progresso.etapa}</div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-gray-200">
                <div className="h-full bg-[color:var(--sll-b-brand)] transition-all" style={{ width: (progresso.total > 0 ? Math.round((progresso.done / progresso.total) * 100) : 0) + '%' }} />
              </div>
            </div>
          )}

          <div className="grid gap-3 md:grid-cols-2">
            {ordenarParaImportacao(arquivos!).map((a) => {
              const r = resultados[a.name];
              const emAndamento = importando === a.name;
              const importavel = a.type !== 'desconhecido' && a.rows > 0;
              const ok = r !== undefined && r.ok;
              const falhou = r !== undefined && !r.ok;
              const borda = ok ? 'border-emerald-500' : falhou ? 'border-red-500' : 'border-gray-200';
              return (
                <div key={a.name} className={'rounded-xl border-2 bg-white p-4 ' + borda}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className="mt-0.5">{iconeDe(a.type)}</div>
                      <div>
                        <div className="font-medium">{a.name}</div>
                        <div className="text-xs text-gray-500">
                          {a.motivo ? a.motivo : a.type + ' · ' + a.rows.toLocaleString('pt-BR') + ' linha(s)'}
                        </div>
                        {ok && r.novos !== undefined && r.novos > 0 && (
                          <div className="mt-1 text-sm font-bold text-emerald-700">Novos: {r.novos.toLocaleString('pt-BR')}</div>
                        )}
                        {ok && r.novos !== undefined && r.novos === 0 && (
                          <div className="mt-1 text-xs text-amber-700">Tudo certo — os registros deste arquivo já estavam no sistema.</div>
                        )}
                        {r !== undefined && (
                          <div className={'mt-1 flex items-start gap-1 text-xs ' + (r.ok ? 'text-emerald-700' : 'text-red-600')}>
                            {r.ok ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                            <span>{r.msg}</span>
                          </div>
                        )}
                      </div>
                    </div>
                    {ok ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Importado
                      </span>
                    ) : importavel ? (
                      <button
                        onClick={() => onImportarCard(a)}
                        disabled={importando !== null}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[color:var(--sll-b-brand)] px-3 py-1.5 text-xs font-semibold text-[color:var(--sll-b-brand)] transition hover:bg-[color:var(--sll-b-brand-soft)] disabled:opacity-50"
                      >
                        {emAndamento ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                        {emAndamento ? 'Importando...' : 'Importar'}
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
/* SLL_MIGRACAO_UX_MODAIS_V1 */
export function ModalLeituraArquivoBling(props: {
  aberto: boolean;
  nomeArquivo: string;
  progressoPct?: number;
}) {
  if (!props.aberto) return null;
  const pctTexto =
    typeof props.progressoPct === 'number' && !Number.isNaN(props.progressoPct)
      ? `${Math.min(100, Math.max(0, Math.round(props.progressoPct)))}%`
      : 'Lendo arquivo...';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.55)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Carregando arquivo do Bling"
    >
      <div
        className="w-full max-w-md rounded-xl border p-6 shadow-xl"
        style={{
          backgroundColor: 'var(--sll-b-bg-0)',
          borderColor: 'var(--sll-b-card-bd)',
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <h3
            className="text-base font-semibold"
            style={{ color: 'var(--sll-b-brand)' }}
          >
            Aguarde, carregando arquivo...
          </h3>
          <span
            className="text-sm font-bold tabular-nums"
            style={{ color: 'var(--sll-b-brand)' }}
          >
            {pctTexto}
          </span>
        </div>
        <p className="mt-2 text-xs opacity-80 break-all">
          {props.nomeArquivo || 'Arquivo selecionado'}
        </p>
        <div
          className="mt-4 h-2 w-full overflow-hidden rounded-full"
          style={{ backgroundColor: 'var(--sll-b-brand-soft)' }}
        >
          <div
            className="h-full w-1/3 animate-pulse rounded-full"
            style={{ backgroundColor: 'var(--sll-b-brand)' }}
          />
        </div>
      </div>
    </div>
  );
}

export function IndicadorPorcentagemSemBarra(props: {
  porcentagem: number;
  rotulo?: string;
}) {
  const pct = Math.min(100, Math.max(0, Math.round(props.porcentagem)));
  return (
    <div className="inline-flex items-center gap-2 text-xs font-semibold tabular-nums">
      {props.rotulo ? <span className="opacity-80">{props.rotulo}</span> : null}
      <span
        className="rounded-md border px-2 py-0.5"
        style={{
          color: 'var(--sll-b-brand)',
          borderColor: 'var(--sll-b-brand-border)',
          backgroundColor: 'var(--sll-b-brand-soft)',
        }}
      >
        {pct}%
      </span>
    </div>
  );
}

export function ModalConclusaoMigracaoCentralizado(props: {
  aberto: boolean;
  titulo: string;
  resumo: string;
  sucesso: boolean;
  onFechar: () => void;
}) {
  if (!props.aberto) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.6)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Resultado da importação"
    >
      <div
        className="w-full max-w-lg rounded-xl border p-6 shadow-2xl"
        style={{
          backgroundColor: 'var(--sll-b-bg-0)',
          borderColor: 'var(--sll-b-brand-border)',
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <h3
            className="text-lg font-bold"
            style={{ color: 'var(--sll-b-brand)' }}
          >
            {props.titulo}
          </h3>
          <span
            className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--sll-b-brand-soft)',
              color: 'var(--sll-b-brand)',
            }}
          >
            {props.sucesso ? 'Concluído' : 'Atenção'}
          </span>
        </div>
        <div
          className="mt-4 max-h-64 overflow-y-auto whitespace-pre-line rounded-lg border p-3.5 text-sm"
          style={{
            borderColor: 'var(--sll-b-card-bd)',
            backgroundColor: 'var(--sll-b-brand-soft)',
          }}
        >
          {props.resumo}
        </div>
        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={props.onFechar}
            className="rounded-lg px-4 py-2 text-sm font-semibold text-white transition"
            style={{ backgroundColor: 'var(--sll-b-brand)' }}
          >
            Fechar aviso
          </button>
        </div>
      </div>
    </div>
  );
}

/* SLL_PARTE1_MODAL_CARREGANDO_ARQUIVO_V1 */
export interface EstadoLeituraArquivoBling {
  aberto: boolean;
  nomeArquivo: string;
  progressoPct?: number;
}

export function ModalCarregandoArquivoBling(props: EstadoLeituraArquivoBling) {
  if (!props.aberto) return null;

  const temPct =
    typeof props.progressoPct === 'number' && !Number.isNaN(props.progressoPct);
  const pctClamp = temPct
    ? Math.min(100, Math.max(0, Math.round(props.progressoPct as number)))
    : null;

  return (
      <>
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.55)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Carregando arquivo"
    >
      <div
        className="w-full max-w-md rounded-xl border p-6 shadow-2xl"
        style={{
          backgroundColor: 'var(--sll-b-bg-0)',
          borderColor: 'var(--sll-b-brand-border)',
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <h3
            className="text-base font-bold"
            style={{ color: 'var(--sll-b-brand)' }}
          >
            Aguarde, carregando arquivo...
          </h3>
          <span
            className="rounded-md border px-2.5 py-0.5 text-sm font-bold tabular-nums"
            style={{
              color: 'var(--sll-b-brand)',
              borderColor: 'var(--sll-b-brand-border)',
              backgroundColor: 'var(--sll-b-brand-soft)',
            }}
          >
            {pctClamp !== null ? `${pctClamp}%` : 'Carregando...'}
          </span>
        </div>

        <p className="mt-2 break-all text-xs opacity-80">
          {props.nomeArquivo || 'Lendo arquivo selecionado no computador'}
        </p>

        <div
          className="mt-4 h-2.5 w-full overflow-hidden rounded-full"
          style={{ backgroundColor: 'var(--sll-b-brand-soft)' }}
        >
          <div
            className="h-full w-2/5 animate-pulse rounded-full"
            style={{ backgroundColor: 'var(--sll-b-brand)' }}
          />
        </div>

        <p className="mt-3 text-xs opacity-75">
          Não feche esta janela enquanto o arquivo está sendo lido.
        </p>
      </div>
    </div>
      {modalAnaliseAtivo && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(2px)' }}
          role="dialog"
          aria-modal="true"
          aria-label="Carregando arquivo"
        >
          <div
            className="w-full max-w-md rounded-2xl border p-6 shadow-2xl"
            style={{
              backgroundColor: 'var(--sll-b-bg-0)',
              borderColor: 'var(--sll-b-brand-border)',
            }}
          >
            <div className="flex items-center gap-3">
              <div
                className="h-6 w-6 shrink-0 animate-spin rounded-full border-2 border-t-transparent"
                style={{
                  borderColor: 'var(--sll-b-brand)',
                  borderTopColor: 'transparent',
                }}
              />
              <h3
                className="text-base font-bold"
                style={{ color: 'var(--sll-b-brand)' }}
              >
                Carregando arquivo do Bling
              </h3>
            </div>

            <p className="mt-3 text-sm font-medium tabular-nums">
              {textoAnaliseModal}
            </p>

            <div
              className="mt-4 h-2.5 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: 'var(--sll-b-brand-soft)' }}
            >
              <div
                className="h-full w-1/2 animate-pulse rounded-full"
                style={{ backgroundColor: 'var(--sll-b-brand)' }}
              />
            </div>

            <p className="mt-3 text-xs opacity-75">
              Aguarde enquanto o sistema lê e prepara o arquivo...
            </p>
          </div>
        </div>
      )}
      </>
    
  );
}

/* SLL_FIX_MODAL_JSX_LINHA429_V3 */
