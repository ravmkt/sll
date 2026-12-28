export const onlyDigits = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '');

export function fmtCnpjCpf(v: string): string {
  const d = onlyDigits(v);
  if (d.length === 14) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  if (d.length === 11) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  return v;
}

export function fmtCep(v: string): string {
  const d = onlyDigits(v);
  return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : v;
}

export function isValidCnpj(v: string): boolean {
  const d = onlyDigits(v);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const calc = (len: number) => {
    const w = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = w.reduce((s, n, i) => s + n * Number(d[i]), 0);
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}

export function isValidCpf(v: string): boolean {
  const d = onlyDigits(v);
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  const calc = (len: number) => {
    const sum = Array.from({ length: len }, (_, i) => Number(d[i]) * (len + 1 - i)).reduce((a, b) => a + b, 0);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return calc(9) === Number(d[9]) && calc(10) === Number(d[10]);
}

type Hit = { ok: true; data: any } | { ok: false; notFound: boolean };

// Uma tentativa. 404 = nao existe; qualquer outra falha (429, 5xx, rede, CORS, tempo) = tentar a proxima fonte.
async function tryGet(url: string): Promise<Hit> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (res.status === 404) return { ok: false, notFound: true };
    if (!res.ok) return { ok: false, notFound: false };
    return { ok: true, data: await res.json() };
  } catch {
    return { ok: false, notFound: false };
  } finally {
    clearTimeout(t);
  }
}

async function getJson(url: string): Promise<any> {
  const r = await tryGet(url);
  if (r.ok) return r.data;
  if (r.notFound) return null;
  throw new Error('Serviço de consulta indisponível. Tente de novo em instantes.');
}

export interface CepResult {
  street: string; district: string; city: string; state: string; ibge_code: string; complement: string;
}

export async function fetchCep(cep: string): Promise<CepResult | null> {
  const d = onlyDigits(cep);
  if (d.length !== 8) return null;
  const j = await getJson(`https://viacep.com.br/ws/${d}/json/`);
  if (!j || j.erro) return null;
  return {
    street: j.logradouro || '', district: j.bairro || '', city: j.localidade || '',
    state: j.uf || '', ibge_code: j.ibge || '', complement: j.complemento || '',
  };
}

export interface CnpjResult {
  legal_name: string;
  trade_name: string;
  email: string;
  phone: string;
  contact_name: string;
  ie: string;
  ie_indicator: '' | '1' | '2' | '9';
  im: string;
  cnae: string;
  zip: string;
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  state: string;
  ibge_code: string;
  tax_regime: '' | 'mei' | 'simples';
  situation: string;
}

const cnpjCache = new Map<string, CnpjResult>();

function titleCaseName(v: string): string {
  const clean = (v || '').trim();
  if (!clean) return '';
  const lower = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);
  return clean
    .toLowerCase()
    .split(/\s+/)
    .map((w, i) => (i > 0 && lower.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

function mapCnpjWs(j: any): CnpjResult {
  const est = j?.estabelecimento || {};
  const uf = est?.estado?.sigla || '';
  const ies: any[] = Array.isArray(est.inscricoes_estaduais) ? est.inscricoes_estaduais : [];
  const ieAtiva =
    ies.find((x) => x?.ativo && x?.estado?.sigla === uf && x?.inscricao_estadual) ||
    ies.find((x) => x?.ativo && x?.inscricao_estadual) ||
    ies.find((x) => x?.inscricao_estadual);

  const ieNum = ieAtiva?.inscricao_estadual ? String(ieAtiva.inscricao_estadual).trim() : '';
  const ieIndicator: '' | '1' | '2' | '9' = ieNum
    ? (ieNum.toUpperCase() === 'ISENTO' ? '2' : '1')
    : '9';
  const cnaeRaw = onlyDigits(String(est?.atividade_principal?.id ?? '')).slice(0, 7);
  const imRaw = String(est?.inscricao_municipal ?? '').trim();

  const phoneRaw =
    (est.ddd1 && est.telefone1 ? `${est.ddd1}${est.telefone1}` : '') ||
    (est.ddd2 && est.telefone2 ? `${est.ddd2}${est.telefone2}` : '');

  const socios: any[] = Array.isArray(j?.socios) ? j.socios : [];
  const firstSocio = socios.find((s) => s?.nome)?.nome || '';

  const simples = j?.simples || {};
  const isMei = String(simples.mei || '').toLowerCase() === 'sim';
  const isSimples = String(simples.simples || '').toLowerCase() === 'sim';

  return {
    legal_name: j?.razao_social || '',
    trade_name: est.nome_fantasia || '',
    email: (est.email || '').toLowerCase(),
    phone: onlyDigits(phoneRaw),
    contact_name: titleCaseName(firstSocio),
    ie: ieNum.toUpperCase() === 'ISENTO' ? '' : ieNum,
    ie_indicator: ieIndicator,
    im: imRaw,
    cnae: cnaeRaw,
    zip: onlyDigits(est.cep || ''),
    street: [est.tipo_logradouro, est.logradouro].filter(Boolean).join(' '),
    number: est.numero || '',
    complement: est.complemento || '',
    district: est.bairro || '',
    city: est?.cidade?.nome || '',
    state: uf,
    ibge_code: est?.cidade?.ibge_id ? String(est.cidade.ibge_id) : '',
    tax_regime: isMei ? 'mei' : isSimples ? 'simples' : '',
    situation: est.situacao_cadastral || '',
  };
}

function mapBrasilApi(j: any): CnpjResult {
  const qsa: any[] = Array.isArray(j?.qsa) ? j.qsa : [];
  const firstSocio = qsa.find((s) => s?.nome_socio)?.nome_socio || '';
  return {
    legal_name: j.razao_social || '',
    trade_name: j.nome_fantasia || '',
    email: (j.email || '').toLowerCase(),
    phone: onlyDigits(j.ddd_telefone_1 || j.ddd_telefone_2 || ''),
    contact_name: titleCaseName(firstSocio),
    ie: '',
    ie_indicator: '',
    im: '',
    cnae: onlyDigits(String(j.cnae_fiscal ?? '')).slice(0, 7),
    zip: onlyDigits(j.cep || ''),
    street: [j.descricao_tipo_de_logradouro, j.logradouro].filter(Boolean).join(' '),
    number: j.numero || '',
    complement: j.complemento || '',
    district: j.bairro || '',
    city: j.municipio || '',
    state: j.uf || '',
    ibge_code: j.codigo_municipio_ibge ? String(j.codigo_municipio_ibge) : '',
    tax_regime: j.opcao_pelo_mei ? 'mei' : j.opcao_pelo_simples ? 'simples' : '',
    situation: j.descricao_situacao_cadastral || '',
  };
}

const CNPJ_SOURCES: Array<{ url: (d: string) => string; map: (j: any) => CnpjResult }> = [
  { url: (d) => `https://publica.cnpj.ws/cnpj/${d}`, map: mapCnpjWs },
  { url: (d) => `https://brasilapi.com.br/api/cnpj/v1/${d}`, map: mapBrasilApi },
  { url: (d) => `https://minhareceita.org/${d}`, map: mapBrasilApi },
];

export async function fetchCnpj(cnpj: string): Promise<CnpjResult | null> {
  const d = onlyDigits(cnpj);
  if (d.length !== 14) return null;
  const cached = cnpjCache.get(d);
  if (cached) return cached;

  let allNotFound = true;
  for (const src of CNPJ_SOURCES) {
    const r = await tryGet(src.url(d));
    if (r.ok) {
      const out = src.map(r.data);
      cnpjCache.set(d, out);
      return out;
    }
    if (!r.notFound) allNotFound = false;
  }
  if (allNotFound) return null;
  throw new Error('As consultas de CNPJ estão com muitas requisições no momento. Aguarde cerca de 1 minuto e clique em Buscar de novo, ou preencha os dados manualmente.');
}
