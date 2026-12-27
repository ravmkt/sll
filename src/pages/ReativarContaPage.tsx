import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Check, Play, Radio, RefreshCw, RotateCcw, Shirt, ShoppingCart, Sparkles } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useLoja } from '@/contexts/LojaContext';
import { brl } from '@/components/planos/planosShared';
import { toast } from 'sonner';

const sb: any = supabase;

type MasterPlan = {
  id: string;
  plan_name: string;
  plan_tier: string | null;
  module_slug: string | null;
  price_monthly_cents: number;
  price_annual_cents?: number | null;
  trial_days?: number | null;
};

type LastSub = {
  dynamic_plan_id: string | null;
  billing_cycle: string | null;
  module_key: string | null;
};

type BlockFlags = {
  showGuardado: boolean;
  showOutrosProdutos: boolean;
  showAjuda: boolean;
  showTryOn: boolean;
};

const PLAN_COPY: Record<string, { para: string; itens: string[] }> = {
  starter: {
    para: 'Para lojas começando a organizar a operação.',
    itens: ['Pedidos, produtos e estoque', 'Financeiro e DRE em linguagem simples', 'Cotação de frete com várias transportadoras'],
  },
  pro: {
    para: 'Para lojas em crescimento, com mais fôlego de uso no dia a dia.',
    itens: ['Tudo do Starter, com limites maiores', 'Mais pedidos e emissões por mês', 'Suporte prioritário'],
  },
  scale: {
    para: 'Para operações maiores, com volume alto de pedidos.',
    itens: ['Tudo do Pro, com os maiores limites', 'Ideal para quem vende em vários canais', 'Atendimento dedicado'],
  },
};

export default function ReativarContaPage() {
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const { accountStatus, inactiveStore, loadError, refreshStore } = useLoja() as any;

  const [cycle, setCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [plans, setPlans] = useState<MasterPlan[]>([]);
  const [lastSub, setLastSub] = useState<LastSub | null>(null);
  const [flags, setFlags] = useState<BlockFlags>({
    showGuardado: true,
    showOutrosProdutos: true,
    showAjuda: true,
    showTryOn: false,
  });
  const [loading, setLoading] = useState(true);
  const [timedOut, setTimedOut] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<MasterPlan | null>(null);
  const [interested, setInterested] = useState<Record<string, boolean>>({});
  const [confirming, setConfirming] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    setTimedOut(false);
    const timer = window.setTimeout(() => {
      setTimedOut(true);
      setLoading(false);
    }, 10000);

    try {
      const [plansRes, cfgRes] = await Promise.all([
        sb
          .from('dynamic_plans')
          .select('id, plan_name, plan_tier, module_slug, price_monthly_cents, price_annual_cents, trial_days')
          .eq('is_active', true)
          .eq('module_slug', 'gestor')
          .gt('price_monthly_cents', 0)
          .order('price_monthly_cents', { ascending: true }),
        sb
          .from('hub_settings')
          .select('key, value')
          .in('key', ['reactivate_blocks', 'tryon_enabled'])
          .limit(10),
      ]);

      const dpList: MasterPlan[] = Array.isArray(plansRes?.data) ? plansRes.data : [];
      setPlans(dpList);

      const nextFlags: BlockFlags = { showGuardado: true, showOutrosProdutos: true, showAjuda: true, showTryOn: false };
      if (Array.isArray(cfgRes?.data)) {
        for (const row of cfgRes.data) {
          if (row?.key === 'tryon_enabled') nextFlags.showTryOn = Boolean(row?.value?.enabled ?? row?.value === true);
          if (row?.key === 'reactivate_blocks' && row?.value && typeof row.value === 'object') {
            if (typeof row.value.guardado === 'boolean') nextFlags.showGuardado = row.value.guardado;
            if (typeof row.value.outros_produtos === 'boolean') nextFlags.showOutrosProdutos = row.value.outros_produtos;
            if (typeof row.value.ajuda === 'boolean') nextFlags.showAjuda = row.value.ajuda;
          }
        }
      }
      setFlags(nextFlags);

      if (inactiveStore?.id) {
        const { data: sub } = await sb
          .from('subscriptions')
          .select('dynamic_plan_id, billing_cycle, module_key')
          .eq('store_id', inactiveStore.id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        setLastSub(sub || null);
      } else {
        setLastSub(null);
      }
    } catch {
      setPlans([]);
    } finally {
      window.clearTimeout(timer);
      setLoading(false);
    }
  };

  useEffect(() => {
    try { sessionStorage.removeItem('sll_checking_store'); } catch {}
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inactiveStore?.id, accountStatus]);

  const isReturning = accountStatus === 'inactive_store' || Boolean(inactiveStore);
  const storeName = inactiveStore?.name || (user?.user_metadata?.store_name as string) || 'sua loja';
  const initials =
    storeName
      .split(/s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s: string) => s[0]?.toUpperCase() || '')
      .join('') || 'UA';

  const extraProducts = useMemo(() => {
    const list = [
      {
        id: 'vidlytics',
        name: 'Vidlytics',
        desc: 'Vídeos interativos na sua loja para mostrar o produto em uso e vender mais.',
        bg: 'bg-[#e8f2fb] text-[#075fa8]',
        Icon: Play,
      },
      {
        id: 'streamsell',
        name: 'Stream Sell',
        desc: 'Vendas ao vivo: apresente os produtos em live e receba pedidos na hora.',
        bg: 'bg-[#fdeee2] text-[#ea580c]',
        Icon: Radio,
      },
    ];
    if (flags.showTryOn) {
      list.push({
        id: 'tryon',
        name: 'Try-On',
        desc: 'Provador virtual para o cliente experimentar antes de comprar e trocar menos.',
        bg: 'bg-[#e6f6ef] text-[#12805c]',
        Icon: Shirt,
      });
    }
    return list;
  }, [flags.showTryOn]);

  const annualCents = (p: MasterPlan) =>
    p.price_annual_cents && p.price_annual_cents > 0 ? p.price_annual_cents : p.price_monthly_cents * 10;

  const currentCents = (p: MasterPlan) => (cycle === 'yearly' ? annualCents(p) : p.price_monthly_cents);

  const handleConfirmModal = async () => {
    if (!selectedPlan) return;
    setConfirming(true);
    try {
      if (isReturning && inactiveStore?.id) {
        const { error } = await sb.from('stores').update({ active: true }).eq('id', inactiveStore.id);
        if (!error) {
          await refreshStore();
          toast.success(`Bem-vindo de volta! ${storeName} está ativa novamente.`);
          navigate('/dashboard', { replace: true });
          return;
        }
      }
      const qs = new URLSearchParams({
        plan: selectedPlan.id,
        cycle,
        module: 'gestor',
        ...(isReturning && inactiveStore?.id ? { reactivate: String(inactiveStore.id) } : {}),
      });
      navigate(`/dashboard/checkout?${qs.toString()}`);
    } finally {
      setConfirming(false);
    }
  };

  return (
    <div
      className="min-h-screen text-[#0f2233]"
      style={{
        background:
          'radial-gradient(720px 420px at 88% -80px, rgba(249,115,22,.16), transparent 60%), radial-gradient(820px 520px at -10% 0, rgba(11,132,230,.18), transparent 60%), #eef5fb',
      }}
    >
      <header className="mx-auto flex max-w-[1120px] flex-wrap items-center justify-between gap-4 px-5 pt-6 pb-2">
        <Link to="/" className="flex items-center gap-2.5 text-xl font-extrabold">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#0b84e6] to-[#075fa8] text-white shadow-[0_8px_18px_rgba(11,132,230,.35)]">
            <ShoppingCart className="h-5 w-5" />
          </span>
          <span><span className="text-[#0b84e6]">SLL</span><span className="text-[#f97316]">hub</span></span>
        </Link>
        <div className="flex items-center gap-3 text-sm text-[#5b7183]">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-[#f97316] to-[#ffb25e] text-xs font-bold text-white">
            {initials}
          </span>
          {user?.email && <span className="hidden sm:inline">{user.email}</span>}
          <button
            type="button"
            onClick={() => { void signOut(); navigate('/auth', { replace: true }); }}
            className="font-semibold text-[#075fa8] hover:underline cursor-pointer"
          >
            Sair da conta
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[1120px] space-y-11 px-5 py-6">
        <section className={`grid grid-cols-1 gap-6 ${flags.showGuardado && isReturning ? 'lg:grid-cols-[1.25fr_.9fr]' : ''}`}>
          <div className="space-y-4 py-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#dce9f3] bg-white px-3.5 py-1.5 text-xs font-bold text-[#075fa8]">
              <span className="h-2 w-2 rounded-full bg-[#12805c]" />
              {isReturning ? 'Sua loja está guardada aqui' : 'Ainda não há loja neste login'}
            </span>
            <h1 className="text-3xl font-extrabold tracking-tight sm:text-5xl leading-[1.12]">
              {isReturning ? (
                <>Olá, <span className="text-[#0b84e6]">{storeName}</span>!<br />Que bom te ver <span className="text-[#ea580c]">de volta</span>.</>
              ) : (
                <>Olá! Que bom te ver <span className="text-[#ea580c]">por aqui</span>.</>
              )}
            </h1>
            <p className="max-w-xl text-base leading-relaxed text-[#5b7183]">
              {isReturning
                ? 'Sentimos sua falta. Sua conta do Gestor está pausada, mas nada foi apagado: reative seu plano e continue exatamente de onde parou, sem cadastrar tudo de novo.'
                : 'Este login ainda não tem uma loja ativa no SLL Hub. Escolha um plano do Gestor abaixo para criar a sua e começar a organizar as vendas hoje mesmo.'}
            </p>
            <div className="flex flex-wrap gap-2 pt-1 text-sm font-semibold">
              <span className="inline-flex items-center gap-2 rounded-full border border-[#dce9f3] bg-white px-3.5 py-2">
                <b className="flex h-5 w-5 items-center justify-center rounded-full bg-[#0b84e6] text-xs text-white">1</b> Escolha o plano
              </span>
              <span className="inline-flex items-center gap-2 rounded-full border border-[#dce9f3] bg-white px-3.5 py-2">
                <b className="flex h-5 w-5 items-center justify-center rounded-full bg-[#0b84e6] text-xs text-white">2</b> Confirme o pagamento
              </span>
              <span className="inline-flex items-center gap-2 rounded-full border border-[#dce9f3] bg-white px-3.5 py-2">
                <b className="flex h-5 w-5 items-center justify-center rounded-full bg-[#0b84e6] text-xs text-white">3</b> Volte a vender
              </span>
            </div>
          </div>

          {flags.showGuardado && isReturning && (
            <aside className="rounded-[22px] border border-[#dce9f3] bg-white p-6 shadow-[0_18px_45px_rgba(11,72,120,.13)] space-y-4">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#f97316] to-[#ffb25e] font-bold text-white">
                  {initials}
                </span>
                <div>
                  <h2 className="text-base font-bold">{storeName}</h2>
                  <p className="text-xs text-[#5b7183]">Loja pausada · dados preservados</p>
                </div>
              </div>
              <ul className="space-y-2.5 text-sm">
                {['Produtos e estoque cadastrados', 'Histórico de pedidos e clientes', 'Configurações da loja e do frete', 'Integrações já conectadas'].map((item) => (
                  <li key={item} className="flex items-center gap-2.5">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#e6f6ef] text-[#12805c]">
                      <Check className="h-3.5 w-3.5" />
                    </span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <p className="rounded-xl bg-[#e6f6ef] px-3.5 py-2.5 text-xs font-semibold text-[#0b5c40]">
                Ao reativar, tudo isso volta a funcionar na hora — do jeitinho que você deixou.
              </p>
            </aside>
          )}
        </section>

        {(loadError || timedOut) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#dce9f3] bg-white p-4 text-sm">
            <span className="font-semibold text-[#0f2233]">{loadError || 'A consulta demorou mais que o esperado.'}</span>
            <button
              type="button"
              onClick={() => { void refreshStore(); void loadAll(); }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0b84e6] px-4 py-2 text-xs font-bold text-white cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Tentar de novo
            </button>
          </div>
        )}

        <section className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-extrabold">
                {isReturning ? 'Reative no plano que você já tinha' : 'Escolha seu plano para começar'}
              </h2>
              <p className="mt-1 max-w-2xl text-sm text-[#5b7183]">
                {isReturning
                  ? 'Destacamos o plano que você assinava antes. Se a loja cresceu (ou diminuiu) nesse tempo, é só escolher outro — você pode trocar quando quiser.'
                  : 'Todos os planos têm tudo do Gestor liberado. Escolha pelo tamanho da sua operação e troque quando quiser.'}
              </p>
            </div>
            <div className="inline-flex rounded-full border border-[#dce9f3] bg-white p-1">
              <button
                type="button"
                onClick={() => setCycle('monthly')}
                className={`rounded-full px-4 py-2 text-sm font-bold cursor-pointer ${cycle === 'monthly' ? 'bg-[#0b84e6] text-white' : 'text-[#5b7183]'}`}
              >
                Mensal
              </button>
              <button
                type="button"
                onClick={() => setCycle('yearly')}
                className={`rounded-full px-4 py-2 text-sm font-bold cursor-pointer ${cycle === 'yearly' ? 'bg-[#0b84e6] text-white' : 'text-[#5b7183]'}`}
              >
                Anual <span className="text-xs opacity-90">2 meses grátis</span>
              </button>
            </div>
          </div>

          {loading ? (
            <div className="flex min-h-[200px] items-center justify-center gap-2 text-sm text-[#5b7183]">
              <RefreshCw className="h-4 w-4 animate-spin" /> Carregando planos do Master...
            </div>
          ) : plans.length > 0 ? (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              {plans.map((p) => {
                const isPrev = isReturning && lastSub?.dynamic_plan_id === p.id;
                const tierKey = (p.plan_tier || p.plan_name || '').toLowerCase();
                const copy =
                  (tierKey.includes('scale') && PLAN_COPY.scale) ||
                  (tierKey.includes('pro') && PLAN_COPY.pro) ||
                  PLAN_COPY.starter;
                const annual = annualCents(p);
                const subLine =
                  cycle === 'yearly'
                    ? `equivale a ${brl(Math.round(annual / 12))}/mês · 2 meses grátis`
                    : `no anual: ${brl(annual)}/ano (2 meses grátis)`;

                return (
                  <article
                    key={p.id}
                    className={`relative flex flex-col rounded-[22px] border-2 bg-white p-6 ${
                      isPrev
                        ? 'border-[#f97316] shadow-[0_22px_50px_rgba(249,115,22,.22)]'
                        : 'border-[#dce9f3]'
                    }`}
                  >
                    {isPrev && (
                      <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-gradient-to-r from-[#f97316] to-[#ea580c] px-4 py-1 text-xs font-extrabold text-white shadow-[0_8px_18px_rgba(249,115,22,.4)]">
                        ★ Seu plano anterior — recomendamos
                      </span>
                    )}
                    <h3 className="text-lg font-extrabold">{p.plan_name}</h3>
                    <p className="mt-1.5 min-h-[2.75rem] text-sm text-[#5b7183]">{copy.para}</p>
                    <div className="mt-4 flex items-baseline gap-1">
                      <span className={`text-4xl font-extrabold ${isPrev ? 'text-[#ea580c]' : 'text-[#075fa8]'}`}>
                        {brl(currentCents(p))}
                      </span>
                      <span className="text-sm font-semibold text-[#5b7183]">/{cycle === 'yearly' ? 'ano' : 'mês'}</span>
                    </div>
                    <p className="mt-1 text-xs font-bold text-[#12805c]">{subLine}</p>
                    {p.trial_days && p.trial_days > 0 ? (
                      <p className="mt-0.5 text-xs font-semibold text-[#5b7183]">{p.trial_days} dias de teste</p>
                    ) : null}
                    <ul className="my-5 space-y-2.5 border-t border-[#dce9f3] pt-4 text-sm">
                      {copy.itens.map((item) => (
                        <li key={item} className="flex items-center gap-2.5">
                          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#e6f6ef] text-[#12805c]">
                            <Check className="h-3.5 w-3.5" />
                          </span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      onClick={() => setSelectedPlan(p)}
                      className={`mt-auto w-full rounded-[14px] px-4 py-3.5 text-sm font-extrabold cursor-pointer ${
                        isPrev
                          ? 'bg-gradient-to-r from-[#f97316] to-[#ea580c] text-white shadow-[0_12px_26px_rgba(249,115,22,.38)]'
                          : 'bg-[#e8f2fb] text-[#075fa8] hover:bg-[#d8ebfa]'
                      }`}
                    >
                      {isPrev ? 'Reativar neste plano →' : isReturning ? 'Voltar neste plano →' : 'Assinar este plano →'}
                    </button>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="rounded-2xl border border-[#dce9f3] bg-white p-6 text-center space-y-3">
              <p className="text-sm font-bold">Não foi possível carregar os planos agora.</p>
              <button
                type="button"
                onClick={() => void loadAll()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0b84e6] px-4 py-2 text-xs font-bold text-white cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Tentar de novo
              </button>
            </div>
          )}

          <div className="flex items-center gap-3 rounded-2xl bg-[#0f2c44] px-5 py-4 text-sm text-[#dceefc]">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/15 text-[#7ee2b8]">
              <Sparkles className="h-3.5 w-3.5" />
            </span>
            <p><strong className="text-white">Tudo do Gestor liberado desde o Starter</strong> — pedidos, produtos, financeiro, cotação de frete e PDV. Os planos mudam só o limite de uso, não as funções.</p>
          </div>
        </section>

        {flags.showOutrosProdutos && (
          <section className="space-y-4">
            <div>
              <h2 className="text-2xl font-extrabold">Aproveite a volta e conheça também</h2>
              <p className="text-sm text-[#5b7183]">Outros produtos do SLL Hub que você pode ativar junto com o Gestor, quando fizer sentido para a sua loja.</p>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {extraProducts.map((ext) => {
                const Icon = ext.Icon;
                const active = Boolean(interested[ext.id]);
                return (
                  <article key={ext.id} className="flex flex-col rounded-[20px] border border-[#dce9f3] bg-white p-5">
                    <span className={`mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl ${ext.bg}`}>
                      <Icon className="h-5 w-5" />
                    </span>
                    <h3 className="text-base font-extrabold">{ext.name}</h3>
                    <p className="mt-1.5 text-sm text-[#5b7183]">{ext.desc}</p>
                    <div className="mt-auto flex items-center justify-between gap-2 pt-4">
                      <span className="rounded-full border border-[#dce9f3] bg-[#eef5fb] px-3 py-1 text-xs font-bold text-[#5b7183]">
                        Ativação pelo Master
                      </span>
                      <button
                        type="button"
                        onClick={() => setInterested((prev) => ({ ...prev, [ext.id]: !prev[ext.id] }))}
                        className={`rounded-xl border-2 px-3.5 py-2 text-xs font-extrabold cursor-pointer ${
                          active ? 'border-[#12805c] bg-[#12805c] text-white' : 'border-[#0b84e6] text-[#075fa8]'
                        }`}
                      >
                        {active ? '✓ Quero conhecer' : 'Quero conhecer'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {flags.showAjuda && (
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-[20px] border border-[#dce9f3] bg-white p-6">
            <div>
              <h2 className="text-lg font-extrabold">Não era você? Ou ficou alguma dúvida?</h2>
              <p className="text-sm text-[#5b7183]">Se este e-mail não é o da sua loja, troque de conta. Se precisar de ajuda para voltar, a gente te acompanha.</p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Link to="/dashboard/suporte" className="rounded-[13px] bg-[#0b84e6] px-5 py-3 text-sm font-extrabold text-white">
                Falar com o suporte
              </Link>
              <button
                type="button"
                onClick={() => { void signOut(); navigate('/auth', { replace: true }); }}
                className="rounded-[13px] border-2 border-[#dce9f3] bg-white px-5 py-3 text-sm font-bold cursor-pointer"
              >
                Entrar com outro e-mail
              </button>
            </div>
          </section>
        )}

        <footer className="flex flex-wrap items-center justify-between gap-3 pt-4 pb-12 text-xs text-[#5b7183]">
          <span>SLL Hub · Gestor</span>
          <div className="flex flex-wrap gap-4">
            <Link to="/termos" className="hover:underline">Termos de uso</Link>
            <Link to="/privacidade" className="hover:underline">Privacidade</Link>
            <span>Cancelar quando quiser, sem multa</span>
          </div>
        </footer>
      </main>

      {selectedPlan && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-[#092034]/60 p-4">
          <div className="w-full max-w-md rounded-3xl bg-white p-7 shadow-xl space-y-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#e6f6ef] text-[#12805c]">
              <RotateCcw className="h-6 w-6" />
            </div>
            <h2 className="text-2xl font-extrabold">{isReturning ? 'Bem-vindo de volta!' : 'Vamos criar sua loja?'}</h2>
            <p className="text-sm text-[#5b7183]">
              {isReturning
                ? `Você vai reativar ${storeName} no ${selectedPlan.plan_name} e manter seus dados preservados.`
                : `Você vai assinar o ${selectedPlan.plan_name} e criar sua loja no Gestor.`}
            </p>
            <div className="space-y-2 rounded-2xl border border-[#dce9f3] bg-[#eef5fb] p-4 text-sm">
              <div className="flex justify-between"><span>Plano</span><strong>{selectedPlan.plan_name}</strong></div>
              <div className="flex justify-between"><span>Cobrança</span><span>{cycle === 'yearly' ? 'Anual (2 meses grátis)' : 'Mensal'}</span></div>
              <div className="flex justify-between border-t border-[#dce9f3] pt-2 text-base font-extrabold">
                <span>Total</span><span>{brl(currentCents(selectedPlan))}/{cycle === 'yearly' ? 'ano' : 'mês'}</span>
              </div>
            </div>
            <button
              type="button"
              disabled={confirming}
              onClick={() => void handleConfirmModal()}
              className="w-full rounded-xl bg-gradient-to-r from-[#f97316] to-[#ea580c] py-3.5 text-sm font-extrabold text-white cursor-pointer disabled:opacity-60"
            >
              {confirming ? 'Confirmando...' : 'Confirmar e ir para o pagamento'}
            </button>
            <button
              type="button"
              onClick={() => setSelectedPlan(null)}
              className="w-full py-2 text-sm font-bold text-[#5b7183] cursor-pointer"
            >
              Voltar e ver os outros planos
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
