import { AppFooter } from '@/components/layout/AppFooter';
import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { SLLDatabaseService } from '@/services/SLLDatabaseService';
import { toast } from 'sonner';

const REMEMBER_KEY = 'sll_auth_remember_v1';

function encodeCred(v: string): string {
  try {
    return btoa(unescape(encodeURIComponent(v)));
  } catch {
    return '';
  }
}

function decodeCred(v: string): string {
  try {
    return decodeURIComponent(escape(atob(v)));
  } catch {
    return '';
  }
}

export default function Auth() {
  const [isLogin, setIsLogin] = useState(() => new URLSearchParams(window.location.search).get('mode') !== 'signup');
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(REMEMBER_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved?.remember) {
        setRememberMe(true);
        const isSwitch = new URLSearchParams(window.location.search).get('switch') === '1'; if (!isSwitch && saved.e) setEmail(decodeCred(saved.e));
        if (!isSwitch && saved.p) setPassword(decodeCred(saved.p));
      }
    } catch {
      /* ignora storage corrompido */
    }
  }, []);

  const persistCredentials = (userEmail: string, userPassword: string, shouldRemember: boolean) => {
    try {
      if (shouldRemember) {
        localStorage.setItem(
          REMEMBER_KEY,
          JSON.stringify({
            remember: true,
            e: encodeCred(userEmail),
            p: encodeCred(userPassword),
          }),
        );
      } else {
        localStorage.removeItem(REMEMBER_KEY);
      }
    } catch {
      /* ignora falha de quota */
    }
  };

  const handleGoogleLogin = async () => {
    const gq = new URLSearchParams(window.location.search);
    if (gq.get('plan')) {
      sessionStorage.removeItem('sll_intent_used');
      localStorage.setItem(
        'sll_checkout_intent',
        JSON.stringify({
          ts: Date.now(),
          plan: gq.get('plan'),
          cycle: gq.get('cycle') ?? 'monthly',
          module: gq.get('module') ?? undefined,
        }),
      );
    }
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        queryParams: { prompt: 'select_account' },
        redirectTo: `${window.location.origin}/`,
      },
    });
    if (error) toast.error('Erro no login com Google: ' + error.message);
  };

  const handleAuth = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);

    const qp = new URLSearchParams(window.location.search);
    const intentPlan = qp.get('plan');
    const intent = intentPlan
      ? { ts: Date.now(), plan: intentPlan, cycle: qp.get('cycle') ?? 'monthly', module: qp.get('module') ?? undefined }
      : null;
    if (intent) {
      sessionStorage.removeItem('sll_intent_used');
      localStorage.setItem('sll_checkout_intent', JSON.stringify(intent));
    }

    if (isLogin) {
      sessionStorage.setItem('sll_checking_store', '1');
      const { data: authData, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        sessionStorage.removeItem('sll_checking_store');
        try { sessionStorage.removeItem('sll_checking_store'); } catch {}
        toast.error('Erro ao fazer login: ' + error.message);
      } else {
        const uid = authData?.user?.id;
        let hasActiveStore = false;
        try {
          if (uid) {
            const userStores = await SLLDatabaseService.getStores(uid);
            const activeStores = (Array.isArray(userStores) ? userStores : []).filter(
              (s: any) => s && s.id && s.active !== false
            );
            hasActiveStore = activeStores.length > 0;
          }
        } catch {
          hasActiveStore = false;
        }
        if (!hasActiveStore) {
          localStorage.removeItem('sll_store_id');
          localStorage.removeItem('store_id');
          sessionStorage.removeItem('sll_checking_store');
          try { sessionStorage.removeItem('sll_checking_store'); } catch {}
          window.location.replace('/reativar-conta?motivo=loja_inativa');
          return;
        } else {
          sessionStorage.removeItem('sll_checking_store');
          try { sessionStorage.removeItem('sll_checking_store'); } catch {}
          persistCredentials(email, password, rememberMe);
        }
      }
    } else {
      if (password !== confirmPassword) {
        toast.error('As senhas não coincidem!');
        setLoading(false);
        return;
      }
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            nome_completo: nome,
            ...(intent ? { checkout_intent: intent } : {}),
          },
        },
      });
      if (error) {
        toast.error('Erro ao cadastrar: ' + error.message);
      } else {
        try { sessionStorage.removeItem('sll_checking_store'); } catch {}
          persistCredentials(email, password, rememberMe);
        toast.success('Conta criada com sucesso! Agora vamos configurar a sua loja.');
      }
    }
    setLoading(false);
  };

  return (
    <div
      className="min-h-screen w-full flex flex-col justify-between overflow-x-hidden relative bg-[color:var(--sll-bg)]"
      style={{
        backgroundImage: "url('/assets/bg-login.jpg')",
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }}
    >
      {/* Overlay escuro para dar destaque ao card */}
      <div className="absolute inset-0 bg-black/60 z-0" />

      {/* Área central com o card de login */}
      <main className="relative z-10 flex-1 w-full flex items-center justify-center px-4 py-8">
        <div className="bg-[color:var(--sll-surface)] px-8 pb-8 pt-6 rounded-2xl shadow-[0_8px_30px_rgb(0,0,0,0.18)] w-full max-w-md border border-[color:var(--sll-b-card-bd)]">
          <div className="flex flex-col items-center justify-center mb-2">
            <img
              loading="eager"
              decoding="async"
              src="/assets/sll-hub-logo-quadrado.png"
              alt="SLL Hub"
              className="mx-auto block h-32 w-32 object-contain"
            />
          </div>

          <h2 className="text-xl font-extrabold text-[color:var(--sll-b-tx-900)] mb-5">
            {isLogin ? 'Entrar' : 'Criar conta'}
          </h2>

          <form onSubmit={handleAuth} autoComplete={new URLSearchParams(window.location.search).get('switch') === '1' ? 'off' : 'on'} className="flex flex-col gap-4">
            {!isLogin && (
              <input
                type="text"
                name="name"
                autoComplete="name"
                placeholder="Nome completo"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                className="p-3.5 rounded-xl bg-[color:var(--sll-b-bg-100)] border border-transparent focus:bg-[color:var(--sll-b-input-bg)] focus:border-[color:var(--sll-b-brand)] focus:ring-2 focus:ring-[color:var(--sll-b-brand-soft)] outline-none transition-all text-[color:var(--sll-b-tx-700)] font-medium"
                required
              />
            )}

            <input
              id="sll-login-email"
              type="email"
              name="email"
              autoComplete="username"
              placeholder="E-mail"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="p-3.5 rounded-xl bg-[color:var(--sll-b-bg-100)] border border-transparent focus:bg-[color:var(--sll-b-input-bg)] focus:border-[color:var(--sll-b-brand)] focus:ring-2 focus:ring-[color:var(--sll-b-brand-soft)] outline-none transition-all text-[color:var(--sll-b-tx-700)] font-medium"
              required
            />

            <input
              id="sll-login-password"
              type="password"
              name="password"
              autoComplete={isLogin ? 'current-password' : 'new-password'}
              placeholder="Senha"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="p-3.5 rounded-xl bg-[color:var(--sll-b-bg-100)] border border-transparent focus:bg-[color:var(--sll-b-input-bg)] focus:border-[color:var(--sll-b-brand)] focus:ring-2 focus:ring-[color:var(--sll-b-brand-soft)] outline-none transition-all text-[color:var(--sll-b-tx-700)] font-medium"
              required
            />

            {!isLogin && (
              <input
                id="sll-login-confirm-password"
                type="password"
                name="confirm-password"
                autoComplete="new-password"
                placeholder="Confirmar Senha"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="p-3.5 rounded-xl bg-[color:var(--sll-b-bg-100)] border border-transparent focus:bg-[color:var(--sll-b-input-bg)] focus:border-[color:var(--sll-b-brand)] focus:ring-2 focus:ring-[color:var(--sll-b-brand-soft)] outline-none transition-all text-[color:var(--sll-b-tx-700)] font-medium"
                required
              />
            )}

                        {isLogin && (
              <div className="flex justify-end">
                <a href="/auth/reset-password" className="text-xs font-semibold text-[color:var(--sll-b-brand)] hover:underline">
                  Esqueci minha senha
                </a>
              </div>
            )}
            {!isLogin && (
              <p className="text-[11px] text-slate-500">
                Senha mínima de 6 caracteres. Ao criar conta, você concorda com os{' '}
                <a href="/termos" className="underline">Termos de Uso</a> e{' '}
                <a href="/privacidade" className="underline">Privacidade</a>.
              </p>
            )}
            {isLogin && (
              <label
                htmlFor="sll-remember-me"
                className="flex items-center gap-2.5 cursor-pointer select-none text-xs font-semibold text-[color:var(--sll-b-tx-600)] hover:text-[color:var(--sll-b-tx-900)] transition-colors"
              >
                <input
                  id="sll-remember-me"
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setRememberMe(next);
                    if (!next) persistCredentials('', '', false);
                  }}
                  className="h-4 w-4 rounded border-[color:var(--sll-b-bd-300)] accent-[color:var(--sll-b-brand)] cursor-pointer"
                />
                <span>Manter-me conectado e salvar dados de login</span>
              </label>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 mt-1 rounded-xl font-bold text-[color:var(--sll-on-primary)] bg-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand-hover)] transition-all shadow-md cursor-pointer disabled:opacity-60"
            >
              {loading ? 'Processando...' : isLogin ? 'Entrar' : 'Criar conta'}
            </button>
          </form>

          <div className="flex items-center my-6">
            <div className="flex-grow border-t border-[color:var(--sll-b-bd-200)]" />
            <span className="px-4 text-[color:var(--sll-b-tx-400)] text-xs font-bold uppercase tracking-wider">ou</span>
            <div className="flex-grow border-t border-[color:var(--sll-b-bd-200)]" />
          </div>

          <button
            onClick={handleGoogleLogin}
            type="button"
            className="w-full flex items-center justify-center gap-3 bg-[color:var(--sll-surface)] text-[color:var(--sll-b-tx-700)] py-3.5 px-4 rounded-xl font-bold border border-[color:var(--sll-b-bd-200)] hover:bg-[color:var(--sll-b-bg-hover)] transition-all mb-6 shadow-sm cursor-pointer"
          >
            <img
              loading="eager"
              decoding="async"
              src="https://www.svgrepo.com/show/475656/google-color.svg"
              alt="Google"
              className="w-5 h-5"
            />
            {isLogin ? 'Entrar com Google' : 'Cadastrar com Google'}
          </button>

          <div className="text-center">
            <button
              onClick={() => setIsLogin(!isLogin)}
              type="button"
              className="font-bold text-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand-hover)] hover:underline transition-all cursor-pointer"
            >
              {isLogin ? 'Criar conta' : 'Já tenho conta'}
            </button>
          </div>
        </div>
      </main>

      {/* Barra institucional fixa na base da página */}
      <div className="relative z-10 w-full mt-auto">
        <AppFooter />
      </div>
    </div>
  );
}

