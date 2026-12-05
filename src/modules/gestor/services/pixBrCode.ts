export type PixKeyType = 'cpf' | 'cnpj' | 'email' | 'phone' | 'random';

export interface BrCodeInput {
  key: string;
  keyType: string | null;
  name: string;
  city: string;
  /** Valor em reais. Omitido ou <= 0 gera um Pix sem valor fixo. */
  amount?: number;
  /** Identificador da transacao (A-Z, 0-9, ate 25). Padrao: '***'. */
  txid?: string;
}

const onlyDigits = (s: string): string => s.replace(/\D/g, '');

/** Remove acentos e caracteres fora do padrao do BR Code, em maiusculas. */
export function pixAscii(s: string, max: number): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
    .slice(0, max);
}

/** Chave no formato aceito pelo BR Code. Telefone ganha +55. */
export function normalizePixKeyForBrCode(type: string | null, raw: string): string {
  const v = raw.trim();
  if (type === 'cpf' || type === 'cnpj') return onlyDigits(v);
  if (type === 'phone') {
    const d = onlyDigits(v);
    if (v.startsWith('+')) return '+' + d;
    return '+' + (d.startsWith('55') && d.length > 11 ? d : '55' + d);
  }
  if (type === 'email') return v.toLowerCase();
  return v;
}

const field = (id: string, value: string): string => id + String(value.length).padStart(2, '0') + value;

function crc16(s: string): string {
  let crc = 0xffff;
  for (let i = 0; i < s.length; i++) {
    crc ^= s.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function buildPixBrCode(i: BrCodeInput): string {
  const key = normalizePixKeyForBrCode(i.keyType, i.key);
  const name = pixAscii(i.name, 25);
  const city = pixAscii(i.city, 15);
  if (!key) throw new Error('Chave Pix vazia.');
  if (!name) throw new Error('Nome do recebedor do Pix vazio.');
  if (!city) throw new Error('Cidade do Pix vazia.');

  const txid = (i.txid ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';
  const amount = i.amount && i.amount > 0 ? i.amount.toFixed(2) : '';

  const body =
    field('00', '01') +
    field('26', field('00', 'br.gov.bcb.pix') + field('01', key)) +
    field('52', '0000') +
    field('53', '986') +
    (amount ? field('54', amount) : '') +
    field('58', 'BR') +
    field('59', name) +
    field('60', city) +
    field('62', field('05', txid)) +
    '6304';
  return body + crc16(body);
}