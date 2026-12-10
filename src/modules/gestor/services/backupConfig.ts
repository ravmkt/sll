import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export type BackupFrequency = 'diario' | 'semanal' | 'mensal';

export interface DestinationConfig {
  active: boolean;
  folder?: string;
  account_email?: string;
  access_token?: string;
  refresh_token?: string;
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
  folderLabel?: string;
  folderPlaceholder?: string;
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
    name: 'Nuvem SLL (Restauração Rápida)',
    tagline: 'Mantém os pontos de restauração salvos na lista abaixo para restaurar com 1 clique. Consome espaço do seu plano.',
    badge: 'Nativo · 1 Clique',
    accentBg: 'bg-sky-100 dark:bg-sky-950/60',
    accentText: 'text-sky-700 dark:text-sky-300',
    initials: 'SLL',
    isNative: true,
  },
  {
    key: 'local_folder',
    name: 'Computador / HD Externo / Rede',
    tagline: 'Grava no PC ou HD externo. Se o PC estiver desligado no horário agendado, salva assim que você abrir o sistema.',
    badge: 'Local / Servidor',
    accentBg: 'bg-slate-200 dark:bg-slate-800',
    accentText: 'text-slate-800 dark:text-slate-200',
    initials: 'HD',
    folderLabel: 'Nome ou caminho de referência da pasta',
    folderPlaceholder: 'Ex.: Backups-SLL (HD Externo)',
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
    needsToken: false,
    tokenHelp: 'Clique em "Conectar com Google Drive" para autorizar sua conta com 1 clique (renovação automática).',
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
    needsToken: false,
    tokenHelp: 'Clique em "Conectar com Dropbox" para autorizar sua conta com 1 clique (renovação automática).',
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
    needsToken: false,
    tokenHelp: 'Clique em "Conectar com OneDrive" para autorizar sua conta Microsoft com 1 clique (renovação automática).',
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
    sll_cloud: { active: true },
    local_folder: { active: false, folder: 'Downloads / Pasta Local' },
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

/** Busca paginada para garantir que lojas com mais de 1.000 produtos/variações/clientes tenham 100% dos registros no backup. */
async function fetchAllRows(table: string, storeId: string, orderCol?: string): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    let q = sb.from(table).select('*').eq('store_id', storeId).range(from, from + 999);
    if (orderCol) q = q.order(orderCol, { ascending: false });
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) break;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

/** Verifica se existe um backup agendado vencido (ex: agendado para domingo e o usuário ligou o PC na segunda). */
export function isScheduledBackupOverdue(s: Omit<BackupSettings, 'store_id'>): boolean {
  if (!s.enabled) return false;
  const now = new Date();
  const [hh, mm] = (s.schedule_time || '03:00').split(':').map((n) => Number(n) || 0);

  const scheduledToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0);
  let targetSlot = new Date(scheduledToday);

  if (s.frequency === 'diario') {
    if (now < scheduledToday) targetSlot.setDate(targetSlot.getDate() - 1);
  } else if (s.frequency === 'semanal') {
    const diffDays = (now.getDay() - s.weekday + 7) % 7;
    targetSlot.setDate(targetSlot.getDate() - diffDays);
    if (diffDays === 0 && now < scheduledToday) {
      targetSlot.setDate(targetSlot.getDate() - 7);
    }
  } else if (s.frequency === 'mensal') {
    targetSlot = new Date(now.getFullYear(), now.getMonth(), Math.min(28, Math.max(1, s.monthday)), hh, mm, 0);
    if (now < targetSlot) {
      targetSlot = new Date(now.getFullYear(), now.getMonth() - 1, Math.min(28, Math.max(1, s.monthday)), hh, mm, 0);
    }
  }

  if (!s.last_backup_at) return now >= targetSlot;
  return new Date(s.last_backup_at).getTime() < targetSlot.getTime();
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
    .limit(30);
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

/** Recalcula o espaço total ocupado pelos backups na Nuvem SLL e atualiza o consumo do plano da loja. */
async function syncBackupStorageUsage(storeId: string, retentionCount: number): Promise<number> {
  const { data: allHist } = await sb
    .from('gestor_backup_history')
    .select('id, size_bytes, snapshot_data')
    .eq('store_id', storeId)
    .order('created_at', { ascending: false });

  const list = (allHist || []) as any[];
  // Aplica retenção: apaga snapshots excedentes além do limite configurado para liberar espaço do plano
  if (list.length > retentionCount) {
    const toDeleteIds = list.slice(retentionCount).map((x) => x.id);
    await sb.from('gestor_backup_history').delete().in('id', toDeleteIds);
  }

  const kept = list.slice(0, retentionCount);
  const totalBackupBytes = kept.reduce(
    (acc, item) => acc + (item.snapshot_data ? Number(item.size_bytes || 0) : 0),
    0,
  );

  // Atualiza storage_used_bytes somando o uso atual de mídia/builder se existir
  try {
    const { data: st } = await sb
      .from('stores')
      .select('builder_storage_bytes')
      .eq('id', storeId)
      .maybeSingle();
    const baseBytes = Number(st?.builder_storage_bytes || 0);
    await sb
      .from('stores')
      .update({ storage_used_bytes: baseBytes + totalBackupBytes })
      .eq('id', storeId);
  } catch {
    /* segue sem bloquear */
  }

  return totalBackupBytes;
}

let localDirectoryHandle: any = null;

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

export async function dispatchBackupToCloud(
  destinationKey: string,
  config: DestinationConfig,
  fileName: string,
  jsonStr: string,
  storeId?: string,
): Promise<{ ok: boolean; message: string }> {
  const { data, error } = await supabase.functions.invoke('gestor-cloud-backup', {
    body: {
      store_id: storeId,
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

export async function runManualBackup(
  storeId: string,
  settings: Omit<BackupSettings, 'store_id'>,
  downloadLocal = true,
  triggerType: 'manual' | 'scheduled' = 'manual',
): Promise<{ item: BackupHistoryItem; cloudMessages: string[] }> {
  const inc = settings.included_modules;
  const tables: Record<string, any[]> = {};
  const summary: Record<string, number> = {};

  if (inc.produtos) {
    try {
      const [prods, vars] = await Promise.all([
        fetchAllRows('products', storeId),
        fetchAllRows('product_variants', storeId),
      ]);
      tables.products = prods;
      tables.product_variants = vars;
      summary.produtos = prods.length;
      summary.variacoes = vars.length;
    } catch {
      tables.products = [];
      tables.product_variants = [];
    }
  }

  if (inc.clientes) {
    try {
      const custs = await fetchAllRows('customers', storeId);
      tables.customers = custs;
      summary.clientes = custs.length;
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
      const orders = await fetchAllRows('orders', storeId, 'created_at');
      tables.orders = orders;
      summary.pedidos = orders.length;
    } catch {
      tables.orders = [];
    }
  }

  if (inc.notas_fiscais) {
    try {
      const notas = await fetchAllRows('gestor_nf_notas', storeId);
      tables.notas_fiscais = notas;
      summary.notas_fiscais = notas.length;
    } catch {
      tables.notas_fiscais = [];
    }
  }

  if (inc.suprimentos) {
    try {
      const [sp, rc] = await Promise.all([
        fetchAllRows('gestor_supplies', storeId),
        fetchAllRows('gestor_product_recipes', storeId),
      ]);
      tables.supplies = sp;
      tables.recipes = rc;
      summary.suprimentos = sp.length;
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
  const saveOnSllCloud = settings.destinations.sll_cloud?.active !== false;

  if (saveOnSllCloud) {
    activeDests.push('Nuvem SLL');
  }

  for (const key of ['google_drive', 'dropbox', 'onedrive', 's3_custom']) {
    const cfg = settings.destinations[key];
    if (cfg?.active) {
      const res = await dispatchBackupToCloud(key, cfg, fileName, jsonStr, storeId);
      const label = BACKUP_DESTINATIONS.find((d) => d.key === key)?.name || key;
      if (res.ok) {
        activeDests.push(label);
        cloudMessages.push(`${label}: enviado`);
      } else {
        cloudMessages.push(`${label}: ${res.message}`);
      }
    }
  }

  if (settings.destinations.local_folder?.active) {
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
      trigger_type: triggerType,
      status: 'completed',
      destination: destLabel,
      file_name: fileName,
      size_bytes: sizeBytes,
      records_count: totalRecords,
      modules_summary: summary,
      // Só armazena o snapshot no banco (consumindo plano) se Nuvem SLL estiver ativada
      snapshot_data: saveOnSllCloud ? snapshot : null,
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

  await syncBackupStorageUsage(storeId, settings.retention_count || 10);

  return { item: histRow as BackupHistoryItem, cloudMessages };
}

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

export async function startGoogleDriveOAuth(): Promise<void> {
  const { data, error } = await supabase.functions.invoke('gestor-cloud-backup', {
    body: { action: 'google_oauth_config' },
  });
  if (error) {
    throw new Error(`Falha ao chamar gestor-cloud-backup: ${error.message}`);
  }
  if (!data?.client_id) {
    throw new Error('GOOGLE_CLIENT_ID vazio na Edge Function. Verifique os secrets no Supabase.');
  }
  const redirectUri = `${window.location.origin}/dashboard/modules/gestor/config-backup`;
  const params = new URLSearchParams({
    client_id: data.client_id,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email',
    access_type: 'offline',
    prompt: 'consent',
    state: 'sll_gdrive_oauth',
  });
  window.location.href = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function finishGoogleDriveOAuth(code: string, storeId?: string): Promise<{ access_token: string; refresh_token: string; email: string }> {
  const redirectUri = `${window.location.origin}/dashboard/modules/gestor/config-backup`;
  const { data, error } = await supabase.functions.invoke('gestor-cloud-backup', {
    body: { action: 'google_oauth_exchange', code, redirect_uri: redirectUri, store_id: storeId || undefined },
  });
  if (error || data?.error || !data?.access_token) {
    throw new Error(data?.error || error?.message || 'Não foi possível concluir a conexão com o Google Drive.');
  }
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token || '',
    email: data.email || '',
  };
}





export async function startDropboxOAuth(): Promise<void> {
  const { data, error } = await supabase.functions.invoke('gestor-cloud-backup', {
    body: { action: 'dropbox_oauth_config' },
  });
  if (error) throw new Error(`Falha ao chamar gestor-cloud-backup: ${error.message}`);
  if (!data?.client_id) throw new Error('DROPBOX_CLIENT_ID vazio na Edge Function. Verifique os secrets no Supabase.');
  const redirectUri = `${window.location.origin}/dashboard/modules/gestor/config-backup`;
  const params = new URLSearchParams({
    client_id: data.client_id,
    redirect_uri: redirectUri,
    response_type: 'code',
    token_access_type: 'offline',
    scope: 'files.content.write',
    state: 'sll_dropbox_oauth',
  });
  window.location.href = `https://www.dropbox.com/oauth2/authorize?${params.toString()}`;
}

export async function startOneDriveOAuth(): Promise<void> {
  const { data, error } = await supabase.functions.invoke('gestor-cloud-backup', {
    body: { action: 'onedrive_oauth_config' },
  });
  if (error) throw new Error(`Falha ao chamar gestor-cloud-backup: ${error.message}`);
  if (!data?.client_id) throw new Error('MS_CLIENT_ID vazio na Edge Function. Verifique os secrets no Supabase.');
  const redirectUri = `${window.location.origin}/dashboard/modules/gestor/config-backup`;
  const params = new URLSearchParams({
    client_id: data.client_id,
    redirect_uri: redirectUri,
    response_type: 'code',
    response_mode: 'query',
    prompt: 'select_account',
    scope: 'Files.ReadWrite offline_access user.read',
    state: 'sll_onedrive_oauth',
  });
  window.location.href = `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${params.toString()}`;
}

export async function finishDropboxOAuth(code: string, storeId?: string): Promise<{ access_token: string; refresh_token: string; email: string }> {
  const redirectUri = `${window.location.origin}/dashboard/modules/gestor/config-backup`;
  const { data, error } = await supabase.functions.invoke('gestor-cloud-backup', {
    body: { action: 'dropbox_oauth_exchange', code, redirect_uri: redirectUri, store_id: storeId || undefined },
  });
  if (error || data?.error || !data?.access_token) {
    throw new Error(data?.error || error?.message || 'Nao foi possivel concluir a conexao com o Dropbox.');
  }
  return { access_token: data.access_token, refresh_token: data.refresh_token || '', email: data.email || '' };
}

export async function finishOneDriveOAuth(code: string, storeId?: string): Promise<{ access_token: string; refresh_token: string; email: string }> {
  const redirectUri = `${window.location.origin}/dashboard/modules/gestor/config-backup`;
  const { data, error } = await supabase.functions.invoke('gestor-cloud-backup', {
    body: { action: 'onedrive_oauth_exchange', code, redirect_uri: redirectUri, store_id: storeId || undefined },
  });
  if (error || data?.error || !data?.access_token) {
    throw new Error(data?.error || error?.message || 'Nao foi possivel concluir a conexao com o OneDrive.');
  }
  return { access_token: data.access_token, refresh_token: data.refresh_token || '', email: data.email || '' };
}