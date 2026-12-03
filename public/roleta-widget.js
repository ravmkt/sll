/* SLL Roleta - widget publico. Vanilla JS, sem dependencias, assincrono. */
(function () {
  "use strict";
  if (window.__SLL_ROLETA_LOADED__) return;
  window.__SLL_ROLETA_LOADED__ = true;

  var cs = document.currentScript;
  var gc = window.VIDLYTICS_CONFIG || {};
  var storeId = (cs && cs.getAttribute("data-store-id")) || window.SLL_STORE_ID || gc.storeId;
  var BASE = gc.supabaseUrl;
  var KEY = gc.supabaseAnonKey || gc.anonKey;
  if (!storeId || !BASE || !KEY || !document.body || !document.body.attachShadow) return;

  var DEF = { delay_seconds: 5, pages_mode: "all", page_keywords: [], frequency: "once_day", widget_enabled: true, widget_position: "bottom-right" };
  var ERR = {
    "name required": "Informe seu nome.", "email required": "Informe seu e-mail.",
    "whatsapp required": "Informe seu WhatsApp.", "invalid email": "E-mail invalido.",
    "consent required": "Aceite os termos para continuar.", "contact required": "Informe e-mail ou WhatsApp.",
    "wheel unavailable": "Esta promocao nao esta mais disponivel.", "no prize available": "Premios esgotados. Volte em breve."
  };
  var CSS =
    ":host{all:initial}*{box-sizing:border-box;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}" +
    ".fab{position:fixed;bottom:20px;width:56px;height:56px;border-radius:50%;border:0;cursor:pointer;background:var(--bb);color:var(--bf);font-size:26px;box-shadow:0 6px 18px rgba(0,0,0,.3);z-index:2147483000}" +
    ".fab.l{left:20px}.fab.r{right:20px}" +
    ".ov{position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px;z-index:2147483001}" +
    ".box{position:relative;width:100%;max-width:380px;max-height:95vh;overflow:auto;background:var(--bg);color:var(--tx);border:2px solid var(--bd);border-radius:16px;padding:24px 20px;text-align:center}" +
    ".x{position:absolute;top:8px;right:10px;background:none;border:0;color:var(--tx);font-size:26px;cursor:pointer;line-height:1}" +
    "h2{margin:0 0 4px;font-size:22px;line-height:1.2}p{margin:0 0 12px;font-size:14px;opacity:.9}" +
    ".wh{position:relative;width:280px;max-width:100%;margin:12px auto 16px}" +
    ".rot{transition:transform 5s cubic-bezier(.17,.67,.12,1)}" +
    ".ptr{position:absolute;top:-8px;left:50%;margin-left:-12px;width:0;height:0;border-left:12px solid transparent;border-right:12px solid transparent;border-top:22px solid var(--pt);z-index:2}" +
    ".in{width:100%;padding:10px 12px;margin:0 0 8px;border:1px solid rgba(128,128,128,.5);border-radius:8px;font-size:15px;background:#fff;color:#111}" +
    ".btn{width:100%;padding:12px;border:0;border-radius:8px;background:var(--bb);color:var(--bf);font-size:16px;font-weight:700;cursor:pointer}" +
    ".btn:disabled{opacity:.6;cursor:default}" +
    ".cs{display:flex;gap:8px;align-items:flex-start;text-align:left;font-size:12px;margin:4px 0 10px}" +
    ".err{color:#fff;background:rgba(200,0,0,.55);border-radius:6px;padding:6px 8px;font-size:13px;margin:0 0 8px}" +
    ".big{font-size:26px;font-weight:800;margin:8px 0 12px}.cp{display:flex;gap:8px;margin:8px 0}" +
    ".code{flex:1;padding:10px;border:2px dashed var(--bd);border-radius:8px;font-weight:700;font-size:18px;letter-spacing:1px}" +
    ".sm{font-size:12px;opacity:.8;margin:6px 0 14px}";

  function col(v, fb) {
    return (typeof v === "string" && /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\))$/i.test(v.trim())) ? v.trim() : fb;
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function store(kind) { try { return window[kind]; } catch (e) { return null; } }
  function sget(st, k) { try { return st ? st.getItem(k) : null; } catch (e) { return null; } }
  function sset(st, k, v) { try { if (st) st.setItem(k, v); } catch (e) {} }
  function sdel(st, k) { try { if (st) st.removeItem(k); } catch (e) {} }
  function device() { return window.innerWidth < 768 ? "mobile" : "desktop"; }
  var VID = null;
  function vid() {
    if (VID) return VID;
    var stg = store("localStorage"), v = sget(stg, "sll_roleta_vid");
    if (!v || v.length < 16) {
      v = "";
      try {
        var u = new Uint8Array(16), cr = window.crypto || window.msCrypto;
        cr.getRandomValues(u);
        for (var i = 0; i < u.length; i++) v += (u[i] < 16 ? "0" : "") + u[i].toString(16);
      } catch (e) { v = ""; }
      while (v.length < 32) v += (Math.random().toString(16) + "00000000").slice(2, 10);
      sset(stg, "sll_roleta_vid", v);
    }
    VID = v;
    return v;
  }
  /* Fonte automatica: mesma formula de fitWheelText em WheelPreview.tsx */
  function fitText(list, r) {
    var n = Math.max(list.length, 1), longest = 1, i, l;
    for (i = 0; i < list.length; i++) { l = String(list[i].label || "").length; if (l > longest) longest = l; }
    var len = r * 0.78, arc = (2 * Math.PI * r * 0.6) / n;
    var fs = Math.min(16, arc * 0.45, len / (0.52 * longest));
    fs = Math.max(9, Math.round(fs * 2) / 2);
    return { fs: fs, max: Math.max(6, Math.floor(len / (0.52 * fs))) };
  }

  function rpc(fn, body, keep) {
    return fetch(BASE + "/rest/v1/rpc/" + fn, {
      method: "POST", keepalive: !!keep,
      headers: { apikey: KEY, Authorization: "Bearer " + KEY, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (j) {
        if (!r.ok) throw new Error((j && j.message) || ("status " + r.status));
        return j;
      });
    });
  }

  function init(c) {
    var d = {}, k;
    for (k in DEF) d[k] = DEF[k];
    var raw = c.display || {};
    for (k in raw) if (raw[k] != null) d[k] = raw[k];
    d.delay_seconds = Math.min(600, Math.max(0, Number(d.delay_seconds) || 0));
    var kws = Array.isArray(d.page_keywords) ? d.page_keywords : [];
    var st = c.style || {}, cap = c.capture || {}, slug = c.slug, prizes = c.prizes, capOn = cap.enabled !== false;
    var pal = Array.isArray(st.palette) && st.palette.length ? st.palette : ["#222222", "#c24255", "#bddf43", "#fb923c"];

    function pageMatches() {
      if (d.pages_mode !== "contains") return true;
      var hay = (location.href + " " + document.title).toLowerCase();
      for (var i = 0; i < kws.length; i++) {
        var w = String(kws[i]).trim().toLowerCase();
        if (w && hay.indexOf(w) !== -1) return true;
      }
      return false;
    }
    if (!pageMatches()) return;

    var seenKey = "sll_roleta_seen_" + slug, prizeKey = "sll_roleta_prize_" + slug;
    function canAuto() {
      if (readPrize()) return false;
      if (d.frequency === "every_visit") return true;
      if (d.frequency === "once_session") return !sget(store("sessionStorage"), seenKey);
      var last = Number(sget(store("localStorage"), seenKey) || 0);
      if (d.frequency === "once_ever") return !last;
      return Date.now() - last > (d.frequency === "once_week" ? 7 : 1) * 864e5;
    }
    function markSeen() {
      sset(store("sessionStorage"), seenKey, "1");
      sset(store("localStorage"), seenKey, String(Date.now()));
    }
    function readPrize() {
      var s = sget(store("localStorage"), prizeKey);
      if (!s) return null;
      try {
        var p = JSON.parse(s);
        if (p && p.expires_at && Date.parse(p.expires_at) < Date.now()) { sdel(store("localStorage"), prizeKey); return null; }
        return p;
      } catch (e) { return null; }
    }
    function savePrize(p) { sset(store("localStorage"), prizeKey, JSON.stringify(p)); }
    function track(ev) {
      rpc("roleta_track", { p_slug: slug, p_event: ev, p_page_url: location.href.slice(0, 500), p_device: device() }, true).catch(function () {});
    }

    var host = document.createElement("div");
    host.setAttribute("data-sll-roleta", "1");
    var root = host.attachShadow({ mode: "open" });
    var styleEl = document.createElement("style");
    styleEl.textContent = CSS;
    root.appendChild(styleEl);
    host.style.cssText = "all:initial;";
    host.style.setProperty("--bg", col(st.bg, "#222222"));
    host.style.setProperty("--tx", col(st.popup_text, "#ffffff"));
    host.style.setProperty("--bd", col(st.border, "#f97316"));
    host.style.setProperty("--bb", col(st.button_bg, "#f97316"));
    host.style.setProperty("--bf", col(st.button_fg, "#000000"));
    host.style.setProperty("--pt", col(st.pointer, "#f97316"));
    document.body.appendChild(host);

    var ov = null, keyFn = null, busy = false;

    function draw(cv) {
      var s = 280, dpr = Math.min(window.devicePixelRatio || 1, 2);
      cv.width = s * dpr; cv.height = s * dpr;
      cv.style.width = s + "px"; cv.style.maxWidth = "100%"; cv.style.height = "auto"; cv.style.display = "block";
      var x = cv.getContext("2d");
      if (!x) return;
      x.scale(dpr, dpr);
      var r = s / 2 - 4, n = prizes.length, a = 2 * Math.PI / n, lc = col(st.label_color, "#ffffff"), ft = fitText(prizes, r);
      for (var i = 0; i < n; i++) {
        x.beginPath(); x.moveTo(s / 2, s / 2);
        x.arc(s / 2, s / 2, r, -Math.PI / 2 + i * a, -Math.PI / 2 + (i + 1) * a);
        x.closePath();
        x.fillStyle = col(prizes[i].color, col(pal[i % pal.length], "#444444"));
        x.fill();
        x.save(); x.translate(s / 2, s / 2); x.rotate(-Math.PI / 2 + (i + 0.5) * a);
        x.textAlign = "right"; x.textBaseline = "middle"; x.fillStyle = lc; x.font = "bold " + ft.fs + "px sans-serif";
        var t = String(prizes[i].label || "");
        x.fillText(t.length > ft.max ? t.slice(0, ft.max - 1) + "\u2026" : t, r - 12, 0);
        x.restore();
      }
      x.beginPath(); x.arc(s / 2, s / 2, r, 0, 2 * Math.PI);
      x.lineWidth = 4; x.strokeStyle = col(st.border, "#f97316"); x.stroke();
    }
    function spinTo(rot, prizeId) {
      var idx = -1;
      for (var i = 0; i < prizes.length; i++) if (prizes[i].id === prizeId) { idx = i; break; }
      if (idx < 0) return;
      var sl = 360 / prizes.length;
      var deg = 360 * 6 - (idx + 0.5) * sl + (Math.random() - 0.5) * sl * 0.6;
      requestAnimationFrame(function () { rot.style.transform = "rotate(" + deg + "deg)"; });
    }
    function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
    function copy(t, done) {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(t).then(done, done); return; }
      } catch (e) {}
      var ta = document.createElement("textarea");
      ta.value = t; ta.style.cssText = "position:fixed;opacity:0";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); } catch (e) {}
      document.body.removeChild(ta); done();
    }

    function showResult(body, p, again) {
      clear(body);
      var none = p.type === "no_prize";
      body.appendChild(el("h2", null, none ? "N\u00e3o foi dessa vez" : "Parab\u00e9ns!"));
      if (again) body.appendChild(el("p", null, "Este \u00e9 o seu pr\u00eamio nesta promo\u00e7\u00e3o."));
      body.appendChild(el("div", "big", String(p.label || "")));
      if (p.coupon_code) {
        body.appendChild(el("p", null, "Use o cupom no carrinho ou checkout:"));
        var row = el("div", "cp"), code = el("div", "code", p.coupon_code), cb = el("button", "btn", "Copiar");
        cb.type = "button"; cb.style.width = "auto"; cb.style.padding = "0 14px";
        cb.onclick = function () { copy(p.coupon_code, function () { cb.textContent = "Copiado!"; track("coupon_copied"); }); };
        row.appendChild(code); row.appendChild(cb); body.appendChild(row);
        if (p.expires_at) {
          var dt = new Date(p.expires_at);
          if (!isNaN(dt.getTime())) body.appendChild(el("div", "sm", "V\u00e1lido at\u00e9 " + dt.toLocaleDateString("pt-BR")));
        }
      } else if (!none) {
        body.appendChild(el("div", "sm", "A loja entrar\u00e1 em contato para entregar o seu pr\u00eamio."));
      }
      var ok = el("button", "btn", "Continuar comprando");
      ok.type = "button"; ok.onclick = close; body.appendChild(ok);
    }

    function showForm(body) {
      body.appendChild(el("h2", null, st.title || "Gire e ganhe"));
      if (st.subtitle) body.appendChild(el("p", null, st.subtitle));
      var wh = el("div", "wh"), rot = el("div", "rot"), cv = document.createElement("canvas");
      wh.appendChild(el("div", "ptr")); rot.appendChild(cv); wh.appendChild(rot); body.appendChild(wh);
      draw(cv);

      var form = el("form"), inputs = {};
      form.noValidate = false;
      function field(key, type, ph, ac) {
        var mode = capOn ? cap[key] : "off";
        if (!mode || mode === "off") return;
        var i = el("input", "in");
        i.type = type; i.placeholder = ph + (mode === "optional" ? " (opcional)" : "");
        i.autocomplete = ac; i.maxLength = 160; i.required = mode === "required";
        if (key === "whatsapp") i.setAttribute("inputmode", "tel");
        inputs[key] = i; form.appendChild(i);
      }
      field("name", "text", "Seu nome", "name");
      field("email", "email", "Seu e-mail", "email");
      field("whatsapp", "tel", "Seu WhatsApp", "tel");
      var consent = null;
      if (capOn && typeof cap.consent_text === "string" && cap.consent_text.trim()) {
        var lab = el("label", "cs");
        consent = document.createElement("input"); consent.type = "checkbox"; consent.required = true;
        lab.appendChild(consent); lab.appendChild(el("span", null, cap.consent_text)); form.appendChild(lab);
      }
      var err = el("div", "err"); err.setAttribute("role", "alert"); err.style.display = "none";
      var btn = el("button", "btn", st.button_text || "Girar agora"); btn.type = "submit";
      form.appendChild(err); form.appendChild(btn); body.appendChild(form);

      form.addEventListener("submit", function (e) {
        e.preventDefault();
        if (busy) return;
        err.style.display = "none"; busy = true; btn.disabled = true; btn.textContent = "Girando...";
        function v(key) { return inputs[key] ? inputs[key].value : ""; }
        rpc("roleta_spin", {
          p_slug: slug, p_name: v("name"), p_email: v("email"), p_whatsapp: v("whatsapp"),
          p_consent: !!(consent && consent.checked), p_page_url: location.href.slice(0, 500), p_device: device(), p_visitor: vid()
        }).then(function (r) {
          var p = r && r.prize;
          if (!p) throw new Error("invalid response");
          spinTo(rot, p.id);
          setTimeout(function () { savePrize(p); showResult(body, p, !!r.already_spun); busy = false; }, 5300);
        }).catch(function (ex) {
          busy = false; btn.disabled = false; btn.textContent = st.button_text || "Girar agora";
          var m = String((ex && ex.message) || ""), out = "N\u00e3o foi poss\u00edvel girar agora. Tente novamente.";
          for (var key in ERR) if (m.indexOf(key) !== -1) { out = ERR[key]; break; }
          err.textContent = out; err.style.display = "block";
        });
      });
    }

    function close() {
      if (!ov) return;
      root.removeChild(ov); ov = null;
      if (keyFn) { document.removeEventListener("keydown", keyFn); keyFn = null; }
    }
    function openModal(auto) {
      if (ov) return;
      if (auto) markSeen();
      ov = el("div", "ov");
      ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true");
      var box = el("div", "box"), x = el("button", "x", "\u00d7"), body = el("div");
      x.type = "button"; x.setAttribute("aria-label", "Fechar"); x.onclick = close;
      box.appendChild(x); box.appendChild(body); ov.appendChild(box); root.appendChild(ov);
      ov.addEventListener("click", function (e) { if (e.target === ov) close(); });
      keyFn = function (e) { if (e.key === "Escape") close(); };
      document.addEventListener("keydown", keyFn);
      track("open");
      var saved = readPrize();
      if (saved) showResult(body, saved, true); else showForm(body);
    }

    if (!sget(store("sessionStorage"), "sll_roleta_view_" + slug)) {
      sset(store("sessionStorage"), "sll_roleta_view_" + slug, "1");
      track("view");
    }
    if (d.widget_enabled !== false) {
      var fab = el("button", "fab " + (d.widget_position === "bottom-left" ? "l" : "r"), "\uD83C\uDF81");
      fab.type = "button"; fab.setAttribute("aria-label", st.title || "Abrir roleta de pr\u00eamios");
      fab.onclick = function () { openModal(false); };
      root.appendChild(fab);
    }
    setTimeout(function () { if (canAuto()) openModal(true); }, d.delay_seconds * 1000);
  }

  function run() {
    rpc("roleta_public_config", { p_store: storeId }).then(function (c) {
      if (c && c.slug && Array.isArray(c.prizes) && c.prizes.length > 1) init(c);
    }).catch(function () {});
  }
  try {
    if (document.body) run();
    else document.addEventListener("DOMContentLoaded", run);
  } catch (e) {}
})();