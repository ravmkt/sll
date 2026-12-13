import React from 'react';
import { Download, Printer } from 'lucide-react';
import { SllButton } from '../../sll/SllButton';
import type { CashMovement, CashSession, CashSessionSummary } from '../../../types/cashControl';
import { buildMovementsCsv, downloadCsvFile, openSessionClosingPrintWindow } from '../../../services/gestor/caixa/cashExport';

interface CashExportMenuProps {
  canExport: boolean;
  movements: CashMovement[];
  storeName: string;
  registerName: string;
  session: CashSession | null;
  summary: CashSessionSummary | null;
}

export const CashExportMenu: React.FC<CashExportMenuProps> = ({
  canExport,
  movements,
  storeName,
  registerName,
  session,
  summary,
}) => {
  if (!canExport) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <SllButton
        type="button"
        variant="secondary"
        onClick={() => {
          const csv = buildMovementsCsv(movements);
          downloadCsvFile(`movimentos-caixa-${Date.now()}.csv`, csv);
        }}
        className="min-h-[44px]"
      >
        <Download className="mr-1.5 h-4 w-4" />
        Exportar CSV
      </SllButton>

      {session && summary && (
        <SllButton
          type="button"
          variant="secondary"
          onClick={() => openSessionClosingPrintWindow({ storeName, registerName, session, summary })}
          className="min-h-[44px]"
        >
          <Printer className="mr-1.5 h-4 w-4" />
          PDF do fechamento
        </SllButton>
      )}
    </div>
  );
};