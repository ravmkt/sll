import { useState } from 'react';
import { Download, Loader2, Presentation, Printer } from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { showError, showSuccess } from '@/utils/toast';
import { generateRelatoriosPptx, type PresentationAudience } from '../services/relatoriosSlides';
import type { Reports360Data } from '../services/relatorios';
import type { NoahTip } from './DicaDoNoahCard';

export function PresentationModal({
  open,
  onOpenChange,
  data,
  tips,
  periodLabel,
  includeLegacy,
  fixedCostMonth,
  taxRatePct,
  budgetMonth,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  data: Reports360Data;
  tips: NoahTip[];
  periodLabel: string;
  includeLegacy: boolean;
  fixedCostMonth: number;
  taxRatePct: number;
  budgetMonth: number;
}) {
  const [audience, setAudience] = useState<PresentationAudience>('socios');
  const [includeAssumptions, setIncludeAssumptions] = useState(false);
  const [busy, setBusy] = useState(false);

  const handlePptx = async () => {
    setBusy(true);
    try {
      await generateRelatoriosPptx({
        data,
        tips,
        audience,
        periodLabel,
        includeLegacy,
        fixedCostMonth: includeAssumptions ? fixedCostMonth : null,
        taxRatePct: includeAssumptions ? taxRatePct : null,
        budgetMonth: includeAssumptions ? budgetMonth : null,
      });
      showSuccess('Apresentação .pptx gerada (editável no PowerPoint e Google Slides).');
      onOpenChange(false);
    } catch (e) {
      showError((e as Error).message || 'Erro ao gerar apresentação.');
    } finally {
      setBusy(false);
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
          <button
            type="button"
            onClick={() => {
              onOpenChange(false);
              setTimeout(() => window.print(), 200);
            }}
            className={sllBtnGhost}
          >
            <Printer size={14} /> Salvar PDF
          </button>
          <button type="button" onClick={() => void handlePptx()} disabled={busy} className={sllBtnPrimary}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
            Baixar .pptx editável
          </button>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        <div className="flex items-start gap-2.5 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-1)]/60 p-3">
          <Presentation size={18} className="mt-0.5 shrink-0 text-[color:var(--sll-b-brand)]" />
          <p className="text-[color:var(--sll-text-muted)]">
            Gera <strong>10 slides</strong> com capa, resumo com Δ%, canais, frete, pagamentos, estoque, clientes/RFV, DRE/caixa, 5 decisões do Noah e próximos passos — todos com <strong>roteiro de fala nas notas</strong> e <strong>selo de base no rodapé</strong>.
          </p>
        </div>

        <SllField label="Público-alvo">
          <select className={sllFieldCls} value={audience} onChange={(e) => setAudience(e.target.value as PresentationAudience)}>
            <option value="socios">Sócios (margem e decisões)</option>
            <option value="equipe">Equipe (operação e metas)</option>
            <option value="banco">Banco / Investidor (caixa e solvência)</option>
          </select>
        </SllField>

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
              Desmarcado, o slide de DRE exibe &ldquo;Premissa não informada&rdquo; em vez de usar valores padrão.
            </span>
          </span>
        </label>

        <p className="text-[11px] text-[color:var(--sll-text-muted)]">
          Escopo atual: <strong>{periodLabel}</strong> · <strong>{includeLegacy ? 'COM migrado' : 'SEM migrado'}</strong> · <strong>{data.kpis.orders_count} pedido(s)</strong>.
        </p>
      </div>
    </SllModal>
  );
}
