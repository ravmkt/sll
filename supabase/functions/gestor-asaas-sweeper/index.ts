import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PROD = "https://api.asaas.com/v3";
const SANDBOX = "https://api-sandbox.asaas.com/v3";
const MAX_ATTEMPTS = 5;
const BATCH = 50;

const admin = createClient(SUPABASE_URL, SERVICE_KEY);
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

type Creds = { key: string; base: string };
type Row = { id: string; store_id: string; external_id: string; raw: Record<string, unknown> | null };

async function creds(store: string, cache: Map<string, Creds | null>): Promise<Creds | null> {
  if (cache.has(store)) return cache.get(store) ?? null;
  const { data, error } = await admin.rpc("gestor_fin_secret_get", { p_store: store, p_provider: "asaas" });
  const row = Array.isArray(data) ? data[0] : data;
  const c: Creds | null = error || !row?.secret
    ? null
    : { key: row.secret as string, base: row.mode === "live" ? PROD : SANDBOX };
  cache.set(store, c);
  return c;
}

async function remoteDelete(c: Creds, externalId: string): Promise<void> {
  const path = externalId.startsWith("ins_") ? `/installments/${externalId}` : `/payments/${externalId}`;
  const r = await fetch(c.base + path, {
    method: "DELETE",
    headers: { access_token: c.key, "User-Agent": "SLL-Hub" },
  });
  if (r.ok || r.status === 404) return;
  const t = await r.text();
  throw new Error(`Asaas HTTP ${r.status}: ${t.slice(0, 200)}`);
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const secret = req.headers.get("x-internal-secret") ?? "";
  const { data: ok } = await admin.rpc("gestor_fin_internal_ok", { p_secret: secret });
  if (ok !== true) return json({ error: "Não autorizado" }, 401);

  const { data, error } = await admin
    .from("gestor_fin_charges")
    .select("id, store_id, external_id, raw")
    .eq("provider", "asaas")
    .eq("status", "canceled")
    .not("external_id", "is", null)
    .filter("raw->>gw_cancel_pending", "eq", "true")
    .order("updated_at", { ascending: true })
    .limit(BATCH);
  if (error) return json({ error: error.message }, 500);

  const rows = (data ?? []) as Row[];
  const cache = new Map<string, Creds | null>();
  let done = 0;
  let failed = 0;

  for (const r of rows) {
    const raw = (r.raw ?? {}) as Record<string, unknown>;
    const attempts = Number(raw.gw_cancel_attempts ?? 0) + 1;
    let patch: Record<string, unknown>;
    try {
      const c = await creds(r.store_id, cache);
      if (!c) throw new Error("Chave do Asaas não cadastrada nesta loja");
      await remoteDelete(c, r.external_id);
      patch = { gw_cancel_pending: false, gw_cancel_done_at: new Date().toISOString(), gw_cancel_attempts: attempts };
      done++;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      patch = {
        gw_cancel_attempts: attempts,
        gw_cancel_error: msg,
        gw_cancel_pending: attempts < MAX_ATTEMPTS,
      };
      failed++;
      console.error("[gestor-asaas-sweeper]", r.id, msg);
    }
    await admin
      .from("gestor_fin_charges")
      .update({ raw: { ...raw, ...patch }, updated_at: new Date().toISOString() })
      .eq("id", r.id);
  }
  return json({ ok: true, found: rows.length, done, failed });
});