function isValidCpfCnpj(raw: string): boolean | null {
  const d = raw.replace(/\D/g, '');
  if (!d) return null;
  if (d.length === 11) {
    if (/^(\d)\1{10}$/.test(d)) return false;
    let sum = 0;
    for (let i = 0; i < 9; i++) sum += Number(d[i]) * (10 - i);
    let r = (sum * 10) % 11;
    if (r === 10) r = 0;
    if (r !== Number(d[9])) return false;
    sum = 0;
    for (let i = 0; i < 10; i++) sum += Number(d[i]) * (11 - i);
    r = (sum * 10) % 11;
    if (r === 10) r = 0;
    return r === Number(d[10]);
  }
  if (d.length === 14) {
    if (/^(\d)\1{13}$/.test(d)) return false;
    const calc = (len: number) => {
      let sum = 0;
      let pos = len - 7;
      for (let i = len; i >= 1; i--) {
        sum += Number(d[len - i]) * pos--;
        if (pos < 2) pos = 9;
      }
      const res = sum % 11;
      return res < 2 ? 0 : 11 - res;
    };
    return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
  }
  return null;
}
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AlertTriangle, ExternalLink, Loader2, X } from 'lucide-react';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllTable } from '@/components/sll/SllTable';
import type { SllColumn } from '@/components/sll/SllTable';
import {
  brl, findDuplicateCustomer, fmtDate, getCustomer, getCustomerOrders, getCustomerProducts, saveCustomer,
} from '../services/clientes';
import type { CustomerFull, CustomerOrder, CustomerProduct, DuplicateCustomerMatch } from '../services/clientes';
import { addCustomProfession, DEFAULT_PROFESSION_TAGS, deleteProfessionTag, listCustomerTags, listProfessionTags, renameProfessionTag } from '../services/clientes-tags';
import CategoryTagPicker from './CategoryTagPicker';
import { useGestorAccess } from '../hooks/useGestorAccess';

type Form = Omit<CustomerFull, 'id' | 'source_platform'>;

const EMPTY: Form = {
  name: '', email: '', phone: '', document: '', birth_date: '', zip: '', street: '', number: '', complement: '',
  district: '', city: '', state: '', tags: [], notes: '', accepts_marketing: false, accepts_whatsapp: false,
  profession: '', social_links: {},
};

const toForm = (c: CustomerFull): Form => ({
  name: c.name, email: c.email ?? '', phone: c.phone ?? '', document: c.document ?? '', birth_date: c.birth_date ?? '',
  zip: c.zip ?? '', street: c.street ?? '', number: c.number ?? '', complement: c.complement ?? '', district: c.district ?? '',
  city: c.city ?? '', state: c.state ?? '', tags: [...(c.tags ?? [])], notes: c.notes ?? '',
  accepts_marketing: c.accepts_marketing, accepts_whatsapp: c.accepts_whatsapp,
  profession: c.profession ?? '', social_links: { ...(c.social_links ?? {}) },
});

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
      <h3 className="mb-3 text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">{title}</h3>
      {children}
    </section>
  );
}

function Info({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'sm:col-span-2' : ''}>
      <dt className="text-[11px] font-bold text-[color:var(--sll-b-tx-400)]">{label}</dt>
      <dd className="text-sm text-[color:var(--sll-p-text)]">{children}</dd>
    </div>
  );
}

const PRODUCT_COLS: SllColumn<CustomerProduct>[] = [
  {
    key: 'p', header: 'Produto', align: 'left',
    render: (p) => (
      <>
        <span className="font-bold text-[color:var(--sll-p-text)]">{p.name}</span>
        {p.sku && <span className="ml-1 text-[11px] text-[color:var(--sll-b-tx-400)]">{p.sku}</span>}
      </>
    ),
  },
  { key: 'q', header: 'Qtd', align: 'right', render: (p) => <span className="font-mono">{p.qty}</span> },
  { key: 'o', header: 'Pedidos', align: 'right', render: (p) => <span className="font-mono">{p.orders_count}</span> },
  { key: 't', header: 'Total', align: 'right', render: (p) => <span className="font-mono font-bold">{brl(p.total)}</span> },
  { key: 'u', header: 'Última', render: (p) => <span className="text-[color:var(--sll-text-muted)]">{fmtDate(p.last_purchase_at)}</span> },
];

const ORDER_COLS: SllColumn<CustomerOrder>[] = [
  { key: 'n', header: 'Pedido', render: (o) => <span className="font-bold">#{o.number ?? '-'}</span> },
  { key: 'd', header: 'Data', render: (o) => <span className="text-[color:var(--sll-text-muted)]">{fmtDate(o.created_at)}</span> },
  { key: 's', header: 'Status', render: (o) => <span>{o.canceled_at ? 'cancelado' : o.status ?? '-'}</span> },
  { key: 'pg', header: 'Pagamento', render: (o) => <span className="text-[color:var(--sll-text-muted)]">{o.payment_status ?? '-'}</span> },
  { key: 't', header: 'Total', align: 'right', render: (o) => <span className="font-mono font-bold">{brl(o.total)}</span> },
];

const SOCIALS: { key: string; label: string; placeholder: string }[] = [
  { key: 'instagram', label: 'Instagram', placeholder: '@usuario ou link' },
  { key: 'tiktok', label: 'TikTok', placeholder: '@usuario ou link' },
  { key: 'facebook', label: 'Facebook', placeholder: 'link do perfil' },
  { key: 'linkedin', label: 'LinkedIn', placeholder: 'link do perfil' },
  { key: 'site', label: 'Site', placeholder: 'https://...' },
];

function socialHref(key: string, v: string): string | null {
  const s = v.trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  const h = s.replace(/^@/, '');
  if (!/^[\w.]+$/.test(h)) return null;
  if (key === 'instagram') return 'https://instagram.com/' + h;
  if (key === 'tiktok') return 'https://tiktok.com/@' + h;
  return null;
}

type Props = {
  storeId: string;
  customerId: string | null;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  requiredFields?: { name?: boolean; cpf?: boolean; whatsapp?: boolean; email?: boolean; address?: boolean };
  onSelectCustomer?: (id: string) => void;
};

export default function CustomerDialog({ storeId, customerId, open, onClose, onSaved, onSelectCustomer, requiredFields }: Props) {
  const { can: allow } = useGestorAccess();
  const [activeId, setActiveId] = useState<string | null>(customerId);
  const [cust, setCust] = useState<CustomerFull | null>(null);
  const [products, setProducts] = useState<CustomerProduct[]>([]);
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [allTags, setAllTags] = useState<string[]>([]);
  const [professionTags, setProfessionTags] = useState<Array<{ name: string; count: number }>>(
    DEFAULT_PROFESSION_TAGS.map((name) => ({ name, count: 0 }))
  );
  const [newProfName, setNewProfName] = useState('');
  const [editingProf, setEditingProf] = useState<string | null>(null);
  const [editingProfVal, setEditingProfVal] = useState('');
  const [profDropdownOpen, setProfDropdownOpen] = useState(false);
  const [profToDelete, setProfToDelete] = useState<{ name: string; count: number } | null>(null);
  const profBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!profDropdownOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (profBoxRef.current && !profBoxRef.current.contains(e.target as Node)) {
        setProfDropdownOpen(false);
        setEditingProf(null);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [profDropdownOpen]);
  const [form, setForm] = useState<Form>(EMPTY);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [duplicate, setDuplicate] = useState<DuplicateCustomerMatch | null>(null);
  // dup-realtime-check: cruza CPF/CNPJ, WhatsApp e e-mail em tempo real ao criar cliente
  useEffect(() => {
    if (!open || !storeId || activeId || !editing) return;
    const docDigits = (form.document || '').replace(/\D/g, '');
    const phoneDigits = (form.phone || '').replace(/\D/g, '');
    const emailVal = (form.email || '').trim();
    const hasDoc = docDigits.length === 11 || docDigits.length === 14;
    const hasPhone = phoneDigits.length >= 10;
    const hasEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal);
    if (!hasDoc && !hasPhone && !hasEmail) return;

    const timer = setTimeout(() => {
      void findDuplicateCustomer(storeId, {
        document: hasDoc ? form.document : undefined,
        phone: hasPhone ? form.phone : undefined,
        email: hasEmail ? emailVal : undefined,
      } as any)
        .then((dup) => {
          if (dup) setDuplicate(dup);
        })
        .catch(() => {});
    }, 550);

    return () => clearTimeout(timer);
  }, [open, storeId, activeId, editing, form.document, form.phone, form.email]);

  const docValid = isValidCpfCnpj(form.document);

  // Busca automatica de endereco ao preencher CEP (8 digitos)
  useEffect(() => {
    if (!open || !editing) return;
    const digits = String(form.zip ?? '').replace(/\D/g, '');
    if (digits.length !== 8) return;
    let cancelled = false;
    fetch(`https://viacep.com.br/ws/${digits}/json/`)
      .then((r) => r.json())
      .then((d: { erro?: boolean; logradouro?: string; bairro?: string; localidade?: string; uf?: string }) => {
        if (cancelled || !d || d.erro) return;
        setForm((prev) => ({
          ...prev,
          street: prev.street || d.logradouro || '',
          district: prev.district || d.bairro || '',
          city: d.localidade || prev.city,
          state: d.uf || prev.state,
        }));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [open, editing, form.zip]);

  useEffect(() => {
    setActiveId(customerId);
  }, [customerId, open]);

  useEffect(() => {
    if (!open) return;
    setErr('');
    setDuplicate(null);
    listProfessionTags(storeId)
      .then((list) => setProfessionTags(list))
      .catch(() => {});
    listCustomerTags(storeId)
      .then((list) => setAllTags(list.map((t) => t.tag)))
      .catch(() => { /* segue sem sugestões */ });

    if (!activeId) { setCust(null); setProducts([]); setOrders([]); setForm(EMPTY); setEditing(true); return; }
    setEditing(false);
    setCust(null);
    (async () => {
      try {
        const [c, p, o] = await Promise.all([getCustomer(activeId), getCustomerProducts(activeId), getCustomerOrders(activeId)]);
        setCust(c); setProducts(p); setOrders(o); setForm(toForm(c));
      } catch (e: any) { setErr(e?.message ?? 'Erro ao carregar'); }
    })();
  }, [open, activeId, storeId]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setDuplicate(null);
    setForm((f) => ({ ...f, [k]: v }));
  };
  const setSocial = (k: string, v: string) =>
    setForm((f) => ({ ...f, social_links: { ...(f.social_links ?? {}), [k]: v } }));

  const removeTag = (tagToRemove: string) =>
    set('tags', form.tags.filter((t) => t.trim().toLowerCase() !== tagToRemove.trim().toLowerCase()));

  const submit = async () => {
    setErr('');
    setDuplicate(null);

    if (!form.name.trim()) {
      setErr('Informe o nome do cliente.');
      return;
    }

    const phoneDigits = (form.phone ?? '').replace(/\D/g, '');
    const docDigits = (form.document ?? '').replace(/\D/g, '');

    if (!activeId && !phoneDigits && !docDigits) {
      setErr('Informe o WhatsApp ou o CPF/CNPJ do cliente (pelo menos um é obrigatório).');
      return;
    }
    if (phoneDigits && phoneDigits.length < 10) {
      setErr('WhatsApp inválido. Informe DDD + número (ex.: 45 99999-8888).');
      return;
    }
    if (docDigits && (docDigits.length < 9 || docDigits.length > 14)) {
      setErr('CPF/CNPJ inválido. Informe 11 dígitos para CPF ou 14 dígitos para CNPJ.');
      return;
    }

    setBusy(true);
    try {
      const dup = await findDuplicateCustomer(storeId, {
        phone: form.phone,
        document: form.document,
        excludeId: activeId,
      });

      if (dup) {
        setDuplicate(dup);
        const fields = dup.matchedBy
          .map((m) => (m === 'document' ? 'CPF/CNPJ' : 'WhatsApp'))
          .join(' e ');
        setErr(`Já existe um cliente cadastrado com este ${fields}.`);
        return;
      }

      const savedRes = await saveCustomer(storeId, activeId, form, cust);
      const savedId = typeof savedRes === 'string' ? savedRes : (savedRes as any)?.id ?? activeId ?? '';
      if (onSelectCustomer && savedId) {
        onSelectCustomer({
          id: savedId,
          name: form.name.trim(),
          phone: form.phone?.trim() || null,
          document: form.document?.trim() || null,
          email: form.email?.trim() || null,
        } as any);
      }
      onSaved();
      onClose();
    } catch (e: any) {
      setErr(e?.message ?? 'Erro ao salvar');
    } finally {
      setBusy(false);
    }
  };

  const openExistingDuplicate = (id: string) => {
    setDuplicate(null);
    setErr('');
    setActiveId(id);
    onSelectCustomer?.(id);
  };

  const input = (label: string, k: keyof Form, type = 'text', cls = '', placeholder = '') => (
    <SllField label={label} className={cls}>
      <input
        type={type}
        placeholder={placeholder}
        className={sllFieldCls}
        value={String(form[k] ?? '')}
        onChange={(e) => set(k, e.target.value as any)}
      />
    </SllField>
  );

  const addr = cust
    ? [cust.street, cust.number, cust.complement, cust.district, cust.city && cust.state ? cust.city + '/' + cust.state : cust.city, cust.zip].filter(Boolean).join(', ')
    : '';

  const title = activeId ? (editing ? 'Editar cliente' : cust?.name ?? 'Cliente') : 'Novo cliente';
  const check = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]';

  const footer = editing ? (
    <>
      <button type="button" disabled={busy} onClick={() => (activeId ? setEditing(false) : onClose())} className={sllBtnGhost}>Cancelar</button>
      <button type="button" disabled={busy} onClick={() => void submit()} className={sllBtnPrimary}>
        {busy && <Loader2 size={15} className="animate-spin" />}{busy ? 'Salvando...' : 'Salvar'}
      </button>
    </>
  ) : (
    <>
      <button type="button" onClick={onClose} className={sllBtnGhost}>Fechar</button>
      {cust && allow('clientes', 'editar') && (
        <button type="button" onClick={() => setEditing(true)} className={sllBtnPrimary}>Editar</button>
      )}
    </>
  );

  return (
    <>
    <SllModal open={open} onOpenChange={(v) => { if (!v) onClose(); }} title={title} size="lg" footer={footer}>
      <div className="space-y-4">
        {err && !duplicate && (
          <p className="rounded-xl border border-[color:var(--sll-danger)] bg-[color:var(--sll-surface-2)] px-4 py-2 text-sm font-medium text-[color:var(--sll-danger)]">
            {err}
          </p>
        )}

        {editing ? (
          <>
            <Card title="Dados">
              <div className="grid gap-3 sm:grid-cols-12">
                {input('Nome *', 'name', 'text', 'sm:col-span-6', 'Nome completo do cliente')}
                <div className="sm:col-span-3">
                  {input(activeId ? 'CPF / CNPJ' : 'CPF / CNPJ *', 'document', 'text', '', 'Somente números ou formatado')}
                  {docValid === false && (
                    <p className="mt-1 text-[11px] font-semibold text-rose-500">
                      {(form.document || '').replace(/\D/g, '').length === 14 ? 'CNPJ inválido' : 'CPF inválido'}
                    </p>
                  )}
                  {docValid === true && (
                    <p className="mt-1 text-[11px] font-semibold text-emerald-600">
                      {(form.document || '').replace(/\D/g, '').length === 14 ? 'CNPJ válido' : 'CPF válido'}
                    </p>
                  )}
                </div>
                {input('Nascimento', 'birth_date', 'date', 'sm:col-span-3')}
                {input(activeId ? 'Telefone / WhatsApp' : 'Telefone / WhatsApp *', 'phone', 'text', 'sm:col-span-6', '(45) 99999-8888')}
                {input('E-mail', 'email', 'email', 'sm:col-span-6', 'cliente@email.com')}
              </div>
            </Card>
            <Card title="Endereço">
              <div className="grid gap-3 sm:grid-cols-2">
                {input('CEP', 'zip')}
                {input('Rua', 'street')}
                {input('Número', 'number')}
                {input('Complemento', 'complement')}
                {input('Bairro', 'district')}
                {input('Cidade', 'city')}
                {input('UF', 'state')}
              </div>
            </Card>
            <Card title="Perfil e observações">
              <div className="grid gap-3">
                <div ref={profBoxRef} className="sm:col-span-2 space-y-1.5 relative">
                  <label className="block text-xs font-bold text-[color:var(--sll-b-tx-700)]">Profissão (tag)</label>

                  {form.profession && (
                    <div className="flex flex-wrap gap-1.5">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] px-2.5 py-0.5 text-xs font-semibold text-[color:var(--sll-b-brand)]">
                        {form.profession}
                        <button
                          type="button"
                          title="Remover profissão deste cliente"
                          className="cursor-pointer text-xs leading-none opacity-80 hover:opacity-100"
                          onClick={() => set('profession', '')}
                        >×</button>
                      </span>
                    </div>
                  )}

                  <div className="flex gap-1.5">
                    <input
                      className="flex-1 rounded-lg border border-[color:var(--sll-b-card-bd)] bg-transparent px-2.5 py-1.5 text-xs outline-none focus:border-[color:var(--sll-b-brand)]"
                      placeholder="Clique para escolher ou digite uma profissão..."
                      value={newProfName}
                      onFocus={() => setProfDropdownOpen(true)}
                      
                      onChange={(e) => {
                        setNewProfName(e.target.value);
                        setProfDropdownOpen(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const next = newProfName.trim();
                          if (!next) return;
                          if (!professionTags.some((p) => p.name.toLowerCase() === next.toLowerCase())) {
                            setProfessionTags((prev) => [...prev, { name: next, count: 0 }].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')));
                          }
                          set('profession', next);
                          if (!form.tags.some((t) => t.trim().toLowerCase() === next.toLowerCase())) {
                            set('tags', [...form.tags, next]);
                          }
                          setNewProfName('');
                          setProfDropdownOpen(false);
                        } else if (e.key === 'Escape') {
                          setProfDropdownOpen(false);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="cursor-pointer rounded-lg border border-[color:var(--sll-b-card-bd)] px-2.5 py-1.5 text-xs font-semibold hover:bg-[color:var(--sll-b-brand-soft)]"
                      onClick={() => {
                        const next = newProfName.trim();
                        if (!next) {
                          setProfDropdownOpen((v) => !v);
                          return;
                        }
                        if (!professionTags.some((p) => p.name.toLowerCase() === next.toLowerCase())) {
                          setProfessionTags((prev) => [...prev, { name: next, count: 0 }].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')));
                        }
                        set('profession', next);
                        if (!form.tags.some((t) => t.trim().toLowerCase() === next.toLowerCase())) {
                          set('tags', [...form.tags, next]);
                        }
                        setNewProfName('');
                        setProfDropdownOpen(false);
                      }}
                    >
                      {newProfName.trim() ? '+ Criar' : '▾'}
                    </button>
                  </div>

                  {profDropdownOpen && (
                    <div
                      
                      className="absolute left-0 right-0 z-50 mt-1 max-h-52 overflow-auto rounded-xl border border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-bg-0,#ffffff)] p-1 shadow-xl"
                    >
                      {professionTags
                        .filter((pt) => !newProfName.trim() || pt.name.toLowerCase().includes(newProfName.trim().toLowerCase()))
                        .map((pt) => {
                          const active = String(form.profession ?? '').trim().toLowerCase() === pt.name.toLowerCase();
                          const isEditing = editingProf === pt.name;
                          return (
                            <div
                              key={pt.name}
                              className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs hover:bg-[color:var(--sll-b-bg-100)]"
                            >
                              {isEditing ? (
                                <div className="flex flex-1 items-center gap-1.5">
                                  <input
                                    autoFocus
                                    className="flex-1 rounded border border-[color:var(--sll-b-brand)] bg-transparent px-1.5 py-0.5 text-xs outline-none"
                                    value={editingProfVal}
                                    onChange={(e) => setEditingProfVal(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        const next = editingProfVal.trim();
                                        if (next && next !== pt.name) {
                                          void renameProfessionTag(storeId, pt.name, next).then(() => listProfessionTags(storeId).then(setProfessionTags));
                                          setProfessionTags((prev) => prev.map((x) => (x.name === pt.name ? { ...x, name: next } : x)));
                                          if (active) {
                                            set('profession', next);
                                            set('tags', form.tags.map((t) => (t.toLowerCase() === pt.name.toLowerCase() ? next : t)));
                                          }
                                        }
                                        setEditingProf(null);
                                      } else if (e.key === 'Escape') {
                                        setEditingProf(null);
                                      }
                                    }}
                                  />
                                  <button
                                    type="button"
                                    className="cursor-pointer font-bold text-[color:var(--sll-b-brand)]"
                                    onClick={() => {
                                      const next = editingProfVal.trim();
                                      if (next && next !== pt.name) {
                                        void renameProfessionTag(storeId, pt.name, next).then(() => listProfessionTags(storeId).then(setProfessionTags));
                                        setProfessionTags((prev) => prev.map((x) => (x.name === pt.name ? { ...x, name: next } : x)));
                                        if (active) {
                                          set('profession', next);
                                          set('tags', form.tags.map((t) => (t.toLowerCase() === pt.name.toLowerCase() ? next : t)));
                                        }
                                      }
                                      setEditingProf(null);
                                    }}
                                  >OK</button>
                                </div>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className={active ? 'flex-1 cursor-pointer text-left font-bold text-[color:var(--sll-b-brand)]' : 'flex-1 cursor-pointer text-left text-[color:var(--sll-p-text)]'}
                                    onClick={() => {
                                      set('profession', pt.name);
                                      if (!form.tags.some((t) => t.trim().toLowerCase() === pt.name.toLowerCase())) {
                                        set('tags', [...form.tags, pt.name]);
                                      }
                                      setNewProfName('');
                                      setProfDropdownOpen(false);
                                    }}
                                  >
                                    {pt.name}{pt.count > 0 ? ` (${pt.count})` : ''}
                                  </button>
                                  <div className="flex shrink-0 items-center gap-1">
                                    <button
                                      type="button"
                                      title="Editar tag de profissão"
                                      className="cursor-pointer px-1.5 py-0.5 text-sm opacity-70 hover:opacity-100"
                                      onClick={() => { setEditingProf(pt.name); setEditingProfVal(pt.name); }}
                                    >✎</button>
                                    <button
                                      type="button"
                                      title="Excluir tag de profissão"
                                      className="cursor-pointer rounded px-2 py-0.5 text-base font-bold leading-none text-rose-500 opacity-80 hover:bg-rose-50 hover:opacity-100"
                                      onClick={(e) => { e.stopPropagation(); setProfToDelete(pt); }}
                                    >×</button>
                                  </div>
                                </>
                              )}
                            </div>
                          );
                        })}

                      {newProfName.trim() && !professionTags.some((p) => p.name.toLowerCase() === newProfName.trim().toLowerCase()) && (
                        <button
                          type="button"
                          className="mt-1 flex w-full cursor-pointer items-center gap-1.5 rounded-lg bg-[color:var(--sll-b-brand-soft)] px-2.5 py-1.5 text-left text-xs font-bold text-[color:var(--sll-b-brand)]"
                          onClick={() => {
                            const next = newProfName.trim();
                            setProfessionTags((prev) => [...prev, { name: next, count: 0 }].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')));
                            set('profession', next);
                            if (!form.tags.some((t) => t.trim().toLowerCase() === next.toLowerCase())) {
                              set('tags', [...form.tags, next]);
                            }
                            setNewProfName('');
                            setProfDropdownOpen(false);
                          }}
                        >
                          + Criar profissão "{newProfName.trim()}"
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <SllField label="Observações" className="sm:col-span-2 w-full">
                  <textarea className={sllFieldCls} rows={3} value={form.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
                </SllField>
              </div>
            </Card>
            <Card title="Redes sociais">
              <div className="grid gap-3 sm:grid-cols-2">
                {SOCIALS.map((s) => (
                  <SllField key={s.key} label={s.label}>
                    <input
                      className={sllFieldCls}
                      placeholder={s.placeholder}
                      value={form.social_links?.[s.key] ?? ''}
                      onChange={(e) => setSocial(s.key, e.target.value)}
                    />
                  </SllField>
                ))}
              </div>
            </Card>
            <Card title="Consentimento">
              <div className="flex flex-col gap-2 text-sm">
                <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" className={check} checked={form.accepts_marketing} onChange={(e) => set('accepts_marketing', e.target.checked)} /> Aceita e-mail marketing</label>
                <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" className={check} checked={form.accepts_whatsapp} onChange={(e) => set('accepts_whatsapp', e.target.checked)} /> Aceita contato por WhatsApp</label>
              </div>
            </Card>
          </>
        ) : cust ? (
          <>
            <Card title="Dados do cliente">
              <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                <Info label="E-mail">{cust.email ?? '-'}</Info>
                <Info label="Telefone">{cust.phone ?? '-'}</Info>
                <Info label="CPF / CNPJ">{cust.document ?? '-'}</Info>
                <Info label="Nascimento">{fmtDate(cust.birth_date)}</Info>
                <Info label="Endereço cadastral" wide>{addr || '-'}</Info>
                <Info label="Origem">{cust.source_platform ?? '-'}</Info>
                <Info label="Consentimento">{[cust.accepts_marketing && 'E-mail', cust.accepts_whatsapp && 'WhatsApp'].filter(Boolean).join(' + ') || 'Nenhum'}</Info>
                <Info label="Profissão">{cust.profession || '-'}</Info>
                <Info label="Redes sociais" wide>
                  {SOCIALS.some((s) => cust.social_links?.[s.key]) ? (
                    <span className="flex flex-wrap gap-x-4 gap-y-1">
                      {SOCIALS.map((s) => {
                        const v = cust.social_links?.[s.key];
                        if (!v) return null;
                        const href = socialHref(s.key, v);
                        return href ? (
                          <a key={s.key} href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-[color:var(--sll-b-brand)] hover:underline">{s.label}: {v}</a>
                        ) : (
                          <span key={s.key}>{s.label}: {v}</span>
                        );
                      })}
                    </span>
                  ) : '-'}
                </Info>
                <Info label="Tags" wide>
                  {cust.tags?.length ? (
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {cust.tags.map((t) => (
                        <span key={t} className="rounded-full bg-[color:var(--sll-b-brand-soft)] px-2.5 py-0.5 text-xs font-bold text-[color:var(--sll-b-brand)]">
                          {t}
                        </span>
                      ))}
                    </div>
                  ) : '-'}
                </Info>
                {cust.notes && <Info label="Observações" wide><span className="whitespace-pre-wrap">{cust.notes}</span></Info>}
              </dl>
            </Card>
            <div>
              <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">O que ele compra</h3>
              <SllTable columns={PRODUCT_COLS} rows={products} rowKey={(p) => (p.sku ?? '') + p.name} empty="Nenhuma compra paga ainda." minWidth="32rem" />
            </div>
            <div>
              <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">Pedidos</h3>
              <SllTable columns={ORDER_COLS} rows={orders} rowKey={(o) => o.id} empty="Sem pedidos." minWidth="32rem" />
            </div>
    </>
        ) : !err ? (
          <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" /></div>
        ) : null}
      </div>
    </SllModal>

            <SllModal
        open={Boolean(profToDelete)}
        onOpenChange={(v) => { if (!v) setProfToDelete(null); }}
        title="Excluir profissão"
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-sm text-[color:var(--sll-p-text)]">
            {profToDelete && profToDelete.count > 0 ? (
              <>
                Atenção: existe(m) <strong>{profToDelete.count} cliente(s)</strong> vinculado(s) à profissão{' '}
                <strong>"{profToDelete.name}"</strong>. Deseja realmente excluir essa tag?
              </>
            ) : (
              <>
                Deseja realmente excluir a tag de profissão <strong>"{profToDelete?.name}"</strong>?
              </>
            )}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="cursor-pointer rounded-xl border border-[color:var(--sll-b-card-bd)] px-4 py-2 text-xs font-semibold hover:bg-[color:var(--sll-b-bg-100)]"
              onClick={() => setProfToDelete(null)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="cursor-pointer rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700"
              onClick={() => {
                if (!profToDelete) return;
                const target = profToDelete;
                setProfToDelete(null);
                setProfessionTags((prev) => prev.filter((x) => x.name !== target.name));
                if (String(form.profession ?? '').trim().toLowerCase() === target.name.toLowerCase()) {
                  set('profession', '');
                }
                set('tags', form.tags.filter((t) => t.trim().toLowerCase() !== target.name.toLowerCase()));
                void deleteProfessionTag(storeId, target.name).then(() => listProfessionTags(storeId).then(setProfessionTags));
              }}
            >
              Excluir
            </button>
          </div>
        </div>
      </SllModal>
      <SllModal
        open={Boolean(duplicate)}
        onOpenChange={(v) => { if (!v) setDuplicate(null); }}
        title="Cliente já cadastrado"
        size="sm"
      >
        {duplicate && (
          <div className="space-y-4">
            <p className="text-sm text-[color:var(--sll-p-text)]">
              Encontramos um cliente na sua base com o mesmo{' '}
              <strong>
                {duplicate.matchedBy
                  .map((m) => (m === 'document' ? 'CPF/CNPJ' : m === 'email' ? 'E-mail' : 'WhatsApp'))
                  .join(' e ')}
              </strong>
              :
            </p>
            <div className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-100)] p-3 text-xs space-y-1">
              <p className="text-sm font-extrabold text-[color:var(--sll-p-text)]">{duplicate.name}</p>
              {duplicate.document && (
                <p>CPF/CNPJ: <strong className="font-mono text-[color:var(--sll-p-text)]">{duplicate.document}</strong></p>
              )}
              {duplicate.phone && (
                <p>WhatsApp: <strong className="font-mono text-[color:var(--sll-p-text)]">{duplicate.phone}</strong></p>
              )}
              {duplicate.email && (
                <p>E-mail: <strong className="text-[color:var(--sll-p-text)]">{duplicate.email}</strong></p>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="cursor-pointer rounded-xl border border-[color:var(--sll-b-card-bd)] px-4 py-2 text-xs font-semibold hover:bg-[color:var(--sll-b-bg-100)]"
                onClick={() => setDuplicate(null)}
              >
                Voltar
              </button>
              <button
                type="button"
                className={sllBtnPrimary + ' !py-2 !text-xs'}
                onClick={() => openExistingDuplicate(duplicate.id)}
              >
                Abrir cadastro existente
              </button>
            </div>
          </div>
        )}
      </SllModal>
    </>
  );
}














