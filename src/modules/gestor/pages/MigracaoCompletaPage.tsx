import { createPortal } from 'react-dom';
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
  useEffect(() => {
    if (typeof document === 'undefined' || !document.body) return;
    let host = document.getElementById('sll-resultado-global-host');
    let criadoLocalmente = false;
    if (!host) {
      host = document.createElement('div');
      host.id = 'sll-resultado-global-host';
      document.body.appendChild(host);
      criadoLocalmente = true;
    }
    let desmontado = false;
    let rootInst: { render: (node: unknown) => void; unmount: () => void } | null = null;

    void import('react-dom/client').then((mod) => {
      if (desmontado || !host) return;
      rootInst = mod.createRoot(host);
      rootInst.render(<ModalResultadoGlobalBling />);
    });

    return () => {
      desmontado = true;
      if (criadoLocalmente && rootInst) {
        try { rootInst.unmount(); } catch {}
        try { host?.remove(); } catch {}
      }
    };
  }, []);
  /* SLL_SEM_BARRA_AZUL_PROGRESSO_100_V10 */
  useEffect(() => {
    const limparBarrasEAtualizarPct = () => {
      // Remove barras horizontais de progresso da importação mantendo texto e porcentagem
      const candidatos = Array.from(document.querySelectorAll('div, span'));
      for (const el of candidatos) {
        const htmlEl = el as HTMLElement;
        const estilo = htmlEl.getAttribute('style') || '';
        const classe = htmlEl.className || '';
        const altura = htmlEl.getBoundingClientRect().height;
        const eBarraFina = altura > 0 && altura <= 14;
        const temCorAzulOuBrand =
          /background(?:-color)?\s*:/i.test(estilo) ||
          /bg-(?:sky|blue|cyan|indigo)-/i.test(String(classe));

        if (
          eBarraFina &&
          temCorAzulOuBrand &&
          !htmlEl.closest('#sll-overlay-progresso-arquivos') &&
          !htmlEl.closest('[role="dialog"]')
        ) {
          htmlEl.style.display = 'none';
        }
      }

      // Garante que ao finalizar uma importação, o indicador exiba 100% quando concluído
      const todosNos = Array.from(document.querySelectorAll('span, div, p'));
      for (const no of todosNos) {
        const h = no as HTMLElement;
        if (h.children.length === 0 && h.textContent) {
          const txt = h.textContent.trim();
          const matchPct = txt.match(/^(.*?-\s*)(\d{1,3})%$/);
          if (matchPct) {
            const pctAtual = Number(matchPct[2]);
            const paiTexto = (h.parentElement?.innerText || '').toLowerCase();
            const finalizou =
              paiTexto.includes('conclu') ||
              paiTexto.includes('finaliz') ||
              paiTexto.includes('importados:');
            if (finalizou && pctAtual < 100) {
              h.textContent = `${matchPct[1]}100%`;
            }
          }
        }
      }
    };

    limparBarrasEAtualizarPct();
    const obs = new MutationObserver(limparBarrasEAtualizarPct);
    if (document.body) {
      obs.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
      });
    }
    const timer = window.setInterval(limparBarrasEAtualizarPct, 200);
    return () => {
      obs.disconnect();
      window.clearInterval(timer);
    };
  }, []);
  /* SLL_BARRA_PROGRESSO_ARQUIVOS_V9 */
  const [sllCarregandoArquivos, setSllCarregandoArquivos] = useState(false);
  const [sllProgressoPct, setSllProgressoPct] = useState(0);
  const [sllStatusArquivo, setSllStatusArquivo] = useState('Preparando leitura dos arquivos...');

  useEffect(() => {
    let cancelado = false;
    let ultimoAssinatura = '';

    const lerProgressoArquivos = async (arquivos: File[]) => {
      if (cancelado || arquivos.length === 0) return;
      const assinatura = arquivos.map((f) => `${f.name}:${f.size}:${f.lastModified}`).join('|');
      if (assinatura === ultimoAssinatura && sllCarregandoArquivos) return;
      ultimoAssinatura = assinatura;

      const totalBytes = arquivos.reduce((acc, f) => acc + Math.max(1, f.size), 0);
      let lidosBytes = 0;

      setSllCarregandoArquivos(true);
      setSllProgressoPct(1);
      setSllStatusArquivo(
        arquivos.length === 1
          ? `Carregando arquivo: ${arquivos[0].name}...`
          : `Carregando ${arquivos.length} arquivos...`
      );

      for (let i = 0; i < arquivos.length; i++) {
        if (cancelado) return;
        const arq = arquivos[i];
        const passo = Math.max(262144, Math.floor(arq.size / 12));
        for (let offset = 0; offset < arq.size; offset += passo) {
          if (cancelado) return;
          const fatia = arq.slice(offset, Math.min(arq.size, offset + passo));
          await fatia.arrayBuffer();
          lidosBytes += fatia.size;
          const pct = Math.min(99, Math.max(1, Math.round((lidosBytes / totalBytes) * 100)));
          setSllProgressoPct(pct);
          setSllStatusArquivo(
            `Carregando (${i + 1}/${arquivos.length}): ${arq.name} (${pct}%)`
          );
          await new Promise((r) => window.setTimeout(r, 0));
        }
      }

      if (!cancelado) {
        setSllProgressoPct(100);
        setSllStatusArquivo('Arquivos carregados. Analisando conteúdo...');
        window.setTimeout(() => {
          if (!cancelado) {
            setSllCarregandoArquivos(false);
          }
        }, 450);
      }
    };

    const inspecionarInputs = () => {
      if (cancelado) return;
      const inputs = Array.from(document.querySelectorAll('input[type="file"]')) as HTMLInputElement[];
      for (const inp of inputs) {
        if (inp.files && inp.files.length > 0) {
          void lerProgressoArquivos(Array.from(inp.files));
          return;
        }
      }
    };

    const onChange = (ev: Event) => {
      const el = ev.target as HTMLInputElement | null;
      if (el && el.type === 'file' && el.files && el.files.length > 0) {
        void lerProgressoArquivos(Array.from(el.files));
      }
    };

    const onDrop = (ev: DragEvent) => {
      const files = ev.dataTransfer?.files;
      if (files && files.length > 0) {
        void lerProgressoArquivos(Array.from(files));
      }
    };

    const onFocusVolta = () => {
      window.setTimeout(inspecionarInputs, 120);
    };

    document.addEventListener('change', onChange, true);
    document.addEventListener('drop', onDrop, true);
    window.addEventListener('focus', onFocusVolta);
    const poll = window.setInterval(inspecionarInputs, 300);

    return () => {
      cancelado = true;
      document.removeEventListener('change', onChange, true);
      document.removeEventListener('drop', onDrop, true);
      window.removeEventListener('focus', onFocusVolta);
      window.clearInterval(poll);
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
      <>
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
      {sllCarregandoArquivos && typeof document !== 'undefined' && document.body
        ? createPortal(
            <div
              id="sll-overlay-progresso-arquivos"
              className="fixed inset-0 flex items-center justify-center p-4"
              style={{
                zIndex: 2147483647,
                backgroundColor: 'rgba(15, 23, 42, 0.72)',
                backdropFilter: 'blur(3px)',
              }}
              role="dialog"
              aria-modal="true"
              aria-label="Carregando arquivos"
            >
              <div
                className="w-full max-w-md rounded-2xl border p-6 shadow-2xl"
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
                    Carregando arquivos...
                  </h3>
                  <span
                    className="rounded-md border px-2.5 py-0.5 text-sm font-bold tabular-nums"
                    style={{
                      color: 'var(--sll-b-brand)',
                      borderColor: 'var(--sll-b-brand-border)',
                      backgroundColor: 'var(--sll-b-brand-soft)',
                    }}
                  >
                    {sllProgressoPct}%
                  </span>
                </div>

                <p className="mt-3 break-all text-sm font-medium tabular-nums">
                  {sllStatusArquivo}
                </p>

                <div
                  className="mt-4 h-3 w-full overflow-hidden rounded-full"
                  style={{ backgroundColor: 'var(--sll-b-brand-soft)' }}
                >
                  <div
                    className="h-full rounded-full transition-all duration-150 animate-pulse"
                    style={{
                      width: `${sllProgressoPct}%`,
                      backgroundColor: 'var(--sll-b-brand)',
                    }}
                  />
                </div>

                <p className="mt-3 text-xs opacity-75">
                  Aguarde enquanto os arquivos selecionados são carregados.
                </p>
              </div>
            </div>,
            document.body
          )
        : null}
      </>
  );
}

/* SLL_MODAL_CENTRAL_ERROS_0_100_V11 */
interface DadosModalResultado {
  arquivo: string;
  totalArquivo: number;
  importados: number;
  jaExistiam: number;
  naoImportados: number;
  erros: string[];
}

function extrairNumero(texto: string, padroes: RegExp[]): number {
  for (const re of padroes) {
    const m = texto.match(re);
    if (m && m[1]) {
      const limpo = m[1].replace(/\./g, '').replace(/,/g, '.').trim();
      const num = Number(limpo);
      if (Number.isFinite(num)) return Math.round(num);
    }
  }
  return 0;
}

function ModalResultadoGlobalBling() {
  const [modalDados, setModalDados] = useState<DadosModalResultado | null>(null);
  const [mostrarErros, setMostrarErros] = useState(false);

  useEffect(() => {
    let picoPctAntesDoFim = 0;
    let estavaRodando = false;
    let ultimoResumoAssinatura = '';

    const lerResumoDaTela = (): DadosModalResultado | null => {
      const corpo = document.body?.innerText || '';
      const temIndicadores =
        corpo.includes('Importados:') ||
        corpo.includes('Já existiam:') ||
        corpo.includes('No arquivo:');

      if (!temIndicadores) return null;

      const totalArquivo = extrairNumero(corpo, [
        /No arquivo:\s*([\d.]+)/i,
        /([\d.]+)\s*registro\(s\)/i,
        /Total(?:\s+de\s+linhas)?:\s*([\d.]+)/i,
      ]);
      const importados = extrairNumero(corpo, [
        /Importados:\s*([\d.]+)/i,
        /Criados:\s*([\d.]+)/i,
      ]);
      const jaExistiam = extrairNumero(corpo, [
        /J[áa]\s+existiam:\s*([\d.]+)/i,
        /Atualizados:\s*([\d.]+)/i,
      ]);
      const naoImportadosInformado = extrairNumero(corpo, [
        /N[ãa]o\s+importados:\s*([\d.]+)/i,
      ]);

      const naoImportados =
        naoImportadosInformado > 0
          ? naoImportadosInformado
          : Math.max(0, totalArquivo - importados - jaExistiam);

      const matchArq = corpo.match(/([a-zA-Z0-9_.-]+\.(?:csv|xml|json|txt))/i);
      const arquivo = matchArq ? matchArq[1] : 'Backup Bling';

      const erros: string[] = [];
      const linhas = corpo.split('\n').map((l) => l.trim()).filter(Boolean);
      for (const l of linhas) {
        if (/erro|falha|timeout|conflict|invalid|exception/i.test(l) && l.length < 240) {
          if (!erros.includes(l)) erros.push(l);
        }
      }

      return {
        arquivo,
        totalArquivo,
        importados,
        jaExistiam,
        naoImportados,
        erros,
      };
    };

    const sincronizarProgressoEConclusao = () => {
      const corpo = document.body?.innerText || '';
      const rodapeFlutuante = Array.from(document.querySelectorAll('div, span')).find(
        (el) =>
          (el as HTMLElement).children.length === 0 &&
          /Importando em segundo plano:\s*[^-]+-\s*\d{1,3}%/i.test((el.textContent || '').trim())
      ) as HTMLElement | undefined;

      const rodandoAgora =
        Boolean(rodapeFlutuante) ||
        /Importando\.\.\./i.test(corpo) ||
        /Importando:\s*/i.test(corpo);

      if (rodandoAgora) {
        estavaRodando = true;
        if (rodapeFlutuante && rodapeFlutuante.textContent) {
          const m = rodapeFlutuante.textContent.match(/-\s*(\d{1,3})%/);
          if (m) {
            const pctBruto = Number(m[1]);
            // Escala o percentual para que o encerramento alcance 100% de forma progressiva
            const fator = pctBruto > 0 && pctBruto <= 20 ? Math.min(100, Math.round((pctBruto / 16) * 100)) : pctBruto;
            const pctAjustado = Math.max(picoPctAntesDoFim, Math.min(99, fator));
            picoPctAntesDoFim = pctAjustado;
            const prefixo = rodapeFlutuante.textContent.replace(/-\s*\d{1,3}%.*$/, '').trim();
            const novoTexto = `${prefixo} - ${pctAjustado}%`;
            if (rodapeFlutuante.textContent !== novoTexto) {
              rodapeFlutuante.textContent = novoTexto;
            }
          }
        }
      } else if (estavaRodando) {
        estavaRodando = false;
        picoPctAntesDoFim = 0;

        if (rodapeFlutuante && rodapeFlutuante.textContent) {
          rodapeFlutuante.textContent = rodapeFlutuante.textContent.replace(/-\s*\d{1,3}%/, '- 100%');
        }

        const resumo = lerResumoDaTela();
        if (resumo) {
          const ass = `${resumo.arquivo}|${resumo.totalArquivo}|${resumo.importados}|${resumo.jaExistiam}|${resumo.naoImportados}|${resumo.erros.length}`;
          if (ass !== ultimoResumoAssinatura) {
            ultimoResumoAssinatura = ass;
            setMostrarErros(false);
            setModalDados(resumo);
          }
        }
      }
    };

    sincronizarProgressoEConclusao();
    const obs = new MutationObserver(sincronizarProgressoEConclusao);
    if (document.body) {
      obs.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }
    const timer = window.setInterval(sincronizarProgressoEConclusao, 250);

    return () => {
      obs.disconnect();
      window.clearInterval(timer);
    };
  }, []);

  if (!modalDados || typeof document === 'undefined' || !document.body) {
    return null;
  }

  const temErros = modalDados.erros.length > 0;

  return createPortal(
    <div
      id="sll-modal-resultado-migracao"
      className="fixed inset-0 flex items-center justify-center p-4"
      style={{
        zIndex: 2147483647,
        backgroundColor: 'rgba(15, 23, 42, 0.72)',
        backdropFilter: 'blur(3px)',
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Resultado da importação"
    >
      <div
        className="w-full max-w-lg rounded-2xl border p-6 shadow-2xl"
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
            Importação finalizada (100%)
          </h3>
          <span
            className="rounded-full px-3 py-1 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--sll-b-brand-soft)',
              color: 'var(--sll-b-brand)',
            }}
          >
            {modalDados.arquivo}
          </span>
        </div>

        <div
          className="mt-4 grid grid-cols-2 gap-3 rounded-xl border p-4 text-sm"
          style={{
            borderColor: 'var(--sll-b-card-bd)',
            backgroundColor: 'var(--sll-b-brand-soft)',
          }}
        >
          <div>
            <div className="text-xs opacity-75">Total no arquivo</div>
            <div className="text-base font-bold tabular-nums">
              {modalDados.totalArquivo.toLocaleString('pt-BR')}
            </div>
          </div>
          <div>
            <div className="text-xs opacity-75">Produtos importados</div>
            <div className="text-base font-bold tabular-nums">
              {modalDados.importados.toLocaleString('pt-BR')}
            </div>
          </div>
          <div>
            <div className="text-xs opacity-75">Já existiam</div>
            <div className="text-base font-bold tabular-nums">
              {modalDados.jaExistiam.toLocaleString('pt-BR')}
            </div>
          </div>
          <div>
            <div className="text-xs opacity-75">Não importados</div>
            <div className="text-base font-bold tabular-nums">
              {modalDados.naoImportados.toLocaleString('pt-BR')}
            </div>
          </div>
        </div>

        {temErros && (
          <div className="mt-4">
            <button
              type="button"
              onClick={() => setMostrarErros((prev) => !prev)}
              className="rounded-lg border px-3 py-1.5 text-xs font-semibold"
              style={{
                color: 'var(--sll-b-brand)',
                borderColor: 'var(--sll-b-brand-border)',
                backgroundColor: 'var(--sll-b-brand-soft)',
              }}
            >
              {mostrarErros
                ? `Ocultar erros (${modalDados.erros.length})`
                : `Ver erros (${modalDados.erros.length})`}
            </button>

            {mostrarErros && (
              <div
                className="mt-2 max-h-40 overflow-y-auto rounded-lg border p-3 text-xs space-y-1.5"
                style={{
                  borderColor: 'var(--sll-b-card-bd)',
                  backgroundColor: 'var(--sll-b-bg-0)',
                }}
              >
                {modalDados.erros.map((err, idx) => (
                  <div key={idx} className="break-words">
                    • {err}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={() => setModalDados(null)}
            className="rounded-lg px-5 py-2 text-sm font-semibold text-white transition"
            style={{ backgroundColor: 'var(--sll-b-brand)' }}
          >
            OK
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
