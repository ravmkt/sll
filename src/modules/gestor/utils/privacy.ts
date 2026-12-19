export function onlyDigits(v?: string | null): string {
  return String(v ?? '').replace(/\D/g, '');
}

/** Mascara CPF (***.456.789-**) e CNPJ (**.***.678/****-90). */
export function maskDocument(raw?: string | null): string {
  const s = String(raw ?? '').trim();
  if (!s) return '-';
  const d = onlyDigits(s);
  if (d.length === 11) {
    return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
  }
  if (d.length === 14) {
    return `**.***.${d.slice(5, 8)}/****-${d.slice(12, 14)}`;
  }
  if (d.length > 4) {
    return `${'*'.repeat(Math.max(2, d.length - 4))}${d.slice(-4)}`;
  }
  return '***';
}

/** Mascara e-mail preservando 1ª letra (ou 2 se maior) e domínio (j***@dominio.com). */
export function maskEmail(raw?: string | null): string {
  const s = String(raw ?? '').trim();
  if (!s) return '-';
  const at = s.indexOf('@');
  if (at <= 0 || at === s.length - 1) return '***';
  const local = s.slice(0, at);
  const domain = s.slice(at + 1);
  const keep = local.length >= 4 ? 2 : 1;
  return `${local.slice(0, keep)}***@${domain}`;
}

/** Retorna documento completo apenas se `allowed` for true; caso contrário mascarado. */
export function displayDocument(raw: string | null | undefined, allowed: boolean): string {
  const s = String(raw ?? '').trim();
  if (!s) return '-';
  if (!allowed) return maskDocument(s);
  const d = onlyDigits(s);
  if (d.length === 11) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  if (d.length === 14) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  return s;
}

/** Retorna e-mail completo apenas se `allowed` for true; caso contrário mascarado. */
export function displayEmail(raw: string | null | undefined, allowed: boolean): string {
  const s = String(raw ?? '').trim();
  if (!s) return '-';
  return allowed ? s : maskEmail(s);
}
