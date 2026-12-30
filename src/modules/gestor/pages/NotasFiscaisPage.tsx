import { maskDocument } from '../utils/privacy';
import { useCallback, useEffect, useState } from 'react';
import { Eye, FileText, Loader2, MessageCircle, Plus, Printer, Settings } from 'lucide-react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useLoja } from '@/contexts/LojaContext';
import { cn } from '@/lib/utils';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, SllFilterBar, SllSearch, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllPager, SllTable } from '@/components/sll/SllTable';
import type { SllColumn } from '@/components/sll/SllTable';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { useGestorAccess } from '../hooks/useGestorAccess';
import { whatsappLink } from '../services/contato';
import { getCompany } from '../services/empresa';
import { isStoredXml, nfXmlDownloadUrl } from '../services/notasXml';
import {
  NF_PAGE_SIZE, NF_STATUSES, NF_STATUS_LABEL, brl, countByStatus, fmtDoc, fmtNumber,
  formatAccessKey, getNota, listNotas, onlyDigits,
} from '../services/notas';
import type { NfDetail, NfNota, NfStatus } from '../services/notas';
import {
  NotaDetailModal, NotaInutilizarModal, NotaRegisterModal, NotaSettingsModal, StatusBadge, fmtDay,
} from '../components/NotasModals';

const sb: any = supabase;
const AREA = 'notas_fiscais';

const actBtn =
  'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-b-tx-400)] transition-colors hover:bg-[color:var(--sll-b-brand-soft)] hover:text-[color:var(--sll-b-brand)] disabled:cursor-not-allowed disabled:opacity-40';

const whatsBtn =
  'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-emerald-600 transition-colors hover:bg-emerald-500/10 dark:text-emerald-400';

function nextDay(d: string): string {
  const t = new Date(d + 'T00:00:00');
  t.setDate(t.getDate() + 1);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
}

function escHtml(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildNotaPrintHtml(d: NfDetail): string {
  const { nota: n, items } = d;
  const rowsHtml = items.length > 0
    ? items.map((it) => `
        <tr>
          <td>${escHtml(it.sku || '-')}</td>
          <td>${escHtml(it.description)}</td>
          <td>${escHtml(it.ncm || '-')}</td>
          <td>${escHtml(it.cfop || '-')}</td>
          <td style="text-align:right">${escHtml(it.qty)}</td>
          <td style="text-align:right">${escHtml(brl(it.unit_price))}</td>
          <td style="text-align:right"><b>${escHtml(brl(it.total))}</b></td>
        </tr>`).join('')
    : `<tr><td colspan="7" style="text-align:center;color:#64748b;padding:14px">Nenhum item detalhado registrado nesta nota.</td></tr>`;

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Nota Fiscal ${escHtml(fmtNumber(n))}</title>
  <style>
    body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 24px; font-size: 12px; }
    .box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 12px 14px; margin-bottom: 12px; }
    .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
    h1 { font-size: 18px; margin: 0 0 4px; }
    .muted { color: #64748b; font-size: 11px; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-top: 8px; }
    .lbl { font-size: 10px; font-weight: bold; text-transform: uppercase; color: #64748b; }
    .val { font-size: 12px; font-weight: bold; margin-top: 2px; word-break: break-word; }
    .mono { font-family: Consolas, monospace; letter-spacing: 0.4px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
    th { background: #f8fafc; font-size: 11px; text-transform: uppercase; }
    @media print { body { margin: 12px; } }
  </style>
</head>
<body>
  <div class="box head">
    <div>
      <h1>DANFE · Documento Auxiliar da Nota Fiscal</h1>
      <div class="muted">Número / Série: <b>${escHtml(fmtNumber(n))}</b> · Situação: <b>${escHtml(NF_STATUS_LABEL[n.status])}</b></div>
    </div>
    <div style="text-align:right">
      <div class="lbl">Valor Total</div>
      <div style="font-size:18px;font-weight:bold">${escHtml(brl(n.total))}</div>
    </div>
  </div>

  <div class="box">
    <div class="grid">
      <div><div class="lbl">Destinatário</div><div class="val">${escHtml(n.recipient_name || '-')}</div></div>
      <div><div class="lbl">CPF / CNPJ</div><div class="val">${escHtml(n.recipient_document ? fmtDoc(n.recipient_document) : '-')}</div></div>
      <div><div class="lbl">Data de Emissão</div><div class="val">${escHtml(fmtDay(n.issued_at))}</div></div>
      <div><div class="lbl">Protocolo</div><div class="val">${escHtml(n.protocol || '-')}</div></div>
    </div>
    ${n.access_key ? `<div style="margin-top:10px"><div class="lbl">Chave de Acesso</div><div class="val mono">${escHtml(formatAccessKey(n.access_key))}</div></div>` : ''}
  </div>

  <div class="box">
    <div class="lbl">Itens da Nota Fiscal</div>
    <table>
      <thead>
        <tr>
          <th>SKU</th>
          <th>Descrição</th>
          <th>NCM</th>
          <th>CFOP</th>
          <th style="text-align:right">Qtd</th>
          <th style="text-align:right">Unitário</th>
          <th style="text-align:right">Total</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  </div>
</body>
</html>`;
}

type WhatsappItem = { qty: number; name: string; total?: number | null };

function buildNotaWhatsappText(
  n: NfNota,
  opts?: {
    company?: { name?: string | null; legal_name?: string | null; trade_name?: string | null; cnpj?: string | null } | null;
    orderNumber?: string | number | null;
    items?: WhatsappItem[];
    xmlLink?: string | null;
  },
): string {
  const first = String(n.recipient_name || '').trim().split(/\s+/)[0];
  const lines: string[] = [
    `Olá${first ? ', ' + first : ''}! Seguem os dados da sua Nota Fiscal *${fmtNumber(n)}*:`,
  ];

  const c = opts?.company;
  const companyName = String(c?.trade_name || c?.name || c?.legal_name || '').trim();
  const companyCnpj = c?.cnpj ? fmtDoc(c.cnpj) : '';
  if (companyName || companyCnpj) {
    lines.push('');
    if (companyName) lines.push(`*Emitente:* ${companyName}`);
    if (companyCnpj) lines.push(`*CNPJ:* ${companyCnpj}`);
  }

  lines.push('');
  lines.push('*Dados da Nota Fiscal:*');
  if (opts?.orderNumber) lines.push(`• Pedido: #${opts.orderNumber}`);
  lines.push(`• Número / Série: ${fmtNumber(n)}`);
  lines.push(`• Emissão: ${fmtDay(n.issued_at)}`);
  lines.push(`• Situação: ${NF_STATUS_LABEL[n.status]}`);
  if (n.recipient_name) lines.push(`• Destinatário: ${n.recipient_name}`);
  if (n.recipient_document) lines.push(`• CPF/CNPJ: ${fmtDoc(n.recipient_document)}`);
  lines.push(`• Valor Total: ${brl(n.total)}`);
  if (n.protocol) lines.push(`• Protocolo: ${n.protocol}`);
  if (n.access_key) lines.push(`• Chave de acesso: ${formatAccessKey(n.access_key)}`);

  const items = opts?.items ?? [];
  if (items.length > 0) {
    const maxItems = 12;
    lines.push('');
    lines.push('*Itens da compra:*');
    for (const it of items.slice(0, maxItems)) {
      const val = it.total != null ? ` — ${brl(it.total)}` : '';
      lines.push(`• ${it.qty}x ${it.name}${val}`);
    }
    if (items.length > maxItems) {
      lines.push(`• ... e mais ${items.length - maxItems} item(ns).`);
    }
  }

  if (n.danfe_url || opts?.xmlLink) {
    lines.push('');
    if (n.danfe_url) lines.push(`*DANFE (PDF):* ${n.danfe_url}`);
    if (opts?.xmlLink) lines.push(`*XML da Nota:* ${opts.xmlLink}`);
  }

  lines.push('');
  lines.push('Agradecemos pela preferência!');
  return lines.join('\n');
}

export default function NotasFiscaisPage() {
  const { storeId } = useLoja();
  const { can } = useGestorAccess();
  const canCreate = can(AREA, 'criar');
  const canEdit = can(AREA, 'editar');

  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<NfStatus | ''>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<NfNota[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<NfStatus, number> | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  const [phonesByNota, setPhonesByNota] = useState<Map<string, string>>(new Map());
  const [printingId, setPrintingId] = useState<string | null>(null);
  const [whatsLoadingId, setWhatsLoadingId] = useState<string | null>(null);
  const [whatsModal, setWhatsModal] = useState<{ nota: NfNota; phone: string; text: string } | null>(null);
  const [savingPhone, setSavingPhone] = useState(false);

  const [detailId, setDetailId] = useState<string | null>(null);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [inutOpen, setInutOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => { setQ(search); setPage(0); }, 350);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!storeId) return;
    let on = true;
    setLoading(true);
    listNotas(storeId, { search: q, status, from: from || null, to: to ? nextDay(to) : null, page })
      .then((r) => { if (on) { setRows(r.rows); setTotal(r.total); } })
      .catch((e) => { if (on) showError(e instanceof Error ? e.message : 'Erro ao carregar notas.'); })
      .finally(() => { if (on) setLoading(false); });
    return () => { on = false; };
  }, [storeId, q, status, from, to, page, tick]);

  useEffect(() => {
    if (!storeId) return;
    countByStatus(storeId).then(setCounts).catch(() => setCounts(null));
  }, [storeId, tick]);

  // Busca telefones/WhatsApp dos clientes vinculados às notas da página atual
  useEffect(() => {
    if (!storeId || rows.length === 0) {
      setPhonesByNota(new Map());
      return;
    }
    let alive = true;
    (async () => {
      try {
        const custIds = Array.from(new Set(rows.map((r) => r.customer_id).filter(Boolean))) as string[];
        const docs = Array.from(new Set(rows.map((r) => onlyDigits(r.recipient_document)).filter((d) => d.length >= 11)));
        const orderIds = Array.from(new Set(rows.map((r) => r.order_id).filter(Boolean))) as string[];

        const byCustId = new Map<string, string>();
        const byDoc = new Map<string, string>();
        const orderCustMap = new Map<string, string>();

        if (orderIds.length > 0) {
          const { data: ords } = await sb
            .from('orders')
            .select('id, customer_id, shipping_address')
            .in('id', orderIds);
          for (const o of ords ?? []) {
            if (o.customer_id) {
              orderCustMap.set(o.id, o.customer_id);
              if (!custIds.includes(o.customer_id)) custIds.push(o.customer_id);
            }
            const shipPhone = o.shipping_address?.phone;
            if (shipPhone && whatsappLink(shipPhone)) {
              byCustId.set(`order:${o.id}`, String(shipPhone));
            }
          }
        }

        if (custIds.length > 0) {
          const { data: custs } = await sb
            .from('customers')
            .select('id, phone, document')
            .in('id', custIds);
          for (const c of custs ?? []) {
            if (c.phone && whatsappLink(c.phone)) {
              byCustId.set(c.id, String(c.phone));
              const d = onlyDigits(c.document);
              if (d) byDoc.set(d, String(c.phone));
            }
          }
        }

        const missingDocs = docs.filter((d) => !byDoc.has(d));
        if (missingDocs.length > 0) {
          const { data: docCusts } = await sb
            .from('customers')
            .select('id, phone, document')
            .eq('store_id', storeId)
            .in('document', missingDocs);
          for (const c of docCusts ?? []) {
            if (c.phone && whatsappLink(c.phone)) {
              const d = onlyDigits(c.document);
              if (d) byDoc.set(d, String(c.phone));
            }
          }
        }

        if (!alive) return;
        const result = new Map<string, string>();
        for (const n of rows) {
          const doc = onlyDigits(n.recipient_document);
          const ordCustId = n.order_id ? orderCustMap.get(n.order_id) : undefined;
          const phone =
            (n.customer_id && byCustId.get(n.customer_id)) ||
            (ordCustId && byCustId.get(ordCustId)) ||
            (n.order_id && byCustId.get(`order:${n.order_id}`)) ||
            (doc && byDoc.get(doc)) ||
            '';
          if (phone) result.set(n.id, phone);
        }
        setPhonesByNota(result);
      } catch {
        if (alive) setPhonesByNota(new Map());
      }
    })();
    return () => { alive = false; };
  }, [storeId, rows]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  const pages = Math.max(1, Math.ceil(total / NF_PAGE_SIZE));

  const handlePrint = async (n: NfNota) => {
    if (n.danfe_url) {
      window.open(n.danfe_url, '_blank', 'noopener,noreferrer');
      return;
    }
    const w = window.open('', '_blank');
    if (!w) {
      showError('Libere os pop-ups do navegador para imprimir a nota fiscal.');
      return;
    }
    w.document.write('<p style="font-family:Arial;padding:24px">Preparando impressão da nota...</p>');
    setPrintingId(n.id);
    try {
      const detail = await getNota(n.id);
      w.document.open();
      w.document.write(buildNotaPrintHtml(detail));
      w.document.close();
      w.focus();
      w.print();
    } catch (e) {
      w.close();
      showError(e instanceof Error ? e.message : 'Não foi possível preparar a impressão da nota.');
    } finally {
      setPrintingId(null);
    }
  };

  const handleWhatsapp = async (n: NfNota) => {
    if (!storeId) return;
    setWhatsLoadingId(n.id);
    try {
      const [detail, compRes] = await Promise.all([
        getNota(n.id).catch(() => null),
        getCompany(storeId).catch(() => null),
      ]);

      let orderNumber: string | number | null = null;
      let items: WhatsappItem[] = (detail?.items ?? []).map((it) => ({
        qty: it.qty,
        name: it.description,
        total: it.total,
      }));

      if (n.order_id) {
        const { data: ord } = await sb
          .from('orders')
          .select('number')
          .eq('id', n.order_id)
          .maybeSingle();
        if (ord?.number) orderNumber = ord.number;

        if (items.length === 0) {
          const { data: oItems } = await sb
            .from('order_items')
            .select('name, qty, total')
            .eq('order_id', n.order_id);
          items = (oItems ?? []).map((it: any) => ({
            qty: Number(it.qty || 1),
            name: String(it.name || 'Item'),
            total: it.total != null ? Number(it.total) : null,
          }));
        }
      }

      let xmlLink: string | null = null;
      if (n.xml_url) {
        xmlLink = isStoredXml(n.xml_url)
          ? await nfXmlDownloadUrl(n.xml_url).catch(() => null)
          : n.xml_url;
      }

      const text = buildNotaWhatsappText(detail?.nota ?? n, {
        company: compRes?.company ?? null,
        orderNumber,
        items,
        xmlLink,
      });

      const knownPhone = phonesByNota.get(n.id) || '';
      const link = whatsappLink(knownPhone);
      if (link) {
        window.open(`${link}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
        return;
      }
      setWhatsModal({ nota: n, phone: '', text });
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Não foi possível montar a mensagem do WhatsApp.');
    } finally {
      setWhatsLoadingId(null);
    }
  };

  const confirmWhatsappSend = async () => {
    if (!whatsModal) return;
    const link = whatsappLink(whatsModal.phone);
    if (!link) {
      showError('Informe um WhatsApp válido com DDD (ex.: 45 99999-8888).');
      return;
    }
    const { nota, phone, text } = whatsModal;
    setSavingPhone(true);
    try {
      if (nota.customer_id) {
        await sb
          .from('customers')
          .update({ phone: phone.trim(), updated_at: new Date().toISOString() })
          .eq('id', nota.customer_id);
      }
      setPhonesByNota((prev) => {
        const next = new Map(prev);
        next.set(nota.id, phone.trim());
        return next;
      });
      window.open(`${link}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
      showSuccess('WhatsApp aberto com os dados da nota.');
      setWhatsModal(null);
    } catch {
      window.open(`${link}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
      setWhatsModal(null);
    } finally {
      setSavingPhone(false);
    }
  };

  const cols: SllColumn<NfNota>[] = [
    { key: 'number', header: 'Número', render: (n) => <span className="font-mono font-bold">{fmtNumber(n)}</span> },
    { key: 'issued', header: 'Emissão', render: (n) => fmtDay(n.issued_at) },
    {
      key: 'to', header: 'Destinatário', align: 'left',
      render: (n) => (
        <div>
          <div className="font-semibold text-[color:var(--sll-p-text)]">{n.recipient_name || '-'}</div>
          <div className="text-[11px] text-[color:var(--sll-b-tx-400)]">{n.recipient_document ? maskDocument(n.recipient_document) : ''}</div>
        </div>
      ),
    },
    { key: 'total', header: 'Valor', render: (n) => <b>{brl(n.total)}</b> },
    { key: 'channel', header: 'Canal', render: (n) => n.channel || '-' },
    { key: 'status', header: 'Situação', render: (n) => <StatusBadge s={n.status} /> },
    {
      key: 'actions', header: 'Ações', className: 'w-32',
      render: (n) => {
        const phone = phonesByNota.get(n.id);
        return (
          <div className="inline-flex items-center justify-center gap-1" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              title="Ver detalhes"
              aria-label="Ver detalhes"
              onClick={() => setDetailId(n.id)}
              className={actBtn}
            >
              <Eye size={16} />
            </button>
            <button
              type="button"
              title="Imprimir nota"
              aria-label="Imprimir nota"
              disabled={printingId === n.id}
              onClick={() => void handlePrint(n)}
              className={actBtn}
            >
              {printingId === n.id ? <Loader2 size={16} className="animate-spin" /> : <Printer size={16} />}
            </button>
            <button
              type="button"
              title={phone ? 'Enviar por WhatsApp (cadastrado)' : 'Enviar por WhatsApp para o cliente'}
              aria-label="Enviar por WhatsApp"
              disabled={whatsLoadingId === n.id}
              onClick={() => void handleWhatsapp(n)}
              className={whatsBtn}
            >
              {whatsLoadingId === n.id ? <Loader2 size={16} className="animate-spin" /> : <MessageCircle size={16} />}
            </button>
          </div>
        );
      },
    },
  ];

  if (!storeId) return null;

  return (
    <div className="space-y-5">
      <SllPageHeader
        title="Notas Fiscais"
        subtitle=""
        actions={
          <>
            {canCreate && (
              <button type="button" className={sllBtnPrimary} onClick={() => setRegisterOpen(true)}>
                <Plus size={15} /> Registrar nota
              </button>
            )}
            {canEdit && (
              <button type="button" className={sllBtnGhost} onClick={() => setInutOpen(true)}>
                <FileText size={15} /> Inutilizar numeração
              </button>
            )}
            {canEdit && (
              <Link to="/dashboard/modules/gestor/config-notas-fiscais" className={sllBtnGhost}>
                <Settings size={15} /> Configuração
              </Link>
            )}
          </>
        }
      />
      {/* ponto5-notas-checklist */}
      {!loading && total === 0 && (
        <div className="space-y-3 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[color:var(--sll-p-text)]">
                O que falta para emitir sua primeira Nota Fiscal
              </h2>
              <p className="mt-0.5 text-xs text-[color:var(--sll-b-tx-400)]">
                Conclua os 3 passos abaixo e faça um teste em homologação (Série 99) antes de emitir com valor fiscal.
              </p>
            </div>
            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-800">
              Em ativação
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="flex flex-col justify-between gap-2 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-3.5">
              <div>
                <p className="text-xs font-bold text-[color:var(--sll-p-text)]">1. Dados da Empresa (CNPJ e IE)</p>
                <p className="mt-0.5 text-xs text-[color:var(--sll-b-tx-400)]">Preencha CNPJ, Inscrição Estadual, endereço e regime tributário.</p>
              </div>
              <Link to="/dashboard/modules/gestor/empresa" className="inline-flex w-fit items-center rounded-lg bg-[color:var(--sll-b-brand)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[color:var(--sll-b-brand-hover)]">
                Configurar Empresa
              </Link>
            </div>
            <div className="flex flex-col justify-between gap-2 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-3.5">
              <div>
                <p className="text-xs font-bold text-[color:var(--sll-p-text)]">2. Certificado Digital A1</p>
                <p className="mt-0.5 text-xs text-[color:var(--sll-b-tx-400)]">Envie o arquivo .pfx/.p12 da empresa para assinar suas notas.</p>
              </div>
              <Link to="/dashboard/modules/gestor/config-certificado" className="inline-flex w-fit items-center rounded-lg bg-[color:var(--sll-b-brand)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[color:var(--sll-b-brand-hover)]">
                Enviar Certificado
              </Link>
            </div>
            <div className="flex flex-col justify-between gap-2 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-tbl-bg)] p-3.5">
              <div>
                <p className="text-xs font-bold text-[color:var(--sll-p-text)]">3. Série, Homologação e Auditoria</p>
                <p className="mt-0.5 text-xs text-[color:var(--sll-b-tx-400)]">Confira série, teste em homologação (Série 99) e copie a prova.</p>
              </div>
              <Link to="/dashboard/modules/gestor/config-notas-fiscais" className="inline-flex w-fit items-center rounded-lg bg-[color:var(--sll-b-brand)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[color:var(--sll-b-brand-hover)]">
                Configurar Notas
              </Link>
            </div>
          </div>
        </div>
      )}


      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        {NF_STATUSES.map((s) => {
          const on = status === s;
          return (
            <button
              key={s} type="button"
              onClick={() => { setStatus(on ? '' : s); setPage(0); }}
              className={cn(
                'cursor-pointer rounded-xl border bg-[color:var(--sll-b-bg-0)] p-3 text-left shadow-sm transition-colors',
                on
                  ? 'border-[color:var(--sll-b-brand)] ring-1 ring-[color:var(--sll-b-brand)]'
                  : 'border-[color:var(--sll-b-card-bd)] hover:border-[color:var(--sll-b-brand)]',
              )}
            >
              <div className="text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-b-tx-400)]">{NF_STATUS_LABEL[s]}</div>
              <div className="mt-1 text-xl font-extrabold text-[color:var(--sll-p-text)]">{counts ? counts[s] : '-'}</div>
            </button>
          );
        })}
      </div>

      <SllFilterBar>
        <SllSearch value={search} onChange={setSearch} placeholder="Destinatário, CPF/CNPJ, número ou chave" />
        <SllField label="De">
          <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(0); }} className={sllFieldCls} />
        </SllField>
        <SllField label="Até">
          <input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(0); }} className={sllFieldCls} />
        </SllField>
        <SllField label="Situação">
          <select value={status} onChange={(e) => { setStatus(e.target.value as NfStatus | ''); setPage(0); }} className={sllFieldCls}>
            <option value="">Todas</option>
            {NF_STATUSES.map((s) => <option key={s} value={s}>{NF_STATUS_LABEL[s]}</option>)}
          </select>
        </SllField>
      </SllFilterBar>

      <SllTable
        columns={cols} rows={rows} rowKey={(n) => n.id} loading={loading}
        onRowClick={(n) => setDetailId(n.id)}
        empty="Nenhuma nota fiscal encontrada."
      />
      <SllPager page={page} pages={pages} total={total} noun="nota(s)" onPage={setPage} />

      {detailId && <NotaDetailModal notaId={detailId} canEdit={canEdit} onClose={() => setDetailId(null)} onChanged={reload} />}
      {registerOpen && <NotaRegisterModal storeId={storeId} onClose={() => setRegisterOpen(false)} onSaved={reload} />}
      {inutOpen && <NotaInutilizarModal storeId={storeId} onClose={() => setInutOpen(false)} onSaved={reload} />}
      {settingsOpen && <NotaSettingsModal storeId={storeId} onClose={() => setSettingsOpen(false)} />}

      <SllModal
        open={!!whatsModal}
        onOpenChange={(o) => { if (!o && !savingPhone) setWhatsModal(null); }}
        title={whatsModal ? `Enviar nota ${fmtNumber(whatsModal.nota)} por WhatsApp` : 'Enviar por WhatsApp'}
        size="md"
        footer={
          <>
            <button type="button" disabled={savingPhone} onClick={() => setWhatsModal(null)} className={sllBtnGhost}>Cancelar</button>
            <button type="button" disabled={savingPhone} onClick={() => void confirmWhatsappSend()} className={sllBtnPrimary}>
              {savingPhone ? <Loader2 size={15} className="animate-spin" /> : <MessageCircle size={15} />}
              Abrir WhatsApp
            </button>
          </>
        }
      >
        {whatsModal && (
          <div className="space-y-3">
            <p className="text-xs text-[color:var(--sll-b-tx-400)]">
              O destinatário <b>{whatsModal.nota.recipient_name || 'Cliente'}</b> ainda não possui WhatsApp cadastrado. Informe o número abaixo para enviar{whatsModal.nota.customer_id ? ' e salvar no cadastro' : ''}:
            </p>
            <SllField label="WhatsApp com DDD *">
              <input
                type="tel"
                placeholder="(45) 99999-8888"
                value={whatsModal.phone}
                onChange={(e) => setWhatsModal((s) => (s ? { ...s, phone: e.target.value } : null))}
                className={sllFieldCls}
              />
            </SllField>
            <SllField label="Mensagem">
              <textarea
                rows={5}
                value={whatsModal.text}
                onChange={(e) => setWhatsModal((s) => (s ? { ...s, text: e.target.value } : null))}
                className={sllFieldCls}
              />
            </SllField>
          </div>
        )}
      </SllModal>
    </div>
  );
}









