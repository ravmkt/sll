import { useState } from 'react';
import { CheckCircle2, FileText, Printer, AlertTriangle } from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';

export interface PdfPreviewSection {
  label: string;
  detail: string;
}

export function PdfExportPreviewModal({
  open,
  onOpenChange,
  storeName,
  tabLabel,
  periodLabel,
  filters,
  includeLegacy,
  ordersCount,
  tipsCount,
  hasSuspectData,
  sections,
  onConfirm,
  generating,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  storeName: string;
  tabLabel: string;
  periodLabel: string;
  filters: string[];
  includeLegacy: boolean;
  ordersCount: number;
  tipsCount: number;
  hasSuspectData: boolean;
  sections: PdfPreviewSection[];
  onConfirm: (opts: { includeTables: boolean; includeCharts: boolean; includeTips: boolean }) => void;
  generating?: boolean;
}) {
  const [includeTables, setIncludeTables] = useState(true);
  const [includeCharts, setIncludeCharts] = useState(true);
  const [includeTips, setIncludeTips] = useState(true);

  return (
    <SllModal
      open={open}
      onOpenChange={onOpenChange}
      title={`Prévia do PDF — ${tabLabel}`}
      size="md"
      footer={
        <div className="flex w-full items-center justify-end gap-2">
          <button type="button" onClick={() => onOpenChange(false)} className={sllBtnGhost}>
            Cancelar
          </button>
          <button
            type="button"
            disabled={generating}
            onClick={() => onConfirm({ includeTables, includeCharts, includeTips })}
            className={sllBtnPrimary}
          >
            <Printer size={14} />
            {generating ? 'Gerando PDF...' : 'Gerar e baixar PDF'}
          </button>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        <div className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-1)]/60 p-3.5 space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[color:var(--sll-text-muted)]">
            <FileText size={13} className="text-[color:var(--sll-b-brand)]" />
            <span>Escopo declarado deste PDF</span>
          </div>
          <p className="text-[color:var(--sll-text)]"><strong>Loja:</strong> {storeName || 'Loja atual'}</p>
          <p className="text-[color:var(--sll-text)]"><strong>Aba:</strong> {tabLabel}</p>
          <p className="text-[color:var(--sll-text)]"><strong>Período:</strong> {periodLabel}</p>
          <p className="text-[color:var(--sll-text)]">
            <strong>Base:</strong> {includeLegacy ? 'COM histórico migrado (Bling/Legado)' : 'SEM histórico migrado (somente nativo)'} · <strong>n = {ordersCount.toLocaleString('pt-BR')}</strong> pedido(s)
          </p>
          <p className="text-[color:var(--sll-text)]">
            <strong>Filtros ativos:</strong> {filters.length > 0 ? filters.join(' | ') : 'Nenhum filtro extra'}
          </p>
        </div>

        {hasSuspectData && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-300/70 bg-rose-50 px-3 py-2 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-200">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" />
            <p>
              Esta aba contém registros sinalizados como <strong>dado suspeito / base migrada não conferida</strong>. O selo será exibido no PDF e impactos &ldquo;/mês&rdquo; afetados serão omitidos.
            </p>
          </div>
        )}

        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wide text-[color:var(--sll-text-muted)]">
            O que entra no arquivo
          </p>
          <ul className="space-y-1.5 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-3">
            <li className="flex items-start gap-2 text-[color:var(--sll-text)]">
              <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-600" />
              <span>Cabeçalho institucional, período, filtros e selo de base (n={ordersCount})</span>
            </li>
            {sections.map((sec) => (
              <li key={sec.label} className="flex items-start gap-2 text-[color:var(--sll-text)]">
                <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-600" />
                <span><strong>{sec.label}:</strong> {sec.detail}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-2 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-3">
          <label className="flex cursor-pointer items-center gap-2 font-semibold text-[color:var(--sll-text)]">
            <input
              type="checkbox"
              checked={includeTips}
              onChange={(e) => setIncludeTips(e.target.checked)}
              className="h-3.5 w-3.5 accent-[color:var(--sll-b-brand)]"
            />
            Incluir resumo e Dicas do Noah desta aba ({tipsCount})
          </label>
          <label className="flex cursor-pointer items-center gap-2 font-semibold text-[color:var(--sll-text)]">
            <input
              type="checkbox"
              checked={includeCharts}
              onChange={(e) => setIncludeCharts(e.target.checked)}
              className="h-3.5 w-3.5 accent-[color:var(--sll-b-brand)]"
            />
            Incluir gráficos em formato vetorial legível
          </label>
          <label className="flex cursor-pointer items-center gap-2 font-semibold text-[color:var(--sll-text)]">
            <input
              type="checkbox"
              checked={includeTables}
              onChange={(e) => setIncludeTables(e.target.checked)}
              className="h-3.5 w-3.5 accent-[color:var(--sll-b-brand)]"
            />
            Incluir tabelas completas por trás de cada gráfico (sem corte Top N)
          </label>
        </div>
      </div>
    </SllModal>
  );
}
