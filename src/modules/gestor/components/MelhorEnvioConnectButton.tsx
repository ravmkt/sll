import { useState } from 'react';
import { Loader2, Plug } from 'lucide-react';
import { startMelhorEnvioConnect } from '../services/melhorEnvio';

type Props = { storeId: string; disabled?: boolean; label?: string };

export default function MelhorEnvioConnectButton({ storeId, disabled, label = 'Conectar Melhor Envio' }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connect = async () => {
    setLoading(true);
    setError(null);
    try {
      window.location.href = await startMelhorEnvioConnect(storeId);
    } catch (e) {
      setError((e as Error).message);
      setLoading(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={connect}
        disabled={disabled || loading}
        className="inline-flex items-center gap-2 rounded-lg bg-[color:var(--sll-b-brand)] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[color:var(--sll-b-brand-hover)] disabled:cursor-not-allowed disabled:opacity-50"
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plug className="h-4 w-4" />}
        {label}
      </button>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}