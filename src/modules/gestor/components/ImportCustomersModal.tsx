import { useEffect, useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Plug,
  Settings2,
  Upload,
} from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import { humanizeChannelError } from '@/utils/humanizeChannelError';
import {
  IMPORT_MAX_MB,
  IMPORT_MAX_ROWS,
  PLATFORM,
  downloadCustomersTemplate,
  downloadImportErrors,
  importCustomersRows,
  importPlatformCustomers,
  probePlatform,
  readCustomerSheet,
} from '../services/clientes-import';
import type { ImportError } from '../services/clientes-import';

type Stage = 'pick' | 'confirm' | 'running' | 'result';
type PlatformKey = 'nuvemshop' | 'yampi';
type Probe = {
  state: 'loading' | 'ok' | 'none' | 'error';
  orders?: number;
  customers?: number | null;
  msg?: string;
};
type ResultView = {
  ok: number;
  okLabel: string;
  fail: number;
  lines: string[];
  warn?: string;
  warnTone?: 'rose' | 'amber';
  errors: ImportError[];
};

const tabCls = (on: boolean) =>
  cn(
    'inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 py-3 text-sm font-semibold transition',
    on
      ? 'border-b-2 border-[#0094EB] text-[#0094EB]'
      : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300',
  );

type Props = { storeId: string; onClose: () => void; onDone: () => void };

export default function ImportCustomersModal({ storeId, onClose, onDone }: Props) {
  const [tab, setTab] = useState<'platform' | 'file'>('platform');
  const [selectedPlatform, setSelectedPlatform] = useState<PlatformKey | null>(null);
  const [stage, setStage] = useState<Stage>('pick');
  const [probe, setProbe] = useState<Probe>({ state: 'loading' });
  const [progress, setProgress] = useState({ pct: 0, label: '' });
  const [result, setResult] = useState<ResultView | null>(null);
  const [mode, setMode] = useState<'platform' | 'file'>('platform');
  const [err, setErr] = useState('');
  const [over, setOver] = useState(false);
  const [tplBusy, setTplBusy] = useState(false);
  const stopRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const errorBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let alive = true;
    probePlatform(storeId)
      .then((r) => {
        if (alive) setProbe({ state: 'ok', orders: r.orders, customers: r.customers });
      })
      .catch((e: Error) => {
        if (!alive) return;
        setProbe(
          /n[aã]o conectada/i.test(e.message)
            ? { state: 'none' }
            : { state: 'error', msg: e.message },
        );
      });
    return () => {
      alive = false;
    };
  }, [storeId]);

  const running = stage === 'running';
  const close = () => {
    if (!running) onClose();
  };

  const runPlatform = async () => {
    stopRef.current = false;
    setMode('platform');
    setStage('running');
    setProgress({ pct: 1, label: 'Iniciando a importação de clientes...' });
    const r = await importPlatformCustomers(
      storeId,
      (p) =>
        setProgress({
          pct: p.total ? Math.max(1, Math.round((p.page / p.total) * 100)) : 5,
          label: `Página ${p.page} de ${p.total} · ${p.created} novo(s), ${p.existing} já cadastrado(s)`,
        }),
      () => stopRef.current,
    );
    const lines = [
      `${r.created} cliente(s) novo(s) cadastrado(s).`,
      `${r.existing} cliente(s) já cadastrado(s) (identificados pelo CPF/CNPJ ou e-mail).`,
      `${r.processed} cadastro(s) lido(s) na ${PLATFORM.label}.`,
    ];
    if (r.updated)
      lines.push(`${r.updated} cadastro(s) existente(s) tiveram campos vazios completados.`);

    setResult({
      ok: r.created + r.updated,
      okLabel: 'cliente(s) importado(s) / atualizado(s)',
      fail: r.failed,
      lines,
      errors: r.errors,
      warn: r.fatal
        ? `A importação parou: ${r.fatal} O que já entrou foi mantido; rode de novo para continuar.`
        : r.stopped
          ? 'Importação interrompida por você. Rode de novo para continuar: clientes já cadastrados não são duplicados.'
          : undefined,
      warnTone: r.fatal ? 'rose' : 'amber',
    });
    setStage('result');
    onDone();
  };

  const runFile = async (file: File | undefined) => {
    if (inputRef.current) inputRef.current.value = '';
    if (!file) return;
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) {
      setErr('Formato não aceito. Use um arquivo .xlsx, .xls ou .csv.');
      return;
    }
    if (file.size > IMPORT_MAX_MB * 1024 * 1024) {
      setErr(`Arquivo muito grande. O máximo é ${IMPORT_MAX_MB} MB.`);
      return;
    }
    setErr('');
    setMode('file');
    setStage('running');
    setProgress({ pct: 1, label: 'Lendo a planilha...' });
    try {
      const parsed = await readCustomerSheet(file);
      const r = await importCustomersRows(storeId, parsed, (d, t) =>
        setProgress({
          pct: t ? Math.max(1, Math.round((d / t) * 100)) : 100,
          label: `Gravando ${d} de ${t}...`,
        }),
      );
      const lines = [
        `${r.created} cliente(s) novo(s).`,
        `${r.updated} cliente(s) existente(s) atualizado(s) (só campos vazios).`,
      ];
      if (r.unchanged) lines.push(`${r.unchanged} cliente(s) já estavam completos (sem mudança).`);
      if (r.blank) lines.push(`${r.blank} linha(s) em branco ignorada(s).`);
      setResult({
        ok: r.created + r.updated,
        okLabel: 'cliente(s) importado(s)',
        fail: r.errors.length,
        lines,
        errors: r.errors,
      });
      setStage('result');
      onDone();
    } catch (e) {
      setErr((e as Error).message || 'Não consegui ler a planilha.');
      setStage('pick');
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.files.length > 1) {
      setErr('Envie um arquivo por vez.');
      return;
    }
    void runFile(e.dataTransfer.files[0]);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      inputRef.current?.click();
    }
  };
  const template = async () => {
    setTplBusy(true);
    try {
      await downloadCustomersTemplate();
    } catch {
      showError('Não foi possível gerar a planilha modelo.');
    } finally {
      setTplBusy(false);
    }
  };

  const renderPlatformCard = (key: PlatformKey, label: string, imgSrc: string, statusText: string, connected: boolean) => {
    const active = selectedPlatform === key;
    return (
      <button
        type="button"
        onClick={() => {
          setSelectedPlatform(key);
          setErr('');
        }}
        className={cn(
          'flex w-full cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition',
          active
            ? 'border-[#0094EB] bg-sky-50/70 ring-1 ring-[#0094EB]/30'
            : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900',
        )}
      >
        <span
          className={cn(
            'flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] font-bold',
            active
              ? 'border-[#0094EB] bg-[#0094EB] text-white'
              : 'border-slate-300 bg-white text-transparent',
          )}
        >
          ✓
        </span>
        <img src={imgSrc} alt={label} className="h-14 w-14 shrink-0 object-contain" />
        <div className="min-w-0 leading-tight">
          <p className="truncate text-xs font-bold text-slate-900 dark:text-white">{label}</p>
          <p className={cn('text-[10px] font-medium', connected ? 'text-emerald-600' : 'text-slate-400')}>
            {statusText}
          </p>
        </div>
      </button>
    );
  };

  let title = 'Importar clientes';
  let body: React.ReactNode = null;
  let footer: React.ReactNode = null;

  if (stage === 'pick') {
    footer =
      tab === 'platform' ? (
        <div className="flex w-full flex-col items-center gap-2">
          <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">{!selectedPlatform ? "Selecione uma plataforma ou use Planilha/CSV." : selectedPlatform === "nuvemshop" ? "Nuvemshop clientes: indisponível por enquanto, use Planilha/CSV." : ""}</p>
          <button
            type="button"
            disabled={!selectedPlatform || selectedPlatform === 'nuvemshop' || (selectedPlatform === 'yampi' && probe.state !== 'ok')}
            onClick={() => {
              if (selectedPlatform === 'yampi') {
                setStage('confirm');
              } else {
                showError('Importação direta de clientes da Nuvemshop indisponível no momento; use planilha/CSV no Gestor.');
              }
            }} title={!selectedPlatform ? 'Selecione uma plataforma ou use Planilha/CSV' : selectedPlatform === 'nuvemshop' ? 'Nuvemshop clientes: indisponível por enquanto, use Planilha/CSV' : undefined}
            className={cn(sllBtnPrimary, 'min-w-[180px]')}
          >
            Importar clientes
          </button>
        </div>
      ) : (
        <div className="flex w-full justify-end">
          <button type="button" onClick={onClose} className={sllBtnGhost}>
            Cancelar
          </button>
        </div>
      );

    body = (
      <div className="-mx-6 -my-5">
        <div className="flex border-b border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => {
              setTab('file');
              setErr('');
            }}
            className={tabCls(tab === 'file')}
          >
            <FileSpreadsheet size={15} /> Planilha
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('platform');
              setErr('');
            }}
            className={tabCls(tab === 'platform')}
          >
            <Plug size={15} /> Plataforma
          </button>
        </div>

        <div className="space-y-4 px-6 py-5">
          {tab === 'platform' ? (
            <>
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-800 dark:text-white">
                  Escolha a plataforma
                </label>
                <div className="rounded-2xl border border-sky-200/80 bg-white p-3 dark:border-slate-700 dark:bg-[#111524]">
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {renderPlatformCard(
                      'nuvemshop',
                      'Nuvemshop',
                      '/assets/platforms/nuvemshop-square.png',
                      'Conectado',
                      true,
                    )}
                    {renderPlatformCard(
                      'yampi',
                      'Yampi',
                      '/assets/platforms/yampi-square.png',
                      probe.state === 'loading'
                        ? 'Verificando...'
                        : probe.state === 'ok'
                          ? 'Conectado'
                          : 'Desconectado',
                      probe.state === 'ok',
                    )}
                  </div>
                  <div className="mt-2.5 flex justify-end">
                    <a
                      href="/dashboard/modules/gestor/integracoes?categoria=plataformas"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0094EB] hover:underline"
                    >
                      <Settings2 size={12} />
                      Gerenciar integrações
                    </a>
                  </div>
                </div>
              </div>

              {selectedPlatform === 'yampi' && probe.state === 'ok' && probe.customers != null && (
                <p className="text-center text-xs font-medium text-slate-500">
                  {probe.customers.toLocaleString('pt-BR')} cliente(s) encontrado(s) na Yampi.
                </p>
              )}
              {selectedPlatform === 'yampi' && probe.state === 'none' && (
                <p className="rounded-xl bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800">
                  Yampi não conectada. Conecte em Gerenciar integrações para importar os clientes.
                </p>
              )}
              {selectedPlatform === 'yampi' && probe.state === 'error' && (
                <p className="rounded-xl bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
                  Não foi possível falar com a plataforma: {probe.msg}
                </p>
              )}
              <ul className="space-y-1 text-[12px] text-slate-500">
                <li>
                  Importa <strong>apenas os clientes</strong> e seus dados cadastrais (
                  <strong>não importa pedidos</strong>).
                </li>
                <li>
                  Usa o <strong>CPF/CNPJ</strong> para evitar cadastros duplicados, mantendo o
                  histórico já existente e preenchendo apenas campos vazios.
                </li>
              </ul>
            </>
          ) : (
            <>
              <div
                role="button"
                tabIndex={0}
                onClick={() => inputRef.current?.click()}
                onKeyDown={onKey}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOver(true);
                }}
                onDragLeave={() => setOver(false)}
                onDrop={onDrop}
                className={cn(
                  'flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-8 text-center transition',
                  over
                    ? 'border-[#0094EB] bg-sky-50'
                    : 'border-sky-300 bg-sky-50/40 hover:bg-sky-50/80 dark:border-slate-700 dark:bg-slate-800/50',
                )}
              >
                <Upload size={26} className="text-[#0094EB]" />
                <p className="mt-2 text-sm font-bold text-slate-800 dark:text-white">
                  Arraste e solte o arquivo CSV ou XLSX aqui
                </p>
                <p className="mt-0.5 text-xs text-slate-500">ou clique para selecionar</p>
                <input
                  ref={inputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => void runFile(e.target.files?.[0])}
                />
              </div>
              {err && (
                <p className="rounded-xl bg-rose-50 px-4 py-2 text-xs font-medium text-rose-600">
                  {err}
                </p>
              )}
              <div className="flex justify-center">
                <button
                  type="button"
                  disabled={tplBusy}
                  onClick={() => void template()}
                  className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#0094EB] hover:underline disabled:opacity-60"
                >
                  {tplBusy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                  Baixar modelo de planilha
                </button>
              </div>
              <ul className="space-y-1 text-[11px] text-slate-500">
                <li>
                  Formatos: <strong>.xlsx</strong>, <strong>.xls</strong> ou <strong>.csv</strong>{' '}
                  (máx. <strong>{IMPORT_MAX_MB} MB</strong> /{' '}
                  <strong>{IMPORT_MAX_ROWS.toLocaleString('pt-BR')} linhas</strong>).
                </li>
                <li>
                  Obrigatório: <strong>Nome</strong> e <strong>CPF/CNPJ</strong> ou{' '}
                  <strong>E-mail</strong>.
                </li>
              </ul>
            </>
          )}
          {tab === 'platform' && err && (
            <p className="rounded-xl bg-rose-50 px-4 py-2 text-xs font-medium text-rose-600">
              {err}
            </p>
          )}
        </div>
      </div>
    );
  } else if (stage === 'confirm') {
    title = `Importar clientes da ${PLATFORM.label}?`;
    footer = (
      <>
        <button type="button" onClick={() => setStage('pick')} className={sllBtnGhost}>
          Voltar
        </button>
        <button type="button" onClick={() => void runPlatform()} className={sllBtnPrimary}>
          Confirmar importação
        </button>
      </>
    );
    body = (
      <div className="space-y-3 py-2 text-sm text-slate-600 dark:text-slate-300">
        <p>
          Vamos importar <strong>apenas a base de clientes</strong> e seus dados cadastrais da{' '}
          {PLATFORM.label} (<strong>pedidos não serão importados</strong>).
        </p>
        <p>
          O sistema verifica o <strong>CPF/CNPJ</strong> de cada cliente para não criar cadastros
          duplicados e preserva todo o histórico já existente no Gestor.
        </p>
      </div>
    );
  } else if (stage === 'running') {
    title =
      mode === 'platform' ? `Importando clientes da ${PLATFORM.label}` : 'Importando planilha';
    footer =
      mode === 'platform' ? (
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              stopRef.current = true;
              setProgress((p) => ({
                ...p,
                label: p.label + ' · finalizando o lote atual...',
              }));
            }}
            className={sllBtnGhost}
          >
            Parar importação
          </button>
          <button
            type="button"
            disabled
            className={cn(sllBtnPrimary, 'inline-flex items-center gap-1.5 opacity-80')}
          >
            <Loader2 size={14} className="animate-spin" /> A importar...
          </button>
        </div>
      ) : undefined;
    body = (
      <div className="space-y-4 py-3">
        <div className="flex items-center justify-center gap-3 py-1">
          {mode === 'platform' ? (
            <img
              src="/assets/platforms/yampi-square.png"
              alt="Yampi"
              className="h-20 w-20 object-contain"
            />
          ) : (
            <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-sky-100 text-[#0094EB]">
              <FileSpreadsheet size={34} />
            </div>
          )}
          <img src="/assets/seta.png" alt="para" className="h-8 w-8 object-contain" />
          <img
            src="/assets/gestor-logo-ico.png"
            alt="SLL Hub"
            className="h-20 w-20 object-contain"
          />
        </div>

        <div className="space-y-2.5 rounded-2xl border border-sky-200 bg-sky-50/70 p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-bold text-sky-900">
            <span>{progress.label}</span>
            <span className="shrink-0 tabular-nums">{progress.pct}%</span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-sky-100">
            <div
              className="h-full rounded-full bg-[#0094EB] transition-all duration-300"
              style={{ width: `${Math.max(progress.pct, 1)}%` }}
            />
          </div>
        </div>

        <p className="text-xs text-slate-500">Mantenha esta janela aberta até concluir.</p>
      </div>
    );
  } else if (result) {
    title = 'Resultado da importação';
    footer = (
      <div className="flex w-full justify-center gap-2">
        {result.errors.length > 0 && (
          <button
            type="button"
            onClick={() => void downloadImportErrors(result.errors)}
            className={sllBtnGhost}
          >
            <Download size={15} className="text-[#0094EB]" /> Baixar lista com erros
          </button>
        )}
        <button type="button" onClick={onClose} className={cn(sllBtnPrimary, 'min-w-[160px]')}>
          Fechar
        </button>
      </div>
    );
    body = (
      <div className="space-y-4 py-2">
        {result.fail === 0 ? (
          <>
            <div className="flex flex-col items-center text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                <CheckCircle2 size={30} />
              </div>
              <p className="mt-2.5 text-sm font-bold text-slate-900 dark:text-white">
                Importação concluída
              </p>
            </div>
            <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-center text-xs font-bold text-sky-900">
              Importados / atualizados: {result.ok} - Erros: 0
            </div>
          </>
        ) : (
          <>
            <p className="text-center text-xs font-bold text-sky-900">
              Importados / atualizados: {result.ok} -{' '}
              <span className="text-red-600">Erros: {result.fail}</span>
            </p>
          </>
        )}

        {result.warn && (
          <div
            className={cn(
              'flex items-start gap-2 rounded-xl p-3 text-xs font-medium',
              result.warnTone === 'rose'
                ? 'bg-rose-50 text-rose-700'
                : 'bg-amber-50 text-amber-800',
            )}
          >
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            <p>{result.warn}</p>
          </div>
        )}

        <ul className="space-y-1 text-center text-xs text-slate-500">
          {result.lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>

        {result.errors.length > 0 && (
          <div
            ref={errorBoxRef}
            className="max-h-56 space-y-1.5 overflow-y-auto rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900"
          >
            <div className="mb-1 flex items-center justify-between gap-2">
              <p className="font-bold">Itens com erro ({result.errors.length}):</p>
              <button
                type="button"
                onClick={() => {
                  const txt = result.errors
                    .map((e) => `${e.ref} — ${humanizeChannelError(e.msg)}`)
                    .join('\n');
                  navigator.clipboard?.writeText(txt);
                  showSuccess('Lista de erros copiada.');
                }}
                className="cursor-pointer rounded-md border border-amber-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
              >
                Copiar lista
              </button>
            </div>
            {result.errors.slice(0, 200).map((e, i) => (
              <div key={i} className="break-words border-t border-amber-200/70 pt-1.5">
                <p>
                  • <strong>{e.ref}</strong>
                </p>
                <p className="mt-0.5 text-amber-950">{humanizeChannelError(e.msg)}</p>
                <details className="mt-0.5">
                  <summary className="cursor-pointer text-[10px] font-medium text-amber-700 hover:underline">
                    Ver detalhe técnico
                  </summary>
                  <p className="mt-0.5 break-all rounded bg-amber-100/70 px-1.5 py-1 font-mono text-[10px] text-amber-900">
                    {e.msg}
                  </p>
                </details>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <SllModal
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
      title={title}
      size="lg"
      footer={footer}
    >
      {body}
    </SllModal>
  );
}