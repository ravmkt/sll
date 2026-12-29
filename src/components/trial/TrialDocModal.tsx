import { useEffect, useState } from 'react';
import { Loader2, Search, ShieldCheck, X } from 'lucide-react';
import type { TrialDocMeta } from '@/services/subscriptions/startModuleTrial';

interface Props {
  open: boolean;
  allowCpf?: boolean;
  trialDays?: number;
  busy?: boolean;
  errorText?: string | null;
  onClose: () => void;
  onConfirm: (payload: { doc: string; legalName: string; docMeta: TrialDocMeta }) => void;
}

const onlyDigits = (v: string) => v.replace(/\D/g, '');

const maskCpf = (v: string) => {
  const d = onlyDigits(v).slice(0, 11);
  return d
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
};

const maskCnpj = (v: string) => {
  const d = onlyDigits(v).slice(0, 14);
  return d
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
};

function isValidDoc(raw: string): boolean {
  const d = onlyDigits(raw);
  if (/^(\d)\1+$/.test(d)) return false;
  if (d.length === 11) {
    let s = 0;
    for (let i = 0; i < 9; i++) s += Number(d[i]) * (10 - i);
    let r = (s * 10) % 11;
    if (r === 10) r = 0;
    if (r !== Number(d[9])) return false;
    s = 0;
    for (let i = 0; i < 10; i++) s += Number(d[i]) * (11 - i);
    r = (s * 10) % 11;
    if (r === 10) r = 0;
    return r === Number(d[10]);
  }
  if (d.length === 14) {
    const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let s = 0;
    for (let i = 0; i < 12; i++) s += Number(d[i]) * w1[i];
    let r = s % 11;
    if ((r < 2 ? 0 : 11 - r) !== Number(d[12])) return false;
    s = 0;
    for (let i = 0; i < 13; i++) s += Number(d[i]) * w2[i];
    r = s % 11;
    return (r < 2 ? 0 : 11 - r) === Number(d[13]);
  }
  return false;
}

export default function TrialDocModal({
  open,
  allowCpf = true,
  trialDays = 10,
  busy = false,
  errorText = null,
  onClose,
  onConfirm,
}: Props) {
  const [mode, setMode] = useState<'cnpj' | 'cpf'>('cnpj');
  const [doc, setDoc] = useState('');
  const [legalName, setLegalName] = useState('');
  const [docMeta, setDocMeta] = useState<TrialDocMeta>({});
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupMsg, setLookupMsg] = useState<string | null>(null);
  const [localErr, setLocalErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setDoc('');
      setLegalName('');
      setDocMeta({});
      setLookupMsg(null);
      setLocalErr(null);
      setMode('cnpj');
    }
  }, [open]);

  if (!open) return null;

  const lookupCnpj = async (raw: string) => {
    const d = onlyDigits(raw);
    if (d.length !== 14) return;
    if (!isValidDoc(d)) {
      setLocalErr('CNPJ inválido. Confira os números digitados.');
      return;
    }
    setLookupBusy(true);
    setLookupMsg(null);
    setLocalErr(null);
    try {
      const res = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${d}`);
      if (!res.ok) throw new Error('not_found');
      const j = await res.json();
      setLegalName(String(j.razao_social || j.nome_fantasia || '').trim());
      setDocMeta({
        cep: onlyDigits(String(j.cep || '')),
        street: String(j.logradouro || '').trim(),
        number: String(j.numero || '').trim(),
        complement: String(j.complemento || '').trim(),
        district: String(j.bairro || '').trim(),
        city: String(j.municipio || '').trim(),
        state: String(j.uf || '').trim().toUpperCase(),
        phone: onlyDigits(String(j.ddd_telefone_1 || '')),
        email: String(j.email || '').trim().toLowerCase(),
      });
      setLookupMsg('Dados localizados na Receita Federal.');
    } catch {
      setLookupMsg('Não foi possível consultar automaticamente. Você pode informar a razão social abaixo.');
    } finally {
      setLookupBusy(false);
    }
  };

  const handleDocChange = (val: string) => {
    setLocalErr(null);
    setLookupMsg(null);
    if (mode === 'cnpj') {
      const masked = maskCnpj(val);
      setDoc(masked);
      const d = onlyDigits(masked);
      if (d.length === 14) void lookupCnpj(d);
    } else {
      setDoc(maskCpf(val));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const d = onlyDigits(doc);
    if ((mode === 'cnpj' && d.length !== 14) || (mode === 'cpf' && d.length !== 11) || !isValidDoc(d)) {
      setLocalErr(mode === 'cnpj' ? 'Informe um CNPJ válido (14 dígitos).' : 'Informe um CPF válido (11 dígitos).');
      return;
    }
    if (legalName.trim().length < 3) {
      setLocalErr(mode === 'cnpj' ? 'Informe a razão social da empresa.' : 'Informe seu nome completo.');
      return;
    }
    setLocalErr(null);
    onConfirm({ doc: d, legalName: legalName.trim(), docMeta });
  };

  const shownErr = localErr || errorText;

  return (
    <div className="fixed inset-0 z-[210] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Informe CNPJ ou CPF para iniciar o teste grátis">
      <form onSubmit={handleSubmit} className="relative w-full max-w-md space-y-4 rounded-2xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface)] p-6 text-[color:var(--sll-text)] shadow-2xl">
        <button type="button" onClick={onClose} disabled={busy} aria-label="Fechar" className="absolute right-4 top-4 cursor-pointer text-[color:var(--sll-muted)] hover:text-[color:var(--sll-text)]">
          <X className="h-5 w-5" />
        </button>

        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-lg font-black leading-tight">Ativar teste grátis ({trialDays} dias)</h2>
            <p className="mt-0.5 text-xs text-[color:var(--sll-muted)]">
              Sem cartão. Pedimos o documento porque o teste é limitado a 1 por CNPJ/CPF e por loja.
            </p>
          </div>
        </div>

        {allowCpf && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => { setMode('cnpj'); setDoc(''); setLookupMsg(null); setLocalErr(null); }}
              className={mode === 'cnpj'
                ? 'flex-1 cursor-pointer rounded-lg border border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand)] px-3 py-2 text-xs font-bold text-white'
                : 'flex-1 cursor-pointer rounded-lg border border-[color:var(--sll-border)] px-3 py-2 text-xs font-semibold text-[color:var(--sll-text)]'}
            >
              CNPJ (Empresa)
            </button>
            <button
              type="button"
              onClick={() => { setMode('cpf'); setDoc(''); setLookupMsg(null); setLocalErr(null); }}
              className={mode === 'cpf'
                ? 'flex-1 cursor-pointer rounded-lg border border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand)] px-3 py-2 text-xs font-bold text-white'
                : 'flex-1 cursor-pointer rounded-lg border border-[color:var(--sll-border)] px-3 py-2 text-xs font-semibold text-[color:var(--sll-text)]'}
            >
              CPF (Pessoa Física)
            </button>
          </div>
        )}

        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-bold uppercase tracking-wide text-[color:var(--sll-muted)]">
              {mode === 'cnpj' ? 'CNPJ *' : 'CPF *'}
            </label>
            <div className="flex gap-2">
              <input
                inputMode="numeric"
                value={doc}
                disabled={busy}
                onChange={(e) => handleDocChange(e.target.value)}
                placeholder={mode === 'cnpj' ? '00.000.000/0000-00' : '000.000.000-00'}
                className="min-w-0 flex-1 rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface-2)] px-3 py-2.5 text-sm outline-none focus:border-[color:var(--sll-b-brand)]"
              />
              {mode === 'cnpj' && (
                <button
                  type="button"
                  disabled={lookupBusy || onlyDigits(doc).length !== 14}
                  onClick={() => void lookupCnpj(doc)}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-[color:var(--sll-border)] px-3 py-2 text-xs font-bold hover:border-[color:var(--sll-b-brand)] disabled:opacity-50"
                >
                  {lookupBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                  Buscar
                </button>
              )}
            </div>
            {lookupMsg && <p className="mt-1 text-[11px] text-[color:var(--sll-muted)]">{lookupMsg}</p>}
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold uppercase tracking-wide text-[color:var(--sll-muted)]">
              {mode === 'cnpj' ? 'Razão social *' : 'Nome completo *'}
            </label>
            <input
              value={legalName}
              disabled={busy}
              onChange={(e) => { setLegalName(e.target.value); setLocalErr(null); }}
              placeholder={mode === 'cnpj' ? 'Preenchida pela busca ou digite aqui' : 'Seu nome completo'}
              className="w-full rounded-xl border border-[color:var(--sll-border)] bg-[color:var(--sll-surface-2)] px-3 py-2.5 text-sm outline-none focus:border-[color:var(--sll-b-brand)]"
            />
          </div>
        </div>

        {shownErr && (
          <p className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
            {shownErr}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="cursor-pointer rounded-xl border border-[color:var(--sll-border)] px-4 py-2 text-xs font-bold text-[color:var(--sll-text)] hover:bg-[color:var(--sll-surface-2)]"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={busy || lookupBusy}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[color:var(--sll-b-brand)] px-4 py-2 text-xs font-bold text-white hover:bg-[color:var(--sll-b-brand-hover)] disabled:opacity-60"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Ativar teste grátis
          </button>
        </div>
      </form>
    </div>
  );
}
