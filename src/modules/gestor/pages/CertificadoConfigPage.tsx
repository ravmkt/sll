import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Building2, CheckCircle2, Cloud, Download, Eye, EyeOff, FileKey2,
  Info, Laptop, Loader2, Lock, RefreshCw, ShieldCheck, ShoppingBag, Trash2, Upload, Video,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { ConfirmDangerModal } from '@/components/common/AppModal';
import { showError, showSuccess } from '@/utils/toast';
import { useGestorAccess } from '../hooks/useGestorAccess';
import { getCompany } from '../services/empresa';
import { fmtCnpjCpf, onlyDigits } from '../services/fornecedoresLookup';
import {
  createCertificateOrder, deleteDigitalCertificate, downloadCertificateFile,
  getDigitalCertificate, listCertificateOrders, saveDigitalCertificate,
} from '../services/certificadoConfig';
import type {
  CertMode, CertificateOrder, DigitalCertificate, ValidationType,
} from '../services/certificadoConfig';

const CERT_MODES: {
  key: CertMode;
  title: string;
  badge?: string;
  desc: string;
  hint: string;
  icon: any;
}[] = [
  {
    key: 'a1_server',
    title: 'A1 — Servidor (Nuvem)',
    badge: 'Recomendado',
    desc: 'Emita NF-e e NFC-e de qualquer computador, celular ou caixa sem depender de máquina ligada.',
    hint: 'Extensões aceitas: .pfx e .p12 (arquivo digital validado por 1 ano).',
    icon: Cloud,
  },
  {
    key: 'a1_local',
    title: 'A1 — Máquina local',
    desc: 'Certificado instalado apenas no computador onde o emissor local estiver rodando.',
    hint: 'Indicado caso a política interna da empresa não permita envio do arquivo .pfx para nuvem.',
    icon: Laptop,
  },
  {
    key: 'a3_local',
    title: 'A3 — Token / Cartão',
    desc: 'Mídia física USB ou leitora de cartão conectada diretamente ao terminal de emissão.',
    hint: 'Exige que o dispositivo físico esteja conectado a cada transmissão de nota.',
    icon: FileKey2,
  },
];

const ELIGIBILITY_ITEMS = [
  'Sou o sócio administrador (ou representante legal autorizado) da empresa.',
  'Possuo computador (Windows ou macOS) com câmera/microfone para realizar a emissão.',
  'Estou ciente de que este certificado é modelo e-CNPJ A1 com validade de 12 meses.',
  'Para emissão de NF-e de venda de mercadorias, entendo que a empresa precisa de Inscrição Estadual ativa.',
];

const VALIDATION_OPTIONS: {
  key: ValidationType;
  title: string;
  badge: string;
  desc: string;
  icon: any;
}[] = [
  {
    key: 'video_now',
    title: 'Videoconferência imediata',
    badge: 'Mais rápido',
    desc: 'Link liberado em até 1 hora após confirmação. Atendimento seg. a sex. das 8h às 17h30 sem agendamento.',
    icon: Video,
  },
  {
    key: 'video_scheduled',
    title: 'Videoconferência agendada',
    badge: 'Com horário marcado',
    desc: 'Escolha o melhor dia e horário para validar seus documentos online com um agente certificador.',
    icon: Video,
  },
  {
    key: 'in_person',
    title: 'Validação presencial',
    badge: 'Ponto de atendimento',
    desc: 'Compareça a um posto credenciado mais próximo da sua cidade na data agendada.',
    icon: Building2,
  },
];

const STATUS_BADGE: Record<CertificateOrder['status'], { label: string; cls: string }> = {
  requested: { label: 'Solicitação registrada', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' },
  awaiting_payment: { label: 'Aguardando pagamento', cls: 'bg-sky-100 text-sky-800' },
  validating: { label: 'Em validação', cls: 'bg-indigo-100 text-indigo-800' },
  issued: { label: 'Emitido', cls: 'bg-emerald-100 text-emerald-700' },
  canceled: { label: 'Cancelado', cls: 'bg-rose-100 text-rose-700' },
};

const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : '-';

export default function CertificadoConfigPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const { can, isManager } = useGestorAccess();
  const canEdit = can('configuracoes', 'editar');

  const [tab, setTab] = useState<'config' | 'buy'>('config');
  const [loading, setLoading] = useState(true);
  const [cert, setCert] = useState<DigitalCertificate | null>(null);
  const [orders, setOrders] = useState<CertificateOrder[]>([]);

  // Dados da empresa para preencher automaticamente
  const [companyDefaults, setCompanyDefaults] = useState({
    cnpj: '',
    legalName: '',
    email: '',
    phone: '',
  });

  // Formulário de configuração/upload do certificado
  const [mode, setMode] = useState<CertMode>('a1_server');
  const [updatingForm, setUpdatingForm] = useState(false);
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [subjectName, setSubjectName] = useState('');
  const [certCnpj, setCertCnpj] = useState('');
  const [issuerAc, setIssuerAc] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [saving, setSaving] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [certReadOk, setCertReadOk] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Formulário de compra de certificado (3 etapas)
  const [buyStep, setBuyStep] = useState<1 | 2 | 3>(1);
  const [checks, setChecks] = useState<boolean[]>([false, false, false, false]);
  const [validationType, setValidationType] = useState<ValidationType>('video_now');
  const [buyCnpj, setBuyCnpj] = useState('');
  const [buyLegalName, setBuyLegalName] = useState('');
  const [buyContactName, setBuyContactName] = useState('');
  const [buyEmail, setBuyEmail] = useState('');
  const [buyPhone, setBuyPhone] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    setLoading(true);
    try {
      const [c, ordList, compRes] = await Promise.all([
        getDigitalCertificate(storeId),
        listCertificateOrders(storeId).catch(() => [] as CertificateOrder[]),
        getCompany(storeId).catch(() => null),
      ]);

      setCert(c);
      setOrders(ordList);

      const comp = compRes?.company;
      const cnpjFmt = comp?.cnpj ? fmtCnpjCpf(comp.cnpj) : '';
      const legal = (comp?.legal_name || comp?.trade_name || '').trim();
      const email = (comp?.email || '').trim();
      const phone = (comp?.phone || '').trim();

      setCompanyDefaults({ cnpj: cnpjFmt, legalName: legal, email, phone });
      setBuyCnpj((prev) => prev || cnpjFmt);
      setBuyLegalName((prev) => prev || legal);
      setBuyEmail((prev) => prev || email);
      setBuyPhone((prev) => prev || phone);

      if (c) {
        setMode(c.cert_mode);
        setSubjectName(c.subject_name || legal);
        setCertCnpj(c.cnpj || cnpjFmt);
        setIssuerAc(c.issuer_ac || '');
        setValidUntil(c.valid_until ? c.valid_until.slice(0, 10) : '');
        setUpdatingForm(false);
      } else {
        setSubjectName(legal);
        setCertCnpj(cnpjFmt);
        setValidUntil('');
        setUpdatingForm(true);
      }
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar certificado digital.');
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => { if (!lojaLoading) void load(); }, [lojaLoading, load]);

  const validityInfo = useMemo(() => {
    if (!cert?.valid_until) return null;
    const end = new Date(cert.valid_until).getTime();
    const diffDays = Math.ceil((end - Date.now()) / (1000 * 60 * 60 * 24));
    if (diffDays < 0) return { tone: 'expired' as const, days: Math.abs(diffDays) };
    if (diffDays <= 30) return { tone: 'warning' as const, days: diffDays };
    return { tone: 'valid' as const, days: diffDays };
  }, [cert]);

  const onFilePicked = (file?: File) => {
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().match(/\.(pfx|p12)$/)) {
      showError('Formato inválido. Selecione um arquivo .pfx ou .p12.');
      return;
    }
    setPickedFile(file);
    // Tenta extrair razão social e CNPJ do nome do arquivo caso siga o padrão "RAZAO_SOCIAL_12345678000199.pfx"
    const baseName = file.name.replace(/\.(pfx|p12)$/i, '');
    const cnpjMatch = baseName.match(/(\d{14})/);
    if (cnpjMatch) {
      setCertCnpj(fmtCnpjCpf(cnpjMatch[1]));
      const cleanTitle = baseName.replace(cnpjMatch[1], '').replace(/[_-]+/g, ' ').trim();
      if (cleanTitle && !subjectName) setSubjectName(cleanTitle.toUpperCase());
    } else if (!subjectName) {
      setSubjectName(companyDefaults.legalName);
    }
  };

  const inspectCertificateFile = async (fileToRead?: File | null, pwdToUse?: string) => {
    const f = fileToRead ?? pickedFile;
    const p = (pwdToUse ?? password).trim();
    if (!storeId || !f) {
      showError('Selecione o arquivo .pfx ou .p12 primeiro.');
      return;
    }
    if (!p) {
      showError('Digite a senha do certificado para ler a validade real.');
      return;
    }
    setInspecting(true);
    try {
      const buf = await f.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      const base64 = btoa(bin);

      const { data, error } = await supabase.functions.invoke('gestor-fiscal', {
        body: {
          action: 'inspecionar_certificado',
          store_id: storeId,
          file_base64: base64,
          password: p,
        },
      });

      let res: any = data;
      if (error && (error as any).context) {
        try { res = await (error as any).context.json(); } catch { res = null; }
      }
      if (!res?.ok) {
        throw new Error(res?.error || error?.message || 'Não foi possível ler o certificado.');
      }

      if (res.valid_until) setValidUntil(String(res.valid_until).slice(0, 10));
      if (res.subject_name) setSubjectName(String(res.subject_name));
      if (res.cnpj) setCertCnpj(fmtCnpjCpf(String(res.cnpj)));
      if (res.issuer_ac) setIssuerAc(String(res.issuer_ac));
      setCertReadOk(true);

      const dtFmt = res.valid_until
        ? new Date(res.valid_until).toLocaleDateString('pt-BR', { timeZone: 'UTC' })
        : '-';
      if (res.expired) {
        showError(`Certificado lido, porém está vencido desde ${dtFmt}.`);
      } else {
        showSuccess(`Certificado validado! Validade real: ${dtFmt}.`);
      }
    } catch (e) {
      setCertReadOk(false);
      showError((e as Error).message || 'Erro ao validar o arquivo do certificado.');
    } finally {
      setInspecting(false);
    }
  };
  const handleSaveCert = async () => {
    if (!storeId) return;
    const isA1 = mode === 'a1_server' || mode === 'a1_local';
    if (isA1 && !cert && !pickedFile) {
      showError('Selecione o arquivo .pfx ou .p12 do certificado digital.');
      return;
    }
    if (pickedFile && !password.trim()) {
      showError('Informe a senha do certificado digital para ler e validar o arquivo.');
      return;
    }

    let finalSubject = subjectName.trim();
    let finalCnpj = certCnpj;
    let finalIssuer = issuerAc;
    let finalValidUntil = validUntil;

    setSaving(true);
    try {
      if (isA1 && pickedFile) {
        const buf = await pickedFile.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        const { data, error } = await supabase.functions.invoke('gestor-fiscal', {
          body: {
            action: 'inspecionar_certificado',
            store_id: storeId,
            file_base64: btoa(bin),
            password: password.trim(),
          },
        });
        let res: any = data;
        if (error && (error as any).context) {
          try { res = await (error as any).context.json(); } catch { res = null; }
        }
        if (!res?.ok) {
          throw new Error(res?.error || error?.message || 'Não foi possível ler o certificado. Confira a senha e o arquivo.');
        }
        finalSubject = String(res.subject_name || finalSubject || companyDefaults.legalName).trim();
        finalCnpj = res.cnpj ? fmtCnpjCpf(String(res.cnpj)) : finalCnpj;
        finalIssuer = String(res.issuer_ac || 'ICP-Brasil').trim();
        finalValidUntil = res.valid_until ? String(res.valid_until).slice(0, 10) : finalValidUntil;

        setSubjectName(finalSubject);
        setCertCnpj(finalCnpj);
        setIssuerAc(finalIssuer);
        setValidUntil(finalValidUntil);
        setCertReadOk(true);
      }

      if (!finalSubject) {
        throw new Error('Não foi possível identificar a Razão Social do certificado.');
      }
      if (onlyDigits(finalCnpj).length !== 14) {
        throw new Error('Não foi possível identificar um CNPJ válido (14 dígitos) no certificado.');
      }
      if (!finalValidUntil) {
        throw new Error('Não foi possível identificar a data de validade do certificado.');
      }

      await saveDigitalCertificate(storeId, {
        cert_mode: mode,
        file: pickedFile,
        password: password.trim(),
        subject_name: finalSubject,
        cnpj: fmtCnpjCpf(finalCnpj),
        issuer_ac: finalIssuer,
        valid_until: finalValidUntil,
      });
      setPickedFile(null);
      setPassword('');
      setUpdatingForm(false);
      showSuccess('Certificado digital salvo com sucesso.');
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = async () => {
    if (!cert) return;
    setDownloading(true);
    try {
      await downloadCertificateFile(cert);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setDownloading(false);
    }
  };

  const handleDelete = async () => {
    if (!storeId || !cert) return;
    setDeleting(true);
    try {
      await deleteDigitalCertificate(storeId, cert);
      setConfirmDeleteOpen(false);
      setPickedFile(null);
      setPassword('');
      showSuccess('Certificado digital excluído.');
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setDeleting(false);
    }
  };

  const allChecked = checks.every(Boolean);

  const handleSubmitOrder = async () => {
    if (!storeId) return;
    if (onlyDigits(buyCnpj).length !== 14) { showError('Informe um CNPJ válido.'); return; }
    if (!buyLegalName.trim()) { showError('Informe a Razão Social.'); return; }
    if (!buyContactName.trim()) { showError('Informe o nome do sócio / responsável.'); return; }
    if (!buyEmail.includes('@')) { showError('Informe um e-mail válido.'); return; }
    if (onlyDigits(buyPhone).length < 10) { showError('Informe um WhatsApp / telefone válido.'); return; }

    setSubmittingOrder(true);
    try {
      await createCertificateOrder(storeId, {
        validation_type: validationType,
        cnpj: fmtCnpjCpf(buyCnpj),
        legal_name: buyLegalName,
        contact_name: buyContactName,
        contact_email: buyEmail,
        contact_phone: buyPhone,
      });
      showSuccess('Solicitação de certificado digital registrada!');
      setBuyStep(1);
      setChecks([false, false, false, false]);
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSubmittingOrder(false);
    }
  };

  if (loading || lojaLoading) {
    return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" /></div>;
  }

  return (
    <div className="space-y-4">
      <SllPageHeader
        title="Certificado Digital"
        subtitle="Configure o certificado e-CNPJ A1 para emitir NF-e e NFC-e na nuvem ou solicite a emissão de um novo."
      />

      {/* Navegação superior limpa entre Configurar e Comprar */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-700">
        <button
          type="button"
          onClick={() => setTab('config')}
          className={`inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
            tab === 'config'
              ? 'bg-[color:var(--sll-b-brand)] text-white shadow-sm'
              : 'border border-slate-200 bg-white text-slate-600 hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
          }`}
        >
          <ShieldCheck size={16} /> Configurar certificado
        </button>

        <button
          type="button"
          onClick={() => setTab('buy')}
          className={`inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
            tab === 'buy'
              ? 'bg-[color:var(--sll-b-brand)] text-white shadow-sm'
              : 'border border-slate-200 bg-white text-slate-600 hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
          }`}
        >
          <ShoppingBag size={16} /> Comprar / Renovar certificado
        </button>
      </div>

      {/* ==================== ABA 1: CONFIGURAR CERTIFICADO ==================== */}
      {tab === 'config' && (
        <div className="space-y-4">
          {/* Escolha do tipo de certificado */}
          <section className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
            <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Tipo de certificado</h2>
            <div className="grid gap-3 md:grid-cols-3">
              {CERT_MODES.map((m) => {
                const Icon = m.icon;
                const active = mode === m.key;
                return (
                  <button
                    key={m.key}
                    type="button"
                    disabled={!canEdit}
                    onClick={() => setMode(m.key)}
                    className={`flex cursor-pointer flex-col items-start rounded-xl border p-3.5 text-left transition ${
                      active
                        ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] ring-1 ring-[color:var(--sll-b-brand)]'
                        : 'border-slate-200 bg-white hover:border-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-slate-800/50'
                    }`}
                  >
                    <div className="mb-2 flex w-full items-center justify-between gap-2">
                      <span className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${active ? 'bg-[color:var(--sll-b-brand)] text-white' : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-200'}`}>
                        <Icon size={17} />
                      </span>
                      {m.badge && (
                        <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                          {m.badge}
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-bold text-slate-800 dark:text-white">{m.title}</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{m.desc}</p>
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-sky-200 bg-sky-50/80 px-3.5 py-2.5 text-xs text-sky-900 dark:border-sky-800/50 dark:bg-sky-950/30 dark:text-sky-200">
              <Info size={16} className="mt-0.5 shrink-0 text-sky-600" />
              <div>
                <p className="font-bold">Indicação de uso</p>
                <p className="mt-0.5">{CERT_MODES.find((x) => x.key === mode)?.hint}</p>
              </div>
            </div>
          </section>

          {/* Cartão do Certificado Instalado (quando já existe e não está em modo de troca) */}
          {cert && !updatingForm && (
            <section
              className={`rounded-2xl border p-5 shadow-sm ${
                validityInfo?.tone === 'expired'
                  ? 'border-rose-300 bg-rose-50/70 dark:border-rose-700/50 dark:bg-rose-950/20'
                  : validityInfo?.tone === 'warning'
                    ? 'border-amber-300 bg-amber-50/70 dark:border-amber-700/50 dark:bg-amber-950/20'
                    : 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-700/50 dark:bg-emerald-950/20'
              }`}
            >
              <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                <div
                  className={`flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl ${
                    validityInfo?.tone === 'expired'
                      ? 'bg-rose-100 text-rose-600'
                      : validityInfo?.tone === 'warning'
                        ? 'bg-amber-100 text-amber-600'
                        : 'bg-emerald-100 text-emerald-600'
                  }`}
                >
                  {validityInfo?.tone === 'valid' ? <ShieldCheck size={42} /> : <AlertTriangle size={42} />}
                </div>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3
                      className={`text-lg font-extrabold ${
                        validityInfo?.tone === 'expired'
                          ? 'text-rose-700 dark:text-rose-400'
                          : validityInfo?.tone === 'warning'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {validityInfo?.tone === 'expired'
                        ? `Certificado vencido em ${fmtDate(cert.valid_until)}`
                        : `Certificado válido até ${fmtDate(cert.valid_until)}`}
                    </h3>
                    {validityInfo && validityInfo.tone !== 'expired' && (
                      <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-xs font-bold text-slate-700 shadow-xs">
                        {validityInfo.days} dia(s) restante(s)
                      </span>
                    )}
                  </div>

                  <div className="space-y-0.5 text-xs text-slate-700 dark:text-slate-300">
                    <p>
                      <strong>Certificado:</strong> {cert.subject_name || '-'} {cert.cnpj ? `(${cert.cnpj})` : ''}
                    </p>
                    <p>
                      <strong>Autoridade Certificadora (AC):</strong> {cert.issuer_ac || 'ICP-Brasil'}
                    </p>
                    <p>
                      <strong>Raiz:</strong> {cert.issuer_root || 'Autoridade Certificadora Raiz Brasileira'}
                    </p>
                    {cert.file_name && (
                      <p className="font-mono text-[11px] text-slate-500">Arquivo: {cert.file_name}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-3">
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => setUpdatingForm(true)}
                        className={sllBtnPrimary + ' !py-2 !text-xs'}
                      >
                        <RefreshCw size={14} /> Atualizar certificado
                      </button>
                    )}

                    {isManager && cert.storage_path && (
                      <button
                        type="button"
                        disabled={downloading}
                        onClick={() => void handleDownload()}
                        className={sllBtnGhost + ' !bg-white !py-2 !text-xs dark:!bg-slate-800'}
                      >
                        {downloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                        Exportar certificado
                      </button>
                    )}

                    {isManager && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteOpen(true)}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-rose-700"
                      >
                        <Trash2 size={14} /> Excluir certificado
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Formulário de Upload / Instalação */}
          {updatingForm && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (canEdit && !saving) void handleSaveCert();
              }}
              className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm"
            >
              <input type="text" name="username" autoComplete="username" value={certCnpj} readOnly className="hidden" aria-hidden="true" />
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-800 dark:text-white">
                  {cert ? 'Substituir certificado digital' : 'Instalar certificado digital'}
                </h3>
                {cert && (
                  <button type="button" onClick={() => setUpdatingForm(false)} className={sllBtnGhost + ' !py-1 !text-xs'}>
                    Cancelar troca
                  </button>
                )}
              </div>

              {(mode === 'a1_server' || mode === 'a1_local') && (
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pfx,.p12,application/x-pkcs12"
                    className="hidden"
                    onChange={(e) => onFilePicked(e.target.files?.[0])}
                  />
                  <div
                    onClick={() => canEdit && fileInputRef.current?.click()}
                    className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-6 text-center transition hover:border-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand-soft)]/40 dark:border-slate-700 dark:bg-slate-800/40"
                  >
                    <Upload size={26} className="mb-2 text-[color:var(--sll-b-brand)]" />
                    {pickedFile ? (
                      <>
                        <p className="text-sm font-bold text-slate-800 dark:text-white">{pickedFile.name}</p>
                        <p className="mt-0.5 text-xs text-emerald-600 font-semibold">Arquivo selecionado · clique para trocar</p>
                      </>
                    ) : (
                      <>
                        <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                          Clique aqui para selecionar o arquivo do certificado (.pfx ou .p12)
                        </p>
                        <p className="mt-1 text-xs text-slate-400">Tamanho máximo: 5 MB</p>
                      </>
                    )}
                  </div>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                {(mode === 'a1_server' || mode === 'a1_local') && (
                  <SllField label={cert && !pickedFile ? 'Senha do certificado (se trocar arquivo)' : 'Senha do certificado *'}>
                    <div className="relative">
                      <input
                        type={showPwd ? 'text' : 'password'}
                        autoComplete="new-password"
                        className={sllFieldCls + ' pr-10'}
                        placeholder="Digite a senha do arquivo .pfx"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPwd((s) => !s)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer text-slate-400 hover:text-slate-600"
                      >
                        {showPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </SllField>
                )}

                                                {(mode === 'a1_server' || mode === 'a1_local') ? (
                  <div className="flex items-center rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] px-3.5 py-2.5 text-xs text-[color:var(--sll-b-tx-400)] sm:col-span-2">
                    Razão Social, CNPJ, Autoridade Certificadora e validade real são lidos automaticamente do arquivo .pfx/.p12 ao clicar em <strong className="mx-1 text-[color:var(--sll-p-text)]">Salvar certificado</strong>.
                  </div>
                ) : (
                  <>
                    <SllField label="Data de validade *">
                      <input
                        type="date"
                        className={sllFieldCls}
                        value={validUntil}
                        onChange={(e) => setValidUntil(e.target.value)}
                      />
                    </SllField>

                    <SllField label="Titular / Razão Social no certificado *">
                      <input
                        className={sllFieldCls}
                        placeholder="Ex.: MINHA EMPRESA LTDA"
                        value={subjectName}
                        onChange={(e) => setSubjectName(e.target.value)}
                      />
                    </SllField>

                    <SllField label="CNPJ do certificado *">
                      <input
                        className={sllFieldCls}
                        inputMode="numeric"
                        maxLength={18}
                        placeholder="00.000.000/0000-00"
                        value={certCnpj}
                        onChange={(e) => setCertCnpj(fmtCnpjCpf(e.target.value))}
                      />
                    </SllField>

                    <SllField label="Autoridade Certificadora (AC) — opcional" className="sm:col-span-2">
                      <input
                        className={sllFieldCls}
                        placeholder="Ex.: AC Certisign, AC Soluti, AC Valid, Serasa..."
                        value={issuerAc}
                        onChange={(e) => setIssuerAc(e.target.value)}
                      />
                    </SllField>
                  </>
                )}
              </div>

              {canEdit && (
                <div className="flex justify-end gap-2 pt-1">
                  <button type="submit" disabled={saving} className={sllBtnPrimary}>
                    {saving ? <Loader2 size={15} className="animate-spin" /> : <Lock size={15} />} Salvar certificado
                  </button>
                </div>
              )}
            </form>
          )}

          {/* Aviso de segurança */}
          <div className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-300">
            <Info size={17} className="mt-0.5 shrink-0 text-[color:var(--sll-b-brand)]" />
            <ul className="list-disc space-y-1 pl-4">
              <li>Guarde sempre uma cópia de segurança do arquivo original (.pfx) e da senha em local seguro.</li>
              <li>Apenas o proprietário e administradores da loja podem exportar ou excluir o certificado instalado.</li>
              <li>Ao enviar um novo certificado, o anterior é substituído automaticamente para todas as emissões fiscais.</li>
            </ul>
          </div>
        </div>
      )}

      {/* ==================== ABA 2: COMPRAR / RENOVAR CERTIFICADO ==================== */}
      {tab === 'buy' && (
        <div className="space-y-4">
          <section className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-700">
              <div>
                <h2 className="text-lg font-extrabold text-slate-800 dark:text-white">
                  Solicitar Certificado Digital e-CNPJ A1
                </h2>
                <p className="text-xs text-slate-500">
                  Validade de 12 meses · Compatível com emissão de NF-e e NFC-e em nuvem no SLL Gestor.
                </p>
              </div>

              {/* Indicador de passos */}
              <div className="flex items-center gap-2 text-xs font-bold">
                {[
                  { n: 1, label: '1. Validação' },
                  { n: 2, label: '2. Dados da Empresa' },
                  { n: 3, label: '3. Confirmar' },
                ].map((s) => (
                  <span
                    key={s.n}
                    className={`rounded-full px-3 py-1 ${
                      buyStep === s.n
                        ? 'bg-[color:var(--sll-b-brand)] text-white'
                        : buyStep > s.n
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-slate-100 text-slate-400 dark:bg-slate-800'
                    }`}
                  >
                    {s.label}
                  </span>
                ))}
              </div>
            </div>

            {buyStep === 1 && (
              <div className="space-y-5">
                <div>
                  <p className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                    Confirme os requisitos para emissão
                  </p>
                  <div className="space-y-2">
                    {ELIGIBILITY_ITEMS.map((text, idx) => (
                      <label
                        key={idx}
                        className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs font-medium text-slate-700 transition hover:border-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-200"
                      >
                        <input
                          type="checkbox"
                          className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[color:var(--sll-b-brand)]"
                          checked={checks[idx]}
                          onChange={(e) => {
                            const next = [...checks];
                            next[idx] = e.target.checked;
                            setChecks(next);
                          }}
                        />
                        <span>{text}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                    Como prefere realizar a validação de identidade?
                  </p>
                  <div className="grid gap-3 md:grid-cols-3">
                    {VALIDATION_OPTIONS.map((opt) => {
                      const Icon = opt.icon;
                      const active = validationType === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => setValidationType(opt.key)}
                          className={`flex cursor-pointer flex-col items-start rounded-xl border p-4 text-left transition ${
                            active
                              ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] ring-1 ring-[color:var(--sll-b-brand)]'
                              : 'border-slate-200 bg-white hover:border-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-slate-800/50'
                          }`}
                        >
                          <div className="mb-2 flex w-full items-center justify-between gap-2">
                            <Icon size={18} className="text-[color:var(--sll-b-brand)]" />
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                              {opt.badge}
                            </span>
                          </div>
                          <p className="text-sm font-bold text-slate-800 dark:text-white">{opt.title}</p>
                          <p className="mt-1 text-xs leading-relaxed text-slate-500">{opt.desc}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={!allChecked}
                    onClick={() => setBuyStep(2)}
                    className={sllBtnPrimary}
                  >
                    Continuar para dados da empresa
                  </button>
                </div>
              </div>
            )}

            {buyStep === 2 && (
              <div className="space-y-4">
                <p className="text-xs text-slate-500">
                  Preenchemos automaticamente com os dados de <strong>Configurações → Empresa</strong>. Confira o responsável legal:
                </p>

                <div className="grid gap-3 sm:grid-cols-2">
                  <SllField label="CNPJ da empresa *">
                    <input
                      className={sllFieldCls}
                      inputMode="numeric"
                      maxLength={18}
                      value={buyCnpj}
                      onChange={(e) => setBuyCnpj(fmtCnpjCpf(e.target.value))}
                    />
                  </SllField>
                  <SllField label="Razão Social *">
                    <input
                      className={sllFieldCls}
                      value={buyLegalName}
                      onChange={(e) => setBuyLegalName(e.target.value)}
                    />
                  </SllField>
                  <SllField label="Nome completo do sócio administrador *">
                    <input
                      className={sllFieldCls}
                      placeholder="Nome conforme documento"
                      value={buyContactName}
                      onChange={(e) => setBuyContactName(e.target.value)}
                    />
                  </SllField>
                  <SllField label="WhatsApp / Telefone *">
                    <input
                      className={sllFieldCls}
                      inputMode="tel"
                      placeholder="(00) 00000-0000"
                      value={buyPhone}
                      onChange={(e) => setBuyPhone(e.target.value)}
                    />
                  </SllField>
                  <SllField label="E-mail para envio do link de validação *" className="sm:col-span-2">
                    <input
                      type="email"
                      className={sllFieldCls}
                      value={buyEmail}
                      onChange={(e) => setBuyEmail(e.target.value)}
                    />
                  </SllField>
                </div>

                <div className="flex justify-between pt-2">
                  <button type="button" onClick={() => setBuyStep(1)} className={sllBtnGhost}>Voltar</button>
                  <button type="button" onClick={() => setBuyStep(3)} className={sllBtnPrimary}>Revisar solicitação</button>
                </div>
              </div>
            )}

            {buyStep === 3 && (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm dark:border-slate-700 dark:bg-slate-800/40">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Resumo do pedido</p>
                  <dl className="mt-2 grid gap-2 sm:grid-cols-2 text-xs">
                    <div><dt className="text-slate-400">Produto</dt><dd className="font-bold">Certificado Digital e-CNPJ A1 (12 meses)</dd></div>
                    <div><dt className="text-slate-400">Modalidade de validação</dt><dd className="font-bold">{VALIDATION_OPTIONS.find((v) => v.key === validationType)?.title}</dd></div>
                    <div><dt className="text-slate-400">Empresa</dt><dd className="font-bold">{buyLegalName} ({buyCnpj})</dd></div>
                    <div><dt className="text-slate-400">Responsável</dt><dd className="font-bold">{buyContactName} · {buyPhone}</dd></div>
                  </dl>
                </div>

                <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-amber-600" />
                  <p>
                    Após a conclusão da solicitação e validação, instale o certificado assim que liberado para aproveitar os 12 meses completos de validade.
                  </p>
                </div>

                <div className="flex justify-between pt-2">
                  <button type="button" disabled={submittingOrder} onClick={() => setBuyStep(2)} className={sllBtnGhost}>Voltar</button>
                  <button type="button" disabled={submittingOrder || !canEdit} onClick={() => void handleSubmitOrder()} className={sllBtnPrimary}>
                    {submittingOrder ? <Loader2 size={15} className="animate-spin" /> : <ShoppingBag size={15} />}
                    Confirmar solicitação
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Histórico de solicitações da loja */}
          {orders.length > 0 && (
            <section className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
              <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Solicitações anteriores</h3>
              <div className="space-y-2">
                {orders.map((o) => {
                  const st = STATUS_BADGE[o.status] ?? STATUS_BADGE.requested;
                  return (
                    <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs dark:border-slate-700">
                      <div>
                        <p className="font-bold text-slate-800 dark:text-white">{o.model} · {o.cnpj}</p>
                        <p className="text-slate-500">
                          {VALIDATION_OPTIONS.find((v) => v.key === o.validation_type)?.title} · Solicitado em {new Date(o.created_at).toLocaleDateString('pt-BR')}
                        </p>
                      </div>
                      <span className={`rounded-full px-2.5 py-1 font-bold ${st.cls}`}>{st.label}</span>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}

      <ConfirmDangerModal
        open={confirmDeleteOpen}
        title="EXCLUIR CERTIFICADO DIGITAL"
        itemName={cert?.subject_name || cert?.file_name || 'Certificado instalado'}
        message="Esta ação é irreversível. Ao excluir o certificado, a emissão de NF-e e NFC-e ficará pausada até que um novo arquivo .pfx/.p12 seja instalado."
        busy={deleting}
        onClose={() => { if (!deleting) setConfirmDeleteOpen(false); }}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}


