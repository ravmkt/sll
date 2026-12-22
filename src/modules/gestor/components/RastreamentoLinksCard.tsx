import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Save, Sparkles } from 'lucide-react';
import {
  getShippingCatalog,
  saveShippingMethod,
  type ShippingMethod,
} from '../services/fretesCatalogo';

type Props = {
  storeId: string;
  canEdit: boolean;
};

function suggestTrackingUrl(name: string, provider?: string | null, kind?: string | null): string | null {
  const k = String(kind ?? '').toLowerCase();
  const hay = `${name} ${provider ?? ''} ${k}`.toLowerCase();

  // Integradoras com rastreio proprio (prioridade sobre nome do servico como SEDEX/PAC)
  if (/melhor[_\s-]*envio/.test(k) || /melhor\s*envio/.test(hay)) {
    return 'https://www.melhorrastreio.com.br/rastreio/{codigo}';
  }
  if (/frenet/.test(hay)) return 'https://www.frenet.com.br/rastreio/{codigo}';
  if (/kangu/.test(hay)) return 'https://www.kangu.com.br/rastreio/{codigo}';
  if (/super\s*frete/.test(hay)) return 'https://rastreio.superfrete.com/#/tracking/{codigo}';

  // Transportadoras diretas
  if (/correios|\bpac\b|\bsedex\b/.test(hay)) return 'https://rastreamento.correios.com.br/app/index.php';
  if (/jadlog/.test(hay)) return 'https://www.jadlog.com.br/tracking';
  if (/loggi/.test(hay)) return 'https://www.loggi.com/rastreador/';
  if (/azul\s*cargo/.test(hay)) return 'https://www.azulcargoexpress.com.br/Rastreio/Rastreio';
  if (/latam\s*cargo/.test(hay)) return 'https://www.latamcargo.com/pt/trackshipment';
  if (/total\s*express/.test(hay)) return 'https://tracking.totalexpress.com.br/';
  if (/j\s*&\s*t|jt\s*express/.test(hay)) return 'https://www.jtexpress.com.br/trajectoryQuery';
  if (/braspress/.test(hay)) return 'https://www.braspress.com/rastreamento/';
  if (/buslog/.test(hay)) return 'https://www.buslog.com.br/rastreamento';
  return null;
}
export default function RastreamentoLinksCard({ storeId, canEdit }: Props) {
  const [methods, setMethods] = useState<ShippingMethod[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [editable, setEditable] = useState(canEdit);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [autoBusy, setAutoBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setFeedback(null);
    try {
      const cat = await getShippingCatalog(storeId);
      setEditable(canEdit && !!cat.can_edit);
      setMethods(cat.methods ?? []);
      const next: Record<string, string> = {};
      for (const m of cat.methods ?? []) {
        next[m.id] = m.tracking_url ?? '';
      }
      setDrafts(next);
    } catch {
      setFeedback('Não foi possível carregar as formas de envio.');
    } finally {
      setLoading(false);
    }
  }, [storeId, canEdit]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveOne = async (m: ShippingMethod, overrideUrl?: string) => {
    const url = (overrideUrl !== undefined ? overrideUrl : drafts[m.id] ?? '').trim();
    setBusyId(m.id);
    setFeedback(null);
    try {
      await saveShippingMethod(storeId, {
        id: m.id,
        name: m.name,
        kind: m.kind,
        optionId: m.shipping_option_id ?? null,
        melhorEnvioServiceId: m.melhor_envio_service_id ?? null,
        provider: m.provider ?? '',
        service: m.service ?? '',
        trackingUrl: url,
        active: m.active ?? true,
      } as any);
      setMethods((prev) => prev.map((x) => (x.id === m.id ? { ...x, tracking_url: url || null } : x)));
      setDrafts((prev) => ({ ...prev, [m.id]: url }));
      setFeedback(`Link de "${m.name}" salvo com sucesso.`);
    } catch {
      setFeedback(`Erro ao salvar o link de "${m.name}".`);
    } finally {
      setBusyId(null);
    }
  };

  const handleAutoFill = async () => {
    setAutoBusy(true);
    setFeedback(null);
    let filled = 0;
    const nextDrafts = { ...drafts };

    for (const m of methods) {
      const current = (nextDrafts[m.id] ?? '').trim();
      if (current && current.includes('{codigo}')) continue;
      const suggested = suggestTrackingUrl(m.name, m.provider, m.kind);
      if (suggested) {
        nextDrafts[m.id] = suggested;
        try {
          await saveShippingMethod(storeId, {
            id: m.id,
            name: m.name,
            kind: m.kind,
            optionId: m.shipping_option_id ?? null,
            melhorEnvioServiceId: m.melhor_envio_service_id ?? null,
            provider: m.provider ?? '',
            service: m.service ?? '',
            trackingUrl: suggested,
            active: m.active ?? true,
          } as any);
          filled++;
        } catch {
          // Mantem no draft para o lojista tentar salvar manualmente
        }
      }
    }

    setDrafts(nextDrafts);
    setMethods((prev) =>
      prev.map((m) => ({
        ...m,
        tracking_url: (nextDrafts[m.id] ?? '').trim() || m.tracking_url,
      }))
    );
    setAutoBusy(false);
    setFeedback(
      filled > 0
        ? `${filled} link(s) preenchido(s) automaticamente. As demais formas podem ser informadas manualmente.`
        : 'Nenhum novo link automático encontrado para as formas sem link. Preencha manualmente ao lado de cada envio.'
    );
  };

  return (
    <div className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-card-bg)] p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[color:var(--sll-p-text)]">Links de rastreamento</h2>
          <p className="mt-0.5 text-xs text-[color:var(--sll-text-muted)]">
            Cadastre o link de rastreio de cada forma de envio. Use {'{codigo}'} no link (ex.: https://www.melhorrastreio.com.br/rastreio/{'{codigo}'}) para o cliente clicar e já abrir o rastreio preenchido.
          </p>
        </div>
        {editable && methods.length > 0 && (
          <button
            type="button"
            disabled={autoBusy || loading}
            onClick={() => void handleAutoFill()}
            className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[color:var(--sll-b-brand)] px-3.5 py-2 text-xs font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            <Sparkles size={14} />
            {autoBusy ? 'Buscando links...' : 'Puxar links automaticamente'}
          </button>
        )}
      </div>

      {feedback && (
        <div className="mt-3 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-medium text-sky-800 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200">
          {feedback}
        </div>
      )}

      {loading ? (
        <div className="py-8 text-center text-sm text-[color:var(--sll-text-muted)]">
          Carregando formas de envio...
        </div>
      ) : methods.length === 0 ? (
        <div className="py-8 text-center text-sm text-[color:var(--sll-text-muted)]">
          Nenhuma forma de envio cadastrada ainda. Cadastre ou vincule seus fretes na aba Vínculos.
        </div>
      ) : (
        <div className="mt-4 divide-y divide-[color:var(--sll-b-card-bd)]">
          {methods.map((m) => {
            const val = drafts[m.id] ?? '';
            const isSaving = busyId === m.id;
            return (
              <div
                key={m.id}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
              >
                <div className="min-w-0 sm:w-64">
                  <div className="truncate text-sm font-bold text-[color:var(--sll-p-text)]">
                    {m.name}
                  </div>
                  <div className="text-[11px] text-[color:var(--sll-text-muted)]">
                    {m.provider ? `${m.provider} · ` : ''}{m.kind}
                  </div>
                </div>

                <div className="flex flex-1 items-center gap-2">
                  <input
                    type="url"
                    value={val}
                    disabled={!editable || isSaving || autoBusy}
                    onChange={(e) => setDrafts((prev) => ({ ...prev, [m.id]: e.target.value }))}
                    placeholder="https://..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[color:var(--sll-b-brand)] focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  {val.trim() && (
                    <a
                      href={val.trim()}
                      target="_blank"
                      rel="noreferrer"
                      title="Abrir link de rastreio"
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:text-[color:var(--sll-b-brand)] dark:border-slate-700"
                    >
                      <ExternalLink size={14} />
                    </a>
                  )}
                  {editable && (
                    <button
                      type="button"
                      disabled={isSaving || autoBusy}
                      onClick={() => void handleSaveOne(m)}
                      className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[color:var(--sll-b-brand)] px-3 text-xs font-bold text-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand-soft)] disabled:opacity-60"
                    >
                      <Save size={13} />
                      {isSaving ? 'Salvando...' : 'Salvar'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}


