import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { DadosJahAdapter } from "./adapters/dadosjah.ts";
import { FocusNfeAdapter } from "./adapters/focusnfe.ts";
import { DADOSJAH_REF_COST_CENTS, translateFiscalError, type FiscalProvider } from "./types.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function pickProvider(name?: string | null): FiscalProvider {
  if (name === "focusnfe") return new FocusNfeAdapter();
  return new DadosJahAdapter();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const body = await req.json();
    const { action, store_id, nota_id, attempt_key } = body;

    if (!store_id || !action) {
      return new Response(JSON.stringify({ ok: false, error: "Parâmetros obrigatórios ausentes." }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: cfg } = await admin
      .from("gestor_nf_settings")
      .select("*")
      .eq("store_id", store_id)
      .maybeSingle();

    const provider = pickProvider(cfg?.provider || "dadosjah");

    if (action === "emitir") {
      // 1. Bloqueio leigo se certificado A1 estiver vencido
      const { data: cert } = await admin
        .from("gestor_digital_certificates")
        .select("valid_until, status")
        .eq("store_id", store_id)
        .maybeSingle();

      if (!cert || cert.status === "expired" || (cert.valid_until && new Date(cert.valid_until).getTime() < Date.now())) {
        return new Response(JSON.stringify({
          ok: false,
          code: "CERT_EXPIRED",
          error: translateFiscalError("certificado vencido"),
        }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      // 2. Checa saldo da conta master SLL Hub -> se zerado, coloca na fila sem perder o pedido
      const { data: bal } = await admin.rpc("gestor_fiscal_master_balance_cents");
      if (Number(bal ?? 0) < DADOSJAH_REF_COST_CENTS.emissao && nota_id && attempt_key) {
        await admin.rpc("gestor_fiscal_enqueue", {
          p_store: store_id,
          p_nota: nota_id,
          p_order: body.order_id ?? null,
          p_attempt_key: attempt_key,
          p_reason: "saldo_insuficiente",
        });
        return new Response(JSON.stringify({
          ok: true,
          queued: true,
          status: "pendente",
          message: translateFiscalError("saldo insuficiente"),
        }), { status: 202, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      const res = await provider.emitir(body.payload);
      return new Response(JSON.stringify(res), {
        status: res.pendingDoc ? 501 : res.ok ? 200 : 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "consultar") {
      const res = await provider.consultar(body.provider_ref, cfg?.environment ?? "homologacao");
      return new Response(JSON.stringify(res), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "cancelar") {
      const res = await provider.cancelar(body.provider_ref, body.reason, cfg?.environment ?? "homologacao");
      return new Response(JSON.stringify(res), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "carta_correcao") {
      const res = await provider.cartaCorrecao(body.provider_ref, body.text, body.seq ?? 1, cfg?.environment ?? "homologacao");
      return new Response(JSON.stringify(res), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "inutilizar") {
      const res = await provider.inutilizar(body.serie, body.from, body.to, body.reason, cfg?.environment ?? "homologacao");
      return new Response(JSON.stringify(res), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    return new Response(JSON.stringify({ ok: false, error: `Ação desconhecida: ${action}` }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: (e as Error).message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
