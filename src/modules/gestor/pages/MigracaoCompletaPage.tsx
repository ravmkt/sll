import { createPortal } from 'react-dom';
import React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Boxes, CheckCircle2, FileUp, Loader2, Package, Play, Receipt, ShoppingCart, Users, XCircle } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { showError } from '@/utils/toast';
import { detectarArquivos, ordenarParaImportacao } from '../services/migracaoBackupCompleto';
import type { BackupFileType, DetectedFile } from '../services/migracaoBackupCompleto';
import { migracaoFundo } from '../services/migracaoFundo';
import type { EstadoFundo } from '../services/migracaoFundo';

const iconeDe = (type: BackupFileType): ReactNode => {
  const cls = 'h-5 w-5 text-[color:var(--sll-b-brand)]';
  switch (type) {
    case 'produtos': return <Boxes className={cls} />;
    case 'pedidos': return <ShoppingCart className={cls} />;
    case 'nfs': return <Receipt className={cls} />;
    case 'clientes': return <Users className={cls} />;
    case 'saldos': return <Package className={cls} />;
    default: return <FileUp className={cls} />;
  }
};

export default function MigracaoCompletaPage() {
  React.useEffect(() => {
    const host = document.createElement('div');
    host.setAttribute('data-sll-portal-host', 'analise-bling');
    document.body.appendChild(host);
    let root: { render: (el: React.ReactNode) => void; unmount: () => void } | null = null;
    import('react-dom/client').then(({ createRoot }) => {
      root = createRoot(host);
      root.render(<PortalModalAnalisandoArquivos />);
    }).catch(() => {});
    return () => {
      try { root?.unmount(); } catch {}
      try { host.remove(); } catch {}
    };
  }, []);
  
export function ModalLeituraArquivoBling(props: {
  aberto: boolean;
  nomeArquivo: string;
  progressoPct?: number;
}) {
  if (!props.aberto) return null;
  const pctTexto =
    typeof props.progressoPct === 'number' && !Number.isNaN(props.progressoPct)
      ? `${Math.min(100, Math.max(0, Math.round(props.progressoPct)))}%`
      : 'Lendo arquivo...';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.55)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Carregando arquivo do Bling"
    >
      <div
        className="w-full max-w-md rounded-xl border p-6 shadow-xl"
        style={{
          backgroundColor: 'var(--sll-b-bg-0)',
          borderColor: 'var(--sll-b-card-bd)',
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <h3
            className="text-base font-semibold"
            style={{ color: 'var(--sll-b-brand)' }}
          >
            Aguarde, carregando arquivo...
          </h3>
          <span
            className="text-sm font-bold tabular-nums"
            style={{ color: 'var(--sll-b-brand)' }}
          >
            {pctTexto}
          </span>
        </div>
        <p className="mt-2 text-xs opacity-80 break-all">
          {props.nomeArquivo || 'Arquivo selecionado'}
        </p>
        <div
          className="mt-4 h-2 w-full overflow-hidden rounded-full"
          style={{ backgroundColor: 'var(--sll-b-brand-soft)' }}
        >
          <div
            className="h-full w-1/3 animate-pulse rounded-full"
            style={{ backgroundColor: 'var(--sll-b-brand)' }}
          />
        </div>
      </div>
    </div>
  );
}

export function IndicadorPorcentagemSemBarra(props: {
  porcentagem: number;
  rotulo?: string;
}) {
  const pct = Math.min(100, Math.max(0, Math.round(props.porcentagem)));
  return (
    <div className="inline-flex items-center gap-2 text-xs font-semibold tabular-nums">
      {props.rotulo ? <span className="opacity-80">{props.rotulo}</span> : null}
      <span
        className="rounded-md border px-2 py-0.5"
        style={{
          color: 'var(--sll-b-brand)',
          borderColor: 'var(--sll-b-brand-border)',
          backgroundColor: 'var(--sll-b-brand-soft)',
        }}
      >
        {pct}%
      </span>
    </div>
  );
}

export function ModalConclusaoMigracaoCentralizado(props: {
  aberto: boolean;
  titulo: string;
  resumo: string;
  sucesso: boolean;
  onFechar: () => void;
}) {
  if (!props.aberto) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.6)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Resultado da importação"
    >
      <div
        className="w-full max-w-lg rounded-xl border p-6 shadow-2xl"
        style={{
          backgroundColor: 'var(--sll-b-bg-0)',
          borderColor: 'var(--sll-b-brand-border)',
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <h3
            className="text-lg font-bold"
            style={{ color: 'var(--sll-b-brand)' }}
          >
            {props.titulo}
          </h3>
          <span
            className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--sll-b-brand-soft)',
              color: 'var(--sll-b-brand)',
            }}
          >
            {props.sucesso ? 'Concluído' : 'Atenção'}
          </span>
        </div>
        <div
          className="mt-4 max-h-64 overflow-y-auto whitespace-pre-line rounded-lg border p-3.5 text-sm"
          style={{
            borderColor: 'var(--sll-b-card-bd)',
            backgroundColor: 'var(--sll-b-brand-soft)',
          }}
        >
          {props.resumo}
        </div>
        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={props.onFechar}
            className="rounded-lg px-4 py-2 text-sm font-semibold text-white transition"
            style={{ backgroundColor: 'var(--sll-b-brand)' }}
          >
            Fechar aviso
          </button>
        </div>
      </div>
    </div>
  );
}

/* SLL_PARTE1_MODAL_CARREGANDO_ARQUIVO_V1 */
export interface EstadoLeituraArquivoBling {
  aberto: boolean;
  nomeArquivo: string;
  progressoPct?: number;
}

export function ModalCarregandoArquivoBling(props: EstadoLeituraArquivoBling) {
  if (!props.aberto) return null;

  const temPct =
    typeof props.progressoPct === 'number' && !Number.isNaN(props.progressoPct);
  const pctClamp = temPct
    ? Math.min(100, Math.max(0, Math.round(props.progressoPct as number)))
    : null;

  return (
      <>
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.55)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Carregando arquivo"
    >
      <div
        className="w-full max-w-md rounded-xl border p-6 shadow-2xl"
        style={{
          backgroundColor: 'var(--sll-b-bg-0)',
          borderColor: 'var(--sll-b-brand-border)',
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <h3
            className="text-base font-bold"
            style={{ color: 'var(--sll-b-brand)' }}
          >
            Aguarde, carregando arquivo...
          </h3>
          <span
            className="rounded-md border px-2.5 py-0.5 text-sm font-bold tabular-nums"
            style={{
              color: 'var(--sll-b-brand)',
              borderColor: 'var(--sll-b-brand-border)',
              backgroundColor: 'var(--sll-b-brand-soft)',
            }}
          >
            {pctClamp !== null ? `${pctClamp}%` : 'Carregando...'}
          </span>
        </div>

        <p className="mt-2 break-all text-xs opacity-80">
          {props.nomeArquivo || 'Lendo arquivo selecionado no computador'}
        </p>

        <div
          className="mt-4 h-2.5 w-full overflow-hidden rounded-full"
          style={{ backgroundColor: 'var(--sll-b-brand-soft)' }}
        >
          <div
            className="h-full w-2/5 animate-pulse rounded-full"
            style={{ backgroundColor: 'var(--sll-b-brand)' }}
          />
        </div>

        <p className="mt-3 text-xs opacity-75">
          Não feche esta janela enquanto o arquivo está sendo lido.
        </p>
      </div>
    </div>
      </>
    
  );
}


/* SLL_MODAL_PORTAL_BODY_V4 */
}

export function PortalModalAnalisandoArquivos() {
  const [ativo, setAtivo] = React.useState(false);
  const [detalhe, setDetalhe] = React.useState('Analisando arquivos...');

  React.useEffect(() => {
    const verificar = () => {
      const texto = document.body?.innerText || '';
      const pos = texto.indexOf('Analisando arquivos');
      if (pos !== -1) {
        const linha = texto.slice(pos, pos + 90).split('\n')[0].trim();
        setDetalhe(linha || 'Analisando arquivos...');
        setAtivo(true);
      } else {
        setAtivo(false);
      }
    };

    verificar();
    const observer = new MutationObserver(verificar);
    if (document.body) {
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }
    const intervalo = window.setInterval(verificar, 150);

    return () => {
      observer.disconnect();
      window.clearInterval(intervalo);
    };
  }, []);

  if (!ativo || typeof document === 'undefined' || !document.body) {
    return null;
  }

  return createPortal(
    <div
      id="sll-modal-analisando-bling"
      className="fixed inset-0 flex items-center justify-center p-4"
      style={{
        zIndex: 2147483647,
        backgroundColor: 'rgba(15, 23, 42, 0.72)',
        backdropFilter: 'blur(3px)',
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Carregando arquivo do Bling"
    >
      <div
        className="w-full max-w-md rounded-2xl border p-6 shadow-2xl"
        style={{
          backgroundColor: 'var(--sll-b-bg-0)',
          borderColor: 'var(--sll-b-brand-border)',
        }}
      >
        <div className="flex items-center gap-3">
          <div
            className="h-6 w-6 shrink-0 animate-spin rounded-full border-2 border-t-transparent"
            style={{
              borderColor: 'var(--sll-b-brand)',
              borderTopColor: 'transparent',
            }}
          />
          <h3
            className="text-base font-bold"
            style={{ color: 'var(--sll-b-brand)' }}
          >
            Carregando arquivo do Bling
          </h3>
        </div>

        <p className="mt-3 text-sm font-semibold tabular-nums">
          {detalhe}
        </p>

        <div
          className="mt-4 h-2.5 w-full overflow-hidden rounded-full"
          style={{ backgroundColor: 'var(--sll-b-brand-soft)' }}
        >
          <div
            className="h-full w-1/2 animate-pulse rounded-full"
            style={{ backgroundColor: 'var(--sll-b-brand)' }}
          />
        </div>

        <p className="mt-3 text-xs opacity-75">
          Aguarde enquanto o arquivo está sendo carregado...
        </p>
      </div>
    </div>,
    document.body
  );
}

/* SLL_FIX_CHAVE_FUNCAO_V5 */
