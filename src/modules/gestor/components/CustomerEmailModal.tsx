import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Mail } from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { showError, showSuccess } from '@/utils/toast';
import type { CustomerRow } from '../services/clientes';

type Props = {
  customer: CustomerRow | null;
  onClose: () => void;
};

export default function CustomerEmailModal({ customer, onClose }: Props) {
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!customer) return;
    setSubject('');
    setBody(`Olá, ${customer.name.split(' ')[0]}!\n\n`);
    setCopied(false);
  }, [customer]);

  if (!customer || !customer.email) return null;

  const email = customer.email.trim();
  const gmailUrl =
    `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(email)}` +
    (subject.trim() ? `&su=${encodeURIComponent(subject.trim())}` : '') +
    (body.trim() ? `&body=${encodeURIComponent(body.trim())}` : '');

  const mailtoUrl =
    `mailto:${email}` +
    (subject.trim() || body.trim()
      ? `?${[
          subject.trim() ? `subject=${encodeURIComponent(subject.trim())}` : '',
          body.trim() ? `body=${encodeURIComponent(body.trim())}` : '',
        ]
          .filter(Boolean)
          .join('&')}`
      : '');

  const copyEmail = async () => {
    try {
      await navigator.clipboard.writeText(email);
      setCopied(true);
      showSuccess('E-mail copiado para a área de transferência.');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showError('Não foi possível copiar o e-mail.');
    }
  };

  return (
    <SllModal
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      title="Enviar e-mail ao cliente"
      size="md"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <a href={mailtoUrl} onClick={onClose} className={sllBtnGhost}>
            <Mail size={15} /> Abrir app de e-mail
          </a>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={onClose} className={sllBtnGhost}>
              Cancelar
            </button>
            <a
              href={gmailUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onClose}
              className={sllBtnPrimary}
            >
              <ExternalLink size={15} /> Abrir no Gmail
            </a>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] px-3.5 py-2.5">
          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-[color:var(--sll-p-text)]">{customer.name}</p>
            <p className="truncate font-mono text-xs text-[color:var(--sll-b-tx-400)]">{email}</p>
          </div>
          <button type="button" onClick={() => void copyEmail()} className={sllBtnGhost + ' shrink-0 !py-1.5 !text-xs'}>
            {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
            {copied ? 'Copiado' : 'Copiar'}
          </button>
        </div>

        <SllField label="Assunto (opcional)">
          <input
            className={sllFieldCls}
            placeholder="Ex.: Novidades da loja para você"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
          />
        </SllField>

        <SllField label="Mensagem (opcional)">
          <textarea rows={4} className={sllFieldCls} value={body} onChange={(e) => setBody(e.target.value)} />
        </SllField>
      </div>
    </SllModal>
  );
}
