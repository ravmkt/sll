import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter, AlignLeft, AlignRight, ArrowLeft, Barcode, Bold, Copy, Eye, FileSpreadsheet,
  ImagePlus, Layers, Loader2, Pencil, Plus, Printer, Save, Trash2, Type,
} from 'lucide-react';
import { useLoja } from '@/contexts/LojaContext';
import { SllPageHeader } from '@/components/sll/SllPageHeader';
import { SllField, SllFilterBar, SllSearch, sllFieldCls } from '@/components/sll/SllFilterBar';
import { sllBtnGhost, sllBtnPrimary } from '@/components/sll/SllModal';
import { ConfirmDangerModal } from '@/components/common/AppModal';
import { showError, showSuccess } from '@/utils/toast';
import { useGestorAccess } from '../hooks/useGestorAccess';
import { getCompany } from '../services/empresa';
import { fmtCep, fmtCnpjCpf } from '../services/fornecedoresLookup';
import {
  DEFAULT_PAGE_CONFIG, ENTITY_LABELS, ENTITY_SHORT, FIELDS_BY_ENTITY,
  deleteLabelTemplate, listLabelTemplates, saveLabelTemplate, uploadLabelCustomImage,
} from '../services/etiquetasConfig';
import type {
  FieldDef, LabelAlign, LabelElement, LabelElementKind, LabelEntityType, LabelPageConfig, LabelTemplate,
} from '../services/etiquetasConfig';

const SIZE_PRESETS: { label: string; w: number; h: number }[] = [
  { label: '40 × 25 mm (Tag pequena)', w: 40, h: 25 },
  { label: '50 × 30 mm (Gôndola / SKU)', w: 50, h: 30 },
  { label: '90 × 29 mm (Ordem / Endereço)', w: 90, h: 29 },
  { label: '100 × 150 mm (Envio / DANFE)', w: 100, h: 150 },
];

type CompanyInfo = {
  name: string;
  legalName: string;
  cnpj: string;
  address: string;
  logo: string;
};

function FakeBarcodeSvg({ value, showText, fontSize }: { value: string; showText: boolean; fontSize: number }) {
  const clean = (value || '7898901234567').trim();
  const bars: { x: number; w: number }[] = [];
  let cursor = 2;
  for (let i = 0; i < Math.max(clean.length * 3, 28); i++) {
    const code = clean.charCodeAt(i % clean.length) + i * 17;
    const w = code % 3 === 0 ? 2.2 : code % 2 === 0 ? 1.4 : 0.9;
    const gap = code % 4 === 0 ? 2.0 : 1.1;
    bars.push({ x: cursor, w });
    cursor += w + gap;
  }
  const totalW = Math.max(cursor + 2, 60);

  return (
    <div className="flex h-full w-full flex-col items-center justify-center overflow-hidden">
      <svg viewBox={`0 0 ${totalW} 32`} preserveAspectRatio="none" className="h-full min-h-0 w-full flex-1">
        {bars.map((b, idx) => (
          <rect key={idx} x={b.x} y={0} width={b.w} height={32} fill="#0f172a" />
        ))}
      </svg>
      {showText && (
        <span
          style={{ fontSize: `${Math.max(5.5, fontSize)}pt`, lineHeight: 1.1 }}
          className="mt-0.5 max-w-full truncate font-mono font-semibold tracking-wider text-slate-900"
        >
          {clean}
        </span>
      )}
    </div>
  );
}

function FakeQrSvg() {
  const cells = [
    [1,1,1,1,1,0,1,0,1,1,1,1,1],
    [1,0,0,0,1,0,0,1,1,0,0,0,1],
    [1,0,1,0,1,0,1,0,1,0,1,0,1],
    [1,0,0,0,1,0,1,1,1,0,0,0,1],
    [1,1,1,1,1,0,1,0,1,1,1,1,1],
    [0,0,0,0,0,0,1,0,0,0,0,0,0],
    [1,0,1,1,0,1,1,1,0,1,1,0,1],
    [0,1,0,0,1,0,0,1,1,0,0,1,0],
    [1,1,1,1,1,0,1,0,1,0,1,1,0],
    [1,0,0,0,1,0,0,1,0,1,0,0,1],
    [1,0,1,0,1,0,1,1,1,0,1,0,1],
    [1,0,0,0,1,0,1,0,0,1,0,1,0],
    [1,1,1,1,1,0,1,1,0,1,1,0,1],
  ];
  return (
    <svg viewBox="0 0 13 13" className="h-full w-full object-contain">
      {cells.flatMap((row, r) =>
        row.map((on, c) => (on ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0f172a" /> : null)),
      )}
    </svg>
  );
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export default function EtiquetasConfigPage() {
  const { storeId, loading: lojaLoading } = useLoja();
  const { can } = useGestorAccess();
  const canEdit = can('configuracoes', 'editar');

  const [templates, setTemplates] = useState<LabelTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<'' | LabelEntityType>('');
  const [company, setCompany] = useState<CompanyInfo>({ name: '', legalName: '', cnpj: '', address: '', logo: '' });

  const [editing, setEditing] = useState<{
    id: string | null;
    name: string;
    entity_type: LabelEntityType;
    width_mm: number;
    height_mm: number;
    page_config: LabelPageConfig;
    elements: LabelElement[];
  } | null>(null);

  const [selectedElId, setSelectedElId] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<'etiqueta' | 'pagina'>('etiqueta');
  const [previewMode, setPreviewMode] = useState<'real' | 'layout'>('real');
  const [saving, setSaving] = useState(false);
  const [imgBusy, setImgBusy] = useState(false);
  const [removing, setRemoving] = useState<LabelTemplate | null>(null);
  const [deleting, setDeleting] = useState(false);

  const imgInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    id: string;
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const load = useCallback(async () => {
    if (!storeId) { setLoading(false); return; }
    setLoading(true);
    try {
      const [list, compRes] = await Promise.all([
        listLabelTemplates(storeId),
        getCompany(storeId).catch(() => null),
      ]);
      setTemplates(list);
      if (compRes?.company) {
        const c = compRes.company;
        const streetLine = [c.street, c.number, c.complement].filter(Boolean).join(', ');
        const cityUf = [c.district, c.city && c.state ? `${c.city}/${c.state}` : (c.city || c.state)].filter(Boolean).join(' - ');
        const zipFmt = c.zip ? `CEP ${fmtCep(c.zip)}` : '';
        const fullAddr = [streetLine, cityUf, zipFmt].filter(Boolean).join(' · ');
        setCompany({
          name: (c.trade_name || c.legal_name || '').trim(),
          legalName: (c.legal_name || c.trade_name || '').trim(),
          cnpj: c.cnpj ? fmtCnpjCpf(c.cnpj) : '',
          address: fullAddr,
          logo: (c.logo_url || '').trim(),
        });
      }
    } catch (e) {
      showError((e as Error).message || 'Erro ao carregar etiquetas.');
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => { if (!lojaLoading) void load(); }, [lojaLoading, load]);

  const scalePxPerMm = useMemo(() => {
    if (!editing) return 4;
    const maxW = 540;
    const maxH = 440;
    const sx = maxW / Math.max(editing.width_mm, 20);
    const sy = maxH / Math.max(editing.height_mm, 20);
    return Math.max(2.4, Math.min(7.5, Math.min(sx, sy)));
  }, [editing]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const d = dragRef.current;
      if (!d || !editing) return;
      const dxMm = (e.clientX - d.startX) / scalePxPerMm;
      const dyMm = (e.clientY - d.startY) / scalePxPerMm;

      setEditing((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          elements: prev.elements.map((el) => {
            if (el.id !== d.id) return el;
            if (d.mode === 'move') {
              const nx = Math.max(0, Math.min(r1(prev.width_mm - el.w), r1(d.origX + dxMm)));
              const ny = Math.max(0, Math.min(r1(prev.height_mm - el.h), r1(d.origY + dyMm)));
              return { ...el, x: nx, y: ny };
            }
            const nw = Math.max(4, Math.min(r1(prev.width_mm - el.x), r1(d.origW + dxMm)));
            const nh = Math.max(1, Math.min(r1(prev.height_mm - el.y), r1(d.origH + dyMm)));
            return { ...el, w: nw, h: nh };
          }),
        };
      });
    };
    const onUp = () => { dragRef.current = null; };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [editing, scalePxPerMm]);

  const openCreate = () => {
    const def = templates.find((t) => t.is_default && t.entity_type === 'product');
    setEditing({
      id: null,
      name: 'Nova etiqueta personalizada',
      entity_type: 'product',
      width_mm: def?.width_mm ?? 50,
      height_mm: def?.height_mm ?? 30,
      page_config: { ...(def?.page_config ?? DEFAULT_PAGE_CONFIG) },
      elements: def ? def.elements.map((e) => ({ ...e, id: crypto.randomUUID() })) : [],
    });
    setSelectedElId(null);
    setPreviewMode('real');
  };

  const openEdit = (tpl: LabelTemplate, asCopy = false) => {
    setEditing({
      id: tpl.is_default || asCopy ? null : tpl.id,
      name: tpl.is_default || asCopy ? `${tpl.name} (Personalizada)` : tpl.name,
      entity_type: tpl.entity_type,
      width_mm: tpl.width_mm,
      height_mm: tpl.height_mm,
      page_config: { ...DEFAULT_PAGE_CONFIG, ...tpl.page_config },
      elements: tpl.elements.map((e) => ({ ...e })),
    });
    setSelectedElId(tpl.elements[0]?.id ?? null);
    setPreviewMode('real');
  };

  const addField = (f: FieldDef) => {
    if (!editing) return;
    const isLine = f.defaultKind === 'divider';
    const isImg = f.defaultKind === 'logo' || f.defaultKind === 'image';
    const isCode = f.defaultKind === 'barcode' || f.defaultKind === 'qrcode';
    const w = isImg ? Math.min(20, editing.width_mm - 4) : isCode ? Math.min(40, editing.width_mm - 4) : Math.min(editing.width_mm - 4, 44);
    const h = isLine ? 1 : isImg ? 15 : isCode ? 14 : 6;
    const newEl: LabelElement = {
      id: crypto.randomUUID(),
      field: f.key,
      label: f.label,
      kind: f.defaultKind,
      x: 2,
      y: Math.min(Math.max(2, editing.elements.length * 4), Math.max(2, editing.height_mm - h - 1)),
      w: Math.max(6, r1(w)),
      h: r1(h),
      fontSize: 8,
      bold: false,
      align: isCode ? 'center' : 'left',
      prefix: f.key === 'custom_text' ? f.sample : '',
      showText: true,
      imageUrl: '',
    };
    setEditing({ ...editing, elements: [...editing.elements, newEl] });
    setSelectedElId(newEl.id);
  };

  const updateSelected = (patch: Partial<LabelElement>) => {
    if (!editing || !selectedElId) return;
    setEditing({
      ...editing,
      elements: editing.elements.map((el) => (el.id === selectedElId ? { ...el, ...patch } : el)),
    });
  };

  const handleUploadCustomImg = async (file?: File) => {
    if (imgInputRef.current) imgInputRef.current.value = '';
    if (!file || !storeId || !selectedElId) return;
    setImgBusy(true);
    try {
      const url = await uploadLabelCustomImage(storeId, file);
      updateSelected({ kind: 'image', imageUrl: url });
      showSuccess('Imagem inserida na etiqueta.');
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setImgBusy(false);
    }
  };

  const removeSelected = () => {
    if (!editing || !selectedElId) return;
    setEditing({
      ...editing,
      elements: editing.elements.filter((el) => el.id !== selectedElId),
    });
    setSelectedElId(null);
  };

  const handleSave = async () => {
    if (!storeId || !editing) return;
    if (!editing.name.trim()) { showError('Informe a descrição / nome da etiqueta.'); return; }
    setSaving(true);
    try {
      const saved = await saveLabelTemplate(storeId, editing);
      showSuccess('Modelo de etiqueta salvo.');
      setEditing({
        id: saved.id,
        name: saved.name,
        entity_type: saved.entity_type,
        width_mm: saved.width_mm,
        height_mm: saved.height_mm,
        page_config: saved.page_config,
        elements: saved.elements,
      });
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!storeId || !removing) return;
    setDeleting(true);
    try {
      await deleteLabelTemplate(storeId, removing.id);
      showSuccess('Modelo excluído.');
      setRemoving(null);
      await load();
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setDeleting(false);
    }
  };

  const resolveSample = (el: LabelElement): string => {
    if (!editing) return el.label;
    if (el.field === 'custom_text') return el.prefix || 'Texto livre';
    if (el.field === 'store_name') return `${el.prefix}${company.name || company.legalName || 'Minha Loja'}`;
    if (el.field === 'store_cnpj') return `${el.prefix}${company.cnpj || 'Configure o CNPJ em Empresa'}`;
    if (el.field === 'store_address') return `${el.prefix}${company.address || 'Configure o endereço em Configurações > Empresa'}`;
    const defs = FIELDS_BY_ENTITY[editing.entity_type] ?? [];
    const hit = defs.find((d) => d.key === el.field);
    const val = hit?.sample ?? el.label;
    return `${el.prefix}${val}`;
  };

  const buildBarcodeSvgHtml = (value: string) => {
    const clean = (value || '7898901234567').trim();
    const rects: string[] = [];
    let cursor = 2;
    for (let i = 0; i < Math.max(clean.length * 3, 28); i++) {
      const code = clean.charCodeAt(i % clean.length) + i * 17;
      const bw = code % 3 === 0 ? 2.2 : code % 2 === 0 ? 1.4 : 0.9;
      const gap = code % 4 === 0 ? 2.0 : 1.1;
      rects.push(`<rect x="${cursor}" y="0" width="${bw}" height="32" fill="#000" />`);
      cursor += bw + gap;
    }
    const totalW = Math.max(cursor + 2, 60);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} 32" preserveAspectRatio="none" style="width:100%;flex:1;min-height:0;display:block;">${rects.join('')}</svg>`;
  };

  const buildQrSvgHtml = () => {
    const cells = [
      [1,1,1,1,1,0,1,0,1,1,1,1,1],
      [1,0,0,0,1,0,0,1,1,0,0,0,1],
      [1,0,1,0,1,0,1,0,1,0,1,0,1],
      [1,0,0,0,1,0,1,1,1,0,0,0,1],
      [1,1,1,1,1,0,1,0,1,1,1,1,1],
      [0,0,0,0,0,0,1,0,0,0,0,0,0],
      [1,0,1,1,0,1,1,1,0,1,1,0,1],
      [0,1,0,0,1,0,0,1,1,0,0,1,0],
      [1,1,1,1,1,0,1,0,1,0,1,1,0],
      [1,0,0,0,1,0,0,1,0,1,0,0,1],
      [1,0,1,0,1,0,1,1,1,0,1,0,1],
      [1,0,0,0,1,0,1,0,0,1,0,1,0],
      [1,1,1,1,1,0,1,1,0,1,1,0,1],
    ];
    const rects = cells.flatMap((row, r) =>
      row.map((on, c) => (on ? `<rect x="${c}" y="${r}" width="1" height="1" fill="#000" />` : '')),
    ).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 13 13" style="width:100%;height:100%;object-fit:contain;display:block;">${rects}</svg>`;
  };

  const printTest = () => {
    if (!editing) return;
    const w = window.open('', '_blank');
    if (!w) { showError('Libere os pop-ups para imprimir o teste.'); return; }
    const esc = (s: string) => s.replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m] || m));
    const blocksHtml = editing.elements.map((el) => {
      const style = `position:absolute;left:${el.x}mm;top:${el.y}mm;width:${el.w}mm;height:${el.h}mm;box-sizing:border-box;`;
      if (el.kind === 'divider') {
        return `<div style="${style}border-top:1px solid #000;"></div>`;
      }
      if (el.kind === 'logo') {
        return company.logo
          ? `<div style="${style}display:flex;align-items:center;justify-content:center;overflow:hidden;"><img src="${esc(company.logo)}" style="max-width:100%;max-height:100%;object-fit:contain;display:block;" /></div>`
          : `<div style="${style}border:1px dashed #666;display:flex;align-items:center;justify-content:center;font-size:7pt;font-weight:bold;text-align:center;">${esc(company.name || 'LOGO')}</div>`;
      }
      if (el.kind === 'image') {
        return el.imageUrl
          ? `<div style="${style}display:flex;align-items:center;justify-content:center;overflow:hidden;"><img src="${esc(el.imageUrl)}" style="max-width:100%;max-height:100%;object-fit:contain;display:block;" /></div>`
          : `<div style="${style}border:1px dashed #666;display:flex;align-items:center;justify-content:center;font-size:7pt;">IMAGEM</div>`;
      }
      const txt = resolveSample(el);
      if (el.kind === 'barcode') {
        return `<div style="${style}display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden;">${buildBarcodeSvgHtml(txt)}${el.showText ? `<div style="font-family:monospace;font-size:${Math.max(5.5, el.fontSize)}pt;line-height:1.1;margin-top:0.4mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">${esc(txt)}</div>` : ''}</div>`;
      }
      if (el.kind === 'qrcode') {
        return `<div style="${style}display:flex;align-items:center;justify-content:center;overflow:hidden;">${buildQrSvgHtml()}</div>`;
      }
      return `<div style="${style}font-size:${el.fontSize}pt;font-weight:${el.bold ? '700' : '400'};text-align:${el.align};line-height:1.15;word-break:break-word;overflow-wrap:anywhere;">${esc(txt)}</div>`;
    }).join('');

    w.document.open();
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><style>@page{size:${editing.width_mm}mm ${editing.height_mm}mm;margin:0}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}html,body{margin:0;padding:0;width:${editing.width_mm}mm;height:${editing.height_mm}mm;font-family:Arial,sans-serif;color:#000;background:#fff}</style></head><body><div style="position:relative;width:${editing.width_mm}mm;height:${editing.height_mm}mm;background:#fff;">${blocksHtml}</div><script>(function(){var imgs=Array.prototype.slice.call(document.images);function go(){setTimeout(function(){window.focus();window.print();},120);}if(!imgs.length){go();return;}var left=imgs.length;imgs.forEach(function(img){if(img.complete){if(--left===0)go();}else{img.onload=img.onerror=function(){if(--left===0)go();};}});setTimeout(go,2000);})();</script></body></html>`);
    w.document.close();
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return templates.filter((t) => {
      if (filterType && t.entity_type !== filterType) return false;
      if (!q) return true;
      return t.name.toLowerCase().includes(q) || ENTITY_LABELS[t.entity_type].toLowerCase().includes(q);
    });
  }, [templates, search, filterType]);

  const defaultsList = filtered.filter((t) => t.is_default);
  const customList = filtered.filter((t) => !t.is_default);
  const selectedEl = editing?.elements.find((e) => e.id === selectedElId) ?? null;

  if (loading || lojaLoading) {
    return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-[color:var(--sll-b-brand)]" /></div>;
  }

  // ==================== MODO EDITOR VISUAL + PREVIEW REAL ====================
  if (editing) {
    const availableFields = FIELDS_BY_ENTITY[editing.entity_type] ?? [];
    const groupedFields = availableFields.reduce<Record<string, FieldDef[]>>((acc, f) => {
      (acc[f.group] ??= []).push(f);
      return acc;
    }, {});

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setEditing(null)} className={sllBtnGhost}>
              <ArrowLeft size={16} /> Voltar
            </button>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-[var(--sll-text)]">Modelo de Etiqueta</h1>
              <p className="text-xs text-slate-500">Clique nos campos à esquerda para adicionar e arraste na etiqueta. Os dados da empresa vêm direto de Configurações &gt; Empresa.</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={printTest} className={sllBtnGhost}>
              <Printer size={15} /> Imprimir teste
            </button>
            {canEdit && (
              <button type="button" disabled={saving} onClick={() => void handleSave()} className={sllBtnPrimary}>
                {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} Salvar modelo
              </button>
            )}
          </div>
        </div>

        {/* Dados do Modelo */}
        <section className="rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
          <div className="grid gap-3 sm:grid-cols-[1fr_18rem]">
            <SllField label="Descrição do modelo *">
              <input
                className={sllFieldCls}
                value={editing.name}
                placeholder="Ex.: Etiqueta Térmica 50x30 Código de Barras"
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              />
            </SllField>
            <SllField label="Tipo de etiqueta">
              <select
                className={sllFieldCls + ' cursor-pointer'}
                value={editing.entity_type}
                onChange={(e) => {
                  setEditing({ ...editing, entity_type: e.target.value as LabelEntityType });
                  setSelectedElId(null);
                }}
              >
                {(Object.keys(ENTITY_SHORT) as LabelEntityType[]).map((k) => (
                  <option key={k} value={k}>{ENTITY_SHORT[k]}</option>
                ))}
              </select>
            </SllField>
          </div>
        </section>

        {/* Área de 3 colunas */}
        <div className="grid gap-4 xl:grid-cols-[15.5rem_1fr_18.5rem]">
          {/* Coluna 1: Campos disponíveis */}
          <section className="flex max-h-[36rem] flex-col rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-3 shadow-sm">
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Campos disponíveis</h3>
            <p className="mb-2.5 text-[11px] text-slate-400">Clique para inserir na etiqueta:</p>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
              {Object.entries(groupedFields).map(([grp, list]) => (
                <div key={grp}>
                  <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[color:var(--sll-b-brand)]">{grp}</p>
                  <div className="space-y-1">
                    {list.map((f) => (
                      <button
                        key={f.key}
                        type="button"
                        onClick={() => addField(f)}
                        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:border-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand-soft)] hover:text-[color:var(--sll-b-brand)] dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200"
                      >
                        <span className="truncate">{f.label}</span>
                        <Plus size={13} className="shrink-0 opacity-60" />
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Coluna 2: Canvas Interativo + Preview Real WYSIWYG */}
          <section className="flex flex-col rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-4 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Visualização</span>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {editing.width_mm} × {editing.height_mm} mm
                </span>
              </div>

              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setPreviewMode('real')}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold transition ${
                    previewMode === 'real'
                      ? 'bg-[color:var(--sll-b-brand)] text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  <Eye size={13} /> Preview real
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('layout')}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold transition ${
                    previewMode === 'layout'
                      ? 'bg-[color:var(--sll-b-brand)] text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  <Layers size={13} /> Blocos e grade
                </button>
              </div>
            </div>

            <div
              onClick={() => setSelectedElId(null)}
              className="flex min-h-[26rem] flex-1 items-center justify-center overflow-auto rounded-xl border border-slate-200 bg-slate-100/90 p-6 dark:border-slate-700 dark:bg-slate-900/80"
              style={{
                backgroundImage: 'radial-gradient(circle, rgba(148,163,184,0.35) 1px, transparent 1px)',
                backgroundSize: '14px 14px',
              }}
            >
              <div
                ref={canvasRef}
                onClick={(e) => e.stopPropagation()}
                style={{
                  width: `${editing.width_mm * scalePxPerMm}px`,
                  height: `${editing.height_mm * scalePxPerMm}px`,
                  backgroundImage: previewMode === 'layout'
                    ? `linear-gradient(to right, rgba(148,163,184,0.2) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.2) 1px, transparent 1px)`
                    : undefined,
                  backgroundSize: previewMode === 'layout' ? `${5 * scalePxPerMm}px ${5 * scalePxPerMm}px` : undefined,
                }}
                className="relative shrink-0 rounded-md border border-slate-300 bg-white text-slate-900 shadow-lg"
              >
                {editing.elements.length === 0 && (
                  <div className="flex h-full items-center justify-center p-4 text-center text-xs text-slate-400">
                    Clique em algum campo à esquerda para começar a montar sua etiqueta.
                  </div>
                )}

                {editing.elements.map((el) => {
                  const isSel = el.id === selectedElId;
                  const sampleText = resolveSample(el);
                  const fontPx = Math.max(8, el.fontSize * (scalePxPerMm / 2.83));

                  return (
                    <div
                      key={el.id}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setSelectedElId(el.id);
                        dragRef.current = {
                          id: el.id,
                          mode: 'move',
                          startX: e.clientX,
                          startY: e.clientY,
                          origX: el.x,
                          origY: el.y,
                          origW: el.w,
                          origH: el.h,
                        };
                      }}
                      style={{
                        left: `${el.x * scalePxPerMm}px`,
                        top: `${el.y * scalePxPerMm}px`,
                        width: `${el.w * scalePxPerMm}px`,
                        height: `${Math.max(el.kind === 'divider' ? 4 : 10, el.h * scalePxPerMm)}px`,
                      }}
                      className={`group absolute cursor-move select-none overflow-hidden transition-shadow ${
                        isSel
                          ? 'z-20 ring-2 ring-[color:var(--sll-b-brand)]'
                          : previewMode === 'layout'
                            ? 'z-10 border border-dashed border-slate-400 bg-slate-800/90 text-white'
                            : 'z-10 hover:ring-1 hover:ring-[color:var(--sll-b-brand)]/60'
                      }`}
                    >
                      {previewMode === 'layout' ? (
                        <div className="flex h-full w-full items-center justify-center px-1 text-center text-[10px] font-semibold leading-tight">
                          <span className="truncate">{el.field === 'custom_text' && el.prefix ? el.prefix : el.label}</span>
                        </div>
                      ) : el.kind === 'divider' ? (
                        <div className="mt-1 w-full border-t border-slate-900" />
                      ) : el.kind === 'logo' ? (
                        company.logo ? (
                          <img src={company.logo} alt="Logo da loja" className="h-full w-full object-contain" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center rounded border border-dashed border-slate-400 text-[10px] font-bold text-slate-600">
                            {company.name || 'LOGO'}
                          </div>
                        )
                      ) : el.kind === 'image' ? (
                        el.imageUrl ? (
                          <img src={el.imageUrl} alt="Imagem personalizada" className="h-full w-full object-contain" />
                        ) : (
                          <div className="flex h-full w-full flex-col items-center justify-center rounded border border-dashed border-slate-400 bg-slate-50 px-1 text-center text-[9px] font-semibold text-slate-500">
                            <ImagePlus size={14} className="mb-0.5 opacity-70" />
                            <span>Enviar imagem</span>
                          </div>
                        )
                      ) : el.kind === 'barcode' ? (
                        <FakeBarcodeSvg value={sampleText} showText={el.showText} fontSize={el.fontSize} />
                      ) : el.kind === 'qrcode' ? (
                        <FakeQrSvg />
                      ) : (
                        <div
                          style={{
                            fontSize: `${fontPx}px`,
                            fontWeight: el.bold ? 700 : 400,
                            textAlign: el.align,
                            lineHeight: 1.15,
                          }}
                          className="h-full w-full break-words text-slate-900"
                        >
                          {sampleText}
                        </div>
                      )}

                      {isSel && (
                        <span
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            dragRef.current = {
                              id: el.id,
                              mode: 'resize',
                              startX: e.clientX,
                              startY: e.clientY,
                              origX: el.x,
                              origY: el.y,
                              origW: el.w,
                              origH: el.h,
                            };
                          }}
                          title="Arraste para redimensionar"
                          className="absolute bottom-0 right-0 h-2.5 w-2.5 cursor-nwse-resize bg-[color:var(--sll-b-brand)]"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <p className="mt-2 text-center text-[11px] text-slate-400">
              {previewMode === 'real'
                ? 'Prévia realista com os dados cadastrados em Empresa. Clique em qualquer elemento para ajustar ou trocar imagem.'
                : 'Modo técnico de blocos: arraste e redimensione os campos livremente.'}
            </p>
          </section>

          {/* Coluna 3: Opções (Campo selecionado ou Geral / Página) */}
          <section className="space-y-3 rounded-2xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] p-3.5 shadow-sm">
            {selectedEl ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2 dark:border-slate-700">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[color:var(--sll-b-brand)]">
                    Opções · {selectedEl.label}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setSelectedElId(null)}
                    className="cursor-pointer text-[11px] font-semibold text-slate-400 hover:text-slate-700"
                  >
                    Geral
                  </button>
                </div>

                {/* Upload ou troca de imagem (disponível para Imagem personalizada e também permite substituir Logo da loja por uma imagem própria) */}
                {(selectedEl.kind === 'image' || selectedEl.kind === 'logo') && (
                  <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-700 dark:bg-slate-800/40">
                    <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      {selectedEl.kind === 'logo'
                        ? 'Usando o logotipo de Empresa. Quer usar outra imagem nesta etiqueta?'
                        : 'Imagem da etiqueta (PNG, JPG ou WebP até 2 MB)'}
                    </p>
                    <input
                      ref={imgInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => void handleUploadCustomImg(e.target.files?.[0])}
                    />
                    <button
                      type="button"
                      disabled={imgBusy}
                      onClick={() => imgInputRef.current?.click()}
                      className={sllBtnPrimary + ' w-full !py-1.5 !text-xs'}
                    >
                      {imgBusy ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />}
                      {selectedEl.imageUrl ? 'Trocar imagem' : 'Selecionar imagem do computador'}
                    </button>

                    {selectedEl.kind === 'image' && (
                      <SllField label="Ou cole a URL da imagem">
                        <input
                          className={sllFieldCls + ' !text-xs'}
                          placeholder="https://..."
                          value={selectedEl.imageUrl ?? ''}
                          onChange={(e) => updateSelected({ imageUrl: e.target.value })}
                        />
                      </SllField>
                    )}

                    {selectedEl.kind === 'image' && company.logo && (
                      <button
                        type="button"
                        onClick={() => updateSelected({ kind: 'logo', imageUrl: '' })}
                        className="w-full cursor-pointer text-center text-[11px] font-semibold text-[color:var(--sll-b-brand)] hover:underline"
                      >
                        Voltar a usar o logotipo padrão da Empresa
                      </button>
                    )}
                  </div>
                )}

                {selectedEl.kind !== 'divider' && selectedEl.kind !== 'logo' && selectedEl.kind !== 'image' && (
                  <SllField label="Formato de exibição">
                    <select
                      className={sllFieldCls + ' cursor-pointer'}
                      value={selectedEl.kind}
                      onChange={(e) => updateSelected({ kind: e.target.value as LabelElementKind })}
                    >
                      <option value="text">Texto</option>
                      <option value="barcode">Código de barras (C128)</option>
                      <option value="qrcode">QR Code</option>
                    </select>
                  </SllField>
                )}

                {selectedEl.kind !== 'divider' && selectedEl.kind !== 'logo' && selectedEl.kind !== 'image' && (
                  <SllField label={selectedEl.field === 'custom_text' ? 'Texto exibido' : 'Prefixo / Rótulo (opcional)'}>
                    <input
                      className={sllFieldCls}
                      placeholder={selectedEl.field === 'custom_text' ? 'Digite o texto...' : 'Ex.: SKU: ou R$ '}
                      value={selectedEl.prefix}
                      onChange={(e) => updateSelected({ prefix: e.target.value })}
                    />
                  </SllField>
                )}

                {selectedEl.kind === 'text' && (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <SllField label="Fonte (pt)">
                        <input
                          type="number"
                          min={5}
                          max={36}
                          step={0.5}
                          className={sllFieldCls}
                          value={selectedEl.fontSize}
                          onChange={(e) => updateSelected({ fontSize: Number(e.target.value) || 8 })}
                        />
                      </SllField>

                      <SllField label="Estilo">
                        <button
                          type="button"
                          onClick={() => updateSelected({ bold: !selectedEl.bold })}
                          className={`flex h-[var(--sll-control-h)] w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border text-xs font-bold transition ${
                            selectedEl.bold
                              ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]'
                              : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <Bold size={14} /> Negrito
                        </button>
                      </SllField>
                    </div>

                    <SllField label="Alinhamento">
                      <div className="grid grid-cols-3 gap-1.5">
                        {([
                          { k: 'left', icon: AlignLeft, title: 'Esquerda' },
                          { k: 'center', icon: AlignCenter, title: 'Centralizado' },
                          { k: 'right', icon: AlignRight, title: 'Direita' },
                        ] as { k: LabelAlign; icon: any; title: string }[]).map((a) => (
                          <button
                            key={a.k}
                            type="button"
                            title={a.title}
                            onClick={() => updateSelected({ align: a.k })}
                            className={`flex h-9 cursor-pointer items-center justify-center rounded-lg border transition ${
                              selectedEl.align === a.k
                                ? 'border-[color:var(--sll-b-brand)] bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]'
                                : 'border-slate-200 text-slate-500 dark:border-slate-700'
                            }`}
                          >
                            <a.icon size={15} />
                          </button>
                        ))}
                      </div>
                    </SllField>
                  </>
                )}

                {selectedEl.kind === 'barcode' && (
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                    <input
                      type="checkbox"
                      className="h-4 w-4 cursor-pointer accent-[color:var(--sll-b-brand)]"
                      checked={selectedEl.showText}
                      onChange={(e) => updateSelected({ showText: e.target.checked })}
                    />
                    Informar o código em texto abaixo das barras
                  </label>
                )}

                <div className="grid grid-cols-2 gap-2 border-t border-slate-200 pt-2 dark:border-slate-700">
                  <SllField label="Pos. X (mm)">
                    <input type="number" step={0.5} className={sllFieldCls} value={selectedEl.x} onChange={(e) => updateSelected({ x: Number(e.target.value) || 0 })} />
                  </SllField>
                  <SllField label="Pos. Y (mm)">
                    <input type="number" step={0.5} className={sllFieldCls} value={selectedEl.y} onChange={(e) => updateSelected({ y: Number(e.target.value) || 0 })} />
                  </SllField>
                  <SllField label="Largura (mm)">
                    <input type="number" step={0.5} min={2} className={sllFieldCls} value={selectedEl.w} onChange={(e) => updateSelected({ w: Math.max(2, Number(e.target.value) || 10) })} />
                  </SllField>
                  <SllField label="Altura (mm)">
                    <input type="number" step={0.5} min={1} className={sllFieldCls} value={selectedEl.h} onChange={(e) => updateSelected({ h: Math.max(1, Number(e.target.value) || 5) })} />
                  </SllField>
                </div>

                <button
                  type="button"
                  onClick={removeSelected}
                  className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs font-bold text-rose-600 transition hover:bg-rose-100"
                >
                  <Trash2 size={14} /> Remover campo da etiqueta
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setRightTab('etiqueta')}
                    className={`cursor-pointer rounded-lg py-1.5 text-xs font-bold transition ${
                      rightTab === 'etiqueta' ? 'bg-white text-[color:var(--sll-b-brand)] shadow-sm dark:bg-slate-900' : 'text-slate-500'
                    }`}
                  >
                    Etiqueta
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightTab('pagina')}
                    className={`cursor-pointer rounded-lg py-1.5 text-xs font-bold transition ${
                      rightTab === 'pagina' ? 'bg-white text-[color:var(--sll-b-brand)] shadow-sm dark:bg-slate-900' : 'text-slate-500'
                    }`}
                  >
                    Página / Bobina
                  </button>
                </div>

                {rightTab === 'etiqueta' ? (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <SllField label="Largura (mm)">
                        <input
                          type="number"
                          min={10}
                          max={300}
                          step={1}
                          className={sllFieldCls}
                          value={editing.width_mm}
                          onChange={(e) => setEditing({ ...editing, width_mm: Math.max(10, Number(e.target.value) || 50) })}
                        />
                      </SllField>
                      <SllField label="Altura (mm)">
                        <input
                          type="number"
                          min={10}
                          max={300}
                          step={1}
                          className={sllFieldCls}
                          value={editing.height_mm}
                          onChange={(e) => setEditing({ ...editing, height_mm: Math.max(10, Number(e.target.value) || 30) })}
                        />
                      </SllField>
                    </div>

                    <div>
                      <p className="mb-1.5 text-[11px] font-semibold text-slate-500">Tamanhos prontos</p>
                      <div className="space-y-1">
                        {SIZE_PRESETS.map((p) => (
                          <button
                            key={p.label}
                            type="button"
                            onClick={() => setEditing({ ...editing, width_mm: p.w, height_mm: p.h })}
                            className="w-full cursor-pointer rounded-lg border border-slate-200 px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:border-[color:var(--sll-b-brand)] hover:bg-[color:var(--sll-b-brand-soft)] dark:border-slate-700 dark:text-slate-300"
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="space-y-2.5">
                    <SllField label="Tipo de mídia">
                      <select
                        className={sllFieldCls + ' cursor-pointer'}
                        value={editing.page_config.paper}
                        onChange={(e) => setEditing({
                          ...editing,
                          page_config: { ...editing.page_config, paper: e.target.value as 'thermal' | 'a4' },
                        })}
                      >
                        <option value="thermal">Bobina Térmica (Zebra / Elgin / Argox)</option>
                        <option value="a4">Folha A4 (Pimaco / Adesiva)</option>
                      </select>
                    </SllField>

                    <div className="grid grid-cols-2 gap-2">
                      <SllField label="Colunas por linha">
                        <input
                          type="number"
                          min={1}
                          max={6}
                          className={sllFieldCls}
                          value={editing.page_config.cols}
                          onChange={(e) => setEditing({
                            ...editing,
                            page_config: { ...editing.page_config, cols: Math.max(1, Math.min(6, Number(e.target.value) || 1)) },
                          })}
                        />
                      </SllField>
                      <SllField label="Espaço horiz. (mm)">
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          className={sllFieldCls}
                          value={editing.page_config.gap_x_mm}
                          onChange={(e) => setEditing({
                            ...editing,
                            page_config: { ...editing.page_config, gap_x_mm: Math.max(0, Number(e.target.value) || 0) },
                          })}
                        />
                      </SllField>
                      <SllField label="Margem topo (mm)">
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          className={sllFieldCls}
                          value={editing.page_config.margin_top_mm}
                          onChange={(e) => setEditing({
                            ...editing,
                            page_config: { ...editing.page_config, margin_top_mm: Math.max(0, Number(e.target.value) || 0) },
                          })}
                        />
                      </SllField>
                      <SllField label="Margem esq. (mm)">
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          className={sllFieldCls}
                          value={editing.page_config.margin_left_mm}
                          onChange={(e) => setEditing({
                            ...editing,
                            page_config: { ...editing.page_config, margin_left_mm: Math.max(0, Number(e.target.value) || 0) },
                          })}
                        />
                      </SllField>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    );
  }

  // ==================== TELA DE LISTAGEM: PADROES E CUSTOMIZADAS ====================
  const renderCard = (t: LabelTemplate) => (
    <div
      key={t.id}
      onClick={() => openEdit(t, false)}
      className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[color:var(--sll-b-card-bd)] bg-[color:var(--sll-b-bg-0)] px-4 py-3 shadow-sm transition hover:border-[color:var(--sll-b-brand)]"
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]">
          {t.entity_type === 'product' ? <Barcode size={19} /> : t.entity_type === 'invoice' ? <FileSpreadsheet size={19} /> : <Type size={19} />}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-slate-800 dark:text-white">{t.name}</p>
          <p className="text-xs text-slate-500">
            {ENTITY_LABELS[t.entity_type]} · <span className="font-mono">{t.width_mm} × {t.height_mm} mm</span>
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          title={t.is_default ? 'Personalizar modelo (cria cópia editável)' : 'Editar modelo'}
          onClick={() => openEdit(t, false)}
          className={sllBtnGhost + ' !px-3 !py-1.5 !text-xs'}
        >
          <Pencil size={13} /> {t.is_default ? 'Personalizar' : 'Editar'}
        </button>
        <button
          type="button"
          title="Duplicar"
          onClick={() => openEdit(t, true)}
          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-[color:var(--sll-b-brand)] dark:hover:bg-slate-800"
        >
          <Copy size={15} />
        </button>
        {!t.is_default && canEdit && (
          <button
            type="button"
            title="Excluir"
            onClick={() => setRemoving(t)}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/30"
          >
            <Trash2 size={15} />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      <SllPageHeader
        title="Etiquetas"
        subtitle="Modelos de etiquetas térmicas e folha A4 para produtos, pedidos de venda, DANFE simplificado e clientes."
        actions={canEdit ? (
          <button type="button" onClick={openCreate} className={sllBtnPrimary}>
            <Plus size={16} /> Nova etiqueta
          </button>
        ) : undefined}
      />

      <SllFilterBar>
        <SllSearch value={search} onChange={setSearch} placeholder="Pesquisar modelo de etiqueta..." />
        <SllField label="Tipo" className="w-60">
          <select value={filterType} onChange={(e) => setFilterType(e.target.value as '' | LabelEntityType)} className={sllFieldCls + ' cursor-pointer'}>
            <option value="">Todos os tipos</option>
            {(Object.keys(ENTITY_SHORT) as LabelEntityType[]).map((k) => (
              <option key={k} value={k}>{ENTITY_SHORT[k]}</option>
            ))}
          </select>
        </SllField>
      </SllFilterBar>

      <section className="space-y-2.5">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">Padrões</h2>
        <div className="space-y-2">
          {defaultsList.map(renderCard)}
          {defaultsList.length === 0 && (
            <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-400 dark:border-slate-700 dark:bg-slate-800/50">
              Nenhum modelo padrão encontrado para este filtro.
            </p>
          )}
        </div>
      </section>

      <section className="space-y-2.5">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">Customizadas</h2>
        <div className="space-y-2">
          {customList.map(renderCard)}
          {customList.length === 0 && (
            <p className="rounded-xl border border-dashed border-slate-300 bg-white/60 p-6 text-center text-sm text-slate-400 dark:border-slate-700 dark:bg-slate-800/30">
              Nenhuma etiqueta customizada ainda. Clique em <strong>Personalizar</strong> em qualquer modelo padrão ou em <strong>Nova etiqueta</strong> acima.
            </p>
          )}
        </div>
      </section>

      <ConfirmDangerModal
        open={!!removing}
        title="EXCLUIR ETIQUETA"
        itemName={removing?.name ?? ''}
        message={`Esta ação é irreversível. O modelo "${removing?.name ?? ''}" será excluído permanentemente.`}
        busy={deleting}
        onClose={() => { if (!deleting) setRemoving(null); }}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
