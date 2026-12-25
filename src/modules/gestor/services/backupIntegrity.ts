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

  // O formato real salvo no Supabase é { meta: {...}, tables: { tabela: [...] } }
  const dataNode =
    (parsed.tables && typeof parsed.tables === 'object' && !Array.isArray(parsed.tables) ? parsed.tables : null) ||
    (parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : null) ||
    (parsed.modules && typeof parsed.modules === 'object' && !Array.isArray(parsed.modules) ? parsed.modules : null) ||
    (parsed.snapshot && typeof parsed.snapshot === 'object' && !Array.isArray(parsed.snapshot) ? parsed.snapshot : null) ||
    parsed;

  const modulesCount: Record<string, number> = {};
  let actualRecords = 0;

  // Conta apenas os registros de primeiro nível de cada tabela (sem entrar em arrays internos como tags/itens)
  if (parsed.tables && typeof parsed.tables === 'object' && !Array.isArray(parsed.tables)) {
    for (const [tableName, rows] of Object.entries(parsed.tables)) {
      if (Array.isArray(rows)) {
        modulesCount[tableName] = rows.length;
        actualRecords += rows.length;
      }
    }
  } else {
    for (const [k, v] of Object.entries(dataNode)) {
      if (['meta', 'metadata', 'summary', 'modules_summary', 'settings_meta', 'schema'].includes(k)) continue;
      if (Array.isArray(v)) {
        modulesCount[k] = v.length;
        actualRecords += v.length;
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