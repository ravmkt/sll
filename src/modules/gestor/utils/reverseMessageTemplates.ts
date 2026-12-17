export type ReverseTemplateKey =
  | 'codigo_instrucoes'
  | 'lembrete_vencimento'
  | 'rastreio_recebido'
  | 'resultado_conferencia';

export type ReverseMessageTemplates = Record<ReverseTemplateKey, string>;

export const OK_EMOJI = String.fromCodePoint(0x2705);
export const ERR_EMOJI = String.fromCodePoint(0x274C);

export const WHATSAPP_QUICK_EMOJIS: Array<{ emoji: string; label: string }> = [
  { emoji: String.fromCodePoint(0x2705), label: 'Check verde' },
  { emoji: String.fromCodePoint(0x274C), label: 'X vermelho' },
  { emoji: String.fromCodePoint(0x1F4E6), label: 'Pacote / caixa' },
  { emoji: String.fromCodePoint(0x1F69A), label: 'Caminhão / entrega' },
  { emoji: String.fromCodePoint(0x23F0), label: 'Relógio / prazo' },
  { emoji: String.fromCodePoint(0x26A0, 0xFE0F), label: 'Atenção' },
  { emoji: String.fromCodePoint(0x1F4DD), label: 'Nota / instruções' },
  { emoji: String.fromCodePoint(0x1F4AC), label: 'Conversa' },
  { emoji: String.fromCodePoint(0x1F44B), label: 'Aceno / olá' },
  { emoji: String.fromCodePoint(0x1F64F), label: 'Agradecimento' },
  { emoji: String.fromCodePoint(0x2728), label: 'Brilho' },
  { emoji: String.fromCodePoint(0x1F504), label: 'Troca' },
];

export const REVERSE_TEMPLATE_META: Array<{
  key: ReverseTemplateKey;
  label: string;
  description: string;
}> = [
  {
    key: 'codigo_instrucoes',
    label: 'Código / Instruções',
    description: 'Enviada quando a troca/devolução é criada com código de postagem ou protocolo.',
  },
  {
    key: 'lembrete_vencimento',
    label: 'Lembrete de vencimento',
    description: 'Enviada para lembrar o cliente antes de o código de postagem expirar.',
  },
  {
    key: 'rastreio_recebido',
    label: 'Rastreio recebido',
    description: 'Enviada quando o pedido entra em trânsito / código de rastreio é recebido.',
  },
  {
    key: 'resultado_conferencia',
    label: 'Resultado da conferência',
    description: 'Enviada após conferir as peças na loja (itens OK e avariados).',
  },
];

export const REVERSE_MESSAGE_TAGS: Array<{ tag: string; label: string }> = [
  { tag: '{nome}', label: 'Nome do cliente' },
  { tag: '{pedido}', label: 'Nº do pedido' },
  { tag: '{protocolo}', label: 'Protocolo RMA' },
  { tag: '{tipo}', label: 'Tipo (troca/devolução)' },
  { tag: '{rastreio}', label: 'Código / rastreio' },
  { tag: '{servico}', label: 'Serviço (ex.: PAC Reverso)' },
  { tag: '{validade}', label: 'Data de validade' },
  { tag: '{prazo_texto}', label: 'Texto do prazo (vence amanhã)' },
  { tag: '{produtos}', label: 'Lista de produtos' },
  { tag: '{resultado_conferencia}', label: 'Lista conferida (OK/Avariado)' },
  { tag: '{resumo_conferencia}', label: 'Resumo final da conferência' },
];

export function getDefaultReverseTemplates(): ReverseMessageTemplates {
  return {
    codigo_instrucoes: [
      `Olá, {nome}!`,
      '',
      'Sua solicitação de {tipo} do pedido *#{pedido}* foi gerada.',
      '',
      '*Produtos que serão devolvidos*:',
      '{produtos}',
      '',
      'Código de autorização/postagem: *{rastreio}* ({servico})',
      'Validade para postagem: até *{validade}*',
      '',
      '*Instruções de embalagem*:',
      'Embale os produtos bem protegidos (preferencialmente na embalagem original) e leve com um documento com foto até a agência.',
    ].join('\n'),

    lembrete_vencimento: [
      'Olá, {nome}!',
      '',
      'Passando para lembrar que o seu código de devolução do pedido *#{pedido}* {prazo_texto}.',
      'Código de postagem: *{rastreio}* ({servico})',
      '',
      'Se você ainda não postou, lembre-se de levar o produto bem embalado com um documento com foto até a agência dos Correios antes do prazo.',
      'Qualquer dúvida, estamos à disposição por aqui!',
    ].join('\n'),

    rastreio_recebido: [
      'Olá, {nome}!',
      '',
      'Recebemos o código de rastreio da sua {tipo} referente ao pedido *#{pedido}* (Protocolo *{protocolo}*).',
      'Código de rastreio: *{rastreio}*',
      '',
      'Assim que a encomenda chegar até nós, nossa equipe vai analisar as peças e entrar em contato por aqui para manter você informado(a).',
    ].join('\n'),

    resultado_conferencia: [
      'Olá, {nome}!',
      '',
      'Concluímos a conferência da sua solicitação *{protocolo}* (Pedido *#{pedido}*).',
      '',
      '*Resultado da conferência*:',
      '{resultado_conferencia}',
      '',
      '{resumo_conferencia}',
    ].join('\n'),
  };
}

const tplStorageKey = (storeId: string) => `sll.gestor.reverse_templates.${storeId}`;

export function loadReverseTemplates(storeId: string | null | undefined): ReverseMessageTemplates {
  const defaults = getDefaultReverseTemplates();
  if (!storeId) return defaults;
  try {
    const raw = localStorage.getItem(tplStorageKey(storeId));
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<ReverseMessageTemplates>;
    return {
      codigo_instrucoes: typeof parsed.codigo_instrucoes === 'string' && parsed.codigo_instrucoes.trim()
        ? parsed.codigo_instrucoes
        : defaults.codigo_instrucoes,
      lembrete_vencimento: typeof parsed.lembrete_vencimento === 'string' && parsed.lembrete_vencimento.trim()
        ? parsed.lembrete_vencimento
        : defaults.lembrete_vencimento,
      rastreio_recebido: typeof parsed.rastreio_recebido === 'string' && parsed.rastreio_recebido.trim()
        ? parsed.rastreio_recebido
        : defaults.rastreio_recebido,
      resultado_conferencia: typeof parsed.resultado_conferencia === 'string' && parsed.resultado_conferencia.trim()
        ? parsed.resultado_conferencia
        : defaults.resultado_conferencia,
    };
  } catch {
    return defaults;
  }
}

export function saveReverseTemplates(storeId: string, templates: ReverseMessageTemplates): void {
  try {
    localStorage.setItem(tplStorageKey(storeId), JSON.stringify(templates));
  } catch {
    /* sem storage */
  }
}

export function renderReverseTemplate(template: string, vars: Record<string, string>): string {
  let out = template;
  for (const [k, v] of Object.entries(vars)) {
    out = out.split(`{${k}}`).join(v);
  }
  return out.replace(/\{observacoes\}/g, '').replace(/\n{3,}/g, '\n\n').trim();
}

export const testPhoneStorageKey = (storeId: string) => `sll.gestor.reverse_test_phone.${storeId}`;

export function openWhatsAppMessage(rawPhone: string | null | undefined, message: string): void {
  const digits = (rawPhone || '').replace(/\D/g, '');
  const phone = digits.length >= 10 ? (digits.startsWith('55') ? digits : `55${digits}`) : '';
  const text = encodeURIComponent(message);
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  const url = isMobile
    ? (phone ? `https://api.whatsapp.com/send?phone=${phone}&text=${text}` : `https://api.whatsapp.com/send?text=${text}`)
    : (phone ? `https://web.whatsapp.com/send?phone=${phone}&text=${text}` : `https://web.whatsapp.com/send?text=${text}`);

  window.open(url, '_blank', 'noopener,noreferrer');
}