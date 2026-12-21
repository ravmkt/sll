import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Padrão SLL Hub: contador contínuo de 1% em 1% até 100%
 * para operações assíncronas ou em lotes.
 */
export function useSmoothProgress(stepMs = 350) {
  const [pct, setPct] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stop = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const start = useCallback((initial = 1, cap = 95) => {
    stop();
    setPct((prev) => Math.max(prev, Math.max(1, initial)));
    timerRef.current = setInterval(() => {
      setPct((prev) => (prev < cap ? prev + 1 : prev));
    }, stepMs);
  }, [stepMs, stop]);

  const setExact = useCallback((value: number) => {
    stop();
    setPct(Math.max(0, Math.min(100, Math.round(value))));
  }, [stop]);

  const finish = useCallback(() => {
    stop();
    setPct(100);
  }, [stop]);

  const reset = useCallback(() => {
    stop();
    setPct(0);
  }, [stop]);

  useEffect(() => stop, [stop]);

  return { pct, start, setExact, finish, reset, stop };
}