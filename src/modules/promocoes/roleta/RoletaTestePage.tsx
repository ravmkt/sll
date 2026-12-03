import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { getMyStore } from '../studio-artes/studioService';
import { getWheel, type Prize, type Wheel } from './roletaService';
import { WheelPreview } from './WheelPreview';

export function RoletaTestePage() {
  const { wheelId } = useParams<{ wheelId: string }>();
  const [wheel, setWheel] = useState<Wheel | null>(null);
  const [prizes, setPrizes] = useState<Prize[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<Prize | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!wheelId) return;
    getMyStore()
      .then(async (s) => {
        if (!s) throw new Error('store');
        const r = await getWheel(wheelId, s.id);
        setWheel(r.wheel);
        setPrizes(r.prizes);
      })
      .catch(() => setError('Não foi possível carregar a roleta.'));
    return () => window.clearTimeout(timer.current);
  }, [wheelId]);

  const spin = () => {
    if (spinning || !wheel || prizes.length === 0) return;
    const weights = prizes.map((p) => Math.max(Number(p.chance) || 0, 0));
    let r = Math.random() * (weights.reduce((a, b) => a + b, 0) || 1);
    let idx = prizes.length - 1;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r < 0) { idx = i; break; }
    }
    const step = 360 / prizes.length;
    const center = (idx + 0.5) * step + (Math.random() - 0.5) * step * 0.7;
    setResult(null);
    setSpinning(true);
    setRotation(Math.ceil(rotation / 360) * 360 + 360 * 5 + (360 - center));
    timer.current = window.setTimeout(() => { setSpinning(false); setResult(prizes[idx]); }, 5200);
  };

  if (error) return <div className="p-6 text-destructive">{error}</div>;
  if (!wheel) return <div className="p-6 text-muted-foreground">Carregando...</div>;
  const s = wheel.style;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-5 bg-background p-6 text-center">
      <WheelPreview labels={prizes.map((p) => p.label)} style={s} size={340} rotation={rotation} spinning={spinning} />
      <button
        type="button" onClick={spin} disabled={spinning}
        className="rounded-md px-8 py-3 text-base font-semibold disabled:opacity-60"
        style={{ background: s.button_bg, color: s.button_fg }}
      >
        {spinning ? 'Girando...' : s.button_text}
      </button>
      <div className="min-h-[56px]">
        {result && (
          <div>
            <p className="text-lg font-bold text-[color:var(--sll-p-text)]">
              {result.prize_type === 'no_prize' ? result.label : `Você ganhou: ${result.label}`}
            </p>
            {result.coupon_code && (
              <p className="text-sm text-muted-foreground">
                Cupom: <strong className="text-[color:var(--sll-p-text)]">{result.coupon_code}</strong>
              </p>
            )}
          </div>
        )}
      </div>
      <p className="text-xs text-muted-foreground">Modo de teste: sorteio simulado neste navegador. O sorteio real acontece no servidor.</p>
    </div>
  );
}

export default RoletaTestePage;