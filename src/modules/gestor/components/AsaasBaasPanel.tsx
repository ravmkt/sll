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
  FlaskConical,
  FileUp,
  ExternalLink,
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
  onStatusChange?: (status: BaasStatusResponse | null) => void;
}

const brl = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export default function AsaasBaasPanel({ storeId, canEdit, onStatusChange }: Props) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showKycGuide, setShowKycGuide] = useState(false);
  const [status, setStatus] = useState<BaasStatusResponse | null>(null);
  const [balance, setBalance] = useState<number | null>(null);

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

  const [withdrawVal, setWithdrawVal] = useState('');
  const [pixKey, setPixKey] = useState('');
  const [pixKeyType, setPixKeyType] = useState<'CPF' | 'CNPJ' | 'EMAIL' | 'PHONE' | 'EVP'>('EVP');
  const [cnpjLoading, setCnpjLoading] = useState(false);
  const [cepLoading, setCepLoading] = useState(false);

  const handleCnpjChange = async (raw: string) => {
    setForm((f) => ({ ...f, cpfCnpj: raw }));
    const digits = raw.replace(/\D/g, '');
    if (digits.length !== 14) return;
    setCnpjLoading(true);
    try {
      const res = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${digits}`);
      if (!res.ok) return;
      const d = await res.json();
      const cepDigits = d?.cep ? String(d.cep).replace(/\D/g, '') : '';
      const tipoLog = d?.descricao_tipo_de_logradouro ? String(d.descricao_tipo_de_logradouro).trim() : '';
      const log = d?.logradouro ? String(d.logradouro).trim() : '';
      let fullAddress = [tipoLog, log].filter(Boolean).join(' ').trim();
      let bairro = d?.bairro ? String(d.bairro).trim() : '';

      if ((!fullAddress || !bairro) && cepDigits.length === 8) {
        try {
          const vcRes = await fetch(`https://viacep.com.br/ws/${cepDigits}/json/`);
          if (vcRes.ok) {
            const vc = await vcRes.json();
            if (vc && !vc.erro) {
              if (!fullAddress && vc.logradouro) fullAddress = String(vc.logradouro).trim();
              if (!bairro && vc.bairro) bairro = String(vc.bairro).trim();
            }
          }
        } catch { /* mantem o que veio */ }
      }

      const natCode = Number(d?.codigo_natureza_juridica || 0);
      const natText = String(d?.natureza_juridica || '');
      const razaoText = String(d?.razao_social || '');
      const isLimited =
        natCode === 2062 ||
        natCode === 2240 ||
        natCode === 2305 ||
        /LTDA|LIMITADA|EIRELI|UNIPESSOAL|SLU/i.test(natText) ||
        /\bLTDA\b/i.test(razaoText);
      const isIndividual =
        natCode === 2135 ||
        /EMPRES[AÁ]RIO\s*\(?INDIVIDUAL\)?/i.test(natText);

      const phoneRaw = d?.ddd_telefone_1 || d?.ddd_telefone_2 || '';

      setForm((f) => ({
        ...f,
        name: d?.razao_social ? String(d.razao_social) : f.name,
        email: f.email || (d?.email ? String(d.email).toLowerCase() : ''),
        mobilePhone: f.mobilePhone || (phoneRaw ? String(phoneRaw).replace(/\D/g, '') : ''),
        postalCode: cepDigits || f.postalCode,
        address: fullAddress || f.address,
        addressNumber: d?.numero ? String(d.numero).trim() : f.addressNumber,
        province: bairro || f.province,
        companyType: d?.opcao_pelo_mei === true ? 'MEI' : isLimited ? 'LIMITED' : isIndividual ? 'INDIVIDUAL' : f.companyType,
      }));
    } catch {
      // falha silenciosa
    } finally {
      setCnpjLoading(false);
    }
  };

  const handleCepChange = async (raw: string) => {
    setForm((f) => ({ ...f, postalCode: raw }));
    const digits = raw.replace(/\D/g, '');
    if (digits.length !== 8) return;
    setCepLoading(true);
    try {
      const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
      if (!res.ok) return;
      const data = await res.json();
      if (data && !data.erro) {
        setForm((f) => ({
          ...f,
          address: data.logradouro ? String(data.logradouro) : f.address,
          province: data.bairro ? String(data.bairro) : f.province,
        }));
      }
    } catch {
      // falha silenciosa
    } finally {
      setCepLoading(false);
    }
  };

  const loadAll = async () => {
    setLoading(true);
    try {
      const st = await getBaasStatus(storeId);
      setStatus(st);
      onStatusChange?.(st);
      if (st.exists && st.kyc_status === 'APPROVED') {
        try {
          const b = await getBaasBalance(storeId);
          setBalance(b.balance);
        } catch {
          setBalance(null);
        }
      }
    } catch (e) {
      onStatusChange?.(null);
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

  const isSandbox = !status || status.environment === 'sandbox';
  const isApproved = status?.exists && status.kyc_status === 'APPROVED';
  const isWaiting = status?.exists && (status.kyc_status === 'PENDING' || status.kyc_status === 'AWAITING_APPROVAL');
  const isRejected = status?.exists && status.kyc_status === 'REJECTED';

  const statusAny = status as unknown as Record<string, unknown> | null;
  const pendingDocs = Array.isArray(statusAny?.pending_documents)
    ? (statusAny?.pending_documents as Array<Record<string, unknown>>)
    : [];
  const onboardingUrl =
    typeof statusAny?.onboarding_url === 'string' && statusAny.onboarding_url
      ? statusAny.onboarding_url
      : null;

  return (
    <div className="w-full space-y-3">
      {isSandbox && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
          <FlaskConical size={15} className="shrink-0" />
          <span>
            <strong>Ambiente de teste (Sandbox):</strong> subcontas e cobranças criadas aqui são apenas para validação e não migram para produção.
          </span>
        </div>
      )}

      <SllCard className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Wallet size={17} className="text-[color:var(--sll-b-brand)]" />
              <h3 className="text-sm font-semibold text-[color:var(--sll-text)]">
                Receber pelo Gestor (subconta gerenciada)
              </h3>
              {isSandbox && (
                <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                  Sandbox
                </span>
              )}
            </div>
            <p className="text-xs text-[color:var(--sll-text-muted)]">
              Você preenche os dados uma vez, sem precisar gerar chave de API. O split da SLL Hub é aplicado nas vendas e as taxas ficam sempre visíveis.
            </p>
          </div>
          {status?.exists && (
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
          )}
        </div>

        <div className="mt-3 flex flex-col gap-3 rounded-lg border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] px-3 py-3 text-xs text-[color:var(--sll-text-muted)] sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldCheck size={15} className="shrink-0 text-[color:var(--sll-b-brand)]" />
              <span>
                Processamento e custódia realizados pelo <strong>Asaas Gestão Financeira Instituição de Pagamentos S.A.</strong>
              </span>
            </div>
            <p className="pl-6 text-[11px] text-[color:var(--sll-text-muted)]">
              Suporte financeiro Asaas: <strong className="text-[color:var(--sll-text)]">0800 009 0037</strong> (PJ / mensagens) ·{' '}
              <a
                href="mailto:contato@asaas.com.br"
                className="font-medium text-[color:var(--sll-b-brand)] underline-offset-2 hover:underline"
              >
                contato@asaas.com.br
              </a>
            </p>
          </div>
          <a
            href="https://asaas.com"
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 self-start rounded-md bg-white px-2 py-1 sm:self-center"
            title="Serviços financeiros prestados pelo Asaas"
          >
            <img
              src="https://baas.asaas.com/selos/Servicos_financeiros_Asaas-Reduzida-Positivo.svg?id=bc6f17b8-6e46-4dad-b027-cb0d177924ac"
              alt="Selo Banco Asaas"
              width="160"
              height="48"
              style={{ display: 'inline-block' }}
            />
          </a>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 py-6 text-sm text-[color:var(--sll-text-muted)]">
            <Loader2 size={16} className="animate-spin" />
            Consultando situação da sua subconta...
          </div>
        ) : !status?.exists ? (
          <form onSubmit={handleCreate} className="mt-4 space-y-4">
          <div className="space-y-2 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-4 text-sm text-[color:var(--sll-text)]">
            <p className="font-semibold">
              Antes de criar, quanto custa:
            </p>
            <p className="text-xs leading-relaxed text-[color:var(--sll-text-muted)]">
              <strong className="text-[color:var(--sll-text)]">Taxa única de abertura R$ 12,90</strong>, paga uma vez só, sem mensalidade. Depois, só quando vender:
              Pix/boleto R$ 0,99 (3 meses, depois R$ 1,99); cartão à vista R$ 0,49 + 1,99% promo (2,99%);
              parcelado 2–6x 3,49%, 7–12x 3,99%, 13–21x 4,29%; débito R$ 0,35 + 1,89%.
            </p>
            <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-300">
              Exemplo: vendeu <strong>R$ 100,00 no Pix</strong> → você recebe <strong>R$ 99,01</strong>.
            </p>
          </div>
            <div className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-3">
              <p className="mb-2 text-xs font-semibold text-[color:var(--sll-text)]">
                Taxas transparentes antes de ativar
              </p>
              <div className="grid grid-cols-1 gap-2 text-xs text-[color:var(--sll-text-muted)] sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-md border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-surface)] p-2">
                  <strong className="block text-[color:var(--sll-text)]">Pix e Boleto</strong>
                  R$ 0,99 (3 meses); depois R$ 1,99
                </div>
                <div className="rounded-md border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-surface)] p-2">
                  <strong className="block text-[color:var(--sll-text)]">Cartão à vista</strong>
                  R$ 0,49 + 2,99% (1,99% promo)
                </div>
                <div className="rounded-md border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-surface)] p-2">
                  <strong className="block text-[color:var(--sll-text)]">Parcelado</strong>
                  2–6x: 3,49% · 7–12x: 3,99% · 13–21x: 4,29%
                </div>
                <div className="rounded-md border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-surface)] p-2">
                  <strong className="block text-[color:var(--sll-text)]">Débito</strong>
                  R$ 0,35 + 1,89%
                </div>
              </div>
              <p className="mt-2 text-xs text-[color:var(--sll-text-muted)]">
                Taxa única de abertura de subconta: <strong className="text-[color:var(--sll-text)]">R$ 12,90</strong> · Sem mensalidade · Split/comissão da SLL Hub exibido em cada cobrança.
              </p>
            </div>

            {isSandbox && (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                <strong>Dica Sandbox:</strong> use um nome comercial <strong>sem números e sem caracteres especiais</strong> (ex.: <code>Loja Teste SLL Hub</code>) para facilitar a aprovação automática no ambiente de teste.
              </p>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="space-y-1 text-xs font-medium text-[color:var(--sll-text)]">
                Razão social ou nome completo *
                <input required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full rounded-md border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-surface)] px-3 py-2 text-sm text-[color:var(--sll-text)]" />
              </label>
              <label className="space-y-1 text-xs font-medium text-[color:var(--sll-text)]">
                E-mail da conta *
                <input type="email" required value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  className="w-full rounded-md border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-surface)] px-3 py-2 text-sm text-[color:var(--sll-text)]" />
              </label>
              <label className="space-y-1 text-xs font-medium text-[color:var(--sll-text)]">
                <span className="inline-flex items-center gap-1">
                  CPF ou CNPJ * {cnpjLoading && <Loader2 size={12} className="animate-spin text-[color:var(--sll-b-brand)]" />}
                </span>
                <input required value={form.cpfCnpj} onChange={(e) => void handleCnpjChange(e.target.value)}
                  className="w-full rounded-md border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-surface)] px-3 py-2 text-sm text-[color:var(--sll-text)]" />
              </label>
              <label className="space-y-1 text-xs font-medium text-[color:var(--sll-text)]">
                Celular (WhatsApp) *
                <input required value={form.mobilePhone} onChange={(e) => setForm((f) => ({ ...f, mobilePhone: e.target.value }))}
                  className="w-full rounded-md border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-surface)] px-3 py-2 text-sm text-[color:var(--sll-text)]" />
              </label>
              <label className="space-y-1 text-xs font-medium text-[color:var(--sll-text)]">
                <span className="inline-flex items-center gap-1">
                  CEP * {cepLoading && <Loader2 size={12} className="animate-spin text-[color:var(--sll-b-brand)]" />}
                </span>
                <input required value={form.postalCode} onChange={(e) => void handleCepChange(e.target.value)}
                  className="w-full rounded-md border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-surface)] px-3 py-2 text-sm text-[color:var(--sll-text)]" />
              </label>
              <label className="space-y-1 text-xs font-medium text-[color:var(--sll-text)]">
                Endereço *
                <input required value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                  className="w-full rounded-md border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-surface)] px-3 py-2 text-sm text-[color:var(--sll-text)]" />
              </label>
              <label className="space-y-1 text-xs font-medium text-[color:var(--sll-text)]">
                Número *
                <input required value={form.addressNumber} onChange={(e) => setForm((f) => ({ ...f, addressNumber: e.target.value }))}
                  className="w-full rounded-md border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-surface)] px-3 py-2 text-sm text-[color:var(--sll-text)]" />
              </label>
              <label className="space-y-1 text-xs font-medium text-[color:var(--sll-text)]">
                Bairro *
                <input required value={form.province} onChange={(e) => setForm((f) => ({ ...f, province: e.target.value }))}
                  className="w-full rounded-md border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-surface)] px-3 py-2 text-sm text-[color:var(--sll-text)]" />
              </label>
              <label className="space-y-1 text-xs font-medium text-[color:var(--sll-text)]">
                Tipo de empresa
                <select value={form.companyType}
                  onChange={(e) => setForm((f) => ({ ...f, companyType: e.target.value as BaasAccountInput['companyType'] }))}
                  className="w-full rounded-md border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-surface)] px-3 py-2 text-sm text-[color:var(--sll-text)]">
                  <option value="MEI">MEI</option>
                  <option value="LIMITED">LTDA / EIRELI / SLU</option>
                  <option value="INDIVIDUAL">Empresário Individual</option>
                  <option value="ASSOCIATION">Associação</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
              <SllButton type="submit" disabled={!canEdit || busy} className="gap-1.5">
                {busy && <Loader2 size={15} className="animate-spin" />}
                Ativar recebimentos pelo Gestor
              </SllButton>
            </div>
          </form>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-3 text-sm">
              {isApproved && <CheckCircle2 size={18} className="text-emerald-600" />}
              {isWaiting && <Clock size={18} className="text-amber-500" />}
              {isRejected && <AlertCircle size={18} className="text-rose-600" />}
              <span className="font-medium text-[color:var(--sll-text)]">{status.status_label}</span>
            </div>

            {!isApproved && (
              <div className="space-y-3 rounded-xl border border-amber-500/35 bg-amber-500/10 p-4">
                <p className="text-xs text-[color:var(--sll-text)]">
                  As opções de <strong>Pix, cartão, parcelas e boleto</strong> só serão liberadas depois que o Asaas aprovar a sua subconta. Você <strong>não</strong> precisa cadastrar chave de API.
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  {onboardingUrl ? (
                    <a
                      href={onboardingUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[color:var(--sll-b-brand)] px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90"
                    >
                      <ExternalLink size={16} />
                      Enviar dados e documentos
                    </a>
                  ) : (
                    <SllButton
                      type="button"
                      onClick={() => setShowKycGuide((v) => !v)}
                      className="gap-2 px-4 py-2.5 text-sm font-semibold"
                    >
                      <FileUp size={16} />
                      Enviar dados e documentos
                    </SllButton>
                  )}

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

                {(showKycGuide || pendingDocs.length > 0) && (
                  <div className="space-y-2 rounded-lg border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-surface)] p-3 text-xs text-[color:var(--sll-text)]">
                    <p className="font-semibold">O que falta para aprovar:</p>
                    {pendingDocs.length > 0 ? (
                      <ul className="list-disc space-y-1 pl-4 text-[color:var(--sll-text-muted)]">
                        {pendingDocs.map((doc, idx) => {
                          const title = String(doc.title ?? doc.type ?? `Documento ${idx + 1}`);
                          const desc = doc.description ? ` — ${String(doc.description)}` : '';
                          return (
                            <li key={idx}>
                              <strong className="text-[color:var(--sll-text)]">{title}</strong>
                              {desc}
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <p className="text-[color:var(--sll-text-muted)]">
                        O Asaas ainda não liberou um link externo de envio para esta subconta. Confirme se os dados comerciais foram preenchidos corretamente e clique em <strong>Atualizar status</strong> em alguns instantes.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {isApproved && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-lg border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-[color:var(--sll-text-muted)]">
                    Saldo disponível
                  </p>
                  <p className="mt-1 text-2xl font-bold text-[color:var(--sll-text)]">
                    {balance === null ? '—' : brl(balance)}
                  </p>
                </div>

                <form
                  onSubmit={handleWithdraw}
                  className="space-y-3 rounded-lg border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-4"
                >
                  <p className="text-xs font-medium uppercase tracking-wide text-[color:var(--sll-text-muted)]">
                    Solicitar saque via Pix
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input
                      placeholder="Valor (ex: 100,00)"
                      value={withdrawVal}
                      onChange={(e) => setWithdrawVal(e.target.value)}
                      className="rounded-md border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-surface)] px-3 py-2 text-sm text-[color:var(--sll-text)]"
                    />
                    <select
                      value={pixKeyType}
                      onChange={(e) => setPixKeyType(e.target.value as typeof pixKeyType)}
                      className="rounded-md border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-surface)] px-3 py-2 text-sm text-[color:var(--sll-text)]"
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
                      className="rounded-md border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-surface)] px-3 py-2 text-sm text-[color:var(--sll-text)]"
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
    </div>
  );
}