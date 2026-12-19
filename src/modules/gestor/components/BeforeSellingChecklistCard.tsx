import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Circle, ArrowRight, Sparkles } from 'lucide-react';
import { supabase as sb } from '@/lib/supabase';

type CheckItem = {
  key: string;
  label: string;
  hint: string;
  to: string;
  done: boolean;
};

export function BeforeSellingChecklistCard({ storeId }: { storeId: string | null }) {
  const [items, setItems] = useState<CheckItem[] | null>(null);

  useEffect(() => {
    if (!storeId) { setItems(null); return; }
    let alive = true;

    const run = async () => {
      const [budgetsRes, nfCfgRes, nfMaxRes, chRes, catRes, stockRes] = await Promise.all([
        sb.from('gestor_fin_cost_budgets').select('id', { count: 'exact', head: true }).eq('store_id', storeId),
        sb.from('gestor_nf_settings').select('serie, next_number, mode').eq('store_id', storeId).order('serie', { ascending: true }).limit(1).maybeSingle(),
        sb.from('gestor_nf_notas').select('number').eq('store_id', storeId).order('number', { ascending: false }).limit(1).maybeSingle(),
        sb.from('gestor_channels').select('channel', { count: 'exact', head: true }).eq('store_id', storeId),
        sb.from('gestor_fin_categories').select('id', { count: 'exact', head: true }).eq('store_id', storeId),
        sb.from('product_variants').select('id', { count: 'exact', head: true }).eq('store_id', storeId).gt('stock', 0),
      ]);

      if (!alive) return;

      const nextNf = Number(nfCfgRes.data?.next_number ?? 0);
      const maxNf = Number(nfMaxRes.data?.number ?? 0);
      const nfMode = String((nfCfgRes.data as any)?.mode ?? 'manual');
      const nfIsProvider = nfMode === 'provedor';
      const nfOk = !!nfCfgRes.data && nfIsProvider && nextNf > maxNf && nextNf >= 1;

      setItems([
        {
          key: 'custos',
          label: 'Custos e premissas',
          hint: 'Cadastre custos fixos, variáveis e alíquota de imposto.',
          to: '/dashboard/modules/gestor/financeiro/custos-orcamento',
          done: (budgetsRes.count ?? 0) > 0,
        },
        {
          key: 'nf',
          label: 'Número de NF-e',
          hint: nfCfgRes.data ? (nfIsProvider ? `Próximo: #${nextNf} (maior emitida: #${maxNf})` : `Modo manual / XML · Próximo: #${nextNf} (maior: #${maxNf})`) : 'Configure série e próximo número.',
          to: '/dashboard/modules/gestor/configuracoes/notas-fiscais',
          done: nfOk,
        },
        {
          key: 'canais',
          label: 'Lojas e canais',
          hint: 'Ative PDV, loja online ou marketplaces.',
          to: '/dashboard/modules/gestor/configuracoes/canais',
          done: (chRes.count ?? 0) > 0,
        },
        {
          key: 'categorias',
          label: 'Categorias financeiras',
          hint: 'Defina categorias (fixo, variável ou imposto) para o DRE.',
          to: '/dashboard/modules/gestor/financeiro/custos-orcamento',
          done: (catRes.count ?? 0) > 0,
        },
        {
          key: 'saldos',
          label: 'Saldos de estoque',
          hint: 'Informe o saldo inicial de pelo menos 1 produto.',
          to: '/dashboard/modules/gestor/estoque',
          done: (stockRes.count ?? 0) > 0,
        },
      ]);
    };

    void run();
    return () => { alive = false; };
  }, [storeId]);

  if (!items) return null;
  const doneCount = items.filter((i) => i.done).length;
  if (doneCount === items.length) return null;
  const pct = Math.round((doneCount / items.length) * 100);

  return (
    <section className="mb-5 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-1)] p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[color:var(--sll-b-brand)]" />
          <h2 className="text-sm font-bold text-[color:var(--sll-text)]">Antes de vender</h2>
          <span className="rounded-full bg-[color:var(--sll-b-brand-soft)] px-2 py-0.5 text-[11px] font-bold text-[color:var(--sll-b-brand)]">
            {doneCount}/{items.length} concluídos
          </span>
        </div>
        <span className="text-xs font-semibold tabular-nums text-[color:var(--sll-text-muted)]">{pct}%</span>
      </div>
      <div className="mb-3 h-1.5 w-full overflow-hidden rounded-full bg-[color:var(--sll-b-card-bd)]">
        <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {items.map((it) => (
          <Link
            key={it.key}
            to={it.to}
            className={[
              'group flex flex-col justify-between rounded-xl border p-3 transition-colors',
              it.done
                ? 'border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-950/20'
                : 'border-[color:var(--sll-b-card-bd)] hover:border-[color:var(--sll-b-brand)]',
            ].join(' ')}
          >
            <div>
              <div className="mb-1 flex items-center gap-1.5">
                {it.done ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <Circle className="h-4 w-4 shrink-0 text-[color:var(--sll-text-muted)]" />
                )}
                <span className="text-xs font-bold text-[color:var(--sll-text)]">{it.label}</span>
              </div>
              <p className="text-[11px] leading-snug text-[color:var(--sll-text-muted)]">{it.hint}</p>
            </div>
            {!it.done && (
              <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[color:var(--sll-b-brand)] group-hover:underline">
                Configurar <ArrowRight className="h-3 w-3" />
              </span>
            )}
          </Link>
        ))}
      </div>
    </section>
  );
}