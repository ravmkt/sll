import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Copy, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { sllBtnGhost } from '@/components/sll/SllModal';
import { showError } from '@/utils/toast';
import {
  buildLoaderSnippet, buildTrackingSnippet, isLocalBaseUrl, resolveWidgetBaseUrl,
} from './installSnippet';

type Props = { storeId: string; label: string };

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  document.execCommand('copy');
  ta.remove();
}

function Block({ step, title, steps, code }: { step: number; title: string; steps: string[]; code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await copyText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      showError('Não foi possível copiar. Selecione o código e copie manualmente.');
    }
  };
  return (
    <div className="space-y-2 rounded-xl border border-[color:var(--sll-b-card-bd)] p-3">
      <p className="text-sm font-bold">{step}. {title}</p>
      <ol className="list-decimal space-y-0.5 pl-5 text-xs text-[color:var(--sll-text-muted)]">
        {steps.map((s) => <li key={s}>{s}</li>)}
      </ol>
      <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-100)] p-3 font-mono text-xs text-[color:var(--sll-b-tx-800)]">{code}</pre>
      <button type="button" onClick={() => void copy()} className={sllBtnGhost}>
        {copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'Copiado' : 'Copiar código'}
      </button>
    </div>
  );
}

export default function InstallInstructions({ storeId, label }: Props) {
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const baseUrl = resolveWidgetBaseUrl();

  useEffect(() => {
    let alive = true;
    setLoading(true);
    (async () => {
      try {
        const { data, error } = await (supabase as any)
          .from('stores').select('security_token').eq('id', storeId).maybeSingle();
        if (error) throw new Error(error.message);
        if (alive) setToken(String(data?.security_token ?? '') || null);
      } catch (e) {
        if (alive) showError((e as Error).message);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [storeId]);

  return (
    <div className="space-y-3 text-sm text-[color:var(--sll-text)]">
      <div className="space-y-1.5">
        <p>Instale o SLL no Google Tag Manager da loja <strong>{label}</strong>. A verificação é automática: assim que o script carregar na loja, o canal é ativado sozinho.</p>
        <p className="rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] px-3 py-2 text-xs font-medium">
          <strong>Importante:</strong> a plataforma <strong>{label}</strong> precisa estar configurada com este mesmo contêiner do Google Tag Manager (GTM) instalado e publicado nela.
        </p>
      </div>

      {(!baseUrl || isLocalBaseUrl(baseUrl)) && (
        <div className="flex items-start gap-2 rounded-xl border border-[color:var(--sll-warning)] px-3 py-2 text-xs">
          <AlertTriangle size={15} className="mt-0.5 shrink-0 text-[color:var(--sll-warning)]" />
          <span>URL pública ausente. Configure <strong>VITE_WIDGET_PUBLIC_URL</strong> com o domínio público de produção antes de copiar os scripts.</span>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-4"><Loader2 size={18} className="animate-spin text-[color:var(--sll-b-brand)]" /></div>
      ) : !token ? (
        <p className="text-[color:var(--sll-warning)]">Não encontrei o token de segurança desta loja. Atualize a página e tente de novo.</p>
      ) : (
        <div className="space-y-3">
          <Block
            step={1}
            title="Script Principal (Widget)"
            steps={[
              'No GTM, crie uma tag do tipo "HTML Personalizado" e cole o código.',
              'Gatilho: All Pages (todas as páginas).',
            ]}
            code={buildLoaderSnippet(storeId, token, baseUrl)}
          />
          <Block
            step={2}
            title="Script de Rastreamento (Vendas) · recomendado"
            steps={[
              'Crie outra tag "HTML Personalizado" e cole o código.',
              'Gatilho: somente a página de Obrigado / Confirmação de Pedido.',
              'Salve, clique em Enviar e publique o contêiner.',
            ]}
            code={buildTrackingSnippet(storeId, token, baseUrl)}
          />
        </div>
      )}
    </div>
  );
}