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
  tokenHelp?: string;
  isLocalFolder?: boolean;
  isWebhookOrS3?: boolean;
  isNative?: boolean;
}

export const BACKUP_DESTINATIONS: BackupDestinationMeta[] = [
  {
    key: 'sll_cloud',
    name: 'Nuvem SLL (Histórico)',
    tagline: 'Salva o backup dentro da própria conta do SLL Hub para restauração com 1 clique.',
    badge: 'Nativo · Inclusivo',
    accentBg: 'bg-sky-100 dark:bg-sky-950/60',
    accentText: 'text-sky-700 dark:text-sky-300',
    initials: 'SLL',
    folderLabel: 'Identificação do Armazenamento',
    folderPlaceholder: '/backups-sll',
    isNative: true,
  },
  {
    key: 'local_folder',
    name: 'Computador / HD Externo / Rede',
    tagline: 'Grava o arquivo direto em uma pasta do seu PC, HD externo ou servidor local da loja.',
    badge: 'Local / Servidor',
    accentBg: 'bg-slate-200 dark:bg-slate-800',
    accentText: 'text-slate-800 dark:text-slate-200',
    initials: 'HD',
    folderLabel: 'Caminho de referência (ex: D:\\Backups-SLL ou \\\\Servidor\\Backup)',
    folderPlaceholder: 'D:\\Backups-SLL',
    isLocalFolder: true,
  },
  {
    key: 'google_drive',
    name: 'Google Drive',
    tagline: 'Envia o arquivo JSON do backup direto para a sua conta Google Drive.',
    badge: 'Google Cloud',
    accentBg: 'bg-emerald-100 dark:bg-emerald-950/60',
    accentText: 'text-emerald-700 dark:text-emerald-300',
    initials: 'GD',
    folderLabel: 'Pasta de destino no Google Drive',
    folderPlaceholder: 'SLL Hub Backups',
    needsToken: true,
    tokenLabel: 'Access Token OAuth 2.0 (Google Drive API)',
    tokenHelp: 'Cole um token válido com escopo drive.file para envio automático via API.',
  },
  {
    key: 'dropbox',
    name: 'Dropbox',
    tagline: 'Faz upload automático do backup para uma pasta na sua conta Dropbox.',
    badge: 'Dropbox API',
    accentBg: 'bg-indigo-100 dark:bg-indigo-950/60',
    accentText: 'text-indigo-700 dark:text-indigo-300',
    initials: 'DB',
    folderLabel: 'Pasta no Dropbox (começando com /)',
    folderPlaceholder: '/SLL Hub Backups',
    needsToken: true,
    tokenLabel: 'Generated Access Token (App Dropbox)',
    tokenHelp: 'No Dropbox App Console (dropbox.com/developers), gere um token com permissão files.content.write.',
  },
  {
    key: 'onedrive',
    name: 'Microsoft OneDrive',
    tagline: 'Envia o arquivo de backup para a sua pasta do OneDrive pessoal ou corporativo.',
    badge: 'Microsoft 365',
    accentBg: 'bg-cyan-100 dark:bg-cyan-950/60',
    accentText: 'text-cyan-700 dark:text-cyan-300',
    initials: 'OD',
    folderLabel: 'Pasta no OneDrive',
    folderPlaceholder: 'SLL Hub Backups',
    needsToken: true,
    tokenLabel: 'Access Token Microsoft Graph (Files.ReadWrite)',
    tokenHelp: 'Token OAuth da Microsoft Graph API para gravação automática no OneDrive.',
  },
  {
    key: 's3_custom',
    name: 'Servidor Próprio / Webhook / S3',
    tagline: 'Envia o JSON do backup via HTTP POST (Webhook) para o servidor da loja, NAS ou API própria.',
    badge: 'Servidor / NAS',
    accentBg: 'bg-amber-100 dark:bg-amber-950/60',
    accentText: 'text-amber-800 dark:text-amber-300',
    initials: 'SRV',
    folderLabel: 'Pasta / Prefixo',
    folderPlaceholder: 'backups/gestor/',
    isWebhookOrS3: true,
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
    local_folder: { active: true, folder: 'Downloads / Pasta Local' },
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

// Referência em memória da pasta local escolhida pelo usuário (HD externo / rede / PC)
let localDirectoryHandle: any = null;

export function hasSelectedLocalDirectory(): boolean {
  return Boolean(localDirectoryHandle);
}

export function getSelectedLocalDirectoryName(): string | null {
  return localDirectoryHandle?.name || null;
}

export async function pickLocalBackupDirectory(): Promise<string> {
  const picker = (window as any).showDirectoryPicker;
  if (typeof picker !== 'function') {
    throw new Error('Seu navegador não permite selecionar pasta direta. O backup será baixado automaticamente na pasta Downloads.');
  }
  const handle = await picker({ mode: 'readwrite' });
  localDirectoryHandle = handle;
  return handle.name || 'Pasta selecionada';
}

async function writeToLocalDirectoryIfSelected(fileName: string, jsonStr: string): Promise<boolean> {
  if (!localDirectoryHandle) return false;
  try {
    const fileHandle = await localDirectoryHandle.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(jsonStr);
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

/** Dispara envio real do arquivo de backup para Google Drive, Dropbox, OneDrive ou Webhook/Servidor via Edge Function. */
export async function dispatchBackupToCloud(
  destinationKey: string,
  config: DestinationConfig,
  fileName: string,
  jsonStr: string,
): Promise<{ ok: boolean; message: string }> {
  const { data, error } = await supabase.functions.invoke('gestor-cloud-backup', {
    body: {
      provider: destinationKey,
      config,
      file_name: fileName,
      content: jsonStr,
    },
  });
  if (error) {
    return { ok: false, message: error.message || 'Falha ao conectar com o serviço de nuvem.' };
  }
  if (data?.error) {
    return { ok: false, message: String(data.error) };
  }
  return { ok: true, message: data?.message || 'Arquivo enviado com sucesso!' };
}

/** Executa coleta real dos dados do Gestor da loja, salva no histórico, envia às nuvens ativas e baixa/grava localmente. */
export async function runManualBackup(
  storeId: string,
  settings: Omit<BackupSettings, 'store_id'>,
  downloadLocal = true,
): Promise<{ item: BackupHistoryItem; cloudMessages: string[] }> {
  const inc = settings.included_modules;
  const tables: Record<string, any[]> = {};
  const summary: Record<string, number> = {};

  if (inc.produtos) {
    try {
      const [p, v] = await Promise.all([
        sb.from('products').select('*').eq('store_id', storeId),
        sb.from('product_variants').select('*').eq('store_id', storeId),
      ]);
      tables.products = p.data || [];
      tables.product_variants = v.data || [];
      summary.produtos = tables.products.length;
      summary.variacoes = tables.product_variants.length;
    } catch {
      tables.products = [];
      tables.product_variants = [];
    }
  }

  if (inc.clientes) {
    try {
      const c = await sb.from('customers').select('*').eq('store_id', storeId);
      tables.customers = c.data || [];
      summary.clientes = tables.customers.length;
    } catch {
      tables.customers = [];
    }
  }

  if (inc.fornecedores) {
    try {
      const { data: supData } = await sb.rpc('gestor_suppliers', { p_store: storeId });
      tables.suppliers = Array.isArray(supData) ? supData : [];
      summary.fornecedores = tables.suppliers.length;
    } catch {
      tables.suppliers = [];
    }
  }

  if (inc.pedidos) {
    try {
      const o = await sb.from('orders').select('*').eq('store_id', storeId).order('created_at', { ascending: false }).limit(2000);
      tables.orders = o.data || [];
      summary.pedidos = tables.orders.length;
    } catch {
      tables.orders = [];
    }
  }

  if (inc.notas_fiscais) {
    try {
      const nf = await sb.from('gestor_nf_notas').select('*').eq('store_id', storeId).limit(2000);
      tables.notas_fiscais = nf.data || [];
      summary.notas_fiscais = tables.notas_fiscais.length;
    } catch {
      tables.notas_fiscais = [];
    }
  }

  if (inc.suprimentos) {
    try {
      const [sp, rc] = await Promise.all([
        sb.from('gestor_supplies').select('*').eq('store_id', storeId),
        sb.from('gestor_product_recipes').select('*').eq('store_id', storeId),
      ]);
      tables.supplies = sp.data || [];
      tables.recipes = rc.data || [];
      summary.suprimentos = tables.supplies.length;
    } catch {
      tables.supplies = [];
      tables.recipes = [];
    }
  }

  if (inc.configuracoes) {
    try {
      const [nfCfg, contabCfg] = await Promise.all([
        sb.from('gestor_nf_settings').select('*').eq('store_id', storeId).maybeSingle(),
        sb.from('gestor_contabilidade_settings').select('*').eq('store_id', storeId).maybeSingle(),
      ]);
      tables.nf_settings = nfCfg.data ? [nfCfg.data] : [];
      tables.contabilidade_settings = contabCfg.data ? [contabCfg.data] : [];
      summary.configuracoes = tables.nf_settings.length + tables.contabilidade_settings.length;
    } catch {
      tables.nf_settings = [];
      tables.contabilidade_settings = [];
    }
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

  const activeDests: string[] = [];
  const cloudMessages: string[] = [];

  if (settings.destinations.sll_cloud?.active !== false) {
    activeDests.push('Nuvem SLL');
  }

  // Envio para nuvens externas ativas (Google Drive, Dropbox, OneDrive, Servidor/Webhook)
  for (const key of ['google_drive', 'dropbox', 'onedrive', 's3_custom']) {
    const cfg = settings.destinations[key];
    if (cfg?.active) {
      const res = await dispatchBackupToCloud(key, cfg, fileName, jsonStr);
      const label = BACKUP_DESTINATIONS.find((d) => d.key === key)?.name || key;
      if (res.ok) {
        activeDests.push(label);
        cloudMessages.push(`${label}: enviado`);
      } else {
        cloudMessages.push(`${label}: ${res.message}`);
      }
    }
  }

  // Grava na pasta local/HD externo escolhida ou faz download no computador
  if (settings.destinations.local_folder?.active || downloadLocal) {
    const writtenDirect = await writeToLocalDirectoryIfSelected(fileName, jsonStr);
    if (writtenDirect) {
      activeDests.push(`Pasta (${getSelectedLocalDirectoryName()})`);
    } else if (downloadLocal) {
      activeDests.push('Computador (Download)');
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
  }

  const destLabel = activeDests.length > 0 ? activeDests.join(', ') : 'Nuvem SLL';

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

  return { item: histRow as BackupHistoryItem, cloudMessages };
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
