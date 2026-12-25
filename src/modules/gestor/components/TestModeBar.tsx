import React, { useEffect, useState } from 'react';
import { FlaskConical, Loader2, Trash2, X } from 'lucide-react';
import { clearTestKit, getTestMode, seedTestKit, setTestMode } from '../services/testMode';

interface Props {
  storeId?: string | null;
  onChanged?: (active: boolean) => void;
}

export function TestModeToggleButton({ storeId, onChanged }: Props) {
  const [active, setActive] = useState<boolean>(() => getTestMode());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ active: boolean }>).detail;
      setActive(Boolean(detail?.active));
    };
    window.addEventListener('sll:test-mode-change', handler);
    return () => window.removeEventListener('sll:test-mode-change', handler);
  }, []);

  async function toggle() {
    if (busy) return;
    const next = !active;
    if (next && storeId) {
      setBusy(true);
      try {
        await seedTestKit(storeId);
      } catch (err: any) {
        setBusy(false);
        alert(err?.message || 'Não foi possível preparar o kit de teste. Tente novamente.');
        return;
      } finally {
        setBusy(false);
      }
    }
    setTestMode(next);
    setActive(next);
    onChanged?.(next);
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={busy}
      title={active ? 'Desligar modo teste e voltar para a loja real' : 'Ativar modo teste sem afetar a loja real'}
      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
        active
          ? 'border-amber-400 bg-amber-400 text-amber-950 shadow-sm hover:bg-amber-300'
          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
      }`}
    >
      {busy ? <Loader2 size={14} className="animate-spin" /> : <FlaskConical size={14} />}
      <span>{active ? 'Modo teste ativo' : 'Modo teste'}</span>
    </button>
  );
}

export function TestModeBanner({ storeId, onCleared }: { storeId?: string | null; onCleared?: () => void }) {
  const [active, setActive] = useState<boolean>(() => getTestMode());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ active: boolean }>).detail;
      setActive(Boolean(detail?.active));
    };
    window.addEventListener('sll:test-mode-change', handler);
    return () => window.removeEventListener('sll:test-mode-change', handler);
  }, []);

  if (!active) return null;

  async function handleClear() {
    if (!storeId || clearing) return;
    setClearing(true);
    try {
      await clearTestKit(storeId);
      setConfirmOpen(false);
      onCleared?.();
    } finally {
      setClearing(false);
    }
  }

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-medium text-amber-950 shadow-sm dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-100">
        <div className="flex items-center gap-2">
          <FlaskConical size={16} className="shrink-0 text-amber-600 dark:text-amber-400" />
          <span>
            <strong>Você está em modo teste</strong> — nada aqui afeta sua loja de verdade.
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1 text-xs font-bold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300"
          >
            <Trash2 size={13} />
            Limpar testes
          </button>
          <button
            type="button"
            onClick={() => { setConfirmOpen(false); setTestMode(false); try { sessionStorage.removeItem('sll_gestor_search'); } catch {} window.dispatchEvent(new CustomEvent('sll:test-mode-reset-filters')); }}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-amber-400 px-3 py-1 text-xs font-bold text-amber-950 hover:bg-amber-300"
          >
            <X size={13} />
            Sair do modo teste
          </button>
        </div>
      </div>

      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Limpar todos os dados de teste?
            </h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              Isso vai apagar os pedidos, produtos e clientes marcados como <strong>[TESTE]</strong>. Seus dados reais da loja não serão afetados.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={clearing}
                onClick={() => setConfirmOpen(false)}
                className="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={clearing}
                onClick={handleClear}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {clearing && <Loader2 size={14} className="animate-spin" />}
                Sim, limpar testes
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}



