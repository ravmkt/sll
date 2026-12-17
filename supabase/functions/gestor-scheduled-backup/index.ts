import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
};

const TZ = 'America/Sao_Paulo';

function nowInSP() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hour12: false,
  }).formatToParts(new Date());

  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const wkMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const year = Number(get('year'));
  const month = Number(get('month'));
  const day = Number(get('day'));
  const hour = Number(get('hour')) % 24;
  const minute = Number(get('minute'));
  const weekday = wkMap[get('weekday')] ?? 0;
  return { year, month, day, hour, minute, weekday };
}

/** Calcula o inicio do slot agendado mais recente (em timestamp UTC) no horario de Brasilia (-03:00). */
function lastDueSlotMs(cfg: any): number {
  const { year, month, day, weekday } = nowInSP();
  const [hh, mm] = String(cfg.schedule_time || '03:00').split(':').map((n) => Number(n) || 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  const makeSlot = (y: number, m: number, d: number) =>
    new Date(`${y}-${pad(m)}-${pad(d)}T${pad(hh)}:${pad(mm)}:00-03:00`).getTime();

  const nowMs = Date.now();
  const todaySlot = makeSlot(year, month, day);

  if (cfg.frequency === 'diario') {
    return nowMs >= todaySlot ? todaySlot : todaySlot - 86_400_000;
  }

  if (cfg.frequency === 'semanal') {
    const targetDay = Number(cfg.weekday ?? 0);
    let diffDays = (weekday - targetDay + 7) % 7;
    let slot = todaySlot - diffDays * 86_400_000;
    if (diffDays === 0 && nowMs < todaySlot) slot -= 7 * 86_400_000;
    return slot;
  }

  // mensal
  const targetMonthDay = Math.min(28, Math.max(1, Number(cfg.monthday ?? 1)));
  let slot = makeSlot(year, month, targetMonthDay);
  if (nowMs < slot) {
    const prevYear = month === 1 ? year - 1 : year;
    const prevMonth = month === 1 ? 12 : month - 1;
    slot = makeSlot(prevYear, prevMonth, targetMonthDay);
  }
  return slot;
}

function isDueNow(cfg: any): boolean {
  if (!cfg.enabled) return false;
  const slotMs = lastDueSlotMs(cfg);
  if (Date.now() < slotMs) return false;
  if (!cfg.last_backup_at) return true;
  return new Date(cfg.last_backup_at).getTime() < slotMs;
}

async function fetchAllRows(admin: any, table: string, storeId: string, orderCol?: string): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    let q = admin.from(table).select('*').eq('store_id', storeId).range(from, from + 999);
    if (orderCol) q = q.order(orderCol, { ascending: false });
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    if (!data || data.length === 0) break;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

async function syncRetentionAndUsage(admin: any, storeId: string, retentionCount: number): Promise<void> {
  const { data: allHist } = await admin
    .from('gestor_backup_history')
    .select('id, size_bytes, snapshot_data')
    .eq('store_id', storeId)
    .order('created_at', { ascending: false });

  const list = (allHist || []) as any[];
  if (list.length > retentionCount) {
    const toDeleteIds = list.slice(retentionCount).map((x) => x.id);
    await admin.from('gestor_backup_history').delete().in('id', toDeleteIds);
  }

  const kept = list.slice(0, retentionCount);
  const totalBackupBytes = kept.reduce(
    (acc, item) => acc + (item.snapshot_data ? Number(item.size_bytes || 0) : 0),
    0,
  );

  try {
    const { data: st } = await admin
      .from('stores')
      .select('builder_storage_bytes')
      .eq('id', storeId)
      .maybeSingle();
    const baseBytes = Number(st?.builder_storage_bytes || 0);
    await admin.from('stores').update({ storage_used_bytes: baseBytes + totalBackupBytes }).eq('id', storeId);
  } catch {
    /* nao bloqueia */
  }
}

async function runBackupForStore(admin: any, sbUrl: string, serviceKey: string, cfg: any) {
  const storeId = String(cfg.store_id);
  const inc = cfg.included_modules || {};
  const tables: Record<string, any[]> = {};
  const summary: Record<string, number> = {};

  if (inc.produtos !== false) {
    try {
      const [prods, vars] = await Promise.all([
        fetchAllRows(admin, 'products', storeId),
        fetchAllRows(admin, 'product_variants', storeId),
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

  if (inc.clientes !== false) {
    try {
      const custs = await fetchAllRows(admin, 'customers', storeId);
      tables.customers = custs;
      summary.clientes = custs.length;
    } catch {
      tables.customers = [];
    }
  }

  if (inc.fornecedores !== false) {
    try {
      const { data: supData } = await admin.rpc('gestor_suppliers', { p_store: storeId });
      tables.suppliers = Array.isArray(supData) ? supData : [];
      summary.fornecedores = tables.suppliers.length;
    } catch {
      tables.suppliers = [];
    }
  }

  if (inc.pedidos !== false) {
    try {
      const orders = await fetchAllRows(admin, 'orders', storeId, 'created_at');
      tables.orders = orders;
      summary.pedidos = orders.length;
    } catch {
      tables.orders = [];
    }
  }

  if (inc.notas_fiscais !== false) {
    try {
      const notas = await fetchAllRows(admin, 'gestor_nf_notas', storeId);
      tables.notas_fiscais = notas;
      summary.notas_fiscais = notas.length;
    } catch {
      tables.notas_fiscais = [];
    }
  }

  if (inc.suprimentos !== false) {
    try {
      const [sp, rc] = await Promise.all([
        fetchAllRows(admin, 'gestor_supplies', storeId),
        fetchAllRows(admin, 'gestor_product_recipes', storeId),
      ]);
      tables.supplies = sp;
      tables.recipes = rc;
      summary.suprimentos = sp.length;
    } catch {
      tables.supplies = [];
      tables.recipes = [];
    }
  }

  if (inc.configuracoes !== false) {
    try {
      const [nfCfg, contabCfg] = await Promise.all([
        admin.from('gestor_nf_settings').select('*').eq('store_id', storeId).maybeSingle(),
        admin.from('gestor_contabilidade_settings').select('*').eq('store_id', storeId).maybeSingle(),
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

  const jsonStr = JSON.stringify(snapshot);
  const sizeBytes = new TextEncoder().encode(jsonStr).byteLength;

  const dests = (cfg.destinations || {}) as Record<string, any>;
  const saveOnSllCloud = dests.sll_cloud?.active !== false;
  const activeDests: string[] = [];
  const cloudErrors: string[] = [];

  if (saveOnSllCloud) activeDests.push('Nuvem SLL');

  for (const provider of ['google_drive', 'dropbox', 'onedrive']) {
    const pCfg = dests[provider];
    if (!pCfg?.active) continue;
    try {
      const res = await fetch(`${sbUrl}/functions/v1/gestor-cloud-backup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${serviceKey}`,
        },
        body: JSON.stringify({
          store_id: storeId,
          provider,
          config: pCfg,
          file_name: fileName,
          content: jsonStr,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data?.error) {
        cloudErrors.push(`${provider}: ${data.error}`);
      } else {
        const label = provider === 'google_drive' ? 'Google Drive' : provider === 'dropbox' ? 'Dropbox' : 'OneDrive';
        activeDests.push(label);
      }
    } catch (e) {
      cloudErrors.push(`${provider}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const destLabel = activeDests.length > 0 ? activeDests.join(', ') : 'Nuvem SLL';

  await admin.from('gestor_backup_history').insert({
    store_id: storeId,
    trigger_type: 'scheduled',
    status: 'completed',
    destination: destLabel,
    file_name: fileName,
    size_bytes: sizeBytes,
    records_count: totalRecords,
    modules_summary: summary,
    snapshot_data: saveOnSllCloud ? snapshot : null,
  });

  await admin
    .from('gestor_backup_settings')
    .update({
      last_backup_at: now.toISOString(),
      last_backup_size_bytes: sizeBytes,
      last_backup_records: totalRecords,
      last_backup_destination: destLabel,
      updated_at: now.toISOString(),
    })
    .eq('store_id', storeId);

  await syncRetentionAndUsage(admin, storeId, Number(cfg.retention_count || 10));

  return { store_id: storeId, file_name: fileName, records: totalRecords, destination: destLabel, cloudErrors };
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const sbUrl = (Deno.env.get('SUPABASE_URL') || '').trim();
    const serviceKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
    const cronSecret = (Deno.env.get('BACKUP_CRON_SECRET') || '').trim();

    if (cronSecret) {
      const got = (req.headers.get('x-cron-secret') || '').trim();
      if (got !== cronSecret) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    const admin = createClient(sbUrl, serviceKey);
    const body = await req.json().catch(() => ({}));
    const force = Boolean(body?.force);
    const onlyStoreId = body?.store_id ? String(body.store_id) : null;

    let query = admin.from('gestor_backup_settings').select('*').eq('enabled', true);
    if (onlyStoreId) query = query.eq('store_id', onlyStoreId);

    const { data: rows, error } = await query;
    if (error) throw new Error(error.message);

    const executed: any[] = [];
    const skipped: string[] = [];

    for (const cfg of rows || []) {
      if (!force && !isDueNow(cfg)) {
        skipped.push(String(cfg.store_id));
        continue;
      }
      try {
        const res = await runBackupForStore(admin, sbUrl, serviceKey, cfg);
        executed.push(res);
      } catch (e) {
        executed.push({
          store_id: cfg.store_id,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    }

    return new Response(JSON.stringify({ ok: true, executed, skipped }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});