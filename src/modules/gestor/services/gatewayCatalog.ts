export type GatewayStatus = 'integrable' | 'soon';

export interface GatewayCatalogItem {
  provider: string;
  name: string;
  logo: string;
  status: GatewayStatus;
  desc: string;
  keyLabel?: string;
  keyPlaceholder?: string;
  keyHelp?: string;
  /** Gateway que devolve a taxa real de cada cobranca (nao precisa de taxa manual). */
  feesFromGateway?: boolean;
}

export const GATEWAY_CATALOG: GatewayCatalogItem[] = [
  {
    provider: 'asaas', name: 'Asaas', logo: 'gate-asaas.png', status: 'integrable', feesFromGateway: true,
    desc: 'Pix, cartão e boleto com confirmação automática de pagamento.',
    keyLabel: 'Chave de API (começa com $aact_)', keyPlaceholder: '$aact_...',
    keyHelp: 'Painel do Asaas › Integrações › Chave de API. A chave de sandbox ($aact_hmlg_) funciona em modo teste.',
  },
  {
    provider: 'pagarme', name: 'Pagar.me', logo: 'gate-pagarme.png', status: 'integrable',
    desc: 'Cartão, Pix e boleto para lojas de alto volume.',
    keyLabel: 'Chave secreta (começa com sk_)', keyPlaceholder: 'sk_test_... ou sk_...',
    keyHelp: 'Painel do Pagar.me › Configurações › Chaves. Use a chave secreta, nunca a pública (pk_). Chave sk_test_ funciona em modo teste.',
  },
  { provider: 'mercadopago', name: 'Mercado Pago', logo: 'gate-mercadopago.png', status: 'soon', desc: 'Em breve.' },
  { provider: 'stripe', name: 'Stripe', logo: 'gate-stripe.png', status: 'soon', desc: 'Em breve.' },
  { provider: 'paypal', name: 'PayPal', logo: 'gate-paypal.png', status: 'soon', desc: 'Em breve.' },
  { provider: 'pagseguro', name: 'PagBank', logo: 'gate-pagbank.png', status: 'soon', desc: 'Em breve.' },
  { provider: 'appmax', name: 'Appmax', logo: 'gate-appmax.png', status: 'soon', desc: 'Em breve.' },
  { provider: 'infinitypay', name: 'InfinityPay', logo: 'gate-infinitypay.png', status: 'soon', desc: 'Em breve.' },
  { provider: 'vindi', name: 'Vindi', logo: 'gate-vindi.png', status: 'soon', desc: 'Em breve.' },
];

export const gatewayItem = (provider: string): GatewayCatalogItem | undefined =>
  GATEWAY_CATALOG.find((g) => g.provider === provider);