import { maskEmail } from '../utils/privacy';
import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, Save } from 'lucide-react';
import { listSellerRules, saveSellerRules, type SellerRule, type SellerRulePatch } from '../services/pdvComissao';

type Tri = '' | 'true' | 'false';
type Draft = {
  discount_enabled: Tri;
  discount_max_pct: string;
  discount_max_value: string;
  shipping_enabled: Tri;
  shipping_mode: '' | 'options' | 'free';
  note_enabled: Tri;
};

const labelCls = 'mb-1 block text-xs font-semibold text-[color:var(--sll-b-tx-600)]';
const inputCls = 'h-9 w-full rounded-lg border border-[color:var(--sll-b-input-border)] bg-[color:var(--sll-b-input-bg)] px-2 text-sm text-[color:var(--sll-b-input-text)] outline-none focus:border-[color:var(--sll-b-brand)]';
const btnCls = 'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[color:var(--sll-b-brand)] px-3 text-sm font-semibold text-white hover:bg-[color:var(--sll-b-brand-hover)] disabled:cursor-not-allowed disabled:opacity-50';

const tri = (v: boolean | null): Tri => (v === null ? '' : v ? 'true' : 'false');
const toDraft = (r: SellerRule): Draft => ({
  discount_enabled: tri(r.discount_enabled),
  discount_max_pct: r.discount_max_pct === null ? '' : String(r.discount_max_pct).replace('.', ','),
  discount_max_value: r.discount_max_value === null ? '' : String(r.discount_max_value).replace('.', ','),
  shipping_enabled: tri(r.shipping_enabled),
  shipping_mode: r.shipping_mode ?? '',
  note_enabled: tri(r.note_enabled),
});

const customCount = (r: SellerRule): number =>
  [r.discount_enabled, r.discount_max_pct, r.discount_max_value, r.shipping_enabled, r.shipping_mode, r.note_enabled].filter((v) => v !== null).length;

const parseNum = (s: string): number | null | 'invalid' => {
  const t = s.trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : 'invalid';
};

function TriSelect({ value, onChange }: { value: Tri; onChange: (v: Tri) => void }) {
  return (
    <select className={inputCls} value={value} onChange={(e) => onChange(e.target.value as Tri)}>
      <option value="">Herdar da loja</option>
      <option value="true">Permitir</option>
      <option value="false">Bloquear</option>
    </select>
  );
}

export default function SellerRulesCard({ storeId }: { storeId: string }) {
  const [rows, setRows] = useState<SellerRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const apply = useCallback((list: SellerRule[]) => {
    setRows(list);
    const next: Record<string, Draft> = {};
    list.forEach((r) => { next[r.member_id] = toDraft(r); });
    setDrafts(next);
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setRows([]);
    listSellerRules(storeId)
      .then((list) => { if (alive) apply(list); })
      .catch((e) => { if (alive) setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [storeId, apply]);

  const patchDraft = (id: string, p: Partial<Draft>) => setDrafts((d) => ({ ...d, [id]: { ...d[id], ...p } }));

  const save = async (r: SellerRule): Promise<void> => {
    const d = drafts[r.member_id];
    if (!d) return;
    const pct = parseNum(d.discount_max_pct);
    const val = parseNum(d.discount_max_value);
    if (pct === 'invalid' || (pct !== null && (pct < 0 || pct > 100))) {
      setMsg({ ok: false, text: 'O limite em % deve ficar entre 0 e 100.' });
      return;
    }
    if (val === 'invalid' || (val !== null && val < 0)) {
      setMsg({ ok: false, text: 'O limite em R$ não pode ser negativo.' });
      return;
    }
    const payload: SellerRulePatch = {
      discount_enabled: d.discount_enabled === '' ? null : d.discount_enabled === 'true',
      discount_max_pct: pct,
      discount_max_value: val,
      shipping_enabled: d.shipping_enabled === '' ? null : d.shipping_enabled === 'true',
      shipping_mode: d.shipping_mode === '' ? null : d.shipping_mode,
      note_enabled: d.note_enabled === '' ? null : d.note_enabled === 'true',
    };
    setBusyId(r.member_id);
    setMsg(null);
    try {
      apply(await saveSellerRules(storeId, r.member_id, payload));
      setMsg({ ok: true, text: 'Regras de ' + r.name + ' salvas.' });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusyId(null);
    }
  };

  const clearAll = (id: string) =>
    patchDraft(id, { discount_enabled: '', discount_max_pct: '', discount_max_value: '', shipping_enabled: '', shipping_mode: '', note_enabled: '' });

  return (
    <div className="border-t border-[color:var(--sll-b-bd-200)] pt-4">
      <h4 className="text-xs font-bold uppercase tracking-wide text-[color:var(--sll-b-tx-500)]">Regras por vendedor</h4>
      <p className="mb-3 text-xs text-[color:var(--sll-b-tx-500)]">
        Sobrescreve as regras da loja para um vendedor. Campo em "Herdar da loja" usa o valor geral do PDV.
      </p>

      {msg && <p className={'mb-2 text-xs ' + (msg.ok ? 'text-emerald-600' : 'text-rose-600')}>{msg.text}</p>}

      {loading ? (
        <p className="text-xs text-[color:var(--sll-b-tx-500)]">Carregando...</p>
      ) : rows.length === 0 ? (
        <p className="text-xs text-[color:var(--sll-b-tx-500)]">Nenhum vendedor cadastrado.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => {
            const open = openId === r.member_id;
            const d = drafts[r.member_id];
            const n = customCount(r);
            return (
              <li key={r.member_id} className="rounded-xl border border-[color:var(--sll-b-bd-200)]">
                <button
                  type="button"
                  onClick={() => setOpenId(open ? null : r.member_id)}
                  className="flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-[color:var(--sll-b-tx-800)]">{r.name}{!r.active ? ' (inativo)' : ''}</p>
                    {r.email && <p className="truncate text-[11px] text-[color:var(--sll-b-tx-500)]">{maskEmail(r.email)}</p>}
                  </div>
                  <span className={'rounded-full px-2 py-0.5 text-[11px] font-semibold ' + (n > 0 ? 'bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]' : 'bg-[color:var(--sll-b-bg-50)] text-[color:var(--sll-b-tx-500)]')}>
                    {n > 0 ? 'Regras próprias (' + n + ')' : 'Herda da loja'}
                  </span>
                  <ChevronDown size={16} className={'text-[color:var(--sll-b-tx-500)] transition-transform ' + (open ? 'rotate-180' : '')} />
                </button>

                {open && d && (
                  <div className="space-y-3 border-t border-[color:var(--sll-b-bd-100)] p-3">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div>
                        <label className={labelCls}>Desconto</label>
                        <TriSelect value={d.discount_enabled} onChange={(v) => patchDraft(r.member_id, { discount_enabled: v })} />
                      </div>
                      <div>
                        <label className={labelCls}>Limite em % (vazio = loja)</label>
                        <input className={inputCls} inputMode="decimal" placeholder="Loja" value={d.discount_max_pct} onChange={(e) => patchDraft(r.member_id, { discount_max_pct: e.target.value })} />
                      </div>
                      <div>
                        <label className={labelCls}>Limite em R$ (vazio = loja)</label>
                        <input className={inputCls} inputMode="decimal" placeholder="Loja" value={d.discount_max_value} onChange={(e) => patchDraft(r.member_id, { discount_max_value: e.target.value })} />
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-3">
                      <div>
                        <label className={labelCls}>Frete</label>
                        <TriSelect value={d.shipping_enabled} onChange={(v) => patchDraft(r.member_id, { shipping_enabled: v })} />
                      </div>
                      <div>
                        <label className={labelCls}>Modo do frete</label>
                        <select className={inputCls} value={d.shipping_mode} onChange={(e) => patchDraft(r.member_id, { shipping_mode: e.target.value as Draft['shipping_mode'] })}>
                          <option value="">Herdar da loja</option>
                          <option value="options">Escolher entre as opções</option>
                          <option value="free">Frete livre (digitar valor)</option>
                        </select>
                      </div>
                      <div>
                        <label className={labelCls}>Observação no pedido</label>
                        <TriSelect value={d.note_enabled} onChange={(v) => patchDraft(r.member_id, { note_enabled: v })} />
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <button type="button" className={btnCls} disabled={busyId === r.member_id} onClick={() => void save(r)}>
                        <Save size={15} /> {busyId === r.member_id ? 'Salvando...' : 'Salvar regras'}
                      </button>
                      <button type="button" className="cursor-pointer text-xs font-semibold text-[color:var(--sll-b-tx-500)] underline" onClick={() => clearAll(r.member_id)}>
                        Limpar tudo (herdar da loja)
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}