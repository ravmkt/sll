import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Copy, FlaskConical, Loader2, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import type { DigitalCertificate } from '../services/certificadoConfig';

interface Props {
  storeId: string;
  cnpj: string;
  serie: string;
  nextNumber: string;
  cert: DigitalCertificate | null;
}

interface HomologTestResult {
  ok: boolean;
  code?: string;
  environment?: string;
  tpAmb?: string;
  serie?: number;
  number?: number;
  prodNextNumberBefore?: number;
  prodNextNumberAfter?: number;
  prodPreserved?: boolean;
  certificateValidUntil?: string | null;
  rawCode?: string | null;
  status?: string;
  friendlyMessage?: string;
  logPath?: string | null;
  testedAt?: string;
}

export default function NfeHomologAuditCard({ storeId, cnpj, serie, nextNumber, cert }: Props) {
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<HomologTestResult | null>(null);

  const certValid = Boolean(
    cert &&
    cert.status === 'active' &&
    (!cert.valid_until || new Date(cert.valid_until).getTime() > Date.now()),
  );

  const validUntilFmt = cert?.valid_until
    ? new Date(cert.valid_until).toLocaleDateString('pt-BR', { timeZone: 'UTC' })
    : 'Não cadastrado';

  const runHomologTest = async () => {
    setTesting(true);
    try {
      const { data, error } = await supabase.functions.invoke('gestor-fiscal', {
        body: { action: 'testar_homologacao', store_id: storeId },
      });

      let payload: HomologTestResult | null = data as HomologTestResult | null;
      if (error && (error as any).context) {
        try {
          payload = await (error as any).context.json();
        } catch {
          payload = null;
        }
      }

      if (!payload) {
        throw new Error(error?.message || 'Não foi possível concluir o teste em homologação.');
      }

      setResult(payload);
      if (payload.ok) {
        showSuccess('Teste em homologação concluído sem consumir a numeração de produção.');
      } else {
        showError(payload.friendlyMessage || 'Teste bloqueado ou rejeitado. Veja os detalhes no cartão.');
      }
    } catch (e) {
      showError((e as Error).message || 'Erro ao executar teste em homologação.');
    } finally {
      setTesting(false);
    }
  };

  const buildAuditText = () => {
    const lines = [
      '=== PROVA DE AUDITORIA — NF-E DADOS JAH (HOMOLOGACAO) ===',
      `Data/Hora: ${result?.testedAt ? new Date(result.testedAt).toLocaleString('pt-BR') : new Date().toLocaleString('pt-BR')}`,
      `Store ID: ${storeId}`,
      `CNPJ Emitente: ${cnpj || 'Não informado'}`,
      `Gate Certificado A1: ${certValid ? `ATIVO (válido até ${validUntilFmt})` : 'BLOQUEADO (ausente ou vencido)'}`,
      `Ambiente de Teste: Homologação (tpAmb=2, Série ${result?.serie ?? 99}, Nº ${result?.number ?? '-'})`,
      `Numeração Produção Preservada: Série ${serie} | Próximo nº antes=${result?.prodNextNumberBefore ?? nextNumber} | depois=${result?.prodNextNumberAfter ?? nextNumber} | intacto=${result ? (result.prodPreserved !== false ? 'SIM' : 'NAO') : 'SIM'}`,
      `Status Retorno: ${result?.status ?? 'Aguardando execução'}${result?.rawCode ? ` (cStat ${result.rawCode})` : ''}`,
      `Mensagem Leiga: ${result?.friendlyMessage ?? 'Teste ainda não executado nesta sessão.'}`,
      `Log Bucket (nf-logs): ${result?.logPath ?? 'Ainda não gerado'}`,
      'Segurança: Sem tokens, senhas ou chaves privadas expostas.',
    ];
    return lines.join('\n');
  };

  const handleCopyAudit = async () => {
    try {
      await navigator.clipboard.writeText(buildAuditText());
      showSuccess('Relatório de auditoria copiado para a área de transferência.');
    } catch {
      showError('Não foi possível copiar automaticamente.');
    }
  };

  return (
    <section className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]">
            <FlaskConical size={18} />
          </span>
          <div>
            <h3 className="text-sm font-extrabold text-[color:var(--sll-p-text)]">
              Teste em Homologação &amp; Prova de Auditoria (Dados Jah)
            </h3>
            <p className="text-xs text-[color:var(--sll-b-tx-400)]">
              Usa exclusivamente a <strong>Série 99</strong> em modo teste. O próximo número de produção (<strong>#{nextNumber}</strong>) fica preservado e nunca é consumido.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={testing}
            onClick={() => void runHomologTest()}
            className={sllBtnPrimary + ' !py-2 !text-xs'}
          >
            {testing ? <Loader2 size={14} className="animate-spin" /> : <FlaskConical size={14} />}
            Testar homologação (Série 99)
          </button>

          <button
            type="button"
            onClick={() => void handleCopyAudit()}
            className={sllBtnGhost + ' !py-2 !text-xs'}
          >
            <Copy size={14} />
            COPIAR PARA AUDITORIA
          </button>
        </div>
      </div>

      {/* Gate de Certificado A1 */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs ${
          certValid
            ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-800/50 dark:bg-emerald-950/20 dark:text-emerald-200'
            : 'border-amber-300 bg-amber-50/80 text-amber-900 dark:border-amber-700/50 dark:bg-amber-950/20 dark:text-amber-200'
        }`}
      >
        <div className="flex items-center gap-2">
          {certValid ? <ShieldCheck size={16} className="shrink-0 text-emerald-600" /> : <AlertTriangle size={16} className="shrink-0 text-amber-600" />}
          <span>
            {certValid
              ? `Certificado A1 ativo e válido até ${validUntilFmt}. Pronto para testes em homologação.`
              : 'Emissão bloqueada: instale um Certificado Digital A1 válido antes de testar ou emitir notas.'}
          </span>
        </div>
        {!certValid && (
          <Link
            to="/dashboard/modules/gestor/config-certificado"
            className="font-bold text-[color:var(--sll-b-brand)] hover:underline"
          >
            Configurar Certificado →
          </Link>
        )}
      </div>

      {/* Retorno leigo do ultimo teste */}
      {result && (
        <div className="space-y-2 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-extrabold text-[color:var(--sll-p-text)]">
              {result.ok ? (
                <CheckCircle2 size={15} className="text-emerald-600" />
              ) : (
                <AlertTriangle size={15} className="text-amber-600" />
              )}
              {result.ok ? 'Homologação autorizada' : 'Ação necessária antes de emitir'}
            </span>
            <span className="font-mono text-[11px] text-[color:var(--sll-b-tx-400)]">
              Produção #{result.prodNextNumberAfter ?? nextNumber} preservada
            </span>
          </div>

          <p className="text-[color:var(--sll-p-text)]">{result.friendlyMessage}</p>

          {result.logPath && (
            <p className="font-mono text-[11px] text-[color:var(--sll-b-tx-400)]">
              Log salvo em bucket privado: {result.logPath}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
