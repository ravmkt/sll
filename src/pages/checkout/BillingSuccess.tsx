import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';

const sb: any = supabase;

const fmtDateBR = (iso?: string | null) => {
  if (!iso) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso.split('-').reverse().join('/');
  const dt = new Date(iso);
  return Number.isNaN(dt.getTime()) ? '' : dt.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
};

export default function BillingSuccess() {
  const [sp] = useSearchParams();
  const sub = sp.get('sub') || '';
  const deferredParam = sp.get('deferred') === '1';
  const firstParam = sp.get('first') || '';
  const [status, setStatus] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [deferredEnd, setDeferredEnd] = useState<string>(firstParam);
  const [hasAsaasSub, setHasAsaasSub] = useState(false);

  useEffect(() => {
    if (!sub) return;
    let alive = true;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const { data } = await sb
        .from('subscriptions')
        .select('status,dynamic_plan_id,trial_ends_at,current_period_end,asaas_subscription_id')
        .eq('id', sub)
        .maybeSingle();
      if (!alive) return;
      if (data) {
        setStatus(data.status);
        const scheduled = Boolean(data.asaas_subscription_id);
        setHasAsaasSub(scheduled);
        const endIso = data.trial_ends_at ?? data.current_period_end ?? '';
        if (endIso && (deferredParam || (data.status === 'trialing' && scheduled))) {
          setDeferredEnd((cur) => cur || endIso);
        }
        if (data.dynamic_plan_id && !name) {
          const { data: p } = await sb.from('dynamic_plans').select('plan_name').eq('id', data.dynamic_plan_id).maybeSingle();
          if (alive && p) setName(p.plan_name);
        }
        if (['active', 'lifetime'].includes(data.status)) return;
        if (deferredParam || (data.status === 'trialing' && scheduled)) return;
      }
      if (++tries < 20) timer = setTimeout(tick, 3000);
    };
    tick();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sub, deferredParam]);

  const isDeferred = deferredParam || (status === 'trialing' && hasAsaasSub);
  const done = status !== null && ['active', 'lifetime'].includes(status);
  const firstDateBR = fmtDateBR(deferredEnd || firstParam);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[color:var(--sll-surface-2)] p-6">
      <div className="w-full max-w-md space-y-4 rounded-2xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] p-8 text-center shadow-sm">
        {isDeferred || done ? (
          <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-500" />
        ) : (
          <Loader2 className="mx-auto h-12 w-12 animate-spin text-[color:var(--sll-b-brand)]" />
        )}
        <h1 className="text-2xl font-black text-[color:var(--sll-text)]">
          {isDeferred
            ? 'Assinatura agendada com sucesso!'
            : done
              ? 'Pagamento confirmado!'
              : 'Confirmando seu pagamento...'}
        </h1>
        <p className="text-sm text-[color:var(--sll-muted)]">
          {isDeferred
            ? `${name ? name + ' ' : 'Sua assinatura '}está confirmada. Seu teste grátis segue ativo sem perder dias e a 1ª cobrança será feita apenas${firstDateBR ? ` em ${firstDateBR}` : ' no fim do período de teste'}.`
            : done
              ? `${name ? name + ' ' : 'Sua assinatura '}já está ativa e os limites da sua loja foram atualizados.`
              : 'Isso leva alguns segundos. Se demorar, você pode sair desta tela: avisaremos por e-mail assim que confirmar.'}
        </p>
        <Link
          to="/dashboard"
          className="inline-block rounded-full bg-[color:var(--sll-b-brand)] px-6 py-3 text-sm font-bold text-white hover:bg-[color:var(--sll-b-brand-hover)]"
        >
          Ir para o painel
        </Link>
      </div>
    </div>
  );
}
