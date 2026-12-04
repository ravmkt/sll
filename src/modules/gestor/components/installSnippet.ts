/**
 * Snippets de instalacao do SLL. Copia EXATA dos templates de
 * src/pages/instalacao/InstalacaoPage.tsx (scriptCode e trackingScriptCode).
 * Se a pagina mudar, atualize aqui tambem.
 */

/** Mesma regra da InstalacaoPage: VITE_WIDGET_PUBLIC_URL, senao a origem atual. */
export function resolveWidgetBaseUrl(): string {
  const envUrl = import.meta.env.VITE_WIDGET_PUBLIC_URL || '';
  if (envUrl) return String(envUrl).replace(/\/$/, '').trim();
  if (typeof window !== 'undefined') return window.location.origin.replace(/\/$/, '').trim();
  return '';
}

export const isLocalBaseUrl = (u: string): boolean => u.includes('localhost') || u.includes('127.0.0.1');

/** Script Principal (sll-loader.js): colar em todas as paginas (head / GTM All Pages). */
export function buildLoaderSnippet(storeId: string, securityToken: string, publicUrl: string = resolveWidgetBaseUrl()): string {
  return `<script>
window.SLL_STORE_ID = "${storeId || ''}";
</script>
<script
  src="${publicUrl}/sll-loader.js"
  data-store-id="${storeId || ''}"
      ${securityToken ? `data-token="${securityToken}"` : ''}
      async
></script>`;
}

/** Script de Rastreamento (sll-tracking.js): colar so na pagina de Obrigado / Confirmacao de Pedido. */
export function buildTrackingSnippet(storeId: string, securityToken: string, publicUrl: string = resolveWidgetBaseUrl()): string {
  return `<script>
(function() {
  var script = document.createElement('script');
  script.src = '${publicUrl}/sll-tracking.js'
    + '?store=${encodeURIComponent(storeId || '')}'
    + '&token=${encodeURIComponent(securityToken)}';
  script.type = 'text/javascript';
  script.async = true;
  document.head.appendChild(script);
})();
</script>`;
}