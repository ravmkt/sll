import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ExternalLink, Loader2, Plus, X } from 'lucide-react';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import {
  getShippingCatalog, linkShippingAlias, listUnlinkedShipping, unlinkShippingAlias,
} from '../services/fretesCatalogo';
import type { ShippingAlias, ShippingCatalog, UnlinkedShipping } from '../services/fretesCatalogo';

type Props = { storeId: string; channel: string; channelLabel: string; canEdit: boolean };

type RowItem = {
  key: string;
  provider: string | null;
  service: string;
  pedidos: number;
  alias: ShippingAlias | null;
};

export default function ChannelPlatformShippingCard({ storeId, channel, channelLabel, canEdit }: Props) {
  const [cat, setCat] = useState<ShippingCatalog | null>(null);
  const [unlinked, setUnlinked] = useState<UnlinkedShipping[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [rawService, setRawService] = useState('');
  const [rawProvider, setRawProvider] = useState('');
  const [targetMethodId, setTargetMethodId] = useState('');

  const load = useCallback(async () => {
    try {
      const [c, u] = await Promise.all([
        getShippingCatalog(storeId),
        listUnlinkedShipping(storeId).catch(() => [] as UnlinkedShipping[]),
      ]);
      setCat(c);
      setUnlinked(u);
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar vínculos de frete do canal.');
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => { setLoading(true); void load(); }, [channel, load]);

  const rows = useMemo<RowItem[]>(() => {
    const chLower = channel.toLowerCase();
    const matchesChannel = (channelsStr?: string | null) => {
      if (!channelsStr) return false;
      return channelsStr.split(',').map((s) => s.trim().toLowerCase()).includes(chLower);
    };

    const list: RowItem[] = [];
    for (const u of unlinked) {
      if (!matchesChannel(u.channels)) continue;
      list.push({
        key: `u:${u.shipping_provider ?? ''}|${u.shipping_service}`,
        provider: u.shipping_provider,
        service: u.shipping_service,
        pedidos: u.pedidos,
        alias: null,
      });
    }
    for (const a of cat?.aliases ?? []) {
      const provMatch = (a.raw_provider ?? '').toLowerCase() === chLower;
      if (!matchesChannel(a.channels) && !provMatch) continue;
      list.push({
        key: `a:${a.id}`,
        provider: a.raw_provider,
        service: a.raw_service,
        pedidos: Number(a.pedidos ?? 0),
        alias: a,
      });
    }
    return list;
  }, [cat, unlinked, channel]);

  const methods = (cat?.methods ?? []).filter((m) => m.active);
  const methodMap = useMemo(() => new Map((cat?.methods ?? []).map((m) => [m.id, m])), [cat]);
  const editable = canEdit && !!cat?.can_edit;

  const handleLink = async (r: RowItem, methodId: string) => {
    if (!methodId || r.alias?.method_id === methodId) return;
    setBusy(r.key);
    try {
      await linkShippingAlias(storeId, methodId, r.provider ?? channel, r.service);
      showSuccess('Frete vinculado ao serviço do Gestor.');
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const handleUnlink = async (r: RowItem) => {
    if (!r.alias) return;
    setBusy(r.key);
    try {
      await unlinkShippingAlias(r.alias.id);
      showSuccess('Vínculo removido.');
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const submitManual = async () => {
    const cleanSvc = rawService.trim();
    if (!cleanSvc) { showError(`Informe o nome do frete configurado na ${channelLabel}.`); return; }
    if (!targetMethodId) { showError('Selecione o serviço equivalente no Gestor.'); return; }
    setBusy('new');
    try {
      await linkShippingAlias(storeId, targetMethodId, rawProvider.trim() || channel, cleanSvc);
      showSuccess(`Frete "${cleanSvc}" vinculado.`);
      setAddOpen(false);
      setRawService('');
      setRawProvider('');
      setTargetMethodId('');
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /></div>;
  }

  return (
    <div className="space-y-3">
      {rows.length === 0 ? (
        <p className="text-sm text-[color:var(--sll-b-tx-400)]">
          Nenhum frete da <strong>{channelLabel}</strong> mapeado ainda. Clique em <strong>Adicionar vínculo</strong> para dizer qual serviço do Gestor corresponde aos fretes configurados na {channelLabel}.
        </p>
      ) : (
        <div className="space-y-2">
          {rows.map((r) => {
            const linkedMethod = r.alias ? methodMap.get(r.alias.method_id) : undefined;
            const working = busy === r.key;
            return (
              <div
                key={r.key}
                className={
                  'flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-[color:var(--sll-b-bg-100)] px-3 py-2.5 text-sm ' +
                  (r.alias ? 'border-[color:var(--sll-b-bd-200)]' : 'border-[color:var(--sll-warning)]')
                }
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-[color:var(--sll-p-text)]">
                    {r.service}
                    {r.provider && r.provider.toLowerCase() !== channel.toLowerCase() ? ` (${r.provider})` : ''}
                  </p>
                  <p className="sll-caption">
                    {linkedMethod?.integration_provider
                      ? `Expedição: ${linkedMethod.integration_provider === 'melhorenvio' ? 'Melhor Envio' : linkedMethod.integration_provider}${linkedMethod.integration_service_name ? ` (${linkedMethod.integration_service_name})` : ''}`
                      : r.alias
                        ? 'Vinculado ao Gestor'
                        : 'Aguardando vínculo com o Gestor'}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <ArrowRight size={14} className="shrink-0 text-[color:var(--sll-b-tx-400)]" />
                  <select
                    className={sllFieldCls + ' w-52 cursor-pointer'}
                    disabled={!editable || working}
                    value={r.alias?.method_id ?? ''}
                    onChange={(e) => void handleLink(r, e.target.value)}
                  >
                    {!r.alias && <option value="">Escolher serviço no Gestor…</option>}
                    {methods.map((m) => (
                      <option key={m.id} value={m.id}>{m.name}</option>
                    ))}
                  </select>
                  {working && <Loader2 size={15} className="animate-spin text-[color:var(--sll-b-brand)]" />}
                  {r.alias && editable && (
                    <button
                      type="button"
                      title="Desvincular"
                      disabled={working}
                      onClick={() => void handleUnlink(r)}
                      className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-text-muted)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-danger)]"
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        {editable ? (
          <button type="button" onClick={() => setAddOpen(true)} className={sllBtnGhost}>
            <Plus size={15} /> Adicionar vínculo
          </button>
        ) : <span />}

        <Link
          to="/dashboard/modules/gestor/config-logistica"
          className="inline-flex items-center gap-1 text-xs font-semibold text-[color:var(--sll-b-brand)] hover:underline"
        >
          Gerenciar serviços e integrações em Logística <ExternalLink size={12} />
        </Link>
      </div>

      {addOpen && (
        <SllModal
          open
          onOpenChange={(v) => { if (!v && busy !== 'new') setAddOpen(false); }}
          title={`Vincular frete da ${channelLabel}`}
          size="md"
          footer={(
            <>
              <button type="button" disabled={busy === 'new'} onClick={() => setAddOpen(false)} className={sllBtnGhost}>
                Cancelar
              </button>
              <button type="button" disabled={busy === 'new'} onClick={() => void submitManual()} className={sllBtnPrimary}>
                {busy === 'new' && <Loader2 size={15} className="animate-spin" />}Salvar vínculo
              </button>
            </>
          )}
        >
          <div className="space-y-3">
            <p className="sll-caption">
              Quando o cliente comprar na <strong>{channelLabel}</strong> usando este frete, o Gestor usará o serviço escolhido abaixo para a Expedição e emissão de etiqueta.
            </p>
            <div>
              <label className="mb-1 block text-sm font-medium text-[color:var(--sll-b-tx-200)]">
                Nome exato do frete na {channelLabel} *
              </label>
              <input
                className={sllFieldCls}
                placeholder="Ex.: Frete Promocional ou Correios PAC"
                value={rawService}
                onChange={(e) => setRawService(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-[color:var(--sll-b-tx-200)]">
                Serviço equivalente no Gestor *
              </label>
              <select
                className={sllFieldCls}
                value={targetMethodId}
                onChange={(e) => setTargetMethodId(e.target.value)}
              >
                <option value="">Escolher serviço…</option>
                {methods.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </div>
          </div>
        </SllModal>
      )}
    </div>
  );
}