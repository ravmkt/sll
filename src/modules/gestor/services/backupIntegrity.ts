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

  // Suporta qualquer envelope do snapshot: data, modules, tables, payload, snapshot ou raiz
  const dataNode =
    (parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : null) ||
    (parsed.modules && typeof parsed.modules === 'object' && !Array.isArray(parsed.modules) ? parsed.modules : null) ||
    (parsed.tables && typeof parsed.tables === 'object' && !Array.isArray(parsed.tables) ? parsed.tables : null) ||
    (parsed.payload && typeof parsed.payload === 'object' && !Array.isArray(parsed.payload) ? parsed.payload : null) ||
    (parsed.snapshot && typeof parsed.snapshot === 'object' && !Array.isArray(parsed.snapshot) ? parsed.snapshot : null) ||
    parsed;

  const modulesCount: Record<string, number> = {};
  let actualRecords = 0;

  const countArraysDeep = (node: any, prefix = '') => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      const k = prefix || 'root';
      modulesCount[k] = (modulesCount[k] || 0) + node.length;
      actualRecords += node.length;
      return;
    }
    for (const [k, v] of Object.entries(node)) {
      // Ignora campos de metadados que não são tabelas de registros
      if (['meta', 'metadata', 'summary', 'modules_summary', 'settings_meta', 'schema'].includes(k)) continue;
      if (Array.isArray(v)) {
        const label = prefix ? `${prefix}.${k}` : k;
        modulesCount[label] = (modulesCount[label] || 0) + v.length;
        actualRecords += v.length;
      } else if (v && typeof v === 'object') {
        countArraysDeep(v, prefix ? `${prefix}.${k}` : k);
      }
    }
  };

  countArraysDeep(dataNode);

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