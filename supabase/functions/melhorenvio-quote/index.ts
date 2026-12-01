import { createClient } from "npm:@supabase/supabase-js@2";
import { ME_BASE, refreshConnection } from "../_shared/melhorenvio.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const pos = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

type Item = { product_id: string; variant_id?: string | null; quantity: number; unit_value?: number };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  try {
    const auth = req.headers.get("Authorization") ?? "";
    if (!auth.startsWith("Bearer ")) return json({ error: "Não autenticado." }, 401);

    const supaUrl = Deno.env.get("SUPABASE_URL")!;
    const userClient = createClient(supaUrl, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: "Sessão inválida. Entre novamente." }, 401);

    const body = await req.json().catch(() => ({}));
    const storeId = String(body?.store_id ?? "").trim();
    const toZip = digits(body?.to_zip);
    const items: Item[] = Array.isArray(body?.items) ? body.items : [];
    if (!UUID.test(storeId)) return json({ error: "Loja inválida." }, 400);
    if (toZip.length !== 8) return json({ error: "Informe o CEP de destino com 8 dígitos." }, 400);
    if (items.length < 1 || items.length > 50) return json({ error: "Informe de 1 a 50 itens." }, 400);
    for (const it of items) {
      if (!UUID.test(String(it?.product_id ?? ""))) return json({ error: "Produto inválido." }, 400);
      if (it.variant_id && !UUID.test(String(it.variant_id))) return json({ error: "Variação inválida." }, 400);
      if (!Number.isInteger(it.quantity) || it.quantity < 1 || it.quantity > 999) return json({ error: "Quantidade inválida." }, 400);
    }

    const admin = createClient(supaUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // Acesso: dono ou membro da loja
    const { data: store } = await admin.from("stores").select("id, owner_user_id, billing_data").eq("id", storeId).maybeSingle();
    if (!store) return json({ error: "Loja não encontrada." }, 404);
    let allowed = store.owner_user_id === user.id;
    if (!allowed) {
      const { data: m } = await admin.from("store_members").select("user_id").eq("store_id", storeId).eq("user_id", user.id).maybeSingle();
      allowed = !!m;
    }
    if (!allowed) return json({ error: "Sem acesso a esta loja." }, 403);

    // Origem: CEP dos Dados da empresa (fallback: cobranca da loja)
    const { data: comp } = await admin.from("gestor_company").select("zip").eq("store_id", storeId).maybeSingle();
    const bd = (store.billing_data && typeof store.billing_data === "object" ? store.billing_data : {}) as Record<string, unknown>;
    const fromZip = digits(comp?.zip) || digits(bd.zip) || digits(bd.cep);
    if (fromZip.length !== 8) return json({ error: "Informe o CEP da empresa em Dados da empresa.", code: "origin_missing" }, 422);

    // Conexao
    const { data: conn } = await admin.from("melhorenvio_connections").select("env, status").eq("store_id", storeId).maybeSingle();
    if (!conn || conn.status !== "active") {
      return json({ error: "Melhor Envio não conectado ou expirado. Reconecte em Logística.", code: "not_connected" }, 409);
    }
    const base = (ME_BASE as Record<string, string>)[conn.env];
    if (!base) return json({ error: "Ambiente do Melhor Envio inválido." }, 500);

    // Embalagem padrao
    const { data: pd } = await admin.from("gestor_shipping_package_defaults").select("length_cm, width_cm, height_cm, weight_kg").eq("store_id", storeId).maybeSingle();
    const def = {
      length: Number(pd?.length_cm ?? 16), width: Number(pd?.width_cm ?? 11),
      height: Number(pd?.height_cm ?? 2), weight: Number(pd?.weight_kg ?? 0.3),
    };

    // Produtos e variacoes
    const pids = [...new Set(items.map((i) => i.product_id))];
    const { data: prods, error: pErr } = await admin.from("products")
      .select("id, gross_weight_kg, width_cm, height_cm, depth_cm").eq("store_id", storeId).in("id", pids);
    if (pErr) throw pErr;
    const pMap = new Map((prods ?? []).map((p: any) => [p.id, p]));

    const vids = [...new Set(items.map((i) => i.variant_id).filter(Boolean))] as string[];
    let vMap = new Map<string, any>();
    if (vids.length) {
      const { data: vars, error: vErr } = await admin.from("product_variants")
        .select("id, weight_g, height_cm, width_cm, length_cm").in("id", vids);
      if (vErr) throw vErr;
      vMap = new Map((vars ?? []).map((v: any) => [v.id, v]));
    }

    let estimatedItems = 0;
    const products = items.map((it) => {
      const p: any = pMap.get(it.product_id);
      if (!p) throw new Error("Produto não pertence a esta loja.");
      const v: any = it.variant_id ? vMap.get(it.variant_id) : undefined;
      const vw = pos(v?.weight_g);
      const weight = vw != null ? vw / 1000 : pos(p.gross_weight_kg);
      const width = pos(v?.width_cm) ?? pos(p.width_cm);
      const height = pos(v?.height_cm) ?? pos(p.height_cm);
      const length = pos(v?.length_cm) ?? pos(p.depth_cm);
      if (weight == null || width == null || height == null || length == null) estimatedItems++;
      return {
        id: it.variant_id || it.product_id,
        width: width ?? def.width,
        height: height ?? def.height,
        length: length ?? def.length,
        weight: Math.round((weight ?? def.weight) * 1000) / 1000,
        insurance_value: Math.max(0, Number(it.unit_value ?? 0)) || 0,
        quantity: it.quantity,
      };
    });

    const ua = `SLL Hub (${Deno.env.get("ME_CONTACT_EMAIL") ?? "contato"})`;
    const payload = JSON.stringify({
      from: { postal_code: fromZip },
      to: { postal_code: toZip },
      products,
      options: { receipt: false, own_hand: false, collect: false },
    });

    const getToken = async () => {
      const { data } = await admin.from("melhorenvio_tokens").select("access_token").eq("store_id", storeId).maybeSingle();
      return data?.access_token as string | undefined;
    };
    const call = async (token: string) =>
      await fetch(`${base}/api/v2/me/shipment/calculate`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "Content-Type": "application/json", "User-Agent": ua },
        body: payload,
      });

    let token = await getToken();
    if (!token) return json({ error: "Melhor Envio sem token. Reconecte em Logística.", code: "not_connected" }, 409);

    let res = await call(token);
    if (res.status === 401) {
      try {
        await refreshConnection(admin, storeId);
        token = await getToken();
        if (!token) throw new Error("sem token");
        res = await call(token);
      } catch (_e) {
        return json({ error: "A sessão do Melhor Envio expirou. Reconecte em Logística.", code: "not_connected" }, 409);
      }
    }

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      console.error("melhorenvio-quote: HTTP", res.status, JSON.stringify(data)?.slice(0, 500));
      return json({ error: (data && (data.message as string)) || `Melhor Envio respondeu ${res.status}.` }, 502);
    }

    const options = (Array.isArray(data) ? data : [])
      .filter((s: any) => !s.error && (s.custom_price ?? s.price) != null)
      .map((s: any) => ({
        service_id: Number(s.id),
        name: String(s.name ?? ""),
        company: String(s.company?.name ?? ""),
        price: Number(s.custom_price ?? s.price),
        days_min: s.delivery_range?.min ?? s.custom_delivery_time ?? s.delivery_time ?? null,
        days_max: s.delivery_range?.max ?? s.custom_delivery_time ?? s.delivery_time ?? null,
      }))
      .filter((o: any) => Number.isFinite(o.price))
      .sort((a: any, b: any) => a.price - b.price);

    // Registra as cotacoes (validas por 2h) para a venda do PDV validar o frete no servidor
    if (options.length > 0) {
      await admin.from("gestor_pdv_freight_quotes").delete().lt("expires_at", new Date().toISOString());
      const { error: qErr } = await admin.from("gestor_pdv_freight_quotes").insert(
        options.map((o: any) => ({
          store_id: storeId,
          user_id: user.id,
          to_zip: toZip,
          service_id: o.service_id,
          price: Math.round(o.price * 100) / 100,
        })),
      );
      if (qErr) console.error("melhorenvio-quote: registro da cotacao falhou:", qErr.message);
    }

    return json({ options, estimated: estimatedItems > 0, estimated_items: estimatedItems, origin_zip: fromZip });
  } catch (e) {
    console.error("melhorenvio-quote:", e);
    return json({ error: (e as Error).message || "Erro ao cotar o frete." }, 500);
  }
});