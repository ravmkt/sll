import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-key',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const BASE = Deno.env.get('SUPABASE_URL')!;
const SELF = `${BASE}/functions/v1/yampi-sync`;
const API = 'https://api.dooki.com.br/v2';
const EVENTS = ['product.inventory.updated', 'product.updated', 'order.paid'];
const COLS = 'store_id,alias,user_token,user_secret,webhook_secret,webhook_status,webhook_hmac_key,gestor_master';
const admin = createClient(BASE, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

/* SLL-LIVE-SALE: grava venda atribuida a uma live (utm_source=stream_sell, utm_campaign=<id da live>) */
async function recordLiveSale(storeId: string, raw: string) {
  try {
    const evt = JSON.parse(raw);
    if (String(evt?.event ?? '') !== 'order.paid') return;
    const o = evt?.resource ?? evt?.data ?? {};
    const orderId = String(o.id ?? o.number ?? '');
    const total = Number(o.value_total ?? o.total ?? o.value ?? 0) || 0;
    const m =
      raw.match(/"utm_campaign"\s*:\s*"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"/i) ??
      raw.match(/live_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
    const liveId = m ? m[1].toLowerCase() : '';
    const fromLive = /stream_sell/.test(raw) || /live_[0-9a-f]{8}-/i.test(raw);
    console.log('yampi-order', JSON.stringify({ store: storeId, order: orderId, total, live: liveId || null, fromLive, keys: Object.keys(o).slice(0, 40).join(',') }));
    if (!orderId) return;

    let live: { id: string } | null = null;
    if (liveId && fromLive) {
      const r = await admin.schema('streamsell').from('lives').select('id').eq('id', liveId).eq('store_id', storeId).maybeSingle();
      live = r.data;
      if (!live) console.warn('yampi-order: live nao pertence a loja', liveId);
    }

    const { data: ex } = await admin.from('sll_conversions').select('id').eq('store_id', storeId).eq('order_id', orderId).maybeSingle();
    let res: { error: { message: string } | null };
    if (live) {
      const row = { total, module: 'stream_sell', source_id: liveId, status: 'paid' };
      res = ex
        ? await admin.from('sll_conversions').update(row).eq('id', ex.id)
        : await admin.from('sll_conversions').insert({ store_id: storeId, order_id: orderId, ...row });
    } else if (ex) {
      res = await admin.from('sll_conversions').update(total > 0 ? { status: 'paid', total } : { status: 'paid' }).eq('id', ex.id);
    } else {
      res = await admin.from('sll_conversions').insert({ store_id: storeId, order_id: orderId, total, module: 'direct', source_id: null, status: 'paid' });
    }
    if (res.error) console.error('yampi-order: erro ao gravar', res.error.message);
  } catch (e) {
    console.error('yampi-order: falha', e instanceof Error ? e.message : String(e));
  }
}

type Conn = { store_id: string; alias: string; user_token: string; user_secret: string; webhook_secret: string; webhook_status: string | null; webhook_hmac_key: string | null; gestor_master: boolean | null };

async function yampi(c: Conn, path: string, init: RequestInit = {}) {
  const method = String(init.method ?? 'GET').toUpperCase();
  const maxAttempts = method === 'GET' ? 2 : 1;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25000);
    try {
      const r = await fetch(`${API}/${encodeURIComponent(c.alias)}/${path}`, {
        ...init,
        signal: ctrl.signal,
        headers: { 'User-Token': c.user_token, 'User-Secret-Key': c.user_secret, Accept: 'application/json', 'Content-Type': 'application/json' },
      });
      if (!r.ok) {
        if (r.status === 401 || r.status === 403) throw new Error('Credenciais da Yampi recusadas.');
        const d = (await r.text().catch(() => '')).slice(0, 300);
        const isRate = r.status === 429 || /\b1015\b|rate.?limit|too many requests/i.test(d);
        if (attempt < maxAttempts && (isRate || r.status === 502 || r.status === 503 || r.status === 504)) {
          const ra = Math.min(5000, Math.max(800, (Number(r.headers.get('retry-after')) || 1) * 1000));
          await new Promise((res) => setTimeout(res, ra));
          continue;
        }
        if (isRate) throw new Error(`Limite de requisições da Yampi atingido (429 / 1015): ${d}`);
        throw new Error(`Erro ${r.status} na API da Yampi (${path}): ${d}`);
      }
      const t = await r.text();
      return t ? JSON.parse(t) : {};
    } catch (e) {
      if ((e as { name?: string })?.name === 'AbortError') {
        throw new Error(`Tempo esgotado (timeout) ao comunicar com a Yampi (${path}).`);
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`Falha ao comunicar com a Yampi (${path}).`);
}

async function fetchProducts(c: Conn) {
  const out = new Map<string, any>();
  let page = 1;
  let total = 1;
  do {
    const j = await yampi(c, `catalog/products?include=skus,texts&limit=100&page=${page}`);
    for (const p of j.data || []) out.set(String(p.id), p);
    total = Number(j.meta?.pagination?.total_pages || 1);
    page++;
  } while (page <= total);
  return out;
}

async function fetchRemote(c: Conn, storeId: string, onlyProduct?: string) {
  if (onlyProduct) {
    const { data } = await admin.from('products').select('external_id').eq('id', onlyProduct).eq('store_id', storeId).maybeSingle();
    if (data?.external_id) {
      try {
        const j = await yampi(c, `catalog/products/${encodeURIComponent(String(data.external_id))}?include=skus,texts`);
        if (j?.data?.id) return new Map<string, any>([[String(j.data.id), j.data]]);
      } catch { /* cai para a listagem completa */ }
    }
  }
  return fetchProducts(c);
}

async function pageAll<T>(q: (a: number, b: number) => PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

const getConn = async (id: string) =>
  ((await admin.from('yampi_connections').select(COLS).eq('store_id', id).maybeSingle()).data ?? null) as Conn | null;

function findSecret(o: unknown): string | null {
  if (typeof o === 'string') return o.startsWith('wh_') ? o : null;
  if (o && typeof o === 'object') {
    for (const v of Object.values(o as Record<string, unknown>)) {
      const r = findSecret(v);
      if (r) return r;
    }
  }
  return null;
}

function eqConst(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function registerWebhook(c: Conn) {
  let status = 'ok';
  let key = c.webhook_hmac_key;
  const targetUrl = `${SELF}?s=${c.webhook_secret}`;
  const getHookS = (rawUrl: unknown): string | null => {
    try {
      return new URL(String(rawUrl || '')).searchParams.get('s');
    } catch {
      return null;
    }
  };
  try {
    const list = await yampi(c, 'webhooks?limit=100');
    const mine: any[] = (list.data || []).filter((w: any) => String(w.url || '').startsWith(SELF));
    const exact = mine.find((w: any) => getHookS(w.url) === c.webhook_secret) ?? null;

    if (exact && !key) {
      key = findSecret(exact);
      if (!key) {
        try { key = findSecret(await yampi(c, `webhooks/${exact.id}`)); } catch { /* segue */ }
      }
      if (!key) {
        for (const w of mine) await yampi(c, `webhooks/${w.id}`, { method: 'DELETE' });
        mine.length = 0;
      }
    } else if (!exact && mine.length) {
      const target = mine[0];
      let cur: any = target;
      try {
        const det = await yampi(c, `webhooks/${target.id}`);
        cur = det?.data ?? det ?? target;
      } catch { /* usa resumo da listagem */ }
      const rawEv = cur?.events?.data ?? cur?.events;
      const evList = Array.isArray(rawEv)
        ? rawEv.map((ev: any) => (typeof ev === 'string' ? ev : String(ev?.alias ?? ev?.name ?? ''))).filter(Boolean)
        : [];
      const upd = await yampi(c, `webhooks/${target.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: String(cur?.name || 'SLL - sincronismo'),
          url: targetUrl,
          active: true,
          events: evList.length ? evList : EVENTS,
        }),
      });
      key = findSecret(upd) ?? findSecret(cur) ?? key;
    }

    if (!mine.length) {
      const created = await yampi(c, 'webhooks', {
        method: 'POST',
        body: JSON.stringify({ name: 'SLL - sincronismo', url: targetUrl, events: EVENTS }),
      });
      key = findSecret(created) ?? key;
      if (!key) console.warn('yampi-hmac: chave wh_ nao encontrada na resposta', JSON.stringify(created).slice(0, 500));
    }
  } catch (e) {
    status = `erro: ${e instanceof Error ? e.message : String(e)}`.slice(0, 400);
  }
  await admin.from('yampi_connections').update({ webhook_status: status, webhook_hmac_key: key }).eq('store_id', c.store_id);
  return status;
}

async function hmacKind(raw: string, key: string | null, header: string | null) {
  if (!key || !header) return null;
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(raw)));
  const hex = [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
  const strip = (s: string) => s.replace(/=+$/, '');
  const h = strip(header.trim());
  if (eqConst(h, strip(btoa(String.fromCharCode(...sig))))) return 'b64_binario';
  if (eqConst(h, strip(btoa(hex)))) return 'b64_hex';
  return null;
}

function cleanDesc(s: unknown): string | null {
  const v = String(s ?? '')
    .replace(/<br\s*\/?>|<\/p>|<\/li>|<\/div>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 600);
  return v || null;
}

async function syncStore(storeId: string, onlyProduct?: string, dryRun = false) {
  const started = new Date();
  const { data: claimed } = await admin.from('yampi_connections')
    .update({ syncing_until: new Date(Date.now() + 5 * 60000).toISOString() })
    .eq('store_id', storeId)
    .or(`syncing_until.is.null,syncing_until.lt.${started.toISOString()}`)
    .select(COLS);
  const c = (claimed?.[0] ?? null) as Conn | null;
  if (!c) return null;
  const s = { dry_run: dryRun, products: 0, variants_updated: 0, variants_added: 0, prices_updated: 0, not_found: 0, failed: 0, pending_jobs: 0 };
  try {
    const master = c.gestor_master === true; const remote = await fetchRemote(c, storeId, onlyProduct);
        const toks: { ext: string; token: string; url: string; stock: number }[] = [];
        for (const y of remote.values()) {
          for (const k of (y.skus?.data ?? [])) {
            if (k.token) toks.push({ ext: String(k.id), token: String(k.token), url: String(k.purchase_url || ''), stock: Number(k.total_in_stock) || 0 });
          }
        }
    const prods = await pageAll<any>((a, b) =>
      admin.from('products').select('id,external_id,price,short_description,gross_weight_kg,width_cm,height_cm,depth_cm').eq('store_id', storeId).eq('source_platform', 'yampi').order('id').range(a, b));
    const vars = await pageAll<any>((a, b) =>
      admin.from('product_variants').select('id,product_id,external_id,price,sale_price,stock,sync_hold_until,weight_g,width_cm,height_cm,length_cm').eq('store_id', storeId).order('id').range(a, b));
    const byProd = new Map<string, any[]>();
    for (const v of vars) { const l = byProd.get(v.product_id) || []; l.push(v); byProd.set(v.product_id, l); }

    const now = new Date().toISOString();
    const okN = (n: number, a: number, b: number) => Number.isFinite(n) && n >= a && n <= b;
    const varFill = (v: any, k: any): Record<string, number> | null => {
      const o: Record<string, number> = {};
      const kg = Number(k.weight) || 0;
      if (!(Number(v.weight_g) > 0) && okN(kg, 0.001, 100)) o.weight_g = Math.round(kg * 1000);
      const cols: [string, string][] = [['height_cm', 'height'], ['width_cm', 'width'], ['length_cm', 'length']];
      for (const [col, src] of cols) {
        const n = Number(k[src]) || 0;
        if (!(Number(v[col]) > 0) && okN(n, 0.1, 200)) o[col] = n;
      }
      return Object.keys(o).length ? o : null;
    };
    const prodFill = (p: any, ks: any[]): Record<string, number> | null => {
      const o: Record<string, number> = {};
      const pick = (src: string, a: number, b: number): number | null => {
        for (const k of ks) { const n = Number(k[src]) || 0; if (okN(n, a, b)) return n; }
        return null;
      };
      const map: [string, string, number, number][] = [
        ['gross_weight_kg', 'weight', 0.001, 100],
        ['height_cm', 'height', 0.1, 200],
        ['width_cm', 'width', 0.1, 200],
        ['depth_cm', 'length', 0.1, 200],
      ];
      for (const [col, src, a, b] of map) {
        if (Number(p[col]) > 0) continue;
        const n = pick(src, a, b);
        if (n !== null) o[col] = n;
      }
      return Object.keys(o).length ? o : null;
    };
    const jobs: (() => Promise<void>)[] = [];
    for (const p of onlyProduct ? prods.filter((x) => x.id === onlyProduct) : prods) {
      const y = remote.get(String(p.external_id));
      if (!y) { s.not_found++; continue; }
      const desc = cleanDesc(y.texts?.data?.description);
      if (!master && desc && !String(p.short_description ?? '').trim()) {
        jobs.push(async () => {
          const { error } = await admin.from('products').update({ short_description: desc }).eq('id', p.id);
          if (error) s.failed++;
        });
      }
      const skus: any[] = y.skus?.data ?? [];
      if (!skus.length) continue;
      s.products++;
      const local = byProd.get(p.id) || [];
      const seen = new Set<string>();
      const prices: number[] = [];
      skus.forEach((k, i) => {
        const ext = String(k.id);
        seen.add(ext);
        const price = Number(k.price_sale) || 0;
        const disc = Number(k.price_discount) || 0;
        const sale = disc > 0 && disc < price ? disc : null;
        const stock = Number(k.total_in_stock) || 0;
        if (price > 0) prices.push(price);
        const v = local.find((x) => String(x.external_id) === ext);
        if (v) {
          if (!master) {
            const mv = varFill(v, k);
            if (mv) {
              jobs.push(async () => {
                const { error } = await admin.from('product_variants').update(mv).eq('id', v.id);
                if (error) s.failed++; else s.variants_updated++;
              });
            }
          }
          if (!master && !(v.sync_hold_until && new Date(v.sync_hold_until).getTime() > Date.now()) && (Number(v.price) !== price || Number(v.sale_price ?? 0) !== Number(sale ?? 0) || Number(v.stock) !== stock)) {
            jobs.push(async () => {
              const { error } = await admin.from('product_variants').update({ price, sale_price: sale, stock, updated_at: now }).eq('id', v.id);
              if (error) s.failed++; else s.variants_updated++;
            });
          }
          return;
        }
        const sku = String(k.sku || '').trim();
        if (!sku || master) return;
        jobs.push(async () => {
          const { error } = await admin.from('product_variants').insert({
            store_id: storeId, product_id: p.id, external_id: ext, sku, title: k.title || '',
            option_name: (k.variations ?? []).map((x: any) => x.name).join(' / ') || null,
            option_value: (k.variations ?? []).map((x: any) => x.value).join(' / ') || null,
            price, sale_price: sale, stock, position: i, ...(varFill({}, k) ?? {}),
          });
          if (error) s.failed++; else s.variants_added++;
        });
      });
      for (const v of local) {
        if (!master && !seen.has(String(v.external_id)) && Number(v.stock) !== 0) {
          jobs.push(async () => {
            const { error } = await admin.from('product_variants').update({ stock: 0, updated_at: now }).eq('id', v.id);
            if (error) s.failed++; else s.variants_updated++;
          });
        }
      }
      if (!master) {
        const pm = prodFill(p, skus);
        if (pm) {
          jobs.push(async () => {
            const { error } = await admin.from('products').update(pm).eq('id', p.id);
            if (error) s.failed++;
          });
        }
      }
      if (!master && prices.length) {
        const min = Math.min(...prices);
        if (Number(p.price) !== min) {
          jobs.push(async () => {
            const { error } = await admin.from('products').update({ price: min }).eq('id', p.id);
            if (error) s.failed++; else s.prices_updated++;
          });
        }
      }
    }
    if (dryRun) {
      s.pending_jobs = jobs.length;
      return s;
    }
    for (let i = 0; i < jobs.length; i += 10) await Promise.all(jobs.slice(i, i + 10).map((j) => j()));
        for (let n = 0; n < toks.length; n += 500) {
          const { error } = await admin.rpc('yampi_apply_tokens', { p_store: storeId, p_items: toks.slice(n, n + 500), p_keep_stock: master });
          if (error) s.failed++;
        }
    let mark = admin.from('products').update({ last_synced_at: now }).eq('store_id', storeId).eq('source_platform', 'yampi');
    if (onlyProduct) mark = mark.eq('id', onlyProduct);
    await mark;
    if (!onlyProduct) {
      await admin.from('yampi_connections').update({ last_sync_at: now, last_sync_summary: s }).eq('store_id', storeId);
      await admin.from('yampi_connections').update({ dirty_at: null }).eq('store_id', storeId).lte('dirty_at', started.toISOString());
    }
    return s;
  } catch (e) {
    await admin.from('yampi_connections')
      .update({ last_sync_summary: { error: e instanceof Error ? e.message : String(e) } }).eq('store_id', storeId);
    throw e;
  } finally {
    await admin.from('yampi_connections').update({ syncing_until: null }).eq('store_id', storeId);
  }
}

/* SLL-REVIEW-REQUEST: agenda convite de avaliacao a partir do pedido pago */
async function recordReviewRequest(storeId: string, raw: string) {
  try {
    const evt = JSON.parse(raw);
    if (String(evt?.event ?? '') !== 'order.paid') return;
    const o = evt?.resource ?? evt?.data ?? {};
    const orderId = String(o.id ?? o.number ?? '');
    if (!orderId) return;
    const c = o.customer?.data ?? o.customer ?? {};
    const rawItems = o.items?.data ?? o.items ?? [];
    const list: any[] = Array.isArray(rawItems) ? rawItems : [];
    const items = list.map((i) => {
      const sku = i?.sku?.data ?? i?.sku ?? {};
      const img = sku?.image ?? sku?.images?.data?.[0]?.thumb ?? i?.image ?? null;
      return {
        product_id: String(i?.product_id ?? sku?.product_id ?? ''),
        sku_id: String(i?.sku_id ?? sku?.id ?? ''),
        name: String(sku?.title ?? i?.name ?? i?.title ?? ''),
        image: typeof img === 'string' ? img : null,
      };
    }).filter((x) => x.product_id || x.name);
    const ph = c?.phone ?? {};
    const phone = String(typeof ph === 'object' ? (ph.full_number ?? `${ph.area_code ?? ''}${ph.number ?? ''}`) : ph).replace(/\D/g, '');
    const email = String(c?.email ?? '').trim().toLowerCase();
    console.log('review-req', JSON.stringify({ order: orderId, cust: Object.keys(c).join(','), item: list[0] ? Object.keys(list[0]).join(',') : null, items: items.length, email: !!email, phone: !!phone }));
    if (!email && !phone) return;
    const { data: st } = await admin.from('review_invite_settings').select('days_after').eq('store_id', storeId).maybeSingle();
    const days = Number(st?.days_after ?? 15);
    const { error } = await admin.from('review_requests').upsert({
      store_id: storeId,
      order_id: orderId,
      customer_name: String(c?.name ?? '').trim() || null,
      customer_email: email || null,
      customer_phone: phone || null,
      items,
      due_at: new Date(Date.now() + days * 86400000).toISOString(),
    }, { onConflict: 'store_id,order_id', ignoreDuplicates: true });
    if (error) console.error('review-req: erro ao gravar', error.message);
  } catch (e) {
    console.error('review-req: falha', e instanceof Error ? e.message : String(e));
  }
}
async function recordWebhookEvent(storeId: string, raw: string) {
  try {
    let evt: any = null;
    try { evt = JSON.parse(raw); } catch { /* corpo nao JSON */ } if (evt && String(evt.event ?? '').startsWith('product.')) return;
    const { error } = await admin.rpc('gestor_log_webhook', {
      p_store: storeId,
      p_source: 'yampi',
      p_event: String(evt?.event ?? 'unknown'),
      p_payload: evt ?? { raw: raw.slice(0, 20000) },
    });
    if (error) console.error('webhook-event: erro', error.message);
  } catch (e) {
    console.error('webhook-event: falha', e instanceof Error ? e.message : String(e));
  }
}
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const hook = new URL(req.url).searchParams.get('s');
    if (hook) {
      const raw = await req.text();
      const { data: c } = await admin.from('yampi_connections').select('store_id,webhook_hmac_key').eq('webhook_secret', hook).maybeSingle();
      if (!c) return json({ error: 'invalid' }, 401);
      const hdr = req.headers.get('x-yampi-hmac-sha256');
      const kind = await hmacKind(raw, c.webhook_hmac_key, hdr);
      console.log('yampi-hmac', JSON.stringify({ store: c.store_id, key: !!c.webhook_hmac_key, header: !!hdr, ok: kind }));
      const enforceHmac = Deno.env.get('YAMPI_HMAC_ENFORCE') === 'true';
      if (enforceHmac && (!c.webhook_hmac_key || !kind)) return json({ error: 'invalid signature' }, 401);
      const hookAt = new Date().toISOString();
      await admin.from('yampi_connections').update({ dirty_at: hookAt, webhook_last_at: hookAt, ...(kind ? { webhook_status: 'ok' } : {}) }).eq('store_id', c.store_id);
      await recordLiveSale(c.store_id, raw);
      await recordReviewRequest(c.store_id, raw);
      await recordWebhookEvent(c.store_id, raw);
      EdgeRuntime.waitUntil(
        syncStore(c.store_id).catch((err) => {
          console.error('yampi-sync webhook bg erro:', c.store_id, err instanceof Error ? err.message : String(err));
        }),
      );
      return json({ ok: true });
    }

    const body = await req.json().catch(() => ({}));
    const key = Deno.env.get('CRON_KEY');
    if (body.action === 'cron') {
      if (!key || req.headers.get('x-cron-key') !== key) return json({ error: 'forbidden' }, 403);
      const cutoff = new Date(Date.now() - 5 * 60000).toISOString();
      const { data } = await admin.from('yampi_connections').select('store_id')
        .or(`dirty_at.not.is.null,last_sync_at.is.null,last_sync_at.lt.${cutoff}`).limit(20);
      EdgeRuntime.waitUntil((async () => { for (const r of data || []) await syncStore(r.store_id).catch(() => null); })());
      return json({ queued: data?.length ?? 0 });
    }

    const user = createClient(BASE, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: u } = await user.auth.getUser();
    if (!u?.user) return json({ error: 'Não autenticado.' }, 401);
    const { data: st } = await user.from('stores').select('id').eq('id', body.store_id).maybeSingle();
    if (!st) return json({ error: 'Sem acesso a esta loja.' }, 403);
    const c = await getConn(body.store_id);
    if (!c) return json({ error: 'Yampi não conectada.' }, 400);

    if (body.action === 'info') {
      const { data } = await admin.from('yampi_connections').select('last_sync_at,webhook_status').eq('store_id', c.store_id).maybeSingle();
      return json(data ?? {});
    }
            if (body.action === 'push') {
          const { data: pv } = await admin.from('product_variants').select('external_id').eq('store_id', c.store_id).eq('sku', String(body.sku || '')).maybeSingle();
          if (!pv?.external_id) return json({ error: 'SKU sem external_id.' }, 400);
          await admin.from('product_variants').update({ sync_hold_until: new Date(Date.now() + 180000).toISOString() }).eq('store_id', c.store_id).eq('sku', String(body.sku));
          const id = encodeURIComponent(String(pv.external_id));
          const res: Record<string, unknown> = {};
          if (body.price !== undefined) {
            const price = Number(body.price);
            const sale = Number(body.sale_price ?? 0) || 0;
            if (!(price > 0) || sale < 0 || (sale > 0 && sale >= price)) return json({ error: 'Preco invalido.' }, 400);
            const cur = (await yampi(c, `catalog/skus/${id}`)).data;
            await yampi(c, `catalog/skus/${id}`, {
              method: 'PUT',
              body: JSON.stringify({
                product_id: cur.product_id, sku: cur.sku, barcode: cur.barcode, erp_id: cur.erp_id,
                blocked_sale: cur.blocked_sale, quantity_managed: cur.quantity_managed, price_cost: cur.price_cost,
                price_sale: price, price_discount: sale,
                weight: cur.weight, height: cur.height, width: cur.width, length: cur.length,
              }),
            });
            res.price = 'ok';
          }
          if (body.stock !== undefined) {
            const qty = Math.floor(Number(body.stock));
            if (!Number.isFinite(qty) || qty < 0) return json({ error: 'Estoque invalido.' }, 400);
            const lines: any[] = (await yampi(c, `catalog/skus/${id}/stocks`)).data ?? [];
            if (lines.length !== 1) return json({ error: `SKU com ${lines.length} linhas de estoque; envio bloqueado.` }, 400);
            await yampi(c, `catalog/skus/${id}/stocks/${lines[0].id}`, {
              method: 'PUT',
              body: JSON.stringify({ stock_id: lines[0].stock_id, quantity: qty, min_quantity: lines[0].min_quantity ?? 0 }),
            });
            res.stock = 'ok';
          }
          const after = (await yampi(c, `catalog/skus/${id}`)).data;
          res.after = { price_sale: after.price_sale, price_discount: after.price_discount, total_in_stock: after.total_in_stock };
          return json(res);
        }
        if (body.action === 'register_webhook') return json({ status: await registerWebhook(c) });

    if (body.action === 'webhook_info') {
      const { data } = await admin.from('yampi_connections').select('webhook_last_at').eq('store_id', c.store_id).maybeSingle();
      return json({ url: `${SELF}?s=${c.webhook_secret}`, status: c.webhook_status, has_key: !!c.webhook_hmac_key, last_at: data?.webhook_last_at ?? null });
    }

    if (body.action === 'save_webhook_key') {
      const k = String(body.webhook_key ?? '').trim();
      if (!/^wh_[A-Za-z0-9]{16,}$/.test(k)) return json({ error: 'Chave inválida. Ela começa com wh_.' }, 400);
      const { error: updErr } = await admin.from('yampi_connections').update({ webhook_hmac_key: k, webhook_status: 'ok' }).eq('store_id', c.store_id);
      if (updErr) throw updErr;
      return json({ ok: true });
    }
        if (body.action === 'probe') {
          const { data: pv } = await admin.from('product_variants').select('external_id').eq('store_id', c.store_id).eq('sku', String(body.sku || '')).maybeSingle();
          if (!pv?.external_id) return json({ error: 'SKU sem external_id.' }, 400);
          const out: Record<string, unknown> = { external_id: pv.external_id };
          for (const p of [`catalog/skus/${pv.external_id}`, `catalog/skus/${pv.external_id}/stocks`]) {
            try { out[p] = await yampi(c, p); } catch (e) { out[p] = { error: e instanceof Error ? e.message : String(e) }; }
          }
          return json(out);
        }
    async function pushProductsToYampi(
  c: Conn,
  storeId: string,
  opts: {
    productIds?: string[];
    texts?: boolean;
    media?: boolean;
    prices?: boolean;
    stock?: boolean;
    measures?: boolean;
    createNew?: boolean;
    updateExisting?: boolean;
  }
) {
  let q = admin
    .from('products')
    .select('id,external_id,name,sku,description,short_description,price,cost_price,sale_price,active,image_url,images,gross_weight_kg,width_cm,height_cm,depth_cm,source_platform,extra_fields')
    .eq('store_id', storeId);

  if (opts.productIds && opts.productIds.length > 0) {
    q = q.in('id', opts.productIds);
  }

  const { data: prods, error: pErr } = await q.limit(500);
  if (pErr) throw new Error(pErr.message);

  const list = prods || [];
  const prodIds = list.map((p: any) => p.id);
  const { data: allVars } = prodIds.length
    ? await admin
        .from('product_variants')
        .select('id,product_id,external_id,sku,title,option_name,option_value,price,cost_price,sale_price,stock,ean,image_url,weight_g,height_cm,width_cm,length_cm')
        .eq('store_id', storeId)
        .in('product_id', prodIds)
    : { data: [] };

  const varsByProd = new Map<string, any[]>();
  for (const v of allVars || []) {
    const arr = varsByProd.get(v.product_id) || [];
    arr.push(v);
    varsByProd.set(v.product_id, arr);
  }

  const summary = {
    created: 0,
    updated: 0,
    skipped: 0,
    failed: 0,
    first_error: null as string | null,
    errors: [] as Array<{ product_id: string; name?: string; sku?: string; message: string }>,
  };

  let cachedBrands: any[] | null = null;
  const resolveYampiBrandId = async (brandName?: string | null): Promise<number> => {
    if (!cachedBrands) {
      try {
        const j = await yampi(c, 'catalog/brands?limit=100');
        cachedBrands = Array.isArray(j?.data) ? j.data : [];
      } catch {
        cachedBrands = [];
      }
    }
    const clean = String(brandName ?? '').trim();
    if (clean) {
      const hit = cachedBrands!.find((b: any) => String(b.name ?? '').trim().toLowerCase() === clean.toLowerCase());
      if (hit?.id) return Number(hit.id);
      try {
        const createdBrand = await yampi(c, 'catalog/brands', {
          method: 'POST',
          body: JSON.stringify({ name: clean, active: true }),
        });
        if (createdBrand?.data?.id) {
          cachedBrands!.push(createdBrand.data);
          return Number(createdBrand.data.id);
        }
      } catch { /* fallback para marca existente ou padrão */ }
    }
    if (cachedBrands!.length > 0 && cachedBrands![0]?.id) {
      return Number(cachedBrands![0].id);
    }
    try {
      const fallbackBrand = await yampi(c, 'catalog/brands', {
        method: 'POST',
        body: JSON.stringify({ name: 'Geral', active: true }),
      });
      if (fallbackBrand?.data?.id) {
        cachedBrands!.push(fallbackBrand.data);
        return Number(fallbackBrand.data.id);
      }
    } catch { /* segue para fallback via produto existente */ }

    try {
      const sampleProd = await yampi(c, 'catalog/products?limit=5');
      const withBrand = (sampleProd?.data ?? []).find((sp: any) => Number(sp?.brand_id) > 0);
      if (withBrand?.brand_id) return Number(withBrand.brand_id);
    } catch { /* segue */ }

    throw new Error('Não foi possível resolver ou criar uma marca (brand_id) na Yampi. Cadastre uma marca no painel da Yampi.');
  };

  const uploadImagesToYampiSkus = async (
    targetSkus: { yampiSkuId: number | string; preferredUrl?: string | null }[],
    fallbackUrls: string[],
  ) => {
    for (const item of targetSkus) {
      const sId = encodeURIComponent(String(item.yampiSkuId));
      const orderedUrls = Array.from(
        new Set(
          [item.preferredUrl, ...fallbackUrls]
            .map((u) => String(u || '').trim())
            .filter((u) => /^https?:\/\//i.test(u))
        )
      );
      if (orderedUrls.length === 0) continue;

      let existingCount = 0;
      try {
        const skuInfo = await yampi(c, `catalog/skus/${sId}?include=images`);
        const curImgs: any[] = skuInfo?.data?.images?.data ?? [];
        existingCount = curImgs.length;
      } catch { /* segue */ }

      const toUpload = orderedUrls.slice(existingCount);
      for (const imgUrl of toUpload) {
        try {
          await yampi(c, `catalog/skus/${sId}/images`, {
            method: 'POST',
            body: JSON.stringify({ url: imgUrl }),
          });
        } catch (imgErr) {
          const msg = imgErr instanceof Error ? imgErr.message : String(imgErr);
          if (!summary.first_error) {
            summary.first_error = `Erro ao enviar imagem para Yampi: ${msg}`;
          }
        }
      }
    }
  };

  const now = new Date().toISOString();
  for (const p of list) {
    try {
      const pVars = varsByProd.get(p.id) || [];
      let hasYampiExt = p.source_platform === 'yampi' && Boolean(p.external_id);

      if (hasYampiExt) {
        try {
          await yampi(c, `catalog/products/${encodeURIComponent(String(p.external_id))}`);
        } catch (chkErr) {
          const msg = chkErr instanceof Error ? chkErr.message : String(chkErr);
          if (msg.includes('404')) {
            hasYampiExt = false;
          } else {
            throw chkErr;
          }
        }
      }

      if (hasYampiExt) {
        if (opts.updateExisting === false) {
          summary.skipped++;
          continue;
        }
        const extProdId = encodeURIComponent(String(p.external_id));
        const rawImgs: string[] = opts.media
          ? [
              ...(Array.isArray(p.images) ? p.images : []),
              ...(p.image_url ? [p.image_url] : []),
              ...pVars.map((v: any) => v.image_url).filter(Boolean),
            ]
          : [];
        const imgs = Array.from(
          new Set(
            rawImgs
              .map((u) => String(u || '').trim())
              .filter((u) => /^https?:\/\//i.test(u))
          )
        );

        if (opts.texts || (opts.media && imgs.length > 0)) {
          const putPayload: Record<string, unknown> = {
            name: p.name,
            active: p.active !== false,
            ...(opts.texts ? { description: p.description || p.short_description || '' } : {}),
            ...(opts.media && imgs.length > 0
              ? {
                  images: imgs.map((url, idx) => ({
                    url,
                    main: idx === 0,
                    order: idx + 1,
                  })),
                }
              : {}),
          };

          await yampi(c, `catalog/products/${extProdId}`, {
            method: 'PUT',
            body: JSON.stringify(putPayload),
          });
        }



        if (pVars.some((v: any) => !v.external_id)) {
          let ySkus: any[] = [];
          try {
            const yProdInfo = await yampi(c, `catalog/products/${extProdId}?include=skus&skipCache=true`);
            ySkus = Array.isArray(yProdInfo?.data?.skus?.data) ? yProdInfo.data.skus.data : [];
          } catch (fetchErr) {
            throw new Error(`Não foi possível consultar os SKUs na Yampi (${fetchErr instanceof Error ? fetchErr.message : String(fetchErr)}).`);
          }
          for (const v of pVars) {
            if (v.external_id) continue;
            const vSku = String(v.sku ?? '').trim().toLowerCase();
            const matchRemote =
              ySkus.find((ys: any) => vSku && String(ys.sku ?? '').trim().toLowerCase() === vSku) ??
              (pVars.length === 1 && ySkus.length === 1 ? ySkus[0] : null);
            if (matchRemote?.id) {
              v.external_id = String(matchRemote.id);
              const { error: bindErr } = await admin
                .from('product_variants')
                .update({ external_id: v.external_id, updated_at: now })
                .eq('id', v.id);
              if (bindErr) console.error('yampi-sync: erro ao vincular sku external_id', v.id, bindErr.message);
            }
          }
        }

        const missingExt = pVars.filter((v: any) => !v.external_id);
        if (missingExt.length > 0 && (opts.prices || opts.stock || opts.measures)) {
          const missSkus = missingExt.map((v: any) => v.sku || v.id).join(', ');
          throw new Error(`SKU(s) não encontrado(s) na Yampi para atualizar: ${missSkus}.`);
        }

        for (const v of pVars) {
          if (!v.external_id) continue;
          const skuId = encodeURIComponent(String(v.external_id));
          if (opts.prices || opts.stock) {
            await admin
              .from('product_variants')
              .update({ sync_hold_until: new Date(Date.now() + 180000).toISOString() })
              .eq('id', v.id);
          }

          if (opts.prices || opts.measures) {
            const cur = (await yampi(c, `catalog/skus/${skuId}`)).data;
            const nextPrice = opts.prices ? Number(v.price ?? p.price ?? 0) : Number(cur.price_sale ?? 0);
            if (opts.prices && !(nextPrice > 0)) {
              throw new Error(`Preço zerado ou inválido no SKU ${v.sku || skuId}. Defina um preço maior que R$ 0,00.`);
            }
            const nextSale = opts.prices
              ? (Number(v.sale_price ?? 0) > 0 && Number(v.sale_price) < nextPrice ? Number(v.sale_price) : 0)
              : Number(cur.price_discount ?? 0);

            await yampi(c, `catalog/skus/${skuId}`, {
              method: 'PUT',
              body: JSON.stringify({
                product_id: cur.product_id,
                sku: v.sku || cur.sku,
                barcode: v.ean || cur.barcode,
                erp_id: cur.erp_id,
                blocked_sale: cur.blocked_sale,
                quantity_managed: cur.quantity_managed,
                price_cost: cur.price_cost,
                price_sale: nextPrice > 0 ? nextPrice : cur.price_sale,
                price_discount: nextSale,
                weight: opts.measures && Number(v.weight_g) > 0 ? Number(v.weight_g) / 1000 : cur.weight,
                height: opts.measures && Number(v.height_cm) > 0 ? Number(v.height_cm) : cur.height,
                width: opts.measures && Number(v.width_cm) > 0 ? Number(v.width_cm) : cur.width,
                length: opts.measures && Number(v.length_cm) > 0 ? Number(v.length_cm) : cur.length,
              }),
            });
          }

          if (opts.stock) {
            const qty = Math.max(0, Math.floor(Number(v.stock ?? 0)));
            const lines: any[] = (await yampi(c, `catalog/skus/${skuId}/stocks`)).data ?? [];
            if (lines.length !== 1) {
              throw new Error(`SKU ${v.sku || skuId} possui ${lines.length} depósito(s) na Yampi; atualização de estoque bloqueada.`);
            }
            await yampi(c, `catalog/skus/${skuId}/stocks/${lines[0].id}`, {
              method: 'PUT',
              body: JSON.stringify({
                stock_id: lines[0].stock_id,
                quantity: qty,
                min_quantity: lines[0].min_quantity ?? 0,
              }),
            });
          }
        }

        if (opts.media && imgs.length > 0) {
          let targetSkus: { yampiSkuId: number | string; preferredUrl?: string | null }[] = pVars
            .filter((v: any) => Boolean(v.external_id))
            .map((v: any) => ({ yampiSkuId: v.external_id, preferredUrl: v.image_url }));

          if (targetSkus.length === 0) {
            try {
              const yProdInfo = await yampi(c, `catalog/products/${extProdId}?include=skus`);
              const ySkus: any[] = yProdInfo?.data?.skus?.data ?? [];
              targetSkus = ySkus.map((ys: any) => ({ yampiSkuId: ys.id, preferredUrl: null }));
            } catch { /* segue */ }
          }

          if (targetSkus.length > 0) {
            await uploadImagesToYampiSkus(targetSkus, imgs);
          }
        }

        await admin
          .from('products')
          .update({ last_synced_at: now, updated_at: now })
          .eq('id', p.id);
        await admin
          .schema('erp')
          .from('product_channels')
          .upsert(
            { store_id: storeId, product_id: p.id, channel: 'yampi', status: 'published', updated_at: now },
            { onConflict: 'store_id,product_id,channel' }
          );
        summary.updated++;
      } else {
        if (opts.createNew === false) {
          summary.skipped++;
          continue;
        }

        const brandId = await resolveYampiBrandId(p.extra_fields?.brand ?? null);

        const skusPayload = (pVars.length > 0
          ? pVars
          : [{
              id: null,
              sku: p.sku || `SLL-${String(p.id).slice(0, 8).toUpperCase()}`,
              price: Number(p.price ?? 0),
              cost_price: Number(p.cost_price ?? 0) || 0,
              sale_price: p.sale_price ?? 0,
              stock: 0,
              ean: null,
              weight_g: Number(p.gross_weight_kg ?? 0) * 1000,
              height_cm: p.height_cm ?? 0,
              width_cm: p.width_cm ?? 0,
              length_cm: p.depth_cm ?? 0,
            }]
        ).map((v: any) => {
          const priceSale = Number(v.price ?? p.price ?? 0);
          if (!(priceSale > 0)) {
            throw new Error(`Preço zerado ou inválido no SKU ${v.sku || '(sem SKU)'}. Defina um preço maior que R$ 0,00 antes de exportar.`);
          }
          const priceCost = Number(v.cost_price ?? p.cost_price ?? 0) || 0;
          const sale = Number(v.sale_price ?? 0) > 0 && Number(v.sale_price) < priceSale ? Number(v.sale_price) : 0;
          return {
            sku: v.sku,
            barcode: v.ean || undefined,
            price_cost: priceCost,
            price_sale: priceSale,
            price_discount: sale,
            blocked_sale: false,
            quantity_managed: true,
            quantity: Math.max(0, Math.floor(Number(v.stock ?? 0))),
            weight: Number(v.weight_g) > 0 ? Number(v.weight_g) / 1000 : Number(p.gross_weight_kg ?? 0.2) || 0.2,
            height: Number(v.height_cm) > 0 ? Number(v.height_cm) : Number(p.height_cm ?? 5) || 5,
            width: Number(v.width_cm) > 0 ? Number(v.width_cm) : Number(p.width_cm ?? 15) || 15,
            length: Number(v.length_cm) > 0 ? Number(v.length_cm) : Number(p.depth_cm ?? 20) || 20,
          };
        });

        const rawCreateImgs: string[] = opts.media !== false
          ? [
              ...(Array.isArray(p.images) ? p.images : []),
              ...(p.image_url ? [p.image_url] : []),
              ...pVars.map((v: any) => v.image_url).filter(Boolean),
            ]
          : [];
        const imgs = Array.from(
          new Set(
            rawCreateImgs
              .map((u) => String(u || '').trim())
              .filter((u) => /^https?:\/\//i.test(u))
          )
        );

        const created = await yampi(c, 'catalog/products', {
          method: 'POST',
          body: JSON.stringify({
            name: p.name,
            brand_id: brandId,
            active: p.active !== false,
            simple: skusPayload.length <= 1,
            description: p.description || p.short_description || '',
            skus: skusPayload,
            ...(imgs.length > 0
              ? {
                  images: imgs.map((url: string) => ({ url })),
                }
              : {}),
          }),
        });

        const remoteProd = created?.data;
        if (remoteProd?.id) {
          const updProd: Record<string, unknown> = {
            last_synced_at: now,
            updated_at: now,
          };
          if (!p.external_id || p.source_platform === 'yampi') {
            updProd.external_id = String(remoteProd.id);
            updProd.source_platform = p.source_platform || 'yampi';
          }
          await admin.from('products').update(updProd).eq('id', p.id);

          let remoteSkus: any[] = Array.isArray(remoteProd.skus?.data) ? remoteProd.skus.data : [];
          if (remoteSkus.length === 0) {
            for (let attempt = 0; attempt < 2 && remoteSkus.length === 0; attempt++) {
              if (attempt > 0) await new Promise((r) => setTimeout(r, 800));
              try {
                const fetched = await yampi(c, `catalog/products/${encodeURIComponent(String(remoteProd.id))}?include=skus&skipCache=true`);
                remoteSkus = Array.isArray(fetched?.data?.skus?.data) ? fetched.data.skus.data : [];
              } catch (skuFetchErr) {
                console.warn('yampi-sync create: falha ao buscar skus', remoteProd.id, skuFetchErr instanceof Error ? skuFetchErr.message : String(skuFetchErr));
              }
            }
          }
          const createdTargets: { yampiSkuId: number | string; preferredUrl?: string | null }[] = [];
          for (const rs of remoteSkus) {
            const rsSku = String(rs.sku ?? '').trim().toLowerCase();
            const matchVar =
              pVars.find((v: any) => rsSku && String(v.sku ?? '').trim().toLowerCase() === rsSku) ??
              (pVars.length === 1 && remoteSkus.length === 1 ? pVars[0] : undefined);
            if (matchVar) {
              const { error: ve } = await admin
                .from('product_variants')
                .update({ external_id: String(rs.id), updated_at: now })
                .eq('id', matchVar.id);
              if (ve) console.error('yampi-sync create: erro ao vincular sku external_id', matchVar.id, ve.message);
            }
            createdTargets.push({ yampiSkuId: rs.id, preferredUrl: matchVar?.image_url ?? null });
          }

          if (opts.media && imgs.length > 0 && createdTargets.length > 0) {
            await uploadImagesToYampiSkus(createdTargets, imgs);
          }
        }

        await admin
          .schema('erp')
          .from('product_channels')
          .upsert(
            { store_id: storeId, product_id: p.id, channel: 'yampi', status: 'published', updated_at: now },
            { onConflict: 'store_id,product_id,channel' }
          );
        summary.created++;
      }
    } catch (e) {
      summary.failed++;
      const msg = e instanceof Error ? e.message : String(e);
      if (!summary.first_error) {
        summary.first_error = msg;
      }
      summary.errors.push({
        product_id: String(p.id),
        name: String(p.name ?? ''),
        sku: String(p.sku ?? ''),
        message: msg,
      });
      if (/429|1015|rate.?limit|limite de requisi/i.test(msg)) {
        (summary as Record<string, unknown>).rate_limited = true;
        break;
      }
    }
  }

  return summary;
}
            if (body.action === 'probe_product') {
      const extId = encodeURIComponent(String(body.external_id || ''));
      if (!extId) return json({ error: 'Informe external_id.' }, 400);
      const data = await yampi(c, `catalog/products/${extId}?include=skus,images&skipCache=true`);
      return json(data);
    }
    if (body.action === 'push_products') {
      const r = await pushProductsToYampi(c, c.store_id, {
        productIds: Array.isArray(body.product_ids) ? body.product_ids.map(String) : undefined,
        texts: body.texts !== false,
        media: body.media !== false,
        prices: body.prices !== false,
        stock: body.stock !== false,
        measures: body.measures !== false,
        createNew: body.create_new !== false,
        updateExisting: body.update_existing !== false,
      });
      return json(r);
    }
    if (body.action === 'sync') {
      const dryRun = body.dry_run === true;
      if (!dryRun && !body.product_id && c.webhook_status !== 'ok') await registerWebhook(c);
      const r = await syncStore(c.store_id, body.product_id ? String(body.product_id) : undefined, dryRun);
      if (!r) return json({ error: 'Já existe uma sincronização em andamento. Tente em instantes.' }, 400);
      return json(r);
    }
    return json({ error: 'Ação inválida.' }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
});











