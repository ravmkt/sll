import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

const sb: any = supabase;
const cache = new Map<string, boolean>();

export function invalidateSuperadminCache() {
  cache.clear();
}

async function resolveUid(): Promise<string | null> {
  try {
    const { data, error } = await sb.auth.getUser();
    if (data?.user?.id) return String(data.user.id);
    if (!error) return null;
  } catch { /* fallback para sessao local */ }
  try {
    const { data } = await sb.auth.getSession();
    return data?.session?.user?.id ? String(data.session.user.id) : null;
  } catch {
    return null;
  }
}

// Verifica no banco se o usuario logado e SuperAdmin. Cache por usuario; erros nao sao guardados.
export function useIsSuperadmin(): boolean {
  const [ok, setOk] = useState(false);

  useEffect(() => {
    let alive = true;

    const check = async (force = false) => {
      const uid = await resolveUid();
      if (!uid) {
        if (alive) setOk(false);
        return;
      }
      if (!force && cache.has(uid)) {
        if (alive) setOk(cache.get(uid) === true);
        return;
      }
      const { data, error } = await sb.rpc('is_superadmin');
      if (error) {
        console.warn('[useIsSuperadmin] erro ao verificar RPC is_superadmin:', error.message);
        if (alive) setOk(false);
        return;
      }
      const allowed = data === true;
      cache.set(uid, allowed);
      if (alive) setOk(allowed);
    };

    void check();
    const { data: sub } = sb.auth.onAuthStateChange((event: string) => {
      if (event === 'SIGNED_OUT') {
        cache.clear();
        if (alive) setOk(false);
        return;
      }
      if (event === 'SIGNED_IN' || event === 'USER_UPDATED' || event === 'TOKEN_REFRESHED') {
        cache.clear();
        void check(true);
      }
    });
    return () => {
      alive = false;
      sub?.subscription?.unsubscribe();
    };
  }, []);

  return ok;
}
