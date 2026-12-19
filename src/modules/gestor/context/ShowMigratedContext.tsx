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
  const { showMigrated, toggleShowMigrated } = useShowMigrated();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={showMigrated}
      onClick={toggleShowMigrated}
      title="Controla a exibição do histórico migrado (Bling/Legado) em Financeiro, Expedição e alertas"
      className={[
        'inline-flex cursor-pointer select-none items-center gap-2 rounded-full border outline-none transition-colors focus:outline-none focus-visible:ring-2',
        compact ? 'px-2.5 py-1 text-[11px] font-semibold' : 'px-3 py-1.5 text-xs font-semibold',
        showMigrated
          ? 'border-emerald-500/40 bg-emerald-50 text-emerald-700 focus-visible:ring-emerald-500/40 dark:border-emerald-500/40 dark:bg-emerald-950/40 dark:text-emerald-300'
          : 'border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-1)] text-[color:var(--sll-text-muted)] focus-visible:ring-[color:var(--sll-b-brand)]/40',
      ].join(' ')}
    >
      <span
        className={[
          'h-2 w-2 shrink-0 rounded-full',
          showMigrated ? 'bg-emerald-500' : 'bg-[color:var(--sll-text-muted)]/60',
        ].join(' ')}
      />
      <span className="truncate whitespace-nowrap">
        {showMigrated ? 'Histórico migrado ativo' : 'Histórico migrado desligado'}
      </span>
      <span
        aria-hidden="true"
        className={[
          'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors',
          showMigrated ? 'bg-emerald-500' : 'bg-[color:var(--sll-b-card-bd)]',
        ].join(' ')}
      >
        <span
          className={[
            'inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform',
            showMigrated ? 'translate-x-4' : 'translate-x-0.5',
          ].join(' ')}
        />
      </span>
    </button>
  );
}
