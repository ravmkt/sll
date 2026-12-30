import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { cn } from '@/lib/utils';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { showError } from '@/utils/toast';
import { getFinConfig } from '../services/financeiro';
import { DEFAULT_GATEWAY_SETTINGS, getGatewaySettings, listGateways } from '../services/financeiroGateways';
import type { GatewaySettings, StoreGateway } from '../services/financeiroGateways';
import { GATEWAY_CATALOG, gatewayItem } from '../services/gatewayCatalog';
import type { GatewayCatalogItem } from '../services/gatewayCatalog';
import { resolveBaseChannel } from '../services/meiosPagamento';
import GatewayConfigModal from '../components/GatewayConfigModal';
import GatewayConnectModal from '../components/GatewayConnectModal';
import PixConfigModal from '../components/PixConfigModal';

const cardBaseCls =
  'relative flex h-full min-h-[11.5rem] w-full flex-col items-center justify-center gap-2 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-5 text-center shadow-sm transition';
const cardHoverCls = 'cursor-pointer hover:border-[color:var(--sll-b-brand)]';

const okChip =
  'rounded-full border border-[color:var(--sll-success)] bg-[color:color-mix(in_srgb,var(--sll-success)_10%,transparent)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-success)]';
const mutedChip =
  'rounded-full border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-text-muted)]';

function GatewayLogoBig({ provider, name, dim }: { provider: string; name: string; dim?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <span className="text-2xl font-extrabold text-[color:var(--sll-p-text)]">{name}</span>;
  }
  return (
    <img
      src={provider === 'asaas' ? 'https://baas.asaas.com/selos/Servicos_financeiros_Asaas-Reduzida-Positivo.svg?id=bc6f17b8-6e46-4dad-b027-cb0d177924ac' : `/assets/platforms/gate-${provider}.png`}
      alt={name}
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn(
        'h-20 max-h-24 w-auto max-w-[85%] object-contain mix-blend-multiply',
        dim && 'opacity-50 grayscale'
      )}
    />
  );
}

type CardProps = {
  item: GatewayCatalogItem;
  gw: StoreGateway | undefined;
  st: GatewaySettings;
  canEdit: boolean;
  onConnect: () => void;
  onConfig: () => void;
};

function GatewayCard({ item, gw, canEdit, onConnect, onConfig }: CardProps) {
  if (item.status === 'soon') {
    return (
      <div className={cardBaseCls}>
        <span className="absolute right-3 top-3">
          <span className={mutedChip}>Indisponível · Use Pix, Asaas ou Pagar.me</span>
        </span>
        <div className="mt-3 flex items-center justify-center">
          <GatewayLogoBig provider={item.provider} name={item.name} dim />
        </div>
        <p className="sll-caption text-center">{item.desc}</p>
      </div>
    );
  }

  const isConnected = Boolean(gw?.has_secret && gw?.enabled);
  const chip = isConnected
    ? <span className={okChip}>Conectado</span>
    : <span className={mutedChip}>Não conectado</span>;

  const content = (
    <>
      <span className="absolute right-3 top-3">{chip}</span>
      <div className="mt-3 flex items-center justify-center">
        <GatewayLogoBig provider={item.provider} name={item.name} />
      </div>
      <p className="sll-caption max-w-[260px] text-center">{item.desc}</p>
    </>
  );

  if (!gw?.has_secret) {
    return canEdit ? (
      <button type="button" onClick={onConnect} className={cn(cardBaseCls, cardHoverCls)}>
        {content}
      </button>
    ) : (
      <div className={cardBaseCls}>{content}</div>
    );
  }

  return (
    <button type="button" onClick={onConfig} className={cn(cardBaseCls, cardHoverCls)}>
      {content}
    </button>
  );
}

type PixCardProps = { hasKey: boolean; onOpen: () => void };

function PixCard({ hasKey, onOpen }: PixCardProps) {
  return (
    <button type="button" onClick={onOpen} className={cn(cardBaseCls, cardHoverCls)}>
      <span className="absolute right-3 top-3">
        {hasKey ? <span className={okChip}>Conectado</span> : <span className={mutedChip}>Não conectado</span>}
      </span>
      <div className="mt-3 flex items-center justify-center">
        <GatewayLogoBig provider="pix" name="Pix" />
      </div>
      <p className="sll-caption max-w-[260px] text-center">
        Chave Pix da loja e validade do Pix por chave (QR manual).
      </p>
    </button>
  );
}

export default function MeiosPagamentoPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const canalRef = useRef('');
  const [canal, setCanal] = useState('');
  const [canEdit, setCanEdit] = useState(false);
  const [gws, setGws] = useState<StoreGateway[]>([]);
  const [cfgs, setCfgs] = useState<Record<string, GatewaySettings>>({});
  const [loading, setLoading] = useState(true);
  const [connectFor, setConnectFor] = useState<string | null>(null);
  const [configFor, setConfigFor] = useState<string | null>(null);
  const [pixOpen, setPixOpen] = useState(false);
  const [hasPixKey, setHasPixKey] = useState(false);

  const load = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    try {
      const base = canalRef.current || await resolveBaseChannel(storeId);
      canalRef.current = base;
      setCanal(base);
      const [g, s, f] = await Promise.all([listGateways(storeId), getGatewaySettings(storeId), getFinConfig(storeId, base)]);
      setGws(g); setCfgs(s); setCanEdit(f.can_edit);
      const pk = (f.settings as Record<string, unknown> | undefined)?.pix_key;
      setHasPixKey(typeof pk === 'string' && pk.trim() !== '');
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar os meios de pagamento.');
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => { if (!lojaLoading) void load(); }, [lojaLoading, load]);

  if (loading || lojaLoading || !storeId) {
    return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" /></div>;
  }

  const connectItem = connectFor ? gatewayItem(connectFor) : undefined;
  const configItem = configFor ? gatewayItem(configFor) : undefined;
  const configGw = configFor ? gws.find((g) => g.provider === configFor) : undefined;

  return (
    <div className="space-y-4">
      <SllPageHeader
        title="Meios de pagamento"
        subtitle="Clique em um gateway para conectar ou gerenciar a configuração."
      />

      {!canEdit && (
        <p className="rounded-xl border border-[color:var(--sll-warning)] bg-[color:var(--sll-surface-2)] px-4 py-2 text-sm font-medium text-[color:var(--sll-text)]">
          Você pode ver estas configurações, mas só o dono e quem tem permissão de edição em Configurações altera.
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <PixCard hasKey={hasPixKey} onOpen={() => setPixOpen(true)} />
        {GATEWAY_CATALOG.map((item) => (
          <GatewayCard
            key={item.provider}
            item={item}
            gw={gws.find((g) => g.provider === item.provider)}
            st={cfgs[item.provider] ?? DEFAULT_GATEWAY_SETTINGS}
            canEdit={canEdit}
            onConnect={() => setConnectFor(item.provider)}
            onConfig={() => setConfigFor(item.provider)}
          />
        ))}
      </div>

      {connectItem && (
        <GatewayConnectModal
          storeId={storeId}
          canal={canal}
          item={connectItem}
          registered={gws.some((g) => g.provider === connectItem.provider)}
          onClose={() => setConnectFor(null)}
          onConnected={(p) => { setConnectFor(null); void load().then(() => setConfigFor(p)); }}
        />
      )}

      {pixOpen && (
        <PixConfigModal open={pixOpen} storeId={storeId} channel={canal} onClose={() => setPixOpen(false)} onSaved={() => { void load(); }} />
      )}

      {configItem && configGw && (
        <GatewayConfigModal
          key={configItem.provider}
          storeId={storeId}
          canal={canal}
          canEdit={canEdit}
          item={configItem}
          gateway={configGw}
          initial={cfgs[configItem.provider] ?? DEFAULT_GATEWAY_SETTINGS}
          onClose={() => setConfigFor(null)}
          onSaved={() => { setConfigFor(null); void load(); }}
        />
      )}
    </div>
  );
}