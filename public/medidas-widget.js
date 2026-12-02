/*! SLL Medidas Widget v1.0
GTM (Custom HTML):
<script>
window.SLL_MEDIDAS = {
  storeId: "UUID_DA_LOJA",
  apiBase: "https://flivmllysdhaydhogmhg.supabase.co/functions/v1",
  openSelectors: [".btn-tabela-medidas", ".btn-descubra-tamanho"],
  sizeSelector: ".product-size-option",
  injectAfter: null
};
</script>
<script src="https://SEU-DOMINIO/medidas-widget.js" async></script>
*/
(function () {
  if (window.__sllMedidas) return;
  window.__sllMedidas = true;
  const BASE = ((document.currentScript && document.currentScript.src) || '').replace(/[^\/]*$/, '');

  const cfg = Object.assign({
    storeId: null, apiBase: null, openSelectors: [], openTexts: [], injectAfter: null,
    anchorSelector: null, anchorPosition: 'before', buttonText: 'Descubra seu tamanho',
    sizeSelector: null, productRef: null, image: null, chart: null, charts: null, color: '#111'
  }, window.SLL_MEDIDAS || {});

  const LBL = { bust: 'Busto', waist: 'Cintura', hip: 'Quadril', thigh: 'Coxa', height: 'Altura', foot: 'Pé', length: 'Comprimento', sleeve: 'Manga', ankle: 'Tornozelo' };
  const BODY_KEYS = ['bust', 'waist', 'hip'];
  const COL = { g: '#34c38f', y: '#f5a623', r: '#e5484d' };
  const lbl = (k) => (k === 'bust' && S.gender === 'M' ? 'Tórax' : LBL[k] || k);

  const S = {
    screen: 'table', charts: [], ci: 0, sizes: {}, gender: 'F', h: '', w: '', age: '', pref: 0,
    adj: { bust: 0, waist: 0, hip: 0 }, base: {}, size: null, view: null, err: '', settings: {}
  };

  /* ---------- util ---------- */
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  const anonId = (() => {
    let id = store.get('sll_medidas_anon');
    if (!id) { id = 'a' + Math.random().toString(36).slice(2) + Date.now().toString(36); store.set('sll_medidas_anon', id); }
    return id;
  })();
  const productRef = () => cfg.productRef || location.pathname;
  const productImg = () => {
    if (cfg.image) return cfg.image;
    const m = document.querySelector('meta[property="og:image"]');
    return m ? m.content : '';
  };

  function track(ev, data) {
    const p = Object.assign({ event: 'sll_medidas_' + ev, store_id: cfg.storeId, anon_id: anonId, product_ref: productRef() }, data || {});
    (window.dataLayer = window.dataLayer || []).push(p);
    if (cfg.apiBase && cfg.storeId && navigator.sendBeacon) {
      try { navigator.sendBeacon(cfg.apiBase + '/sizeadvisor-track', new Blob([JSON.stringify(p)], { type: 'text/plain' })); } catch (e) {}
    }
  }

  /* ---------- dados ---------- */
  let loaded = null;
  const ensureData = () => loaded || (loaded = loadCharts().catch((e) => { loaded = null; throw e; }));
  async function loadCharts() {
    if (S.charts.length) return;
    if (cfg.charts) S.charts = cfg.charts;
    else if (cfg.chart) S.charts = [cfg.chart];
    else if (cfg.apiBase && cfg.storeId) {
      const u = cfg.apiBase + '/sizeadvisor-chart?store_id=' + encodeURIComponent(cfg.storeId) + '&product=' + encodeURIComponent(productRef());
      const r = await fetch(u);
      const j = await r.json();
      S.charts = j.charts || (j.chart ? [j.chart] : []);
      S.settings = j.settings || j.widget_settings || {};
    }
    if (S.charts.length) {
      const c = chart();
      S.view = c.rows[0].size;
    }
  }
  const ORDER = { blusa: 0, calca: 1 };
  const list = () => {
    const a = S.charts.filter((c) => c.gender === S.gender);
    const u = S.charts.filter((c) => c.gender === 'U');
    const l = a.length ? a : (u.length ? u : S.charts);
    return l.slice().sort((x, y) => (ORDER[x.category] ?? 9) - (ORDER[y.category] ?? 9));
  };
  const chart = () => list()[S.ci] || list()[0];
  const tabName = (c) => ({ blusa: 'Blusa', calca: 'Calça' }[c.category] || c.name);
  const tabs = () => list().length > 1 && !(S.screen === 'table' && isCombined())
    ? `<div class="row" style="justify-content:center">${list().map((c, i) => `<button class="chip ${i === S.ci ? 'on' : ''}" data-act="tab" data-v="${i}">${esc(tabName(c))}</button>`).join('')}</div>`
    : '';
  const sizesByName = () => { const o = {}; list().forEach((c, i) => { o[c.category || c.name] = S.sizes[i]; }); return o; };
  const rng = (m) => (m[0] === m[1] ? m[0] : m[0] + ' - ' + m[1]) + ' cm';
  const eqv = (r) => r.equiv || r.size_equiv || '';
  const rowKeys = (row) => Object.keys(row.measures).filter((k) => row.measures[k]);

  /* ---------- cálculo ---------- */
  function estimate() {
    const h = +S.h, w = +S.w, age = +S.age, b = w / Math.pow(h / 100, 2);
    S.base = S.gender === 'M'
      ? { bust: Math.round(50 + b * 2), waist: Math.round(42 + b * 1.8 + (age - 30) * 0.1), hip: Math.round(55 + b * 1.75) }
      : { bust: Math.round(60 + b * 1.3), waist: Math.round(40 + b * 1.7 + (age - 30) * 0.1), hip: Math.round(55 + b * 1.9) };
    S.adj = { bust: 0, waist: 0, hip: 0 };
  }
  const val = (k) => S.base[k] + S.adj[k];
  // Ajustado (+2): corpo "parece maior" para a peça. Folgado (-2): parece menor.
  const eff = (k) => val(k) + S.pref;

  function status(k, row) {
    const [mn, mx] = row.measures[k], v = eff(k);
    if (v >= mn && v <= mx) return { t: 'ideal', c: 'g', p: 0 };
    const tight = v > mx, d = tight ? v - mx : mn - v, w = tight ? 'justo' : 'folgado';
    if (d <= 2) return { t: 'levemente ' + w, c: 'g', p: 1 };
    if (d <= 5) return { t: w, c: 'y', p: 2 };
    return { t: 'muito ' + w, c: 'r', p: 4 };
  }
  function score(row) {
    return BODY_KEYS.filter((k) => row.measures[k]).reduce((a, k) => {
      const [mn, mx] = row.measures[k];
      return a + status(k, row).p + Math.abs(eff(k) - (mn + mx) / 2) / 100;
    }, 0);
  }
  const rowOf = (size) => chart().rows.find((r) => r.size === size);
  const bestSize = (c = chart()) => c.rows.slice().sort((a, b) => score(a) - score(b))[0].size;

  /* ---------- modal_config (painel) ---------- */
  const MC_DEF = {
    genders: 'both', modal_bg: '#ffffff', modal_radius: 16, modal_rounded: true, modal_border: false,
    modal_border_color: '#e5e7eb', modal_border_width: 1, chip_bg: '#ffffff', chip_text_color: '#111111',
    chip_border_color: '#c9a961', chip_active_bg: '#000000', chip_active_text_color: '#ffffff',
    chip_active_border_color: '#c9a961', chip_shape: 'rounded', title_text: 'Selecione um tamanho e verifique as medidas',
    title_size: 14, title_color: '#000000', table_line_color: '#e5e7eb', table_label_color: '#374151',
    table_value_color: '#111111', tryon_title: 'Provador Virtual', tryon_btn_bg: '#111111', tryon_btn_color: '#ffffff',
    body_title: 'Ajuste o formato do corpo',
    body_text: 'Este é o formato aproximado do corpo que geramos com suas medidas. Ajuste somente se for necessário.',
    body_fill: '#e8c4a8', slider_color: '#111111', result_label: 'MELHOR OPÇÃO', result_accent: '#111111', result_size_font: 28
  };
  const mc = () => Object.assign({}, MC_DEF, (S.settings && S.settings.modal_config) || {});
  const gOpt = () => { const g = String(mc().genders || 'both').toLowerCase(); return g[0] === 'f' ? 'F' : g[0] === 'm' ? 'M' : 'both'; };
  const genderRow = () => gOpt() !== 'both' ? '' : `<div class="row"><button class="chip ${S.gender === 'F' ? 'on' : ''}" data-act="gender" data-v="F">Feminino</button><button class="chip ${S.gender === 'M' ? 'on' : ''}" data-act="gender" data-v="M">Masculino</button></div>`;
  function applyTheme() {
    const m = mc(), c = root.querySelector('.card'), set = (k, v) => c.style.setProperty(k, v);
    const shape = String(m.chip_shape).toLowerCase();
    set('--mbg', m.modal_bg);
    set('--mr', (m.modal_rounded ? m.modal_radius : 0) + 'px');
    set('--mb', m.modal_border ? m.modal_border_width + 'px solid ' + m.modal_border_color : '0');
    set('--cbg', m.chip_bg); set('--ctc', m.chip_text_color); set('--cbc', m.chip_border_color);
    set('--cabg', m.chip_active_bg); set('--catc', m.chip_active_text_color); set('--cab', m.chip_active_border_color);
    set('--cr', /square|quad|reto/.test(shape) ? '2px' : /pill|circle|round(ed)?_full|full/.test(shape) ? '999px' : '8px');
    set('--tl', m.table_line_color); set('--tlc', m.table_label_color); set('--tvc', m.table_value_color);
    set('--c', m.tryon_btn_bg); set('--bt', m.tryon_btn_color);
    set('--sc', m.slider_color); set('--ra', m.result_accent); set('--rsf', m.result_size_font + 'px');
  }

  /* ---------- UI ---------- */
  const host = document.createElement('div');
  host.id = 'sll-medidas-root';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
  *{box-sizing:border-box;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
  .ov{position:fixed;inset:0;background:rgba(0,0,0,.62);z-index:2147483000;display:none;align-items:center;justify-content:center;padding:12px}
  .ov.on{display:flex}
  .card{background:var(--mbg,#fff);border-radius:var(--mr,6px);border:var(--mb,0);width:100%;max-width:900px;height:min(680px,94vh);overflow:hidden;position:relative;color:#333}
  #v{height:100%}
  .l svg{height:100%;width:auto;display:block}
  .l#bd{background:radial-gradient(circle at 50% 38%,#fff 0,#e9e7ee 100%)}
  .r svg{height:230px;width:auto;display:block}
  .mq{display:block;position:relative}
  .l .mq{width:100%;height:100%}
  .r .mq{width:auto;height:210px;flex:none;display:flex;justify-content:center}.r .mq canvas{width:auto;height:210px;max-width:100%}.rs{display:grid;grid-template-columns:auto auto minmax(0,1fr);gap:16px;align-items:center;margin:6px 0}.rl{display:flex;flex-direction:column;align-items:center}.rl .btn{white-space:nowrap;margin-top:10px}.st{display:flex;flex-direction:column;gap:14px;min-width:0}.si{font-size:13px;line-height:1.3}.si b{white-space:nowrap}.si .pill{display:inline-block;margin-top:5px;white-space:nowrap}
  .mq canvas{width:100%;height:100%;object-fit:contain;display:block;mix-blend-mode:multiply}
  .r .big{width:84px;height:84px}
  .r>*{flex-shrink:0}
  .r>.sc{flex:1 1 auto;min-height:0;overflow:auto}
  .toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);max-width:min(92vw,460px);padding:12px 16px;border-radius:8px;font-size:13px;z-index:2147483001;opacity:0;pointer-events:none;transition:opacity .2s;background:#111;color:#fff}
  .toast.on{opacity:1}
  .x{position:absolute;top:8px;right:8px;width:34px;height:34px;border:0;border-radius:6px;background:#f2f2f2;font-size:20px;cursor:pointer;z-index:3}
  .grid{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:minmax(0,1fr);height:100%}
  .l{padding:24px;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#f6f6f6;gap:10px;min-height:0;overflow:hidden}
  .l img{max-width:100%;max-height:420px;border-radius:8px;object-fit:cover}
  .l.pz{padding:0;gap:0;justify-content:flex-start;align-items:stretch}
  .ph{position:relative;flex:1;min-height:300px}
  .l .ph img{position:absolute;inset:0;width:100%;height:100%;max-width:none;max-height:none;border-radius:0}
  .hd{font-size:12px;font-weight:700;letter-spacing:.04em;color:#444;margin-top:8px}
  .r{padding:32px 32px 40px;display:flex;flex-direction:column;gap:14px;justify-content:center;justify-content:safe center;min-height:0;overflow:auto}
  h2{margin:0;font-size:22px;color:#444}
  p{margin:0;font-size:14px;color:#666}
  .chip{border:1px solid var(--cbc,#ccc);background:var(--cbg,#fff);color:var(--ctc,#111);border-radius:var(--cr,8px);padding:9px 16px;font-weight:600;cursor:pointer;position:relative}
  .chip.on{border-color:var(--cab,#111);background:var(--cabg,#fff);color:var(--catc,#111);box-shadow:0 0 0 1px var(--cab,#111)}
  .chip i{position:absolute;top:-8px;right:-8px;width:18px;height:18px;border-radius:50%;background:#34c38f;color:#fff;font-size:11px;display:flex;align-items:center;justify-content:center;font-style:normal}
  .row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
  .btn{background:var(--c,#111);color:var(--bt,#fff);border:0;border-radius:6px;padding:12px 24px;font-weight:700;cursor:pointer;font-size:14px}
  .btn.g{background:#e6e6e6;color:#111}
  .btn.s{background:#fff;color:#111;border:1px solid #ccc;padding:6px 12px;font-size:12px;font-weight:500}
  .tr{display:flex;justify-content:space-between;border-bottom:1px solid var(--tl,#e3e3e3);padding:9px 0;font-size:14px}
  .tg{display:grid;gap:14px;align-items:baseline;justify-content:normal}
  .tg .v,.tg b{text-align:right}
  .tg .v{color:var(--tvc,#333)}
  .th{padding:2px 0 8px;font-size:12px;letter-spacing:.04em;color:#444;border-bottom:1px solid var(--tl,#e3e3e3)}
  .r,.sc{scrollbar-width:none;-ms-overflow-style:none}
  .r::-webkit-scrollbar,.sc::-webkit-scrollbar{display:none}
  .tr span:first-child{color:var(--tlc,#333)}.tr span:last-child{color:var(--tvc,#333)}
  label{font-size:13px;display:block}
  input[type=number]{border:1px solid #333;border-radius:4px;padding:8px;width:100px;font-size:14px;margin-right:6px}
  .sl{display:flex;align-items:center;gap:8px;font-size:12px}
  .sl input{flex:1;accent-color:var(--sc,#111)}
  .sl button{width:30px;height:30px;border:0;border-radius:4px;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.25);cursor:pointer}
  .pill{border-radius:999px;padding:3px 10px;font-size:12px;font-weight:700;color:#fff}
  .g1{background:#34c38f}.y1{background:#f5a623}.r1{background:#e5484d}
  .big{width:96px;height:96px;border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,.12);display:flex;align-items:center;justify-content:center;font-size:var(--rsf,44px);font-weight:800;color:var(--ra,#333);background:#fff}
  .tag{font-size:12px;font-weight:700;letter-spacing:.04em;color:var(--ra,#555)}
  .err{color:#e5484d;font-size:12px;min-height:14px}
  .foot{display:flex;justify-content:space-between;gap:8px;margin-top:6px}
  .sp{width:44px;height:44px;border:3px solid #ddd;border-top-color:#111;border-radius:50%;animation:s 1s linear infinite}
  @keyframes s{to{transform:rotate(360deg)}}
  .by{position:absolute;bottom:0;right:0;width:50%;font-size:11px;color:#999;text-align:center;padding:6px;background:var(--mbg,#fff)}
  @media(max-width:700px){.grid{grid-template-columns:1fr;grid-template-rows:210px minmax(0,1fr)}.l{padding:12px}.l img{max-height:180px}.l svg{height:186px}.l.pz{padding:0}.ph{min-height:0}.r{padding:18px 18px 34px}.by{width:100%}}
  </style><div class="ov" part="ov"><div class="card" role="dialog" aria-modal="true" aria-label="Tabela de medidas"><button class="x" data-act="close" aria-label="Fechar">×</button><div id="v"></div><div class="by">Powered by SLL Medidas</div></div></div>`;
  root.querySelector('.card').style.setProperty('--c', cfg.color);
  const ov = root.querySelector('.ov'), V = root.getElementById ? root.getElementById('v') : root.querySelector('#v');

  const chips = (cur, sel) => chart().rows.map((r) => `<button class="chip ${r.size === cur ? 'on' : ''}" data-act="${sel}" data-v="${esc(r.size)}">${esc(r.size)}${sel === 'pick' && r.size === bestSize() ? '<i>✓</i>' : ''}</button>`).join('');
  const imgBox = () => {
    const st = S.settings || {};
    const fit = st.modal_image_fit || 'cover';
    const src = st.modal_image_url || (fit === 'cover' ? productImg() : '');
    if (src) return `<div class="ph"><img src="${esc(src)}" alt="" style="object-fit:${esc(fit)};object-position:${esc(st.modal_image_position || 'center')}"></div>`;
    const s = productImg();
    return s ? `<img src="${esc(s)}" alt="">` : '<div style="height:260px;width:200px;background:#ddd;border-radius:8px"></div>';
  };
  const usesPh = () => { const st = S.settings || {}; return !!(st.modal_image_url || ((st.modal_image_fit || 'cover') === 'cover' && productImg())); };
  const ttl = () => (S.settings && S.settings.show_modal_title)
    ? `<b style="color:#222;text-align:center;padding:${usesPh() ? '14px' : '0'}">Tabela de tamanhos</b>` : '';
  const isCombined = () => list().length > 1 && ((S.settings && S.settings.set_layout) || 'combined') === 'combined';
  const rowsHtml = (r) => (eqv(r) ? `<div class="tr"><span>Numeração</span><span>${esc(eqv(r))}</span></div>` : '')
    + rowKeys(r).map((k) => `<div class="tr"><span>${lbl(k)}</span><span>${rng(r.measures[k])}</span></div>`).join('');
  const tableBody = (r) => {
    if (!isCombined()) return `<div>${rowsHtml(r)}</div>`;
    const cs = list().map((c) => ({ n: tabName(c).toUpperCase(), r: c.rows.find((x) => x.size === r.size) })).filter((c) => c.r);
    const keys = [];
    cs.forEach((c) => rowKeys(c.r).forEach((k) => { if (!keys.includes(k)) keys.push(k); }));
    const cols = 'grid-template-columns:minmax(0,1fr)' + ' auto'.repeat(cs.length);
    const line = (label, f) => `<div class="tr tg" style="${cols}"><span>${label}</span>${cs.map((c) => `<span class="v">${f(c.r)}</span>`).join('')}</div>`;
    return `<div><div class="tg th" style="${cols}"><span></span>${cs.map((c) => `<b>${esc(c.n)}</b>`).join('')}</div>`
      + (cs.some((c) => eqv(c.r)) ? line('Numeração', (x) => esc(eqv(x) || '\u2013')) : '')
      + keys.map((k) => line(lbl(k), (x) => (x.measures[k] ? esc(rng(x.measures[k])) : '\u2013'))).join('') + '</div>';
  };

  const MQD = { src: "assets/mock/medidas-manequim.jpg", cx: 0.4994, top: 0.0600, bot: 0.9542, l: 0.2533, r: 0.7444, f: { bust: 0.2620, waist: 0.3600, hip: 0.5080 }, ref: { bust: 90, waist: 70, hip: 98 }, bg: [254,254,254], prof: [0.0095,0.0295,0.0439,0.0513,0.0539,0.0539,0.0520,0.0486,0.0440,0.0391,0.0360,0.0375,0.0475,0.0677,0.0933,0.1150,0.1284,0.1355,0.1388,0.1366,0.1255,0.1088,0.0951,0.0882,0.0850,0.0824,0.0803,0.0791,0.0797,0.0825,0.0872,0.0927,0.0983,0.1041,0.1106,0.1167,0.1206,0.1220,0.1222,0.1222,0.1222,0.1221,0.1216,0.1203,0.1185,0.1168,0.1153,0.1133,0.1107,0.1080,0.1052,0.1025,0.1000,0.0978,0.0961,0.0950,0.0947,0.0954,0.0968,0.0988,0.1008,0.1025,0.1034,0.1031,0.1018,0.0999,0.0976,0.0953,0.0928,0.0902,0.0879,0.0860,0.0847,0.0842,0.0849,0.0871,0.0910,0.0942,0.0923,0.0843] };
  const MQ = { img: null, ok: false };
  function loadMq() {
    if (MQ.img) return;
    const im = new Image();
    im.onload = () => {
      MQ.ok = true;
      if (ov.classList.contains('on') && (S.screen === 'body' || S.screen === 'result')) render();
    };
    im.onerror = () => { MQ.ok = false; };
    im.src = cfg.mannequin || (BASE + MQD.src);
    MQ.img = im;
  }
  const mqLerp = (pts, f) => {
    if (f <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) {
      if (f <= pts[i][0]) {
        const a = pts[i - 1], b = pts[i], t = (f - a[0]) / ((b[0] - a[0]) || 1), e = t * t * (3 - 2 * t);
        return a[1] + (b[1] - a[1]) * e;
      }
    }
    return pts[pts.length - 1][1];
  };
  const mqClamp = (v) => Math.max(0.78, Math.min(1.22, v));
  function mqScale() {
    const f = MQD.f, sb = mqClamp(val('bust') / MQD.ref.bust), sw = mqClamp(val('waist') / MQD.ref.waist), sh = mqClamp(val('hip') / MQD.ref.hip);
    const pts = [[0, 1], [f.bust - 0.14, 1], [f.bust, sb], [f.waist, sw], [f.hip, sh],
      [f.hip + 0.09, 1 + (sh - 1) * 0.75], [0.8, 1 + (sh - 1) * 0.35], [1, 1 + (sh - 1) * 0.12]];
    return (u) => mqLerp(pts, u);
  }
  const mqTw = (u) => {
    const p = MQD.prof, x = Math.min(1, Math.max(0, u)) * (p.length - 1), i = Math.min(p.length - 2, Math.floor(x));
    return p[i] + (p[i + 1] - p[i]) * (x - i);
  };
  function paintMq() {
    if (!MQ.ok) return;
    const im = MQ.img, iw = im.naturalWidth, ih = im.naturalHeight, k = Math.min(1, 900 / ih);
    const sw0 = iw * k, sh0 = ih * k, bh = (MQD.bot - MQD.top) * sh0, py = bh * 0.03;
    const W = Math.round((MQD.r - MQD.l + 0.09) * sw0), H = Math.round(bh + 2 * py);
    const offY = MQD.top * sh0 - py, y0 = MQD.top * sh0, cd = W / 2;
    const sFn = mqScale(), row = S.mqRow, sc = MQD.cx * sw0;
    const tOf = (u) => mqTw(u) * sw0 + 3;
    const gOf = (u) => tOf(u) * (sFn(u) - 1);
    const fb = MQD.f.bust, G = gOf(fb);
    const aOf = (u) => (u < fb ? gOf(u) : G);
    root.querySelectorAll('canvas.mqc').forEach((cv) => {
      cv.width = W; cv.height = H;
      const c = cv.getContext('2d');
      c.fillStyle = 'rgb(' + MQD.bg.join(',') + ')'; c.fillRect(0, 0, W, H);
      c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
      for (let y = 0; y < H; y += 2) {
        const sy = (y + offY) / k;
        if (sy < 0 || sy + 2 / k > ih) continue;
        const u = (y + 1 + offY - y0) / bh, s = sFn(u), t = tOf(u), a = aOf(u);
        const lw = sc - t, rx0 = sc + t;
        if (lw > 0) c.drawImage(im, 0, sy, lw / k, 2 / k, cd - sc - a, y, lw, 2.6);
        if (sw0 - rx0 > 0) c.drawImage(im, rx0 / k, sy, (sw0 - rx0) / k, 2 / k, cd + t + a, y, sw0 - rx0, 2.6);
        c.drawImage(im, (sc - t) / k, sy, 2 * t / k, 2 / k, cd - t * s, y, 2 * t * s, 2.6);
      }
      ['bust', 'waist', 'hip'].forEach((key) => {
        if (row && !row.measures[key]) return;
        const f = MQD.f[key], y = py + f * bh;
        const rx = mqTw(f) * sw0 * sFn(f) + H * 0.012, ry = rx * 0.16;
        const col = row ? COL[status(key, row).c] : mc().slider_color;
        const arc = (a0, a1, lw, al, blur) => {
          c.beginPath(); c.ellipse(cd, y, rx, ry, 0, a0, a1);
          c.globalAlpha = al; c.lineWidth = lw; c.strokeStyle = col; c.shadowColor = col; c.shadowBlur = blur; c.lineCap = 'round'; c.stroke();
        };
        arc(Math.PI, 2 * Math.PI, H * 0.006, 0.28, 0);
        arc(0, Math.PI, H * 0.02, 0.35, H * 0.02);
        arc(0, Math.PI, H * 0.0065, 1, 0);
        c.globalAlpha = 1; c.shadowBlur = 0;
      });
    });
  }
  function bodySvg(row) {
    if (!MQ.ok || S.gender === 'M') return bodySvgOld(row);
    S.mqRow = row || null;
    return '<div class="mq"><canvas class="mqc" role="img" aria-label="Manequim"></canvas></div>';
  }
  function bodySvgOld(row) {
    const male = S.gender === 'M', K = 0.39, r1 = (n) => Math.round(n * 10) / 10;
    const bw = val('bust') * K, ww = val('waist') * K, hw = val('hip') * K * 1.04;
    const sw = Math.min(56, Math.max(38, 40 + (val('bust') - 80) * 0.25)) + (male ? 8 : 0);
    const elO = ww + 25, elI = ww + 14, wo = hw + 20, wi = hw + 12, skin = mc().body_fill;
    const X = (s, d) => r1(100 + s * d);
    const half = (s) => {
      const c = (...a) => `C${X(s, a[0])},${a[1]} ${X(s, a[2])},${a[3]} ${X(s, a[4])},${a[5]}`;
      const l = (dx, y) => `L${X(s, dx)},${y}`;
      return {
        torso: [`M${X(s, 0)},60`, l(6, 60), c(6, 66, 13, 69, 24, 72), c(sw - 10, 75, sw - 1, 76, sw, 84),
          c(sw, 92, bw + 3, 96, bw + 1, 108), c(bw, 120, ww + 3, 138, ww, 158),
          c(ww - 1, 176, hw + 1, 190, hw, 206), c(hw - 1, 222, hw - 3, 234, hw - 6, 250),
          c(hw - 9, 272, 30, 292, 27, 312), c(25, 334, 20, 358, 18, 382), l(18, 390),
          c(19, 395, 24, 397, 27, 400), l(3, 400), l(4, 388), c(4, 360, 4, 336, 5, 312),
          c(5, 286, 3, 262, 1, 244), l(0, 240), 'Z'].join(' '),
        arm: [`M${X(s, sw - 10)},76`, c(sw + 2, 76, sw + 8, 86, sw + 6, 102), c(sw + 5, 126, elO, 140, elO, 160),
          c(elO, 182, wo, 200, wo, 222), c(wo, 236, wo - 1, 248, wo - 3, 258),
          c(wo - 5, 264, wi + 2, 264, wi, 254), c(wi, 244, wi, 234, wi, 222),
          c(wi, 200, elI, 182, elI, 160), c(elI, 140, bw + 2, 128, bw + 1, 108), 'Z'].join(' ')
      };
    };
    const H = [half(1), half(-1)];
    const draw = (t, a, h) => `<path d="${H[0].torso}" fill="${t[0]}"/><path d="${H[1].torso}" fill="${t[1]}"/>`
      + `<rect x="93.5" y="44" width="13" height="22" rx="4" fill="${h}"/><ellipse cx="100" cy="32" rx="13" ry="17" fill="${h}"/>`
      + `<path d="${H[0].arm}" fill="${a}"/><path d="${H[1].arm}" fill="${a}"/>`;
    const bust = male ? '' : [1, -1].map((s) => `<ellipse cx="${X(s, bw * 0.5)}" cy="109" rx="${r1(bw * 0.42)}" ry="9" fill="url(#sllr)"/>`
      + `<path d="M${X(s, 2)},123 Q${X(s, bw * 0.5)},132 ${X(s, bw - 3)},120" fill="none" stroke="#000" stroke-opacity=".14" stroke-width="1.6" stroke-linecap="round"/>`).join('');
    const ring = (k, y, w) => {
      if (row && !row.measures[k]) return '';
      const col = row ? COL[status(k, row).c] : mc().slider_color, rx = r1(w + 5);
      const d = `M${r1(100 - rx)},${y} A${rx},5 0 0 0 ${r1(100 + rx)},${y}`;
      return `<path d="${d}" fill="none" stroke="${col}" stroke-width="8" opacity=".4" filter="url(#sllf)"/><path d="${d}" fill="none" stroke="${col}" stroke-width="3" stroke-linecap="round"/>`;
    };
    const stops = '<stop offset="0" stop-color="#fff" stop-opacity=".16"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset=".45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".3"/>';
    return `<svg viewBox="0 0 200 410" aria-hidden="true"><defs>
      <linearGradient id="sllgr" x1="0" x2="1" y1="0" y2="0">${stops}</linearGradient>
      <linearGradient id="sllgl" x1="1" x2="0" y1="0" y2="0">${stops}</linearGradient>
      <linearGradient id="sllgc" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#000" stop-opacity=".2"/><stop offset=".38" stop-color="#fff" stop-opacity=".18"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".24"/></linearGradient>
      <radialGradient id="sllr"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
      <filter id="sllf" filterUnits="userSpaceOnUse" x="0" y="0" width="200" height="410"><feGaussianBlur stdDeviation="2"/></filter></defs>
      <ellipse cx="100" cy="402" rx="46" ry="4" fill="#000" opacity=".1"/>
      <g stroke="${skin}" stroke-width=".6">${draw([skin, skin], skin, skin)}</g>
      ${draw(['url(#sllgr)', 'url(#sllgl)'], 'url(#sllgc)', 'url(#sllgc)')}${bust}
      ${ring('bust', 114, bw)}${ring('waist', 158, ww)}${ring('hip', 206, hw)}</svg>`;
  }

  const screens = {
    table() {
      const r = rowOf(S.view) || chart().rows[0];
      return `<div class="grid"><div class="l">${ttl()}${imgBox()}</div><div class="r">
        ${tabs()}
        <p style="text-align:center;font-size:${+mc().title_size || 14}px;color:${esc(mc().title_color)}">${esc(mc().title_text)}</p>
        <div class="row" style="justify-content:center">${chips(r.size, 'view')}</div>
        <div class="sc">${tableBody(r)}</div>
        <button class="btn" data-act="toform">${esc(mc().tryon_title)}</button></div></div>`;
    },
    form() {
      return `<div class="grid"><div class="l">${imgBox()}</div><div class="r">
        <h2>${esc(mc().tryon_title)}</h2><p>Preencha os dados para experimentar este produto</p>
        ${genderRow()}
        <label>Altura<br><input type="number" id="f-h" value="${esc(S.h)}" inputmode="numeric"> cm</label>
        <label>Peso<br><input type="number" id="f-w" value="${esc(S.w)}" inputmode="numeric"> kg</label>
        <label>Idade<br><input type="number" id="f-age" value="${esc(S.age)}" inputmode="numeric"> anos</label>
        <div><label>Como você gosta de vestir?</label><div class="row" style="margin-top:6px">${[[2, 'Ajustado'], [0, 'Normal'], [-2, 'Folgado']].map(([v, l]) => `<button class="chip ${S.pref === v ? 'on' : ''}" style="padding:6px 14px" data-act="pref" data-v="${v}">${l}</button>`).join('')}</div></div>
        <div class="err">${esc(S.err)}</div>
        <div class="foot"><button class="btn g" data-act="totable">Voltar</button><button class="btn" data-act="tobody">Próximo</button></div></div></div>`;
    },
    body() {
      return `<div class="grid"><div class="l" id="bd">${bodySvg(null)}</div><div class="r">
        <h2>${esc(mc().body_title)}</h2><p>${esc(mc().body_text)}</p>
        ${BODY_KEYS.map((k) => `<div><div style="font-size:12px;text-align:center">${lbl(k)} · <b id="lv-${k}">${val(k)} cm</b></div>
        <div class="sl"><button data-act="adj" data-k="${k}" data-d="-1" aria-label="menos">−</button><input type="range" min="-10" max="10" step="1" value="${S.adj[k]}" data-k="${k}"><button data-act="adj" data-k="${k}" data-d="1" aria-label="mais">+</button></div></div>`).join('')}
        <div class="foot"><button class="btn g" data-act="toform">Voltar</button><button class="btn" data-act="calc">Próximo</button></div></div></div>`;
    },
    loading() {
      return `<div class="grid"><div class="l" style="background:#fff"><div class="sp"></div></div><div class="r"><h2>Quase lá!</h2><p>Estamos calculando as medidas para gerar a recomendação de tamanho ideal</p></div></div>`;
    },
    result() {
      const best = bestSize(), row = rowOf(S.size), sc = rowKeys(row).filter((k) => BODY_KEYS.includes(k));
      const ex = rowKeys(row).filter((k) => !BODY_KEYS.includes(k)).map((k) => lbl(k) + ' ' + rng(row.measures[k])).join(' · ');
      const sts = sc.map((k) => [k, status(k, row)]);
      const bad = sts.some(([, s]) => s.c === 'r');
      const tag = S.size === best ? mc().result_label : bad ? 'NÃO RECOMENDADO' : 'TAMBÉM SERVE';
      return `<div class="grid"><div class="l">${imgBox()}</div><div class="r">
        ${tabs()}
        <div class="tag">${tag}${list().length > 1 ? ' · ' + esc(tabName(chart()).toUpperCase()) : ''}</div>
        <div class="rs"><div class="rl"><div class="big">${esc(S.size)}</div><button class="btn s" data-act="tobody">Editar medidas</button></div><div id="bd">${bodySvg(row)}</div>
        <div class="st">${sts.map(([k, s]) => `<div class="si"><b>${lbl(k)} (${val(k)} cm)</b><br><span class="pill ${s.c}1">${s.t}</span></div>`).join('')}</div></div>
        ${ex ? `<p style="text-align:center;font-size:12px">Medidas da peça: ${ex}</p>` : ''}
        <p style="text-align:center;font-size:12px">Prove também os tamanhos:</p>
        <div class="row" style="justify-content:center">${chips(S.size, 'pick')}</div>
        <div class="err">${esc(S.err)}</div><div class="foot"><button class="btn g" data-act="close">Fechar</button><button class="btn" data-act="select">Selecionar tamanho ${esc(S.size)}${list().length > 1 ? ' (' + esc(tabName(chart())) + ')' : ''}</button></div></div></div>`;
    }
  };

  function render() {
    if (!S.charts.length) { V.innerHTML = '<div class="r"><h2>Tabela de medidas indisponível</h2><p>Este produto ainda não possui tabela cadastrada.</p></div>'; return; }
    let h = screens[S.screen]();
    if (h.includes('class="ph"')) h = h.replace('<div class="l">', '<div class="l pz">');
    V.innerHTML = h; paintMq();
  }
  const go = (s) => { S.screen = s; render(); };

  /* ---------- ações ---------- */
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toUpperCase();
  const tokens = (txt) => { const t = norm(txt); return [t].concat(t.split(/\s*[-\u2013\u2014|]\s*/)); };
  const findBy = (items, text, size, equiv) => {
    const a = norm(size), b = norm(equiv);
    return items.find((i) => tokens(text(i)).includes(a)) || (b ? items.find((i) => tokens(text(i)).includes(b)) : null);
  };
  function setSelect(el, value) {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, value);
    ['input', 'change'].forEach((n) => el.dispatchEvent(new Event(n, { bubbles: true })));
  }
  function pickOnPage(size, all) {
    const equiv = eqv(rowOf(size) || {});
    const sels = [cfg.sizeSelector, 'select[name$="-Tamanho"]', 'select[name*="amanho" i]', 'select[name*="size" i]'].filter(Boolean);
    let target = null;
    for (const sel of sels) {
      let nodes = [];
      try { nodes = [...document.querySelectorAll(sel)]; } catch (e) { continue; }
      const selects = nodes.filter((n) => n.tagName === 'SELECT');
      if (selects.length) {
        for (const el of selects) {
          const opts = [...el.options].filter((o) => o.value && o.value !== '0');
          const o = findBy(opts, (x) => x.textContent, size, equiv);
          if (o) { setSelect(el, o.value); target = el; break; }
        }
      } else {
        const n = findBy(nodes, (x) => x.textContent, size, equiv);
        if (n) { n.click(); target = n; }
      }
      if (target) break;
    }
    document.dispatchEvent(new CustomEvent('sll:size-selected', { detail: { size, applied: !!target, sizes: all || {} } }));
    return target;
  }
  let tt = 0;
  function toast(msg) {
    let t = root.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); root.appendChild(t); }
    t.style.background = mc().tryon_btn_bg; t.style.color = mc().tryon_btn_color;
    t.textContent = msg; t.classList.add('on');
    clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 6000);
  }

  const actions = {
    close() { S.err = ''; ov.classList.remove('on'); document.documentElement.style.overflow = ''; },
    view(t) { S.view = t.dataset.v; render(); },
    toform() { S.err = ''; go('form'); },
    totable() { go('table'); },
    gender(t) { readForm(); S.gender = t.dataset.v; S.ci = 0; S.sizes = {}; S.view = chart().rows[0].size; render(); },
    tab(t) {
      S.err = '';
      S.ci = +t.dataset.v;
      if (S.screen === 'result') S.size = S.sizes[S.ci] || bestSize();
      else S.view = chart().rows[0].size;
      render();
    },
    pref(t) { readForm(); S.pref = +t.dataset.v; render(); },
    tobody() { if (!S.base.bust) { if (!validate()) return; estimate(); } go('body'); },
    adj(t) {
      const k = t.dataset.k, nv = Math.max(-10, Math.min(10, S.adj[k] + +t.dataset.d));
      S.adj[k] = nv; render();
    },
    calc() {
      go('loading');
      store.set('sll_medidas_profile', { gender: S.gender, h: S.h, w: S.w, age: S.age, pref: S.pref });
      setTimeout(() => {
        S.sizes = {};
        list().forEach((c, i) => { S.sizes[i] = bestSize(c); });
        S.ci = 0; S.size = S.sizes[0]; go('result');
        track('result', { recommended_size: S.size, recommended_sizes: sizesByName(), gender: S.gender, height_cm: +S.h, weight_kg: +S.w, age: +S.age, fit_pref: S.pref });
      }, 1100);
    },
    pick(t) { S.err = ''; S.size = t.dataset.v; S.sizes[S.ci] = S.size; render(); track('try_size', { size: S.size }); },
    select() {
      const el = pickOnPage(S.size, sizesByName());
      track('select_size', { size: S.size, sizes: sizesByName(), applied: !!el });
      if (!el) { S.err = 'Não encontramos o tamanho ' + S.size + ' nesta página. Escolha-o manualmente na página do produto.'; render(); return; }
      const others = list().map((c, i) => [tabName(c), S.sizes[i]]).filter(([, s], i) => i !== S.ci && s && s !== S.size);
      const piece = list().length > 1 ? ' (' + tabName(chart()) + ')' : '';
      actions.close();
      (el.offsetParent ? el : (el.parentElement || el)).scrollIntoView({ behavior: 'smooth', block: 'center' });
      const so = el.selectedOptions && el.selectedOptions[0];
      const out = so && /unavailable|esgot|indispon/i.test(so.className) ? ' Atenção: a loja marca este tamanho como indisponível.' : '';
      toast('Tamanho ' + S.size + piece + ' selecionado.' + out + (others.length
        ? ' Recomendado para ' + others.map(([n, s]) => n + ': ' + s).join(', ') + '. Este produto tem um único tamanho para o conjunto.' : ''));
    }
  };

  function readForm() {
    const g = (id) => { const e = root.getElementById ? root.getElementById(id) : root.querySelector('#' + id); return e ? e.value : null; };
    const h = g('f-h'), w = g('f-w'), a = g('f-age');
    if (h !== null) { S.h = h; S.w = w; S.age = a; }
  }
  function validate() {
    readForm();
    const h = +S.h, w = +S.w, a = +S.age;
    if (!(h >= 120 && h <= 230)) S.err = 'Informe uma altura entre 120 e 230 cm.';
    else if (!(w >= 30 && w <= 250)) S.err = 'Informe um peso entre 30 e 250 kg.';
    else if (!(a >= 12 && a <= 90)) S.err = 'Informe uma idade entre 12 e 90 anos.';
    else { S.err = ''; return true; }
    render();
    return false;
  }

  root.addEventListener('click', (e) => {
    if (e.target.classList && e.target.classList.contains('ov')) return actions.close();
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const a = t.dataset.act;
    if (a === 'tobody') { if (S.screen === 'form') { if (!validate()) return; estimate(); S.base = S.base; } }
    if (actions[a]) actions[a](t);
  });
  root.addEventListener('input', (e) => {
    const t = e.target;
    if (t.type === 'range') {
      const k = t.dataset.k; S.adj[k] = +t.value;
      root.querySelector('#lv-' + k).textContent = val(k) + ' cm';
      root.querySelector('#bd').innerHTML = bodySvg(null); paintMq();
    }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ov.classList.contains('on')) actions.close(); });

  /* ---------- abrir ---------- */
  async function open() {
    const p = store.get('sll_medidas_profile');
    if (p) { S.gender = p.gender || 'F'; S.h = p.h; S.w = p.w; S.age = p.age; S.pref = p.pref || 0; }
    try { await ensureData(); } catch (e) { S.charts = []; }
    if (gOpt() !== 'both') S.gender = gOpt();
    S.screen = 'table'; S.base = {}; S.ci = 0; S.sizes = {};
    if (S.charts.length) S.view = chart().rows[0].size;
    loadMq();
    document.body.appendChild(host);
    applyTheme();
    render();
    ov.classList.add('on');
    document.documentElement.style.overflow = 'hidden';
    track('open');
  }

  function bindTriggers() {
    const sel = cfg.openSelectors.join(',');
    const txt = (cfg.openTexts || []).map((s) => s.toLowerCase());
    if (sel || txt.length) {
      document.addEventListener('click', (e) => {
        if (!e.target.closest) return;
        let t = sel ? e.target.closest(sel) : null;
        if (!t && txt.length) {
          const b = e.target.closest('button,a,[role=button]');
          if (b && txt.includes(b.textContent.trim().toLowerCase())) t = b;
        }
        if (t) { e.preventDefault(); e.stopPropagation(); open(); }
      }, true);
    }
    setupAnchor();
  }

  function setupAnchor() {
    ensureData().catch(() => {}).then(() => {
      if (!S.charts.length) return;
      const fromCfg = cfg.anchorSelector || (S.settings && S.settings.anchor_selector) || null;
      const sel = fromCfg || cfg.injectAfter;
      if (!sel) return;
      const pos = fromCfg ? ((S.settings && S.settings.anchor_position) || cfg.anchorPosition || 'before') : 'after';

      const place = () => {
        if (document.getElementById('sll-medidas-btn')) return;
        let ref = null;
        try { ref = document.querySelector(sel); } catch (e) { return; }
        if (!ref) return;
        if (ref.tagName === 'SELECT' && ref.parentElement && /custom-select/.test(ref.parentElement.className)) ref = ref.parentElement;
        const b = document.createElement('button');
        const st = S.settings || {};
        b.id = 'sll-medidas-btn'; b.type = 'button'; b.textContent = st.button_text || cfg.buttonText;
        const bg = st.bg_color || '#fff', rd = st.radius != null ? st.radius : 4;
        b.style.cssText = 'display:block;margin:10px 0;padding:12px 20px;cursor:pointer;font-weight:600;' + (st.full_width ? 'width:100%;' : '') + 'background:' + bg + ';color:' + (st.text_color || '#111') + ';border:1px solid ' + (st.border_color || st.bg_color || '#111') + ';border-radius:' + rd + 'px';
        b.onclick = open;
        ref.insertAdjacentElement(pos === 'after' ? 'afterend' : 'beforebegin', b);
        track('button_shown');
      };

      let raf = 0;
      const mo = new MutationObserver(() => {
        if (raf) return;
        raf = requestAnimationFrame(() => { raf = 0; place(); });
      });
      mo.observe(document.documentElement, { childList: true, subtree: true });
      place();
    });
  }

  window.SLLMedidas = { open, close: actions.close };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindTriggers); else bindTriggers();
})();
