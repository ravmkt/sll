import { parseCsv, detectarMapeamento, importarProdutos, importarClientes } from './migracaoImport';
import type { ResumoImportacao } from './migracaoImport';
import { importFornecedores, readSupplierCsv } from './migracaoFornecedores';
import type { SupplierImportResult } from './migracaoFornecedores';
import { importPedidos, readPedidosCsv } from './migracaoPedidos';
import type { PedidoImportResult } from './migracaoPedidos';
import { importNFs, readNFsCsv } from './migracaoNFs';
import type { NFImportResult } from './migracaoNFs';

export type BackupFileType = 'produtos' | 'clientes' | 'fornecedores' | 'pedidos' | 'nfs' | 'desconhecido';

export interface DetectedFile {
  name: string;
  type: BackupFileType;
  rows: number;
  text: string;
  motivo?: string;
}

const norm = (s: unknown) =>
  String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Identifica o tipo do CSV pelo cabecalho (ordem importa: NF antes de pedido, que tambem cita cliente). */
export function detectType(headerLine: string): BackupFileType {
  const h = norm(headerLine);
  if (h.includes('chave de acesso') || (h.includes('nota') && h.includes('serie')) || h.includes('numero nota') || h.includes('n nota')) return 'nfs';
  if (h.includes('pedido') || (h.includes('venda') && h.includes('data'))) return 'pedidos';
  if (h.includes('fornecedor')) return 'fornecedores';
  if ((h.includes('descri') || h.includes('produto')) && (h.includes('custo') || h.includes('estoque') || h.includes('preco'))) return 'produtos';
  if (h.includes('cliente') || h.includes('cpf') || h.includes('e mail') || h.includes('email')) return 'clientes';
  return 'desconhecido';
}

const MOTIVO_DESCONHECIDO = 'Entidade ainda não suportada pelo Centro de Migração (fase futura: contas, caixas, ordens de compra, guias).';

/** Le varios CSVs do backup do Bling e identifica cada um. */
export async function detectarArquivos(files: File[]): Promise<DetectedFile[]> {
  const out: DetectedFile[] = [];
  for (const f of files) {
    const text = (await f.text()).replace(/^\uFEFF/, '');
    const headerLine = text.split('\n')[0] || '';
    const type = detectType(headerLine);
    let rows = 0;
    let motivo: string | undefined;
    if (type === 'desconhecido') {
      motivo = MOTIVO_DESCONHECIDO;
    } else {
      try {
        const parsed = parseCsv(text);
        rows = parsed.linhas.length;
        if (rows === 0) motivo = 'Arquivo sem linhas de dados.';
      } catch {
        motivo = 'Não foi possível interpretar o CSV.';
      }
    }
    out.push({ name: f.name, type, rows, text, motivo });
  }
  return out;
}

export interface BackupFullResult {
  produtos?: ResumoImportacao;
  clientes?: ResumoImportacao;
  fornecedores?: SupplierImportResult;
  pedidos?: PedidoImportResult;
  nfs?: NFImportResult;
  ignorados: { name: string; motivo: string }[];
  ordem: string[];
}

/** Importa todos os arquivos na ordem segura: fornecedores -> produtos -> clientes -> pedidos -> NFs. */
export async function importarBackupCompleto(
  storeId: string,
  arquivos: DetectedFile[],
  plataforma: 'bling' | 'tiny' | 'generica',
  onProgress: (etapa: string, done: number, total: number) => void,
): Promise<BackupFullResult> {
  const res: BackupFullResult = { ignorados: [], ordem: [] };
  const run = arquivos.filter((a) => a.type !== 'desconhecido' && !a.motivo && a.rows > 0);

  const etapas: { type: BackupFileType; label: string }[] = [
    { type: 'fornecedores', label: 'Fornecedores' },
    { type: 'produtos', label: 'Produtos' },
    { type: 'clientes', label: 'Clientes' },
    { type: 'pedidos', label: 'Pedidos' },
    { type: 'nfs', label: 'Notas Fiscais' },
  ];

  for (const et of etapas) {
    const alvo = run.find((a) => a.type === et.type);
    if (!alvo) continue;
    res.ordem.push(et.label);

    if (et.type === 'fornecedores') {
      const rows = readSupplierCsv(alvo.text);
      res.fornecedores = await importFornecedores(storeId, rows, (d, t) => onProgress(et.label, d, t));
    } else if (et.type === 'produtos') {
      const parsed = parseCsv(alvo.text);
      const det = detectarMapeamento(parsed.colunas, 'produtos');
      if (!det.mapa.sku || !det.mapa.name) {
        res.ignorados.push({ name: alvo.name, motivo: 'CSV de produtos sem colunas de Código/Descrição reconhecíveis.' });
        continue;
      }
      res.produtos = await importarProdutos(storeId, parsed.linhas, det.mapa, plataforma, (d, t) => onProgress(et.label, d, t));
    } else if (et.type === 'clientes') {
      const parsed = parseCsv(alvo.text);
      const det = detectarMapeamento(parsed.colunas, 'clientes');
      if (!det.mapa.name) {
        res.ignorados.push({ name: alvo.name, motivo: 'CSV de clientes sem coluna de Nome reconhecível.' });
        continue;
      }
      res.clientes = await importarClientes(storeId, parsed.linhas, det.mapa, plataforma, (d, t) => onProgress(et.label, d, t));
    } else if (et.type === 'pedidos') {
      const groups = readPedidosCsv(alvo.text, plataforma);
      res.pedidos = await importPedidos(storeId, plataforma, groups, (d, t) => onProgress(et.label, d, t));
    } else if (et.type === 'nfs') {
      const rows = readNFsCsv(alvo.text, plataforma);
      res.nfs = await importNFs(storeId, plataforma, rows, (d, t) => onProgress(et.label, d, t));
    }
  }

  for (const a of arquivos) {
    if (a.type === 'desconhecido' || a.motivo) {
      res.ignorados.push({ name: a.name, motivo: a.motivo || MOTIVO_DESCONHECIDO });
    }
  }
  return res;
}