import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import CommissionRulesCard, { useCommissionDraft } from '../components/CommissionRulesCard';
import { CUSTOMER_FIELD_LABEL, getPdvRules, savePdvRules } from '../services/pdvSettings';
import type { CustomerField, PdvRules, PdvRulesPatch, RulesSource } from '../services/pdvSettings';

type Form = {
  req: Record<CustomerField, boolean>;
  discEnabled: boolean; discPct: string; discValue: string;
  shipEnabled: boolean; shipMode: 'options' | 'free';
  noteEnabled: boolean;
};

const GESTOR = '/dashboard/modules/gestor';
const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)] disabled:cursor-not-allowed';
const labelTxt = 'text-sm font-semibold text-[color:var(--sll-b-tx-800)]';
const noticeCls = 'rounded-xl border border-[color:var(--sll-warning)] bg-[color:var(--sll-surface-2)] px-4 py-2 text-sm font-medium text-[color:var(--sll-text)]';
const str = (n: number | null) => (n === null || n === undefined ? '' : String(n).replace('.', ','));
const parse = (s: string): number | null => {
  const t = s.trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};

function toForm(r: PdvRules): Form {
  return {
    req: { ...r.customer_required },
    discEnabled: r.discount_enabled, discPct: str(r.discount_max_pct), discValue: str(r.discount_max_value),
    shipEnabled: r.shipping_enabled, shipMode: r.shipping_mode,
    noteEnabled: r.note_enabled,
  };
}

function build(f: Form, shipOptionsCount: number): { error: string } | { patch: PdvRulesPatch } {
  const pct = parse(f.discPct);
  const val = parse(f.discValue);
  if (pct !== null && (Number.isNaN(pct) || pct < 0 || pct > 100)) return { error: 'O limite de desconto em % deve ficar entre 0 e 100.' };
  if (val !== null && (Number.isNaN(val) || val < 0)) return { error: 'O limite de desconto em R$ é inválido.' };
  if (f.discEnabled && pct === null && val === null) return { error: 'Com o desconto liberado, informe ao menos um limite (% ou R$).' };
  if (f.shipEnabled && f.shipMode === 'options' && shipOptionsCount === 0) {
    return { error: 'Cadastre ao menos uma opção em Configurações > Logística ou escolha o valor livre.' };
  }
  return {
    patch: {
      customer_required: f.req,
      discount_enabled: f.discEnabled, discount_max_pct: pct, discount_max_value: val,
      shipping_enabled: f.shipEnabled, shipping_mode: f.shipMode,
      note_enabled: f.noteEnabled,
    },
  };
}

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className={cardCls}>
      <h3 className="sll-card-title">{title}</h3>
      {hint && <p className="sll-caption mb-3 mt-1">{hint}</p>}
      <div className={hint ? '' : 'mt-3'}>{children}</div>
    </section>
  );
}

export default function PdvConfigPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const [rules, setRules] = useState<PdvRules | null>(null);
  const [source, setSource] = useState<RulesSource>('default');
  const [base, setBase] = useState<Form | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const comm = useCommissionDraft(storeId);

  const load = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    const r = await getPdvRules(storeId);
    const f = toForm(r.rules);
    setRules(r.rules); setSource(r.source); setBase(f); setForm(f); setLoading(false);
  }, [storeId]);

  useEffect(() => { if (!lojaLoading) void load(); }, [lojaLoading, load]);

  const formDirty = useMemo(() => !!form && !!base && JSON.stringify(form) !== JSON.stringify(base), [form, base]);
  const dirty = formDirty || comm.dirty;

  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  if (loading || lojaLoading || !form || !rules) {
    return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" /></div>;
  }

  const online = source === 'online';
  const canEdit = rules.is_manager && online;
  const ro = !canEdit;
  const set = (fn: (f: Form) => Form) => setForm((f) => (f ? fn(f) : f));

  const save = async () => {
    if (!storeId) return;
    const r = build(form, rules.shipping_options.length);
    if ('error' in r) { showError(r.error); return; }
    const ce = comm.validate();
    if (ce) { showError(ce); return; }
    setSaving(true);
    try {
      if (formDirty) await savePdvRules(storeId, r.patch);
      await comm.save();
      showSuccess('Regras do PDV salvas.');
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const actionsEl = canEdit ? (
    <>
      {dirty && <button type="button" disabled={saving} onClick={() => { setForm(base); comm.discard(); }} className={sllBtnGhost}>Descartar</button>}
      <button type="button" disabled={!dirty || saving} onClick={() => void save()} className={sllBtnPrimary}>
        {saving && <Loader2 size={15} className="animate-spin" />}Salvar alterações
      </button>
    </>
  ) : undefined;

  return (
    <div className="space-y-4">
      <SllPageHeader
        title="PDV"
        subtitle="Regras do balcão: dados do cliente, desconto, frete e observação. Valem para os vendedores; o gestor não tem limites."
        actions={actionsEl}
      />

      {!online && <p className={noticeCls}>Sem conexão com o servidor: mostrando a última cópia deste aparelho. Para alterar, conecte-se.</p>}
      {online && !rules.is_manager && <p className={noticeCls}>Você pode ver estas regras, mas só o dono e os administradores alteram.</p>}

      <Card title="Dados do cliente na venda" hint="Marque o que o vendedor é obrigado a preencher antes de finalizar a venda.">
        <div className="flex flex-wrap gap-6">
          {(Object.keys(CUSTOMER_FIELD_LABEL) as CustomerField[]).map((k) => (
            <label key={k} className={'flex cursor-pointer items-center gap-2 ' + labelTxt}>
              <input type="checkbox" className={checkCls} disabled={ro} checked={form.req[k]}
                onChange={(e) => set((f) => ({ ...f, req: { ...f.req, [k]: e.target.checked } }))} />
              {CUSTOMER_FIELD_LABEL[k]} obrigatório
            </label>
          ))}
        </div>
      </Card>

      <Card title="Desconto" hint="Quando os dois limites estão preenchidos, vale o mais restritivo.">
        <label className={'mb-3 flex cursor-pointer items-center gap-2 ' + labelTxt}>
          <input type="checkbox" className={checkCls} disabled={ro} checked={form.discEnabled}
            onChange={(e) => set((f) => ({ ...f, discEnabled: e.target.checked }))} />
          Vendedor pode dar desconto
        </label>
        <div className="grid max-w-xl gap-3 sm:grid-cols-2">
          <SllField label="Limite em % do subtotal">
            <input className={sllFieldCls} inputMode="decimal" disabled={ro || !form.discEnabled} placeholder="sem limite em %"
              value={form.discPct} onChange={(e) => set((f) => ({ ...f, discPct: e.target.value }))} />
          </SllField>
          <SllField label="Limite em R$">
            <input className={sllFieldCls} inputMode="decimal" disabled={ro || !form.discEnabled} placeholder="sem limite em R$"
              value={form.discValue} onChange={(e) => set((f) => ({ ...f, discValue: e.target.value }))} />
          </SllField>
        </div>
      </Card>

      <Card title="Frete" hint="O vendedor escolhe entre as opções cadastradas em Logística. Valor livre só se você liberar.">
        <label className={'mb-3 flex cursor-pointer items-center gap-2 ' + labelTxt}>
          <input type="checkbox" className={checkCls} disabled={ro} checked={form.shipEnabled}
            onChange={(e) => set((f) => ({ ...f, shipEnabled: e.target.checked }))} />
          Vendedor pode cobrar frete
        </label>
        <div className="mb-3 flex flex-wrap gap-6">
          {([['options', 'Só as opções cadastradas'], ['free', 'Valor livre']] as const).map(([k, l]) => (
            <label key={k} className="flex cursor-pointer items-center gap-2 text-sm text-[color:var(--sll-b-tx-700)]">
              <input type="radio" name="ship-mode" className={checkCls} disabled={ro || !form.shipEnabled} checked={form.shipMode === k}
                onChange={() => set((f) => ({ ...f, shipMode: k }))} />
              {l}
            </label>
          ))}
        </div>
        <p className="sll-caption">
          {rules.shipping_options.length === 0
            ? 'Nenhuma opção de frete ativa. '
            : `${rules.shipping_options.length} opção(ões) de frete ativa(s). `}
          <Link to={`${GESTOR}/config-logistica`} className="sll-link">Gerenciar em Configurações &gt; Logística</Link>
        </p>
      </Card>

      <Card title="Observação">
        <label className={'flex cursor-pointer items-center gap-2 ' + labelTxt}>
          <input type="checkbox" className={checkCls} disabled={ro} checked={form.noteEnabled}
            onChange={(e) => set((f) => ({ ...f, noteEnabled: e.target.checked }))} />
          Vendedor pode escrever observação na venda
        </label>
      </Card>

      {rules.is_manager && <CommissionRulesCard draft={comm} disabled={!canEdit} />}
      {actionsEl && <div className="flex justify-end gap-2 pt-2">{actionsEl}</div>}
    </div>
  );
}