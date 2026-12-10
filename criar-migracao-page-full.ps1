# ============================================================
# criar-migracao-page-full.ps1 - SLL Hub / Gestor
# Cria a MigracaoPage.tsx com o conteudo EMBUTIDO neste script
# (nao depende de nenhum outro arquivo baixado).
# Uso:  pwsh -File .\criar-migracao-page-full.ps1
# ============================================================
$ErrorActionPreference = 'Stop'

$dst = 'F:\RODRIGO VICENTE\DYAD\sll-hub\src\modules\gestor\pages\MigracaoPage.tsx'
if (-not (Test-Path (Split-Path $dst))) { throw 'Pasta de paginas do Gestor nao encontrada.' }

Copy-Item $dst "$dst.bak" -Force -ErrorAction SilentlyContinue

# ---------- Parte 1 do conteudo ----------
$part1 = @'
import { useMemo, useRef, useState } from 'react';
import {
  ArrowRight, CheckCircle2, FileUp, Loader2, Package, RefreshCcw, Table2, Users,
} from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { showError, showSuccess } from '@/utils/toast';
import {
  detectarMapeamento, importarClientes, importarProdutos, parseCsv,
} from '../services/migracaoImport';
import type { LinhaMigracao, PlataformaMigracao, ResumoImportacao, TipoMigracao } from '../services/migracaoImport';

const CAMPOS_PRODUTOS: { key: string; label: string }[] = [
  { key: 'sku', label: 'Código / SKU *' },
  { key: 'name', label: 'Nome / Descrição *' },
  { key: 'price', label: 'Preço de venda' },
  { key: 'cost_price', label: 'Preço de custo' },
  { key: 'stock', label: 'Estoque' },
  { key: 'ean', label: 'EAN / Código de barras' },
  { key: 'ncm', label: 'NCM' },
  { key: 'cest', label: 'CEST' },
  { key: 'category', label: 'Categoria' },
  { key: 'weight_g', label: 'Peso (KG no arquivo)' },
  { key: 'active', label: 'Situação' },
];

const CAMPOS_CLIENTES: { key: string; label: string }[] = [
  { key: 'name', label: 'Nome *' },
  { key: 'document', label: 'CPF / CNPJ' },
  { key: 'email', label: 'E-mail' },
  { key: 'phone', label: 'Telefone' },
  { key: 'zip', label: 'CEP' },
  { key: 'street', label: 'Endereço' },
  { key: 'number', label: 'Número' },
  { key: 'district', label: 'Bairro' },
  { key: 'city', label: 'Cidade' },
  { key: 'state', label: 'UF' },
];

const NOME_PLATAFORMA: Record<PlataformaMigracao, string> = {
  bling: 'Bling detectado',
  tiny: 'Tiny detectado',
  generica: 'Formato genérico',
};

export default function MigracaoPage() {
  const { storeId } = useLoja();
  const fileRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [tipo, setTipo] = useState<TipoMigracao>('produtos');
  const [fileName, setFileName] = useState('');
  const [colunas, setColunas] = useState<string[]>([]);
  const [linhas, setLinhas] = useState<LinhaMigracao[]>([]);
  const [mapa, setMapa] = useState<Record<string, string | null>>({});
  const [plataforma, setPlataforma] = useState<PlataformaMigracao>('generica');
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [resumo, setResumo] = useState<ResumoImportacao | null>(null);

  const campos = tipo === 'produtos' ? CAMPOS_PRODUTOS : CAMPOS_CLIENTES;
  const preview = useMemo(() => linhas.slice(0, 10), [linhas]);

  const handleFile = async (file?: File) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseCsv(text);
      if (parsed.colunas.length === 0 || parsed.linhas.length === 0) {
        showError('Arquivo vazio ou em formato não reconhecido. Exporte um CSV do Bling ou Tiny.');
        return;
      }
      const det = detectarMapeamento(parsed.colunas, tipo);
      setFileName(file.name);
      setColunas(parsed.colunas);
      setLinhas(parsed.linhas);
      setMapa(det.mapa);
      setPlataforma(det.plataforma);
      setStep(2);
    } catch (e) {
      showError((e as Error).message || 'Não foi possível ler o arquivo.');
    }
  };

  const handleChangeTipo = (t: TipoMigracao) => {
    setTipo(t);
    setStep(1);
    setFileName('');
    setLinhas([]);
    setColunas([]);
    setResumo(null);
  };

  const handleImport = async () => {
    if (!storeId) return;
    if (!mapa.sku && tipo === 'produtos') {
      showError('Mapeie a coluna Código / SKU antes de importar.');
      return;
    }
    if (!mapa.name) {
      showError('Mapeie a coluna de Nome/Descrição antes de importar.');
      return;
    }
    setImporting(true);
    setStep(3);
    try {
      const fn = tipo === 'produtos' ? importarProdutos : importarClientes;
      const res = await fn(storeId, linhas, mapa, plataforma, (done, total) => setProgress({ done, total }));
      setResumo(res);
      showSuccess(`Importação concluída: ${res.atualizados} atualizado(s), ${res.criados} criado(s).`);
    } catch (e) {
      showError((e as Error).message || 'Erro na importação.');
      setStep(2);
    } finally {
      setImporting(false);
    }
  };
'@

# ---------- Parte 2 do conteudo (JSX) ----------
$part2 = @'

  return (
    <div className="space-y-5">
      <SllPageHeader
        title="Migração de dados"
        subtitle="Importe produtos e clientes do Bling, Tiny ou outro sistema em 3 passos: envie o CSV, confira o mapeamento e importe."
      />

      {/* Passo 1 - Arquivo */}
      <section className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {(['produtos', 'clientes'] as TipoMigracao[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => handleChangeTipo(t)}
              className={`inline-flex cursor-pointer items-center gap-2 rounded-xl border px-4 py-2 text-sm font-bold transition ${
                tipo === t
                  ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]'
                  : 'border-slate-200 text-slate-500 dark:border-slate-700'
              }`}
            >
              {t === 'produtos' ? <Package size={15} /> : <Users size={15} />}
              {t === 'produtos' ? 'Produtos' : 'Clientes'}
            </button>
          ))}
        </div>

        <div
          onClick={() => fileRef.current?.click()}
          className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-10 text-center transition hover:border-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-slate-800/40"
        >
          <FileUp size={32} className="mb-3 text-[color:var(--sll-b-brand)]" />
          <p className="text-sm font-extrabold text-slate-800 dark:text-white">
            {fileName || 'Clique para escolher o arquivo CSV exportado do Bling ou Tiny'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Produtos: Cadastro → Produtos → Exportar · Clientes: Cadastro → Clientes → Exportar (formato CSV)
          </p>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.txt,text/csv"
            className="hidden"
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
        </div>
      </section>

      {/* Passo 2 - Mapeamento e preview */}
      {step >= 2 && colunas.length > 0 && (
        <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-800 dark:text-white">
                <Table2 size={18} className="text-[color:var(--sll-b-brand)]" />
                Passo 2 · Conferir mapeamento
                <span className="rounded-full bg-[color:var(--sll-b-brand-soft)] px-2.5 py-0.5 text-[10px] font-extrabold text-[color:var(--sll-b-brand)]">
                  {NOME_PLATAFORMA[plataforma]} · {linhas.length} linha(s)
                </span>
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Relacione as colunas do arquivo aos campos do Gestor. Registros com o mesmo SKU/CPF serão atualizados, não duplicados.
              </p>
            </div>
            <button
              type="button"
              disabled={importing}
              onClick={() => void handleImport()}
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[color:var(--sll-b-brand)] px-5 py-2.5 text-sm font-bold text-white hover:bg-[color:var(--sll-b-brand-hover)] disabled:opacity-50"
            >
              {importing ? <Loader2 size={15} className="animate-spin" /> : <ArrowRight size={15} />}
              Importar {linhas.length} registro(s)
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {campos.map((c) => (
              <SllField key={c.key} label={c.label}>
                <select
                  className={sllFieldCls}
                  value={mapa[c.key] ?? ''}
                  onChange={(e) => setMapa((m) => ({ ...m, [c.key]: e.target.value || null }))}
                >
                  <option value="">- Não importar -</option>
                  {colunas.map((col) => (
                    <option key={col} value={col}>{col}</option>
                  ))}
                </select>
              </SllField>
            ))}
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60">
                <tr>
                  {campos.filter((c) => mapa[c.key]).map((c) => (
                    <th key={c.key} className="px-3 py-2 font-extrabold text-slate-700 dark:text-slate-200">{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.map((l, i) => (
                  <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
                    {campos.filter((c) => mapa[c.key]).map((c) => (
                      <td key={c.key} className="max-w-48 truncate px-3 py-1.5 text-slate-600 dark:text-slate-300">
                        {mapa[c.key] ? (l[mapa[c.key]!] ?? '') : ''}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-slate-400">Pré-visualização das 10 primeiras linhas.</p>
        </section>
      )}

      {/* Passo 3 - Progresso / resultado */}
      {step >= 3 && (
        <section className="space-y-3 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-800 dark:text-white">
            <RefreshCcw
              size={17}
              className={importing ? 'animate-spin text-[color:var(--sll-b-brand)]' : 'text-[color:var(--sll-b-brand)]'}
            />
            {importing ? 'Importando...' : 'Importação concluída'}
          </h2>

          {progress.total > 0 && (
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-[color:var(--sll-b-brand)] transition-all"
                style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
              />
            </div>
          )}

          {resumo && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2 text-xs font-bold">
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-emerald-700">
                  <CheckCircle2 size={12} /> {resumo.criados + resumo.atualizados} registro(s) importado(s)
                </span>
                {resumo.erros.length > 0 && (
                  <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-800">{resumo.erros.length} aviso(s)</span>
                )}
              </div>
              {resumo.erros.map((err, i) => (
                <p
                  key={i}
                  className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
                >
                  {err}
                </p>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
'@

$content = $part1 + $part2
[System.IO.File]::WriteAllText($dst, $content, (New-Object System.Text.UTF8Encoding($false)))

# ---------- Validacao ----------
$check = Get-Content $dst -Raw
@('MigracaoPage', 'detectarMapeamento', 'importarProdutos', 'importarClientes', 'SllPageHeader', 'export default', 'return (') | ForEach-Object {
  if (-not $check.Contains($_)) { throw "Validacao falhou: '$_' ausente no arquivo gravado." }
}
if (($check -split "`n").Count -lt 200) { throw 'Validacao falhou: arquivo gerado menor que o esperado.' }
Write-Host "OK: $dst gravado ($((($check -split "`n").Count)) linhas). Rode npm run build."
