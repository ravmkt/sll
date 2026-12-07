import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Settings2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLoja } from '@/contexts/LojaContext';
import { cn } from '@/lib/utils';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { sllBtnPrimary } from '@/components/sll/SllModal';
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

const cardCls = 'flex h-full flex-col gap-3 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-4 shadow-sm';
const okChip = 'rounded-full border border-[color:var(--sll-success)] bg-[color:color-mix(in_srgb,var(--sll-success)_10%,transparent)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-success)]';
const mutedChip = 'rounded-full border border-[color:var(--sll-border)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-text-muted)]';
const warnChip = 'rounded-full border border-[color:var(--sll-warning)] px-2.5 py-0.5 text-[11px] font-bold text-[color:var(--sll-warning)]';

function GatewayLogoBig({ provider, name, dim }: { provider: string; name: string; dim?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <span className="text-2xl font-extrabold text-[color:var(--sll-p-text)]">{name}</span>;
  }
  return (
    <img
      src={`/assets/platforms/gate-${provider}.png`}
      alt={name}
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn('max-h-20 max-w-[80%] object-contain', dim && 'opacity-60 grayscale')}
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

function GatewayCard({ item, gw, st, canEdit, onConnect, onConfig }: CardProps) {
  const top = (chip: React.ReactNode, dim?: boolean) => (
    <div className="relative flex min-h-[6.5rem] items-center justify-center">
      <GatewayLogoBig provider={item.provider} name={item.name} dim={dim} />
      <span className="absolute right-0 top-0">{chip}</span>
    </div>
  );

  if (item.status === 'soon') {
    return (
      <div className={cardCls}>
        {top(<span className={mutedChip}>Em breve</span>, true)}
        <p className="sll-caption">Integração em preparação.</p>
      </div>
    );
  }

  if (!gw?.has_secret) {
    const inner = (
      <>
        {top(<span className={mutedChip}>Não integrado</span>)}
        <p className="sll-caption">{item.desc}</p>
        <p className="sll-caption font-semibold">{canEdit ? 'Clique no card para integrar' : 'Só quem tem permissão de edição integra'}</p>
      </>
    );
    return canEdit ? (
      <button type="button" onClick={onConnect}
        className={cn(cardCls, 'w-full cursor-pointer text-left transition hover:border-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand-soft)]')}>
        {inner}
      </button>
    ) : <div className={cardCls}>{inner}</div>;
  }

  const methods: [boolean, string][] = [[st.pix_enabled, 'Pix'], [st.credit_enabled, 'Crédito'], [st.debit_enabled, 'Débito'], [st.boleto_enabled, 'Boleto']];
  const on = methods.filter(([v]) => v).map(([, l]) => l);
  return (
    <div className={cardCls}>
      {top(gw.enabled ? <span className={okChip}>Conectado</span> : <span className={warnChip}>Inativo</span>)}
      <div className="flex min-h-[1.5rem] flex-wrap gap-1.5">
        {on.length === 0 && <span className={warnChip}>Nenhuma forma ativa</span>}
        {on.map((l) => <span key={l} className={mutedChip}>{l}</span>)}
        {st.credit_enabled && st.max_interest_free > 1 && <span className={mutedChip}>até {st.max_interest_free}x sem juros</span>}
      </div>
      <p className="sll-caption">{item.feesFromGateway ? 'Taxas informadas pelo gateway.' : 'Taxas preenchidas manualmente.'}</p>
      <div className="mt-auto flex justify-center">
        <button type="button" onClick={onConfig} className={sllBtnPrimary}><Settings2 size={15} />{canEdit ? 'Configurar' : 'Ver configuração'}</button>
      </div>
    </div>
  );
}
type PixCardProps = { hasKey: boolean; canEdit: boolean; onOpen: () => void };

function PixCard({ hasKey, canEdit, onOpen }: PixCardProps) {
  return (
    <div className={cardCls}>
      <div className="relative flex min-h-[6.5rem] items-center justify-center">
        <GatewayLogoBig provider="pix" name="Pix" />
        <span className="absolute right-0 top-0">
          {hasKey ? <span className={okChip}>Chave cadastrada</span> : <span className={warnChip}>Sem chave</span>}
        </span>
      </div>
      <p className="sll-caption">Chave Pix da loja e validade do Pix por chave (QR manual).</p>
      <div className="mt-auto flex justify-center">
        <button type="button" onClick={onOpen} className={sllBtnPrimary}>
          <Settings2 size={15} />{canEdit ? 'Configurar' : 'Ver configura\u00e7\u00e3o'}
        </button>
      </div>
    </div>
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
        subtitle="Integre quantos gateways quiser. Depois de integrado, clique em Configurar para definir formas de pagamento, parcelas e taxas."
      />

      {!canEdit && (
        <p className="rounded-xl border border-[color:var(--sll-warning)] bg-[color:var(--sll-surface-2)] px-4 py-2 text-sm font-medium text-[color:var(--sll-text)]">
          Você pode ver estas configurações, mas só o dono e quem tem permissão de edição em Configurações altera.
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <PixCard hasKey={hasPixKey} canEdit={canEdit} onOpen={() => setPixOpen(true)} />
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

      <section className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-4 shadow-sm">
        <h3 className="sll-card-title">Descontos e prazos de recebimento</h3>
        <p className="sll-caption mb-3 mt-1">Desconto por forma de pagamento e prazo de recebimento continuam na tela de regras por canal.</p>
        <Link to="/dashboard/modules/gestor/meios-pagamento?legado=1" className="sll-link text-sm">Abrir regras por canal</Link>
      </section>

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