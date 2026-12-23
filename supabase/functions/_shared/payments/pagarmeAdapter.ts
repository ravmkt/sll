import type { CreateChargeInput, CreateChargeOutput, PaymentProvider } from "./types.ts";

const PAGARME_API = "https://api.pagar.me/core/v5";

export class PagarmeAdapter implements PaymentProvider {
  readonly name = "pagarme" as const;
  private readonly authHeader: string;

  constructor(secretKey: string) {
    this.authHeader = "Basic " + btoa(secretKey.trim() + ":");
  }

  private async request(method: string, path: string, body?: unknown) {
    const res = await fetch(`${PAGARME_API}${path}`, {
      method,
      headers: {
        Authorization: this.authHeader,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
    if (!res.ok) {
      const msg = data?.message || data?.errors?.[0]?.message || `HTTP ${res.status}`;
      throw new Error(`Pagar.me: ${msg}`);
    }
    return data;
  }

  async createCharge(input: CreateChargeInput): Promise<CreateChargeOutput> {
    const doc = String(input.customer.document ?? "").replace(/\D/g, "");
    const phoneDigits = String(input.customer.phone ?? "").replace(/\D/g, "");

    const customer: Record<string, unknown> = {
      name: input.customer.name || "Consumidor",
      email: input.customer.email || "cliente@sllhub.com.br",
      type: doc.length === 14 ? "company" : "individual",
    };
    if (doc) customer.document = doc;
    if (phoneDigits.length >= 10) {
      customer.phones = {
        mobile_phone: {
          country_code: "55",
          area_code: phoneDigits.slice(0, 2),
          number: phoneDigits.slice(2, 11),
        },
      };
    }

    const splitPayload = input.split && input.split.length > 0
      ? input.split.map((s) => ({
          recipient_id: s.recipientId,
          amount: Math.round(s.amountCents),
          type: "flat",
          options: {
            liable: s.liable ?? true,
            charge_processing_fee: s.chargeProcessingFee ?? false,
            charge_remainder_fee: false,
          },
        }))
      : undefined;

    if (input.method === "link") {
      const link = await this.request("POST", "/paymentlinks", {
        is_building: false,
        name: `Pedido #${input.orderNumber}`,
        type: "order",
        payment_settings: {
          accepted_payment_methods: ["credit_card", "pix", "boleto"],
          credit_card_settings: { operation_type: "auth_and_capture", installments_setup: { interest_type: "simple", max_installments: input.installments ?? 12 } },
        },
        cart_settings: {
          items: [{ name: `Pedido #${input.orderNumber}`, amount: input.amountCents, default_quantity: 1 }],
        },
      });
      return {
        externalId: String(link.id),
        url: link.url ?? null,
        pixPayload: null,
        pixImage: null,
        boletoLine: null,
        bankSlipUrl: null,
        raw: link,
      };
    }

    if (input.method === "subscription") {
      const sub = await this.request("POST", "/subscriptions", {
        code: input.chargeId,
        payment_method: "credit_card",
        interval: "month",
        interval_count: 1,
        billing_type: "prepaid",
        customer,
        card_token: input.cardToken,
        items: [{ description: `Assinatura #${input.orderNumber}`, quantity: 1, pricing_scheme: { price: input.amountCents } }],
      });
      return {
        externalId: String(sub.id),
        url: null,
        pixPayload: null,
        pixImage: null,
        boletoLine: null,
        bankSlipUrl: null,
        raw: sub,
      };
    }

    const payment: Record<string, unknown> = {
      payment_method: input.method,
      amount: input.amountCents,
    };
    if (splitPayload) payment.split = splitPayload;

    if (input.method === "pix") {
      payment.pix = { expires_in: 1800 };
    } else if (input.method === "boleto") {
      payment.boleto = {
        instructions: `Pedido #${input.orderNumber}`,
        due_at: input.dueDate ? `${input.dueDate}T23:59:59Z` : undefined,
      };
    } else if (input.method === "credit_card") {
      payment.credit_card = {
        installments: Math.max(1, input.installments ?? 1),
        operation_type: "auth_and_capture",
        card_token: input.cardToken,
      };
    }

    const order = await this.request("POST", "/orders", {
      code: input.chargeId,
      customer,
      items: [{ amount: input.amountCents, description: `Pedido #${input.orderNumber}`, quantity: 1, code: String(input.orderNumber) }],
      payments: [payment],
      metadata: input.metadata,
    });

    const charge = order?.charges?.[0];
    const tx = charge?.last_transaction;

    return {
      externalId: String(order.id),
      url: tx?.url ?? tx?.pdf ?? null,
      pixPayload: tx?.qr_code ?? null,
      pixImage: tx?.qr_code_url ?? null,
      boletoLine: tx?.line ?? null,
      bankSlipUrl: tx?.pdf ?? tx?.url ?? null,
      raw: {
        pagarme_order_id: order.id,
        pagarme_charge_id: charge?.id ?? null,
        boleto_line: tx?.line ?? null,
        bank_slip_url: tx?.pdf ?? null,
        split_applied: !!splitPayload,
      },
    };
  }

  async cancelOrRefund(externalId: string, amountCents?: number): Promise<{ ok: boolean; status: string }> {
    const body = amountCents ? { amount: Math.round(amountCents) } : undefined;
    const res = await this.request("DELETE", `/charges/${externalId}`, body);
    return { ok: true, status: String(res?.status ?? "canceled") };
  }
}
