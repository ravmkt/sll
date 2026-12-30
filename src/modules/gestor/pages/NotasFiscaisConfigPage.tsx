import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, ChevronDown, ChevronUp,
  FileCheck2, FileEdit, FileText, Hash, Loader2, Mail, Plus, Printer, QrCode,
  Receipt, RefreshCw, Save, ShieldCheck, SlidersHorizontal, Sparkles, Tag,
  Trash2, Wand2,
} from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { cn } from '@/lib/utils';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { useGestorAccess } from '../hooks/useGestorAccess';
import { getCompany } from '../services/empresa';
import { fmtCnpjCpf, onlyDigits } from '../services/fornecedoresLookup';
import { getDigitalCertificate } from '../services/certificadoConfig';
import type { DigitalCertificate } from '../services/certificadoConfig';
import {
  NF_MIN_REASON, OPERATION_PRESETS, TAX_REGIMES, fmtDateTime, getFullNfSettings,
  getHighestIssuedNumber, inutilizar, listCartasCorrecao, listInutilizadas,
  saveFullNfSettings, validateReason,
} from '../services/notas';
import type { NfCartaCorrecao, NfInutilizada, OperationRule, StateTaxException } from '../services/notas';
import FiscalRulesDialog from '../components/FiscalRulesDialog';
import NfeHomologAuditCard from '../components/NfeHomologAuditCard';

type TabKey = 'emissao' | 'regras' | 'impressao' | 'inutilizacao';
type AdvSubTab = 'icms_uf' | 'ipi' | 'pis_cofins' | 'outros';

const PRESENCE_OPTIONS = [
  { value: '2', label: '2 — Operação não presencial, pela Internet (E-commerce)' },
  { value: '1', label: '1 — Operação presencial (Loja física / PDV)' },
  { value: '3', label: '3 — Operação não presencial, Teleatendimento / WhatsApp' },
  { value: '4', label: '4 — NFC-e em operação com entrega a domicílio' },
  { value: '9', label: '9 — Operação não presencial, outros' },
];

const CSOSN_OPTIONS = [
  { value: '102', label: '102 — Simples Nacional: Tributada sem permissão de crédito (Mais comum)' },
  { value: '101', label: '101 — Simples Nacional: Tributada com permissão de crédito' },
  { value: '500', label: '500 — Simples Nacional: ICMS cobrado anteriormente por ST' },
  { value: '400', label: '400 — Simples Nacional: Não tributada' },
  { value: '300', label: '300 — Simples Nacional: Imune' },
  { value: '900', label: '900 — Simples Nacional: Outros' },
  { value: '00', label: '00 — Regime Normal (Presumido/Real): Tributada integralmente' },
  { value: '20', label: '20 — Regime Normal: Com redução de base de cálculo' },
  { value: '40', label: '40 — Regime Normal: Isenta' },
  { value: '41', label: '41 — Regime Normal: Não tributada' },
  { value: '60', label: '60 — Regime Normal: ICMS cobrado anteriormente por ST' },
];

const COMPLEMENTARY_VARS = [
  { tag: '{numero_pedido}', label: 'Nº do Pedido' },
  { tag: '{canal_venda}', label: 'Canal (Yampi, PDV, Shopee...)' },
  { tag: '{forma_pagamento}', label: 'Forma de Pagamento' },
  { tag: '{rastreio}', label: 'Código de Rastreio' },
];

const digits = (v: string, max: number) => v.replace(/\D/g, '').slice(0, max);

export default function NotasFiscaisConfigPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const { can } = useGestorAccess();
  const canEdit = can('configuracoes', 'editar');

  const [tab, setTab] = useState<TabKey>('emissao');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncingNum, setSyncingNum] = useState(false);

  const [cert, setCert] = useState<DigitalCertificate | null>(null);
  const [companyIe, setCompanyIe] = useState('');
  const [companyCnpj, setCompanyCnpj] = useState('');
  const [companyUf, setCompanyUf] = useState('');

  const [mode, setMode] = useState<'manual' | 'provedor'>('manual');
  const [provider, setProvider] = useState('');
  const [environment, setEnvironment] = useState<'homologacao' | 'producao'>('homologacao');
  const [taxRegime, setTaxRegime] = useState('simples');
  const [cnpj, setCnpj] = useState('');
  const [ie, setIe] = useState('');

  const [serie, setSerie] = useState('1');
  const [nextNumber, setNextNumber] = useState('1');

  const [nfceEnabled, setNfceEnabled] = useState(false);
  const [nfceSerie, setNfceSerie] = useState('1');
  const [nfceNextNumber, setNfceNextNumber] = useState('1');
  const [nfceCscId, setNfceCscId] = useState('');
  const [nfceCscToken, setNfceCscToken] = useState('');

  const [defaultCfop, setDefaultCfop] = useState('5102');
  const [defaultCfopInter, setDefaultCfopInter] = useState('6102');
  const [defaultCsosn, setDefaultCsosn] = useState('102');
  const [presence, setPresence] = useState('2');
  const [rules, setRules] = useState<OperationRule[]>([]);
  const [expandedRuleId, setExpandedRuleId] = useState<string | null>(null);
  const [advSubTab, setAdvSubTab] = useState<AdvSubTab>('icms_uf');
  const [compInfo, setCompInfo] = useState('');
  const [fiscoInfo, setFiscoInfo] = useState('');
  const [ncmDialogOpen, setNcmDialogOpen] = useState(false);

  const [printFormat, setPrintFormat] = useState<'a4' | 'a4_simplificado'>('a4');
  const [pdvPrintFormat, setPdvPrintFormat] = useState<'80mm' | '58mm' | '76mm' | '100x150mm' | 'custom'>('80mm');
  const [pdvCustomMm, setPdvCustomMm] = useState('80');
  const [showLogo, setShowLogo] = useState(true);
  const [showSku, setShowSku] = useState(true);
  const [autoEmail, setAutoEmail] = useState(true);
  const [autoWhatsapp, setAutoWhatsapp] = useState(false);
  const [autoEmitPaid, setAutoEmitPaid] = useState(false);

  const [inutSerie, setInutSerie] = useState('1');
  const [inutFrom, setInutFrom] = useState('');
  const [inutTo, setInutTo] = useState('');
  const [inutReason, setInutReason] = useState('');
  const [inutList, setInutList] = useState<NfInutilizada[]>([]);
  const [cceList, setCceList] = useState<NfCartaCorrecao[]>([]);
  const [inutBusy, setInutBusy] = useState(false);

  const loadAll = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    setLoading(true);
    try {
      const [cfg, certData, compRes, inuts, cces] = await Promise.all([
        getFullNfSettings(storeId),
        getDigitalCertificate(storeId).catch(() => null),
        getCompany(storeId).catch(() => null),
        listInutilizadas(storeId).catch(() => [] as NfInutilizada[]),
        listCartasCorrecao(storeId).catch(() => [] as NfCartaCorrecao[]),
      ]);

      setCert(certData);
      setInutList(inuts);
      setCceList(cces);

      const comp = compRes?.company;
      const compCnpjFmt = comp?.cnpj ? fmtCnpjCpf(comp.cnpj) : '';
      const compIe = (comp?.ie || '').trim();
      setCompanyCnpj(compCnpjFmt);
      setCompanyIe(compIe);
      setCompanyUf((comp?.state || '').trim());

      if (cfg) {
        setMode(cfg.mode);
        setProvider(cfg.provider || '');
        setEnvironment(cfg.environment);
        setTaxRegime(cfg.tax_regime || 'simples');
        setCnpj(cfg.cnpj ? fmtCnpjCpf(cfg.cnpj) : compCnpjFmt);
        setIe(cfg.ie || compIe);
        setSerie(String(cfg.serie || 1));
        setNextNumber(String(cfg.next_number || 1));
        setNfceEnabled(cfg.nfce_enabled);
        setNfceSerie(String(cfg.nfce_serie || 1));
        setNfceNextNumber(String(cfg.nfce_next_number || 1));
        setNfceCscId(cfg.nfce_csc_id || '');
        setNfceCscToken(cfg.nfce_csc_token || '');
        setDefaultCfop(cfg.default_cfop || '5102');
        setDefaultCfopInter(cfg.default_cfop_interstate || '6102');
        setDefaultCsosn(cfg.default_csosn || '102');
        setPresence(cfg.presence_indicator || '2');
        setRules(
          cfg.operation_rules.length > 0
            ? cfg.operation_rules.map((r) => ({
                consumer_final: true,
                is_billed: true,
                is_return: r.type === 'entrada',
                state_exceptions: [],
                ...r,
              }))
            : OPERATION_PRESETS.slice(0, 2).map((p, idx) => ({ ...p, id: `preset-${idx + 1}` })),
        );
        setCompInfo(cfg.complementary_info || '');
        setFiscoInfo(cfg.fisco_info || '');
        setPrintFormat(cfg.print_format || 'a4');
        setPdvPrintFormat(cfg.pdv_print_format || '80mm');
        setPdvCustomMm(String(cfg.pdv_custom_mm || 80));
        setShowLogo(cfg.show_logo_danfe);
        setShowSku(cfg.show_sku_danfe);
        setAutoEmail(cfg.auto_send_email);
        setAutoWhatsapp(cfg.auto_send_whatsapp);
        setAutoEmitPaid(cfg.auto_emit_on_paid);
      } else {
        setCnpj(compCnpjFmt);
        setIe(compIe);
        setRules(OPERATION_PRESETS.slice(0, 2).map((p, idx) => ({ ...p, id: `preset-${idx + 1}` })));
      }
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar configurações fiscais.');
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    if (!lojaLoading) void loadAll();
  }, [lojaLoading, loadAll]);

  const readiness = useMemo(() => {
    const certValid = Boolean(cert && cert.status === 'active' && (!cert.valid_until || new Date(cert.valid_until).getTime() > Date.now()));
    const companyOk = onlyDigits(cnpj).length === 14 && Boolean(ie.trim());
    return { certValid, companyOk };
  }, [cert, cnpj, ie]);

  const handleSave = async () => {
    if (!storeId) return;
    if (onlyDigits(cnpj).length !== 14) {
      showError('Informe um CNPJ válido com 14 dígitos.');
      return;
    }
    if (defaultCfop.length !== 4 || defaultCfopInter.length !== 4) {
      showError('Os CFOPs padrão (dentro e fora do estado) devem ter 4 dígitos.');
      return;
    }
    if (nfceEnabled && (!nfceCscId.trim() || !nfceCscToken.trim())) {
      showError('Para emitir NFC-e (Cupom de PDV), informe o ID do Token e o Código CSC.');
      return;
    }

    setSaving(true);
    try {
      await saveFullNfSettings(storeId, {
        mode,
        provider,
        environment,
        tax_regime: taxRegime,
        cnpj,
        ie: ie.trim(),
        serie: Number(serie || 1),
        next_number: Number(nextNumber || 1),
        default_cfop: defaultCfop,
        default_cfop_interstate: defaultCfopInter,
        default_csosn: defaultCsosn,
        presence_indicator: presence,
        nfce_enabled: nfceEnabled,
        nfce_serie: Number(nfceSerie || 1),
        nfce_next_number: Number(nfceNextNumber || 1),
        nfce_csc_id: nfceCscId.trim(),
        nfce_csc_token: nfceCscToken.trim(),
        operation_rules: rules,
        complementary_info: compInfo.trim(),
        fisco_info: fiscoInfo.trim(),
        print_format: printFormat,
        pdv_print_format: pdvPrintFormat,
        pdv_custom_mm: Number(pdvCustomMm || 80),
        show_logo_danfe: showLogo,
        show_sku_danfe: showSku,
        auto_send_email: autoEmail,
        auto_send_whatsapp: autoWhatsapp,
        auto_emit_on_paid: autoEmitPaid,
      });
      showSuccess('Configurações fiscais salvas com sucesso.');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleSyncNextNumber = async () => {
    if (!storeId) return;
    setSyncingNum(true);
    try {
      const last = await getHighestIssuedNumber(storeId, Number(serie || 1));
      const suggested = last + 1;
      setNextNumber(String(suggested));
      showSuccess(last > 0 ? `Última nota da série ${serie} é #${last}. Próximo ajustado para #${suggested}.` : 'Nenhuma nota emitida nessa série ainda. Mantido #1.');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSyncingNum(false);
    }
  };

  const addRuleFromPreset = (preset: Omit<OperationRule, 'id'>) => {
    const id = `rule-${Date.now()}`;
    setRules((prev) => [...prev, { state_exceptions: [], ...preset, id }]);
    showSuccess(`Operação "${preset.name}" adicionada.`);
  };

  const updateRule = (id: string, patch: Partial<OperationRule>) => {
    setRules((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const removeRule = (id: string) => {
    setRules((prev) => prev.filter((r) => r.id !== id));
    if (expandedRuleId === id) setExpandedRuleId(null);
  };

  const addStateException = (ruleId: string) => {
    const newEx: StateTaxException = {
      id: `uf-${Date.now()}`,
      ufs: companyUf ? companyUf.toUpperCase() : 'SP, RJ, MG',
      cfop: '5102',
      csosn_cst: '102',
      icms_rate: '0',
      icms_reduction: '0',
      mva_st: '0',
      icms_st_rate: '0',
      fcp_rate: '0',
    };
    setRules((prev) =>
      prev.map((r) =>
        r.id === ruleId ? { ...r, state_exceptions: [...(r.state_exceptions || []), newEx] } : r,
      ),
    );
  };

  const updateStateException = (ruleId: string, exId: string, patch: Partial<StateTaxException>) => {
    setRules((prev) =>
      prev.map((r) =>
        r.id === ruleId
          ? {
              ...r,
              state_exceptions: (r.state_exceptions || []).map((ex) => (ex.id === exId ? { ...ex, ...patch } : ex)),
            }
          : r,
      ),
    );
  };

  const removeStateException = (ruleId: string, exId: string) => {
    setRules((prev) =>
      prev.map((r) =>
        r.id === ruleId
          ? { ...r, state_exceptions: (r.state_exceptions || []).filter((ex) => ex.id !== exId) }
          : r,
      ),
    );
  };

  const handleInutilizar = async () => {
    if (!storeId) return;
    setInutBusy(true);
    try {
      await inutilizar(storeId, inutSerie, inutFrom, inutTo || inutFrom, inutReason);
      showSuccess('Faixa de numeração inutilizada.');
      setInutFrom('');
      setInutTo('');
      setInutReason('');
      const updated = await listInutilizadas(storeId);
      setInutList(updated);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setInutBusy(false);
    }
  };

  if (loading || lojaLoading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" />
      </div>
    );
  }

  const tabs: { key: TabKey; label: string; icon: any }[] = [
    { key: 'emissao', label: '1. Emissão & Numeração', icon: Hash },
    { key: 'regras', label: '2. Naturezas & Tributação', icon: Tag },
    { key: 'impressao', label: '3. Impressão & Envio', icon: Printer },
    { key: 'inutilizacao', label: '4. Inutilizações & CC-e', icon: FileText },
  ];

  return (
    <div className="space-y-5">
      <SllPageHeader
        title="Configurações de Notas Fiscais"
        subtitle="Simples para quem quer começar rápido, completo para atender qualquer regime tributário."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/dashboard/modules/gestor/notas-fiscais" className={sllBtnGhost}>
              <ArrowLeft size={15} /> Voltar para Notas
            </Link>
            {canEdit && tab !== 'inutilizacao' && (
              <button type="button" disabled={saving} onClick={() => void handleSave()} className={sllBtnPrimary}>
                {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                Salvar configurações
              </button>
            )}
          </div>
        }
      />

      {/* ==================== CHECKLIST DE PRONTIDÃO FISCAL ==================== */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Link
          to="/dashboard/modules/gestor/config-certificado"
          className={cn(
            'flex items-start gap-3 rounded-2xl border p-3.5 transition hover:shadow-sm',
            readiness.certValid
              ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-800/50 dark:bg-emerald-950/20'
              : 'border-amber-300 bg-amber-50/70 dark:border-amber-700/50 dark:bg-amber-950/20',
          )}
        >
          <ShieldCheck size={20} className={cn('mt-0.5 shrink-0', readiness.certValid ? 'text-emerald-600' : 'text-amber-600')} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-extrabold text-slate-800 dark:text-white">Certificado A1</span>
              <ArrowRight size={13} className="text-slate-400" />
            </div>
            <p className="mt-0.5 truncate text-[11px] text-slate-600 dark:text-slate-300">
              {readiness.certValid
                ? `Válido até ${new Date(cert!.valid_until!).toLocaleDateString('pt-BR', { timeZone: 'UTC' })}`
                : 'Instale seu .pfx para emitir'}
            </p>
          </div>
        </Link>

        <div
          className={cn(
            'flex items-start gap-3 rounded-2xl border p-3.5',
            readiness.companyOk
              ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-800/50 dark:bg-emerald-950/20'
              : 'border-amber-300 bg-amber-50/70 dark:border-amber-700/50 dark:bg-amber-950/20',
          )}
        >
          <FileCheck2 size={20} className={cn('mt-0.5 shrink-0', readiness.companyOk ? 'text-emerald-600' : 'text-amber-600')} />
          <div className="min-w-0 flex-1">
            <span className="text-xs font-extrabold text-slate-800 dark:text-white">CNPJ & Inscrição Estadual</span>
            <p className="mt-0.5 truncate text-[11px] text-slate-600 dark:text-slate-300">
              {readiness.companyOk ? `${cnpj} · IE ${ie}` : 'Preencha CNPJ e IE abaixo'}
            </p>
          </div>
        </div>

        <div
          className={cn(
            'flex items-start gap-3 rounded-2xl border p-3.5',
            environment === 'producao'
              ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-800/50 dark:bg-emerald-950/20'
              : 'border-slate-200 bg-[color:var(--sll-b-bg-0)] dark:border-slate-700',
          )}
        >
          <Sparkles
            size={20}
            className={cn(
              'mt-0.5 shrink-0',
              environment === 'producao' ? 'text-emerald-600' : 'text-[color:var(--sll-b-brand)]',
            )}
          />
          <div className="min-w-0 flex-1">
            <span className="text-xs font-extrabold text-slate-800 dark:text-white">Ambiente SEFAZ</span>
            <p className="mt-0.5 truncate text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              {environment === 'producao' ? 'Produção (Valendo com valor fiscal)' : 'Homologação (Apenas testes)'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setNcmDialogOpen(true)}
          className="flex cursor-pointer items-start gap-3 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-3.5 text-left transition hover:border-[color:var(--sll-b-brand)] hover:shadow-sm"
        >
          <Wand2 size={20} className="mt-0.5 shrink-0 text-[color:var(--sll-b-brand)]" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-extrabold text-slate-800 dark:text-white">NCM por Categoria</span>
              <ArrowRight size={13} className="text-slate-400" />
            </div>
            <p className="mt-0.5 truncate text-[11px] text-slate-500">Aplicar NCM/CEST em lote nos produtos</p>
          </div>
        </button>
      </section>

      {/* ==================== NAVEGAÇÃO POR ABAS ==================== */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-700">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={cn(
                'inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition',
                active
                  ? 'bg-[color:var(--sll-b-brand)] text-white shadow-sm'
                  : 'border border-slate-200 bg-[color:var(--sll-b-bg-0)] text-slate-600 hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)] dark:border-slate-700 dark:text-slate-300',
              )}
            >
              <Icon size={15} />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ==================== ABA 1: EMISSÃO & NUMERAÇÃO ==================== */}
      {tab === 'emissao' && (
        <div className="space-y-4">
          <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-slate-800 dark:text-white">Ambiente e Identificação Fiscal</h2>
                <p className="text-xs text-slate-500">O layout 4.00 da SEFAZ já é gerenciado automaticamente pelo SLL.</p>
              </div>
              {companyUf && (
                <span className="rounded-full bg-[color:var(--sll-b-brand-soft)] px-3 py-1 text-xs font-extrabold text-[color:var(--sll-b-brand)]">
                  SEFAZ {companyUf.toUpperCase()}
                </span>
              )}
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => setEnvironment('homologacao')}
                className={cn(
                  'flex cursor-pointer flex-col items-start rounded-xl border p-4 text-left transition',
                  environment === 'homologacao'
                    ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] ring-1 ring-[color:var(--sll-b-brand)]'
                    : 'border-slate-200 hover:border-[color:var(--sll-b-brand)] dark:border-slate-700',
                )}
              >
                <div className="flex w-full items-center justify-between">
                  <span className="text-sm font-extrabold text-slate-800 dark:text-white">Homologação (ambiente de testes da Receita — notas sem valor fiscal)</span>
                  {environment === 'homologacao' && <CheckCircle2 size={17} className="text-[color:var(--sll-b-brand)]" />}
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Ideal para testar a emissão antes de começar. As notas saem sem valor fiscal e não geram imposto.
                </p>
              </button>

              <button
                type="button"
                disabled={!canEdit}
                onClick={() => setEnvironment('producao')}
                className={cn(
                  'flex cursor-pointer flex-col items-start rounded-xl border p-4 text-left transition',
                  environment === 'producao'
                    ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] ring-1 ring-[color:var(--sll-b-brand)]'
                    : 'border-slate-200 hover:border-[color:var(--sll-b-brand)] dark:border-slate-700',
                )}
              >
                <div className="flex w-full items-center justify-between">
                  <span className="text-sm font-extrabold text-slate-800 dark:text-white">Produção (Valendo)</span>
                  {environment === 'producao' && <CheckCircle2 size={17} className="text-[color:var(--sll-b-brand)]" />}
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Notas reais enviadas para a SEFAZ com validade jurídica e fiscal para seus clientes.
                </p>
              </button>
            </div>

            <div className="grid gap-3 pt-1 sm:grid-cols-2 lg:grid-cols-4">
              <SllField label="CNPJ Emitente *">
                <input
                  className={sllFieldCls}
                  inputMode="numeric"
                  maxLength={18}
                  placeholder="00.000.000/0000-00"
                  value={cnpj}
                  onChange={(e) => setCnpj(fmtCnpjCpf(e.target.value))}
                />
              </SllField>

              <SllField label="Inscrição Estadual (IE) *">
                <input
                  className={sllFieldCls}
                  placeholder="Somente números ou ISENTO"
                  value={ie}
                  onChange={(e) => setIe(e.target.value)}
                />
              </SllField>

              <SllField label="Regime Tributário *">
                <select className={sllFieldCls} value={taxRegime} onChange={(e) => setTaxRegime(e.target.value)}>
                  {TAX_REGIMES.map((r) => (
                    <option key={r.value} value={r.value}>{r.label}</option>
                  ))}
                </select>
              </SllField>

              <SllField label="Modo de Operação">
                <select className={sllFieldCls} value={mode} onChange={(e) => setMode(e.target.value as 'manual' | 'provedor')}>
                  <option value="manual">Manual / Importação XML</option>
                  <option value="provedor">Emissão Direta SEFAZ (Nuvem)</option>
                </select>
              </SllField>
            </div>

            {(companyCnpj || companyIe) && (cnpj !== companyCnpj || ie !== companyIe) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-300">
                <span>Encontramos dados diferentes no cadastro da empresa ({companyCnpj} · IE {companyIe || '-'}).</span>
                <button
                  type="button"
                  onClick={() => { if (companyCnpj) setCnpj(companyCnpj); if (companyIe) setIe(companyIe); }}
                  className="cursor-pointer font-bold text-[color:var(--sll-b-brand)] hover:underline"
                >
                  Puxar dados da Empresa
                </button>
              </div>
            )}
          </section>

          <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]">
                  <Receipt size={18} />
                </span>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-800 dark:text-white">NF-e — Nota Fiscal de Produto (Modelo 55)</h3>
                  <p className="text-xs text-slate-500">Usada para vendas online, envios por transportadora/Correios e B2B.</p>
                </div>
              </div>

              <button
                type="button"
                disabled={syncingNum}
                onClick={() => void handleSyncNextNumber()}
                className={sllBtnGhost + ' !py-1.5 !text-xs'}
              >
                {syncingNum ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                Sincronizar próximo número
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <SllField label="Série NF-e *">
                <input
                  className={sllFieldCls}
                  inputMode="numeric"
                  value={serie}
                  onChange={(e) => setSerie(digits(e.target.value, 3) || '1')}
                />
              </SllField>
              <SllField label="Próximo número a emitir *">
                <input
                  className={sllFieldCls}
                  inputMode="numeric"
                  value={nextNumber}
                  onChange={(e) => setNextNumber(digits(e.target.value, 9) || '1')}
                />
              </SllField>
            </div>
          </section>

          <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]">
                  <QrCode size={18} />
                </span>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-800 dark:text-white">NFC-e — Cupom Fiscal de Balcão / PDV (Modelo 65)</h3>
                  <p className="text-xs text-slate-500">Para vendas presenciais no caixa da loja física com QR Code.</p>
                </div>
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-bold dark:border-slate-700">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
                  checked={nfceEnabled}
                  onChange={(e) => setNfceEnabled(e.target.checked)}
                />
                <span>Ativar emissão de NFC-e no PDV</span>
              </label>
            </div>

            {nfceEnabled && (
              <div className="grid gap-3 pt-1 sm:grid-cols-2 lg:grid-cols-4">
                <SllField label="Série NFC-e *">
                  <input
                    className={sllFieldCls}
                    inputMode="numeric"
                    value={nfceSerie}
                    onChange={(e) => setNfceSerie(digits(e.target.value, 3) || '1')}
                  />
                </SllField>
                <SllField label="Próximo número NFC-e *">
                  <input
                    className={sllFieldCls}
                    inputMode="numeric"
                    value={nfceNextNumber}
                    onChange={(e) => setNfceNextNumber(digits(e.target.value, 9) || '1')}
                  />
                </SllField>
                <SllField label="ID do Token (CSC) *">
                  <input
                    className={sllFieldCls}
                    placeholder="Ex.: 000001"
                    value={nfceCscId}
                    onChange={(e) => setNfceCscId(e.target.value)}
                  />
                </SllField>
                <SllField label="Código CSC (SEFAZ) *">
                  <input
                    className={sllFieldCls + ' font-mono'}
                    placeholder="Ex.: A1B2C3D4-E5F6-..."
                    value={nfceCscToken}
                    onChange={(e) => setNfceCscToken(e.target.value)}
                  />
                </SllField>
              </div>
            )}
          </section>
          {storeId && (
            <NfeHomologAuditCard
              storeId={storeId}
              cnpj={cnpj}
              serie={serie}
              nextNumber={nextNumber}
              cert={cert}
            />
          )}
        </div>
      )}

      {/* ==================== ABA 2: NATUREZAS & TRIBUTAÇÃO COMPLETA ==================== */}
      {tab === 'regras' && (
        <div className="space-y-4">
          <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
            <div>
              <h2 className="text-base font-extrabold text-slate-800 dark:text-white">Tributação Padrão da Loja</h2>
              <p className="text-xs text-slate-500">
                Usada como base quando nenhuma exceção por estado ou NCM de categoria estiver definida.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <SllField label="CFOP Dentro do Estado (UF) *">
                <input
                  className={sllFieldCls + ' font-mono'}
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="5102"
                  value={defaultCfop}
                  onChange={(e) => setDefaultCfop(digits(e.target.value, 4))}
                />
              </SllField>

              <SllField label="CFOP Fora do Estado (Interestadual) *">
                <input
                  className={sllFieldCls + ' font-mono'}
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="6102"
                  value={defaultCfopInter}
                  onChange={(e) => setDefaultCfopInter(digits(e.target.value, 4))}
                />
              </SllField>

              <SllField label="Indicador de Presença Padrão">
                <select className={sllFieldCls} value={presence} onChange={(e) => setPresence(e.target.value)}>
                  {PRESENCE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </SllField>

              <SllField label="Situação Tributária Padrão (CSOSN / CST)" className="sm:col-span-2 lg:col-span-3">
                <select className={sllFieldCls} value={defaultCsosn} onChange={(e) => setDefaultCsosn(e.target.value)}>
                  {CSOSN_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </SllField>
            </div>
          </section>

          <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-800 dark:text-white">Naturezas de Operação (Rápido ou Completo)</h3>
                <p className="text-xs text-slate-500">
                  Configure no modo simples ou abra <strong>"Tributação Completa (UF / IPI / PIS / COFINS)"</strong> em qualquer regra para cobrir 100% dos cenários fiscais.
                </p>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => addRuleFromPreset({
                    name: 'Nova operação fiscal',
                    type: 'saida',
                    cfop_internal: '5102',
                    cfop_interstate: '6102',
                    csosn: '102',
                    consumer_final: true,
                    is_billed: true,
                    is_return: false,
                    active: true,
                  })}
                  className={sllBtnPrimary + ' !py-2 !text-xs'}
                >
                  <Plus size={14} /> Adicionar operação
                </button>
              )}
            </div>

            {canEdit && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/40">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Modelos prontos:</span>
                {OPERATION_PRESETS.map((p) => (
                  <button
                    key={p.name}
                    type="button"
                    onClick={() => addRuleFromPreset(p)}
                    className="cursor-pointer rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    + {p.name}
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-3">
              {rules.map((rule) => {
                const isExpanded = expandedRuleId === rule.id;
                const ufCount = (rule.state_exceptions || []).length;
                return (
                  <div
                    key={rule.id}
                    className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-700 dark:bg-slate-800/30"
                  >
                    {/* Linha Principal (Visão Rápida) */}
                    <div className="grid items-end gap-3 sm:grid-cols-12">
                      <div className="sm:col-span-4">
                        <SllField label="Descrição na nota">
                          <input
                            className={sllFieldCls}
                            value={rule.name}
                            onChange={(e) => updateRule(rule.id, { name: e.target.value })}
                          />
                        </SllField>
                      </div>

                      <div className="sm:col-span-2">
                        <SllField label="Tipo">
                          <select
                            className={sllFieldCls}
                            value={rule.type}
                            onChange={(e) => updateRule(rule.id, {
                              type: e.target.value as 'saida' | 'entrada',
                              is_return: e.target.value === 'entrada',
                            })}
                          >
                            <option value="saida">Saída</option>
                            <option value="entrada">Entrada</option>
                          </select>
                        </SllField>
                      </div>

                      <div className="sm:col-span-2">
                        <SllField label="CFOP Interno">
                          <input
                            className={sllFieldCls + ' font-mono'}
                            maxLength={4}
                            value={rule.cfop_internal}
                            onChange={(e) => updateRule(rule.id, { cfop_internal: digits(e.target.value, 4) })}
                          />
                        </SllField>
                      </div>

                      <div className="sm:col-span-2">
                        <SllField label="CFOP Fora UF">
                          <input
                            className={sllFieldCls + ' font-mono'}
                            maxLength={4}
                            value={rule.cfop_interstate}
                            onChange={(e) => updateRule(rule.id, { cfop_interstate: digits(e.target.value, 4) })}
                          />
                        </SllField>
                      </div>

                      <div className="sm:col-span-2">
                        <SllField label="CSOSN / CST">
                          <div className="flex items-center gap-1.5">
                            <input
                              className={sllFieldCls + ' font-mono text-center'}
                              maxLength={3}
                              value={rule.csosn}
                              onChange={(e) => updateRule(rule.id, { csosn: digits(e.target.value, 3) })}
                            />
                            {canEdit && (
                              <button
                                type="button"
                                title="Remover operação"
                                onClick={() => removeRule(rule.id)}
                                className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                              >
                                <Trash2 size={15} />
                              </button>
                            )}
                          </div>
                        </SllField>
                      </div>
                    </div>

                    {/* Barra de Flags Rápidas + Botão Gaveta Completa */}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 pt-2.5 text-xs dark:border-slate-700/70">
                      <div className="flex flex-wrap items-center gap-4">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300">
                          <input
                            type="checkbox"
                            className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
                            checked={rule.consumer_final ?? true}
                            onChange={(e) => updateRule(rule.id, { consumer_final: e.target.checked })}
                          />
                          <span>Consumidor final</span>
                        </label>

                        <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300">
                          <input
                            type="checkbox"
                            className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
                            checked={rule.is_billed ?? true}
                            onChange={(e) => updateRule(rule.id, { is_billed: e.target.checked })}
                          />
                          <span>Faturada</span>
                        </label>

                        <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300">
                          <input
                            type="checkbox"
                            className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
                            checked={rule.is_return ?? false}
                            onChange={(e) => updateRule(rule.id, { is_return: e.target.checked })}
                          />
                          <span>Devolução</span>
                        </label>
                      </div>

                      <button
                        type="button"
                        onClick={() => setExpandedRuleId(isExpanded ? null : rule.id)}
                        className={cn(
                          'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition',
                          isExpanded
                            ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200',
                        )}
                      >
                        <SlidersHorizontal size={13} />
                        Tributação Completa (UF / IPI / PIS / COFINS)
                        {ufCount > 0 && (
                          <span className="rounded-full bg-[color:var(--sll-b-brand)] px-1.5 py-0.2 text-[10px] text-white">
                            {ufCount} UF
                          </span>
                        )}
                        {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      </button>
                    </div>

                    {/* ==================== GAVETA AVANÇADA (100% COBERTURA FISCAL) ==================== */}
                    {isExpanded && (
                      <div className="space-y-4 rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-bg-0)] p-4">
                        <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2.5 dark:border-slate-700">
                          {[
                            { id: 'icms_uf' as AdvSubTab, label: 'ICMS & Exceções por UF / ST' },
                            { id: 'ipi' as AdvSubTab, label: 'IPI' },
                            { id: 'pis_cofins' as AdvSubTab, label: 'PIS & COFINS' },
                            { id: 'outros' as AdvSubTab, label: 'Série, Presença, Exportação & ISS' },
                          ].map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => setAdvSubTab(st.id)}
                              className={cn(
                                'cursor-pointer rounded-lg px-3 py-1.5 text-xs font-bold transition',
                                advSubTab === st.id
                                  ? 'bg-[color:var(--sll-b-brand)] text-white'
                                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300',
                              )}
                            >
                              {st.label}
                            </button>
                          ))}
                        </div>

                        {advSubTab === 'icms_uf' && (
                          <div className="space-y-4">
                            <div className="grid gap-3 sm:grid-cols-2">
                              <SllField label="Alíquota ICMS Próprio (%) — Regime Normal">
                                <input
                                  className={sllFieldCls + ' font-mono'}
                                  placeholder="Ex.: 18.00"
                                  value={rule.icms_rate || ''}
                                  onChange={(e) => updateRule(rule.id, { icms_rate: e.target.value })}
                                />
                              </SllField>
                              <SllField label="% Crédito ICMS (Simples Nacional CSOSN 101)">
                                <input
                                  className={sllFieldCls + ' font-mono'}
                                  placeholder="Ex.: 2.80"
                                  value={rule.icms_credit_rate || ''}
                                  onChange={(e) => updateRule(rule.id, { icms_credit_rate: e.target.value })}
                                />
                              </SllField>
                            </div>

                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <p className="text-xs font-extrabold text-slate-800 dark:text-white">
                                    Regras Específicas por Estado (UF) ou Substituição Tributária (ST)
                                  </p>
                                  <p className="text-[11px] text-slate-500">
                                    Opcional: adicione apenas se algum estado tiver MVA/ST, FCP ou CFOP diferente do padrão acima.
                                  </p>
                                </div>
                                {canEdit && (
                                  <button
                                    type="button"
                                    onClick={() => addStateException(rule.id)}
                                    className={sllBtnGhost + ' !py-1.5 !text-xs'}
                                  >
                                    <Plus size={13} /> Adicionar regra por UF
                                  </button>
                                )}
                              </div>

                              {(rule.state_exceptions || []).length === 0 ? (
                                <p className="rounded-lg border border-dashed border-slate-200 py-3 text-center text-xs text-slate-400 dark:border-slate-700">
                                  Nenhuma exceção estadual cadastrada. Usando CFOP {rule.cfop_internal} (interno) e {rule.cfop_interstate} (fora UF).
                                </p>
                              ) : (
                                <div className="space-y-2">
                                  {(rule.state_exceptions || []).map((ex) => (
                                    <div
                                      key={ex.id}
                                      className="grid items-end gap-2 rounded-lg border border-slate-200 bg-slate-50/60 p-2.5 dark:border-slate-700 dark:bg-slate-800/40 sm:grid-cols-12"
                                    >
                                      <div className="sm:col-span-3">
                                        <SllField label="Destino(s) UF">
                                          <input
                                            className={sllFieldCls + ' !h-8 !text-xs uppercase'}
                                            placeholder="SP, RJ, MG"
                                            value={ex.ufs}
                                            onChange={(e) => updateStateException(rule.id, ex.id, { ufs: e.target.value.toUpperCase() })}
                                          />
                                        </SllField>
                                      </div>
                                      <div className="sm:col-span-2">
                                        <SllField label="CFOP">
                                          <input
                                            className={sllFieldCls + ' !h-8 font-mono !text-xs'}
                                            maxLength={4}
                                            value={ex.cfop}
                                            onChange={(e) => updateStateException(rule.id, ex.id, { cfop: digits(e.target.value, 4) })}
                                          />
                                        </SllField>
                                      </div>
                                      <div className="sm:col-span-2">
                                        <SllField label="CSOSN/CST">
                                          <input
                                            className={sllFieldCls + ' !h-8 font-mono !text-xs'}
                                            maxLength={3}
                                            value={ex.csosn_cst}
                                            onChange={(e) => updateStateException(rule.id, ex.id, { csosn_cst: digits(e.target.value, 3) })}
                                          />
                                        </SllField>
                                      </div>
                                      <div className="sm:col-span-1">
                                        <SllField label="ICMS%">
                                          <input
                                            className={sllFieldCls + ' !h-8 font-mono !text-xs'}
                                            value={ex.icms_rate}
                                            onChange={(e) => updateStateException(rule.id, ex.id, { icms_rate: e.target.value })}
                                          />
                                        </SllField>
                                      </div>
                                      <div className="sm:col-span-2">
                                        <SllField label="MVA ST%">
                                          <input
                                            className={sllFieldCls + ' !h-8 font-mono !text-xs'}
                                            value={ex.mva_st || ''}
                                            onChange={(e) => updateStateException(rule.id, ex.id, { mva_st: e.target.value })}
                                          />
                                        </SllField>
                                      </div>
                                      <div className="flex items-center gap-1 sm:col-span-2">
                                        <SllField label="FCP%" className="flex-1">
                                          <input
                                            className={sllFieldCls + ' !h-8 font-mono !text-xs'}
                                            value={ex.fcp_rate || ''}
                                            onChange={(e) => updateStateException(rule.id, ex.id, { fcp_rate: e.target.value })}
                                          />
                                        </SllField>
                                        <button
                                          type="button"
                                          onClick={() => removeStateException(rule.id, ex.id)}
                                          className="mt-5 inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                        >
                                          <Trash2 size={14} />
                                        </button>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        {advSubTab === 'ipi' && (
                          <div className="grid gap-3 sm:grid-cols-3">
                            <SllField label="CST IPI">
                              <select
                                className={sllFieldCls}
                                value={rule.ipi_cst || '53'}
                                onChange={(e) => updateRule(rule.id, { ipi_cst: e.target.value })}
                              >
                                <option value="53">53 — Saída não-tributada (Padrão varejo)</option>
                                <option value="50">50 — Saída tributada</option>
                                <option value="51">51 — Saída tributada com alíquota zero</option>
                                <option value="52">52 — Saída isenta</option>
                                <option value="55">55 — Saída com suspensão (Exportação)</option>
                                <option value="99">99 — Outras saídas</option>
                                <option value="49">49 — Outras entradas (Devolução)</option>
                              </select>
                            </SllField>
                            <SllField label="Alíquota IPI (%)">
                              <input
                                className={sllFieldCls + ' font-mono'}
                                placeholder="0.00"
                                value={rule.ipi_rate || ''}
                                onChange={(e) => updateRule(rule.id, { ipi_rate: e.target.value })}
                              />
                            </SllField>
                            <SllField label="Código Enquadramento Legal">
                              <input
                                className={sllFieldCls + ' font-mono'}
                                placeholder="999"
                                maxLength={3}
                                value={rule.ipi_enquadramento || '999'}
                                onChange={(e) => updateRule(rule.id, { ipi_enquadramento: digits(e.target.value, 3) })}
                              />
                            </SllField>
                          </div>
                        )}

                        {advSubTab === 'pis_cofins' && (
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                            <SllField label="CST PIS">
                              <select
                                className={sllFieldCls}
                                value={rule.pis_cst || '49'}
                                onChange={(e) => updateRule(rule.id, { pis_cst: e.target.value })}
                              >
                                <option value="49">49 — Outras Operações (Simples)</option>
                                <option value="01">01 — Tributável (Presumido/Real)</option>
                                <option value="06">06 — Alíquota Zero</option>
                                <option value="07">07 — Isenta da Contribuição</option>
                                <option value="08">08 — Sem Incidência</option>
                                <option value="99">99 — Outras Operações</option>
                              </select>
                            </SllField>
                            <SllField label="Alíquota PIS (%)">
                              <input
                                className={sllFieldCls + ' font-mono'}
                                placeholder="0.65"
                                value={rule.pis_rate || ''}
                                onChange={(e) => updateRule(rule.id, { pis_rate: e.target.value })}
                              />
                            </SllField>
                            <SllField label="CST COFINS">
                              <select
                                className={sllFieldCls}
                                value={rule.cofins_cst || '49'}
                                onChange={(e) => updateRule(rule.id, { cofins_cst: e.target.value })}
                              >
                                <option value="49">49 — Outras Operações (Simples)</option>
                                <option value="01">01 — Tributável (Presumido/Real)</option>
                                <option value="06">06 — Alíquota Zero</option>
                                <option value="07">07 — Isenta da Contribuição</option>
                                <option value="08">08 — Sem Incidência</option>
                                <option value="99">99 — Outras Operações</option>
                              </select>
                            </SllField>
                            <SllField label="Alíquota COFINS (%)">
                              <input
                                className={sllFieldCls + ' font-mono'}
                                placeholder="3.00"
                                value={rule.cofins_rate || ''}
                                onChange={(e) => updateRule(rule.id, { cofins_rate: e.target.value })}
                              />
                            </SllField>
                          </div>
                        )}

                        {advSubTab === 'outros' && (
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                            <SllField label="Série específica (opcional)">
                              <input
                                className={sllFieldCls + ' font-mono'}
                                placeholder="Usa padrão"
                                maxLength={3}
                                value={rule.serie_override || ''}
                                onChange={(e) => updateRule(rule.id, { serie_override: digits(e.target.value, 3) })}
                              />
                            </SllField>
                            <SllField label="Indicador de Presença específico">
                              <select
                                className={sllFieldCls}
                                value={rule.presence_override || ''}
                                onChange={(e) => updateRule(rule.id, { presence_override: e.target.value })}
                              >
                                <option value="">Usar padrão da loja</option>
                                {PRESENCE_OPTIONS.map((o) => (
                                  <option key={o.value} value={o.value}>{o.label}</option>
                                ))}
                              </select>
                            </SllField>
                            <SllField label="CFOP Exterior (Exportação)">
                              <input
                                className={sllFieldCls + ' font-mono'}
                                placeholder="7102"
                                maxLength={4}
                                value={rule.cfop_export || ''}
                                onChange={(e) => updateRule(rule.id, { cfop_export: digits(e.target.value, 4) })}
                              />
                            </SllField>
                            <SllField label="Alíquota ISSQN (%) — Serviços">
                              <input
                                className={sllFieldCls + ' font-mono'}
                                placeholder="0.00"
                                value={rule.issqn_rate || ''}
                                onChange={(e) => updateRule(rule.id, { issqn_rate: e.target.value })}
                              />
                            </SllField>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="grid gap-4 md:grid-cols-2">
            <div className="space-y-3 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
              <div>
                <h3 className="text-sm font-extrabold text-slate-800 dark:text-white">Informações Complementares (Comercial / Pedido)</h3>
                <p className="text-xs text-slate-500">Aparece no campo de dados adicionais da DANFE para o cliente.</p>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {COMPLEMENTARY_VARS.map((v) => (
                  <button
                    key={v.tag}
                    type="button"
                    onClick={() => setCompInfo((prev) => `${prev ? prev + ' ' : ''}${v.label}: ${v.tag}`)}
                    className="cursor-pointer rounded-lg border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] px-2.5 py-1 text-xs font-bold text-[color:var(--sll-b-brand)] transition hover:opacity-80"
                  >
                    + {v.label}
                  </button>
                ))}
              </div>

              <textarea
                rows={3}
                className={sllFieldCls}
                placeholder="Ex.: Pedido: {numero_pedido} · Canal: {canal_venda}"
                value={compInfo}
                onChange={(e) => setCompInfo(e.target.value)}
              />
            </div>

            <div className="space-y-3 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
              <div>
                <h3 className="text-sm font-extrabold text-slate-800 dark:text-white">Informações Adicionais de Interesse do Fisco</h3>
                <p className="text-xs text-slate-500">Texto legal exigido pela contabilidade (ex: enquadramento Simples Nacional).</p>
              </div>

              <button
                type="button"
                onClick={() => setFiscoInfo('DOCUMENTO EMITIDO POR ME OU EPP OPTANTE PELO SIMPLES NACIONAL. NÃO GERA DIREITO A CRÉDITO FISCAL DE IPI.')}
                className="cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:border-[color:var(--sll-b-brand)] hover:text-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                + Inserir texto padrão Simples Nacional
              </button>

              <textarea
                rows={3}
                className={sllFieldCls}
                placeholder="Ex.: Documento emitido por ME ou EPP optante pelo Simples Nacional..."
                value={fiscoInfo}
                onChange={(e) => setFiscoInfo(e.target.value)}
              />
            </div>
          </section>
        </div>
      )}

      {/* ==================== ABA 3: IMPRESSÃO & ENVIO ==================== */}
      {tab === 'impressao' && (
        <div className="grid gap-4 md:grid-cols-2">
          <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
            <div className="flex items-center gap-2.5">
              <Printer size={18} className="text-[color:var(--sll-b-brand)]" />
              <div>
                <h2 className="text-sm font-extrabold text-slate-800 dark:text-white">Formato de Impressão (DANFE)</h2>
                <p className="text-xs text-slate-500">Escolha como o PDF da nota será gerado para expedição e balcão.</p>
              </div>
            </div>

            <SllField label="Layout padrão NF-e (Pedidos / E-commerce)">
              <select className={sllFieldCls} value={printFormat} onChange={(e) => setPrintFormat(e.target.value as 'a4' | 'a4_simplificado')}>
                <option value="a4">DANFE Retrato A4 Completo (Padrão)</option>
                <option value="a4_simplificado">DANFE Simplificado (Etiqueta / Colar na caixa)</option>
              </select>
            </SllField>

            <SllField label="Bobina Térmica PDV / Etiqueta (NFC-e)">
              <select className={sllFieldCls} value={pdvPrintFormat} onChange={(e) => setPdvPrintFormat(e.target.value as any)}>
                <option value="80mm">Bobina Térmica 80mm (Padrão Elgin / Bematech / Epson)</option>
                <option value="58mm">Bobina Térmica 58mm (Mini impressora compacta)</option>
                <option value="76mm">Bobina Térmica 76mm (Matricial / Híbrida)</option>
                <option value="100x150mm">Etiqueta Térmica 100 × 150mm (DANFE Simplificado)</option>
                <option value="custom">Largura personalizada (mm)...</option>
              </select>
            </SllField>

            {pdvPrintFormat === 'custom' && (
              <SllField label="Largura personalizada da bobina (em milímetros)">
                <input
                  className={sllFieldCls}
                  inputMode="numeric"
                  placeholder="Ex.: 72"
                  value={pdvCustomMm}
                  onChange={(e) => setPdvCustomMm(digits(e.target.value, 3))}
                />
              </SllField>
            )}

            <div className="space-y-2 pt-1">
              <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
                  checked={showLogo}
                  onChange={(e) => setShowLogo(e.target.checked)}
                />
                <span>Exibir logotipo da loja no cabeçalho da DANFE</span>
              </label>

              <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
                  checked={showSku}
                  onChange={(e) => setShowSku(e.target.checked)}
                />
                <span>Imprimir código SKU junto com a descrição do produto</span>
              </label>
            </div>
          </section>

          <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
            <div className="flex items-center gap-2.5">
              <Mail size={18} className="text-[color:var(--sll-b-brand)]" />
              <div>
                <h2 className="text-sm font-extrabold text-slate-800 dark:text-white">Automação & Envio ao Cliente</h2>
                <p className="text-xs text-slate-500">Evite trabalho manual após cada venda aprovada.</p>
              </div>
            </div>

            <div className="space-y-3">
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[color:var(--sll-b-brand)]"
                  checked={autoEmail}
                  onChange={(e) => setAutoEmail(e.target.checked)}
                />
                <div>
                  <p className="text-xs font-bold text-slate-800 dark:text-white">Enviar XML e DANFE por e-mail automaticamente</p>
                  <p className="text-[11px] text-slate-500">Dispara assim que a SEFAZ autorizar a nota fiscal.</p>
                </div>
              </label>

              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[color:var(--sll-b-brand)]"
                  checked={autoWhatsapp}
                  onChange={(e) => setAutoWhatsapp(e.target.checked)}
                />
                <div>
                  <p className="text-xs font-bold text-slate-800 dark:text-white">Enviar link da DANFE no WhatsApp do cliente</p>
                  <p className="text-[11px] text-slate-500">Requer integração de WhatsApp ativa na loja.</p>
                </div>
              </label>

              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[color:var(--sll-b-brand)]"
                  checked={autoEmitPaid}
                  onChange={(e) => setAutoEmitPaid(e.target.checked)}
                />
                <div>
                  <p className="text-xs font-bold text-slate-800 dark:text-white">Gerar rascunho/emissão automática ao aprovar pagamento</p>
                  <p className="text-[11px] text-slate-500">Prepara a nota automaticamente quando o pedido entrar como Pago.</p>
                </div>
              </label>
            </div>
          </section>
        </div>
      )}

      {/* ==================== ABA 4: INUTILIZAÇÕES & CARTAS DE CORREÇÃO ==================== */}
      {tab === 'inutilizacao' && (
        <div className="space-y-4">
          <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-900 dark:border-amber-800/50 dark:bg-amber-950/20 dark:text-amber-200">
              <AlertTriangle size={17} className="mt-0.5 shrink-0 text-amber-600" />
              <div>
                <p className="font-bold">Inutilizar faixa de numeração</p>
                <p className="mt-0.5">
                  Use apenas quando houver salto na sequência de notas (ex.: pulou do nº 104 para o 106) e o número intermediário nunca foi utilizado.
                </p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <SllField label="Série *">
                <input className={sllFieldCls} inputMode="numeric" value={inutSerie} onChange={(e) => setInutSerie(digits(e.target.value, 3) || '1')} />
              </SllField>
              <SllField label="Número inicial *">
                <input className={sllFieldCls} inputMode="numeric" value={inutFrom} onChange={(e) => setInutFrom(digits(e.target.value, 9))} />
              </SllField>
              <SllField label="Número final (opcional)">
                <input className={sllFieldCls} inputMode="numeric" placeholder="Igual ao inicial" value={inutTo} onChange={(e) => setInutTo(digits(e.target.value, 9))} />
              </SllField>
            </div>

            <SllField label={`Justificativa para a SEFAZ (mínimo ${NF_MIN_REASON} caracteres) *`}>
              <textarea rows={2} className={sllFieldCls} placeholder="Ex.: Salto de numeração ocorrido durante migração de sistema emissor." value={inutReason} onChange={(e) => setInutReason(e.target.value)} />
            </SllField>

            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-500">{inutReason.trim().length}/{NF_MIN_REASON} caracteres</span>
              {canEdit && (
                <button
                  type="button"
                  disabled={inutBusy || !inutFrom || Boolean(validateReason(inutReason))}
                  onClick={() => void handleInutilizar()}
                  className={sllBtnPrimary}
                >
                  {inutBusy ? <Loader2 size={15} className="animate-spin" /> : <FileText size={15} />}
                  Registrar inutilização
                </button>
              )}
            </div>
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-extrabold text-slate-800 dark:text-white">
                <FileText size={16} className="text-[color:var(--sll-b-brand)]" />
                Histórico de Faixas Inutilizadas
              </h3>
              {inutList.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">Nenhuma numeração inutilizada até o momento.</p>
              ) : (
                <div className="space-y-2">
                  {inutList.map((item) => (
                    <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs dark:border-slate-700">
                      <div>
                        <span className="font-bold text-slate-800 dark:text-white">
                          Série {item.serie} · {item.number_from === item.number_to ? `Nº ${item.number_from}` : `Nº ${item.number_from} até ${item.number_to}`}
                        </span>
                        <p className="mt-0.5 text-slate-500">{item.reason}</p>
                      </div>
                      <span className="text-slate-400">{fmtDateTime(item.created_at)}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-800 dark:text-white">
                  <FileEdit size={16} className="text-[color:var(--sll-b-brand)]" />
                  Cartas de Correção (CC-e — corrige pequenos dados da nota sem cancelar)
                </h3>
                <Link to="/dashboard/modules/gestor/notas-fiscais" className="text-xs font-bold text-[color:var(--sll-b-brand)] hover:underline">
                  Ir para Notas Fiscais →
                </Link>
              </div>
              {cceList.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">Nenhuma carta de correção registrada ainda.</p>
              ) : (
                <div className="space-y-2">
                  {cceList.map((c) => (
                    <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs dark:border-slate-700">
                      <div>
                        <span className="font-bold text-slate-800 dark:text-white">
                          NF {c.nota ? `${c.nota.number} / s${c.nota.serie}` : '-'} {c.nota?.recipient_name ? `· ${c.nota.recipient_name}` : ''}
                        </span>
                        <p className="mt-0.5 text-slate-500">{c.message || '-'}</p>
                      </div>
                      <span className="text-slate-400">{fmtDateTime(c.created_at)}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {ncmDialogOpen && storeId && (
        <FiscalRulesDialog
          storeId={storeId}
          canEdit={canEdit}
          onChanged={() => undefined}
          onClose={() => setNcmDialogOpen(false)}
        />
      )}
    </div>
  );
}



