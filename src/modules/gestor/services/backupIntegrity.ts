export interface BackupIntegrityResult {
  ok: boolean;
  checksumSha256: string;
  expectedRecords: number;
  actualRecords: number;
  modulesCount: Record<string, number>;
  error?: string;
}

/** Calcula SHA-256 em hexadecimal (Web Crypto API nativa). */
export async function computeSha256(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Reabre o JSON gerado, confere parse, estrutura { meta, tables } e soma de registros.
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

  // Se vier encapsulado por getBackupSnapshot(): { snapshot_data: { meta, tables }, file_name }
  const rootObj =
    parsed.snapshot_data && typeof parsed.snapshot_data === 'object'
      ? parsed.snapshot_data
      : parsed;

  const dataNode =
    (rootObj.tables && typeof rootObj.tables === 'object' && !Array.isArray(rootObj.tables) ? rootObj.tables : null) ||
    (rootObj.data && typeof rootObj.data === 'object' && !Array.isArray(rootObj.data) ? rootObj.data : null) ||
    (rootObj.modules && typeof rootObj.modules === 'object' && !Array.isArray(rootObj.modules) ? rootObj.modules : null) ||
    (rootObj.snapshot && typeof rootObj.snapshot === 'object' && !Array.isArray(rootObj.snapshot) ? rootObj.snapshot : null) ||
    rootObj;

  const modulesCount: Record<string, number> = {};
  let actualRecords = 0;

  for (const [tableName, value] of Object.entries(dataNode)) {
    if (['meta', 'metadata', 'summary', 'modules_summary', 'settings_meta', 'schema'].includes(tableName)) continue;

    if (Array.isArray(value)) {
      modulesCount[tableName] = value.length;
      actualRecords += value.length;
    } else if (value && typeof value === 'object') {
      // Caso a tabela venha encapsulada em objeto (ex.: { rows: [...] } ou { data: [...] })
      const obj = value as Record<string, any>;
      const nestedArray = Array.isArray(obj.rows)
        ? obj.rows
        : Array.isArray(obj.data)
          ? obj.data
          : Array.isArray(obj.items)
            ? obj.items
            : null;
      if (nestedArray) {
        modulesCount[tableName] = nestedArray.length;
        actualRecords += nestedArray.length;
      }
    }
  }

  if (typeof expectedRecords === 'number' && expectedRecords > 0 && actualRecords !== expectedRecords) {
    const keysPreview = Object.keys(dataNode).slice(0, 8).join(', ');
    return {
      ok: false,
      checksumSha256,
      expectedRecords,
      actualRecords,
      modulesCount,
      error: `Contagem divergente: esperado ${expectedRecords} registro(s), mas o arquivo contém ${actualRecords}. (Chaves: ${keysPreview || 'nenhuma'})`,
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

/** Teste de restauração em ambiente isolado (dry-run em memória). */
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