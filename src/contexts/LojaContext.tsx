import React, { createContext, useContext, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { SLLDatabaseService } from '@/services/SLLDatabaseService';
import { cacheGet, cacheSet, storedSession } from '@/lib/offlineCache';

export type AccountStatus = 'loading' | 'active' | 'inactive_store' | 'no_store' | 'error';

interface LojaContextData {
  store: any | null;
  storeId: string | null;
  stores: any[];
  loading: boolean;
  needsOnboarding: boolean;
  accountStatus: AccountStatus;
  inactiveStore: any | null;
  loadError: string | null;
  refreshStore: () => Promise<void>;
  setStoreManually: (store: any) => void;
}

const LojaContext = createContext<LojaContextData>({} as LojaContextData);

async function resolveUserId(): Promise<string | null> {
  if (navigator.onLine) {
    try {
      const { data, error } = await supabase.auth.getUser();
      if (data.user) return data.user.id;
      if (!error) return null; // deslogado de verdade
    } catch { /* cai para a sessao local */ }
  }
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user) return session.user.id;
  } catch { /* segue */ }
  return storedSession()?.user?.id ?? null;
}

export const LojaProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [store, setStore] = useState<any | null>(null);
  const [stores, setStores] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [accountStatus, setAccountStatus] = useState<AccountStatus>('loading');
  const [inactiveStore, setInactiveStore] = useState<any | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const applyStores = (userStores: any[]) => {
    setStores(userStores || []);
    // Prioriza a loja que ja estava salva no localStorage, se existir
    const savedId = localStorage.getItem('sll_store_id') || localStorage.getItem('store_id');
    const activeStore = userStores.find((s: any) => s.id === savedId) || userStores[0];
    setStore(activeStore);
    setNeedsOnboarding(false);
    localStorage.setItem('sll_store_id', activeStore.id);
    localStorage.setItem('store_id', activeStore.id);
  };

  const fetchStore = async (silent = false) => {
    let uid: string | null = null;
    try {
      if (!silent) setLoading(true);
      uid = await resolveUserId();

      if (!uid) {
        setStore(null);
        setStores([]);
        setNeedsOnboarding(false);
        setInactiveStore(null);
        setLoadError(null);
        setAccountStatus('no_store');
        return;
      }

      // 1. Busca todas as lojas vinculadas ao usuario
      const userStores = await SLLDatabaseService.getStores(uid);

      const validStores = Array.isArray(userStores)
        ? userStores.filter((s: any) => s && s.id && s.active !== false)
        : [];

      if (validStores.length > 0) {
        cacheSet('stores:' + uid, validStores);
        setInactiveStore(null);
        setLoadError(null);
        setAccountStatus('active');
        applyStores(validStores);
      } else {
        const prevStore = (Array.isArray(userStores) ? userStores : []).find((s: any) => s && s.id) || null;
        setInactiveStore(prevStore);
        setAccountStatus(prevStore ? 'inactive_store' : 'no_store');
        setStores([]);
        setStore(null);
        setNeedsOnboarding(true);
        localStorage.removeItem('sll_store_id');
        localStorage.removeItem('store_id');
      }
    } catch (err) {
      console.error('Falha ao obter lojas no LojaContext:', err);
      // Falha de rede: usa as lojas guardadas (ate 3 dias). Nunca manda para o onboarding por erro.
      const cached = uid ? cacheGet<any[]>('stores:' + uid) : null;
      if (cached && cached.length > 0) applyStores(cached);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStore();

    // Ouve alteracoes de autenticacao
    const { data: authListener } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        fetchStore(true);
      }
    });

    // Ouve evento disparado apos criar loja no Onboarding
    const handleStoreCreated = () => {
      fetchStore(true);
    };
    window.addEventListener('sll:store_created', handleStoreCreated);

    return () => {
      authListener?.subscription.unsubscribe();
      window.removeEventListener('sll:store_created', handleStoreCreated);
    };
  }, []);

  const setStoreManually = (newStore: any) => {
    setStore(newStore);
    setStores((prev) => [newStore, ...prev.filter((s: any) => s.id !== newStore.id)]);
    setNeedsOnboarding(false);
    if (newStore?.id) {
      localStorage.setItem('sll_store_id', newStore.id);
      localStorage.setItem('store_id', newStore.id);
    }
    // Dispara evento para toda a interface atualizar a barra de loja ativa
    window.dispatchEvent(new CustomEvent('sll:store_created', { detail: newStore }));
  };

  return (
    <LojaContext.Provider
      value={{
        store,
        storeId: store?.id || null,
        stores,
        loading,
        needsOnboarding,
        accountStatus,
        inactiveStore,
        loadError,
        refreshStore: () => fetchStore(false),
        setStoreManually,
      }}
    >
      {children}
    </LojaContext.Provider>
  );
};

export const useLoja = () => useContext(LojaContext);