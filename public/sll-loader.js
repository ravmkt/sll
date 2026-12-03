(function() {
  "use strict";
  if (/*sllInYampiEditor*/(function(){try{if(window.self===window.top)return false;var f=false,o=[];if(location.ancestorOrigins){for(var i=0;i<location.ancestorOrigins.length;i++)o.push(location.ancestorOrigins[i]);}if(document.referrer)o.push(document.referrer);for(var j=0;j<o.length;j++){var h=(o[j].match(/^https?:\/\/([^\/]+)/)||[])[1]||"";if(/yampi/i.test(h)&&h!==location.host){f=true;break;}}if(f)sessionStorage.setItem("sll_yampi_editor","1");return f||sessionStorage.getItem("sll_yampi_editor")==="1";}catch(e){return false;}})()) return;
  if (window.__SLL_LOADER_INITIALIZED__) return;
  window.__SLL_LOADER_INITIALIZED__ = true;

  var LOADER_VERSION = "1.4.0";
  var SUPABASE_URL = "https://flivmllysdhaydhogmhg.supabase.co";
  var SUPABASE_ANON_KEY = "sb_publishable_fYM4F5uRs_8DbYF7ozy0hA_eA_Z5XUz";

  var currentScript = document.currentScript || (function() {
    var scripts = document.getElementsByTagName("script");
    for (var i = scripts.length - 1; i >= 0; i--) {
      if (scripts[i].src && scripts[i].src.indexOf("sll-loader.js") !== -1) return scripts[i];
    }
    return scripts[scripts.length - 1];
  })();

  var storeId = currentScript ? (currentScript.getAttribute("data-store-id") || currentScript.getAttribute("data-store")) : null;
  if (!storeId && window.SLL_STORE_ID) storeId = window.SLL_STORE_ID;
  if (!storeId) {
    var urlParams = new URLSearchParams(window.location.search);
    storeId = urlParams.get("sll_store_id") || urlParams.get("store_id");
  }

  if (!storeId) {
    console.warn("[SLL-Loader] Nenhum store_id identificado.");
    return;
  }

  window.SLL_STORE_ID = storeId;

  // Garante a ponte de configuracao global para o Vidlytics e outros modulos
  window.VIDLYTICS_CONFIG = window.VIDLYTICS_CONFIG || {};
  window.VIDLYTICS_CONFIG.storeId = storeId;
  window.VIDLYTICS_CONFIG.supabaseUrl = SUPABASE_URL;
  window.VIDLYTICS_CONFIG.supabaseAnonKey = SUPABASE_ANON_KEY;
  window.VIDLYTICS_CONFIG.anonKey = SUPABASE_ANON_KEY;

  var baseUrl = "";
  if (currentScript && currentScript.src) {
    var lastSlash = currentScript.src.lastIndexOf("/");
    if (lastSlash !== -1) baseUrl = currentScript.src.substring(0, lastSlash);
  }

  var MODULE_TO_SCRIPT = {
    vidlytics: "vidlytics-widget.js",
    stream_sell: "streamsell-widgets.js",
  live_commerce: "streamsell-widgets.js",
    gamification: "gamification-widget.js",
    reviews: "reviews-widget.js",
    radar: "radar-widget.js",
    promocoes: "roleta-widget.js",
    tryon: "tryon-widget.js",
    medidas: "medidas-widget.js",
        widgets: "widgets-widget.js",
    pulse: "widgets-widget.js"
  };

  var loadedModules = [];

  // Ping de saude: avisa o painel Master que o loader rodou (e se houve erro)
  function ping(err) {
    try {
      var key = "sll_ping_" + storeId;
      var now = Date.now();
      if (err) {
        if (sessionStorage.getItem(key + "_err")) return;
        sessionStorage.setItem(key + "_err", "1");
      } else {
        if (now - Number(sessionStorage.getItem(key) || 0) < 1800000) return;
        sessionStorage.setItem(key, String(now));
      }
    } catch (e) { /* sessionStorage indisponivel: envia mesmo assim */ }
    try {
      fetch(SUPABASE_URL + "/rest/v1/rpc/sll_widget_ping", {
        method: "POST",
        keepalive: true,
        headers: {
          "apikey": SUPABASE_ANON_KEY,
          "Authorization": "Bearer " + SUPABASE_ANON_KEY,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          p_store_id: storeId,
          p_version: LOADER_VERSION,
          p_modules: loadedModules,
          p_page: String(window.location.href).slice(0, 300),
          p_error: err ? String(err).slice(0, 300) : null
        })
      }).catch(function() {});
    } catch (e) { /* nunca quebra a loja do cliente */ }
  }

  function resolveScript(mod) {
    if (typeof mod !== "string" || /[^a-z0-9_-]/i.test(mod)) return null;
    return Object.prototype.hasOwnProperty.call(MODULE_TO_SCRIPT, mod) ? MODULE_TO_SCRIPT[mod] : null;
  }

  var APP_URL = "https://app.sllhub.com.br";

  function loadTryon() {
    fetch(SUPABASE_URL + "/rest/v1/rpc/tryon_public_settings", {
      method: "POST",
      headers: {
        "apikey": SUPABASE_ANON_KEY,
        "Authorization": "Bearer " + SUPABASE_ANON_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ p_store_id: storeId })
    })
    .then(function(r) { return r.ok ? r.json() : null; })
    .then(function(s) {
      if (!s) return;
      var cfg = window.SLL_TRYON_CONFIG = window.SLL_TRYON_CONFIG || {};
      cfg.storeId = storeId;
      cfg.appUrl = cfg.appUrl || (APP_URL + "/tryon");
      if (s.button_text) cfg.buttonText = s.button_text;
      if (s.anchor_selector) cfg.anchorSelector = s.anchor_selector;
      if (typeof s.image_index === "number") cfg.imageIndex = s.image_index;
      if (Array.isArray(s.hide_keywords) && s.hide_keywords.length) cfg.hideKeywords = s.hide_keywords;
      injectModule("tryon-widget.js");
    })
    .catch(function(e) { ping("tryon_settings_failed:" + e.message); });
  }

  function injectModule(scriptName) {
    if (scriptName === "medidas-widget.js") {
      var mc = window.SLL_MEDIDAS = window.SLL_MEDIDAS || {};
      mc.storeId = storeId;
      mc.apiBase = mc.apiBase || (SUPABASE_URL + "/functions/v1");
      mc.openTexts = mc.openTexts || ["tabela de medidas", "tabela de tamanhos", "descubra seu tamanho"];
    }
    if (scriptName === "tryon-widget.js" && !window.__sllTryonCfg) {
      window.__sllTryonCfg = true;
      return loadTryon();
    }
    var scriptId = "sll-script-" + scriptName.replace(/\.js$/, "");
    if (document.getElementById(scriptId)) return;
    var s = document.createElement("script");
    s.id = scriptId;
    s.src = (baseUrl ? baseUrl + "/" : "/") + scriptName + "?v=" + Math.floor(Date.now() / 600000);
    s.async = true;
    s.setAttribute("data-store-id", storeId);
    s.onerror = function() { ping("script_load_failed:" + scriptName); };
    document.head.appendChild(s);
  }

  // Rastreamento de vendas: so carrega na pagina de confirmacao do pedido
  var trackToken = currentScript ? currentScript.getAttribute("data-token") : null;
  if (!trackToken && window.SLL_TOKEN) trackToken = window.SLL_TOKEN;
  if (trackToken && !document.getElementById("sll-script-tracking") &&
      /(finalization|obrigado|thank[-_]?you|order-received|order-confirmation|checkout\/success|pedido-confirmado)/i.test(window.location.pathname)) {
    var ts = document.createElement("script");
    ts.id = "sll-script-tracking";
    ts.async = true;
    ts.src = (baseUrl ? baseUrl + "/" : "/") + "sll-tracking.js?store=" + encodeURIComponent(storeId) + "&token=" + encodeURIComponent(trackToken);
    document.head.appendChild(ts);
  }

  // Seletor visual do modulo Widgets (independe de modulo ativo)
  if (/[?&]sllPickToken=/.test(window.location.search)) { injectModule("widgets-picker.js"); }

  // Consulta modulos ativos via RPC segura
  var rpcUrl = SUPABASE_URL + "/rest/v1/rpc/get_store_active_modules";

  fetch(rpcUrl, {
    method: "POST",
    headers: {
      "apikey": SUPABASE_ANON_KEY,
      "Authorization": "Bearer " + SUPABASE_ANON_KEY,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ p_store_id: storeId })
  })
  .then(function(res) {
    if (!res.ok) throw new Error("Status " + res.status);
    return res.json();
  })
  .then(function(modules) {
    var list = Array.isArray(modules) ? modules : ["vidlytics"];
    if (list.length === 0) list = ["vidlytics"];

    list.forEach(function(mod) {
      var scriptFile = resolveScript(mod);
      if (scriptFile) {
        console.log("[SLL-Loader] Injetando modulo:", mod);
        loadedModules.push(String(mod));
        injectModule(scriptFile);
      }
    });
    if (list.indexOf("pulse") !== -1 || list.indexOf("gate") !== -1 || list.indexOf("widgets") !== -1) { if (loadedModules.indexOf("pulse") === -1) loadedModules.push("pulse"); injectModule("widgets-widget.js"); }
        ping(null);
  })
  .catch(function(err) {
    console.warn("[SLL-Loader] Fallback para Vidlytics:", err.message);
    loadedModules = ["vidlytics"];
    injectModule("vidlytics-widget.js");
    ping("modules_rpc_failed:" + err.message);
  });
})();
