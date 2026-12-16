export interface NcmSuggestion {
  code: string;        // 8 dígitos sem pontuação
  description: string;
  cest?: string;       // 7 dígitos sem pontuação (quando aplicável à ST)
  cestDescription?: string;
}

interface CestRule {
  prefixes: string[];
  cest: string;
  description: string;
}

// Regras de correlação NCM -> CEST (Convênio ICMS 142/18 - principais segmentos de e-commerce)
const CEST_RULES: CestRule[] = [
  {
    prefixes: ['6101', '6102', '6103', '6104', '6105', '6106', '6107', '6108', '6109', '6110', '6111', '6112', '6113', '6114', '6115', '6116', '6117', '6201', '6202', '6203', '6204', '6205', '6206', '6207', '6208', '6209', '6210', '6211', '6212', '6213', '6214', '6215', '6216', '6217'],
    cest: '2805900',
    description: 'Vestuário e seus acessórios (ST quando aplicável)',
  },
  {
    prefixes: ['4202'],
    cest: '2805800',
    description: 'Malas, mochilas, bolsas e artefatos semelhantes',
  },
  {
    prefixes: ['9004'],
    cest: '2806100',
    description: 'Óculos de sol e artigos semelhantes',
  },
  {
    prefixes: ['3406'],
    cest: '2806300',
    description: 'Velas, pavios e artigos semelhantes',
  },
  {
    prefixes: ['3303', '3304', '3305', '3307'],
    cest: '2000100',
    description: 'Produtos de perfumaria, higiene pessoal e cosméticos',
  },
  {
    prefixes: ['3401'],
    cest: '2003400',
    description: 'Sabões e preparações orgânicas tensoativas',
  },
  {
    prefixes: ['6401', '6402', '6403', '6404', '6405'],
    cest: '2806000',
    description: 'Calçados e artefatos semelhantes',
  },
];

// Mapeia termos comerciais do dia a dia para os termos técnicos usados na tabela TIPI / Receita Federal
const SYNONYMS: Record<string, string[]> = {
  jaleco: ['vestuario', 'conjuntos', 'camisas', 'aventais', 'uso profissional'],
  scrub: ['vestuario', 'conjuntos', 'camisas', 'calcas'],
  pijama: ['camisolas', 'pijamas', 'vestuario'],
  avental: ['aventais', 'vestuario'],
  blusa: ['camisas', 'blusas', 'camisetas'],
  camiseta: ['camisetas', 'malha'],
  calca: ['calcas', 'vestuario'],
  vestido: ['vestidos'],
  saia: ['saias'],
  jaqueta: ['casacos', 'jaquetas', 'blusoes'],
  moletom: ['puloveres', 'malha', 'casacos'],
  touca: ['chapeus', 'toucas', 'artefatos de uso semelhante'],
  lenco: ['lencos', 'xales', 'echarpes'],
  echarpe: ['xales', 'echarpes', 'cachecois'],
  artesanato: ['obras', 'artefatos', 'estatuetas', 'objetos de ornamentacao', 'bijuterias'],
  artesanal: ['obras', 'artefatos', 'objetos de ornamentacao'],
  enfeite: ['objetos de ornamentacao', 'estatuetas'],
  decoracao: ['objetos de ornamentacao', 'estatuetas'],
  bijuteria: ['bijuterias'],
  colar: ['bijuterias', 'joalheria'],
  brinco: ['bijuterias', 'joalheria'],
  pulseira: ['bijuterias', 'joalheria'],
  anel: ['bijuterias', 'joalheria'],
  mochila: ['mochilas', 'malas', 'bolsas'],
  bolsa: ['bolsas', 'malas'],
  necessaire: ['estojos', 'bolsas', 'artefatos semelhantes'],
  carteira: ['carteiras', 'artefatos de bolso'],
  oculos: ['oculos'],
  vela: ['velas'],
  perfume: ['perfumes', 'aguas-de-colonia'],
  hidratante: ['beleza', 'maquiagem', 'cuidados da pele'],
  creme: ['beleza', 'cuidados da pele'],
  sabonete: ['saboes'],
  shampoo: ['xampus', 'capilares'],
  caneca: ['xicaras', 'porcelana', 'ceramica'],
  garrafa: ['garrafas', 'recipientes'],
  copo: ['copos', 'vidro', 'plastico'],
  capinha: ['estojos', 'plastico', 'telefones'],
  capa: ['estojos', 'revestimentos'],
  carregador: ['conversores', 'acumuladores'],
  fone: ['auscultadores', 'fones de ouvido'],
  tenis: ['calcados'],
  sapato: ['calcados'],
  sandalia: ['calcados'],
  brigadeiro: ['chocolate', 'cacau', 'confeitaria'],
  doce: ['confeitaria', 'chocolate', 'doces'],
  chocolate: ['chocolate', 'cacau'],
  cafe: ['cafe'],
};

function matchCest(ncm8: string): { cest?: string; cestDescription?: string } {
  for (const rule of CEST_RULES) {
    if (rule.prefixes.some((p) => ncm8.startsWith(p))) {
      return { cest: rule.cest, cestDescription: rule.description };
    }
  }
  return {};
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const cleanHtml = (s: string) =>
  s
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[-–—\s]+/, '')
    .trim();

interface RawNcmRow {
  code: string;
  description: string;
  normDesc: string;
}

let cachedTable: RawNcmRow[] | null = null;
let loadingPromise: Promise<RawNcmRow[]> | null = null;

async function getFullNcmTable(): Promise<RawNcmRow[]> {
  if (cachedTable) return cachedTable;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    const res = await fetch('https://brasilapi.com.br/api/ncm/v1');
    if (!res.ok) {
      throw new Error('Não foi possível carregar a tabela NCM da Receita Federal. Tente novamente em instantes.');
    }
    const data = (await res.json()) as { codigo?: string; descricao?: string }[];
    if (!Array.isArray(data)) return [];

    const list: RawNcmRow[] = [];
    const seen = new Set<string>();
    for (const item of data) {
      const digits = String(item.codigo ?? '').replace(/\D/g, '');
      if (digits.length !== 8 || seen.has(digits)) continue;
      seen.add(digits);
      const desc = cleanHtml(String(item.descricao ?? ''));
      list.push({
        code: digits,
        description: desc,
        normDesc: norm(desc),
      });
    }
    cachedTable = list;
    return list;
  })().finally(() => {
    loadingPromise = null;
  });

  return loadingPromise;
}

export async function searchNcmAndCest(query: string): Promise<NcmSuggestion[]> {
  const cleanQ = norm(query);
  if (cleanQ.length < 2) return [];

  const table = await getFullNcmTable();

  // Se o usuário digitou números (ex: 6206 ou 62063000), busca direto pelo prefixo do código NCM
  const digitsOnly = cleanQ.replace(/\D/g, '');
  if (digitsOnly.length >= 2 && digitsOnly.length === cleanQ.replace(/\./g, '').length) {
    return table
      .filter((r) => r.code.startsWith(digitsOnly))
      .slice(0, 30)
      .map((r) => ({
        code: r.code,
        description: r.description,
        ...matchCest(r.code),
      }));
  }

  const tokens = cleanQ.split(' ').filter((w) => w.length >= 2);
  const expandedTerms = new Set<string>(tokens);
  for (const tok of tokens) {
    const singular = tok.endsWith('s') && tok.length > 3 ? tok.slice(0, -1) : tok;
    expandedTerms.add(singular);
    const syns = SYNONYMS[tok] || SYNONYMS[singular];
    if (syns) syns.forEach((s) => expandedTerms.add(norm(s)));
  }

  const termList = Array.from(expandedTerms);

  // Pontua cada item da TIPI conforme correspondência exata e sinônimos
  const scored: { row: RawNcmRow; score: number }[] = [];
  for (const row of table) {
    let score = 0;
    if (row.normDesc.includes(cleanQ)) score += 10;
    for (const t of termList) {
      if (row.normDesc.includes(t)) {
        score += tokens.includes(t) ? 4 : 2;
      }
    }
    if (score > 0) scored.push({ row, score });
  }

  scored.sort((a, b) => b.score - a.score || a.row.code.localeCompare(b.row.code));

  return scored.slice(0, 30).map(({ row }) => ({
    code: row.code,
    description: row.description,
    ...matchCest(row.code),
  }));
}
