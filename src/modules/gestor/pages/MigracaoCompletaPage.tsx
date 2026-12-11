import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Boxes, CheckCircle2, FileUp, Loader2, Package, Play, Receipt, ShoppingCart, Users, XCircle } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { showError, showSuccess } from '@/utils/toast';
import { detectarArquivos, importarArquivoUnico, ordenarParaImportacao } from '../services/migracaoBackupCompleto';
import type { BackupFileType, DetectedFile } from '../services/migracaoBackupCompleto';

interface CardResult { ok: boolean; msg: string; }

const iconeDe = (type: BackupFileType): ReactNode => {
  const cls = 'h-5 w-5 text-emerald-600';
  switch (type) {
    case 'produtos': return <Boxes className={cls} />;
    case 'pedidos': return <ShoppingCart className={cls} />;
    case 'nfs': return <Receipt className={cls} />;
    case 'clientes': return <Users className={cls} />;
    case 'saldos': return <Package className={cls} />;
    default: return <FileUp className={cls} />;
  }
};

const resumoTxt = (res: unknown): string => {
  if (!res || typeof res !== 'object') return 'Concluído.';
  const o = res as Record<string, unknown>;
  const chaves = ['criados', 'inseridos', 'created', 'importados', 'updated', 'atualizados', 'notfound', 'errors'];
  const parts: string[] = [];
  for (const k of chaves) {
    const v = o[k];
    if (typeof v === 'number') parts.push(k + ': ' + v);
    else if (Array.isArray(v) && v.length > 0) parts.push(k + ': ' + v.length);
  }
  const extras = Object.keys(o).filter((k) => !chaves.includes(k) && typeof o[k] === 'number');
  for (const k of extras) parts.push(k + ': ' + String(o[k]));
  return parts.length > 0 ? parts.join(' · ') : 'Concluído.';
};

export default function MigracaoCompletaPage() {
  const { storeId } = useLoja();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileList, setFileList] = useState<File[]>([]);
  const [arquivos, setArquivos] = useState<DetectedFile[] | null>(null);
  const [reading, setReading] = useState(false);
  const [readingProgress, setReadingProg] = useState({ done: 0, total: 0 });
  const [importando, setImportando] = useState<string | null>(null);
  const [progresso, setProgresso] = useState<{ done: number; total: number } | null>(null);
  const [resultados, setResultados] = useState<Record<string, CardResult>>({});

  const handleFiles = async (list: File[]) => {
    setFileList(list);
    setArquivos(null);
    setResultados({});
    setReading(true);
    setReadingProg({ done: 0, total: list.length });
    try {
      const det = await detectarArquivos(list, (idx, t) => setReadingProg({ done: idx, total: t }));
      setArquivos(det);
    } catch (e) {
      showError((e as Error).message || 'Falha ao analisar os arquivos.');
    } finally {
      setReading(false);
    }
  };

  const arquivoDe = (card: DetectedFile): File | null => {
    const base = card.name.split(' → ')[0];
    return fileList.find((f) => f.name === card.name) ?? fileList.find((f) => f.name === base) ?? null;
  };
  const importarCard = async (card: DetectedFile): Promise<CardResult> => {
    if (!storeId) return { ok: false, msg: 'Loja não selecionada.' };
    try {
      const r = await importarArquivoUnico(storeId, arquivoDe(card), card.name, 'bling', (_etapa, d, t) => setProgresso({ done: d, total: t }));
      if (r.motivo) return { ok: false, msg: r.motivo };
      return { ok: true, msg: resumoTxt(r.resumo) };
    } catch (e) {
      return { ok: false, msg: (e as Error).message || 'Erro na importação.' };
    } finally {
      setProgresso(null);
    }
  };

  const onImportarCard = async (card: DetectedFile) => {
    setImportando(card.name);
    const r = await importarCard(card);
    setResultados((prev) => ({ ...prev, [card.name]: r }));
    if (r.ok) showSuccess(card.name + ': ' + r.msg); else showError(card.name + ': ' + r.msg);
    setImportando(null);
  };

  const onImportarTudo = async () => {
    if (!arquivos) return;
    const fila = ordenarParaImportacao(arquivos).filter((c) => c.type !== 'desconhecido' && c.rows > 0 && !resultados[c.name]?.ok);
    setImportando('__TUDO__');
    let ok = 0;
    for (const c of fila) {
      setImportando(c.name);
      const r = await importarCard(c);
      setResultados((prev) => ({ ...prev, [c.name]: r }));
      if (r.ok) ok++;
    }
    showSuccess('Importação concluída: ' + ok + ' de ' + fila.length + ' arquivo(s) com sucesso.');
    setImportando(null);
  };
  const pronto = arquivos !== null && arquivos.length > 0;
  const total = (arquivos ?? []).reduce((s, a) => s + (a.rows || 0), 0);
  const pendentes = (arquivos ?? []).filter((c) => c.type !== 'desconhecido' && c.rows > 0 && !resultados[c.name]?.ok);

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-bold">Backup Completo do Bling</h1>
        <p className="mt-1 text-sm text-gray-500">
          O jeito mais rápido de migrar: gere o backup no Bling (Backup → Gerar arquivo, formato CSV), extraia o ZIP e envie todos os CSVs aqui de uma vez. Importe tudo de uma vez ou card por card — na ordem certa, sem estourar memória.
        </p>
      </div>

      <button
        onClick={() => inputRef.current?.click()}
        disabled={reading}
        className="w-full rounded-xl border-2 border-dashed border-gray-300 p-10 text-center transition hover:border-emerald-500 disabled:opacity-60"
      >
        <FileUp className="mx-auto h-10 w-10 text-emerald-600" />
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

      {pronto && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold">
              Arquivos identificados ({arquivos!.length}) · {total.toLocaleString('pt-BR')} registro(s) prontos para importar
            </h2>
            <button
              onClick={() => void onImportarTudo()}
              disabled={importando !== null || pendentes.length === 0}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {importando === '__TUDO__' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
              Importar tudo
            </button>
          </div>

          {importando !== null && progresso !== null && progresso.total > 0 && (
            <div className="h-2 w-full overflow-hidden rounded-full bg-gray-200">
              <div className="h-full bg-emerald-600 transition-all" style={{ width: Math.round((progresso.done / progresso.total) * 100) + '%' }} />
            </div>
          )}

          <div className="grid gap-3 md:grid-cols-2">
            {ordenarParaImportacao(arquivos!).map((a) => {
              const r = resultados[a.name];
              const emAndamento = importando === a.name;
              const importavel = a.type !== 'desconhecido' && a.rows > 0;
              return (
                <div key={a.name} className={'rounded-xl border bg-white p-4 ' + (r !== undefined && r.ok ? 'border-emerald-500' : 'border-gray-200')}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className="mt-0.5">{iconeDe(a.type)}</div>
                      <div>
                        <div className="font-medium">{a.name}</div>
                        <div className="text-xs text-gray-500">
                          {a.motivo ? a.motivo : a.type + ' · ' + a.rows.toLocaleString('pt-BR') + ' linha(s)'}
                        </div>
                        {r !== undefined && (
                          <div className={'mt-1 flex items-center gap-1 text-xs ' + (r.ok ? 'text-emerald-700' : 'text-red-600')}>
                            {r.ok ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> : <XCircle className="h-3.5 w-3.5 shrink-0" />}
                            {r.msg}
                          </div>
                        )}
                      </div>
                    </div>
                    {importavel && (
                      <button
                        onClick={() => void onImportarCard(a)}
                        disabled={importando !== null}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-600 px-3 py-1.5 text-xs font-semibold text-emerald-700 disabled:opacity-50"
                      >
                        {emAndamento ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                        {emAndamento ? 'Importando...' : 'Importar'}
                      </button>
                    )}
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