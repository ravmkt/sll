import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  AlertCircle,
  Loader2,
  RefreshCw,
  Wallet,
  ArrowUpRight,
  ShieldCheck,
} from 'lucide-react';
import { SllButton } from '@/components/sll/SllButton';
import { SllCard } from '@/components/sll/SllCard';
import { showError, showSuccess } from '@/utils/toast';
import {
  createBaasSubaccount,
  getBaasBalance,
  getBaasStatus,
  requestBaasTransfer,
  type BaasAccountInput,
  type BaasStatusResponse,
} from '../services/asaasBaas';

interface Props {
  storeId: string;
  canEdit: boolean;
}

const brl = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export default function AsaasBaasPanel({ storeId, canEdit }: Props) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<BaasStatusResponse | null>(null);
  const [balance, setBalance] = useState<number | null>(null);

  // Form de onboarding
  const [form, setForm] = useState<BaasAccountInput>({
    name: '',
    email: '',
    cpfCnpj: '',
    mobilePhone: '',
    incomeValue: 5000,
    address: '',
    addressNumber: '',
    province: '',
    postalCode: '',
    companyType: 'MEI',
  });

  // Form de saque Pix
  const [withdrawVal, setWithdrawVal] = useState('');
  const [pixKey, setPixKey] = useState('');
  const [pixKeyType, setPixKeyType] = useState<'CPF' | 'CNPJ' | 'EMAIL' | 'PHONE' | 'EVP'>('EVP');

  const loadAll = async () => {
    setLoading(true);
    try {
      const st = await getBaasStatus(storeId);
      setStatus(st);
      if (st.exists && st.kyc_status === 'APPROVED') {
        try {
          const b = await getBaasBalance(storeId);
          setBalance(b.balance);
        } catch {
          setBalance(null);
        }
      }
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Não foi possível consultar a conta BaaS.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    try {
      await createBaasSubaccount(storeId, form);
      showSuccess('Conta criada! Agora acompanhe a análise do Asaas aqui.');
      await loadAll();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Erro ao criar subconta.');
    } finally {
      setBusy(false);
    }
  };

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const val = Number(withdrawVal.replace(',', '.'));
    if (!Number.isFinite(val) || val <= 0) {
      showError('Informe um valor válido para saque.');
      return;
    }
    if (!pixKey.trim()) {
      showError('Informe a chave Pix de destino.');
      return;
    }
    setBusy(true);
    try {
      await requestBaasTransfer(storeId, val, pixKey.trim(), pixKeyType);
      showSuccess('Saque via Pix solicitado!');
      setWithdrawVal('');
      await loadAll();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Erro ao solicitar saque.');
    } finally {
      setBusy(false);
    }
  };

  const isApproved = status?.exists && status.kyc_status === 'APPROVED';
  const isWaiting = status?.exists && (status.kyc_status === 'PENDING' || status.kyc_status === 'AWAITING_APPROVAL');
  const isRejected = status?.exists && status.kyc_status === 'REJECTED';

  return (
    <div className="w-full space-y-4">
      <SllCard className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Wallet size={18} className="text-[color:var(--sll-b-brand)]" />
              <h2 className="text-base font-semibold text-[color:var(--sll-b-text)]">
                Receber pelo Gestor (Asaas BaaS)
              </h2>
              {status?.environment === 'sandbox' && (
                <span className="rounded-full border border-[color:var(--sll-b-border)] bg-[color:var(--sll-b-surface-2)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--sll-b-text-muted)]">
                  Ambiente de teste (Sandbox)
                </span>
              )}
            </div>
            <p className="text-sm text-[color:var(--sll-b-text-muted)]">
              Receba Pix, boleto e cartão direto no Gestor, com baixa automática dos pedidos e sem precisar gerenciar chave de API.
            </p>
          </div>
          <SllButton
            type="button"
            variant="secondary"
            onClick={() => void loadAll()}
            disabled={loading || busy}
            className="gap-1.5"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Atualizar status
          </SllButton>
        </div>

        {/* Selo obrigatório de transparência BaaS */}
        <div className="mt-4 flex items-center gap-2 rounded-lg border border-[color:var(--sll-b-border)] bg-[color:var(--sll-b-surface-2)] px-3 py-2 text-xs text-[color:var(--sll-b-text-muted)]">
          <ShieldCheck size={15} className="shrink-0 text-[color:var(--sll-b-brand)]" />
          <span>
            Processamento e custódia realizados pelo <strong>Asaas Gestão Financeira Instituição de Pagamento S.A.</strong>
          </span>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 py-8 text-sm text-[color:var(--sll-b-text-muted)]">
            <Loader2 size={16} className="animate-spin" />
            Consultando situação da sua conta...
          </div>
        ) : !status?.exists ? (
          <form onSubmit={handleCreate} className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="space-y-1 text-xs font-medium text-[color:var(--sll-b-text)]">
                Razão social ou nome completo *
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full rounded-md border border-[color:var(--sll-b-border)] bg-[color:var(--sll-b-surface)] px-3 py-2 text-sm text-[color:var(--sll-b-text)]"
                />
              </label>
              <label className="space-y-1 text-xs font-medium text-[color:var(--sll-b-text)]">
                E-mail da conta *
                <input
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  className="w-full rounded-md border border-[color:var(--sll-b-border)] bg-[color:var(--sll-b-surface)] px-3 py-2 text-sm text-[color:var(--sll-b-text)]"
                />
              </label>
              <label className="space-y-1 text-xs font-medium text-[color:var(--sll-b-text)]">
                CPF ou CNPJ *
                <input
                  required
                  value={form.cpfCnpj}
                  onChange={(e) => setForm((f) => ({ ...f, cpfCnpj: e.target.value }))}
                  className="w-full rounded-md border border-[color:var(--sll-b-border)] bg-[color:var(--sll-b-surface)] px-3 py-2 text-sm text-[color:var(--sll-b-text)]"
                />
              </label>
              <label className="space-y-1 text-xs font-medium text-[color:var(--sll-b-text)]">
                Celular (WhatsApp) *
                <input
                  required
                  value={form.mobilePhone}
                  onChange={(e) => setForm((f) => ({ ...f, mobilePhone: e.target.value }))}
                  className="w-full rounded-md border border-[color:var(--sll-b-border)] bg-[color:var(--sll-b-surface)] px-3 py-2 text-sm text-[color:var(--sll-b-text)]"
                />
              </label>
              <label className="space-y-1 text-xs font-medium text-[color:var(--sll-b-text)]">
                CEP *
                <input
                  required
                  value={form.postalCode}
                  onChange={(e) => setForm((f) => ({ ...f, postalCode: e.target.value }))}
                  className="w-full rounded-md border border-[color:var(--sll-b-border)] bg-[color:var(--sll-b-surface)] px-3 py-2 text-sm text-[color:var(--sll-b-text)]"
                />
              </label>
              <label className="space-y-1 text-xs font-medium text-[color:var(--sll-b-text)]">
                Endereço *
                <input
                  required
                  value={form.address}
                  onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                  className="w-full rounded-md border border-[color:var(--sll-b-border)] bg-[color:var(--sll-b-surface)] px-3 py-2 text-sm text-[color:var(--sll-b-text)]"
                />
              </label>
              <label className="space-y-1 text-xs font-medium text-[color:var(--sll-b-text)]">
                Número *
                <input
                  required
                  value={form.addressNumber}
                  onChange={(e) => setForm((f) => ({ ...f, addressNumber: e.target.value }))}
                  className="w-full rounded-md border border-[color:var(--sll-b-border)] bg-[color:var(--sll-b-surface)] px-3 py-2 text-sm text-[color:var(--sll-b-text)]"
                />
              </label>
              <label className="space-y-1 text-xs font-medium text-[color:var(--sll-b-text)]">
                Bairro *
                <input
                  required
                  value={form.province}
                  onChange={(e) => setForm((f) => ({ ...f, province: e.target.value }))}
                  className="w-full rounded-md border border-[color:var(--sll-b-border)] bg-[color:var(--sll-b-surface)] px-3 py-2 text-sm text-[color:var(--sll-b-text)]"
                />
              </label>
              <label className="space-y-1 text-xs font-medium text-[color:var(--sll-b-text)]">
                Tipo de empresa
                <select
                  value={form.companyType}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      companyType: e.target.value as BaasAccountInput['companyType'],
                    }))
                  }
                  className="w-full rounded-md border border-[color:var(--sll-b-border)] bg-[color:var(--sll-b-surface)] px-3 py-2 text-sm text-[color:var(--sll-b-text)]"
                >
                  <option value="MEI">MEI</option>
                  <option value="LIMITED">LTDA / EIRELI / SLU</option>
                  <option value="INDIVIDUAL">Empresário Individual</option>
                  <option value="ASSOCIATION">Associação</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-xs text-[color:var(--sll-b-text-muted)]">
                Taxa única de abertura de subconta: <strong>R$ 12,90</strong> (sem mensalidade).
              </p>
              <SllButton type="submit" disabled={!canEdit || busy} className="gap-1.5">
                {busy && <Loader2 size={15} className="animate-spin" />}
                Ativar recebimentos pelo Gestor
              </SllButton>
            </div>
          </form>
        ) : (
          <div className="mt-5 space-y-4">
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[color:var(--sll-b-border)] bg-[color:var(--sll-b-surface-2)] p-3 text-sm">
              {isApproved && <CheckCircle2 size={18} className="text-emerald-600" />}
              {isWaiting && <Clock size={18} className="text-amber-500" />}
              {isRejected && <AlertCircle size={18} className="text-rose-600" />}
              <span className="font-medium text-[color:var(--sll-b-text)]">{status.status_label}</span>
            </div>

            {isApproved && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-lg border border-[color:var(--sll-b-border)] bg-[color:var(--sll-b-surface-2)] p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-[color:var(--sll-b-text-muted)]">
                    Saldo disponível
                  </p>
                  <p className="mt-1 text-2xl font-bold text-[color:var(--sll-b-text)]">
                    {balance === null ? '—' : brl(balance)}
                  </p>
                </div>

                <form
                  onSubmit={handleWithdraw}
                  className="space-y-3 rounded-lg border border-[color:var(--sll-b-border)] bg-[color:var(--sll-b-surface-2)] p-4"
                >
                  <p className="text-xs font-medium uppercase tracking-wide text-[color:var(--sll-b-text-muted)]">
                    Solicitar saque via Pix
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input
                      placeholder="Valor (ex: 100,00)"
                      value={withdrawVal}
                      onChange={(e) => setWithdrawVal(e.target.value)}
                      className="rounded-md border border-[color:var(--sll-b-border)] bg-[color:var(--sll-b-surface)] px-3 py-2 text-sm text-[color:var(--sll-b-text)]"
                    />
                    <select
                      value={pixKeyType}
                      onChange={(e) => setPixKeyType(e.target.value as typeof pixKeyType)}
                      className="rounded-md border border-[color:var(--sll-b-border)] bg-[color:var(--sll-b-surface)] px-3 py-2 text-sm text-[color:var(--sll-b-text)]"
                    >
                      <option value="EVP">Chave aleatória</option>
                      <option value="CPF">CPF</option>
                      <option value="CNPJ">CNPJ</option>
                      <option value="EMAIL">E-mail</option>
                      <option value="PHONE">Celular</option>
                    </select>
                    <input
                      placeholder="Chave Pix"
                      value={pixKey}
                      onChange={(e) => setPixKey(e.target.value)}
                      className="rounded-md border border-[color:var(--sll-b-border)] bg-[color:var(--sll-b-surface)] px-3 py-2 text-sm text-[color:var(--sll-b-text)]"
                    />
                  </div>
                  <SllButton type="submit" disabled={!canEdit || busy} className="gap-1.5">
                    {busy ? <Loader2 size={14} className="animate-spin" /> : <ArrowUpRight size={14} />}
                    Solicitar saque
                  </SllButton>
                </form>
              </div>
            )}
          </div>
        )}
      </SllCard>

      {/* Quadro transparente de taxas */}
      <SllCard className="p-4 sm:p-5">
        <h3 className="text-sm font-semibold text-[color:var(--sll-b-text)]">
          Taxas transparentes (Asaas)
        </h3>
        <div className="mt-3 grid grid-cols-1 gap-2 text-xs text-[color:var(--sll-b-text-muted)] sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-md border border-[color:var(--sll-b-border)] p-2.5">
            <strong className="block text-[color:var(--sll-b-text)]">Pix e Boleto</strong>
            R$ 0,99 nos 3 primeiros meses; depois R$ 1,99
          </div>
          <div className="rounded-md border border-[color:var(--sll-b-border)] p-2.5">
            <strong className="block text-[color:var(--sll-b-text)]">Cartão à vista</strong>
            R$ 0,49 + 2,99% (1,99% promo)
          </div>
          <div className="rounded-md border border-[color:var(--sll-b-border)] p-2.5">
            <strong className="block text-[color:var(--sll-b-text)]">Parcelado</strong>
            2–6x: 3,49% · 7–12x: 3,99% · 13–21x: 4,29%
          </div>
          <div className="rounded-md border border-[color:var(--sll-b-border)] p-2.5">
            <strong className="block text-[color:var(--sll-b-text)]">Débito</strong>
            R$ 0,35 + 1,89%
          </div>
        </div>
      </SllCard>
    </div>
  );
}
