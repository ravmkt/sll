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
    description: 'Vestuário e seus acessórios (venda porta a porta / e-commerce ST quando aplicável)',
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
    description: 'Produtos de perfumaria e de higiene pessoal e cosméticos',
  },
  {
    prefixes: ['3401'],
    cest: '2003400',
    description: 'Sabões, produtos e preparações orgânicos tensoativos',
  },
  {
    prefixes: ['6401', '6402', '6403', '6404', '6405'],
    cest: '2806000',
    description: 'Calçados, polainas e artefatos semelhantes',
  },
];

function matchCest(ncm8: string): { cest?: string; cestDescription?: string } {
  for (const rule of CEST_RULES) {
    if (rule.prefixes.some((p) => ncm8.startsWith(p))) {
      return { cest: rule.cest, cestDescription: rule.description };
    }
  }
  return {};
}

const cleanHtml = (s: string) =>
  s
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[-–—\s]+/, '')
    .trim();

export async function searchNcmAndCest(query: string): Promise<NcmSuggestion[]> {
  const term = query.trim();
  if (term.length < 2) return [];

  const url = `https://brasilapi.com.br/api/ncm/v1?search=${encodeURIComponent(term)}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error('Não foi possível consultar a tabela NCM no momento. Tente novamente em instantes.');
  }

  const data = (await res.json()) as { codigo?: string; descricao?: string }[];
  if (!Array.isArray(data)) return [];

  const out: NcmSuggestion[] = [];
  const seen = new Set<string>();

  for (const item of data) {
    const digits = String(item.codigo ?? '').replace(/\D/g, '');
    // Prioriza códigos NCM completos de 8 dígitos (itens finais da TIPI)
    if (digits.length !== 8 || seen.has(digits)) continue;
    seen.add(digits);

    const cestHit = matchCest(digits);
    out.push({
      code: digits,
      description: cleanHtml(String(item.descricao ?? '')),
      ...cestHit,
    });
    if (out.length >= 25) break;
  }

  return out;
}
