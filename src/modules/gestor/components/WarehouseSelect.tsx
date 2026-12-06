import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { listWarehouses, saveWarehouse } from '@/shared/products/lookups';
import type { Warehouse } from '@/shared/products/lookups';

const NEW_OPT = '__new__';

type Props = {
  storeId: string | null;
  /** id do depósito do canal (null = padrão da loja). */
  value: string | null;
  onChange: (id: string | null) => void;
  disabled?: boolean;
};

export default function WarehouseSelect({ storeId, value, onChange, disabled }: Props) {
  const [list, setList] = useState<Warehouse[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (): Promise<Warehouse[]> => {
    if (!storeId) { setLoading(false); return []; }
    try {
      const l = (await listWarehouses(storeId)).filter((w) => w.active && !(w as Warehouse & { is_ecommerce?: boolean }).is_ecommerce);
      setList(l);
      return l;
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar depósitos.');
      return [];
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => { void load(); }, [load]);

  const pick = (v: string) => {
    if (v === NEW_OPT) { setName(''); setOpen(true); return; }
    onChange(v || null);
  };

  const create = async () => {
    const n = name.trim();
    if (!storeId) return;
    if (!n) { showError('Informe o nome do depósito.'); return; }
    setBusy(true);
    try {
      await saveWarehouse(storeId, n, 'physical', null, true);
      const fresh = await load();
      const created = fresh.find((w) => w.name.trim().toLowerCase() === n.toLowerCase());
      if (created) onChange(created.id);
      showSuccess('Depósito criado.');
      setOpen(false);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Loader2 size={16} className="animate-spin text-[color:var(--sll-b-brand)]" />;

  return (
    <>
      <select
        className={sllFieldCls + ' w-full cursor-pointer'}
        disabled={disabled}
        value={value ?? ''}
        onChange={(e) => pick(e.target.value)}
      >
        <option value="">Depósito padrão da loja</option>
        {list.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        <option value={NEW_OPT}>＋ Adicionar novo depósito…</option>
      </select>

      <SllModal
        open={open}
        onOpenChange={(v) => { if (!busy) setOpen(v); }}
        title="Novo depósito"
        size="md"
        footer={(
          <>
            <button type="button" disabled={busy} onClick={() => setOpen(false)} className={sllBtnGhost}>Cancelar</button>
            <button type="button" disabled={busy} onClick={() => void create()} className={sllBtnPrimary}>
              {busy && <Loader2 size={15} className="animate-spin" />}Criar e selecionar
            </button>
          </>
        )}
      >
        <div className="space-y-2">
          <p className="text-xs text-[color:var(--sll-b-tx-400)]">Ele fica disponível para todos os canais.</p>
          <SllField label="Nome do depósito">
            <input
              className={sllFieldCls}
              autoFocus
              value={name}
              maxLength={60}
              placeholder="Ex.: Depósito Filial Sul"
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void create(); }}
            />
          </SllField>
        </div>
      </SllModal>
    </>
  );
}