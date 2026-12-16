export interface NcmSuggestion {
  code: string;            // 8 dígitos sem pontuação
  description: string;     // Descrição completa (Capítulo/Posição + Item)
  cest?: string;           // 7 dígitos sem pontuação (quando aplicável à ST)
  cestDescription?: string;
}

interface CestRule {
  prefixes: string[];
  cest: string;
  description: string;
}

// Regras de correlação NCM -> CEST (Convênio ICMS 142/18 - principais segmentos do e-commerce brasileiro)
const CEST_RULES: CestRule[] = [
  // Vestuário, acessórios e calçados (Segmento 28 - Porta a porta / e-commerce quando aplicável)
  {
    prefixes: ['6101', '6102', '6103', '6104', '6105', '6106', '6107', '6108', '6109', '6110', '6111', '6112', '6113', '6114', '6115', '6116', '6117', '6201', '6202', '6203', '6204', '6205', '6206', '6207', '6208', '6209', '6210', '6211', '6212', '6213', '6214', '6215', '6216', '6217'],
    cest: '2805900',
    description: 'Vestuário e seus acessórios',
  },
  {
    prefixes: ['6401', '6402', '6403', '6404', '6405'],
    cest: '2806000',
    description: 'Calçados, polainas e artefatos semelhantes',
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
  // Perfumaria, higiene pessoal e cosméticos (Segmento 20)
  {
    prefixes: ['3303', '3304', '3305', '3307'],
    cest: '2000100',
    description: 'Perfumaria, higiene pessoal e cosméticos',
  },
  {
    prefixes: ['3401'],
    cest: '2003400',
    description: 'Sabões e produtos orgânicos tensoativos',
  },
  // Eletrônicos, eletrodomésticos e celulares (Segmento 21)
  {
    prefixes: ['8517'],
    cest: '2105300',
    description: 'Telefones celulares, smartphones e aparelhos de comunicação',
  },
  {
    prefixes: ['8518'],
    cest: '2105700',
    description: 'Fones de ouvido, microfones e alto-falantes',
  },
  {
    prefixes: ['8504'],
    cest: '2104800',
    description: 'Carregadores, fontes e conversores elétricos',
  },
  {
    prefixes: ['8471'],
    cest: '2103100',
    description: 'Notebooks, tablets e equipamentos de informática',
  },
  // Lâmpadas, pilhas e materiais elétricos (Segmentos 09 e 12)
  {
    prefixes: ['8539'],
    cest: '0900100',
    description: 'Lâmpadas elétricas e eletrônicas (LED, fluorescente, etc.)',
  },
  {
    prefixes: ['8506', '8507'],
    cest: '1600100',
    description: 'Pilhas e baterias elétricas',
  },
  // Alimentos, chocolates, cafés e suplementos (Segmento 17)
  {
    prefixes: ['1806'],
    cest: '1700500',
    description: 'Chocolates e preparações alimentícias com cacau',
  },
  {
    prefixes: ['0901'],
    cest: '1709600',
    description: 'Café torrado ou moído',
  },
  {
    prefixes: ['2106'],
    cest: '1711500',
    description: 'Suplementos alimentares e preparações alimentícias',
  },
  // Rações para animais domésticos - Pet Shop (Segmento 22)
  {
    prefixes: ['2309'],
    cest: '2200100',
    description: 'Rações e alimentos preparados para cães e gatos',
  },
  // Papelaria e artigos de escritório (Segmento 19)
  {
    prefixes: ['4820'],
    cest: '1900500',
    description: 'Cadernos, agendas, blocos e artigos de papelaria',
  },
  // Autopeças (Segmento 01)
  {
    prefixes: ['4011'],
    cest: '1600100',
    description: 'Pneumáticos novos de borracha (pneus)',
  },
  {
    prefixes: ['8708'],
    cest: '0100100',
    description: 'Partes e acessórios de veículos automóveis',
  },
  // Tintas e materiais de construção (Segmentos 10 e 24)
  {
    prefixes: ['3208', '3209'],
    cest: '2400100',
    description: 'Tintas e vernizes',
  },
  {
    prefixes: ['8203', '8204', '8205', '8207'],
    cest: '1005500',
    description: 'Ferramentas manuais',
  },
];

// Dicionário universal: traduz termos comerciais populares de diversos ramos para termos oficiais da TIPI
const SYNONYMS: Record<string, string[]> = {
  // Moda, vestuário e acessórios
  jaleco: ['vestuario', 'conjuntos', 'camisas', 'aventais', 'uso profissional'],
  scrub: ['vestuario', 'conjuntos', 'camisas', 'calcas'],
  pijama: ['camisolas', 'pijamas', 'vestuario'],
  avental: ['aventais', 'vestuario'],
  blusa: ['camisas', 'blusas', 'camisetas'],
  camiseta: ['camisetas', 'malha'],
  calca: ['calcas', 'vestuario'],
  bermuda: ['calcoes', 'bermudas', 'shorts'],
  shorts: ['calcoes', 'shorts'],
  vestido: ['vestidos'],
  saia: ['saias'],
  jaqueta: ['casacos', 'jaquetas', 'blusoes'],
  moletom: ['puloveres', 'malha', 'casacos'],
  lingerie: ['soutiens', 'calcinhas', 'cuecas', 'roupa interior'],
  biquini: ['fatos de banho', 'biquinis', 'moda praia'],
  sunga: ['fatos de banho', 'sungas'],
  touca: ['chapeus', 'toucas', 'artefatos de uso semelhante'],
  bone: ['chapeus', 'bones', 'artefatos de uso semelhante'],
  lenco: ['lencos', 'xales', 'echarpes'],
  echarpe: ['xales', 'echarpes', 'cachecois'],
  cinto: ['cintos', 'couro'],
  meia: ['meias', 'meias-calcas'],
  tenis: ['calcados'],
  sapato: ['calcados'],
  sandalia: ['calcados'],
  bota: ['calcados', 'botas'],
  chinelo: ['calcados', 'sandalias'],
  mochila: ['mochilas', 'malas', 'bolsas'],
  bolsa: ['bolsas', 'malas'],
  necessaire: ['estojos', 'bolsas', 'artefatos semelhantes'],
  carteira: ['carteiras', 'artefatos de bolso'],
  oculos: ['oculos'],
  relogio: ['relogios'],
  bijuteria: ['bijuterias'],
  semi: ['bijuterias', 'joalheria'],
  semijoia: ['bijuterias', 'joalheria'],
  colar: ['bijuterias', 'joalheria'],
  brinco: ['bijuterias', 'joalheria'],
  pulseira: ['bijuterias', 'joalheria'],
  anel: ['bijuterias', 'joalheria'],

  // Eletrônicos, informática e acessórios
  celular: ['telefones', 'celulares', 'smartphones'],
  smartphone: ['telefones', 'celulares'],
  capinha: ['estojos', 'plastico', 'silicone', 'revestimentos'],
  pelicula: ['peliculas', 'vidro', 'plastico'],
  carregador: ['conversores', 'carregadores', 'acumuladores'],
  cabo: ['condutores eletricos', 'cabos'],
  fone: ['auscultadores', 'fones de ouvido'],
  headset: ['auscultadores', 'fones de ouvido', 'microfones'],
  caixa: ['caixas', 'alto-falantes', 'embalagens'],
  teclado: ['unidades de entrada', 'teclados'],
  mouse: ['unidades de entrada', 'ratos'],
  monitor: ['monitores'],
  notebook: ['maquinas automaticas para processamento de dados', 'portateis'],
  camera: ['cameras', 'aparelhos fotograficos'],
  smartwatch: ['relogios', 'transmissao'],

  // Casa, cozinha, decoração e artesanato
  artesanato: ['obras', 'artefatos', 'estatuetas', 'objetos de ornamentacao'],
  artesanal: ['obras', 'artefatos', 'objetos de ornamentacao'],
  enfeite: ['objetos de ornamentacao', 'estatuetas'],
  decoracao: ['objetos de ornamentacao', 'estatuetas', 'quadros'],
  quadro: ['quadros', 'molduras', 'pinturas'],
  vaso: ['vasos', 'ceramica', 'vidro', 'plastico'],
  vela: ['velas'],
  luminaria: ['aparelhos de iluminacao', 'lustres', 'abajures'],
  lampada: ['lampadas', 'led'],
  caneca: ['xicaras', 'porcelana', 'ceramica'],
  xicara: ['xicaras', 'porcelana', 'ceramica'],
  prato: ['pratos', 'louca', 'porcelana', 'ceramica'],
  copo: ['copos', 'vidro', 'plastico'],
  garrafa: ['garrafas', 'garrafas termicas', 'recipientes'],
  panela: ['artefatos de uso domestico', 'aluminio', 'aco inoxidavel'],
  talher: ['colheres', 'garfos', 'facas'],
  toalha: ['roupas de toucador', 'toalhas', 'roupas de mesa'],
  lencol: ['roupas de cama'],
  travesseiro: ['travesseiros', 'almofadas'],
  almofada: ['almofadas', 'artigos de colchoaria'],
  tapete: ['tapetes', 'revestimentos para pavimentos'],
  cortina: ['cortinas', 'sanefas'],
  cadeira: ['assentos', 'cadeiras'],
  mesa: ['moveis', 'mesas'],
  sofa: ['assentos', 'sofas'],

  // Beleza, cosméticos e saúde
  perfume: ['perfumes', 'aguas-de-colonia'],
  hidratante: ['beleza', 'maquiagem', 'cuidados da pele'],
  creme: ['beleza', 'cuidados da pele'],
  maquiagem: ['maquiagem', 'beleza'],
  batom: ['maquiagem', 'labios'],
  sabonete: ['saboes'],
  shampoo: ['xampus', 'capilares'],
  condicionador: ['preparacoes capilares'],
  mascara: ['preparacoes capilares', 'cuidados da pele', 'mascaras'],
  protetor: ['protetores solares', 'cuidados da pele'],
  desodorante: ['desodorantes'],
  escova: ['escovas', 'pentes'],

  // Pet Shop
  racao: ['alimentos para caes ou gatos', 'preparacoes utilizadas na alimentacao de animais'],
  petisco: ['alimentos para caes ou gatos'],
  coleira: ['artigos de seleiro', 'coleiras', 'trela'],
  caminha: ['almofadas', 'artigos de colchoaria', 'artefatos texteis'],
  brinquedo: ['brinquedos'],

  // Alimentos, bebidas e suplementos
  suplemento: ['preparacoes alimenticias', 'proteinas', 'vitaminas'],
  whey: ['preparacoes alimenticias', 'soro de leite', 'proteinas'],
  creatina: ['compostos', 'preparacoes alimenticias'],
  vitamina: ['vitaminas', 'preparacoes alimenticias'],
  chocolate: ['chocolate', 'cacau'],
  brigadeiro: ['chocolate', 'cacau', 'confeitaria'],
  doce: ['confeitaria', 'chocolate', 'doces'],
  cafe: ['cafe'],
  cha: ['cha', 'mate'],
  vinho: ['vinhos'],
  cerveja: ['cervejas'],
  azeite: ['azeite'],
  mel: ['mel'],

  // Papelaria, brinquedos, esporte e ferramentas
  caderno: ['cadernos', 'blocos'],
  agenda: ['agendas', 'cadernos'],
  caneta: ['canetas', 'esferograficas'],
  lapis: ['lapis'],
  livro: ['livros'],
  jogo: ['jogos', 'brinquedos'],
  boneca: ['bonecos', 'bonecas', 'brinquedos'],
  carrinho: ['brinquedos', 'carrinhos'],
  bicicleta: ['bicicletas', 'velocipedes'],
  haltere: ['cultura fisica', 'ginastica', 'atletismo'],
  bola: ['bolas', 'esporte'],
  ferramenta: ['ferramentas manuais', 'chaves'],
  furadeira: ['ferramentas eletromecanicas', 'furadeiras'],
  parafusadeira: ['ferramentas eletromecanicas'],
  tinta: ['tintas', 'vernizes'],
  pneu: ['pneumaticos'],
  peca: ['partes e acessorios'],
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

interface IndexedNcmRow {
  code: string;
  description: string;
  searchText: string; // Inclui Capítulo (2) + Posição (4) + Subposição (6) + Item (8)
}

let cachedTable: IndexedNcmRow[] | null = null;
let loadingPromise: Promise<IndexedNcmRow[]> | null = null;

async function getFullNcmTable(): Promise<IndexedNcmRow[]> {
  if (cachedTable) return cachedTable;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    const res = await fetch('https://brasilapi.com.br/api/ncm/v1');
    if (!res.ok) {
      throw new Error('Não foi possível carregar a tabela NCM da Receita Federal. Tente novamente em instantes.');
    }
    const data = (await res.json()) as { codigo?: string; descricao?: string }[];
    if (!Array.isArray(data)) return [];

    // Primeiro indexa descrições de Capítulos (2), Posições (4) e Subposições (6) para dar contexto completo aos itens (8)
    const parents = new Map<string, string>();
    for (const item of data) {
      const digits = String(item.codigo ?? '').replace(/\D/g, '');
      const desc = cleanHtml(String(item.descricao ?? ''));
      if (digits.length >= 2 && digits.length <= 7 && desc && !parents.has(digits)) {
        parents.set(digits, desc);
      }
    }

    const list: IndexedNcmRow[] = [];
    const seen = new Set<string>();
    for (const item of data) {
      const digits = String(item.codigo ?? '').replace(/\D/g, '');
      if (digits.length !== 8 || seen.has(digits)) continue;
      seen.add(digits);

      const itemDesc = cleanHtml(String(item.descricao ?? ''));
      const pos4 = parents.get(digits.slice(0, 4)) || '';
      const sub6 = parents.get(digits.slice(0, 6)) || '';
      const cap2 = parents.get(digits.slice(0, 2)) || '';

      // Monta descrição legível combinando a posição/categoria com o detalhe do item
      const parts = [pos4, sub6, itemDesc].filter(Boolean);
      const uniqueParts: string[] = [];
      for (const p of parts) {
        if (!uniqueParts.some((u) => norm(u) === norm(p))) uniqueParts.push(p);
      }
      const displayDesc = uniqueParts.join(' › ') || itemDesc;
      const fullContext = norm([cap2, pos4, sub6, itemDesc].filter(Boolean).join(' '));

      list.push({
        code: digits,
        description: displayDesc,
        searchText: fullContext,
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

  // Busca direta por prefixo numérico de código NCM (ex.: 6206, 8517, 3304)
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

  const scored: { row: IndexedNcmRow; score: number }[] = [];
  for (const row of table) {
    let score = 0;
    if (row.searchText.includes(cleanQ)) score += 12;
    for (const t of termList) {
      if (row.searchText.includes(t)) {
        score += tokens.includes(t) ? 5 : 2;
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
