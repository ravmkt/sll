import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, Barcode, CheckCircle2, Loader2, RefreshCw, Sparkles, Trash2, Upload,
} from 'lucide-react';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import {
  applyEansToProducts,
  clearAvailableEans,
  getEanPoolStats,
  importEanFile,
  setEanAutoFill,
  type EanPoolStats,
} from '../services/eanPoolService';

type Props = {
  storeId: string;
  canEdit: boolean;
  onCountChange?: (available: number) => void;
};

export default function EanPoolPanel({ storeId, canEdit, onCountChange }: Props) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [stats, setStats] = useState<EanPoolStats>({ total: 0, used: 0, available: 0, autoFill: true });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'upload' | 'missing' | 'replace' | 'clear' | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const s = await getEanPoolStats(storeId);
      setStats(s);
      onCountChange?.(s.available);
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao carregar gestão de EAN.');
    } finally {
      setLoading(false);
    }
  }, [storeId, onCountChange]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleToggleAuto = async () => {
    const next = !stats.autoFill;
    setStats((p) => ({ ...p, autoFill: next }));
    try {
      await setEanAutoFill(storeId, next);
      showSuccess(next ? 'Preenchimento automático de EAN ativado.' : 'Preenchimento automático de EAN desativado.');
    } catch (e) {
      setStats((p) => ({ ...p, autoFill: !next }));
      showError(e instanceof Error ? e.message : 'Erro ao salvar configuração.');
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy('upload');
    try {
      const res = await importEanFile(storeId, file);
      showSuccess(
        `Importação concluída: ${res.inserted} novo(s) EAN(s) adicionado(s)` +
          (res.alreadyUsedInCatalog > 0 ? `, ${res.alreadyUsedInCatalog} já em uso no catálogo` : '') +
          (res.duplicatesOrExisting > 0 ? `, ${res.duplicatesOrExisting} duplicado(s) ignorado(s)` : '') +
          (res.invalid > 0 ? `, ${res.invalid} inválido(s)` : '') +
          '.',
      );
      await load();
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao importar planilha de EAN.');
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleApply = async (mode: 'missing' | 'replace') => {
    if (stats.available === 0) {
      showError('Você não tem códigos EAN disponíveis na base. Suba uma planilha primeiro.');
      return;
    }
    if (mode === 'replace') {
      const ok = window.confirm(
        'Tem certeza? Isso vai substituir o código EAN de TODOS os produtos cadastrados usando os códigos disponíveis da sua base.',
      );
      if (!ok) return;
    }
    setBusy(mode);
    try {
      const res = await applyEansToProducts(storeId, mode);
      if (res.updated === 0 && res.skippedNoPool === 0) {
        showSuccess('Todos os produtos já possuem código EAN preenchido.');
      } else {
        showSuccess(
          `${res.updated} produto(s) atualizado(s) com EAN.` +
            (res.skippedNoPool > 0 ? ` Faltaram códigos para ${res.skippedNoPool} produto(s).` : ''),
        );
      }
      await load();
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao aplicar códigos EAN.');
    } finally {
      setBusy(null);
    }
  };

  const handleClearAvailable = async () => {
    if (!window.confirm('Remover todos os códigos EAN ainda disponíveis (não usados) da sua base?')) return;
    setBusy('clear');
    try {
      await clearAvailableEans(storeId);
      showSuccess('Códigos disponíveis removidos.');
      await load();
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao limpar base.');
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Cards de resumo */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#1a1f2c]">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Total na base</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">
            {stats.total.toLocaleString('pt-BR')}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#1a1f2c]">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Já utilizados</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-700 dark:text-slate-200">
            {stats.used.toLocaleString('pt-BR')}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#1a1f2c]">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Disponíveis (restantes)</p>
            {stats.available > 0 && stats.available < 50 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                <AlertTriangle size={12} /> Estoque baixo
              </span>
            )}
          </div>
          <p className="mt-1 text-2xl font-extrabold text-[color:var(--sll-b-brand)]">
            {stats.available.toLocaleString('pt-BR')}
          </p>
        </div>
      </div>

      {/* Upload + Automação */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#1a1f2c]">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-[color:var(--sll-b-brand)] dark:bg-sky-950/40">
              <Barcode size={22} />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Importar planilha de códigos EAN</h3>
              <p className="mt-0.5 text-sm text-slate-500">
                Envie sua planilha (.xlsx, .csv ou .txt) com os códigos adquiridos. Códigos inválidos, duplicados ou já usados no catálogo são filtrados automaticamente.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv,.txt"
              className="hidden"
              onChange={(e) => void handleFile(e.target.files?.[0])}
            />
            {canEdit && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => fileRef.current?.click()}
                className={sllBtnPrimary}
              >
                {busy === 'upload' ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
                {busy === 'upload' ? 'Importando...' : 'Subir planilha de EAN'}
              </button>
            )}
            {canEdit && stats.available > 0 && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleClearAvailable()}
                className={sllBtnGhost}
                title="Remove apenas os códigos ainda não usados"
              >
                <Trash2 size={15} /> Limpar disponíveis
              </button>
            )}
          </div>
        </div>

        {/* Toggle preenchimento automático */}
        <div className="mt-6 flex items-center justify-between gap-4 border-t border-slate-100 pt-5 dark:border-slate-800">
          <div>
            <p className="text-sm font-bold text-slate-800 dark:text-white">
              Preencher EAN automaticamente ao criar novos produtos
            </p>
            <p className="text-xs text-slate-500">
              Ao abrir "Novo produto", o sistema puxa o próximo código livre e só dá baixa quando o cadastro for salvo.
            </p>
          </div>
          <button
            type="button"
            disabled={!canEdit}
            onClick={() => void handleToggleAuto()}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
              stats.autoFill ? 'bg-[color:var(--sll-b-brand)]' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                stats.autoFill ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Aplicação em massa nos produtos existentes */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#1a1f2c]">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40">
            <Sparkles size={20} />
          </div>
          <div className="flex-1">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Aplicar EAN nos produtos já cadastrados</h3>
            <p className="mt-0.5 text-sm text-slate-500">
              Distribua os códigos disponíveis da sua base automaticamente no seu catálogo atual.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                disabled={!canEdit || busy !== null || stats.available === 0}
                onClick={() => void handleApply('missing')}
                className={sllBtnPrimary}
              >
                {busy === 'missing' ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                {busy === 'missing' ? 'Aplicando...' : 'Preencher produtos sem EAN'}
              </button>
              <button
                type="button"
                disabled={!canEdit || busy !== null || stats.available === 0}
                onClick={() => void handleApply('replace')}
                className={sllBtnGhost}
              >
                {busy === 'replace' ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
                {busy === 'replace' ? 'Substituindo...' : 'Substituir EAN de todos os produtos'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}