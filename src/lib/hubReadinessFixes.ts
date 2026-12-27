export const SETUP_SKIP_STORAGE_KEY = 'sll_setup_skipped_stores_v1';

export function isSetupSkippedForStore(storeId?: string | null): boolean {
  if (!storeId || typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(SETUP_SKIP_STORAGE_KEY);
    const list: string[] = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) && list.includes(storeId);
  } catch {
    return false;
  }
}

export function setSetupSkippedForStore(storeId: string, skipped: boolean): void {
  if (!storeId || typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(SETUP_SKIP_STORAGE_KEY);
    const current = new Set<string>(raw ? JSON.parse(raw) : []);
    if (skipped) current.add(storeId);
    else current.delete(storeId);
    window.localStorage.setItem(SETUP_SKIP_STORAGE_KEY, JSON.stringify(Array.from(current)));
  } catch {
    // ignora erro de storage em modo restrito
  }
}

export function shouldBlockRouteWithSetup(pathname: string): boolean {
  const allowedRoutes = [
    '/dashboard',
    '/dashboard/planos',
    '/dashboard/meu-plano',
    '/dashboard/produtos',
    '/dashboard/modules/gestor',
  ];
  return !allowedRoutes.some((p) => pathname.startsWith(p));
}

export type AcademyScope = 'hub_geral' | 'gestor';

export function resolveAcademyConfig(scope: AcademyScope) {
  if (scope === 'gestor') {
    return {
      scope,
      title: 'Academy do Gestor',
      subtitle: 'Tutoriais práticos de pedidos, estoque, NF-e, caixa e expedição.',
      emptyMessage: 'Playlist do Gestor em atualização. Acesse o módulo para operar.',
      playlistEnvKey: 'VITE_YT_PLAYLIST_GESTOR',
    };
  }
  return {
    scope: 'hub_geral' as const,
    title: 'Academy SLL Hub',
    subtitle: 'Conteúdos gerais da playlist do Hub para organizar e escalar sua loja.',
    emptyMessage: 'Playlist geral em atualização no momento.',
    playlistEnvKey: 'VITE_YT_PLAYLIST_GERAL',
  };
}

export function resolveStoreIdentity(params: {
  storeName?: string | null;
  storeSlug?: string | null;
  sector?: string | null;
  segment?: string | null;
}) {
  const cleanName = (params.storeName || '').trim();
  const displayName = cleanName || (params.storeSlug ? params.storeSlug.replace(/-/g, ' ') : 'Loja sem nome');
  const rawSegment = (params.sector || params.segment || '').trim();
  const displaySegment = rawSegment || 'Segmento não informado';
  return { displayName, displaySegment };
}

export function resolveCatalogPlanState(params: {
  loading: boolean;
  plansCount: number;
  hasTrialOffer: boolean;
  hasActiveGestor: boolean;
}) {
  if (params.loading) {
    return { mode: 'loading' as const, message: 'Carregando planos do Master...' };
  }
  if (params.plansCount > 0) {
    return { mode: 'plans' as const, message: null };
  }
  if (params.hasTrialOffer || params.hasActiveGestor) {
    return {
      mode: 'trial_or_active' as const,
      message: 'Gestor ativo ou com teste disponível. Tabela de planos em sincronização com o Master.',
    };
  }
  return {
    mode: 'empty' as const,
    message: 'Nenhum plano público publicado no Master no momento. Fale com o suporte para ativar.',
  };
}
