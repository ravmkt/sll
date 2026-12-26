export interface MasterVisibilityInput {
  isAuthenticated: boolean;
  isSuperadmin: boolean;
  adminRole?: string | null;
}

export function canShowMasterButton(input: MasterVisibilityInput): boolean {
  if (!input.isAuthenticated) return false;
  if (input.isSuperadmin === true) return true;
  return input.adminRole === 'superadmin';
}

export function formatStorageQuota(params: {
  usedBytes?: number | null;
  limitBytes?: number | null;
  legacyGbValue?: number | null;
}): string {
  const limitBytes = Number(params.limitBytes ?? 0);
  const usedBytes = Number(params.usedBytes ?? 0);

  if (limitBytes > 0) {
    const gbLimit = limitBytes / (1024 ** 3);
    const gbUsed = Math.max(0, usedBytes) / (1024 ** 3);
    const labelLimit = gbLimit >= 1024 ? `${(gbLimit / 1024).toFixed(2).replace('.', ',')} TB` : `${Math.round(gbLimit)} GB`;
    const labelUsed = gbUsed >= 1 ? `${gbUsed.toFixed(1).replace('.', ',')} GB` : `${Math.round(Math.max(0, usedBytes) / (1024 ** 2))} MB`;
    return `${labelUsed} de ${labelLimit}`;
  }

  const legacyGb = Number(params.legacyGbValue ?? 0);
  if (legacyGb > 0 && legacyGb !== 10240) {
    return `${legacyGb} GB`;
  }
  if (legacyGb === 10240) {
    return '10 TB (legado não confirmado)';
  }
  return 'Limite conforme plano no Master';
}

export const CLUBE_COMMISSION_RULE = {
  releaseDays: 14,
  label: 'Liberação em 14 dias após confirmação',
} as const;

export function resolveSingleSegment(params: {
  storeSegment?: string | null;
  profileSegment?: string | null;
  fallback?: string;
}): string {
  const raw = (params.storeSegment || params.profileSegment || '').trim();
  return raw || (params.fallback ?? 'Não informado');
}

export function resolvePlansAvailabilityMessage(params: {
  loading: boolean;
  plansCount: number;
  hasActiveModule: boolean;
}): string | null {
  if (params.loading) return 'Carregando planos do Master...';
  if (params.plansCount > 0) return null;
  if (params.hasActiveModule) {
    return 'Seu módulo está ativo. Novos planos adicionais estão em atualização no Master.';
  }
  return 'Planos em atualização no Master. Fale com o suporte para ativar.';
}
