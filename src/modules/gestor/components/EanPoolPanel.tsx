import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Barcode, CheckCircle2, ExternalLink, Loader2, ShieldAlert, Sparkles, Trash2, Upload, Wand2,
} from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { Link } from 'react-router-dom';
import { getCompany } from '../services/empresa';
import { fmtCnpjCpf } from '../services/fornecedoresLookup';
import { showError, showSuccess } from '@/utils/toast';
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

  // Modal de preenchimento em massa
  const [fillModalOpen, setFillModalOpen] = useState(false);
  const [fillMode, setFillMode] = useState<'missing' | 'replace'>('missing');

  // Gerador interno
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
      showSuccess(
        `Importação concluída: ${res.inserted} novo(s) código(s)` +
          (res.alreadyUsedInCatalog > 0 ? `, ${res.alreadyUsedInCatalog} já em uso nos produtos` : '') +
          (res.duplicatesOrExisting > 0 ? `, ${res.duplicatesOrExisting} repetido(s) ignorado(s)` : '') +
          (res.invalid > 0 ? `, ${res.invalid} inválido(s)` : '') +
          '.',
      );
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
      setLastGenerated(codes.slice(0, 5));
      showSuccess(`${codes.length} código(s) EAN-13 interno(s) gerado(s) e guardado(s).`);
      await load();
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao gerar códigos.');
    } finally {
      setBusy(null);
    }
  };

  const openFillModal = () => {
    if (stats.available === 0) {
      showError('Você não tem códigos livres para usar. Suba uma planilha ou gere códigos primeiro.');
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
        showSuccess('Todos os seus produtos já têm código.');
      } else {
        showSuccess(
          `Pronto: ${res.updated.toLocaleString('pt-BR')} produto(s) preenchido(s), ${nextStats.available.toLocaleString('pt-BR')} código(s) livre(s).` +
            (res.skippedNoPool > 0 ? ` Ainda faltaram códigos para ${res.skippedNoPool.toLocaleString('pt-BR')} produto(s).` : ''),
        );
      }
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Erro ao preencher produtos.');
    } finally {
      setBusy(null);
    }
  };

  const handleClearAvailable = async () => {
    if (!window.confirm('Remover todos os códigos livres (ainda não usados em produtos)?')) return;
    setBusy('clear');
    try {
      await clearAvailableEans(storeId);
      showSuccess('Códigos livres removidos.');
      await load();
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
    <div className="space-y-4">
      {/* Resumo em linguagem leiga */}
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#1a1f2c]">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Códigos guardados</p>
            <p className="mt-1 text-3xl font-extrabold text-slate-900 dark:text-white">
              {stats.total.toLocaleString('pt-BR')}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#1a1f2c]">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Já em produtos</p>
            <p className="mt-1 text-3xl font-extrabold text-slate-700 dark:text-slate-200">
              {stats.used.toLocaleString('pt-BR')}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#1a1f2c]">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Livres para usar</p>
              {stats.available > 0 && stats.available < 50 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                  <AlertTriangle size={12} /> Poucos códigos
                </span>
              )}
            </div>
            <p className="mt-1 text-3xl font-extrabold text-[color:var(--sll-b-brand)]">
              {stats.available.toLocaleString('pt-BR')}
            </p>
          </div>
        </div>

        {stats.missingProducts > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 px-5 py-3.5 text-sm text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
            <div className="flex items-center gap-2.5 font-semibold">
              <AlertTriangle size={18} className="shrink-0 text-amber-600" />
              <span>
                <strong>{stats.missingProducts.toLocaleString('pt-BR')}</strong>{' '}
                {stats.missingProducts === 1 ? 'produto ainda sem código' : 'produtos ainda sem código'}
              </span>
            </div>
            {canEdit && stats.available > 0 && (
              <button
                type="button"
                onClick={openFillModal}
                className="cursor-pointer rounded-xl bg-amber-600 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-amber-700"
              >
                Preencher agora
              </button>
            )}
          </div>
        )}
      </div>

      {/* 1) Comprar códigos oficiais (parceiro) */}
      <div className="flex flex-col gap-4 rounded-2xl border border-sky-200/80 bg-sky-50/50 p-5 dark:border-sky-900/50 dark:bg-sky-950/20 md:flex-row md:items-center md:justify-between">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">1. Comprar códigos GTIN/EAN oficiais (GS1)</h3>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Para vender em grandes marketplaces e varejo físico sem risco de bloqueio, adquira códigos oficiais registrados na GS1 e suba a lista abaixo.
          </p>
        </div>
        <a
          href={PARTNER_EAN_URL}
          target="_blank"
          rel="noopener noreferrer"
          className={sllBtnPrimary + ' shrink-0'}
        >
          Comprar códigos oficiais <ExternalLink size={14} />
        </a>
      </div>

      {/* 2) Subir planilha comprada */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#1a1f2c]">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-[color:var(--sll-b-brand)] dark:bg-sky-950/40">
              <Barcode size={22} />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">2. Subir planilha da lista comprada</h3>
              <p className="mt-0.5 text-sm text-slate-500">
                Envie seu arquivo (.xlsx, .csv ou .txt). O Gestor valida o dígito verificador, ignora repetidos e marca automaticamente os que já estão em uso nos seus produtos.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv,.txt"
              className="hidden"
              onChange={(e) => void handleFile(e.target.files?.[0])}
            />
            {canEdit && (
              <button type="button" disabled={busy !== null} onClick={() => fileRef.current?.click()} className={sllBtnPrimary}>
                {busy === 'upload' ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
                {busy === 'upload' ? 'Importando...' : 'Subir planilha'}
              </button>
            )}
            {canEdit && stats.available > 0 && (
              <button type="button" disabled={busy !== null} onClick={() => void handleClearAvailable()} className={sllBtnGhost}>
                <Trash2 size={15} /> Limpar livres
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 3) Gerador interno (não-GS1) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#1a1f2c]">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/40">
            <Wand2 size={20} />
          </div>
          <div className="flex-1 space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">3. Gerador interno de EAN-13 (não-GS1)</h3>
              <p className="mt-0.5 text-sm text-slate-500">
                Gera códigos EAN-13 sequenciais controlados por loja (nunca reusados, mesmo ao excluir produtos), legíveis por qualquer leitor de código de barras.
              </p>
            </div>

            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              <ShieldAlert size={16} className="mt-0.5 shrink-0 text-amber-600" />
              <p>
                <strong>Aviso importante:</strong> códigos gerados internamente são <strong>válidos matematicamente</strong> (padrão EAN-13), mas <strong>não são GTINs registrados na GS1</strong>. Existe risco de colisão ou recusa em grandes varejistas e marketplaces que exigem validação GS1.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">CNPJ da loja</label>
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
                      Configurações → Empresa
                    </Link>
                    .
                  </p>
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">Quantidade a gerar</label>
                <input
                  type="number"
                  min={1}
                  max={2000}
                  value={genQty}
                  onChange={(e) => setGenQty(Number(e.target.value))}
                  className={sllFieldCls}
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  disabled={!canEdit || busy !== null || !previewCode}
                  onClick={() => void handleGenerate()}
                  className={sllBtnPrimary + ' w-full justify-center'}
                >
                  {busy === 'generate' ? <Loader2 size={15} className="animate-spin" /> : <Wand2 size={15} />}
                  {busy === 'generate' ? 'Gerando...' : 'Gerar códigos'}
                </button>
              </div>
            </div>

            {previewCode && (
              <p className="text-xs text-slate-500">
                Próximo código a ser gerado (sequencial <strong>{stats.nextSeq}</strong>):{' '}
                <code className="rounded bg-slate-100 px-2 py-0.5 font-mono font-bold text-slate-800 dark:bg-slate-800 dark:text-slate-100">
                  {previewCode}
                </code>
              </p>
            )}

            {lastGenerated.length > 0 && (
              <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                Últimos gerados: <span className="font-mono font-semibold">{lastGenerated.join(', ')}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 4) Preencher produtos + Automação */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#1a1f2c]">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40">
            <Sparkles size={20} />
          </div>
          <div className="flex-1">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">4. Preencher produtos e automação</h3>
            <p className="mt-0.5 text-sm text-slate-500">
              Coloque os códigos livres nos seus produtos com um clique e deixe o preenchimento automático ligado para os próximos cadastros.
            </p>
            <div className="mt-4">
              <button
                type="button"
                disabled={!canEdit || busy !== null || stats.available === 0}
                onClick={openFillModal}
                className={sllBtnPrimary}
              >
                <CheckCircle2 size={15} /> Preencher produtos sem código
              </button>
            </div>

            <div className="mt-5 flex items-center justify-between gap-4 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div>
                <p className="text-sm font-bold text-slate-800 dark:text-white">
                  Colocar um código livre automaticamente ao cadastrar um produto novo
                </p>
                <p className="text-xs text-slate-500">
                  O sistema pega o próximo código livre sem repetir e só dá baixa quando você salvar o produto.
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
        </div>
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
                  Trocar o código de todos os produtos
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
    </div>
  );
}