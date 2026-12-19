import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileText, Loader2, Presentation } from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { showError, showSuccess } from '@/utils/toast';
import {
  generateRelatoriosPptx,
  generateRelatoriosSlidesPdf,
  normalizePeriodBr,
  type PresentationAudience,
} from '../services/relatoriosSlides';
import { runReportsReconciliation } from '../services/reportsReconciliation';
import type { Reports360Data } from '../services/relatorios';
import type { NoahTip } from './DicaDoNoahCard';

export function PresentationModal({
  open,
  onOpenChange,
  storeId,
  data,
  tips,
  periodLabel,
  includeLegacy,
  fixedCostMonth,
  taxRatePct,
  budgetMonth,
  hasPlaceholderStock = false,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  storeId?: string | null;
  data: Reports360Data;
  tips: NoahTip[];
  periodLabel: string;
  includeLegacy: boolean;
  fixedCostMonth: number;
  taxRatePct: number;
  budgetMonth: number;
  hasPlaceholderStock?: boolean;
}) {
  const [audience, setAudience] = useState<PresentationAudience>('socios');
  const [includeAssumptions, setIncludeAssumptions] = useState(true);
  const [busyPptx, setBusyPptx] = useState(false);
  const [busyPdf, setBusyPdf] = useState(false);

  const periodBr = useMemo(() => normalizePeriodBr(periodLabel), [periodLabel]);

  const reconciliation = useMemo(() => {
    const cardMethod = data.payment_methods.find((p) => /cr[eé]dito/i.test(p.method));
    const instSum = data.installments_dist.reduce((acc, i) => acc + Number(i.total || 0), 0);
    const cardTotal = Number(cardMethod?.total || 0);
    return runReportsReconciliation({
      data,
      paymentPieData: data.payment_methods.map((p) => ({ method: p.method, orders: p.orders, total: p.total })),
      installmentsGrandTotal: Math.max(instSum, cardTotal),
      installmentsCardTotal: cardTotal,
      includeLegacy,
      hasPlaceholderStock,
    });
  }, [data, includeLegacy, hasPlaceholderStock]);

  const buildPayload = () => ({
    storeId,
    data,
    tips,
    audience,
    periodLabel: periodBr.label,
    includeLegacy,
    fixedCostMonth: includeAssumptions ? fixedCostMonth : null,
    taxRatePct: includeAssumptions ? taxRatePct : null,
    budgetMonth: includeAssumptions ? budgetMonth : null,
    reconciliation,
    hasPlaceholderStock,
  });

  const handlePptx = async () => {
    setBusyPptx(true);
    try {
      await generateRelatoriosPptx(buildPayload());
      showSuccess('Apresentação .pptx gerada (editável no PowerPoint e Google Slides).');
      onOpenChange(false);
    } catch (e) {
      showError((e as Error).message || 'Erro ao gerar apresentação.');
    } finally {
      setBusyPptx(false);
    }
  };

  const handlePdf = async () => {
    setBusyPdf(true);
    try {
      await generateRelatoriosSlidesPdf(buildPayload());
      showSuccess('PDF da apresentação gerado e baixado.');
      onOpenChange(false);
    } catch (e) {
      showError((e as Error).message || 'Erro ao gerar PDF da apresentação.');
    } finally {
      setBusyPdf(false);
    }
  };

  return (
    <SllModal
      open={open}
      onOpenChange={onOpenChange}
      title="Gerar apresentação executiva"
      size="md"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <button type="button" onClick={() => void handlePdf()} disabled={busyPdf || busyPptx} className={sllBtnGhost}>
            {busyPdf ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />}
            Baixar PDF (16:9)
          </button>
          <button type="button" onClick={() => void handlePptx()} disabled={busyPptx || busyPdf} className={sllBtnPrimary}>
            {busyPptx ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
            Baixar .pptx editável
          </button>
        </div>
      }
    >
      <div className="space-y-3.5 text-xs">
        <div className="flex items-start gap-2.5 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-1)]/60 p-3">
          <Presentation size={18} className="mt-0.5 shrink-0 text-[color:var(--sll-b-brand)]" />
          <p className="text-[color:var(--sll-text-muted)]">
            Gera slides executivos com <strong>logo da loja e do Gestor</strong>, identidade <strong>azul + laranja</strong>, <strong>gráficos nativos editáveis</strong> no PowerPoint, número-herói, frase do Noah e roteiro de fala nas notas.
          </p>
        </div>

        <SllField label="Público-alvo">
          <select className={sllFieldCls} value={audience} onChange={(e) => setAudience(e.target.value as PresentationAudience)}>
            <option value="socios">Sócios (margem e decisões — filtra dados suspeitos)</option>
            <option value="equipe">Equipe (operação e metas)</option>
            <option value="banco">Banco / Investidor (caixa e solvência)</option>
          </select>
        </SllField>

        {/* Teste de fechamento antes de gerar */}
        <div className="space-y-1.5 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-3">
          <p className="text-[11px] font-bold uppercase tracking-wide text-[color:var(--sll-text-muted)]">
            Conferência de fechamento antes de gerar
          </p>
          {reconciliation.checks.map((chk) => (
            <div key={chk.key} className="flex items-start gap-2">
              {chk.ok ? (
                <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-600" />
              ) : (
                <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-600" />
              )}
              <div className="min-w-0">
                <p className="font-semibold text-[color:var(--sll-text)]">{chk.label}</p>
                <p className="text-[11px] text-[color:var(--sll-text-muted)]">{chk.detail}</p>
              </div>
            </div>
          ))}
        </div>

        <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-[color:var(--sll-b-card-bd)] p-3">
          <input
            type="checkbox"
            checked={includeAssumptions}
            onChange={(e) => setIncludeAssumptions(e.target.checked)}
            className="mt-0.5 h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
          />
          <span>
            <strong className="block text-[color:var(--sll-text)]">Incluir premissas da aba Decisão</strong>
            <span className="text-[11px] text-[color:var(--sll-text-muted)]">
              Desmarcado, o slide de DRE exibe &ldquo;Premissa não informada&rdquo; em vez de valores padrão.
            </span>
          </span>
        </label>

        <p className="text-[11px] text-[color:var(--sll-text-muted)]">
          Escopo atual: <strong>{periodBr.label}</strong> · <strong>{includeLegacy ? 'Base atual + migrado' : 'Base atual'}</strong> · <strong>{data.kpis.orders_count} pedido(s)</strong>.
        </p>
      </div>
    </SllModal>
  );
}
