import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Eye, FileSpreadsheet, Loader2, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { SllField, sllFieldCls } from '@/components/sll/SllFilterBar';
import { SllModal, sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { brl } from '../services/clientes';
import {
  deleteShippingTable, downloadRatesTemplateXlsx, importShippingRates, listShippingRates,
  listShippingTables, parseRatesFile, saveShippingTable,
} from '../services/logisticaFrete';
import type { ShippingRateLine, ShippingTable } from '../services/logisticaFrete';

type Props = { storeId: string; canEdit: boolean };

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const checkCls = 'h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)] disabled:cursor-not-allowed';

const onlyDigits = (s: string) => s.replace(/\D/g, '').slice(0, 8);
const maskCep = (s: string) => {
  const d = onlyDigits(s);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
};
const fmtCep = (s: string | null) => {
  if (!s) return '—';
  const d = onlyDigits(s);
  return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : s;
};
const fmtPct = (n: number) => `${String(n).replace('.', ',')}%`;

type FormState = {
  id: string | null;
  name: string;
  originZip: string;
  extraPct: string;
  active: boolean;
  file: File | null;
};

export default function FretePlanilhaCard({ storeId, canEdit }: Props) {
  const [tables, setTables] = useState<ShippingTable[]>([]);
  const [editable, setEditable] = useState(canEdit);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [viewTable, setViewTable] = useState<ShippingTable | null>(null);
  const [rates, setRates] = useState<{ total: number; rows: ShippingRateLine[] } | null>(null);
  const [cepFilter, setCepFilter] = useState('');
  const modalFileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const d = await listShippingTables(storeId);
      setTables(d.tables);
      setEditable(canEdit && d.can_edit);
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar fretes por planilha.');
    } finally {
      setLoading(false);
    }
  }, [storeId, canEdit]);

  useEffect(() => { void load(); }, [load]);

  const openNew = () => {
    setForm({ id: null, name: '', originZip: '', extraPct: '0', active: true, file: null });
  };

  const openEdit = (t: ShippingTable) => {
    setForm({
      id: t.id,
      name: t.name,
      originZip: maskCep(t.origin_zip ?? ''),
      extraPct: String(t.extra_pct ?? 0).replace('.', ','),
      active: t.active,
      file: null,
    });
  };

  const submitForm = async () => {
    if (!form) return;
    const name = form.name.trim();
    if (!name) { showError('Informe o nome do frete.'); return; }

    const zipDigits = onlyDigits(form.originZip);
    if (zipDigits.length !== 8) { showError('Informe um CEP de origem válido com 8 dígitos.'); return; }

    const pctRaw = form.extraPct.trim();
    const extraPct = pctRaw === '' ? 0 : Number(pctRaw.replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(extraPct) || extraPct < -100 || extraPct > 1000) {
      showError('Porcentagem adicional inválida.');
      return;
    }

    if (!form.id && !form.file) {
      showError('Selecione a planilha de frete (.xlsx ou .csv) para fazer o upload.');
      return;
    }

    setBusy('save');
    try {
      const savedList = await saveShippingTable(storeId, {
        id: form.id,
        name,
        origin_zip: zipDigits,
        extra_pct: Math.round(extraPct * 100) / 100,
        active: form.active,
      });

      const target = form.id
        ? savedList.tables.find((t) => t.id === form.id)
        : savedList.tables.find((t) => t.name.toLowerCase() === name.toLowerCase());

      if (form.file && target) {
        const parsed = await parseRatesFile(form.file);
        const res = await importShippingRates(storeId, target.id, parsed, true);
        if (!res.ok) {
          const first = res.errors[0];
          throw new Error(`Encontrados ${res.error_count} erro(s) na planilha${first ? ` (linha ${first.line}: ${first.message})` : ''}.`);
        }
        showSuccess(`Frete salvo e ${res.imported} faixa(s) importada(s) com sucesso.`);
      } else {
        showSuccess('Frete por planilha salvo.');
      }

      setForm(null);
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const toggleActive = async (t: ShippingTable) => {
    setBusy(t.id);
    try {
      const d = await saveShippingTable(storeId, {
        id: t.id,
        name: t.name,
        active: !t.active,
        handling_days: t.handling_days,
        origin_zip: t.origin_zip,
        extra_pct: t.extra_pct,
      });
      setTables(d.tables);
      showSuccess('Status atualizado.');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const remove = async (t: ShippingTable) => {
    if (!window.confirm(`Excluir o frete "${t.name}" e todas as suas faixas?`)) return;
    setBusy(t.id);
    try {
      const d = await deleteShippingTable(storeId, t.id);
      setTables(d.tables);
      showSuccess('Frete excluído.');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const openView = async (t: ShippingTable, cep = '') => {
    setViewTable(t);
    setRates(null);
    try {
      setRates(await listShippingRates(storeId, t.id, { limit: 100, cep: cep.replace(/\D/g, '') || undefined }));
    } catch (e) {
      showError((e as Error).message);
    }
  };

  return (
    <section className={cardCls}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <FileSpreadsheet size={18} className="text-[color:var(--sll-b-brand)]" />
            <h3 className="sll-card-title">Frete por planilha</h3>
          </div>
          <p className="sll-caption mt-1">
            Cadastre tabelas de frete por CEP e peso com CEP de origem e acréscimo percentual.{' '}
            <button
              type="button"
              onClick={downloadRatesTemplateXlsx}
              className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[color:var(--sll-b-brand)] hover:underline"
            >
              <Download size={13} /> Baixar planilha modelo (.xlsx)
            </button>
          </p>
        </div>

        {editable && (
          <button type="button" onClick={openNew} className={sllBtnPrimary}>
            <Plus size={15} /> Adicionar frete
          </button>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /></div>
      ) : tables.length === 0 ? (
        <p className="sll-body-muted mt-3">Nenhum frete por planilha cadastrado.</p>
      ) : (
        <div className="mt-3 space-y-2">
          {tables.map((t) => (
            <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[color:var(--sll-b-bd-200)] bg-[color:var(--sll-b-bg-100)] px-3 py-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-semibold text-[color:var(--sll-b-tx-100)]">{t.name}</span>
                  <span className={'rounded-full px-2 py-0.5 text-[10px] font-bold ' + (t.active ? 'bg-emerald-100 text-emerald-800' : 'bg-[color:var(--sll-surface-2)] text-[color:var(--sll-text-muted)]')}>
                    {t.active ? 'Ativa' : 'Inativa'}
                  </span>
                </div>
                <p className="sll-caption">
                  CEP origem: <b>{fmtCep(t.origin_zip)}</b> · Adicional: <b>{fmtPct(t.extra_pct)}</b> · {t.rates} faixa(s)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button type="button" className={sllBtnGhost} onClick={() => { setCepFilter(''); void openView(t); }}>
                  <Eye size={14} /> Ver faixas
                </button>
                {editable && (
                  <>
                    <button type="button" disabled={busy === t.id} className={sllBtnGhost} onClick={() => void toggleActive(t)}>
                      {t.active ? 'Desativar' : 'Ativar'}
                    </button>
                    <button
                      type="button" title="Editar" disabled={busy === t.id} onClick={() => openEdit(t)}
                      className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-b-tx-400)] hover:bg-[color:var(--sll-surface-2)]"
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button" title="Excluir" disabled={busy === t.id} onClick={() => void remove(t)}
                      className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[color:var(--sll-b-tx-400)] hover:bg-[color:var(--sll-surface-2)] hover:text-[color:var(--sll-danger)]"
                    >
                      <Trash2 size={15} />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {form && (
        <SllModal
          open
          onOpenChange={(v) => { if (!v && busy !== 'save') setForm(null); }}
          title={form.id ? (form.name.trim() || 'Editar frete por planilha') : 'Novo frete por planilha'}
          size="md"
          footer={(
            <>
              <button type="button" disabled={busy === 'save'} className={sllBtnGhost} onClick={() => setForm(null)}>Cancelar</button>
              <button type="button" disabled={busy === 'save'} className={sllBtnPrimary} onClick={() => void submitForm()}>
                {busy === 'save' && <Loader2 size={15} className="animate-spin" />}Salvar
              </button>
            </>
          )}
        >
          <div className="space-y-4">
            <section className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
              <h3 className="mb-3 text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">Configuração do frete</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <SllField label="Nome do frete *" className="sm:col-span-2">
                  <input
                    className={sllFieldCls}
                    placeholder="Ex.: Transportadora Express"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </SllField>

                <SllField label="CEP de origem *">
                  <input
                    className={sllFieldCls}
                    inputMode="numeric"
                    placeholder="00000-000"
                    value={form.originZip}
                    onChange={(e) => setForm({ ...form, originZip: maskCep(e.target.value) })}
                  />
                </SllField>

                <SllField label="Porcentagem adicional (%)">
                  <input
                    className={sllFieldCls}
                    inputMode="decimal"
                    placeholder="0"
                    value={form.extraPct}
                    onChange={(e) => setForm({ ...form, extraPct: e.target.value })}
                  />
                </SllField>
              </div>

              <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm text-[color:var(--sll-b-tx-200)]">
                <input
                  type="checkbox"
                  className={checkCls}
                  checked={form.active}
                  onChange={(e) => setForm({ ...form, active: e.target.checked })}
                />
                Frete ativo
              </label>
            </section>

            <section className="rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">Planilha de faixas</h3>
                <button
                  type="button"
                  onClick={downloadRatesTemplateXlsx}
                  className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[color:var(--sll-b-brand)] hover:underline"
                >
                  <Download size={13} /> Baixar planilha modelo (.xlsx)
                </button>
              </div>

              <input
                ref={modalFileRef}
                type="file"
                accept=".xlsx,.xls,.csv,.txt"
                className="hidden"
                onChange={(e) => setForm({ ...form, file: e.target.files?.[0] ?? null })}
              />

              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-[color:var(--sll-b-brand-border)] bg-[color:var(--sll-b-brand-soft)] p-3">
                <button
                  type="button"
                  onClick={() => {
                    if (modalFileRef.current) {
                      modalFileRef.current.value = '';
                      modalFileRef.current.click();
                    }
                  }}
                  className={sllBtnPrimary}
                >
                  <Upload size={15} /> Fazer upload da planilha
                </button>
                <span className="text-xs text-[color:var(--sll-b-tx-200)]">
                  {form.file
                    ? `Arquivo selecionado: ${form.file.name}`
                    : form.id
                      ? 'Opcional na edição: envie apenas se quiser substituir as faixas atuais.'
                      : 'Nenhum arquivo selecionado (.xlsx ou .csv).'}
                </span>
              </div>
            </section>
          </div>
        </SllModal>
      )}

      {viewTable && (
        <SllModal
          open
          onOpenChange={(v) => { if (!v) setViewTable(null); }}
          title={`${viewTable.name} · ${rates ? `${rates.total} faixa(s)` : 'Carregando...'}`}
          size="lg"
          footer={<button type="button" className={sllBtnPrimary} onClick={() => setViewTable(null)}>Fechar</button>}
        >
          <div className="space-y-3">
            <div className="flex gap-2">
              <input
                className={sllFieldCls}
                placeholder="Filtrar por CEP (8 dígitos)"
                value={cepFilter}
                onChange={(e) => setCepFilter(e.target.value)}
              />
              <button type="button" className={sllBtnGhost} onClick={() => void openView(viewTable, cepFilter)}>Buscar</button>
            </div>
            {!rates ? (
              <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /></div>
            ) : rates.rows.length === 0 ? (
              <p className="sll-body-muted py-6 text-center">Nenhuma faixa encontrada.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-3">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[11px] font-bold uppercase tracking-wider text-[color:var(--sll-text-muted)]">
                      <th className="py-2">CEP inicial</th>
                      <th className="py-2">CEP final</th>
                      <th className="py-2">Peso (kg)</th>
                      <th className="py-2">Valor</th>
                      <th className="py-2">Prazo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[color:var(--sll-border)]">
                    {rates.rows.map((r, idx) => (
                      <tr key={idx}>
                        <td className="py-1.5 font-mono text-xs">{fmtCep(r.cep_from)}</td>
                        <td className="py-1.5 font-mono text-xs">{fmtCep(r.cep_to)}</td>
                        <td className="py-1.5 text-xs">
                          {(r.weight_min_g / 1000).toFixed(2)} até {r.weight_max_g != null ? `${(r.weight_max_g / 1000).toFixed(2)} kg` : '∞'}
                        </td>
                        <td className="py-1.5 font-semibold">{brl(r.price)}</td>
                        <td className="py-1.5 text-xs">
                          {r.days_min != null || r.days_max != null ? `${r.days_min ?? r.days_max} a ${r.days_max ?? r.days_min} d` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </SllModal>
      )}
    </section>
  );
}