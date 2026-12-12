import { createPortal } from 'react-dom';
import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { showError } from '@/utils/toast';

const sb: any = supabase;

const SITUACOES = ['pago', 'pendente', 'parcial', 'cancelada', 'atrasada'];
const brl = (n: number | null) => (n == null ? '—' : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const brDate = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : '—');

interface Lan {
  id: string;
  external_id: string;
  pessoa_nome: string | null;
  pessoa_doc: string | null;
  data_emissao: string | null;
  data_vencimento: string | null;
  data_liquidacao: string | null;
  valor_documento: number | null;
  valor_pago: number | null;
  situacao: string | null;
  numero_documento: string | null;
  categoria: string | null;
  conta_financeira: string | null;
  historico: string | null;
}

export default function FinanceiroLancamentosPage({ tipo }: { tipo: 'pagar' | 'receber' }) {
  useEffect(() => {
    if (typeof document === 'undefined' || !document.body) return;
    const alvo =
      document.querySelector('table')?.parentElement ||
      document.querySelector('main') ||
      document.body;
    if (!alvo || document.getElementById('sll-contas-pagar-mount')) return;

    const host = document.createElement('div');
    host.id = 'sll-contas-pagar-mount';
    alvo.parentElement?.insertBefore(host, alvo);

    let desmontado = false;
    let rootInst: { render: (node: unknown) => void; unmount: () => void } | null = null;

    void import('react-dom/client').then((mod) => {
      if (desmontado) return;
      rootInst = mod.createRoot(host);
      rootInst.render(<BarraOperacaoContasAPagar />);
    });

    return () => {
      desmontado = true;
      if (rootInst) {
        try { rootInst.unmount(); } catch {}
      }
      try { host.remove(); } catch {}
    };
  }, []);
  const { storeId } = useLoja();
  const [lans, setLans] = useState<Lan[] | null>(null);
  const [situacao, setSituacao] = useState('');
  const [busca, setBusca] = useState('');
  const titulo = tipo === 'pagar' ? 'Contas a Pagar' : 'Contas a Receber';

  useEffect(() => {
    if (!storeId) return;
    let viveu = true;
    setLans(null);
    (async () => {
      const { data, error } = await sb
        .from('gestor_fin_lancamentos')
        .select('id, external_id, pessoa_nome, pessoa_doc, data_emissao, data_vencimento, data_liquidacao, valor_documento, valor_pago, situacao, numero_documento, categoria, conta_financeira, historico')
        .eq('store_id', storeId)
        .eq('tipo', tipo)
        .order('data_vencimento', { ascending: false, nullsFirst: false })
        .limit(2000);
      if (!viveu) return;
      if (error) { showError('Falha ao carregar lançamentos: ' + error.message); setLans([]); return; }
      setLans(data || []);
    })();
    return () => { viveu = false; };
  }, [storeId, tipo]);

  const situacoesReais = useMemo(() => {
    const s = new Set<string>();
    for (const l of lans ?? []) if (l.situacao) s.add(l.situacao);
    return Array.from(s).sort();
  }, [lans]);

  const filtrados = useMemo(() => {
    let out = lans ?? [];
    if (situacao) out = out.filter((l) => (l.situacao ?? '') === situacao);
    if (busca.trim()) {
      const q = busca.trim().toLowerCase();
      out = out.filter((l) => (l.pessoa_nome ?? '').toLowerCase().includes(q) || (l.numero_documento ?? '').toLowerCase().includes(q) || (l.categoria ?? '').toLowerCase().includes(q));
    }
    return out;
  }, [lans, situacao, busca]);

  const tot = useMemo(() => {
    const t = { aberto: 0, pago: 0, total: 0 };
    for (const l of filtrados) {
      t.total += l.valor_documento ?? 0;
      const st = (l.situacao ?? '').toLowerCase();
      if (st === 'pago' || st === 'cancelada') t.pago += l.valor_pago ?? l.valor_documento ?? 0;
      else t.aberto += l.valor_documento ?? 0;
    }
    return t;
  }, [filtrados]);
  return (
    <div className="space-y-5">
      <SllPageHeader title={titulo} subtitle="Lançamentos importados do Bling (Centro de Migração) e lançados manualmente." />

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
          <p className="text-xs text-slate-500">Em aberto</p>
          <p className="mt-1 text-xl font-bold text-slate-800 dark:text-white">{brl(tot.aberto)}</p>
        </div>
        <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
          <p className="text-xs text-slate-500">Liquidado/cancelado</p>
          <p className="mt-1 text-xl font-bold text-slate-800 dark:text-white">{brl(tot.pago)}</p>
        </div>
        <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
          <p className="text-xs text-slate-500">Total do filtro</p>
          <p className="mt-1 text-xl font-bold text-slate-800 dark:text-white">{brl(tot.total)}</p>
          <p className="text-xs text-slate-500">{filtrados.length.toLocaleString('pt-BR')} lançamento(s)</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar por nome, documento ou categoria..."
          className="w-72 rounded-lg border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-3 py-2 text-sm outline-none focus:border-[color:var(--sll-b-brand)]"
        />
        <select
          value={situacao}
          onChange={(e) => setSituacao(e.target.value)}
          className="rounded-lg border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-3 py-2 text-sm"
        >
          <option value="">Todas as situações</option>
          {(situacoesReais.length > 0 ? situacoesReais : SITUACOES).map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>

      <section className="overflow-hidden rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] shadow-sm">
        {lans === null ? (
          <div className="flex items-center justify-center gap-2 p-10 text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin" /> Carregando lançamentos...
          </div>
        ) : filtrados.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Nenhum lançamento {lans.length === 0 ? 'importado ainda. Use o Centro de Migração (Backup Completo do Bling) para importar os CSVs de contas.' : 'no filtro atual.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[color:var(--sll-b-card-bd)] text-left text-xs text-slate-500">
                  <th className="px-4 py-3">Vencimento</th>
                  <th className="px-4 py-3">{tipo === 'pagar' ? 'Fornecedor' : 'Cliente'}</th>
                  <th className="px-4 py-3">Documento</th>
                  <th className="px-4 py-3">Categoria</th>
                  <th className="px-4 py-3">Situação</th>
                  <th className="px-4 py-3 text-right">Valor</th>
                  <th className="px-4 py-3 text-right">{tipo === 'pagar' ? 'Pago' : 'Recebido'}</th>
                </tr>
              </thead>
              <tbody>
                {filtrados.map((l) => {
                  const st = (l.situacao ?? '').toLowerCase();
                  const ok = st === 'pago';
                  const ruim = st === 'cancelada' || st === 'atrasada';
                  return (
                    <tr key={l.id} className="border-b border-[color:var(--sll-b-card-bd)]/50 last:border-0 hover:bg-[color:var(--sll-b-brand-soft)]/30">
                      <td className="px-4 py-2.5 whitespace-nowrap">{brDate(l.data_vencimento)}</td>
                      <td className="max-w-56 truncate px-4 py-2.5">{l.pessoa_nome || '—'}</td>
                      <td className="px-4 py-2.5">{l.numero_documento || l.external_id.replace('bling-', '')}</td>
                      <td className="max-w-40 truncate px-4 py-2.5 text-slate-500">{l.categoria || '—'}</td>
                      <td className="px-4 py-2.5">
                        <span className={'rounded-full px-2 py-0.5 text-xs ' + (ok ? 'bg-emerald-100 text-emerald-700' : ruim ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700')}>
                          {l.situacao || '—'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-medium">{brl(l.valor_documento)}</td>
                      <td className="px-4 py-2.5 text-right text-slate-500">{brl(l.valor_pago)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

