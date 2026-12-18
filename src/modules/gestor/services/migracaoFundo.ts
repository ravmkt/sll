import { showError, showSuccess } from '@/utils/toast';
import { importarArquivoUnico, importarXMLsTodos } from './migracaoBackupCompleto';
import type { DetectedFile } from './migracaoBackupCompleto';

export interface CardResult { ok: boolean; msg: string; novos?: number; }

export interface EstadoFundo {
  fileList: File[];
  arquivos: DetectedFile[] | null;
  resultados: Record<string, CardResult>;
  importando: string | null;
  progresso: { etapa: string; done: number; total: number } | null;
  concluidoMsg: string | null;
}

type Listener = (e: EstadoFundo) => void;

const estado: EstadoFundo = { fileList: [], arquivos: null, resultados: {}, importando: null, progresso: null, concluidoMsg: null };
const listeners = new Set<Listener>();

const notificar = () => {
  const snap: EstadoFundo = { fileList: estado.fileList, arquivos: estado.arquivos, resultados: { ...estado.resultados }, importando: estado.importando, progresso: estado.progresso, concluidoMsg: estado.concluidoMsg };
  for (const l of listeners) l(snap);
};

export const resumoTxt = (res: unknown): string => {
  if (!res || typeof res !== 'object') return 'Concluído.';
  const o = res as Record<string, unknown>;
  const rotulos: Record<string, string> = {
    criados: 'criados', created: 'criados', inseridos: 'criados', importados: 'importados',
    atualizados: 'atualizados', updated: 'atualizados', items_created: 'itens criados',
    skipped: 'já existentes', notfound: 'SKUs fora do catálogo', errors: 'erros', linhasLidas: 'linhas lidas', linhasValidas: 'linhas válidas', duplicadosNoArquivo: 'duplicados no arquivo', semLinhasSku: 'sem código (SKU) no arquivo',
  };
  const ordem = ['linhasLidas', 'linhasValidas', 'duplicadosNoArquivo', 'criados', 'created', 'inseridos', 'importados', 'atualizados', 'updated', 'items_created', 'skipped', 'notfound', 'errors'];
  const parts: string[] = [];
  for (const k of ordem) {
    const v = o[k];
    if (typeof v === 'number' && v > 0) parts.push((rotulos[k] ?? k) + ': ' + v);
    else if (Array.isArray(v) && v.length > 0) parts.push((rotulos[k] ?? k) + ': ' + v.length);
  }
  const extras = Object.keys(o).filter((k) => !ordem.includes(k) && typeof o[k] === 'number' && (o[k] as number) > 0);
  for (const k of extras) parts.push(k + ': ' + String(o[k]));
  const errArr = o.errors;
  if (Array.isArray(errArr) && errArr.length > 0) {
    const e0 = errArr[0] as unknown;
    const msg = typeof e0 === 'string' ? e0 : e0 && typeof e0 === 'object' ? String((e0 as Record<string, unknown>).msg ?? (e0 as Record<string, unknown>).message ?? '') : String(e0);
    if (msg) parts.push('1º erro: ' + msg.slice(0, 140));
  }
  return parts.length > 0 ? parts.join(' · ') : 'Concluído.';
};

// ---------- Widget flutuante de progresso (fora do React) ----------
let widget: HTMLDivElement | null = null;
let widgetTxt: HTMLSpanElement | null = null;
let widgetBar: HTMLDivElement | null = null;

const garantirWidget = () => {
  if (!document.getElementById('gmig-spin-style')) {
    const st = document.createElement('style');
    st.id = 'gmig-spin-style';
    st.textContent = '@keyframes gmig-spin{to{transform:rotate(360deg)}}';
    document.head.appendChild(st);
  }
  if (widget) { widget.style.display = 'flex'; return; }
  widget = document.createElement('div');
  widget.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:9999;display:flex;align-items:center;gap:10px;padding:10px 14px;background:#ffffff;border:1px solid var(--sll-b-brand);border-left:4px solid var(--sll-b-brand);border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,0.18);font-size:13px;color:var(--sll-b-brand)';
  const sp = document.createElement('div');
  sp.style.cssText = 'width:16px;height:16px;flex-shrink:0;border:2px solid var(--sll-b-brand);border-top-color:var(--sll-b-brand);border-radius:50%;animation:gmig-spin 1s linear infinite';
  widgetTxt = document.createElement('span');
  widgetTxt.style.maxWidth = '320px';
  const barWrap = document.createElement('div');
  barWrap.style.cssText = 'width:140px;height:6px;flex-shrink:0;background:var(--sll-b-brand);border-radius:9999px;overflow:hidden';
  widgetBar = document.createElement('div');
  widgetBar.style.cssText = 'height:100%;width:0%;background:var(--sll-b-brand);border-radius:9999px;transition:width 0.2s';
  barWrap.appendChild(widgetBar);
  widget.appendChild(sp);
  widget.appendChild(widgetTxt);
  widget.appendChild(barWrap);
  document.body.appendChild(widget);
};

const atualizarWidget = (etapa: string, done: number, total: number) => {
  if (!widget || !widgetTxt || !widgetBar) return;
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  widgetTxt.textContent = 'Importando em segundo plano: ' + etapa + ' - ' + pct + '%';
  widgetBar.style.width = pct + '%';
};

const esconderWidget = () => {
  window.setTimeout(() => { if (widget) widget.style.display = 'none'; }, 8000);
};

let analiseEl: HTMLDivElement | null = null;
let analiseTxt: HTMLParagraphElement | null = null;
const garantirAnalise = () => {
  if (analiseEl) { analiseEl.style.display = 'flex'; return; }
  analiseEl = document.createElement('div');
  analiseEl.style.cssText = 'position:fixed;inset:0;z-index:9998;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.5)';
  const card = document.createElement('div');
  card.style.cssText = 'background:#fff;border-radius:16px;padding:28px;max-width:380px;width:calc(100% - 32px);text-align:center;box-shadow:0 12px 32px rgba(0,0,0,0.25)';
  const sp = document.createElement('div');
  sp.style.cssText = 'width:36px;height:36px;margin:0 auto;border:3px solid var(--sll-b-brand-soft);border-top-color:var(--sll-b-brand);border-radius:50%;animation:gmig-spin 1s linear infinite';
  analiseTxt = document.createElement('p');
  analiseTxt.style.cssText = 'margin:14px 0 4px;font-weight:600;color:#1e293b';
  analiseTxt.textContent = 'Analisando arquivos...';
  const sub = document.createElement('p');
  sub.style.cssText = 'margin:0;font-size:13px;color:#64748b';
  sub.textContent = 'Aguarde: o arquivo está sendo carregado e analisado. Arquivos grandes podem levar alguns minutos. Não feche esta página.';
  card.appendChild(sp); card.appendChild(analiseTxt); card.appendChild(sub);
  analiseEl.appendChild(card);
  document.body.appendChild(analiseEl);
};
const arquivoDe = (card: DetectedFile): File | null => {
  const base = card.name.split(' → ')[0];
  return estado.fileList.find((f) => f.name === card.name) ?? estado.fileList.find((f) => f.name === base) ?? null;
};

const resumoCurto = (res: unknown, totalNoArquivo: number): string => {
  const o = (res && typeof res === 'object') ? res as Record<string, unknown> : {};
  const num = (k: string) => (typeof o[k] === 'number' ? o[k] as number : 0);
  const novos = num('criados') + num('created') + num('inseridos') + num('importados');
  const existentes = num('skipped') + num('atualizados') + num('updated');
  const naoImportados = Math.max(0, totalNoArquivo - novos - existentes);
  if (Array.isArray(o.erros) && o.erros.length > 0) console.info('[migracao] falhas internas (diagnostico):', (o.erros as unknown[]).slice(0, 3));
  return 'No arquivo: ' + totalNoArquivo.toLocaleString('pt-BR') + ' · Importados: ' + novos.toLocaleString('pt-BR') + ' · Já existiam: ' + existentes.toLocaleString('pt-BR') + ' · Não importados: ' + naoImportados.toLocaleString('pt-BR');
};
export const migracaoFundo = {
  getEstado(): EstadoFundo {
    return { fileList: estado.fileList, arquivos: estado.arquivos, resultados: { ...estado.resultados }, importando: estado.importando, progresso: estado.progresso, concluidoMsg: estado.concluidoMsg };
  },
  inscrever(l: Listener): () => void {
    listeners.add(l);
    l(migracaoFundo.getEstado());
    return () => { listeners.delete(l); };
  },
  analisando(done: number, total: number) {
    garantirAnalise();
    if (analiseTxt) analiseTxt.textContent = 'Analisando arquivos (' + done + '/' + total + ')...';
  },
  fecharAnalise() {
    if (analiseEl) analiseEl.style.display = 'none';
  },  definirArquivos(files: File[], det: DetectedFile[]) {
    estado.fileList = files;
    estado.arquivos = det;
    estado.resultados = {};
    estado.concluidoMsg = null;
    notificar();
  },
  async importarCards(storeId: string, cards: DetectedFile[], plataforma: 'bling' | 'tiny' | 'generica'): Promise<void> {
    if (estado.importando || cards.length === 0) return;
    garantirWidget();
    let ok = 0;
    for (const c of cards) {
      estado.importando = c.name;
      estado.progresso = { etapa: c.name, done: 0, total: Math.max(c.rows, 1) };
      notificar();
      atualizarWidget(c.name, 0, Math.max(c.rows, 1));
      let cr: CardResult;
      try {
        let r: { motivo?: string; resumo?: unknown };
        if (c.name.indexOf('XMLs de NF-e') === 0) {
          const xmls = estado.fileList.filter((f) => f.name.toLowerCase().endsWith('.xml'));
          r = await importarXMLsTodos(storeId, xmls, plataforma, (d, t) => {
            const tot = c.rows > 0 ? c.rows : t;
            estado.progresso = { etapa: c.name, done: d, total: tot };
            notificar();
            atualizarWidget(c.name, d, tot);
          });
        } else {
          r = await importarArquivoUnico(storeId, arquivoDe(c), c.name, plataforma, (_etapa, d, t) => {
            const tot = c.rows > 0 ? c.rows : t;
            estado.progresso = { etapa: c.name, done: d, total: tot };
            notificar();
            atualizarWidget(c.name, d, tot);
          });
        }
        const novosDe = (res: unknown): number => {
          if (!res || typeof res !== 'object') return 0;
          const o = res as Record<string, unknown>;
          let n = 0;
          for (const k of ['criados', 'created', 'inseridos', 'importados']) if (typeof o[k] === 'number') n += o[k] as number;
          return n;
        };
        cr = r.motivo ? { ok: false, msg: r.motivo } : { ok: true, msg: resumoCurto(r.resumo, Math.max(c.rows, 1)), novos: novosDe(r.resumo), totalNoArquivo: c.rows };
      } catch (e) {
        cr = { ok: false, msg: (e as Error).message || 'Erro na importação.' };
      }
      estado.resultados[c.name] = cr;
      if (cr.ok) ok++; else showError(c.name + ': ' + cr.msg);
    }
    estado.importando = null;
    estado.progresso = null;
    estado.concluidoMsg = 'Importação concluída: ' + ok + ' de ' + cards.length + ' arquivo(s) com sucesso.';
    notificar();
    showSuccess(estado.concluidoMsg);
    esconderWidget();
  },
};
/* SLL_MODAL_CONCLUSAO_SEM_BARRA_AZUL_V1 */
export interface ConclusaoMigracaoModal {
  id: string;
  titulo: string;
  resumo: string;
  concluidoEm: string;
  sucesso: boolean;
}

let conclusaoPendente: ConclusaoMigracaoModal | null = null;
const ouvintesConclusao = new Set<(item: ConclusaoMigracaoModal | null) => void>();

export function obterConclusaoMigracaoPendente(): ConclusaoMigracaoModal | null {
  return conclusaoPendente;
}

export function inscreverConclusaoMigracao(
  listener: (item: ConclusaoMigracaoModal | null) => void
): () => void {
  ouvintesConclusao.add(listener);
  listener(conclusaoPendente);
  return () => {
    ouvintesConclusao.delete(listener);
  };
}

export function publicarConclusaoMigracao(item: ConclusaoMigracaoModal): void {
  conclusaoPendente = item;
  ouvintesConclusao.forEach((fn) => fn(conclusaoPendente));
}

export function fecharConclusaoMigracao(): void {
  conclusaoPendente = null;
  ouvintesConclusao.forEach((fn) => fn(null));
}
/* SLL_PROGRESSO_0_A_100_SEM_BARRA_V10 */
export function normalizarProgressoImportacao(
  atual: number,
  total: number,
  concluido = false
): number {
  if (concluido) return 100;
  if (!Number.isFinite(total) || total <= 0) {
    return Math.min(99, Math.max(0, Math.round(atual)));
  }
  const pct = Math.round((Math.max(0, atual) / total) * 100);
  return Math.min(99, Math.max(0, pct));
}
/* SLL_MODAL_GLOBAL_CONCLUSAO_0_100_V11 */
export interface ResumoConclusaoMigracao {
  id: string;
  arquivo: string;
  totalArquivo: number;
  importados: number;
  jaExistiam: number;
  naoImportados: number;
  erros: string[];
  concluidoEm: string;
}

let sllResumoModalAtual: ResumoConclusaoMigracao | null = null;
const sllOuvintesResumo = new Set<(resumo: ResumoConclusaoMigracao | null) => void>();

export function obterResumoConclusaoMigracao(): ResumoConclusaoMigracao | null {
  return sllResumoModalAtual;
}

export function inscreverResumoConclusaoMigracao(
  cb: (resumo: ResumoConclusaoMigracao | null) => void
): () => void {
  sllOuvintesResumo.add(cb);
  cb(sllResumoModalAtual);
  return () => {
    sllOuvintesResumo.delete(cb);
  };
}

export function abrirResumoConclusaoMigracao(
  dados: Omit<ResumoConclusaoMigracao, 'id' | 'concluidoEm'>
): void {
  const totalArquivo = Math.max(0, Number(dados.totalArquivo || 0));
  const importados = Math.max(0, Number(dados.importados || 0));
  const jaExistiam = Math.max(0, Number(dados.jaExistiam || 0));
  const calculadoNaoImp = Math.max(0, totalArquivo - importados - jaExistiam);
  const naoImportados =
    typeof dados.naoImportados === 'number' && !Number.isNaN(dados.naoImportados)
      ? Math.max(0, Number(dados.naoImportados))
      : calculadoNaoImp;

  sllResumoModalAtual = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    arquivo: dados.arquivo || 'Importação do Bling',
    totalArquivo,
    importados,
    jaExistiam,
    naoImportados,
    erros: Array.isArray(dados.erros) ? dados.erros.filter(Boolean) : [],
    concluidoEm: new Date().toLocaleTimeString('pt-BR'),
  };

  sllOuvintesResumo.forEach((fn) => fn(sllResumoModalAtual));
}

export function fecharResumoConclusaoMigracao(): void {
  sllResumoModalAtual = null;
  sllOuvintesResumo.forEach((fn) => fn(null));
}

/* SLL_MIGRACAO_BG_UNIFICADO_V1 */
export interface BgTaskResumo {
  criados: number;
  atualizados: number;
  ignorados: number;
  erros: string[];
}

export interface BgTaskState {
  ativa: boolean;
  titulo: string;
  done: number;
  total: number;
  resumo: BgTaskResumo | null;
  erroFatal: string | null;
}

const bgState: BgTaskState = {
  ativa: false,
  titulo: '',
  done: 0,
  total: 0,
  resumo: null,
  erroFatal: null,
};
const bgListeners = new Set<(s: BgTaskState) => void>();

const notificarBg = () => {
  const snap: BgTaskState = { ...bgState };
  for (const fn of bgListeners) fn(snap);
};

export function inscreverTarefaMigracao(fn: (s: BgTaskState) => void): () => void {
  bgListeners.add(fn);
  fn({ ...bgState });
  return () => { bgListeners.delete(fn); };
}

export function limparResumoTarefaMigracao(): void {
  bgState.resumo = null;
  bgState.erroFatal = null;
  notificarBg();
}

export async function executarTarefaMigracao(
  titulo: string,
  totalInicial: number,
  fn: (onProgress: (done: number, total: number) => void) => Promise<BgTaskResumo>,
): Promise<void> {
  if (bgState.ativa) {
    showError(`Já existe uma importação em andamento (${bgState.titulo}). Aguarde concluir.`);
    return;
  }
  bgState.ativa = true;
  bgState.titulo = titulo;
  bgState.done = 0;
  bgState.total = Math.max(1, totalInicial);
  bgState.resumo = null;
  bgState.erroFatal = null;
  notificarBg();

  garantirWidget();
  atualizarWidget(titulo, 0, bgState.total);

  try {
    const res = await fn((d, t) => {
      bgState.done = d;
      bgState.total = Math.max(1, t || bgState.total);
      atualizarWidget(titulo, bgState.done, bgState.total);
      notificarBg();
    });
    bgState.done = bgState.total;
    bgState.resumo = res;
    bgState.ativa = false;
    notificarBg();

    atualizarWidget(`${titulo} (concluído)`, bgState.total, bgState.total);
    esconderWidget();

    const partes = [
      res.criados > 0 ? `${res.criados} criado(s)` : '',
      res.atualizados > 0 ? `${res.atualizados} atualizado(s)` : '',
      res.ignorados > 0 ? `${res.ignorados} ignorado(s)` : '',
    ].filter(Boolean).join(' · ');

    if (res.erros.length > 0 && res.criados + res.atualizados === 0) {
      showError(`Importação de ${titulo} finalizada com ${res.erros.length} observação(ões).`);
    } else {
      showSuccess(`Importação de ${titulo} concluída${partes ? `: ${partes}` : ''}.`);
    }
  } catch (e) {
    const msg = (e as Error).message || `Erro ao importar ${titulo}.`;
    bgState.ativa = false;
    bgState.erroFatal = msg;
    notificarBg();
    esconderWidget();
    showError(msg);
  }
}