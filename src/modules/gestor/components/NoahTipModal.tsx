import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Check, Download, Search, X } from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { cn } from '@/lib/utils';
import { BaseBadge } from './BaseBadge';
import type { NoahTip, NoahTipKind } from './DicaDoNoahCard';
import { exportTableCsv, exportTableExcel, type ExportScopeMeta } from '../services/relatoriosExport';

const KIND_META: Record<NoahTipKind, { label: string; pill: string; img: string }> = {
  oportunidade: { label: 'Oportunidade', pill: 'bg-emerald-600 text-white', img: '/assets/noah-a1.png' },
  atencao: { label: 'Atenção', pill: 'bg-amber-600 text-white', img: '/assets/noah-pergunta.png' },
  problema: { label: 'Problema', pill: 'bg-rose-600 text-white', img: '/assets/noah-a3.png' },
  conquista: { label: 'Conquista', pill: 'bg-[color:var(--sll-b-brand)] text-white', img: '/assets/noah-a2.png' },
};

const brl = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function NoahTipModal({
  tip,
  open,
  onOpenChange,
  onDismiss,
  scopeBase,
}: {
  tip: NoahTip | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDismiss: (tip: NoahTip, reason: 'done' | 'later') => void;
  scopeBase: Omit<ExportScopeMeta, 'tabela' | 'totalRegistros'>;
}) {
  const [search, setSearch] = useState('');

  const items = tip?.affectedItems ?? [];
  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.label.toLowerCase().includes(q) ||
        (it.meta || '').toLowerCase().includes(q) ||
        (it.value || '').toLowerCase().includes(q),
    );
  }, [items, search]);

  if (!tip) return null;
  const meta = KIND_META[tip.kind];

  const handleExportAffected = (fmt: 'csv' | 'xlsx') => {
    const rows = filteredItems.map((it) => ({
      Item: it.label,
      Detalhe: it.meta || '',
      Valor: it.value || '',
      Link: it.editHref || '',
    }));
    const scope: ExportScopeMeta = {
      ...scopeBase,
      tabela: `Dica #${tip.ruleNumber} - ${tip.title}`,
      totalRegistros: rows.length,
    };
    const file = `dica-noah-${tip.ruleNumber}`;
    if (fmt === 'csv') exportTableCsv(file, rows, scope);
    else exportTableExcel(file, `Dica_${tip.ruleNumber}`, rows, scope);
  };

  return (
    <SllModal
      open={open}
      onOpenChange={(v) => {
        if (!v) setSearch('');
        onOpenChange(v);
      }}
      title={`Dica do Noah #${tip.ruleNumber}`}
      size="lg"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onDismiss(tip, 'done');
                onOpenChange(false);
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300"
            >
              <Check size={14} /> Já fiz
            </button>
            <button
              type="button"
              onClick={() => {
                onDismiss(tip, 'later');
                onOpenChange(false);
              }}
              className={sllBtnGhost}
            >
              <X size={14} /> Não agora
            </button>
          </div>

          <div className="flex items-center gap-2">
            {tip.fixRoute ? (
              <Link
                to={tip.fixRoute}
                onClick={() => onOpenChange(false)}
                className={sllBtnPrimary}
              >
                {tip.fixLabel || 'Ir corrigir agora'} <ArrowUpRight size={14} />
              </Link>
            ) : tip.onAction ? (
              <button
                type="button"
                onClick={() => {
                  tip.onAction?.();
                  onOpenChange(false);
                }}
                className={sllBtnPrimary}
              >
                {tip.ctaLabel || 'Abrir relatório'} <ArrowUpRight size={14} />
              </button>
            ) : (
              <button type="button" onClick={() => onOpenChange(false)} className={sllBtnPrimary}>
                Entendi
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        {/* Cabeçalho com mascote */}
        <div className="flex items-start gap-3 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-1)]/60 p-3.5">
          <img src={meta.img} alt="Noah" className="h-14 w-14 shrink-0 object-contain drop-shadow-sm" />
          <div className="min-w-0 flex-1">
            <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold uppercase', meta.pill)}>
              {meta.label}
            </span>
            <h3 className="mt-1.5 text-sm font-black text-[color:var(--sll-text)]">{tip.title}</h3>
            <p className="mt-1 text-[color:var(--sll-text-muted)]">{tip.summary}</p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <BaseBadge
                source={tip.baseLabel}
                n={tip.n}
                coveragePct={tip.coveragePct}
                includeLegacy={tip.includeLegacy}
                suspectData={tip.suspectData}
                suspectReason={tip.suspectReason}
                tone={tip.includeLegacy || tip.suspectData ? 'warn' : 'neutral'}
              />
              {tip.metrics?.map((m) => (
                <span
                  key={m}
                  className="rounded-md border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-2 py-0.5 text-[10px] font-bold text-[color:var(--sll-text)]"
                >
                  {m}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Por que importa */}
        <div className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-3">
          <p className="text-[11px] font-extrabold uppercase text-[color:var(--sll-text-muted)]">
            Por que isso importa
          </p>
          <p className="mt-1 text-[color:var(--sll-text)]">
            {tip.whyItMatters ||
              (!tip.suppressImpact && tip.impactMonthly > 0
                ? `Impacto estimado de aproximadamente ${brl(tip.impactMonthly)}/mês no resultado da loja.`
                : 'Melhora a confiabilidade das análises e decisões do dia a dia.')}
          </p>
          {tip.plainExplanation && (
            <p className="mt-1.5 text-[11px] text-[color:var(--sll-text-muted)]">
              <strong>Como o Noah chegou nisso:</strong> {tip.plainExplanation}
            </p>
          )}
        </div>

        {/* Como corrigir passo a passo */}
        {tip.steps && tip.steps.length > 0 && (
          <div className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-3">
            <p className="text-[11px] font-extrabold uppercase text-[color:var(--sll-text-muted)]">
              Como resolver passo a passo
            </p>
            <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-[color:var(--sll-text)]">
              {tip.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </div>
        )}

        {/* Itens afetados */}
        {items.length > 0 && (
          <div className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-extrabold uppercase text-[color:var(--sll-text-muted)]">
                  Itens afetados ({filteredItems.length})
                </p>
                {tip.affectedCapNote && (
                  <p className="text-[10px] text-amber-700 dark:text-amber-300">{tip.affectedCapNote}</p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="relative">
                  <Search size={12} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[color:var(--sll-text-muted)]" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar item..."
                    className={sllFieldCls + ' !w-36 !py-1 !pl-7 !text-[11px]'}
                  />
                </div>
                <button type="button" onClick={() => handleExportAffected('csv')} className={sllBtnGhost + ' !px-2 !py-1 !text-[11px]'}>
                  <Download size={12} /> CSV
                </button>
                <button type="button" onClick={() => handleExportAffected('xlsx')} className={sllBtnGhost + ' !px-2 !py-1 !text-[11px]'}>
                  <Download size={12} /> Excel
                </button>
              </div>
            </div>

            <div className="max-h-52 overflow-auto">
              <table className="w-full text-xs">
                <tbody className="divide-y divide-[color:var(--sll-b-card-bd)]/60">
                  {filteredItems.map((it) => (
                    <tr key={it.id}>
                      <td className="py-1.5 pr-2">
                        <p className="font-semibold text-[color:var(--sll-text)]">{it.label}</p>
                        {it.meta && <p className="text-[10px] text-[color:var(--sll-text-muted)]">{it.meta}</p>}
                      </td>
                      <td className="py-1.5 pr-2 text-right font-bold tabular-nums text-[color:var(--sll-text)]">
                        {it.value || ''}
                      </td>
                      <td className="py-1.5 text-right">
                        {it.editHref ? (
                          <Link
                            to={it.editHref}
                            onClick={() => onOpenChange(false)}
                            className="inline-flex items-center gap-0.5 font-bold text-[color:var(--sll-b-brand)] hover:underline"
                          >
                            {it.editLabel || 'Editar'} <ArrowUpRight size={11} />
                          </Link>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </SllModal>
  );
}
