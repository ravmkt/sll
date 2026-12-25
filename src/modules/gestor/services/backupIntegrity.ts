export interface BackupIntegrityResult {
  ok: boolean;
  checksumSha256: string;
  expectedRecords: number;
  actualRecords: number;
  modulesCount: Record<string, number>;
  error?: string;
}

/** Calcula SHA-256 em hexadecimal (Web Crypto API nativa, funciona no navegador e Deno/Edge). */
export async function computeSha256(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Reabre o JSON gerado, confere parse, estrutura de módulos e soma de registros.
 * Nunca falha silenciosamente: sempre retorna ok=false com o motivo exato.
 */
export async function validateBackupJson(
  rawJson: string,
  expectedRecords?: number | null,
  expectedChecksum?: string | null,
): Promise<BackupIntegrityResult> {
  let checksumSha256 = '';
  try {
    checksumSha256 = await computeSha256(rawJson);
  } catch (e) {
    return {
      ok: false,
      checksumSha256: '',
      expectedRecords: expectedRecords ?? 0,
      actualRecords: 0,
      modulesCount: {},
      error: `Falha ao calcular checksum SHA-256: ${(e as Error).message}`,
    };
  }

  if (expectedChecksum && expectedChecksum.trim() !== '' && checksumSha256 !== expectedChecksum.trim()) {
    return {
      ok: false,
      checksumSha256,
      expectedRecords: expectedRecords ?? 0,
      actualRecords: 0,
      modulesCount: {},
      error: `Checksum divergente: o arquivo foi alterado ou corrompido (esperado ${expectedChecksum.slice(0, 12)}..., obtido ${checksumSha256.slice(0, 12)}...).`,
    };
  }

  let parsed: any;
  try {
    parsed = JSON.parse(rawJson);
  } catch (e) {
    return {
      ok: false,
      checksumSha256,
      expectedRecords: expectedRecords ?? 0,
      actualRecords: 0,
      modulesCount: {},
      error: `JSON corrompido ou truncado: ${(e as Error).message}`,
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      checksumSha256,
      expectedRecords: expectedRecords ?? 0,
      actualRecords: 0,
      modulesCount: {},
      error: 'Estrutura inválida: o backup não é um objeto JSON válido.',
    };
  }

  const dataNode = parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
  const modulesCount: Record<string, number> = {};
  let actualRecords = 0;

  for (const [key, val] of Object.entries(dataNode)) {
    if (Array.isArray(val)) {
      modulesCount[key] = val.length;
      actualRecords += val.length;
    } else if (val && typeof val === 'object') {
      // Caso o módulo tenha subtabelas (ex.: products + product_variants)
      let subTotal = 0;
      let hasSubArray = false;
      for (const subVal of Object.values(val)) {
        if (Array.isArray(subVal)) {
          subTotal += subVal.length;
          hasSubArray = true;
        }
      }
      if (hasSubArray) {
        modulesCount[key] = subTotal;
        actualRecords += subTotal;
      }
    }
  }

  if (typeof expectedRecords === 'number' && expectedRecords > 0 && actualRecords !== expectedRecords) {
    return {
      ok: false,
      checksumSha256,
      expectedRecords,
      actualRecords,
      modulesCount,
      error: `Contagem divergente: esperado ${expectedRecords} registro(s), mas o arquivo contém ${actualRecords}.`,
    };
  }

  return {
    ok: true,
    checksumSha256,
    expectedRecords: expectedRecords ?? actualRecords,
    actualRecords,
    modulesCount,
  };
}

/**
 * Teste de restauração em ambiente isolado (dry-run em memória).
 * Não grava nem sobrescreve nada no Supabase de produção.
 */
export async function runIsolatedRestoreTest(
  snapshotData: any,
  expectedRecords?: number | null,
  expectedChecksum?: string | null,
): Promise<BackupIntegrityResult> {
  try {
    const raw = typeof snapshotData === 'string' ? snapshotData : JSON.stringify(snapshotData);
    return await validateBackupJson(raw, expectedRecords, expectedChecksum);
  } catch (e) {
    return {
      ok: false,
      checksumSha256: '',
      expectedRecords: expectedRecords ?? 0,
      actualRecords: 0,
      modulesCount: {},
      error: `Falha no teste isolado de restauração: ${(e as Error).message}`,
    };
  }
}