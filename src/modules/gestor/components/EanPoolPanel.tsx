import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Barcode, CheckCircle2, ExternalLink, Loader2, ShieldAlert, Sparkles, Trash2, Upload, Wand2,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { showError, showSuccess } from '@/utils/toast';
import { getCompany } from '../services/empresa';
import { fmtCnpjCpf } from '../services/fornecedoresLookup';
import {
  applyEansToProducts,
  buildInternalEan13,
  clearAvailableEans,
  generateInternalEans,
  getEanPoolStats,
  importEanFile,
  setEanAutoFill,
  type EanPoolStats,
} from '../services/eanPoolService';

const PARTNER_EAN_URL =
  'https://www.gs1br.org/codigos-e-padroes/como-obter-codigo-de-barras?utm_source=sllhub&utm_medium=gestor&utm_campaign=aba_gtin_ean';

type Props = {
  storeId: string;
  canEdit: boolean;
  onCountChange?: (available: number) => void;
};

export default function EanPoolPanel({ storeId, canEdit, onCountChange }: Props) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [stats, setStats] = useState<EanPoolStats>({
    total: 0, used: 0, available: 0, autoFill: true, nextSeq: 7000, missingProducts: 0,
  });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'upload' | 'generate' | 'apply' | 'clear' | null>(null);

  const [fillModalOpen, setFillModalOpen] = useState(false);
  const [fillMode, setFillMode] = useState<'missing' | 'replace'>('missing');
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [notice, setNotice] = useState<{ title: string; message: string } | null>(null);

  const [doc, setDoc] = useState('');
  const [genQty, setGenQty] = useState(50);
  const [lastGenerated, setLastGenerated] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [s, company] = await Promise.all([
        getEanPoolStats(storeId),
        getCompany(storeId).catch(() => null),
      ]);
      setStats(s);
      onCountChange?.(s.available);
      const foundDoc = company?.company?.cnpj ? fmtCnpjCpf(company.company.cnpj) : '';
      setDoc(foundDoc);
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao carregar GTIN/EAN.');
    } finally {
      setLoading(false);
    }
  }, [storeId, onCountChange]);

  useEffect(() => {
    void load();
  }, [load]);

  const previewCode = useMemo(() => buildInternalEan13(doc, stats.nextSeq), [doc, stats.nextSeq]);

  const handleToggleAuto = async () => {
    const next = !stats.autoFill;
    setStats((p) => ({ ...p, autoFill: next }));
    try {
      await setEanAutoFill(storeId, next);
      showSuccess(next ? 'Preenchimento automático ativado.' : 'Preenchimento automático desativado.');
    } catch (e) {
      setStats((p) => ({ ...p, autoFill: !next }));
      showError(e instanceof Error ? e.message : 'Erro ao salvar configuração.');
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy('upload');
    try {
      const res = await importEanFile(storeId, file);
      setNotice({
        title: 'IMPORTAÇÃO CONCLUÍDA',
        message:
          `${res.inserted.toLocaleString('pt-BR')} código(s) novo(s) guardado(s)` +
          (res.alreadyUsedInCatalog > 0 ? `, ${res.alreadyUsedInCatalog.toLocaleString('pt-BR')} já em uso nos produtos` : '') +
          (res.duplicatesOrExisting > 0 ? `, ${res.duplicatesOrExisting.toLocaleString('pt-BR')} repetido(s) ignorado(s)` : '') +
          (res.invalid > 0 ? `, ${res.invalid.toLocaleString('pt-BR')} inválido(s)` : '') +
          '.',
      });
      await load();
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao importar planilha.');
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleGenerate = async () => {
    const cleanDoc = doc.replace(/\D/g, '');
    if (cleanDoc.length < 5) {
      showError('Cadastre o CNPJ da loja em Configurações → Empresa para gerar os códigos.');
      return;
    }
    const qty = Math.max(1, Math.min(2000, Number(genQty) || 1));
    setBusy('generate');
    try {
      const codes = await generateInternalEans(storeId, cleanDoc, qty);
      setLastGenerated(codes.slice(0, 4));
      setNotice({ title: "CÓDIGOS GERADOS", message: `${codes.length.toLocaleString("pt-BR")} código(s) gerado(s) e guardado(s) com sucesso.` });
      await load();
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao gerar códigos.');
    } finally {
      setBusy(null);
    }
  };

  const openFillModal = () => {
    if (stats.available === 0) {
      showError('Você não tem códigos livres. Suba uma lista ou gere códigos abaixo primeiro.');
      return;
    }
    setFillMode('missing');
    setFillModalOpen(true);
  };

  const handleConfirmFill = async () => {
    setBusy('apply');
    try {
      const res = await applyEansToProducts(storeId, fillMode);
      const nextStats = await getEanPoolStats(storeId);
      setStats(nextStats);
      onCountChange?.(nextStats.available);
      setFillModalOpen(false);

      if (res.updated === 0 && res.skippedNoPool === 0) {
        setNotice({
          title: 'TUDO CERTO',
          message: 'Todos os seus produtos já têm código de barras preenchido.',
        });
      } else {
        setNotice({
          title: 'PREENCHIMENTO CONCLUÍDO',
          message:
            `Pronto: ${res.updated.toLocaleString('pt-BR')} produto(s) preenchido(s), ${nextStats.available.toLocaleString('pt-BR')} código(s) livre(s).` +
            (res.skippedNoPool > 0 ? ` Faltaram códigos para ${res.skippedNoPool.toLocaleString('pt-BR')} produto(s).` : ''),
        });
      }
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao preencher produtos.');
    } finally {
      setBusy(null);
    }
  };

  const handleClearAvailable = () => {
    setClearModalOpen(true);
  };

  const confirmClearAvailable = async () => {
    setBusy('clear');
    try {
      await clearAvailableEans(storeId);
      setClearModalOpen(false);
      await load();
      setNotice({
        title: 'CÓDIGOS REMOVIDOS',
        message: 'Todos os códigos livres (ainda não usados em produtos) foram removidos.',
      });
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao limpar códigos.');
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Topo: 1 frase + 3 números grandes */}
      <div className="space-y-3">
        <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
          Códigos de barras dos seus produtos
        </p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#1a1f2c]">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Livres</p>
              {stats.available > 0 && stats.available < 50 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                  <AlertTriangle size={12} /> Poucos
                </span>
              )}
            </div>
            <p className="mt-1 text-3xl font-extrabold text-[color:var(--sll-b-brand)]">
              {stats.available.toLocaleString('pt-BR')}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#1a1f2c]">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Usados</p>
            <p className="mt-1 text-3xl font-extrabold text-slate-800 dark:text-white">
              {stats.used.toLocaleString('pt-BR')}
            </p>
          </div>

          <div
            className={`rounded-2xl border p-5 ${
              stats.missingProducts > 0
                ? 'border-amber-200 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/20'
                : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-[#1a1f2c]'
            }`}
          >
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Sem código</p>
            <p
              className={`mt-1 text-3xl font-extrabold ${
                stats.missingProducts > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {stats.missingProducts.toLocaleString('pt-BR')}
            </p>
          </div>
        </div>
      </div>

      {/* Card principal (destaque azul): ação do dia a dia */}
      <div className="rounded-2xl border-2 border-[color:var(--sll-b-brand)]/30 bg-sky-50/60 p-6 dark:border-sky-800/60 dark:bg-sky-950/20">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[color:var(--sll-b-brand)] text-white">
              <Sparkles size={20} />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Preencher produtos sem código
              </h3>
              <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">
                Coloque seus códigos livres nos produtos com um clique.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={/* bloco-d-gtin-zero-guard */ (!canEdit || busy !== null || stats.available === 0) || (stats?.missingProducts ?? 0) <= 0}
            onClick={openFillModal}
            className={sllBtnPrimary + ' shrink-0 !px-5 !py-3 text-sm'}
          >
            <CheckCircle2 size={16} /> Preencher produtos sem código
          </button>
        </div>

        <div className="mt-5 flex items-center justify-between gap-4 border-t border-sky-200/70 pt-4 dark:border-sky-900/50">
          <div>
            <p className="text-sm font-bold text-slate-800 dark:text-white">
              Preencher sozinho ao cadastrar produto novo
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Puxa o próximo código livre sem repetir e dá baixa ao salvar. Criar um novo produto com preenchimento automático consome 1 código da reserva.
            </p>
          </div>
          <button
            type="button"
            disabled={!canEdit}
            onClick={() => void handleToggleAuto()}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
              stats.autoFill ? 'bg-[color:var(--sll-b-brand)]' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                stats.autoFill ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Duas colunas: [Subir lista comprada] | [Gerar aqui] */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Coluna 1: Subir lista comprada */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#1a1f2c]">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <Barcode size={20} />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Subir lista comprada</h3>
              <p className="mt-0.5 text-sm text-slate-500">
                Envie sua planilha (.xlsx, .csv ou .txt) — validamos e filtramos repetidos na hora.
              </p>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv,.txt"
              className="hidden"
              onChange={(e) => void handleFile(e.target.files?.[0])}
            />
            {canEdit && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => fileRef.current?.click()}
                className={sllBtnPrimary + ' flex-1 justify-center !py-2.5'}
              >
                {busy === 'upload' ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
                {busy === 'upload' ? 'Importando...' : 'Subir lista comprada'}
              </button>
            )}
            {canEdit && stats.available > 0 && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={handleClearAvailable}
                className={sllBtnGhost + ' !py-2.5'}
                title="Remover códigos ainda livres"
              >
                <Trash2 size={15} /> Limpar livres
              </button>
            )}
          </div>
        </div>

        {/* Coluna 2: Gerar aqui */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#1a1f2c]">
          <div className="space-y-3">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/40">
                <Wand2 size={20} />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Gerar aqui</h3>
                <p className="mt-0.5 text-sm text-slate-500">
                  Cria códigos EAN-13 sequenciais da sua loja, sem nunca repetir.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 rounded-xl bg-amber-50/80 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              <ShieldAlert size={14} className="shrink-0 text-amber-600" />
              <span>Válidos para leitor, mas não são GS1 (marketplaces podem recusar).</span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  CNPJ da loja
                </label>
                <input
                  type="text"
                  value={doc}
                  readOnly
                  disabled
                  placeholder="Não cadastrado"
                  className={sllFieldCls + ' cursor-not-allowed bg-slate-50 text-slate-600 dark:bg-slate-800/60 dark:text-slate-400'}
                />
                {!doc && (
                  <p className="mt-1 text-[11px] text-amber-600">
                    Cadastre em{' '}
                    <Link to="/dashboard/modules/gestor/empresa" className="font-semibold underline">
                      Empresa
                    </Link>
                    .
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Quantidade
                </label>
                <input
                  type="number"
                  min={1}
                  max={2000}
                  value={genQty}
                  onChange={(e) => setGenQty(Number(e.target.value))}
                  className={sllFieldCls}
                />
              </div>
            </div>

            {previewCode && (
              <p className="text-xs text-slate-500">
                Próximo: <code className="font-mono font-bold text-slate-700 dark:text-slate-200">{previewCode}</code>
              </p>
            )}

            {lastGenerated.length > 0 && (
              <p className="truncate text-xs text-slate-400">
                Últimos: <span className="font-mono">{lastGenerated.join(', ')}</span>
              </p>
            )}
          </div>

          <div className="mt-4">
            <button
              type="button"
              disabled={!canEdit || busy !== null || !previewCode}
              onClick={() => void handleGenerate()}
              className={sllBtnPrimary + ' w-full justify-center !py-2.5'}
            >
              {busy === 'generate' ? <Loader2 size={15} className="animate-spin" /> : <Wand2 size={15} />}
              {busy === 'generate' ? 'Gerando...' : 'Gerar códigos'}
            </button>
          </div>
        </div>
      </div>

      {/* Rodapé discreto: Comprar oficial GS1 */}
      <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1 text-xs text-slate-500">
        <span>Precisa de códigos oficiais para grandes marketplaces?</span>
        <a
          href={PARTNER_EAN_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-semibold text-[color:var(--sll-b-brand)] hover:underline"
        >
          Comprar oficial GS1 <ExternalLink size={12} />
        </a>
      </div>

      {/* Modal de preenchimento em massa */}
      <SllModal
        open={fillModalOpen}
        onOpenChange={(v) => { if (!v && busy === null) setFillModalOpen(false); }}
        title="Preencher produtos com código"
        footer={
          <>
            <button
              type="button"
              disabled={busy === 'apply'}
              onClick={() => setFillModalOpen(false)}
              className={sllBtnGhost}
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy === 'apply'}
              onClick={() => void handleConfirmFill()}
              className={sllBtnPrimary}
            >
              {busy === 'apply' && <Loader2 size={15} className="animate-spin" />}
              {busy === 'apply' ? 'Preenchendo...' : 'Preencher agora'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Você tem <strong>{stats.available.toLocaleString('pt-BR')}</strong> códigos livres e{' '}
            <strong>{stats.missingProducts.toLocaleString('pt-BR')}</strong>{' '}
            {stats.missingProducts === 1 ? 'produto sem código' : 'produtos sem código'}.
          </p>

          <div className="space-y-2.5">
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3.5 transition hover:border-[color:var(--sll-b-brand)] dark:border-slate-700">
              <input
                type="radio"
                name="ean-fill-mode"
                checked={fillMode === 'missing'}
                onChange={() => setFillMode('missing')}
                className="mt-0.5 h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
              />
              <div>
                <p className="text-sm font-bold text-slate-800 dark:text-white">
                  Só preencher quem não tem código <span className="text-xs font-semibold text-emerald-600">(recomendado)</span>
                </p>
                <p className="text-xs text-slate-500">
                  Mantém intactos os produtos que já possuem código cadastrado.
                </p>
              </div>
            </label>

            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3.5 transition hover:border-amber-400 dark:border-slate-700">
              <input
                type="radio"
                name="ean-fill-mode"
                checked={fillMode === 'replace'}
                onChange={() => setFillMode('replace')}
                className="mt-0.5 h-4 w-4 cursor-pointer accent-amber-600"
              />
              <div>
                <p className="text-sm font-bold text-slate-800 dark:text-white">
                  Trocar o código de todos os produtos (perigo: exige confirmação e contagem)
                </p>
                <p className="text-xs text-slate-500">
                  Substitui inclusive os códigos já preenchidos no catálogo.
                </p>
              </div>
            </label>
          </div>

          {fillMode === 'replace' && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" />
              <p>
                <strong>Atenção:</strong> trocar o código de produtos que já existem pode fazer marketplaces e notas fiscais estranharem os anúncios já publicados.
              </p>
            </div>
          )}
        </div>
      </SllModal>

      {/* Modal padrão de confirmação: Limpar códigos livres */}
      <SllModal
        open={clearModalOpen}
        onOpenChange={(v) => { if (!v && busy !== 'clear') setClearModalOpen(false); }}
        title="LIMPAR CÓDIGOS LIVRES"
        footer={
          <>
            <button
              type="button"
              disabled={busy === 'clear'}
              onClick={() => setClearModalOpen(false)}
              className={sllBtnGhost}
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy === 'clear'}
              onClick={() => void confirmClearAvailable()}
              className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-rose-700 disabled:opacity-60"
            >
              {busy === 'clear' && <Loader2 size={15} className="animate-spin" />}
              {busy === 'clear' ? 'Removendo...' : 'Remover códigos livres'}
            </button>
          </>
        }
      >
        <div className="flex flex-col items-center py-2 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full border border-amber-200 bg-amber-50 text-amber-500">
            <AlertTriangle size={26} />
          </div>
          <p className="w-full rounded-xl border border-amber-200/80 bg-amber-50/60 px-4 py-3 text-sm text-slate-700 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-slate-200">
            Deseja remover todos os <strong>{stats.available.toLocaleString('pt-BR')}</strong> códigos livres (ainda não usados em produtos)? Os códigos que já estão nos produtos não serão alterados.
          </p>
        </div>
      </SllModal>

      {/* Modal padrão de aviso/resultado */}
      <SllModal
        open={notice !== null}
        onOpenChange={(v) => { if (!v) setNotice(null); }}
        title={notice?.title ?? 'AVISO'}
      >
        <div className="flex flex-col items-center py-2 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-600">
            <CheckCircle2 size={28} />
          </div>
          <p className="w-full rounded-xl border border-emerald-200/80 bg-emerald-50/50 px-4 py-3 text-sm text-slate-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-slate-200">
            {notice?.message}
          </p>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className={sllBtnPrimary + ' mt-5 w-full justify-center !py-2.5'}
          >
            Entendi
          </button>
        </div>
      </SllModal>
    </div>
  );
}


