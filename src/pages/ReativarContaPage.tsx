import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';

export default function ReativarContaPage() {
  const navigate = useNavigate();

  const handleLogout = async () => {
    try {
      await supabase.auth.signOut();
    } catch {}
    try {
      Object.keys(localStorage).forEach((k) => {
        if (k.startsWith('sb-') || k.includes('supabase')) localStorage.removeItem(k);
      });
      sessionStorage.clear();
    } catch {}
    navigate('/auth', { replace: true });
    window.location.replace('/auth');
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
      <button
        type="button"
        onClick={() => void handleLogout()}
        className="fixed top-4 right-5 z-[9999] rounded-lg border border-slate-300 bg-white/95 px-4 py-2 text-sm font-semibold text-slate-800 shadow-sm hover:bg-slate-50 cursor-pointer"
      >
        Sair da conta
      </button>
      <iframe
        src="/reativar-conta.html"
        title="Reativar conta — Gestor SLL Hub"
        className="h-full w-full border-0 bg-[#eef5fb]"
      />
    </div>
  );
}
