import { supabase } from '@/lib/supabase';
import type {
  CashExpenseCategory,
  CashMovement,
  CashMovementDirection,
  CashMovementType,
  CashPaymentMethod,
  CashRegister,
  CashSession,
  CashSessionSummary,
  CashSettlement,
} from '../../../types/cashControl';

export async function listCashRegisters(storeId: string): Promise<CashRegister[]> {
  const { data, error } = await supabase
    .from('gestor_cash_registers')
    .select('*')
    .eq('store_id', storeId)
    .order('created_at', { ascending: true });

  if (error) throw new Error(error.message);
  return (data ?? []) as CashRegister[];
}

export async function createCashRegister(params: {
  storeId: string;
  name: string;
  code: string;
  defaultOpeningCents: number;
  criticalDiffCents: number;
  safeCashLimitCents: number;
}): Promise<CashRegister> {
  const { data, error } = await supabase
    .from('gestor_cash_registers')
    .insert({
      store_id: params.storeId,
      name: params.name.trim(),
      code: params.code.trim().toUpperCase(),
      default_opening_cents: params.defaultOpeningCents,
      settings: {
        critical_diff_cents: params.criticalDiffCents,
        max_open_hours: 12,
        safe_cash_limit_cents: params.safeCashLimitCents,
      },
    })
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return data as CashRegister;
}

export async function listExpenseCategories(storeId: string): Promise<CashExpenseCategory[]> {
  const { data, error } = await supabase
    .from('gestor_cash_expense_categories')
    .select('*')
    .eq('store_id', storeId)
    .eq('is_active', true)
    .order('name', { ascending: true });

  if (error) throw new Error(error.message);
  return (data ?? []) as CashExpenseCategory[];
}

export async function listCashSessions(params: {
  storeId: string;
  registerId?: string;
  status?: string;
  limit?: number;
}): Promise<CashSession[]> {
  const PAGE_SIZE = 500;
  const maxRows = params.limit && params.limit > 0 ? params.limit : Infinity;
  const all: CashSession[] = [];
  let from = 0;

  while (all.length < maxRows) {
    const batchSize = Number.isFinite(maxRows) ? Math.min(PAGE_SIZE, maxRows - all.length) : PAGE_SIZE;
    let query = supabase
      .from('gestor_cash_sessions')
      .select('*')
      .eq('store_id', params.storeId)
      .order('opened_at', { ascending: false })
      .range(from, from + batchSize - 1);

    if (params.registerId && params.registerId !== 'all') {
      query = query.eq('register_id', params.registerId);
    }
    if (params.status && params.status !== 'all') {
      query = query.eq('status', params.status);
    }

    const { data, error } = await query;
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as CashSession[];
    all.push(...rows);
    if (rows.length < batchSize) break;
    from += batchSize;
  }

  return all;
}

export async function getCashSessionSummary(sessionId: string): Promise<CashSessionSummary> {
  const { data, error } = await supabase
    .rpc('gestor_cash_session_summary', { p_session_id: sessionId });

  if (error) throw new Error(error.message);
  return data as CashSessionSummary;
}

export async function openCashSessionRpc(params: {
  storeId: string;
  registerId: string;
  openingCents: number;
  notes?: string;
  idempotencyKey: string;
}): Promise<CashSession> {
  const { data, error } = await supabase
    .rpc('gestor_open_cash_session', {
      p_store_id: params.storeId,
      p_register_id: params.registerId,
      p_opening_cents: params.openingCents,
      p_notes: params.notes ?? null,
      p_idempotency_key: params.idempotencyKey,
    });

  if (error) throw new Error(error.message);
  return data as CashSession;
}

export async function createCashMovementRpc(params: {
  storeId: string;
  sessionId: string;
  type: CashMovementType;
  direction: CashMovementDirection;
  paymentMethod: CashPaymentMethod;
  amountCents: number;
  description: string;
  idempotencyKey: string;
  orderId?: string | null;
  categoryId?: string | null;
  reversesMovementId?: string | null;
  receiptUrl?: string | null;
}): Promise<CashMovement> {
  const { data, error } = await supabase
    .rpc('gestor_create_cash_movement', {
      p_store_id: params.storeId,
      p_session_id: params.sessionId,
      p_type: params.type,
      p_direction: params.direction,
      p_payment_method: params.paymentMethod,
      p_amount_cents: params.amountCents,
      p_description: params.description,
      p_idempotency_key: params.idempotencyKey,
      p_order_id: params.orderId ?? null,
      p_category_id: params.categoryId ?? null,
      p_reverses_movement_id: params.reversesMovementId ?? null,
      p_receipt_url: params.receiptUrl ?? null,
    });

  if (error) throw new Error(error.message);
  return data as CashMovement;
}

export async function closeCashSessionRpc(params: {
  storeId: string;
  sessionId: string;
  settlements: Array<{ payment_method: CashPaymentMethod; counted_cents: number }>;
  differenceReason?: string | null;
  receiptUrl?: string | null;
}): Promise<CashSession> {
  const { data, error } = await supabase
    .rpc('gestor_close_cash_session', {
      p_store_id: params.storeId,
      p_session_id: params.sessionId,
      p_settlements: params.settlements,
      p_difference_reason: params.differenceReason ?? null,
      p_receipt_url: params.receiptUrl ?? null,
    });

  if (error) throw new Error(error.message);
  return data as CashSession;
}

export async function approveSessionDivergenceRpc(params: {
  storeId: string;
  sessionId: string;
  notes?: string | null;
}): Promise<CashSession> {
  const { data, error } = await supabase
    .rpc('gestor_approve_cash_session_divergence', {
      p_store_id: params.storeId,
      p_session_id: params.sessionId,
      p_notes: params.notes ?? null,
    });

  if (error) throw new Error(error.message);
  return data as CashSession;
}

export async function reopenOrCancelSessionRpc(params: {
  storeId: string;
  sessionId: string;
  mode: 'reopen' | 'cancel';
  reason: string;
}): Promise<CashSession> {
  const { data, error } = await supabase
    .rpc('gestor_reopen_or_cancel_cash_session', {
      p_store_id: params.storeId,
      p_session_id: params.sessionId,
      p_mode: params.mode,
      p_reason: params.reason,
    });

  if (error) throw new Error(error.message);
  return data as CashSession;
}

export async function uploadCashReceipt(params: {
  storeId: string;
  file: File;
}): Promise<string> {
  const safeName = params.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const filePath = `${params.storeId}/caixa/${Date.now()}-${safeName}`;
  const { error } = await supabase.storage
    .from('store-files')
    .upload(filePath, params.file, { upsert: false });

  if (error) throw new Error(error.message);
  const { data } = supabase.storage.from('store-files').getPublicUrl(filePath);
  return data.publicUrl;
}

export interface PaginatedMovementsResult {
  items: CashMovement[];
  totalCount: number;
  sumInCents: number;
  sumOutCents: number;
}

export async function queryCashMovements(params: {
  storeId: string;
  sessionId?: string;
  type?: string;
  paymentMethod?: string;
  operatorId?: string;
  search?: string;
  minCents?: number;
  maxCents?: number;
  startIso?: string;
  endIso?: string;
  page: number;
  pageSize?: number;
  sortBy: 'created_at' | 'amount_cents' | 'type' | 'payment_method';
  sortDir: 'asc' | 'desc';
}): Promise<PaginatedMovementsResult> {
  const pageSize = params.pageSize ?? 50;
  const from = Math.max(0, (params.page - 1) * pageSize);
  const to = from + pageSize - 1;

  let query = supabase
    .from('gestor_cash_movements')
    .select('*', { count: 'exact' })
    .eq('store_id', params.storeId);

  if (params.sessionId && params.sessionId !== 'all') {
    query = query.eq('session_id', params.sessionId);
  }
  if (params.type && params.type !== 'all') {
    query = query.eq('type', params.type);
  }
  if (params.paymentMethod && params.paymentMethod !== 'all') {
    query = query.eq('payment_method', params.paymentMethod);
  }
  if (params.operatorId && params.operatorId !== 'all') {
    query = query.eq('created_by', params.operatorId);
  }
  if (typeof params.minCents === 'number' && params.minCents > 0) {
    query = query.gte('amount_cents', params.minCents);
  }
  if (typeof params.maxCents === 'number' && params.maxCents > 0) {
    query = query.lte('amount_cents', params.maxCents);
  }
  if (params.startIso) {
    query = query.gte('created_at', params.startIso);
  }
  if (params.endIso) {
    query = query.lte('created_at', params.endIso);
  }
  if (params.search && params.search.trim().length > 0) {
    const term = params.search.trim().replace(/[%_]/g, '');
    query = query.or(`description.ilike.%${term}%,idempotency_key.ilike.%${term}%`);
  }

  query = query.order(params.sortBy, { ascending: params.sortDir === 'asc' }).range(from, to);

  const { data, error, count } = await query;
  if (error) throw new Error(error.message);

  const items = (data ?? []) as CashMovement[];
  let sumInCents = 0;
  let sumOutCents = 0;
  for (const m of items) {
    if (m.direction === 'in') sumInCents += m.amount_cents;
    else sumOutCents += m.amount_cents;
  }

  return {
    items,
    totalCount: count ?? items.length,
    sumInCents,
    sumOutCents,
  };
}

export async function getSessionSettlements(sessionId: string): Promise<CashSettlement[]> {
  const { data, error } = await supabase
    .from('gestor_cash_settlements')
    .select('*')
    .eq('session_id', sessionId)
    .order('payment_method', { ascending: true });

  if (error) throw new Error(error.message);
  return (data ?? []) as CashSettlement[];
}