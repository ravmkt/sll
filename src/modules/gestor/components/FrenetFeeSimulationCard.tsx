import { Info } from 'lucide-react';

const brl = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export default function FrenetFeeSimulationCard() {
  const baseFreight = 100;
  const sllExtraFee = 0; // Sem acréscimo embutido na cotação pelo SLL Hub
  const totalDisplayed = baseFreight + sllExtraFee;

  return (
    <div
      className="mt-4 rounded-xl border p-4"
      style={{
        borderColor: 'var(--sll-b-border)',
        backgroundColor: 'var(--sll-b-surface-2, var(--sll-b-surface))',
      }}
    >
      <div className="flex items-start gap-2.5">
        <Info
          className="mt-0.5 h-4 w-4 shrink-0"
          style={{ color: 'var(--sll-b-brand)' }}
        />
        <div className="min-w-0 flex-1 space-y-2.5">
          <div>
            <h4
              className="text-sm font-semibold"
              style={{ color: 'var(--sll-b-text)' }}
            >
              Como funciona o custo na prática (exemplo de {brl(baseFreight)})
            </h4>
            <p
              className="mt-0.5 text-xs leading-relaxed"
              style={{ color: 'var(--sll-b-text-muted)' }}
            >
              O SLL Hub não altera a ordem dos fretes por comissão e só
              contabiliza economia depois que a postagem/rastreio é confirmada.
            </p>
          </div>

          <div
            className="grid gap-2 rounded-lg border p-3 text-xs sm:grid-cols-3"
            style={{
              borderColor: 'var(--sll-b-border)',
              backgroundColor: 'var(--sll-b-surface)',
            }}
          >
            <div className="flex flex-col gap-0.5">
              <span style={{ color: 'var(--sll-b-text-muted)' }}>
                Valor do frete na Frenet
              </span>
              <span
                className="text-sm font-semibold"
                style={{ color: 'var(--sll-b-text)' }}
              >
                {brl(baseFreight)}
              </span>
            </div>

            <div className="flex flex-col gap-0.5">
              <span style={{ color: 'var(--sll-b-text-muted)' }}>
                Acréscimo do SLL Hub
              </span>
              <span
                className="text-sm font-semibold"
                style={{ color: 'var(--sll-b-brand)' }}
              >
                {brl(sllExtraFee)}
              </span>
            </div>

            <div className="flex flex-col gap-0.5">
              <span style={{ color: 'var(--sll-b-text-muted)' }}>
                Total exibido na cotação
              </span>
              <span
                className="text-sm font-semibold"
                style={{ color: 'var(--sll-b-text)' }}
              >
                {brl(totalDisplayed)}
              </span>
            </div>
          </div>

          <p
            className="text-[11px] leading-relaxed"
            style={{ color: 'var(--sll-b-text-muted)' }}
          >
            A recarga de saldo e eventuais tarifas da transportadora seguem as
            regras da sua conta diretamente no painel da Frenet (modelo One-Click
            sem White Label).
          </p>
        </div>
      </div>
    </div>
  );
}
