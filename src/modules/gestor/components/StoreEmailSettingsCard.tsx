import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, ChevronDown, ChevronUp, Loader2, Mail, Send, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { showError, showSuccess } from '@/utils/toast';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';

interface Props {
  storeId: string;
  canEdit: boolean;
}

type PresetKey = 'gmail' | 'zoho' | 'custom' | 'resend';

const PRESETS: Record<PresetKey, {
  label: string;
  mode: 'smtp' | 'resend';
  host: string;
  port: number;
  secure: boolean;
}> = {
  gmail: { label: 'Google Workspace / Gmail', mode: 'smtp', host: 'smtp.gmail.com', port: 587, secure: false },
  zoho: { label: 'Zoho Mail', mode: 'smtp', host: 'smtp.zoho.com', port: 465, secure: true },
  custom: { label: 'Hospedagem própria', mode: 'smtp', host: '', port: 587, secure: false },
  resend: { label: 'Resend (API Key própria)', mode: 'resend', host: '', port: 587, secure: false },
};

const fieldCls =
  'w-full rounded-lg border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)] px-3 py-2 text-sm text-[color:var(--sll-b-tx-100)] outline-none focus:border-[color:var(--sll-b-brand)]';

async function invokeEmail<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('store-email-manage', { body });
  if (error) {
    let msg = error.message || 'Erro ao comunicar com o servidor.';
    try {
      const b = await error.context?.json?.();
      if (b?.error) msg = String(b.error);
    } catch { /* sem JSON */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(String(data.error));
  return data as T;
}

export default function StoreEmailSettingsCard({ storeId, canEdit }: Props) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [preset, setPreset] = useState<PresetKey>('gmail');
  const [host, setHost] = useState('smtp.gmail.com');
  const [port, setPort] = useState(587);
  const [secure, setSecure] = useState(false);
  const [username, setUsername] = useState('');
  const [secret, setSecret] = useState('');
  const [hasSecret, setHasSecret] = useState(false);
  const [fromName, setFromName] = useState('');
  const [fromEmail, setFromEmail] = useState('');
  const [replyTo, setReplyTo] = useState('');
  const [testTo, setTestTo] = useState('');
  const [lastTest, setLastTest] = useState<{ at: string | null; ok: boolean | null; error: string | null }>({
    at: null, ok: null, error: null,
  });

  const load = useCallback(async () => {
    if (!storeId) return;
    setLoading(true);
    try {
      const res = await invokeEmail<{ settings: any; has_secret: boolean; logs: any[] }>({
        action: 'get',
        store_id: storeId,
      });
      setHasSecret(res.has_secret);
      if (res.settings) {
        const p = (res.settings.provider_preset as PresetKey) || 'custom';
        setPreset(PRESETS[p] ? p : 'custom');
        setHost(res.settings.host || '');
        setPort(Number(res.settings.port) || 587);
        setSecure(Boolean(res.settings.secure));
        setUsername(res.settings.username || '');
        setFromName(res.settings.from_name || '');
        setFromEmail(res.settings.from_email || '');
        setReplyTo(res.settings.reply_to || '');
        setTestTo(res.settings.from_email || '');
        setLastTest({
          at: res.settings.last_test_at,
          ok: res.settings.last_test_ok,
          error: res.settings.last_test_error,
        });
      }
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    void load();
  }, [load]);

  function applyPreset(key: PresetKey) {
    setPreset(key);
    const p = PRESETS[key];
    if (p.mode === 'smtp') {
      if (p.host) setHost(p.host);
      setPort(p.port);
      setSecure(p.secure);
    }
  }

  async function handleSave() {
    setSaving(true);
    try {
      await invokeEmail({
        action: 'upsert',
        store_id: storeId,
        mode: PRESETS[preset].mode,
        provider_preset: preset,
        host,
        port,
        secure,
        username,
        secret: secret || undefined,
        from_name: fromName,
        from_email: fromEmail,
        reply_to: replyTo || fromEmail,
        is_active: true,
      });
      setSecret('');
      showSuccess('Preferências de e-mail da loja salvas.');
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    setTesting(true);
    try {
      const res = await invokeEmail<{ ok: boolean; to: string }>({
        action: 'test',
        store_id: storeId,
        to: testTo || replyTo || fromEmail,
      });
      showSuccess(`E-mail de teste enviado para ${res.to}.`);
      await load();
    } catch (e) {
      showError((e as Error).message);
      await load();
    } finally {
      setTesting(false);
    }
  }

  const activePreset = PRESETS[preset];

  return (
    <div className="space-y-4 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Mail size={18} className="text-[color:var(--sll-b-brand)]" />
          <div>
            <h3 className="text-sm font-bold text-[color:var(--sll-b-tx-100)]">E-mail de envio da loja</h3>
            <p className="text-xs text-[color:var(--sll-text-muted)]">
              O SLL Hub envia os avisos de pedido e rastreio automaticamente com o nome da sua loja, sem configuração técnica.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
          <ShieldCheck size={13} /> Envio automático ativo
        </span>
      </div>

      {loading ? (
        <div className="py-6 text-center text-xs text-[color:var(--sll-text-muted)]">
          <Loader2 size={16} className="mx-auto mb-1 animate-spin" /> Carregando...
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[color:var(--sll-b-tx-200)]">
                Nome da loja exibido nos e-mails
              </label>
              <input
                className={fieldCls}
                value={fromName}
                onChange={(e) => setFromName(e.target.value)}
                placeholder="Ex.: Minha Loja"
                disabled={!canEdit}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[color:var(--sll-b-tx-200)]">
                E-mail da loja para respostas dos clientes *
              </label>
              <input
                className={fieldCls}
                value={replyTo || fromEmail}
                onChange={(e) => {
                  setReplyTo(e.target.value);
                  if (!showAdvanced) setFromEmail(e.target.value);
                }}
                placeholder="contato@sualoja.com.br"
                disabled={!canEdit}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--sll-b-bd-200)] pt-3">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[color:var(--sll-muted)] hover:text-[color:var(--sll-b-brand)]"
            >
              {showAdvanced ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              Configurações avançadas (opcional — servidor próprio)
            </button>

            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={!canEdit || saving}
              className={sllBtnPrimary}
            >
              {saving && <Loader2 size={14} className="animate-spin" />} Salvar e-mail
            </button>
          </div>

          {showAdvanced && (
            <div className="space-y-3 rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] p-4">
              <p className="text-xs text-[color:var(--sll-text-muted)]">
                Use esta área apenas se o seu time técnico quiser enviar pelo seu próprio provedor de e-mail.
              </p>

              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(PRESETS) as PresetKey[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => applyPreset(key)}
                    className={
                      'rounded-full border px-3 py-1 text-xs font-semibold transition ' +
                      (preset === key
                        ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]'
                        : 'border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-0)] text-[color:var(--sll-b-tx-200)]')
                    }
                  >
                    {PRESETS[key].label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[color:var(--sll-b-tx-200)]">E-mail remetente</label>
                  <input className={fieldCls} value={fromEmail} onChange={(e) => setFromEmail(e.target.value)} placeholder="pedidos@sualoja.com.br" disabled={!canEdit} />
                </div>
                {activePreset.mode === 'smtp' && (
                  <>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[color:var(--sll-b-tx-200)]">Servidor de saída</label>
                      <input className={fieldCls} value={host} onChange={(e) => setHost(e.target.value)} placeholder="mail.sualoja.com.br" disabled={!canEdit} />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[color:var(--sll-b-tx-200)]">Porta</label>
                        <input
                          type="number"
                          className={fieldCls}
                          value={port}
                          onChange={(e) => {
                            const p = Number(e.target.value) || 587;
                            setPort(p);
                            if (p === 465) setSecure(true);
                            if (p === 587) setSecure(false);
                          }}
                          disabled={!canEdit}
                        />
                      </div>
                      <div className="flex items-end pb-2">
                        <label className="flex cursor-pointer items-center gap-2 text-xs text-[color:var(--sll-b-tx-200)]">
                          <input type="checkbox" checked={secure} onChange={(e) => setSecure(e.target.checked)} disabled={!canEdit} />
                          SSL direto (465)
                        </label>
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[color:var(--sll-b-tx-200)]">Usuário</label>
                      <input className={fieldCls} value={username} onChange={(e) => setUsername(e.target.value)} placeholder="pedidos@sualoja.com.br" disabled={!canEdit} />
                    </div>
                  </>
                )}
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[color:var(--sll-b-tx-200)]">
                    {activePreset.mode === 'resend' ? 'Chave API do Resend' : 'Chave / senha de envio'}
                    {hasSecret ? ' (salva — preencha só para trocar)' : ''}
                  </label>
                  <input
                    type="password"
                    className={fieldCls}
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                    placeholder="••••••••••••"
                    disabled={!canEdit}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--sll-b-bd-200)] pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    className={fieldCls + ' w-60'}
                    value={testTo}
                    onChange={(e) => setTestTo(e.target.value)}
                    placeholder="E-mail para receber o teste"
                    disabled={!canEdit}
                  />
                  <button type="button" onClick={() => void handleTest()} disabled={!canEdit || testing} className={sllBtnGhost}>
                    {testing ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Testar envio
                  </button>
                </div>
                {lastTest.at && (
                  <span
                    className={
                      'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ' +
                      (lastTest.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700')
                    }
                  >
                    {lastTest.ok ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
                    {lastTest.ok ? 'Teste aprovado' : 'Falha no último teste'}
                  </span>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
