import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
export default function ReativarContaPage() {
  const signOut = async () => { await supabase.auth.signOut(); };
  const navigate = useNavigate();
  useEffect(() => {
    const onMessage = async (event: MessageEvent) => {
      if (event?.data?.type !== 'SLL_REACTIVATE_LOGOUT') return;
      try {
        if (typeof signOut === 'function') {
          await signOut();
        } else {
          await supabase.auth.signOut();
        }
      } catch {}
      try {
        Object.keys(localStorage).forEach((k) => {
          if (k.startsWith('sb-') || k.includes('supabase')) localStorage.removeItem(k);
        });
      } catch {}
      navigate('/auth', { replace: true });
      window.location.replace('/auth');
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [navigate, signOut]);

  return (
    <iframe
      src="/reativar-conta.html"
      title="Reativar conta — Gestor SLL Hub"
      className="fixed inset-0 h-screen w-screen border-0 bg-[#eef5fb]"
    />
  );
}
