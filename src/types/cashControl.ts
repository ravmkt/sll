export type CashSessionStatus = 'open' | 'closed' | 'divergent' | 'cancelled';

export type CashMovementType =
  | 'sale'
  | 'sangria'
  | 'suprimento'
  | 'despesa'
  | 'estorno'
  | 'ajuste'
  | 'transferencia'
  | 'abertura'
  | 'fechamento';

export type CashMovementDirection = 'in' | 'out';

export type CashPaymentMethod =
  | 'dinheiro'
  | 'pix'
  | 'debito'
  | 'credito'
  | 'credito_parcelado'
  | 'boleto'
  | 'vale'
  | 'outro';

export type CashActionPermission =
  | 'ver'
  | 'abrir'
  | 'fechar'
  | 'sangria'
  | 'suprimento'
  | 'despesa'
  | 'ajustar'
  | 'reabrir'
  | 'aprovar'
  | 'exportar';

export interface CashRegisterSettings {
  critical_diff_cents: number;
  max_open_hours: number;
  safe_cash_limit_cents: number;
}

export interface CashRegister {
  id: string;
  store_id: string;
  name: string;
  code: string;
  is_active: boolean;
  default_opening_cents: number;
  settings: CashRegisterSettings;
  created_at: string;
  created_by: string;
}

export interface CashSession {
  id: string;
  store_id: string;
  register_id: string;
  status: CashSessionStatus;
  opened_at: string;
  opened_by: string;
  opening_cents: number;
  closed_at: string | null;
  closed_by: string | null;
  counted_cents: number | null;
  expected_cents: number | null;
  difference_cents: number | null;
  difference_reason: string | null;
  approval_required: boolean;
  approved_by: string | null;
  approved_at: string | null;
  notes: string | null;
  reopened_count: number;
  reopen_reason: string | null;
  receipt_url: string | null;
  created_at: string;
  created_by: string;
}

export interface CashSettlement {
  id?: string;
  store_id?: string;
  session_id?: string;
  payment_method: CashPaymentMethod;
  expected_cents: number;
  counted_cents: number;
  difference_cents: number;
}

export interface CashExpenseCategory {
  id: string;
  store_id: string;
  slug: string;
  name: string;
  is_active: boolean;
}

export interface CashMovement {
  id: string;
  store_id: string;
  session_id: string;
  type: CashMovementType;
  direction: CashMovementDirection;
  payment_method: CashPaymentMethod;
  amount_cents: number;
  order_id: string | null;
  category_id: string | null;
  reverses_movement_id: string | null;
  receipt_url: string | null;
  description: string;
  metadata: Record<string, unknown>;
  idempotency_key: string;
  created_at: string;
  created_by: string;
}

export interface CashSessionSummary {
  session_id: string;
  store_id: string;
  register_id: string;
  status: CashSessionStatus;
  opened_at: string;
  closed_at: string | null;
  open_duration_seconds: number;
  opening_cents: number;
  expected_cash_cents: number;
  counted_cents: number | null;
  difference_cents: number | null;
  difference_reason: string | null;
  approval_required: boolean;
  approved_by: string | null;
  approved_at: string | null;
  total_in_cents: number;
  total_out_cents: number;
  sales_total_cents: number;
  sales_cash_cents: number;
  movements_count: number;
  first_movement_at: string | null;
  last_movement_at: string | null;
  by_type: Record<string, { in_cents: number; out_cents: number; count: number }>;
  by_payment_method: Record<string, { in_cents: number; out_cents: number; net_cents: number }>;
  settlements: CashSettlement[];
}

export type CashTabKey = 'resumo' | 'movimentos' | 'fechamentos' | 'fluxo';

export type CashPeriodPreset = 'hoje' | '7d' | '30d' | 'mes' | 'personalizado';

export interface CashFiltersState {
  aba: CashTabKey;
  caixa: string;
  periodo: CashPeriodPreset;
  dataInicio?: string;
  dataFim?: string;
  sessao?: string;
  operador?: string;
  tipo: string;
  forma: string;
  valorMinCents?: number;
  valorMaxCents?: number;
  statusSessao?: string;
  q: string;
  page: number;
  sortBy: 'created_at' | 'amount_cents' | 'type' | 'payment_method';
  sortDir: 'asc' | 'desc';
}