import { useRef, useState } from 'react';
import { Boxes, CheckCircle2, FileUp, Loader2, Package, Receipt, ShoppingCart, Truck, Users } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { showError, showSuccess } from '@/utils/toast';
import { detectarArquivos, importarBackupCompleto } from '../services/migracaoBackupCompleto';
import type { BackupFileType, BackupFullResult, DetectedFile } from '../services/migracaoBackupCompleto';

const TYPE_META: Record<BackupFileType, { label: string; icon: any }> = {
  produtos: { label: 'Produtos', icon: Package },
  clientes: { label: 'Clientes', icon: Users },
  fornecedores: { label: 'Fornecedores', icon: Truck },
  pedidos: { label: 'Pedidos', icon: ShoppingCart },
  nfs: { label: 'Notas Fiscais', icon: Receipt },
  saldos: { label: 'Saldos de Estoque', icon: Boxes },
  desconhecido: { label: 'Não suportado (fase futura)', icon: Boxes },
};
export default function MigracaoCompletaPage() {
  const { storeId } = useLoja();
  const fileRef = useRef<HTMLInputElement>(null);

  const [arquivos, setArquivos] = useState<DetectedFile[] | null>(null);
  const [fileList, setFileList] = useState<File[]>([]);
  const [reading, setReadingProgress] = useState({ done: 0, total: 0 });
  const [reading, setReading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [etapa, setEtapa] = useState('');
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [resumo, setResumo] = useState<BackupFullResult | null>(null);

  const handleFiles = async (files?: FileList | null) => {
    if (!files || files.length === 0) return;
    setReading(true);
    setResumo(null);
    try {
      const list = Array.from(files).filter((f) => /\.(csv|txt|xml)$/i.test(f.name));
      if (list.length === 0) { showError('Selecione arquivos .csv exportados do Bling (conteúdo do backup).'); return; }
      setFileList(list);
      const det = await detectarArquivos(list, (idx, total) => setReadingProgress({ done: idx, total }));
      if (det.every((d) => d.type === 'desconhecido')) {
        showError('Nenhum arquivo reconhecido. Confira se são os CSVs do backup do Bling.');
      }
      setArquivos(det);
    } catch (e) {
      showError((e as Error).message || 'Não foi possível ler os arquivos.');
    } finally {
      setReading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleImport = async () => {
    if (!storeId || !arquivos?.length) return;
    setImporting(true);
    try {
      const r = await importarBackupCompleto(storeId, fileList, 'bling', (etapa, done, total) => {
        setEtapa(etapa);
        setProgress({ done, total });
      });
      setResumo(r);
      const totalReg = ['produtos', 'clientes', 'fornecedores', 'pedidos', 'nfs']
        .reduce((acc, k) => {
          const v = (r as any)[k];
          return acc + (v ? (v.created ?? 0) + (v.updated ?? 0) + (v.skipped ?? 0) : 0);
        }, 0);
      showSuccess(`Backup importado! ${totalReg} registro(s) processado(s).`);
    } catch (e) {
      showError((e as Error).message || 'Erro na importação do backup.');
    } finally {
      setImporting(false);
    }
  };

  const suportados = arquivos?.filter((a) => a.type !== 'desconhecido' && !a.motivo) ?? [];
  const totalSuportados = suportados.reduce((acc, a) => acc + a.rows, 0);
  return (
    <div className="space-y-5">
      <SllPageHeader
        title="Backup Completo do Bling"
        subtitle="O jeito mais rápido de migrar: gere o backup no Bling (Backup → Gerar arquivo, formato CSV), extraia o ZIP e envie todos os CSVs aqui de uma vez. O SLL identifica cada arquivo e importa tudo na ordem certa."
      />

      <section className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
        <div
          onClick={() => fileRef.current?.click()}
          className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-10 text-center transition hover:border-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-slate-800/40"
        >
          <FileUp size={32} className="mb-3 text-[color:var(--sll-b-brand)]" />
          <p className="text-sm font-extrabold text-slate-800 dark:text-white">
            {reading ? 'Analisando arquivos (' + readingProgress.done + '/' + readingProgress.total + ')...' : 'Clique para escolher os CSVs do backup do Bling (pode selecionar vários)'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            No Bling: Configurações → Backup → tudo ativado → Formato CSV → Gerar arquivo. Extraia o ZIP, extraia também o nfe.zip e envie os CSVs + XMLs aqui de uma vez.
          </p>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.txt,.xml,text/csv"
            multiple
            className="hidden"
            onChange={(e) => void handleFiles(e.target.files)}
          />
        </div>
      </section>

      {arquivos && arquivos.length > 0 && (
        <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-extrabold text-slate-800 dark:text-white">
              Arquivos identificados ({arquivos.length}) · {totalSuportados} registro(s) prontos para importar
            </h2>
            <button
              type="button"
              disabled={importing || suportados.length === 0}
              onClick={() => void handleImport()}
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[color:var(--sll-b-brand)] px-5 py-2.5 text-sm font-bold text-white hover:bg-[color:var(--sll-b-brand-hover)] disabled:opacity-50"
            >
              {importing ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
              Importar tudo
            </button>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            {arquivos.map((a, i) => {
              const meta = TYPE_META[a.type];
              const Icon = meta.icon;
              return (
                <div
                  key={`${a.name}-${i}`}
                  className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
                    a.type === 'desconhecido' || a.motivo
                      ? 'border-slate-200 opacity-70 dark:border-slate-700'
                      : 'border-emerald-300 dark:border-emerald-700'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Icon size={18} className="shrink-0 text-[color:var(--sll-b-brand)]" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-extrabold text-slate-800 dark:text-white">{a.name}</p>
                      <p className="text-[11px] text-slate-500">
                        {a.motivo ? a.motivo : `${meta.label} · ${a.rows} linha(s)`}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {importing && etapa && (
            <div className="space-y-1">
              <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                Etapa: {etapa} ({progress.done}/{progress.total})
              </p>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-[color:var(--sll-b-brand)] transition-all"
                  style={{ width: `${progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0}%` }}
                />
              </div>
            </div>
          )}
        </section>
      )}

      {resumo && (
        <section className="space-y-3 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
          <h2 className="text-base font-extrabold text-slate-800 dark:text-white">Resumo da migração</h2>
          <div className="flex flex-wrap gap-2 text-xs font-bold">
            {resumo.fornecedores && (
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-emerald-700">
                Fornecedores: {resumo.fornecedores.created} importado(s), {resumo.fornecedores.skipped} existente(s)
              </span>
            )}
            {resumo.produtos && (
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-emerald-700">
                Produtos: {resumo.produtos.criados + resumo.produtos.atualizados} importado(s)
              </span>
            )}
            {resumo.clientes && (
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-emerald-700">
                Clientes: {resumo.clientes.criados + resumo.clientes.atualizados} importado(s)
              </span>
            )}
            {resumo.pedidos && (
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-emerald-700">
                Pedidos: {resumo.pedidos.created} · Itens: {resumo.pedidos.items_created} · {resumo.pedidos.skipped} existente(s)
              </span>
            )}
            {resumo.saldos && (
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-emerald-700">
                Saldos: {resumo.saldos.updated} estoque(s) atualizado(s), {resumo.saldos.notfound} SKU não encontrado(s)
              </span>
            )}            {resumo.nfs && (
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-emerald-700">
                NFs: {resumo.nfs.created} · {resumo.nfs.skipped} existente(s)
              </span>
            )}
          </div>

          {resumo.ignorados.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs font-bold text-slate-600 dark:text-slate-300">Arquivos não importados:</p>
              {resumo.ignorados.map((ig, i) => (
                <p key={i} className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                  <strong>{ig.name}</strong> — {ig.motivo}
                </p>
              ))}
            </div>
          )}

          {([
            ...(resumo.fornecedores?.errors ?? []).map((e) => `${e.ref}: ${e.msg}`),
            ...(resumo.produtos?.erros ?? []),
            ...(resumo.clientes?.erros ?? []),
            ...(resumo.pedidos?.errors ?? []).map((e) => `${e.ref}: ${e.msg}`),
            ...(resumo.nfs?.errors ?? []).map((e) => `${e.ref}: ${e.msg}`),
          ] as string[]).length > 0 && (
            <div className="space-y-1">
              {([
                ...(resumo.fornecedores?.errors ?? []).map((e) => `${e.ref}: ${e.msg}`),
                ...(resumo.produtos?.erros ?? []),
                ...(resumo.clientes?.erros ?? []),
                ...(resumo.pedidos?.errors ?? []).map((e) => `${e.ref}: ${e.msg}`),
                ...(resumo.nfs?.errors ?? []).map((e) => `${e.ref}: ${e.msg}`),
              ] as string[]).map((msg, i) => (
                <p key={i} className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                  {msg}
                </p>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}