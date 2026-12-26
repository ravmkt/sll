export interface GestorSalesPillar {
  id: string;
  title: string;
  summary: string;
  statusTag?: 'ativo' | 'em_ativacao';
}

export interface GestorExchangeObjection {
  objection: string;
  response: string;
}

export const GESTOR_SALES_PROPOSAL = {
  eyebrow: 'Gestor SLL Hub · Tudo desde o Starter',
  headline: 'Gestão completa sem paywall de recurso — só o que move a sua margem.',
  subheadline:
    'Financeiro, DRE, relatórios, pedidos, catálogo, PDV, multi-cotação e Noah liberados desde o plano de entrada, com prova operacional da Use Anny.',
  costAxes: [
    'Usuários',
    'Armazenamento de dados e arquivos',
    'Créditos de IA (Noah)',
    'Volume de pedidos/mês',
    'Franquia de NF-e (excedente pago)',
    'CNPJs (1 no padrão; até 3 no plano maior ou add-on)',
  ],
  pillars: [
    {
      id: 'tudo-starter',
      title: 'Tudo desde o Starter',
      summary: 'Sem paywall de DRE, relatório, API ou regime fiscal.',
      statusTag: 'ativo',
    },
    {
      id: 'multi-cotacao',
      title: 'Multi-cotação com economia registrada',
      summary: 'Compara integradoras e registra a economia real em R$.',
      statusTag: 'ativo',
    },
    {
      id: 'ux-leigo',
      title: 'Feito para quem não quer manual',
      summary: 'Botões grandes, menos cliques e pedidos concentrados em uma tela.',
      statusTag: 'ativo',
    },
    {
      id: 'noah-impacto',
      title: 'Noah focado em R$',
      summary: 'Aponta impacto financeiro e o caminho direto de correção.',
      statusTag: 'ativo',
    },
    {
      id: 'influencia-vendas',
      title: 'Influência real nas vendas',
      summary: 'Conectado ao ecossistema SLL Hub para medir o que converte.',
      statusTag: 'ativo',
    },
    {
      id: 'preco-previsivel',
      title: 'Preço previsível por custo real',
      summary: 'Sem degraus artificiais de módulo; escala por uso e multi-CNPJ.',
      statusTag: 'ativo',
    },
    {
      id: 'migracao-use-anny',
      title: 'Migração assistida com prova real',
      summary: 'Apoio na virada de catálogo e rotina, validado na operação da Use Anny.',
      statusTag: 'ativo',
    },
    {
      id: 'gtin-backup-frete',
      title: 'GTIN/EAN fácil, backup livre e frete pré-cadastro',
      summary: 'Exportação sem refém e calculadora de frete antes de assinar.',
      statusTag: 'ativo',
    },
  ] satisfies GestorSalesPillar[],
  inActivationNotices: [
    {
      feature: 'NF automática',
      label: 'Em ativação',
      detail: 'Fluxo de emissão sem intervenção manual em fase final de ativação.',
    },
    {
      feature: 'WhatsApp API',
      label: 'Em ativação',
      detail: 'Disparo e automação via API oficial em ativação gradual.',
    },
  ],
  objections: [
    {
      objection: 'Já uso Bling ou Olist (Tiny) — vai travar meu regime ou API?',
      response: 'Não bloqueamos regime fiscal nem API essencial no plano de entrada; a diferença fica nos limites reais de uso.',
    },
    {
      objection: 'Preciso migrar catálogo e histórico sem parar a operação.',
      response: 'Oferecemos migração assistida como upsell estruturado, com exportação/backup sem refém.',
    },
    {
      objection: 'Tenho mais de um CNPJ.',
      response: 'Os planos padrão cobrem 1 CNPJ; operação multi-CNPJ entra até 3 CNPJs no plano maior ou via adicional pago.',
    },
  ] satisfies GestorExchangeObjection[],
  upsells: [
    'Implantação e migração assistida (catálogo, XML e conferência)',
    'Pacote adicional de CNPJs / franquia de NF-e / armazenamento',
  ],
} as const;
