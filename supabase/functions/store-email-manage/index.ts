import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import nodemailer from "npm:nodemailer@6.9.16";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (v: unknown) => String(v ?? "").trim();

async function sendViaConfig(
  cfg: any,
  secret: string,
  payload: { to: string; subject: string; html: string; text: string },
) {
  const from = cfg.from_name
    ? `"${String(cfg.from_name).replace(/"/g, "")}" <${cfg.from_email}>`
    : cfg.from_email;

  if (cfg.mode === "resend") {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [payload.to],
        reply_to: cfg.reply_to || cfg.from_email,
        subject: payload.subject,
        html: payload.html,
        text: payload.text,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(body?.message || body?.error || `Resend HTTP ${res.status}`);
    }
    return;
  }

  const port = Number(cfg.port) || 587;
  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port,
    secure: Boolean(cfg.secure) || port === 465,
    auth: {
      user: cfg.username || cfg.from_email,
      pass: secret,
    },
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    socketTimeout: 15000,
  });

  await transporter.sendMail({
    from,
    to: payload.to,
    replyTo: cfg.reply_to || cfg.from_email,
    subject: payload.subject,
    text: payload.text,
    html: payload.html,
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  const supaUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const secretsKey = Deno.env.get("STORE_EMAIL_SECRETS_KEY") || Deno.env.get("SHIPPING_SECRETS_KEY") || "";
  const authHeader = req.headers.get("Authorization") ?? "";

  if (!authHeader.startsWith("Bearer ")) {
    return json({ error: "Não autenticado." }, 401);
  }

  try {
    const userClient = createClient(supaUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: authData, error: authErr } = await userClient.auth.getUser();
    if (authErr || !authData?.user) {
      return json({ error: "Sessão inválida ou expirada." }, 401);
    }

    const body = await req.json().catch(() => ({}));
    const action = str(body?.action);
    const storeId = str(body?.store_id);

    if (!UUID.test(storeId)) return json({ error: "store_id inválido." }, 400);

    const { data: permRow, error: permErr } = await userClient
      .from("stores")
      .select("id")
      .eq("id", storeId)
      .maybeSingle();
    if (permErr) return json({ error: `Erro ao validar loja: ${permErr.message}` }, 500);
    if (!permRow) return json({ error: "Sem permissão para esta loja." }, 403);

    const admin = createClient(supaUrl, serviceKey);

    // ---------------- GET ----------------
    if (action === "get") {
      const { data: cfg } = await admin
        .from("store_email_settings")
        .select("*")
        .eq("store_id", storeId)
        .maybeSingle();

      const { data: sec } = await admin
        .from("store_email_secrets")
        .select("store_id, updated_at")
        .eq("store_id", storeId)
        .maybeSingle();

      const { data: logs } = await admin
        .from("store_email_logs")
        .select("id, event_type, recipient, subject, status, error_message, created_at")
        .eq("store_id", storeId)
        .order("created_at", { ascending: false })
        .limit(15);

      return json({
        settings: cfg ?? null,
        has_secret: Boolean(sec?.store_id),
        logs: logs ?? [],
      });
    }

    // ---------------- UPSERT ----------------
    if (action === "upsert") {
      if (secretsKey.length < 16) {
        return json({ error: "Chave de criptografia não configurada no servidor." }, 500);
      }

      const mode = body?.mode === "resend" ? "resend" : "smtp";
      const fromEmail = str(body?.from_email);
      const fromName = str(body?.from_name);
      const replyTo = str(body?.reply_to) || fromEmail;
      const secret = str(body?.secret);

      if (!fromEmail || !fromEmail.includes("@")) {
        return json({ error: "Informe um e-mail remetente válido." }, 422);
      }

      const row = {
        store_id: storeId,
        mode,
        provider_preset: str(body?.provider_preset) || "custom",
        host: mode === "smtp" ? str(body?.host) : null,
        port: mode === "smtp" ? (Number(body?.port) || 587) : null,
        secure: mode === "smtp" ? Boolean(body?.secure) : false,
        username: mode === "smtp" ? (str(body?.username) || fromEmail) : null,
        from_name: fromName,
        from_email: fromEmail,
        reply_to: replyTo,
        is_active: body?.is_active !== false,
        updated_at: new Date().toISOString(),
      };

      if (mode === "smtp" && !row.host) {
        return json({ error: "Informe o servidor SMTP (host)." }, 422);
      }

      const { error: uErr } = await admin
        .from("store_email_settings")
        .upsert(row, { onConflict: "store_id" });
      if (uErr) return json({ error: uErr.message }, 500);

      if (secret.length > 0) {
        const { error: sErr } = await admin.rpc("store_email_secret_set", {
          p_store_id: storeId,
          p_secret: secret,
          p_key: secretsKey,
        });
        if (sErr) return json({ error: sErr.message }, 500);
      }

      return json({ ok: true });
    }

    // ---------------- TEST ----------------
    if (action === "test") {
      if (secretsKey.length < 16) {
        return json({ error: "Chave de criptografia não configurada no servidor." }, 500);
      }

      const to = str(body?.to) || authData.user.email || "";
      if (!to.includes("@")) return json({ error: "Informe um e-mail de destino para o teste." }, 422);

      const { data: cfg } = await admin
        .from("store_email_settings")
        .select("*")
        .eq("store_id", storeId)
        .maybeSingle();
      if (!cfg) return json({ error: "Salve as configurações de e-mail antes de testar." }, 422);

      const { data: secret, error: sErr } = await admin.rpc("store_email_secret_get", {
        p_store_id: storeId,
        p_key: secretsKey,
      });
      if (sErr || !secret) return json({ error: "Senha SMTP / API Key não encontrada. Salve novamente." }, 422);

      const subject = "Teste de envio · SLL Hub";
      const text = "Seu e-mail está configurado corretamente no SLL Hub para envios transacionais (pedido e rastreio).";
      const html = `<div style="font-family:sans-serif;line-height:1.5;color:#111"><h3 style="margin:0 0 8px">Teste concluído com sucesso</h3><p>${text}</p></div>`;

      try {
        await sendViaConfig(cfg, String(secret), { to, subject, text, html });
        await admin.from("store_email_settings").update({
          last_test_at: new Date().toISOString(),
          last_test_ok: true,
          last_test_error: null,
        }).eq("store_id", storeId);
        await admin.from("store_email_logs").insert({
          store_id: storeId, event_type: "test", recipient: to, subject, status: "sent",
        });
        return json({ ok: true, to });
      } catch (e) {
        const msg = (e as Error).message || "Falha ao enviar e-mail de teste.";
        await admin.from("store_email_settings").update({
          last_test_at: new Date().toISOString(),
          last_test_ok: false,
          last_test_error: msg.slice(0, 500),
        }).eq("store_id", storeId);
        await admin.from("store_email_logs").insert({
          store_id: storeId, event_type: "test", recipient: to, subject, status: "error", error_message: msg.slice(0, 500),
        });
        return json({ error: msg }, 502);
      }
    }

    // ---------------- SEND_TRACKING ----------------
    if (action === "send_tracking") {
      if (secretsKey.length < 16) {
        return json({ error: "Chave de criptografia não configurada no servidor." }, 500);
      }

      const orderId = str(body?.order_id);
      if (!UUID.test(orderId)) return json({ error: "order_id inválido." }, 400);

      const { data: cfg } = await admin
        .from("store_email_settings")
        .select("*")
        .eq("store_id", storeId)
        .eq("is_active", true)
        .maybeSingle();
      if (!cfg) return json({ error: "E-mail da loja não está configurado ou ativo." }, 409);

      const { data: secret } = await admin.rpc("store_email_secret_get", {
        p_store_id: storeId,
        p_key: secretsKey,
      });
      if (!secret) return json({ error: "Segredo de e-mail não encontrado." }, 409);

      const { data: order } = await admin
        .from("orders")
        .select("id, number, customer_name, customer_email, tracking_code, tracking_url, shipping_service")
        .eq("id", orderId)
        .eq("store_id", storeId)
        .maybeSingle();
      if (!order) return json({ error: "Pedido não encontrado." }, 404);

      const to = str(order.customer_email);
      const code = str(order.tracking_code || body?.tracking_code);
      if (!to.includes("@")) return json({ error: "Pedido sem e-mail válido do cliente." }, 422);
      if (!code) return json({ error: "Pedido ainda sem código de rastreio." }, 422);

      const trackUrl = str(order.tracking_url || body?.tracking_url);
      const subject = `Seu pedido #${order.number} foi enviado! Código de rastreio`;
      const text =
        `Olá, ${order.customer_name || "cliente"}!\n\n` +
        `Seu pedido #${order.number} foi despachado.\n` +
        `Código de rastreio: ${code}\n` +
        (trackUrl ? `Acompanhe em: ${trackUrl}\n` : "");

      const html =
        `<div style="font-family:sans-serif;line-height:1.6;color:#111">` +
        `<h2 style="margin:0 0 8px">Seu pedido #${order.number} está a caminho!</h2>` +
        `<p>Olá, ${order.customer_name || "cliente"}! Seu pedido foi despachado.</p>` +
        `<p style="padding:12px 16px;background:#f4f6f8;border-radius:8px;font-family:monospace;font-size:16px"><strong>${code}</strong></p>` +
        (trackUrl ? `<p><a href="${trackUrl}" style="display:inline-block;padding:10px 18px;background:#0ea5e9;color:#fff;text-decoration:none;border-radius:6px">Acompanhar entrega</a></p>` : "") +
        `</div>`;

      try {
        await sendViaConfig(cfg, String(secret), { to, subject, text, html });
        await admin.from("store_email_logs").insert({
          store_id: storeId, order_id: orderId, event_type: "tracking", recipient: to, subject, status: "sent",
        });
        return json({ ok: true, to });
      } catch (e) {
        const msg = (e as Error).message || "Falha ao enviar rastreio por e-mail.";
        await admin.from("store_email_logs").insert({
          store_id: storeId, order_id: orderId, event_type: "tracking", recipient: to, subject, status: "error", error_message: msg.slice(0, 500),
        });
        return json({ error: msg }, 502);
      }
    }

    return json({ error: "Ação inválida." }, 400);
  } catch (e) {
    console.error("store-email-manage:", e);
    return json({ error: (e as Error)?.message || "Erro interno." }, 500);
  }
});
