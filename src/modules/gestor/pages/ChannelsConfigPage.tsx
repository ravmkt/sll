import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Activity, RefreshCw, Link2, Loader2, Package, Pencil, Plus, Trash2, Truck, Users, Wallet } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import {
  GESTOR_STATUS, PAYMENT_STATUS, channelName, createChannel, getChannelsConfig, getFinBaseChannel, renameChannel, saveChannel,
  saveStatusMap, setChannelInherit, sourceName,
} from '../services/canaisConfig';
import type { ChannelRow, ChannelsConfig, StatusRow } from '../services/canaisConfig';
import { createPhysicalStore } from '../services/canaisVenda';
import AddChannelModal from '../components/AddChannelModal';
import type { AddChannelPayload } from '../components/AddChannelModal';
import ChannelLogo from '../components/ChannelLogo';
import ChannelGatewayPicker from '../components/ChannelGatewayPicker';
import ChannelShippingCard from '../components/ChannelShippingCard';
import ChannelPlatformShippingCard from '../components/ChannelPlatformShippingCard';
import ChannelPaymentsModal from '../components/ChannelPaymentsModal';
import ChannelPixChip from '../components/ChannelPixChip';
import ChannelPaymentChips from '../components/ChannelPaymentChips';
import ChannelUsersCard from '../components/ChannelUsersCard';
import WarehouseSelect from '../components/WarehouseSelect';
import ChannelPaymentMapCard from '../components/ChannelPaymentMapCard';
import ChannelPaymentReviewCard from '../components/ChannelPaymentReviewCard';
import ChannelSyncHistoryCard from '../components/ChannelSyncHistoryCard';
import ChannelInstallModal from '../components/ChannelInstallModal';
import ChannelSyncModal from '../components/ChannelSyncModal';
import DeleteChannelModal from '../components/DeleteChannelModal';

const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)] disabled:cursor-not-allowed';

const boxCls = 'rounded-2xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] p-4 shadow-sm';

const isPhysicalRow = (c: Pick<ChannelRow, 'channel' | 'kind'>) => c.kind === 'physical' || c.channel.startsWith('pdv');
const tabLabel = (c: ChannelRow) => (c.is_fin_base ? (c.label || channelName(c.channel)) : c.label || sourceName(c.channel));

/** Sugestao inicial (a conferir): aliases de status que a ingestao da Yampi usa + waiting_payment/canceled. */
const SUGGESTED_STATUS: StatusRow[] = [
  { external_status: 'waiting_payment', gestor_status: 'pending', payment_status: 'pending', returns_stock: false },
  { external_status: 'paid', gestor_status: 'paid', payment_status: 'paid', returns_stock: false },
  { external_status: 'handling_products', gestor_status: 'processing', payment_status: '', returns_stock: false },
  { external_status: 'shipped', gestor_status: 'shipped', payment_status: '', returns_stock: false },
  { external_status: 'delivered', gestor_status: 'delivered', payment_status: '', returns_stock: false },
  { external_status: 'canceled', gestor_status: 'canceled', payment_status: '', returns_stock: true },
];

type InstallInfo = { required: boolean; installed: boolean; method: string | null };

function Card({ icon, title, hint, actions, children }: { icon?: ReactNode; title: string; hint?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className={boxCls}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-3">
          {icon && (
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]">
              {icon}
            </span>
          )}
          <div>
            <h3 className="text-sm font-bold text-[color:var(--sll-p-text)]">{title}</h3>
            {hint && <p className="mt-0.5 text-xs text-[color:var(--sll-b-tx-400)]">{hint}</p>}
          </div>
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

export default function ChannelsConfigPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const [cfg, setCfg] = useState<ChannelsConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [sel, setSel] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [active, setActive] = useState(false);
  const [wh, setWh] = useState('');
  const [rows, setRows] = useState<StatusRow[]>([]);
  const [confirm, setConfirm] = useState<{ from: string | null } | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [inst, setInst] = useState<Record<string, InstallInfo>>({});
  const [installFor, setInstallFor] = useState<string | null>(null);
  const [syncFor, setSyncFor] = useState<string | null>(null);
  const [deleteFor, setDeleteFor] = useState<string | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [pixKey, setPixKey] = useState(0);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');

  const load = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    try {
      // Reconcilia a instalacao: canal instalado ativa sozinho (RPC gestor_channels_sync)
      try {
        const { data: st } = await (supabase as any).rpc('gestor_channels_sync', { p_store: storeId });
        setInst((st ?? {}) as Record<string, InstallInfo>);
      } catch { /* sem status de instalacao */ }
      const c = await getChannelsConfig(storeId);
      setCfg(c);
      setSel((cur) => (cur && c.channels.some((x) => x.channel === cur) ? cur : c.channels[0]?.channel ?? ''));
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar os canais.');
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => { if (!lojaLoading) void load(); }, [lojaLoading, load]);

  const ch = cfg?.channels.find((c) => c.channel === sel) ?? null;

  useEffect(() => {
    if (!cfg || !ch) return;
    setActive(ch.active);
    setWh(ch.warehouse_id ?? '');
    setRows(cfg.status_map.filter((m) => m.channel === ch.channel).map(({ channel: _c, ...r }) => r));
  }, [cfg, ch]);

  const canEdit = !!cfg?.can_edit;
  const sources = useMemo(
    () => (cfg?.channels ?? []).filter((c) => c.channel !== sel && !c.is_fin_base && !c.inherit_from),
    [cfg, sel],
  );

  const run = async (key: string, fn: () => Promise<void>, ok: string) => {
    setBusy(key);
    try { await fn(); showSuccess(ok); await load(); }
    catch (e) { showError((e as Error).message); }
    finally { setBusy(null); }
  };

  /** Ativar/desativar e trocar o deposito salvam na hora. Se falhar, recarrega o valor do servidor. */
  const autoSave = (nextActive: boolean, nextWh: string) => {
    if (!storeId || !ch) return;
    setActive(nextActive);
    setWh(nextWh);
    setBusy('geral');
    void saveChannel(storeId, ch.channel, nextActive, nextWh || null)
      .then(async () => { showSuccess('Canal salvo.'); await load(); })
      .catch(async (e) => { showError((e as Error).message); await load(); })
      .finally(() => setBusy(null));
  };

  const submitNew = async (p: AddChannelPayload) => {
    if (!storeId) return;
    let key = p.key ?? '';
    if (p.kind === 'physical') {
      const r = await createPhysicalStore(storeId, p.label, p.inherit, p.warehouseId);
      key = typeof r.channel === 'string' ? r.channel : '';
    } else {
      await createChannel(storeId, key, 'ecommerce', p.label, p.warehouseId, p.inherit);
    }
    if (key) setSel(key);
    showSuccess(`${p.label} adicionado.`);
    await load();
  };

  const openRename = () => {
    if (!ch) return;
    setRenameDraft(tabLabel(ch));
    setRenameOpen(true);
  };

  const submitRename = () => {
    if (!storeId || !ch) return;
    const clean = renameDraft.trim();
    if (clean.length < 2 || clean.length > 40) {
      showError('O nome do canal deve ter de 2 a 40 caracteres.');
      return;
    }
    void run('rename', async () => {
      await renameChannel(storeId, ch.channel, clean);
      setRenameOpen(false);
    }, 'Nome do canal atualizado.');
  };

  const doInherit = () => {
    if (!storeId || !ch || !confirm) return;
    const from = confirm.from;
    setConfirm(null);
    void run('inherit', () => setChannelInherit(storeId, ch.channel, from),
      from ? `Pagamentos de ${sourceName(ch.channel)} agora seguem ${sourceName(from)}.` : 'Canal desvinculado. A configuração foi copiada e já pode ser editada.');
  };

  const saveStatus = () => {
    if (!storeId || !ch) return;
    const seen = new Set<string>();
    for (const r of rows) {
      const k = r.external_status.trim().toLowerCase();
      if (!k) { showError('Preencha o status do canal em todas as linhas ou remova a linha vazia.'); return; }
      if (seen.has(k)) { showError(`O status "${r.external_status}" está repetido.`); return; }
      seen.add(k);
    }
    void run('status', () => saveStatusMap(storeId, ch.channel, rows), 'Mapa de status salvo.');
  };

  const setRow = (i: number, patch: Partial<StatusRow>) => setRows((p) => p.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const addSuggestedStatus = () => setRows((p) => {
    const have = new Set(p.map((r) => r.external_status.trim().toLowerCase()));
    return [...p, ...SUGGESTED_STATUS.filter((s) => !have.has(s.external_status))];
  });

  if (loading || lojaLoading) {
    return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" /></div>;
  }
  if (!cfg) return null;

  const physical = ch ? isPhysicalRow(ch) : false;
  const bn = busy !== null;
  const info = ch ? inst[ch.channel] : undefined;
  /** Canal que exige instalacao e ainda nao esta instalado: nao pode ser ativado na mao. */
  const needInstall = !!info?.required && !info.installed;
  /** Deposito padrao = o do e-commerce ou o primeiro. */
  const finBase = cfg.channels.find((c) => c.is_fin_base)?.channel ?? null;
  const isBase = !!ch?.is_fin_base;
  /** Apenas o PDV padrao eh protegido contra exclusao. */
  const isProtected = ch?.channel === 'pdv';
  const followsBase = !!finBase && ch?.inherit_from === finBase;
  /** Marcar Padrao = seguir os pagamentos do canal-base. Desmarcar = copiar e editar separado. */
  const viewOnly = !canEdit || !!ch?.inherit_from;
  const payBtnLabel = viewOnly ? 'Ver pagamentos' : 'Editar pagamentos';
  const physicalKeys = cfg.channels.filter(isPhysicalRow).map((c) => c.channel);

  return (
    <div className="space-y-4">
      <SllPageHeader
        title="Canais"
        subtitle="Ative cada canal de venda, escolha o depósito e configure as formas de pagamento de cada um."
        actions={canEdit ? (
          <button type="button" disabled={bn} onClick={() => setAddOpen(true)} className={sllBtnPrimary}>
            <Plus size={15} /> Adicionar canal
          </button>
        ) : undefined}
      />

      {!canEdit && <p className="rounded-xl bg-[color:color-mix(in_srgb,var(--sll-warning)_15%,transparent)] px-4 py-2 text-sm font-medium text-[color:var(--sll-text)]">Você pode ver os canais, mas só o dono e quem tem permissão de edição em Configurações altera.</p>}

      <div className="flex flex-wrap gap-2">
        {cfg.channels.filter((c) => c.channel !== 'legado').map((c) => (
          <button
            key={c.channel} type="button" onClick={() => setSel(c.channel)}
            className={cn('inline-flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold transition',
              sel === c.channel ? 'border border-transparent bg-[color:var(--sll-b-brand)] text-[color:var(--sll-on-primary)]' : 'border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] text-[color:var(--sll-text)] hover:bg-[color:var(--sll-surface-2)]')}
          >
            <ChannelLogo channel={c.channel} label={tabLabel(c)} kind={c.kind} size={22} />
            {tabLabel(c)}
            <span className={cn('h-2 w-2 rounded-full', c.active ? 'bg-[color:var(--sll-success)]' : 'bg-[color:var(--sll-text-muted)]')} />
          </button>
        ))}
        {cfg.channels.length === 0 && <p className="text-sm text-[color:var(--sll-text-muted)]">Nenhum canal cadastrado.</p>}
      </div>

      {ch && (
        <>
          {/* Cabecalho do canal: nome, estado e chave Canal ativado */}
          <section className={boxCls}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold text-[color:var(--sll-p-text)]">{tabLabel(ch)}</h2>
                  {canEdit && (
                    <button
                      type="button"
                      disabled={bn}
                      onClick={openRename}
                      title="Renomear canal"
                      className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[color:var(--sll-b-tx-400)] transition hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-b-brand)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Pencil size={13} />
                    </button>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-[color:var(--sll-b-tx-400)]">
                  {active ? 'Canal recebendo vendas.' : 'Canal inativo não recebe pedidos nem estoque.'} Confira antes de confirmar; use Desfazer no histórico quando disponível.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {busy === 'geral' && <Loader2 size={16} className="animate-spin text-[color:var(--sll-b-brand)]" />}
                {canEdit && !isProtected && (
                  <button type="button" disabled={bn} onClick={() => setDeleteFor(ch.channel)} className={sllBtnGhost + ' !text-[color:var(--sll-danger)]'}>
                    <Trash2 size={15} /> Excluir canal
                  </button>
                )}
                <button
                  type="button" role="switch" aria-checked={active}
                  disabled={!canEdit || bn || (needInstall && !active)}
                  onClick={() => autoSave(!active, wh)}
                  className={cn('inline-flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-60',
                    active
                      ? 'border-[color:var(--sll-success)] bg-[color:color-mix(in_srgb,var(--sll-success)_10%,transparent)] text-[color:var(--sll-text)]'
                      : 'border-[color:var(--sll-b-card-bd)] text-[color:var(--sll-b-tx-400)]')}
                >
                  <span className={cn('h-2 w-2 rounded-full', active ? 'bg-[color:var(--sll-success)]' : 'bg-[color:var(--sll-text-muted)]')} />
                  {active ? 'Canal ativado' : 'Canal desativado'}
                  <span className={cn('relative h-6 w-11 rounded-full transition', active ? 'bg-[color:var(--sll-b-brand)]' : 'bg-[color:var(--sll-b-card-bd)]')}>
                    <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-[color:var(--sll-on-primary)] transition-all', active ? 'left-[22px]' : 'left-0.5')} />
                  </span>
                </button>
              </div>
            </div>
            {info?.required && (
              <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-[color:var(--sll-b-card-bd)] px-3 py-2 text-sm">
                <span className={cn('h-2 w-2 rounded-full', info.installed ? 'bg-[color:var(--sll-success)]' : 'bg-[color:var(--sll-text-muted)]')} />
                <span className="flex-1 text-[color:var(--sll-p-text)]">
                  {info.installed ? 'Conexão saudável e operando normalmente.' : 'Conexão pendente. Verifique a instalação para ativar o canal.'}
                </span>
                {canEdit && (
                  <div className="flex flex-wrap items-center gap-2">
                    {(ch.channel === 'yampi' || ch.channel === 'nuvemshop') && (
                      <button
                        type="button"
                        onClick={() => setSyncFor(ch.channel)}
                        className={sllBtnGhost}
                      >
                        <span className="inline-flex items-center gap-1.5"><RefreshCw size={15} /> Importar / Exportar</span>
                      </button>
                    )}
                    <button type="button" onClick={() => setInstallFor(ch.channel)} className={sllBtnGhost}>
                      <span className="inline-flex items-center gap-1.5"><Activity size={15} /> Saúde da conexão</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          <div className={cn('grid items-stretch gap-4', physical ? 'md:grid-cols-2' : 'grid-cols-1')}>
            {!physical && (
              <ChannelSyncHistoryCard storeId={storeId} channel={ch.channel} canEdit={canEdit} />
            )}

            <Card icon={<Package size={18} />} title="Depósito" hint="De onde sai o estoque das vendas deste canal.">
              <WarehouseSelect
                storeId={storeId}
                value={wh || null}
                disabled={!canEdit || bn}
                onChange={(id) => autoSave(active, id ?? '')}
              />
            </Card>

            {physical && (
            <Card icon={<Wallet size={18} />} title="Pagamentos" hint="Gateway que processa as cobranças deste canal.">
              <div className="mb-3 flex flex-wrap items-center gap-3 empty:hidden">
                {(isBase || !!ch.inherit_from) && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[color:var(--sll-b-brand-soft)] px-3 py-1 text-xs font-bold text-[color:var(--sll-b-brand)]">
                    <Link2 size={13} /> {isBase || followsBase ? 'PADRÃO' : `Herda de ${sourceName(ch.inherit_from ?? '')}`}
                  </span>
                )}
                {canEdit && !!ch.inherit_from && (
                  <button type="button" disabled={bn} onClick={() => setConfirm({ from: null })} className={sllBtnGhost}>Desvincular e editar separado</button>
                )}
                {canEdit && !physical && !isBase && !ch.inherit_from && sources.length > 0 && (
                  <select
                    className={sllFieldCls + ' w-56 cursor-pointer'} disabled={bn} value=""
                    onChange={(e) => { if (e.target.value) setConfirm({ from: e.target.value }); }}
                  >
                    <option value="">Passar a seguir outro canal...</option>
                    {sources.map((s) => <option key={s.channel} value={s.channel}>{tabLabel(s)}</option>)}
                  </select>
                )}
              </div>

              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <ChannelGatewayPicker storeId={storeId} channel={ch.channel} inheritFrom={ch.inherit_from} canEdit={canEdit} disabled={bn} compact />
                </div>
                {physical ? (
                  <button type="button" onClick={() => setPayOpen(true)} className={sllBtnPrimary + ' shrink-0'}>{payBtnLabel}</button>
                ) : (
                  <Link to={`/dashboard/modules/gestor/meios-pagamento?canal=${encodeURIComponent(ch.channel)}`} className={sllBtnPrimary + ' shrink-0'}>{payBtnLabel}</Link>
                )}
              </div>

              {physical && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <ChannelPaymentChips storeId={storeId} channel={ch.channel} physical={physical} refreshKey={pixKey} />
                  <ChannelPixChip storeId={storeId} channel={ch.channel} refreshKey={pixKey} />
                </div>
              )}

              </Card>
            )}

            {physical && (
              <>
                <Card icon={<Truck size={18} />} title="Fretes do canal" hint="Quais fretes aparecem na cotação do PDV.">
                  <ChannelShippingCard storeId={storeId} channel={ch.channel} canEdit={canEdit} />
                </Card>
                <Card icon={<Users size={18} />} title="Usuários com acesso" hint="Quem pode vender e operar neste canal.">
                  <ChannelUsersCard storeId={storeId} channel={ch.channel} canEdit={canEdit} physicalChannels={physicalKeys} />
                </Card>
              </>
            )}
          </div>

          {!physical && (
            <div className="space-y-4" data-sll="status-map">
              <div className="mt-2 space-y-4">
                <ChannelPaymentMapCard storeId={storeId} channel={ch.channel} label={tabLabel(ch)} canEdit={canEdit} />
                <ChannelPaymentReviewCard storeId={storeId} channel={ch.channel} canEdit={canEdit} />
              </div>
              <div className="mt-2">
                <Card
                  title="Mapeamento de status"
                  hint="Como cada status que chega da plataforma vira status do pedido no Gestor."
                  actions={canEdit ? (
                    <button type="button" disabled={bn} onClick={saveStatus} className={sllBtnPrimary}>
                      {busy === 'status' && <Loader2 size={15} className="animate-spin" />}Salvar mapa
                    </button>
                  ) : undefined}
                >
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[28rem] text-sm">
                      <thead>
                        <tr className="text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">
                          <th className="py-2 text-left">Status da plataforma</th>
                          <th className="py-2 text-left">Status do Gestor</th>
                          {canEdit && <th className="w-10" />}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[color:var(--sll-border)]">
                        {rows.map((r, i) => (
                          <tr key={i}>
                            <td className="py-2 pr-2">
                              <input className={sllFieldCls} disabled={!canEdit} placeholder="ex.: waiting_payment" value={r.external_status} onChange={(e) => setRow(i, { external_status: e.target.value })} />
                            </td>
                            <td className="px-2 py-2">
                              <select className={sllFieldCls + ' cursor-pointer'} disabled={!canEdit} value={r.gestor_status} onChange={(e) => setRow(i, { gestor_status: e.target.value })}>
                                {GESTOR_STATUS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                              </select>
                            </td>
                            {canEdit && (
                              <td className="py-2 text-center">
                                <button type="button" title="Remover" onClick={() => setRows((p) => p.filter((_, j) => j !== i))}
                                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-text-muted)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-danger)]"><Trash2 size={15} /></button>
                              </td>
                            )}
                          </tr>
                        ))}
                        {rows.length === 0 && (
                          <tr>
                            <td colSpan={canEdit ? 3 : 2} className="py-6 text-center text-sm text-[color:var(--sll-text-muted)]">
                              Nenhum status mapeado para este canal.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </Card>
              </div>
            </div>
          )}
        </>
      )}

      {addOpen && (
        <AddChannelModal channels={cfg.channels} warehouses={cfg.warehouses} onSubmit={submitNew} onClose={() => setAddOpen(false)} onInstall={(k) => setInstallFor(k)} />
      )}

      {installFor && storeId && (
      <ChannelInstallModal
          storeId={storeId}
          channel={installFor}
          label={(() => { const c = cfg.channels.find((x) => x.channel === installFor); return c ? tabLabel(c) : installFor; })()}
          onChanged={load}
          canEdit={canEdit}
          onClose={() => setInstallFor(null)}
        />
      )}

      {deleteFor && storeId && (
        <DeleteChannelModal
          storeId={storeId}
          channel={deleteFor}
          label={(() => { const c = cfg.channels.find((x) => x.channel === deleteFor); return c ? tabLabel(c) : deleteFor; })()}
          onDeleted={load}
          onClose={() => setDeleteFor(null)}
        />
      )}

      {payOpen && storeId && ch && (
        <ChannelPaymentsModal
          storeId={storeId}
          channel={ch.channel}
          label={tabLabel(ch)}
          readOnly={viewOnly}
          onChanged={() => { void load(); setPixKey((k) => k + 1); }}
          onClose={() => setPayOpen(false)}
          onSaved={() => setPixKey((k) => k + 1)}
        />
      )}

      <SllModal
        open={renameOpen}
        onOpenChange={(o) => { if (!o && busy !== 'rename') setRenameOpen(false); }}
        title="Renomear canal"
        size="sm"
        footer={(
          <>
            <button type="button" disabled={busy === 'rename'} onClick={() => setRenameOpen(false)} className={sllBtnGhost}>Cancelar</button>
            <button type="button" disabled={busy === 'rename' || renameDraft.trim().length < 2} onClick={submitRename} className={sllBtnPrimary}>
              {busy === 'rename' && <Loader2 size={15} className="animate-spin" />}Salvar nome
            </button>
          </>
        )}
      >
        <div className="space-y-3">
          <SllField label="Nome do canal *">
            <input
              autoFocus
              maxLength={40}
              className={sllFieldCls}
              value={renameDraft}
              placeholder="Ex.: PDV Loja Centro"
              onChange={(e) => setRenameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submitRename();
              }}
            />
          </SllField>
          <p className="text-xs text-[color:var(--sll-b-tx-400)]">
            Altera apenas o nome de exibição (de 2 a 40 caracteres). Os vínculos e o histórico do canal permanecem intactos.
          </p>
        </div>
      </SllModal>

      <SllModal
        open={!!confirm}
        onOpenChange={(o) => { if (!o) setConfirm(null); }}
        title={!!confirm?.from && confirm.from === getFinBaseChannel() ? 'Usar a forma de pagamento Padrão?' : confirm?.from ? 'Seguir outro canal?' : 'Desvincular canal?'}
        size="md"
        footer={(
          <>
            <button type="button" onClick={() => setConfirm(null)} className={sllBtnGhost}>Cancelar</button>
            <button type="button" onClick={doInherit} className={sllBtnPrimary}>Confirmar</button>
          </>
        )}
      >
        {confirm?.from ? (
          <p className="text-sm text-[color:var(--sll-text)]">
            {sourceName(sel)} vai passar a usar os pagamentos de <strong>{sourceName(confirm.from)}</strong>. A configuração própria atual fica guardada, mas deixa de valer enquanto o vínculo existir.
          </p>
        ) : (
          <p className="text-sm text-[color:var(--sll-text)]">
            A configuração de pagamentos que {sourceName(sel)} usa hoje será <strong>copiada</strong> para ele, e daí em diante ele pode ser editado separado, sem afetar o canal de origem.
          </p>
        )}
      </SllModal>

{syncFor && storeId && (
        <ChannelSyncModal
          open
          onOpenChange={(v) => { if (!v) setSyncFor(null); }}
          storeId={storeId}
          channel={syncFor}
          channelLabel={syncFor === 'yampi' ? 'Yampi' : syncFor === 'nuvemshop' ? 'Nuvemshop' : syncFor}
          onSynced={() => { setSyncFor(null); void load(); }}
        />
      )}
    </div>
  );
}
