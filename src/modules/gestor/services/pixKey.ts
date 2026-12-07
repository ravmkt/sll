export type PixKeyType = 'cpf' | 'cnpj' | 'email' | 'phone' | 'random';

export const PIX_TYPES: { value: PixKeyType; label: string }[] = [
  { value: 'cpf', label: 'CPF' },
  { value: 'cnpj', label: 'CNPJ' },
  { value: 'email', label: 'E-mail' },
  { value: 'phone', label: 'Telefone' },
  { value: 'random', label: 'Chave aleatória' },
];

const onlyDigits = (s: string): string => s.replace(/\D/g, '');

/** Valida e normaliza a chave Pix conforme o tipo. Retorna null se nao confere. */
export function normalizePix(type: string, raw: string): string | null {
  const v = raw.trim();
  if (type === 'cpf') { const d = onlyDigits(v); return d.length === 11 ? d : null; }
  if (type === 'cnpj') { const d = onlyDigits(v); return d.length === 14 ? d : null; }
  if (type === 'email') { const e = v.toLowerCase(); return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) ? e : null; }
  if (type === 'phone') {
    const d = onlyDigits(v);
    if (d.length === 10 || d.length === 11) return '+55' + d;
    if ((d.length === 12 || d.length === 13) && d.startsWith('55')) return '+' + d;
    return null;
  }
  if (type === 'random') {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v.toLowerCase() : null;
  }
  return null;
}

export type PixInfoInput = { type: string | null; key: string; name: string; city: string };

/** Mesmas regras da tela Financeiro. Retorna a mensagem de erro ou null. */
export function pixInfoError(i: PixInfoInput): string | null {
  if (i.key.trim()) {
    if (!i.type) return 'Escolha o tipo da chave Pix.';
    if (!normalizePix(i.type, i.key)) return 'A chave Pix não confere com o tipo escolhido.';
    if (!i.name.trim() || !i.city.trim()) return 'Informe o nome do recebedor e a cidade do Pix.';
  }
  if (i.name.length > 25) return 'Nome do recebedor: no máximo 25 caracteres.';
  if (i.city.length > 15) return 'Cidade do Pix: no máximo 15 caracteres.';
  return null;
}