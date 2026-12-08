import { useMemo, useState } from 'react';
import { ExternalLink, Info, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { showError } from '@/utils/toast';
import type { ChannelRow, WarehouseOpt } from '../services/canaisConfig';
import ChannelLogo from './ChannelLogo';

export type AddChannelKind = 'physical' | 'ecommerce';
export type AddChannelPayload = {
  kind: AddChannelKind;
  /** null = o servidor gera a chave (loja fisica). */
  key: string | null;
  label: string;
  warehouseId: string | null;
  /** Canal de pagamentos que o novo canal segue; null = configuracao propria. */
  inherit: string | null;
};

type Tab = 'physical' | 'ecommerce' | 'marketplace';
type Opt = { key: string; label: string };

const OTHER_PLATFORMS: Opt[] = [
  { key: 'nuvemshop', label: 'Nuvemshop' },
  { key: 'shopify', label: 'Shopify' },
  { key: 'woocommerce', label: 'WooCommerce' },
  { key: 'tray', label: 'Tray' },
  { key: 'vtex', label: 'VTEX' },
  { key: 'bagy', label: 'Bagy' },
  { key: 'cartpanda', label: 'CartPanda' },
  { key: 'irroba', label: 'Irroba' },
  { key: 'lojaintegrada', label: 'Loja Integrada' },
];
const MARKETPLACE: Opt[] = [
  { key: 'mercadolivre', label: 'Mercado Livre' },
  { key: 'shopee', label: 'Shopee' },
  { key: 'amazon', label: 'Amazon' },
  { key: 'tiktok', label: 'TikTok Shop' },
];

const TABS: { id: Tab; label: string }[] = [
  { id: 'physical', label: 'PDV (loja física)' },
  { id: 'ecommerce', label: 'E-commerce' },
  { id: 'marketplace', label: 'Marketplace' },
];

type Props = {
  channels: ChannelRow[];
  warehouses: WarehouseOpt[];
  onSubmit: (p: AddChannelPayload) => Promise<void>;
  onClose: () => void;
  /** Abre o modal de instalacao do canal (Yampi / GTM) dentro da pagina Canais. */
  onInstall?: (channel: string) => void;
};

export default function AddChannelModal({ channels, warehouses, onSubmit, onClose, onInstall }: Props) {
  const [tab, setTab] = useState<Tab>('physical');
  const [name, setName] = useState('');
  const [pick, setPick] = useState('');
  const [follow, setFollow] = useState(true);
  const [wh, setWh] = useState('');
  const [busy, setBusy] = useState(false);

  const base = useMemo(
    () => channels.find((c) => c.is_fin_base)?.channel
      ?? channels.find((c) => !c.inherit_from)?.channel ?? null,
    [channels],
  );
  const taken = (k: string) => channels.some((c) => c.channel === k);
  const defWh = (warehouses.find((w) => w.is_ecommerce) ?? warehouses[0])?.id ?? '';
  const selCls = 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)]';
  const idleCls = 'border-transparent hover:border-[color:var(--sll-b-brand)]';
  const showFields = tab === 'physical' || (tab === 'ecommerce' && !!pick);

  function goYampi() {
    if (busy) return;
    onClose();
    onInstall?.('yampi');
  }

  async function submit() {
    const inherit = follow && base ? base : null;
    const warehouseId = wh || null;
    let payload: AddChannelPayload;
    if (tab === 'physical') {
      if (!name.trim()) { showError('Informe o nome da loja.'); return; }
      payload = { kind: 'physical', key: null, label: name.trim(), warehouseId, inherit };
    } else if (tab === 'ecommerce') {
      const o = OTHER_PLATFORMS.find((x) => x.key === pick);
      if (!o) { showError('Escolha a plataforma.'); return; }
      payload = { kind: 'ecommerce', key: o.key, label: o.label, warehouseId, inherit };
    } else {
      return;
    }
    setBusy(true);
    try {
      await onSubmit(payload);
      onClose();
      if (payload.kind === 'ecommerce' && payload.key) onInstall?.(payload.key);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SllModal
      open
      onOpenChange={(v) => { if (!v && !busy) onClose(); }}
      title="Adicionar canal"
      size="md"
      footer={(
        <>
          <button type="button" disabled={busy} onClick={onClose} className={sllBtnGhost}>Cancelar</button>
          <button
            type="button"
            disabled={busy || tab === 'marketplace' || (tab === 'ecommerce' && !pick)}
            onClick={() => void submit()}
            className={sllBtnPrimary}
          >
            {busy && <Loader2 size={15} className="animate-spin" />}Adicionar
          </button>
        </>
      )}
    >
      <div className="space-y-4 text-[color:var(--sll-p-text)]">
        <div className="flex flex-wrap gap-2">
          {TABS.map((t) => (
            <button
              key={t.id} type="button" onClick={() => setTab(t.id)}
              className={cn('cursor-pointer rounded-xl border px-3 py-1.5 text-sm font-semibold transition', tab === t.id ? selCls : idleCls)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'physical' && (
          <SllField label="Nome da loja *">
            <input className={sllFieldCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Loja Centro" autoFocus />
          </SllField>
        )}

        {tab === 'ecommerce' && (
          <div className="space-y-4">
            <button
              type="button" disabled={busy} onClick={goYampi}
              className={cn('flex w-full cursor-pointer items-center gap-3 rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-40', idleCls)}
            >
              <ChannelLogo channel="yampi" label="Yampi" size={40} />
              <span className="flex-1">
                <span className="block text-sm font-bold">Yampi</span>
                <span className="block text-xs opacity-70">Integração direta: conecte sua conta e o canal é criado automaticamente.</span>
              </span>
              <ExternalLink size={16} className="opacity-60" />
            </button>

            <div>
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wider opacity-70">Outras plataformas <span className="normal-case">(via GTM)</span></p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {OTHER_PLATFORMS.map((o) => {
                  const used = taken(o.key);
                  return (
                    <button
                      key={o.key} type="button" disabled={used} onClick={() => setPick(o.key)}
                      className={cn('flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border p-3 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40', pick === o.key ? selCls : idleCls)}
                    >
                      <ChannelLogo channel={o.key} label={o.label} size={36} />
                      {o.label}
                      {used && <span className="text-[10px] font-bold uppercase opacity-70">Já adicionado</span>}
                    </button>
                  );
                })}
              </div>
              <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] p-3 text-xs leading-relaxed text-[color:var(--sll-p-text)]">
                <Info size={16} className="mt-0.5 shrink-0 text-[color:var(--sll-b-brand)]" />
                <p>
                  <strong className="font-bold text-[color:var(--sll-b-brand)]">Integração via Google Tag Manager:</strong> certifique-se de que a plataforma escolhida já esteja com o <strong>mesmo contêiner do GTM instalado</strong>. Ao adicionar, abrem as instruções de instalação e o canal ativa sozinho quando a instalação for confirmada.
                </p>
              </div>
            </div>
          </div>
        )}

        {tab === 'marketplace' && (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {MARKETPLACE.map((o) => (
                <div key={o.key} className="flex flex-col items-center gap-1.5 rounded-xl border border-transparent p-3 text-xs font-semibold opacity-50">
                  <ChannelLogo channel={o.key} label={o.label} size={36} />
                  {o.label}
                  <span className="text-[10px] font-bold uppercase">Em breve</span>
                </div>
              ))}
            </div>
            <p className="text-xs opacity-70">As integrações com marketplaces ainda estão em desenvolvimento.</p>
          </>
        )}

        {showFields && (
          <>
            {base && (
              <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
                <input type="checkbox" className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]" checked={follow} onChange={(e) => setFollow(e.target.checked)} />
                Forma de Pagamento Padrão
              </label>
            )}
            <SllField label="Depósito">
              <select className={sllFieldCls + ' cursor-pointer'} value={wh || defWh} onChange={(e) => setWh(e.target.value)}>
                {warehouses.length === 0 && <option value="">Depósito Padrão</option>}
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </SllField>
            <p className="text-[11px] opacity-70">
              {tab === 'ecommerce' ? 'Depois de adicionar, instale o script na loja pelo Google Tag Manager.' : 'Depois de criada, a loja aparece em Canais.'}
            </p>
          </>
        )}
      </div>
    </SllModal>
  );
}