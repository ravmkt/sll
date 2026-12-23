export type PaymentMethod = "pix" | "boleto" | "credit_card" | "link" | "subscription";
export type GatewayProviderName = "pagarme" | "asaas" | "efi";

export interface SplitRule {
  recipientId: string;
  amountCents: number;
  liable?: boolean;
  chargeProcessingFee?: boolean;
}

export interface CreateChargeInput {
  chargeId: string;
  orderNumber: string | number;
  method: PaymentMethod;
  amountCents: number;
  installments?: number;
  dueDate?: string;
  customer: {
    name: string;
    email?: string | null;
    document?: string;
    phone?: string;
  };
  cardToken?: string;
  split?: SplitRule[];
  metadata?: Record<string, string>;
}

export interface CreateChargeOutput {
  externalId: string;
  url: string | null;
  pixPayload: string | null;
  pixImage: string | null;
  boletoLine: string | null;
  bankSlipUrl: string | null;
  raw: Record<string, unknown>;
}

export interface PaymentProvider {
  readonly name: GatewayProviderName;
  createCharge(input: CreateChargeInput): Promise<CreateChargeOutput>;
  cancelOrRefund(externalId: string, amountCents?: number): Promise<{ ok: boolean; status: string }>;
}
