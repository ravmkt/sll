import { supabase } from '@/lib/supabase';

const sb: any = supabase;

export interface CommissionMember {
  id: string;
  user_id: string | null;
  name: string;
  email: string | null;
  commission_pct: number | null;
  active: boolean;
}

export interface SellerReportRow {
  order_id: string;
  number: number;
  created_at: string;
  seller_id: string;
  status: string;
  payment_status: string;
  canceled: boolean;
  base_value: number;
  pct: number;
  commission: number;
}

export interface SellerReport {
  commission_base: string;
  commission_on_cancel: string;
  is_manager: boolean;
  totals: { orders: number; sales: number; commission: number; canceled: number };
  rows: SellerReportRow[];
}

export async function listCommissionMembers(storeId: string): Promise<CommissionMember[]> {
  const { data, error } = await sb.rpc('gestor_pdv_commission_members', { p_store: storeId });
  if (error) throw new Error(error.message);
  return ((data ?? []) as any[]).map((m) => ({
    id: String(m.id),
    user_id: m.user_id ?? null,
    name: String(m.name ?? ''),
    email: m.email ?? null,
    commission_pct: m.commission_pct === null || m.commission_pct === undefined ? null : Number(m.commission_pct),
    active: m.active !== false,
  }));
}

export async function setMemberCommission(storeId: string, memberId: string, pct: number | null): Promise<void> {
  const { error } = await sb.rpc('gestor_pdv_set_commission', { p_store: storeId, p_member: memberId, p_pct: pct });
  if (error) throw new Error(error.message);
}

/** from e to em dias locais (to inclusivo). O servidor recebe to exclusivo. */
export async function getSellerReport(storeId: string, from: string, to: string, sellerId: string | null): Promise<SellerReport> {
  const start = new Date(from + 'T00:00:00');
  const end = new Date(to + 'T00:00:00');
  end.setDate(end.getDate() + 1);
  const { data, error } = await sb.rpc('gestor_pdv_seller_report', {
    p_store: storeId,
    p_from: start.toISOString(),
    p_to: end.toISOString(),
    p_seller: sellerId,
  });
  if (error) throw new Error(error.message);
  const d = (data ?? {}) as any;
  const t = d.totals ?? {};
  return {
    commission_base: String(d.commission_base ?? 'items_net'),
    commission_on_cancel: String(d.commission_on_cancel ?? 'reverse'),
    is_manager: d.is_manager === true || d.is_manager === 'true',
    totals: {
      orders: Number(t.orders ?? 0),
      sales: Number(t.sales ?? 0),
      commission: Number(t.commission ?? 0),
      canceled: Number(t.canceled ?? 0),
    },
    rows: ((d.rows ?? []) as any[]).map((r) => ({
      order_id: String(r.order_id),
      number: Number(r.number),
      created_at: String(r.created_at),
      seller_id: String(r.seller_id),
      status: String(r.status ?? ''),
      payment_status: String(r.payment_status ?? ''),
      canceled: r.canceled === true,
      base_value: Number(r.base_value ?? 0),
      pct: Number(r.pct ?? 0),
      commission: Number(r.commission ?? 0),
    })),
  };
}