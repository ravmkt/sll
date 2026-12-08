import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Eye, FileSpreadsheet, Loader2, Plus, Trash2, Upload, X } from 'lucide-react';
import { sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { showError, showSuccess } from '@/utils/toast';
import { brl } from '../services/clientes';
import {
  deleteShippingTable, importShippingRates, listShippingRates, listShippingTables,
  parseRatesFile, ratesTemplateCsv, saveShippingTable,
} from '../services/logisticaFrete';
import type { ShippingRateLine, ShippingTable } from '../services/logisticaFrete';

type Props = { storeId: string; canEdit: boolean };

const cardCls = 'rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm';
const overlayCls = 'fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4';
const panelCls = 'w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-6 shadow-xl';

const fmtCep = (s: string) => (s.length === 8 ? `${s.slice(0, 5)}-${s.slice(5)}` : s);

export default function FretePlanilhaCard({ storeId, canEdit }: Props) {
  const [tables, setTables] = useState<ShippingTable[]>([]);
  const [editable, setEditable] = useState(canEdit);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [name, setName] = useState('');
  const [handlingDays, setHandlingDays] = useState('0');
  const [viewTable, setViewTable] = useState<ShippingTable | null>(null);
  const [rates, setRates] = useState<{ total: number; rows: ShippingRateLine[] } | null>(null);
  const [cepFilter, setCepFilter] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const targetTableRef = useRef<string | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await listShippingTables(storeId);
      setTables(d.tables);
      setEditable(canEdit && d.can_edit);
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar tabelas de frete.');
    } finally {
      setLoading(false);
    }
  }, [storeId, canEdit]);

  useEffect(() => { void load(); }, [load]);

  const downloadTemplate = () => {
    const blob = new Blob(['\uFEFF' + ratesTemplateCsv()], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'modelo-frete-planilha.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const createTable = async () => {
    if (!name.trim()) { showError('Informe o nome da tabela.'); return; }
    setBusy('create');
    try {
      const d = await saveShippingTable(storeId, {
        name: name.trim(),
        active: true,
        handling_days: Math.max(0, Math.min(60, Number(handlingDays) || 0)),
      });
      setTables(d.tables);
      setNewOpen(false);
      setName('');
      setHandlingDays('0');
      showSuccess('Tabela criada. Agora importe a planilha CSV ou XLSX.');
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
        id: t.id, name: t.name, active: !t.active, handling_days: t.handling_days,
      });
      setTables(d.tables);
      showSuccess('Tabela atualizada.');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const remove = async (t: ShippingTable) => {
    if (!window.confirm(`Excluir a tabela "${t.name}" e todas as suas faixas?`)) return;
    setBusy(t.id);
    try {
      const d = await deleteShippingTable(storeId, t.id);
      setTables(d.tables);
      showSuccess('Tabela excluída.');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const triggerImport = (tableId: string) => {
    targetTableRef.current = tableId;
    if (fileRef.current) {
      fileRef.current.value = '';
      fileRef.current.click();
    }
  };

  const onFile = async (file: File | undefined) => {
    const tableId = targetTableRef.current;
    if (!file || !tableId) return;
    setBusy(`imp:${tableId}`);
    try {
      const parsed = await parseRatesFile(file);
      const res = await importShippingRates(storeId, tableId, parsed, true);
      if (!res.ok) {
        const first = res.errors[0];
        throw new Error(`Encontrados ${res.error_count} erro(s) na planilha${first ? ` (linha ${first.line}: ${first.message})` : ''}.`);
      }
      showSuccess(`${res.imported} faixa(s) importada(s) com sucesso.`);
      await load();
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
            Importe tabelas de frete por faixa de CEP e peso (CSV ou Excel XLSX).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={downloadTemplate} className={sllBtnGhost}>
            <Download size={15} /> Baixar modelo CSV
          </button>
          {editable && (
            <button type="button" onClick={() => setNewOpen(true)} className={sllBtnPrimary}>
              <Plus size={15} /> Nova tabela
            </button>
          )}
        </div>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept=".csv,.txt,.xlsx,.xls"
        className="hidden"
        onChange={(e) => void onFile(e.target.files?.[0])}
      />

      {loading ? (
        <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /></div>
      ) : tables.length === 0 ? (
        <p className="sll-body-muted mt-3">Nenhuma tabela de frete por planilha cadastrada.</p>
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
                  {t.rates} faixa(s) de CEP · Manuseio: {t.handling_days} dia(s)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button type="button" className={sllBtnGhost} onClick={() => { setCepFilter(''); void openView(t); }}>
                  <Eye size={14} /> Ver faixas
                </button>
                {editable && (
                  <>
                    <button type="button" disabled={busy === `imp:${t.id}`} className={sllBtnGhost} onClick={() => triggerImport(t.id)}>
                      {busy === `imp:${t.id}` ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                      Importar CSV/XLSX
                    </button>
                    <button type="button" disabled={busy === t.id} className={sllBtnGhost} onClick={() => void toggleActive(t)}>
                      {t.active ? 'Desativar' : 'Ativar'}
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

      {newOpen && (
        <div className={overlayCls} onClick={(e) => { if (e.target === e.currentTarget && busy !== 'create') setNewOpen(false); }}>
          <div className="w-full max-w-md rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-[color:var(--sll-b-bd-200)] pb-3">
              <h3 className="text-lg font-semibold text-[color:var(--sll-b-tx-100)]">Nova tabela de frete</h3>
              <button type="button" onClick={() => setNewOpen(false)} className="text-[color:var(--sll-b-tx-400)]"><X size={18} /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-sm font-medium text-[color:var(--sll-b-tx-200)]">Nome da tabela *</label>
                <input className={sllFieldCls} placeholder="Ex.: Transportadora Sul/Sudeste" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-[color:var(--sll-b-tx-200)]">Prazo adicional de manuseio (dias)</label>
                <input className={sllFieldCls} type="number" min={0} max={60} value={handlingDays} onChange={(e) => setHandlingDays(e.target.value)} />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className={sllBtnGhost} onClick={() => setNewOpen(false)}>Cancelar</button>
              <button type="button" disabled={busy === 'create'} className={sllBtnPrimary} onClick={() => void createTable()}>
                {busy === 'create' && <Loader2 size={15} className="animate-spin" />}Criar tabela
              </button>
            </div>
          </div>
        </div>
      )}

      {viewTable && (
        <div className={overlayCls} onClick={(e) => { if (e.target === e.currentTarget) setViewTable(null); }}>
          <div className={panelCls}>
            <div className="mb-4 flex items-center justify-between border-b border-[color:var(--sll-b-bd-200)] pb-3">
              <div>
                <h3 className="text-lg font-semibold text-[color:var(--sll-b-tx-100)]">{viewTable.name}</h3>
                <p className="sll-caption">{rates ? `${rates.total} faixa(s) cadastrada(s)` : 'Carregando...'}</p>
              </div>
              <button type="button" onClick={() => setViewTable(null)} className="text-[color:var(--sll-b-tx-400)]"><X size={18} /></button>
            </div>
            <div className="mb-3 flex gap-2">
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
              <div className="overflow-x-auto">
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
        </div>
      )}
    </section>
  );
}