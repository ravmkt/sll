import type { OrderType, TransitionConfig } from './statusTransitions';

export type ActionGroup = 'stock' | 'accounts' | 'docs' | 'other';

export interface ActionDef {
  id: string;
  group: ActionGroup;
  label: string;
  /** texto curto da etiqueta exibida na lista */
  chip: string;
  hint: string;
  get: (c: TransitionConfig) => boolean;
  set: (c: TransitionConfig, on: boolean) => TransitionConfig;
}

export const GROUP_LABEL: Record<ActionGroup, string> = {
  stock: 'Estoque',
  accounts: 'Financeiro',
  docs: 'Documentos',
  other: 'Outras ações',
};

const stock = (kind: 'post' | 'reverse', label: string, chip: string, hint: string): ActionDef => ({
  id: `stock_${kind}`, group: 'stock', label, chip, hint,
  get: (c) => c.stock_action === kind,
  set: (c, on) => ({ ...c, stock_action: on ? kind : (c.stock_action === kind ? 'none' : c.stock_action) }),
});

const accounts = (kind: 'post' | 'reverse', label: string, chip: string, hint: string): ActionDef => ({
  id: `accounts_${kind}`, group: 'accounts', label, chip, hint,
  get: (c) => c.accounts_action === kind,
  set: (c, on) => ({ ...c, accounts_action: on ? kind : (c.accounts_action === kind ? 'none' : c.accounts_action) }),
});

const invoice = (label: string, chip: string, hint: string): ActionDef => ({
  id: 'invoice', group: 'docs', label, chip, hint,
  get: (c) => c.generate_invoice,
  set: (c, on) => ({ ...c, generate_invoice: on }),
});

/** `excl` = outra acao que nao pode ficar ligada junto (ex.: baixar x devolver insumos). */
const extra = (key: string, group: ActionGroup, label: string, chip: string, hint: string, excl?: string): ActionDef => ({
  id: key, group, label, chip, hint,
  get: (c) => c.extra?.[key] === true,
  set: (c, on) => ({ ...c, extra: { ...(c.extra ?? {}), [key]: on, ...(on && excl ? { [excl]: false } : {}) } }),
});

const CATALOG: Record<OrderType, ActionDef[]> = {
  sale: [
    stock('post', 'Dar baixa no estoque', 'Baixa estoque', 'Retira do estoque os itens vendidos.'),
    stock('reverse', 'Devolver itens ao estoque', 'Devolve estoque', 'Recoloca os itens no estoque (ex.: cancelamento).'),
    accounts('post', 'Gerar contas a receber', 'Gera contas a receber', 'Cria os valores a receber da venda.'),
    accounts('reverse', 'Cancelar contas a receber', 'Cancela contas a receber', 'Desfaz os valores a receber da venda.'),
    invoice('Gerar nota fiscal de venda', 'Gera nota fiscal', 'Emite a nota fiscal ao entrar neste status.'),
    extra('notify_customer', 'other', 'Avisar o cliente da mudança', 'Avisa o cliente', 'Prepara uma mensagem por WhatsApp ou e-mail ao mudar de status.'),
  ],
  purchase: [
    stock('post', 'Dar entrada no estoque', 'Entrada no estoque', 'Soma ao estoque os itens recebidos.'),
    stock('reverse', 'Estornar entrada do estoque', 'Estorna entrada', 'Tira do estoque o que havia entrado (ex.: devolução ao fornecedor).'),
    accounts('post', 'Gerar contas a pagar', 'Gera contas a pagar', 'Cria os valores a pagar ao fornecedor.'),
    accounts('reverse', 'Cancelar contas a pagar', 'Cancela contas a pagar', 'Desfaz os valores a pagar ao fornecedor.'),
    extra('update_cost', 'other', 'Atualizar custo dos produtos', 'Atualiza custo', 'Grava o valor pago como último custo de cada item.'),
  ],
  production: [
    extra('consume_inputs', 'stock', 'Baixar insumos do estoque', 'Baixa insumos', 'Retira do estoque a matéria-prima usada na produção.', 'return_inputs'),
    extra('receive_output', 'stock', 'Dar entrada do produto acabado', 'Entrada do produto', 'Soma ao estoque o produto fabricado.', 'return_output'),
    extra('return_inputs', 'stock', 'Devolver insumos ao estoque', 'Devolve insumos', 'Recoloca os insumos no estoque (ex.: produção cancelada).', 'consume_inputs'),
    extra('return_output', 'stock', 'Retirar produto acabado do estoque', 'Retira produto', 'Desfaz a entrada do produto fabricado.', 'receive_output'),
    extra('stamp_dates', 'other', 'Registrar datas de início e conclusão', 'Registra datas', 'Preenche a data de início ao entrar em produção e a de conclusão ao finalizar.'),
  ],
  service: [
    stock('post', 'Baixar peças do estoque', 'Baixa peças', 'Retira do estoque as peças usadas no serviço.'),
    stock('reverse', 'Devolver peças ao estoque', 'Devolve peças', 'Recoloca no estoque as peças não usadas.'),
    accounts('post', 'Gerar contas a receber', 'Gera contas a receber', 'Cria os valores a receber do serviço.'),
    accounts('reverse', 'Cancelar contas a receber', 'Cancela contas a receber', 'Desfaz os valores a receber do serviço.'),
    invoice('Emitir nota fiscal de serviço', 'Emite nota de serviço', 'Emite a nota fiscal de serviço ao entrar neste status.'),
    extra('notify_customer', 'other', 'Avisar o cliente da mudança', 'Avisa o cliente', 'Prepara uma mensagem por WhatsApp ou e-mail ao mudar de status.'),
    extra('start_warranty', 'other', 'Iniciar garantia do serviço', 'Inicia garantia', 'Marca o início da garantia na data da transição.'),
  ],
};

export const actionsFor = (type: OrderType): ActionDef[] => CATALOG[type];

export const groupedActions = (type: OrderType): { group: ActionGroup; items: ActionDef[] }[] =>
  (Object.keys(GROUP_LABEL) as ActionGroup[])
    .map((group) => ({ group, items: CATALOG[type].filter((a) => a.group === group) }))
    .filter((x) => x.items.length > 0);

export const chipsFor = (type: OrderType, cfg: TransitionConfig): string[] =>
  CATALOG[type].filter((a) => a.get(cfg)).map((a) => a.chip);