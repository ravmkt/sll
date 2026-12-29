import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Barcode, CheckCircle2, ExternalLink, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';

const sb: any = supabase;

type LegInfo = {
  leg_index: number;
  mode: string;
  billing_type: string;
  base_amount_cents: number;
  interest_cents: number;
  total_amount_cents: number;
  installment_count: number;
  installment_value_cents: number;
  card_last4: string | null;
  scheduled_for: string | null;
  due_date: string | null;
  status: string;
  bank_slip_url: string | null;
  invoice_url: string | null;
};

const brl = (c: number) => (Math.round(c) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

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
  const scheduledParam = sp.get('scheduled') === '1';
  const boletoParam = sp.get('boleto') === '1';
  const firstParam = sp.get('first') || '';
  const [status, setStatus] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [deferredEnd, setDeferredEnd] = useState<string>(firstParam);
  const [hasAsaasSub, setHasAsaasSub] = useState(false);
  const [legs, setLegs] = useState<LegInfo[]>([]);

  useEffect(() => {
    if (!sub) return;
    let alive = true;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const [{ data }, legRes] = await Promise.all([
        sb
          .from('subscriptions')
          .select('status,dynamic_plan_id,trial_ends_at,current_period_end,asaas_subscription_id')
          .eq('id', sub)
          .maybeSingle(),
        sb
          .from('subscription_payment_legs')
          .select('leg_index,mode,billing_type,base_amount_cents,interest_cents,total_amount_cents,installment_count,installment_value_cents,card_last4,scheduled_for,due_date,status,bank_slip_url,invoice_url')
          .eq('subscription_id', sub)
          .order('leg_index'),
      ]);
      if (!alive) return;
      const loadedLegs = (legRes?.data ?? []) as LegInfo[];
      if (loadedLegs.length) setLegs(loadedLegs);
      const hasLegSched = loadedLegs.some((l) => l.status === 'scheduled' || l.mode === 'scheduled_trial');
      const hasBoleto = boletoParam || loadedLegs.some((l) => l.billing_type === 'BOLETO');

      if (data) {
        setStatus(data.status);
        const scheduled = Boolean(data.asaas_subscription_id) || hasLegSched;
        setHasAsaasSub(scheduled);
        const endIso = data.trial_ends_at ?? data.current_period_end ?? '';
        if (endIso && (deferredParam || scheduledParam || (data.status === 'trialing' && scheduled))) {
          setDeferredEnd((cur) => cur || endIso);
        }
        if (data.dynamic_plan_id && !name) {
          const { data: p } = await sb.from('dynamic_plans').select('plan_name').eq('id', data.dynamic_plan_id).maybeSingle();
          if (alive && p) setName(p.plan_name);
        }
        if (['active', 'lifetime'].includes(data.status)) return;
        if (deferredParam || scheduledParam || hasBoleto || (data.status === 'trialing' && scheduled)) return;
      }
      if (++tries < 20) timer = setTimeout(tick, 3000);
    };
    void tick();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sub, deferredParam, scheduledParam, boletoParam]);

  const isBoleto = boletoParam || legs.some((l) => l.billing_type === 'BOLETO' && l.status === 'pending');
  const isDeferred = deferredParam || scheduledParam || (status === 'trialing' && hasAsaasSub);
  const done = status !== null && ['active', 'lifetime'].includes(status);
  const firstDateBR = fmtDateBR(deferredEnd || firstParam || legs[0]?.scheduled_for || legs[0]?.due_date);
  const slipUrl = legs.find((l) => l.bank_slip_url || l.invoice_url)?.bank_slip_url || legs.find((l) => l.invoice_url)?.invoice_url || null;

  return (
    <div className="flex min-h-screen items-center justify-center bg-[color:var(--sll-surface-2)] p-6">
      <div className="w-full max-w-md space-y-4 rounded-2xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] p-8 text-center shadow-sm">
        {isBoleto && !done ? (
          <Barcode className="mx-auto h-14 w-14 text-[color:var(--sll-b-brand)]" />
        ) : isDeferred || done ? (
          <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-500" />
        ) : (
          <Loader2 className="mx-auto h-12 w-12 animate-spin text-[color:var(--sll-b-brand)]" />
        )}
        <h1 className="text-2xl font-black text-[color:var(--sll-text)]">
          {isBoleto && !done
            ? 'Boleto emitido com sucesso!'
            : isDeferred
              ? 'Assinatura agendada com sucesso!'
              : done
                ? 'Pagamento confirmado!'
                : 'Confirmando seu pagamento...'}
        </h1>
        <p className="text-sm text-[color:var(--sll-muted)]">
          {isBoleto && !done
            ? `${name ? name + ' ' : 'Sua assinatura '}será ativada assim que o boleto${firstDateBR ? ` (venc. ${firstDateBR})` : ''} for compensado.${isDeferred ? ' Enquanto isso, seu teste grátis segue ativo normalmente.' : ''}`
            : isDeferred
              ? `${name ? name + ' ' : 'Sua assinatura '}está confirmada. Seu teste grátis segue ativo sem perder dias e a 1ª cobrança será feita apenas${firstDateBR ? ` em ${firstDateBR}` : ' no fim do período de teste'}.`
              : done
                ? `${name ? name + ' ' : 'Sua assinatura '}já está ativa e os limites da sua loja foram atualizados.`
                : 'Isso leva alguns segundos. Se demorar, você pode sair desta tela: avisaremos por e-mail assim que confirmar.'}
        </p>

        {legs.length > 0 && (
          <div className="space-y-1.5 rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface-2)] p-3 text-left text-xs text-[color:var(--sll-text)]">
            {legs.map((l) => (
              <div key={l.leg_index} className="flex items-center justify-between gap-2">
                <span>
                  {legs.length > 1 ? `Cartão ${l.leg_index}` : l.billing_type}
                  {l.card_last4 ? ` · **** ${l.card_last4}` : ''}
                </span>
                <strong>
                  {l.installment_count}x de {brl(l.installment_value_cents)}
                  {l.interest_cents > 0 ? ` (juros ${brl(l.interest_cents)})` : ''}
                </strong>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap justify-center gap-3 pt-1">
          {isBoleto && slipUrl && !done && (
            <a href={slipUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--sll-border)] px-5 py-3 text-sm font-bold text-[color:var(--sll-text)] hover:border-[color:var(--sll-b-brand)]">
              <ExternalLink size={14} /> Abrir Boleto
            </a>
          )}
          <Link to="/dashboard" className="inline-block rounded-full bg-[color:var(--sll-b-brand)] px-6 py-3 text-sm font-bold text-white hover:bg-[color:var(--sll-b-brand-hover)]">
            Ir para o painel
          </Link>
        </div>
      </div>
    </div>
  );
}
