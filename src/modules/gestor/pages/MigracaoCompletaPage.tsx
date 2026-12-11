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
                          <div className="mt-1 text-xs text-amber-700">Nenhum item novo — ou tudo já existia, ou nada foi inserido (confira o Console F12 se suspeitar).</div>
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