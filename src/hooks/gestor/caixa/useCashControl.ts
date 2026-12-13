import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../../lib/supabaseClient';
import type {
  CashExpenseCategory,
  CashMovement,
  CashRegister,
  CashSession,
  CashSessionSummary,
} from '../../../types/cashControl';
import {
  getCashSessionSummary,
  listCashRegisters,
  listCashSessions,
  listExpenseCategories,
  queryCashMovements,
} from '../../../services/gestor/caixa/cashService';

export function useCashControl(params: {
  storeId: string | null | undefined;
  selectedRegisterId: string;
}) {
  const { storeId, selectedRegisterId } = params;

  const [registers, setRegisters] = useState<CashRegister[]>([]);
  const [sessions, setSessions] = useState<CashSession[]>([]);
  const [activeSession, setActiveSession] = useState<CashSession | null>(null);
  const [summary, setSummary] = useState<CashSessionSummary | null>(null);
  const [recentMovements, setRecentMovements] = useState<CashMovement[]>([]);
  const [categories, setCategories] = useState<CashExpenseCategory[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const debounceTimer = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    if (!storeId) return;
    setLoading(true);
    setError(null);
    try {
      const [regs, sess, cats] = await Promise.all([
        listCashRegisters(storeId),
        listCashSessions({ storeId, registerId: selectedRegisterId, limit: 50 }),
        listExpenseCategories(storeId),
      ]);
      setRegisters(regs);
      setSessions(sess);
      setCategories(cats);

      const currentOpen =
        sess.find((s) => s.status === 'open' && (selectedRegisterId === 'all' || s.register_id === selectedRegisterId)) ??
        null;
      setActiveSession(currentOpen);

      if (currentOpen) {
        const [sum, movs] = await Promise.all([
          getCashSessionSummary(currentOpen.id),
          queryCashMovements({
            storeId,
            sessionId: currentOpen.id,
            page: 1,
            pageSize: 10,
            sortBy: 'created_at',
            sortDir: 'desc',
          }),
        ]);
        setSummary(sum);
        setRecentMovements(movs.items);
      } else {
        setSummary(null);
        const fallbackMovs = await queryCashMovements({
          storeId,
          page: 1,
          pageSize: 10,
          sortBy: 'created_at',
          sortDir: 'desc',
        });
        setRecentMovements(fallbackMovs.items);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar dados do caixa.');
    } finally {
      setLoading(false);
    }
  }, [storeId, selectedRegisterId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!storeId || !activeSession?.id) return;

    const channel = supabase
      .channel(`cash-movements-${storeId}-${activeSession.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'erp',
          table: 'cash_movements',
          filter: `session_id=eq.${activeSession.id}`,
        },
        () => {
          if (debounceTimer.current) {
            window.clearTimeout(debounceTimer.current);
          }
          debounceTimer.current = window.setTimeout(() => {
            void refresh();
          }, 300);
        }
      )
      .subscribe();

    return () => {
      if (debounceTimer.current) {
        window.clearTimeout(debounceTimer.current);
      }
      void supabase.removeChannel(channel);
    };
  }, [storeId, activeSession?.id, refresh]);

  return {
    registers,
    sessions,
    activeSession,
    summary,
    recentMovements,
    categories,
    loading,
    error,
    refresh,
  };
}