import { createClient } from "npm:@supabase/supabase-js@2";
import { ME_BASE, getValidAccessToken, refreshConnection, userAgent } from "../_shared/melhorenvio.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const str = (v: unknown) => String(v ?? "").trim();

function meErrorText(data: any, status: number): string {
  const parts: string[] = [];
  if (data?.message) parts.push(String(data.message));
  if (data?.error) parts.push(String(data.error));
  if (data?.errors && typeof data.errors === "object") {
    for (const v of Object.values(data.errors)) {
      parts.push(...(Array.isArray(v) ? v : [v]).map(String));
    }
  }
  return parts.join(" | ") || `Melhor Envio HTTP ${status}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  try {
    const auth = req.headers.get("Authorization") ?? "";
    if (!auth.startsWith("Bearer ")) return json({ error: "Não autenticado." }, 401);

    const supaUrl = Deno.env.get("SUPABASE_URL")!;
    const userClient = createClient(supaUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: auth } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: "Sessão inválida." }, 401);

    const body = await req.json().catch(() => ({}));
    const storeId = str(body?.store_id);
    const serviceName = str(body?.service ?? "PAC Reverso");
    const declaredValue = Math.max(0, Number(body?.declared_value ?? 0));
    const ackReceipt = Boolean(body?.acknowledgment_receipt);
    const autoCheckout = body?.auto_checkout !== false;
    const sender = (body?.sender_address ?? {}) as Record<string, unknown>;
    const recipient = (body?.recipient_address ?? {}) as Record<string, unknown>;
    const items = Array.isArray(body?.items) ? body.items : [];

    const admin = createClient(supaUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const { data: conn } = await admin
      .from("melhorenvio_connections")
      .select("env, status")
      .eq("store_id", storeId)
      .maybeSingle();

    if (!conn || conn.status !== "active") {
      return json({
        generated: false,
        provider: "manual",
        warning: "Nenhuma integração de postagem ativa conectada. Solicitação registrada para emissão manual ou vínculo posterior.",
      });
    }

    let token: string;
    let env: "sandbox" | "production";
    try {
      const tk = await getValidAccessToken(admin, storeId);
      token = tk.token;
      env = tk.env;
    } catch (e) {
      return json({
        generated: false,
        provider: "melhorenvio",
        warning: (e as Error).message || "Token do Melhor Envio ausente. Reconecte em Configurações → Logística.",
      });
    }

    const base = ME_BASE[env];
    const callMe = async (path: string, method: string, payload?: unknown) => {
      const doFetch = (t: string) =>
        fetch(`${base}/api/v2/me${path}`, {
          method,
          headers: {
            Authorization: `Bearer ${t}`,
            Accept: "application/json",
            "Content-Type": "application/json",
            "User-Agent": userAgent(),
          },
          body: payload === undefined ? undefined : JSON.stringify(payload),
        });

      let res = await doFetch(token);
      if (res.status === 401) {
        token = await refreshConnection(admin, storeId);
        res = await doFetch(token);
      }
      const data = await res.json().catch(() => null);
      return { ok: res.ok, status: res.status, data };
    };

    const serviceId = /sedex/i.test(serviceName) ? 2 : 1;

    const cartPayload = {
      service: serviceId,
      from: {
        name: str(sender.name || "Cliente"),
        phone: digits(sender.phone) || "45999999999",
        email: str(sender.email || "cliente@exemplo.com"),
        document: digits(sender.document) || undefined,
        address: str(sender.street),
        complement: str(sender.complement) || undefined,
        number: str(sender.number || "S/N"),
        district: str(sender.district || "Centro"),
        city: str(sender.city),
        state_abbr: str(sender.state).toUpperCase().slice(0, 2),
        country_id: "BR",
        postal_code: digits(sender.zip),
      },
      to: {
        name: str(recipient.name || "Loja"),
        phone: digits(recipient.phone) || "45999999999",
        email: str(recipient.email || "loja@exemplo.com"),
        company_document: digits(recipient.document).length === 14 ? digits(recipient.document) : undefined,
        document: digits(recipient.document).length === 11 ? digits(recipient.document) : undefined,
        address: str(recipient.street),
        complement: str(recipient.complement) || undefined,
        number: str(recipient.number || "S/N"),
        district: str(recipient.district || "Centro"),
        city: str(recipient.city),
        state_abbr: str(recipient.state).toUpperCase().slice(0, 2),
        country_id: "BR",
        postal_code: digits(recipient.zip),
      },
      products: (items.length > 0 ? items : [{ name: "Produto devolução", qty: 1, unit_price: Math.max(1, declaredValue) }]).map((it: any) => ({
        name: str(it.name || "Produto").slice(0, 100),
        quantity: Math.max(1, Math.round(Number(it.qty ?? 1))),
        unitary_value: Math.max(0.01, Number(it.unit_price ?? 10)),
      })),
      volumes: [{ height: 6, width: 18, length: 24, weight: 0.4 }],
      options: {
        insurance_value: declaredValue,
        receipt: ackReceipt,
        own_hand: false,
        reverse: true,
        non_commercial: true,
      },
    };

    const cartRes = await callMe("/cart", "POST", cartPayload);
    if (!cartRes.ok || !cartRes.data?.id) {
      const errMsg = meErrorText(cartRes.data, cartRes.status);
      return json({
        generated: false,
        provider: "melhorenvio",
        warning: `Não foi possível adicionar ao carrinho do Melhor Envio (${errMsg}). A solicitação foi salva para você concluir.`,
      });
    }

    const meId = str(cartRes.data.id);
    const protocol = str(cartRes.data.protocol ?? cartRes.data.self_tracking);

    if (!autoCheckout) {
      return json({
        generated: true,
        in_cart: true,
        provider: "melhorenvio",
        external_shipment_id: meId,
        tracking_code: protocol,
        label_url: null,
        warning: "Postagem reversa enviada ao carrinho do Melhor Envio. Conclua o pagamento/emissão por lá.",
      });
    }

    // Tenta checkout + geracao + link de impressao automaticamente
    const checkoutRes = await callMe("/shipment/checkout", "POST", { orders: [meId] });
    if (!checkoutRes.ok) {
      const errMsg = meErrorText(checkoutRes.data, checkoutRes.status);
      return json({
        generated: true,
        in_cart: true,
        provider: "melhorenvio",
        external_shipment_id: meId,
        tracking_code: protocol,
        label_url: null,
        warning: `Adicionado ao carrinho do Melhor Envio (${protocol}), mas o pagamento automático falhou: ${errMsg}.`,
      });
    }

    const genRes = await callMe("/shipment/generate", "POST", { orders: [meId] });
    const infoRes = await callMe(`/orders/${meId}`, "GET");
    const printRes = genRes.ok ? await callMe("/shipment/print", "POST", { mode: "private", orders: [meId] }) : null;

    const tracking = str(infoRes.data?.tracking) || str(infoRes.data?.authorization_code) || protocol;
    const labelUrl = printRes?.ok && str(printRes.data?.url) ? str(printRes.data.url) : null;

    return json({
      generated: true,
      in_cart: false,
      provider: "melhorenvio",
      external_shipment_id: meId,
      tracking_code: tracking,
      label_url: labelUrl,
      warning: genRes.ok ? null : `Comprado no Melhor Envio (${protocol}), mas a geração automática falhou: ${meErrorText(genRes.data, genRes.status)}.`,
    });
  } catch (e) {
    return json({
      generated: false,
      provider: "error",
      warning: (e as Error).message || "Falha ao consultar integração logística.",
    });
  }
});