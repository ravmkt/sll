import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const API = 'https://api.dooki.com.br/v2';
const INCLUDES = [
  'customer,items.sku,status,statuses,shipping_address,search,transactions',
  'customer,items.sku,status,statuses,shipping_address,search',
  'customer,items,status,statuses,shipping_address',
  'customer,items,status,shipping_address',
];
const KNOWN = new Set(['waiting_payment', 'paid', 'handling_products', 'shipped', 'delivered', 'cancelled']);

type Cred = { alias: string; token: string; secret: string };

async function yampi(c: Cred, path: string) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25000);
    try {
      const r = await fetch(`${API}/${encodeURIComponent(c.alias)}/${path}`, {
        signal: ctrl.signal,
        headers: { 'User-Token': c.token, 'User-Secret-Key': c.secret, Accept: 'application/json' },
      });
      if (!r.ok) {
        if (r.status === 401 || r.status === 403) throw new Error('Credenciais da Yampi recusadas.');
        const rawErr = (await r.text().catch(() => '')).slice(0, 200);
        const isRate = r.status === 429 || /\b1015\b|rate.?limit|too many requests/i.test(rawErr);
        if (attempt < 2 && (isRate || r.status === 502 || r.status === 503 || r.status === 504)) {
          const ra = Math.min(5000, Math.max(800, (Number(r.headers.get('retry-after')) || 1) * 1000));
          await new Promise((res) => setTimeout(res, ra));
          continue;
        }
        if (isRate) throw new Error(`Limite de requisições da Yampi atingido (429 / 1015): ${rawErr}`);
        throw new Error(`Erro ${r.status} na API da Yampi: ${rawErr}`);
      }
      return r.json();
    } catch (e) {
      if ((e as { name?: string })?.name === 'AbortError') {
        throw new Error('Tempo esgotado (timeout) ao comunicar com a Yampi.');
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Falha ao comunicar com a Yampi.');
}

async function getPage(c: Cred, page: number, limit: number) {
  let last: unknown = null;
  for (const inc of INCLUDES) {
    try {
      return { j: await yampi(c, `orders?include=${inc}&limit=${limit}&page=${page}`), inc };
    } catch (e) {
      last = e;
      if (e instanceof Error && /recusadas|429|1015|limite de requisi|timeout/i.test(e.message)) throw e;
    }
  }
  throw last;
}

const shape = (v: any): unknown => {
  if (Array.isArray(v)) return v.length ? [shape(v[0])] : [];
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)]));
  return v === null ? 'null' : typeof v;
};

const normDoc = (v: unknown): string => {
  const d = String(v ?? '').replace(/\D/g, '');
  if (d.length >= 9 && d.length <= 11) return d.padStart(11, '0');
  if (d.length >= 12 && d.length <= 14) return d.padStart(14, '0');
  return '';
};

type NormalizedMethod = 'credit' | 'debit' | 'pix' | 'boleto' | 'cash' | 'transfer' | 'other';

const cleanPattern = (text: string): string =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

const YAMPI_STRUCT_MAP: Record<string, NormalizedMethod> = {
  credit_card: 'credit',
  credit: 'credit',
  debit_card: 'debit',
  debit: 'debit',
  pix: 'pix',
  billet: 'boleto',
  boleto: 'boleto',
  bank_transfer: 'transfer',
  cash: 'cash',
};

const YAMPI_DICT_RULES: Array<{ test: RegExp; method: NormalizedMethod }> = [
  { test: /\bpix\b/, method: 'pix' },
  { test: /\b(boleto|billet|ticket)\b/, method: 'boleto' },
  { test: /\b(debito|debit)\b/, method: 'debit' },
  { test: /\b(credito|credit|visa|mastercard|master|elo|hipercard|amex|american express|diners|cabal)\b/, method: 'credit' },
  { test: /\b(transferencia|deposito bancario|ted|doc)\b/, method: 'transfer' },
  { test: /\b(dinheiro|cash|especie)\b/, method: 'cash' },
];

function normalizeYampiPayment(order: any, storeRules: Record<string, NormalizedMethod>) {
  const txList = order?.transactions?.data ?? order?.transactions ?? [];
  const tx = Array.isArray(txList) && txList.length > 0 ? txList[0] : null;
  const rawMethod = cleanPattern(String(tx?.payment_method ?? order?.search?.data?.payment_method ?? '')) || null;
  const gatewayName = tx?.gateway ? String(tx.gateway).trim() : null;
  const cardBrand = tx?.card_brand ?? tx?.credit_card_brand ?? null;
  const rawInst = tx?.installments;
  const installments =
    rawInst !== null && rawInst !== undefined && rawInst !== '' && Number.isInteger(Number(rawInst)) && Number(rawInst) >= 1
      ? Number(rawInst)
      : null;
  const rawPaymentName = String(tx?.payment_method_name ?? tx?.payment_method ?? order?.search?.data?.payment_method ?? '').trim() || 'não informado';
  const rawPattern = cleanPattern(rawPaymentName);

  if (rawMethod) {
    if (YAMPI_STRUCT_MAP[rawMethod]) {
      return {
        method: YAMPI_STRUCT_MAP[rawMethod],
        structured_method: rawMethod,
        raw_payment_name: rawPaymentName,
        raw_pattern: rawMethod,
        gateway_name: gatewayName,
        card_brand: cardBrand ? String(cardBrand).trim() : null,
        installments,
        source: tx?.payment_method ? 'structured' : 'dictionary',
        needs_review: false,
      };
    }
    if (storeRules[rawMethod]) {
      return {
        method: storeRules[rawMethod],
        structured_method: rawMethod,
        raw_payment_name: rawPaymentName,
        raw_pattern: rawMethod,
        gateway_name: gatewayName,
        card_brand: cardBrand ? String(cardBrand).trim() : null,
        installments,
        source: 'store_rule',
        needs_review: false,
      };
    }
    return {
      method: 'other' as NormalizedMethod,
      structured_method: rawMethod,
      raw_payment_name: rawPaymentName,
      raw_pattern: rawMethod,
      gateway_name: gatewayName,
      card_brand: cardBrand ? String(cardBrand).trim() : null,
      installments,
      source: 'unknown_structured_method',
      needs_review: true,
    };
  }

  if (!tx) {
    return {
      method: 'other' as NormalizedMethod,
      structured_method: null,
      raw_payment_name: 'não informado',
      raw_pattern: 'nao informado',
      gateway_name: null,
      card_brand: null,
      installments: null,
      source: 'legacy_missing_details',
      needs_review: false,
    };
  }

  if (rawPattern && storeRules[rawPattern]) {
    return {
      method: storeRules[rawPattern],
      structured_method: null,
      raw_payment_name: rawPaymentName,
      raw_pattern: rawPattern,
      gateway_name: gatewayName,
      card_brand: cardBrand ? String(cardBrand).trim() : null,
      installments,
      source: 'store_rule',
      needs_review: false,
    };
  }

  for (const rule of YAMPI_DICT_RULES) {
    if (rule.test.test(rawPattern)) {
      return {
        method: rule.method,
        structured_method: null,
        raw_payment_name: rawPaymentName,
        raw_pattern: rawPattern,
        gateway_name: gatewayName,
        card_brand: cardBrand ? String(cardBrand).trim() : null,
        installments,
        source: 'dictionary',
        needs_review: false,
      };
    }
  }

  return {
    method: 'other' as NormalizedMethod,
    structured_method: null,
    raw_payment_name: rawPaymentName,
    raw_pattern: rawPattern,
    gateway_name: gatewayName,
    card_brand: cardBrand ? String(cardBrand).trim() : null,
    installments,
    source: 'fallback_other',
    needs_review: true,
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { action, store_id, from_page = 1, pages = 3 } = await req.json();
    const url = Deno.env.get('SUPABASE_URL')!;
    const user = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: u } = await user.auth.getUser();
    if (!u?.user) return json({ error: 'Não autenticado.' }, 401);
    const { data: st } = await user.from('stores').select('id').eq('id', store_id).maybeSingle();
    if (!st) return json({ error: 'Sem acesso a esta loja.' }, 403);
    const { data: can } = await user.rpc('gestor_can', { p_store: store_id, p_area: 'configuracoes', p_action: 'editar' });
    if (!can) return json({ error: 'Sem permissão para importar.' }, 403);

    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: conn } = await admin.from('yampi_connections').select('alias,user_token,user_secret').eq('store_id', store_id).maybeSingle();
    if (!conn) return json({ error: 'Yampi não conectada.' }, 400);
    const c: Cred = { alias: conn.alias, token: conn.user_token, secret: conn.user_secret };

    if (action === 'probe') {
      const { j, inc } = await getPage(c, 1, 1);
      const o = (j.data || [])[0];
      let totalClientes: number | null = null;
      try {
        const cj = await yampi(c, 'customers?limit=1&page=1');
        const n = cj?.meta?.pagination?.total;
        totalClientes = n == null ? null : Number(n);
      } catch { /* endpoint indisponivel: segue sem a contagem de clientes */ }
      return json({
        include_usado: inc,
        total_pedidos: Number(j.meta?.pagination?.total || 0),
        total_clientes: totalClientes,
        estrutura_do_primeiro_pedido: o ? shape(o) : null,
      });
    }

    if (action === 'import_customers') {
      const span = Math.min(5, Math.max(1, Number(pages) || 3));
      const first = Math.max(1, Number(from_page) || 1);
      let next = first;
      let totalPages = first + span;
      const res = {
        processed: 0,
        created: 0,
        updated: 0,
        existing: 0,
        failed: 0,
        errors: [] as string[],
        skipped: [] as any[],
      };

      const phoneOf = (v: any): string => {
        if (v == null) return '';
        if (typeof v === 'object') return String(v.data?.full_number ?? v.full_number ?? v.formated_number ?? v.number ?? '');
        return String(v);
      };

      // Carrega índice da base atual normalizando CPF/CNPJ (apenas dígitos) e e-mail
      const existingRows: Record<string, any>[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await admin
          .from('customers')
          .select('id,name,email,phone,document,birth_date')
          .eq('store_id', store_id)
          .order('id')
          .range(from, from + 999);
        if (error) throw new Error(error.message);
        existingRows.push(...(data || []));
        if (!data || data.length < 1000) break;
      }

      const byDoc = new Map<string, Record<string, any>>();
      const byEmail = new Map<string, Record<string, any>>();
      for (const row of existingRows) {
        const d = normDoc(row.document);
        if (d) byDoc.set(d, row);
        const e = String(row.email ?? '').trim().toLowerCase();
        if (e) byEmail.set(e, row);
      }

      while (next < first + span && next <= totalPages) {
        const j = await yampi(c, `customers?limit=100&page=${next}`);
        totalPages = Number(j.meta?.pagination?.total_pages || 1);
        for (const cu of (j.data || []) as any[]) {
          res.processed++;
          const email = String(cu.email ?? '').trim().toLowerCase();
          const doc = normDoc(cu.cpf ?? cu.cnpj ?? cu.document ?? cu.generic_document ?? '');
          const name = String(cu.name ?? [cu.first_name, cu.last_name].filter(Boolean).join(' ') ?? '').trim() || email;
          const ref = name || String(cu.id ?? '?');
          if (!email && !doc) {
            res.failed++;
            if (res.errors.length < 20) res.errors.push(`${ref}: sem CPF/CNPJ e sem e-mail`);
            continue;
          }
          if (!name) {
            res.failed++;
            if (res.errors.length < 20) res.errors.push(`${ref}: sem nome`);
            continue;
          }

          const phone = phoneOf(cu.phone) || phoneOf(cu.mobile) || '';
          const birthRaw = String(cu.birthday ?? cu.birth_date ?? '');
          const birth = /^\d{4}-\d{2}-\d{2}/.test(birthRaw) ? birthRaw.slice(0, 10) : '';

          // 1) Prioridade máxima: CPF/CNPJ
          let hit = doc ? byDoc.get(doc) ?? null : null;
          // 2) Fallback por e-mail apenas quando o cliente importado não tem CPF/CNPJ ou o cadastro existente não tem documento
          if (!hit && email) {
            const emailHit = byEmail.get(email) ?? null;
            if (emailHit && (!doc || !normDoc(emailHit.document))) {
              hit = emailHit;
            }
          }

          if (hit) {
            res.existing++;
            const patch: Record<string, any> = {};
            if (!normDoc(hit.document) && doc) patch.document = doc;
            if (!String(hit.email ?? '').trim() && email && !byEmail.has(email)) patch.email = email;
            if (!String(hit.phone ?? '').trim() && phone) patch.phone = phone;
            if (!String(hit.birth_date ?? '').trim() && birth) patch.birth_date = birth;

            if (Object.keys(patch).length > 0) {
              const { error: upErr } = await admin
                .from('customers')
                .update({ ...patch, updated_at: new Date().toISOString() })
                .eq('id', hit.id);
              if (!upErr) {
                res.updated++;
                Object.assign(hit, patch);
                if (patch.document) byDoc.set(patch.document, hit);
                if (patch.email) byEmail.set(patch.email, hit);
              }
            }

            res.skipped.push({
              y_id: cu.id ?? null,
              name,
              email: email || null,
              doc: doc || null,
              g_id: hit.id ?? null,
              g_name: hit.name ?? null,
              g_email: hit.email ?? null,
              g_doc: hit.document ?? null,
            });
            continue;
          }

          // Evita colisão de índice único (store_id, email) caso outro CPF/CNPJ já use o mesmo e-mail
          const emailToInsert = email && !byEmail.has(email) ? email : null;
          const { data: inserted, error } = await admin
            .from('customers')
            .insert({
              store_id,
              name,
              email: emailToInsert,
              phone: phone || null,
              document: doc || null,
              birth_date: birth || null,
              source_platform: 'yampi',
            })
            .select('id,name,email,phone,document,birth_date')
            .single();

          if (error) {
            res.failed++;
            if (res.errors.length < 20) res.errors.push(`${ref}: ${error.message}`);
          } else {
            res.created++;
            if (inserted) {
              if (doc) byDoc.set(doc, inserted);
              if (emailToInsert) byEmail.set(emailToInsert, inserted);
            }
          }
        }
        next++;
      }
      return json({ ...res, next_page: next, total_pages: totalPages, done: next > totalPages });
    }

    if (action === 'import') {
      const span = Math.min(5, Math.max(1, Number(pages) || 3));
      const first = Math.max(1, Number(from_page) || 1);
      const batchId = crypto.randomUUID();
      let next = first;
      let totalPages = first + span;
      let totalOrders = 0;
      const res = {
        batch_id: batchId,
        processed: 0,
        ok: 0,
        failed: 0,
        no_items: 0,
        no_payment: 0,
        payments_normalized: 0,
        payments_review_queued: 0,
        legacy_missing_details: 0,
        errors: [] as string[],
        unknown_status: {} as Record<string, number>,
      };

      const { data: rulesRows } = await admin
        .from('gestor_payment_normalization_rules')
        .select('raw_pattern, normalized_method')
        .eq('store_id', store_id)
        .in('channel', ['yampi', '*']);
      const storeRules: Record<string, NormalizedMethod> = {};
      for (const r of (rulesRows ?? []) as Array<{ raw_pattern: string; normalized_method: NormalizedMethod }>) {
        storeRules[cleanPattern(r.raw_pattern)] = r.normalized_method;
      }
      const reviewAgg = new Map<string, { raw_payment_name: string; structured_method: string | null; gateway_name: string | null; count: number }>();

      while (next < first + span && next <= totalPages) {
        const { j } = await getPage(c, next, 100);
        totalPages = Number(j.meta?.pagination?.total_pages || 1);
        totalOrders = Number(j.meta?.pagination?.total || 0);
        const list: any[] = j.data || [];
        for (let i = 0; i < list.length; i += 10) {
          await Promise.all(list.slice(i, i + 10).map(async (o) => {
            res.processed++;
            const items = o.items?.data ?? o.items;
            if (!Array.isArray(items) || items.length === 0) res.no_items++;
            const alias = String(o.status?.data?.alias ?? o.status?.alias ?? '');
            if (alias && !KNOWN.has(alias)) res.unknown_status[alias] = (res.unknown_status[alias] || 0) + 1;
            if (['paid', 'handling_products', 'shipped', 'delivered'].includes(alias)) {
              const tx = o.transactions?.data ?? o.transactions;
              if (!Array.isArray(tx) || tx.length === 0) res.no_payment++;
            }

            const norm = normalizeYampiPayment(o, storeRules);
            res.payments_normalized++;
            if (norm.source === 'legacy_missing_details') res.legacy_missing_details++;
            if (norm.needs_review) {
              const key = norm.raw_pattern || 'desconhecido';
              const prev = reviewAgg.get(key);
              if (prev) prev.count += 1;
              else {
                reviewAgg.set(key, {
                  raw_payment_name: norm.raw_payment_name,
                  structured_method: norm.structured_method,
                  gateway_name: norm.gateway_name,
                  count: 1,
                });
              }
            }

            const { data, error } = await admin.rpc('gestor_ingest_yampi_order', {
              p_store_id: store_id,
              p_payload: {
                event: 'order.imported',
                merchant: { alias: c.alias },
                resource: o,
                import_batch_id: batchId,
                payment_normalized: norm,
              },
            });
            if (error || !data) {
              res.failed++;
              if (res.errors.length < 5) res.errors.push(`#${o.number ?? o.id}: ${error?.message ?? 'nao gravado'}`);
            } else res.ok++;
          }));
        }
        next++;
      }

      const nowIso = new Date().toISOString();
      for (const [pattern, item] of reviewAgg.entries()) {
        await admin.from('gestor_payment_review_queue').upsert(
          {
            store_id,
            channel: 'yampi',
            raw_pattern: pattern,
            raw_payment_name: item.raw_payment_name,
            structured_method: item.structured_method,
            gateway_name: item.gateway_name,
            orders_count: item.count,
            resolved: false,
            last_seen_at: nowIso,
          },
          { onConflict: 'store_id,channel,raw_pattern' },
        );
      }
      res.payments_review_queued = reviewAgg.size;

      return json({ ...res, next_page: next, total_pages: totalPages, total_orders: totalOrders, done: next > totalPages });
    }

    return json({ error: 'Ação inválida.' }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
});
