import { createClient } from "npm:@supabase/supabase-js@2";
import { DAY, refreshConnection } from "../_shared/melhorenvio.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const secret = Deno.env.get("ME_CRON_SECRET");
  if (!secret || req.headers.get("x-cron-secret") !== secret) return json({ error: "Não autorizado." }, 401);

  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // Renova quem vence nos proximos 7 dias (o access_token dura 30 dias)
    const limit = new Date(Date.now() + 7 * DAY).toISOString();
    const { data: rows, error } = await admin
      .from("melhorenvio_connections")
      .select("store_id")
      .eq("status", "active")
      .lt("token_expires_at", limit)
      .limit(200);
    if (error) throw error;

    let ok = 0;
    const failed: { store_id: string; error: string }[] = [];
    for (const r of rows ?? []) {
      try {
        await refreshConnection(admin, r.store_id);
        ok++;
      } catch (e) {
        failed.push({ store_id: r.store_id, error: (e as Error).message });
      }
    }
    return json({ checked: rows?.length ?? 0, renewed: ok, failed });
  } catch (e) {
    console.error("melhorenvio-refresh:", e);
    return json({ error: (e as Error).message }, 500);
  }
});