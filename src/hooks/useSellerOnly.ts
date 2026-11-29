import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';

const resolved = new Map<string, boolean>();
const inflight = new Map<string, Promise<boolean>>();

function fetchSellerOnly(uid: string): Promise<boolean> {
  let p = inflight.get(uid);
  if (!p) {
    p = Promise.resolve((supabase as any).rpc('is_seller_only'))
      .then(({ data, error }: { data: unknown; error: unknown }) => (error ? false : data === true))
      .catch(() => false)
      .then((v: boolean) => {
        resolved.set(uid, v);
        inflight.delete(uid);
        return v;
      });
    inflight.set(uid, p);
  }
  return p;
}

export function useSellerOnly(): { loading: boolean; isSeller: boolean } {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const [, bump] = useState(0);

  useEffect(() => {
    if (!uid || resolved.has(uid)) return;
    let alive = true;
    void fetchSellerOnly(uid).then(() => {
      if (alive) bump((n) => n + 1);
    });
    return () => {
      alive = false;
    };
  }, [uid]);

  if (!uid) return { loading: false, isSeller: false };
  if (!resolved.has(uid)) return { loading: true, isSeller: false };
  return { loading: false, isSeller: resolved.get(uid) === true };
}