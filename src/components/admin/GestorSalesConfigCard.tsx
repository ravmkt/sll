import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useGestorSalesSource, invalidateGestorSalesSourceCache } from '@/hooks/useGestorSalesSource';

export default function GestorSalesConfigCard() {
  const { config, status, refresh } = useGestorSalesSource();
  const [form, setForm] = useState(config);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (status === 'ready') setForm(config);
  }, [config, status]);

  const save = async () => {
    setSaving(true);
    setMsg(null);
    const { error } = await (supabase as any).rpc('admin_upsert_gestor_sales_config', {
      p_hero_eyebrow: form.hero_eyebrow,
      p_hero_headline: form.hero_headline,
      p_hero_subheadline: form.hero_subheadline,
      p_cta_primary_label: form.cta_primary_label,
      p_cta_secondary_label: form.cta_secondary_label,
      p_founder_spots_total: Number(form.founder_spots_total) || 0,
      p_founder_spots_claimed: Number(form.founder_spots_claimed) || 0,
      p_implementation_price_cents: Number(form.implementation_price_cents) || 0,
      p_implementation_label: form.implementation_label,
      p_nfe_status_label: form.nfe_status_label,
      p_whatsapp_api_status_label: form.whatsapp_api_status_label,
    });
    setSaving(false);
    if (error) {
      setMsg({ ok: false, text: error.message });
      return;
    }
    invalidateGestorSalesSourceCache();
    await refresh();
    setMsg({ ok: true, text: 'Fonte única do Gestor atualizada sem deploy.' });
  };

  return (
    <div className="mb-6 rounded-2xl border border-slate-800 bg-[#111524] p-5 text-white">
      <h3 className="text-sm font-black">Página de Vendas do Gestor (Fonte Única — Bloco C3)</h3>
      <p className="mt-1 text-xs text-slate-400">
        Edita hero, CTAs, vagas de fundador, implantação e status de ativação sem deploy.
      </p>

      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
        <label className="text-xs">
          <span className="mb-1 block text-slate-400">Eyebrow / Hero</span>
          <input
            value={form.hero_eyebrow}
            onChange={(e) => setForm({ ...form, hero_eyebrow: e.target.value })}
            className="w-full rounded-lg border border-slate-700 bg-[#0b0e1a] px-3 py-2 text-sm"
          />
        </label>
        <label className="text-xs">
          <span className="mb-1 block text-slate-400">CTA Principal</span>
          <input
            value={form.cta_primary_label}
            onChange={(e) => setForm({ ...form, cta_primary_label: e.target.value })}
            className="w-full rounded-lg border border-slate-700 bg-[#0b0e1a] px-3 py-2 text-sm"
          />
        </label>
        <label className="text-xs md:col-span-2">
          <span className="mb-1 block text-slate-400">Headline</span>
          <input
            value={form.hero_headline}
            onChange={(e) => setForm({ ...form, hero_headline: e.target.value })}
            className="w-full rounded-lg border border-slate-700 bg-[#0b0e1a] px-3 py-2 text-sm"
          />
        </label>
        <label className="text-xs">
          <span className="mb-1 block text-slate-400">Vagas fundador (total)</span>
          <input
            type="number"
            min={0}
            value={form.founder_spots_total}
            onChange={(e) => setForm({ ...form, founder_spots_total: Number(e.target.value) })}
            className="w-full rounded-lg border border-slate-700 bg-[#0b0e1a] px-3 py-2 text-sm"
          />
        </label>
        <label className="text-xs">
          <span className="mb-1 block text-slate-400">Vagas fundador (preenchidas)</span>
          <input
            type="number"
            min={0}
            value={form.founder_spots_claimed}
            onChange={(e) => setForm({ ...form, founder_spots_claimed: Number(e.target.value) })}
            className="w-full rounded-lg border border-slate-700 bg-[#0b0e1a] px-3 py-2 text-sm"
          />
        </label>
        <label className="text-xs">
          <span className="mb-1 block text-slate-400">Implantação (centavos, 0 = usa rótulo)</span>
          <input
            type="number"
            min={0}
            value={form.implementation_price_cents}
            onChange={(e) => setForm({ ...form, implementation_price_cents: Number(e.target.value) })}
            className="w-full rounded-lg border border-slate-700 bg-[#0b0e1a] px-3 py-2 text-sm"
          />
        </label>
        <label className="text-xs">
          <span className="mb-1 block text-slate-400">Rótulo implantação</span>
          <input
            value={form.implementation_label}
            onChange={(e) => setForm({ ...form, implementation_label: e.target.value })}
            className="w-full rounded-lg border border-slate-700 bg-[#0b0e1a] px-3 py-2 text-sm"
          />
        </label>
      </div>

      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          disabled={saving}
          onClick={save}
          className="rounded-lg bg-[color:var(--sll-b-brand)] px-4 py-2 text-xs font-bold text-white hover:bg-[color:var(--sll-b-brand-hover)] disabled:opacity-50"
        >
          {saving ? 'Salvando...' : 'Salvar configuração'}
        </button>
        {msg && <span className={`text-xs font-bold ${msg.ok ? 'text-emerald-400' : 'text-red-400'}`}>{msg.text}</span>}
      </div>
    </div>
  );
}
