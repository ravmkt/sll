import { createClient } from "npm:@supabase/supabase-js@2";
import { ME_BASE, refreshConnection } from "../_shared/melhorenvio.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");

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
    const storeId = String(body?.store_id ?? "").trim();
    const serviceName = String(body?.service ?? "PAC Reverso");
    const declaredValue = Math.max(0, Number(body?.declared_value ?? 0));
    const ackReceipt = Boolean(body?.acknowledgment_receipt);
    const sender = (body?.sender_address ?? {}) as Record<string, unknown>;
    const recipient = (body?.recipient_address ?? {}) as Record<string, unknown>;
    const items = Array.isArray(body?.items) ? body.items : [];

    const admin = createClient(supaUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // Verifica conexão ativa do Melhor Envio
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

    const base = (ME_BASE as Record<string, string>)[conn.env];
    const getToken = async () => {
      const { data } = await admin.from("melhorenvio_tokens").select("access_token").eq("store_id", storeId).maybeSingle();
      return data?.access_token as string | undefined;
    };

    let token = await getToken();
    if (!token) {
      return json({
        generated: false,
        provider: "melhorenvio",
        warning: "Token do Melhor Envio ausente. Reconecte em Configurações → Logística.",
      });
    }

    const serviceId = /sedex/i.test(serviceName) ? 2 : 1;
    const ua = `SLL Hub (${Deno.env.get("ME_CONTACT_EMAIL") ?? "contato"})`;

    const cartPayload = {
      service: serviceId,
      from: {
        name: String(sender.name ?? "Cliente"),
        phone: digits(sender.phone) || "45999999999",
        email: String(sender.email ?? "cliente@exemplo.com"),
        document: digits(sender.document),
        address: String(sender.street ?? ""),
        complement: String(sender.complement ?? ""),
        number: String(sender.number ?? "S/N"),
        district: String(sender.district ?? "Centro"),
        city: String(sender.city ?? ""),
        state_abbr: String(sender.state ?? ""),
        postal_code: digits(sender.zip),
      },
      to: {
        name: String(recipient.name ?? "Loja"),
        phone: digits(recipient.phone) || "45999999999",
        email: String(recipient.email ?? "loja@exemplo.com"),
        company_document: digits(recipient.document),
        address: String(recipient.street ?? ""),
        complement: String(recipient.complement ?? ""),
        number: String(recipient.number ?? "S/N"),
        district: String(recipient.district ?? "Centro"),
        city: String(recipient.city ?? ""),
        state_abbr: String(recipient.state ?? ""),
        postal_code: digits(recipient.zip),
      },
      products: (items.length > 0 ? items : [{ name: "Produto devolução", qty: 1, unit_price: declaredValue }]).map((it: any) => ({
        name: String(it.name ?? "Produto"),
        quantity: Math.max(1, Math.round(Number(it.qty ?? 1))),
        unitary_value: Math.max(1, Number(it.unit_price ?? 10)),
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

    const postCart = async (tk: string) =>
      await fetch(`${base}/api/v2/me/cart`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tk}`,
          Accept: "application/json",
          "Content-Type": "application/json",
          "User-Agent": ua,
        },
        body: JSON.stringify(cartPayload),
      });

    let res = await postCart(token);
    if (res.status === 401) {
      await refreshConnection(admin, storeId);
      token = await getToken();
      if (token) res = await postCart(token);
    }

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const errMsg = data?.message || data?.error || `Melhor Envio HTTP ${res.status}`;
      return json({
        generated: false,
        provider: "melhorenvio",
        warning: `Não foi possível gerar automaticamente no Melhor Envio (${errMsg}). A solicitação foi salva para você concluir.`,
      });
    }

    return json({
      generated: true,
      provider: "melhorenvio",
      external_shipment_id: String(data?.id ?? ""),
      tracking_code: String(data?.protocol ?? data?.tracking ?? data?.self_tracking ?? ""),
      label_url: data?.print_url ? String(data.print_url) : null,
    });
  } catch (e) {
    return json({
      generated: false,
      provider: "error",
      warning: (e as Error).message || "Falha ao consultar integração logística.",
    });
  }
});
