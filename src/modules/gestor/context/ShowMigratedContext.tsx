import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

const STORAGE_KEY = 'sll:gestor:show_migrated';

type ShowMigratedContextValue = {
  showMigrated: boolean;
  setShowMigrated: (next: boolean) => void;
  toggleShowMigrated: () => void;
};

const ShowMigratedContext = createContext<ShowMigratedContextValue>({
  showMigrated: false,
  setShowMigrated: () => {},
  toggleShowMigrated: () => {},
});

function readInitial(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function ShowMigratedProvider({ children }: { children: ReactNode }) {
  const [showMigrated, setState] = useState<boolean>(readInitial);

  const setShowMigrated = useCallback((next: boolean) => {
    setState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
    } catch {
      /* sem storage */
    }
  }, []);

  const toggleShowMigrated = useCallback(() => {
    setState((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
      } catch {
        /* sem storage */
      }
      return next;
    });
  }, []);

  return (
    <ShowMigratedContext.Provider value={{ showMigrated, setShowMigrated, toggleShowMigrated }}>
      {children}
    </ShowMigratedContext.Provider>
  );
}

export function useShowMigrated() {
  return useContext(ShowMigratedContext);
}

export function ShowMigratedToggle({ compact = false }: { compact?: boolean }) {
  const { showMigrated, setShowMigrated } = useShowMigrated();
  return (
    <label
      title="Controla a exibição do histórico migrado (Bling/Legado) em Financeiro, Expedição e alertas"
      className={[
        'inline-flex cursor-pointer select-none items-center gap-2 rounded-lg border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-1)] text-[color:var(--sll-text)] transition-colors hover:border-[color:var(--sll-b-brand-border)]',
        compact ? 'px-2 py-1.5 text-[11px] font-semibold' : 'px-3 py-1.5 text-xs font-semibold',
      ].join(' ')}
    >
      <input
        type="checkbox"
        checked={showMigrated}
        onChange={(e) => setShowMigrated(e.target.checked)}
        className="h-3.5 w-3.5 cursor-pointer accent-[color:var(--sll-b-brand)]"
      />
      <span className="truncate">Mostrar histórico migrado</span>
    </label>
  );
}