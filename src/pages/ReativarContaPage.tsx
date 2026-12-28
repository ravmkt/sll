import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';

export default function ReativarContaPage() {
  const loggingOutRef = useRef(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    if (loggingOutRef.current) return;
    loggingOutRef.current = true;
    setLoggingOut(true);

    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      try {
        await supabase.auth.signOut();
      } catch {}
    }

    try {
      Object.keys(localStorage).forEach((k) => {
        if (k.startsWith('sb-') || k.includes('supabase')) localStorage.removeItem(k);
      });
      sessionStorage.clear();
    } catch {}

    try {
      localStorage.removeItem('sll_saved_login');
      localStorage.removeItem('sll_login_creds');
      sessionStorage.clear();
    } catch {}
    window.location.replace('/auth?switch=1');;
  };

  useEffect(() => {
    const onMessage = async (event: MessageEvent) => {
      if (event?.data?.type === 'SLL_REACTIVATE_LOGOUT') {
        await handleLogout();
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  return (
    <div className="fixed inset-0 h-screen w-screen bg-[#eef5fb]">
      <iframe
        src="/reativar-conta.html"
        title="Reativar conta — Gestor SLL Hub"
        className={
          loggingOut
            ? 'h-full w-full border-0 bg-[#eef5fb] opacity-0 transition-none'
            : 'h-full w-full border-0 bg-[#eef5fb]'
        }
      />
      {loggingOut && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-[9999] bg-[#eef5fb]"
        />
      )}
    </div>
  );
}
