import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  HelpCircle,
  Lightbulb,
  MessageCircle,
  MessageSquarePlus,
} from 'lucide-react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllCard } from '@/components/sll/SllCard';
import { useLoja } from '@/contexts/LojaContext';
import { buildSupportUrl } from '@/config/support';

const QUICK_CHECKS = [
  'Informe o nome da tela ou módulo onde encontrou a dúvida ou erro.',
  'Se possível, envie um print da tela inteira mostrando o filtro ou botão clicado.',
  'Para dúvidas fiscais (NF-e) ou integrações, informe o número do pedido ou SKU.',
];

export default function SuportePage() {
  const ctx: any = useLoja();
  const storeId: string | null =
    ctx?.loja?.id ?? ctx?.store?.id ?? ctx?.storeId ?? ctx?.lojaId ?? null;
  const storeName: string | null =
    ctx?.loja?.name ?? ctx?.store?.name ?? null;

  const whatsappUrl = buildSupportUrl(storeName, storeId);

  return (
    <DashboardLayout>
      <div className="space-y-5">
      <SllPageHeader
        title="Suporte"
        subtitle="Fale com o time do SLL Hub, acompanhe sugestões ou acesse as dicas do Noah."
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <SllCard className="flex flex-col justify-between gap-4 p-5">
          <div className="space-y-2.5">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <MessageCircle className="h-5 w-5" />
            </div>
            <h2 className="text-base font-bold text-[color:var(--sll-text)]">
              Atendimento via WhatsApp
            </h2>
            <p className="text-sm text-[color:var(--sll-muted)]">
              Fale direto com o suporte técnico. A mensagem já abre identificada com os dados da sua loja.
            </p>
          </div>

          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-[color:var(--sll-b-brand)] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[color:var(--sll-b-brand-hover)]"
          >
            <span>Chamar no WhatsApp</span>
            <ExternalLink className="h-4 w-4" />
          </a>
        </SllCard>

        <SllCard className="flex flex-col justify-between gap-4 p-5">
          <div className="space-y-2.5">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]">
              <Lightbulb className="h-5 w-5" />
            </div>
            <h2 className="text-base font-bold text-[color:var(--sll-text)]">
              Dicas & Insights do Noah
            </h2>
            <p className="text-sm text-[color:var(--sll-muted)]">
              Veja diagnósticos prioritários e recomendações práticas para destravar vendas e margem.
            </p>
          </div>

          <Link
            to="/dashboard/dicas"
            className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] px-4 py-2 text-sm font-semibold text-[color:var(--sll-text)] transition hover:bg-[color:var(--sll-surface-2)]"
          >
            <span>Abrir Insights do Noah</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </SllCard>

        <SllCard className="flex flex-col justify-between gap-4 p-5">
          <div className="space-y-2.5">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]">
              <MessageSquarePlus className="h-5 w-5" />
            </div>
            <h2 className="text-base font-bold text-[color:var(--sll-text)]">
              Pedidos dos Lojistas
            </h2>
            <p className="text-sm text-[color:var(--sll-muted)]">
              Sugira novos recursos, integrações ou melhorias e vote nas ideias de outros lojistas.
            </p>
          </div>

          <Link
            to="/dashboard/pedidos-dos-lojistas"
            className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] px-4 py-2 text-sm font-semibold text-[color:var(--sll-text)] transition hover:bg-[color:var(--sll-surface-2)]"
          >
            <span>Enviar sugestão</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </SllCard>
      </div>

      <SllCard className="p-5">
        <div className="mb-3 flex items-center gap-2">
          <HelpCircle className="h-4 w-4 text-[color:var(--sll-b-brand)]" />
          <h3 className="text-sm font-bold text-[color:var(--sll-text)]">
            Como agilizar seu atendimento
          </h3>
        </div>
        <ul className="space-y-2 text-sm text-[color:var(--sll-muted)]">
          {QUICK_CHECKS.map((item) => (
            <li key={item} className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--sll-b-brand)]" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </SllCard>
      </div>
    </DashboardLayout>
  );
}

