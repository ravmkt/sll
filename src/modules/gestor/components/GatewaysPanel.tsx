import { useCallback, useEffect, useState } from 'react';
import { Loader2, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { GATEWAY_PROVIDERS, addGateway, gatewayName, listGateways } from '../services/financeiroGateways';
import type { StoreGateway } from '../services/financeiroGateways';

interface Props { storeId: string | null; canEdit: boolean; onChanged?: () => void }

export default function GatewaysPanel({ storeId, canEdit, onChanged }: Props) {
  const [rows, setRows] = useState<StoreGateway[]>([]);
  const [loading, setLoading] = useState(true);
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    try { setRows(await listGateways(storeId)); }
    catch (e) { showError((e as Error).message || 'Erro ao carregar os gateways.'); }
    finally { setLoading(false); }
  }, [storeId]);

  useEffect(() => { void load(); }, [load]);

  const free = GATEWAY_PROVIDERS.filter((p) => !rows.some((r) => r.provider === p));

  const add = async () => {
    if (!storeId || !pick) return;
    setBusy(true);
    try {
      await addGateway(storeId, pick);
      showSuccess(`${gatewayName(pick)} cadastrado.`);
      setPick('');
      await load();
      onChanged?.();
    } catch (e) { showError((e as Error).message); }
    finally { setBusy(false); }
  };

  if (loading) return <Loader2 size={18} className="animate-spin text-[color:var(--sll-b-brand)]" />;

  return (
    <div className="space-y-3">
      {rows.length === 0 && <p className="text-sm text-[color:var(--sll-b-tx-400)]">Nenhum gateway cadastrado.</p>}
      <ul className="space-y-2">
        {rows.map((g) => (
          <li key={g.provider} className="flex flex-wrap items-center gap-3 rounded-xl border border-[color:var(--sll-b-card-bd)] px-3 py-2 text-sm">
            <span className="font-semibold text-[color:var(--sll-p-text)]">{gatewayName(g.provider)}</span>
            <span className={cn('rounded-full px-2.5 py-0.5 text-[11px] font-bold',
              g.enabled ? 'bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]' : 'border border-[color:var(--sll-b-card-bd)] text-[color:var(--sll-b-tx-400)]')}>
              {g.enabled ? 'Ativo' : g.has_secret ? 'Chave cadastrada' : 'Sem chave'}
              {g.has_secret ? ` · ${g.mode === 'live' ? 'Produção' : 'Teste'}` : ''}
            </span>
          </li>
        ))}
      </ul>
      {canEdit && free.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <select className={sllFieldCls + ' max-w-[16rem] cursor-pointer'} disabled={busy} value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Escolha um gateway...</option>
            {free.map((p) => <option key={p} value={p}>{gatewayName(p)}</option>)}
          </select>
          <button type="button" disabled={!pick || busy} onClick={() => void add()} className={sllBtnGhost}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />} Adicionar gateway
          </button>
        </div>
      )}
      <p className="text-xs text-[color:var(--sll-b-tx-400)]">
        Hoje só o Pagar.me e o Asaas conectam por chave. Os demais servem para cadastrar as taxas e escolher o gateway de cada canal.
      </p>
    </div>
  );
}