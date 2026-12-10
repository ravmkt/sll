import { supabase } from '@/lib/supabase';
import { isValidCnpj, isValidCpf, onlyDigits } from './fornecedoresLookup';

const sb: any = supabase;

export type ScheduleFrequency = 'semanal' | 'mensal';

export interface IntegrationConfig {
  active: boolean;
  api_key?: string;
  company_code?: string;
  webhook_url?: string;
  auto_sync_xml?: boolean;
  updated_at?: string;
}

export interface ContabilidadeSettings {
  store_id: string;
  accountant_name: string;
  accountant_document: string;
  accountant_email: string;
  accountant_whatsapp: string;
  zip: string;
  city: string;
  state: string;
  district: string;
  street: string;
  number: string;
  complement: string;
  integrations: Record<string, IntegrationConfig>;
  auto_send_enabled: boolean;
  schedule_frequency: ScheduleFrequency;
  schedule_weekday: number;
  schedule_monthday: number;
  selected_files: Record<string, boolean>;
  last_sent_at: string | null;
}

export interface AccountingIntegrationMeta {
  key: string;
  name: string;
  tagline: string;
  badge: string;
  accentBg: string;
  accentText: string;
  initials: string;
  docsHint: string;
  needsCompanyCode?: boolean;
}

export const ACCOUNTING_INTEGRATIONS: AccountingIntegrationMeta[] = [
  {
    key: 'conta_azul',
    name: 'Conta Azul Mais',
    tagline: 'Envio direto de XMLs e conciliação financeira para escritórios parceiros Conta Azul.',
    badge: 'API Oficial',
    accentBg: 'bg-sky-100 dark:bg-sky-950/60',
    accentText: 'text-sky-700 dark:text-sky-300',
    initials: 'CA',
    docsHint: 'Gere o Token de Integração Contábil no painel Conta Azul Mais do seu contador.',
  },
  {
    key: 'omie',
    name: 'Omie Contador',
    tagline: 'Sincronização automática de NF-e, NFC-e, contas pagas e recebidas.',
    badge: 'API Oficial',
    accentBg: 'bg-cyan-100 dark:bg-cyan-950/60',
    accentText: 'text-cyan-700 dark:text-cyan-300',
    initials: 'OM',
    docsHint: 'Informe o App Key / Token fornecido pelo escritório usuário do Omie.',
    needsCompanyCode: true,
  },
  {
    key: 'sieg',
    name: 'SIEG Cofre XML',
    tagline: 'Captura e armazenamento automático de todos os XMLs emitidos e recebidos.',
    badge: 'Cofre Fiscal',
    accentBg: 'bg-indigo-100 dark:bg-indigo-950/60',
    accentText: 'text-indigo-700 dark:text-indigo-300',
    initials: 'SG',
    docsHint: 'Cole a API Key do Cofre SIEG do seu escritório contábil.',
  },
  {
    key: 'dominio',
    name: 'Domínio Sistemas',
    tagline: 'Integração via Thomson Reuters Onvio / Busca NF-e para escrita fiscal.',
    badge: 'Thomson Reuters',
    accentBg: 'bg-amber-100 dark:bg-amber-950/60',
    accentText: 'text-amber-800 dark:text-amber-300',
    initials: 'DM',
    docsHint: 'Informe a chave de integração Onvio / Domínio Atendimento.',
    needsCompanyCode: true,
  },
  {
    key: 'questor',
    name: 'Questor Zen',
    tagline: 'Envio automatizado de documentos fiscais e relatórios mensais ao Questor.',
    badge: 'Questor',
    accentBg: 'bg-emerald-100 dark:bg-emerald-950/60',
    accentText: 'text-emerald-700 dark:text-emerald-300',
    initials: 'QZ',
    docsHint: 'Cole o Token de acesso do portal Questor Zen do contador.',
  },
  {
    key: 'alterdata',
    name: 'Alterdata Pack',
    tagline: 'Conexão direta com o Escrita Fiscal Alterdata via Pack / Karoo.',
    badge: 'Alterdata',
    accentBg: 'bg-rose-100 dark:bg-rose-950/60',
    accentText: 'text-rose-700 dark:text-rose-300',
    initials: 'AL',
    docsHint: 'Informe a chave de integração Alterdata fornecida pela contabilidade.',
  },
  {
    key: 'contabilizei',
    name: 'Contabilizei',
    tagline: 'Exportação padronizada de XMLs e extrato financeiro para clientes Contabilizei.',
    badge: 'Contabilidade Online',
    accentBg: 'bg-teal-100 dark:bg-teal-950/60',
    accentText: 'text-teal-700 dark:text-teal-300',
    initials: 'CZ',
    docsHint: 'Informe o e-mail ou token de importação fiscal da sua conta Contabilizei.',
  },
  {
    key: 'contabilivre',
    name: 'Contabilivre',
    tagline: 'Envio integrado de XMLs fiscais, notas emitidas e relatórios mensais para a Contabilivre.',
    badge: 'Contabilidade Online',
    accentBg: 'bg-emerald-100 dark:bg-emerald-950/60',
    accentText: 'text-emerald-700 dark:text-emerald-300',
    initials: 'CL',
    docsHint: 'Informe o token de integração ou chave de acesso gerada no portal da Contabilivre.',
    needsCompanyCode: true,
  },
];

export const FILE_GROUPS: {
  key: 'xml' | 'relatorios' | 'outros';
  title: string;
  subtitle: string;
  items: { key: string; label: string; format: string }[];
}[] = [
  {
    key: 'xml',
    title: 'XML',
    subtitle: 'Arquivos fiscais originais autorizados na SEFAZ (compactados em .ZIP por competência)',
    items: [
      { key: 'xml_nfce_saida', label: 'NFC-e de saída', format: 'XML' },
      { key: 'xml_nfe_saida', label: 'NF-e de saída', format: 'XML' },
      { key: 'xml_nfe_entrada', label: 'NF-e de entrada', format: 'XML' },
    ],
  },
  {
    key: 'relatorios',
    title: 'Relatórios',
    subtitle: 'Planilhas consolidadas de movimentação financeira, fiscal e estoque',
    items: [
      { key: 'rel_estoque', label: 'Estoque', format: 'CSV / XLSX' },
      { key: 'rel_contas_pagar', label: 'Contas a pagar', format: 'CSV / XLSX' },
      { key: 'rel_contas_receber', label: 'Contas a receber', format: 'CSV / XLSX' },
      { key: 'rel_pagamentos', label: 'Pagamentos', format: 'CSV / XLSX' },
      { key: 'rel_recebimentos', label: 'Recebimentos', format: 'CSV / XLSX' },
      { key: 'rel_nfse', label: 'NFS-e', format: 'CSV / PDF' },
      { key: 'rel_nfe_entrada', label: 'NF-e Entrada', format: 'CSV / PDF' },
      { key: 'rel_nfe_saida', label: 'NF-e Saída', format: 'CSV / PDF' },
      { key: 'rel_nfce', label: 'NFC-e', format: 'CSV / PDF' },
    ],
  },
  {
    key: 'outros',
    title: 'Outros',
    subtitle: 'Arquivos magnéticos exigidos pela escrituração fiscal estadual e federal',
    items: [
      { key: 'out_sped_fiscal', label: 'Arquivo auxiliar do SPED Fiscal', format: 'TXT (EFD)' },
      { key: 'out_sintegra', label: 'Arquivo Sintegra', format: 'TXT' },
    ],
  },
];

export const DEFAULT_SELECTED_FILES: Record<string, boolean> = {
  xml_nfce_saida: true,
  xml_nfe_saida: true,
  xml_nfe_entrada: true,
  rel_estoque: false,
  rel_contas_pagar: true,
  rel_contas_receber: true,
  rel_pagamentos: false,
  rel_recebimentos: false,
  rel_nfse: false,
  rel_nfe_entrada: true,
  rel_nfe_saida: true,
  rel_nfce: true,
  out_sped_fiscal: false,
  out_sintegra: false,
};

export const EMPTY_CONTABILIDADE: Omit<ContabilidadeSettings, 'store_id'> = {
  accountant_name: '',
  accountant_document: '',
  accountant_email: '',
  accountant_whatsapp: '',
  zip: '',
  city: '',
  state: '',
  district: '',
  street: '',
  number: '',
  complement: '',
  integrations: {},
  auto_send_enabled: false,
  schedule_frequency: 'mensal',
  schedule_weekday: 1,
  schedule_monthday: 5,
  selected_files: { ...DEFAULT_SELECTED_FILES },
  last_sent_at: null,
};

export async function getContabilidadeSettings(storeId: string): Promise<ContabilidadeSettings> {
  const { data, error } = await sb
    .from('gestor_contabilidade_settings')
    .select('*')
    .eq('store_id', storeId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return { store_id: storeId, ...EMPTY_CONTABILIDADE };

  return {
    store_id: storeId,
    accountant_name: data.accountant_name ?? '',
    accountant_document: data.accountant_document ?? '',
    accountant_email: data.accountant_email ?? '',
    accountant_whatsapp: data.accountant_whatsapp ?? '',
    zip: data.zip ?? '',
    city: data.city ?? '',
    state: data.state ?? '',
    district: data.district ?? '',
    street: data.street ?? '',
    number: data.number ?? '',
    complement: data.complement ?? '',
    integrations: (data.integrations && typeof data.integrations === 'object') ? data.integrations : {},
    auto_send_enabled: Boolean(data.auto_send_enabled),
    schedule_frequency: data.schedule_frequency === 'semanal' ? 'semanal' : 'mensal',
    schedule_weekday: Number(data.schedule_weekday ?? 1),
    schedule_monthday: Number(data.schedule_monthday ?? 5),
    selected_files: { ...DEFAULT_SELECTED_FILES, ...(data.selected_files || {}) },
    last_sent_at: data.last_sent_at ?? null,
  };
}

export function validateManualAccountant(s: Omit<ContabilidadeSettings, 'store_id'>): string | null {
  if (!s.accountant_name.trim()) return 'Informe o nome do contador.';
  const doc = onlyDigits(s.accountant_document);
  if (!doc) return 'Informe o CPF ou CNPJ do contador.';
  if (doc.length === 11 && !isValidCpf(doc)) return 'CPF do contador inválido.';
  if (doc.length === 14 && !isValidCnpj(doc)) return 'CNPJ do contador inválido.';
  if (doc.length !== 11 && doc.length !== 14) return 'CPF deve ter 11 dígitos ou CNPJ 14 dígitos.';
  if (!s.accountant_email.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.accountant_email.trim())) {
    return 'Informe um e-mail válido para o contador.';
  }
  return null;
}

export async function saveContabilidadeSettings(
  storeId: string,
  settings: Omit<ContabilidadeSettings, 'store_id'>,
): Promise<void> {
  const row = {
    store_id: storeId,
    accountant_name: settings.accountant_name.trim() || null,
    accountant_document: onlyDigits(settings.accountant_document) || null,
    accountant_email: settings.accountant_email.trim().toLowerCase() || null,
    accountant_whatsapp: onlyDigits(settings.accountant_whatsapp) || null,
    zip: onlyDigits(settings.zip) || null,
    city: settings.city.trim() || null,
    state: settings.state.trim().toUpperCase() || null,
    district: settings.district.trim() || null,
    street: settings.street.trim() || null,
    number: settings.number.trim() || null,
    complement: settings.complement.trim() || null,
    integrations: settings.integrations || {},
    auto_send_enabled: Boolean(settings.auto_send_enabled),
    schedule_frequency: settings.schedule_frequency,
    schedule_weekday: Number(settings.schedule_weekday),
    schedule_monthday: Number(settings.schedule_monthday),
    selected_files: settings.selected_files || DEFAULT_SELECTED_FILES,
    updated_at: new Date().toISOString(),
  };

  const { error } = await sb
    .from('gestor_contabilidade_settings')
    .upsert(row, { onConflict: 'store_id' });
  if (error) throw new Error(error.message);
}

