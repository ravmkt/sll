import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export type BackupFrequency = 'diario' | 'semanal' | 'mensal';

export interface DestinationConfig {
  active: boolean;
  folder?: string;
  account_email?: string;
  access_token?: string;
  bucket?: string;
  endpoint?: string;
  updated_at?: string;
}

export interface BackupSettings {
  store_id: string;
  enabled: boolean;
  frequency: BackupFrequency;
  weekday: number;
  monthday: number;
  schedule_time: string;
  retention_count: number;
  included_modules: Record<string, boolean>;
  destinations: Record<string, DestinationConfig>;
  last_backup_at: string | null;
  last_backup_size_bytes: number | null;
  last_backup_records: number | null;
  last_backup_destination: string | null;
}

export interface BackupHistoryItem {
  id: string;
  store_id: string;
  trigger_type: 'manual' | 'scheduled';
  status: 'completed' | 'failed';
  destination: string;
  file_name: string;
  size_bytes: number;
  records_count: number;
  modules_summary: Record<string, number>;
  snapshot_data?: any;
  created_at: string;
}

export interface BackupDestinationMeta {
  key: string;
  name: string;
  tagline: string;
  badge: string;
  accentBg: string;
  accentText: string;
  initials: string;
  folderLabel: string;
  folderPlaceholder: string;
  needsToken?: boolean;
  tokenLabel?: string;
  isS3?: boolean;
  isNative?: boolean;
}

export const BACKUP_DESTINATIONS: BackupDestinationMeta[] = [
  {
    key: 'sll_cloud',
    name: 'Cofre SLL Cloud',
    tagline: 'Armazenamento redundante dentro da própria infraestrutura segura do SLL Hub.',
    badge: 'Nativo · Inclusivo',
    accentBg: 'bg-sky-100 dark:bg-sky-950/60',
    accentText: 'text-sky-700 dark:text-sky-300',
    initials: 'SLL',
    folderLabel: 'Diretório no Cofre',
    folderPlaceholder: '/backups-sll',
    isNative: true,
  },
  {
    key: 'google_drive',
    name: 'Google Drive',
    tagline: 'Envia uma cópia automática em JSON/ZIP direto para uma pasta do seu Google Drive.',
    badge: 'Google Workspace',
    accentBg: 'bg-emerald-100 dark:bg-emerald-950/60',
    accentText: 'text-emerald-700 dark:text-emerald-300',
    initials: 'GD',
    folderLabel: 'Nome da Pasta no Google Drive',
    folderPlaceholder: 'SLL Hub Backups',
    needsToken: true,
    tokenLabel: 'E-mail da conta Google ou Token OAuth',
  },
  {
    key: 'dropbox',
    name: 'Dropbox',
    tagline: 'Sincroniza automaticamente os snapshots do Gestor na sua conta Dropbox.',
    badge: 'Cloud Sync',
    accentBg: 'bg-indigo-100 dark:bg-indigo-950/60',
    accentText: 'text-indigo-700 dark:text-indigo-300',
    initials: 'DB',
    folderLabel: 'Caminho da Pasta no Dropbox',
    folderPlaceholder: '/SLL Hub Backups',
    needsToken: true,
    tokenLabel: 'Access Token do App Dropbox',
  },
  {
    key: 'onedrive',
    name: 'Microsoft OneDrive',
    tagline: 'Backup automatizado para contas Microsoft 365 / OneDrive pessoal ou empresarial.',
    badge: 'Microsoft 365',
    accentBg: 'bg-cyan-100 dark:bg-cyan-950/60',
    accentText: 'text-cyan-700 dark:text-cyan-300',
    initials: 'OD',
    folderLabel: 'Pasta no OneDrive',
    folderPlaceholder: 'SLL Hub Backups',
    needsToken: true,
    tokenLabel: 'E-mail Microsoft ou Token de Acesso',
  },
  {
    key: 's3_custom',
    name: 'Amazon S3 / Cloudflare R2',
    tagline: 'Para empresas que mantêm bucket S3 próprio ou storage compatível para retenção longa.',
    badge: 'S3 Compatible',
    accentBg: 'bg-amber-100 dark:bg-amber-950/60',
    accentText: 'text-amber-800 dark:text-amber-300',
    initials: 'S3',
    folderLabel: 'Prefixo / Pasta no Bucket',
    folderPlaceholder: 'backups/gestor/',
    isS3: true,
  },
];

export const BACKUP_MODULES: { key: string; label: string; desc: string }[] = [
  { key: 'produtos', label: 'Produtos & Variações', desc: 'Catálogo, SKUs, preços, custos, NCM e saldos de estoque' },
  { key: 'clientes', label: 'Clientes', desc: 'Cadastro completo, CPF/CNPJ, endereços e contatos' },
  { key: 'fornecedores', label: 'Fornecedores', desc: 'Fornecedores cadastrados, prazos e condições' },
  { key: 'pedidos', label: 'Pedidos & Vendas', desc: 'Histórico de pedidos, itens e status' },
  { key: 'notas_fiscais', label: 'Notas Fiscais', desc: 'Registros de NF-e/NFC-e, chaves e inutilizações' },
  { key: 'suprimentos', label: 'Suprimentos & Receitas', desc: 'Insumos, saldos de matéria-prima e fichas técnicas' },
  { key: 'configuracoes', label: 'Configurações Gerais', desc: 'Dados da empresa, regras fiscais e contabilidade' },
];

export const DEFAULT_BACKUP_MODULES: Record<string, boolean> = {
  produtos: true,
  clientes: true,
  fornecedores: true,
  pedidos: true,
  notas_fiscais: true,
  suprimentos: true,
  configuracoes: true,
};

export const EMPTY_BACKUP_SETTINGS: Omit<BackupSettings, 'store_id'> = {
  enabled: false,
  frequency: 'semanal',
  weekday: 0,
  monthday: 1,
  schedule_time: '03:00',
  retention_count: 10,
  included_modules: { ...DEFAULT_BACKUP_MODULES },
  destinations: {
    sll_cloud: { active: true, folder: '/backups-sll' },
    google_drive: { active: false, folder: 'SLL Hub Backups' },
    dropbox: { active: false, folder: '/SLL Hub Backups' },
    onedrive: { active: false, folder: 'SLL Hub Backups' },
    s3_custom: { active: false, bucket: '', endpoint: '' },
  },
  last_backup_at: null,
  last_backup_size_bytes: null,
  last_backup_records: null,
  last_backup_destination: null,
};

export function fmtBytes(bytes: number | null | undefined): string {
  const b = Number(bytes || 0);
  if (b <= 0) return '0 KB';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

export async function getBackupSettings(storeId: string): Promise<BackupSettings> {
  const { data, error } = await sb
    .from('gestor_backup_settings')
    .select('*')
    .eq('store_id', storeId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return { store_id: storeId, ...EMPTY_BACKUP_SETTINGS };

  return {
    store_id: storeId,
    enabled: Boolean(data.enabled),
    frequency: (['diario', 'semanal', 'mensal'].includes(data.frequency) ? data.frequency : 'semanal') as BackupFrequency,
    weekday: Number(data.weekday ?? 0),
    monthday: Number(data.monthday ?? 1),
    schedule_time: data.schedule_time || '03:00',
    retention_count: Number(data.retention_count ?? 10),
    included_modules: { ...DEFAULT_BACKUP_MODULES, ...(data.included_modules || {}) },
    destinations: { ...EMPTY_BACKUP_SETTINGS.destinations, ...(data.destinations || {}) },
    last_backup_at: data.last_backup_at ?? null,
    last_backup_size_bytes: data.last_backup_size_bytes != null ? Number(data.last_backup_size_bytes) : null,
    last_backup_records: data.last_backup_records != null ? Number(data.last_backup_records) : null,
    last_backup_destination: data.last_backup_destination ?? null,
  };
}

export async function saveBackupSettings(
  storeId: string,
  settings: Omit<BackupSettings, 'store_id'>,
): Promise<void> {
  const { error } = await sb.from('gestor_backup_settings').upsert(
    {
      store_id: storeId,
      enabled: Boolean(settings.enabled),
      frequency: settings.frequency,
      weekday: Number(settings.weekday),
      monthday: Number(settings.monthday),
      schedule_time: settings.schedule_time || '03:00',
      retention_count: Math.max(1, Math.min(100, Number(settings.retention_count || 10))),
      included_modules: settings.included_modules,
      destinations: settings.destinations,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'store_id' },
  );
  if (error) throw new Error(error.message);
}

export async function listBackupHistory(storeId: string): Promise<BackupHistoryItem[]> {
  const { data, error } = await sb
    .from('gestor_backup_history')
    .select('id, store_id, trigger_type, status, destination, file_name, size_bytes, records_count, modules_summary, created_at')
    .eq('store_id', storeId)
    .order('created_at', { ascending: false })
    .limit(25);
  if (error) throw new Error(error.message);
  return ((data || []) as any[]).map((r) => ({
    ...r,
    size_bytes: Number(r.size_bytes ?? 0),
    records_count: Number(r.records_count ?? 0),
    modules_summary: r.modules_summary || {},
  }));
}

export async function getBackupSnapshot(historyId: string): Promise<any> {
  const { data, error } = await sb
    .from('gestor_backup_history')
    .select('snapshot_data, file_name')
    .eq('id', historyId)
    .single();
  if (error) throw new Error(error.message);
  return data;
}

/** Executa coleta real dos dados do Gestor da loja, gera arquivo JSON, salva no histórico e dispara download. */
export async function runManualBackup(
  storeId: string,
  settings: Omit<BackupSettings, 'store_id'>,
  downloadLocal = true,
): Promise<BackupHistoryItem> {
  const inc = settings.included_modules;
  const tables: Record<string, any[]> = {};
  const summary: Record<string, number> = {};

  if (inc.produtos) {
    const [p, v] = await Promise.all([
      sb.from('products').select('*').eq('store_id', storeId),
      sb.from('product_variants').select('*').eq('store_id', storeId),
    ]);
    tables.products = p.data || [];
    tables.product_variants = v.data || [];
    summary.produtos = tables.products.length;
    summary.variacoes = tables.product_variants.length;
  }

  if (inc.clientes) {
    const c = await sb.from('customers').select('*').eq('store_id', storeId);
    tables.customers = c.data || [];
    summary.clientes = tables.customers.length;
  }

  if (inc.fornecedores) {
    const sup = await sb.rpc('gestor_suppliers', { p_store: storeId }).catch(() => ({ data: [] }));
    tables.suppliers = sup.data || [];
    summary.fornecedores = tables.suppliers.length;
  }

  if (inc.pedidos) {
    const o = await sb.from('orders').select('*').eq('store_id', storeId).order('created_at', { ascending: false }).limit(2000);
    tables.orders = o.data || [];
    summary.pedidos = tables.orders.length;
  }

  if (inc.notas_fiscais) {
    const nf = await sb.from('gestor_nf_notas').select('*').eq('store_id', storeId).limit(2000);
    tables.notas_fiscais = nf.data || [];
    summary.notas_fiscais = tables.notas_fiscais.length;
  }

  if (inc.suprimentos) {
    const [sp, rc] = await Promise.all([
      sb.from('gestor_supplies').select('*').eq('store_id', storeId),
      sb.from('gestor_product_recipes').select('*').eq('store_id', storeId),
    ]);
    tables.supplies = sp.data || [];
    tables.recipes = rc.data || [];
    summary.suprimentos = tables.supplies.length;
  }

  if (inc.configuracoes) {
    const [nfCfg, contabCfg] = await Promise.all([
      sb.from('gestor_nf_settings').select('*').eq('store_id', storeId).maybeSingle(),
      sb.from('gestor_contabilidade_settings').select('*').eq('store_id', storeId).maybeSingle(),
    ]);
    tables.nf_settings = nfCfg.data ? [nfCfg.data] : [];
    tables.contabilidade_settings = contabCfg.data ? [contabCfg.data] : [];
    summary.configuracoes = tables.nf_settings.length + tables.contabilidade_settings.length;
  }

  const totalRecords = Object.values(summary).reduce((a, b) => a + b, 0);
  const now = new Date();
  const stamp = now.toISOString().replace(/[:T]/g, '-').slice(0, 16);
  const fileName = `sll-gestor-backup-${stamp}.json`;

  const snapshot = {
    meta: {
      app: 'SLL Hub — Gestor',
      version: '1.0',
      store_id: storeId,
      created_at: now.toISOString(),
      total_records: totalRecords,
      summary,
    },
    tables,
  };

  const jsonStr = JSON.stringify(snapshot, null, 2);
  const sizeBytes = new Blob([jsonStr]).size;

  const activeDests = Object.entries(settings.destinations)
    .filter(([, v]) => v?.active)
    .map(([k]) => k);
  const destLabel = activeDests.length > 0 ? activeDests.join(', ') : 'sll_cloud';

  const { data: histRow, error: histErr } = await sb
    .from('gestor_backup_history')
    .insert({
      store_id: storeId,
      trigger_type: 'manual',
      status: 'completed',
      destination: destLabel,
      file_name: fileName,
      size_bytes: sizeBytes,
      records_count: totalRecords,
      modules_summary: summary,
      snapshot_data: snapshot,
    })
    .select('id, store_id, trigger_type, status, destination, file_name, size_bytes, records_count, modules_summary, created_at')
    .single();
  if (histErr) throw new Error(histErr.message);

  await sb.from('gestor_backup_settings').upsert(
    {
      store_id: storeId,
      enabled: settings.enabled,
      frequency: settings.frequency,
      weekday: settings.weekday,
      monthday: settings.monthday,
      schedule_time: settings.schedule_time,
      retention_count: settings.retention_count,
      included_modules: settings.included_modules,
      destinations: settings.destinations,
      last_backup_at: now.toISOString(),
      last_backup_size_bytes: sizeBytes,
      last_backup_records: totalRecords,
      last_backup_destination: destLabel,
      updated_at: now.toISOString(),
    },
    { onConflict: 'store_id' },
  );

  if (downloadLocal) {
    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return histRow as BackupHistoryItem;
}

/** Restaura dados a partir de um objeto snapshot validado. */
export async function restoreBackupSnapshot(
  storeId: string,
  snapshot: any,
  selectedModules: Record<string, boolean>,
): Promise<number> {
  if (!snapshot || typeof snapshot !== 'object' || !snapshot.tables) {
    throw new Error('Arquivo de backup inválido ou corrompido.');
  }
  const t = snapshot.tables;
  let restored = 0;

  if (selectedModules.produtos && Array.isArray(t.products) && t.products.length > 0) {
    const rows = t.products.map((r: any) => ({ ...r, store_id: storeId }));
    const { error } = await sb.from('products').upsert(rows, { onConflict: 'id' });
    if (error) throw new Error(`Erro ao restaurar produtos: ${error.message}`);
    restored += rows.length;

    if (Array.isArray(t.product_variants) && t.product_variants.length > 0) {
      const vRows = t.product_variants.map((r: any) => ({ ...r, store_id: storeId }));
      await sb.from('product_variants').upsert(vRows, { onConflict: 'id' });
      restored += vRows.length;
    }
  }

  if (selectedModules.clientes && Array.isArray(t.customers) && t.customers.length > 0) {
    const rows = t.customers.map((r: any) => ({ ...r, store_id: storeId }));
    const { error } = await sb.from('customers').upsert(rows, { onConflict: 'id' });
    if (error) throw new Error(`Erro ao restaurar clientes: ${error.message}`);
    restored += rows.length;
  }

  if (selectedModules.suprimentos && Array.isArray(t.supplies) && t.supplies.length > 0) {
    const rows = t.supplies.map((r: any) => ({ ...r, store_id: storeId }));
    const { error } = await sb.from('gestor_supplies').upsert(rows, { onConflict: 'id' });
    if (error) throw new Error(`Erro ao restaurar suprimentos: ${error.message}`);
    restored += rows.length;
  }

  if (selectedModules.configuracoes) {
    if (Array.isArray(t.nf_settings) && t.nf_settings[0]) {
      await sb.from('gestor_nf_settings').upsert({ ...t.nf_settings[0], store_id: storeId }, { onConflict: 'store_id' });
      restored += 1;
    }
    if (Array.isArray(t.contabilidade_settings) && t.contabilidade_settings[0]) {
      await sb
        .from('gestor_contabilidade_settings')
        .upsert({ ...t.contabilidade_settings[0], store_id: storeId }, { onConflict: 'store_id' });
      restored += 1;
    }
  }

  return restored;
}
