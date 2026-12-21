function decodeUnicodeEscapes(text: string): string {
  return text.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) =>
    String.fromCharCode(parseInt(hex, 16)),
  );
}

const FIELD_LABELS: Record<string, string> = {
  name: 'Nome',
  slug: 'Link (URL)',
  sku: 'SKU',
  price: 'Preço',
  price_sale: 'Preço de venda',
  price_discount: 'Preço promocional',
  stock: 'Estoque',
  quantity: 'Quantidade',
  weight: 'Peso',
  height: 'Altura',
  width: 'Largura',
  length: 'Comprimento',
  depth: 'Profundidade',
  brand: 'Marca',
  brand_id: 'Marca',
  category: 'Categoria',
  categories: 'Categorias',
  images: 'Imagens',
  image: 'Imagem',
  description: 'Descrição',
  email: 'E-mail',
  document: 'CPF/CNPJ',
  phone: 'Telefone',
  barcode: 'Código de barras (EAN)',
  ean: 'Código de barras (EAN)',
  ncm: 'NCM',
};

function translateField(field: string): string {
  const key = field.toLowerCase().replace(/^skus\.\d+\./, '');
  return FIELD_LABELS[key] || field;
}

/**
 * Converte qualquer erro técnico de API/canal em uma explicação simples
 * para o lojista, dizendo o que aconteceu e o que fazer.
 */
export function humanizeChannelError(rawMessage: string): string {
  const decoded = decodeUnicodeEscapes(String(rawMessage || '')).trim();
  const lower = decoded.toLowerCase();

  if (!decoded) {
    return 'Não foi possível concluir o envio deste item. Tente novamente em alguns instantes.';
  }

  // Limite de requisições (Cloudflare / API)
  if (/429|1015|rate.?limit|too many requests/.test(lower)) {
    return 'O canal limitou temporariamente os envios por excesso de requisições. Aguarde alguns minutos antes de tentar novamente.';
  }

  // Autenticação / permissão
  if (/401|403|unauthorized|forbidden|invalid.?token|credencia|token expirado/.test(lower)) {
    return 'A conexão com o canal expirou ou está sem permissão. Reconecte a loja em Configurações → Integrações.';
  }

  // Rede / timeout / servidor indisponível
  if (/timeout|timed out|etimedout|aborted/.test(lower)) {
    return 'O canal demorou demais para responder. Tente enviar este item novamente em instantes.';
  }
  if (/failed to fetch|networkerror|econnreset|enotfound|fetch failed/.test(lower)) {
    return 'Falha de conexão com o canal no momento do envio. Verifique sua internet e tente novamente.';
  }
  if (/\b(500|502|503|504)\b|internal server error|bad gateway|service unavailable/.test(lower)) {
    return 'O sistema do canal está instável ou temporariamente fora do ar. Aguarde alguns minutos e tente novamente.';
  }
  if (/\b404\b|not found|não encontrado/.test(lower)) {
    return 'Este item não foi encontrado no canal. Verifique se ele foi excluído lá ou tente reenviar como novo.';
  }

  // Duplicidade de nome ou link (URL/slug)
  const hasSlug = /slug/.test(lower);
  const hasName = /"name"|campo name|\bnome\b/.test(lower);
  const isInUse = /em uso|already.?exists|already.?been.?taken|duplicad|unique/.test(lower);

  if (isInUse && (hasSlug || hasName)) {
    if (hasSlug && hasName) {
      return 'Já existe um produto com este mesmo nome e link (URL) cadastrado no canal. Mude o nome no Gestor ou vincule ao produto que já está lá.';
    }
    if (hasSlug) {
      return 'O link (URL) deste produto já está sendo usado por outro cadastro no canal. Altere o nome ou revise o produto existente lá.';
    }
    return 'Já existe um produto com este mesmo nome no canal. Mude o nome no Gestor ou vincule ao produto existente.';
  }

  // Duplicidade de SKU ou e-mail
  if (isInUse && /sku/.test(lower)) {
    return 'Já existe um produto ou variação com este mesmo SKU cadastrado no canal. Ajuste o SKU ou vincule ao item existente.';
  }
  if (isInUse && /e-?mail/.test(lower)) {
    return 'Este e-mail já está cadastrado no canal.';
  }

  // Marca ausente (Yampi)
  if (/brand_id|marca/.test(lower)) {
    return 'Não foi possível encontrar uma marca no canal. Cadastre pelo menos uma marca no painel da Yampi e tente novamente.';
  }

  // Imagem inválida ou inacessível
  if (/image|imagem|url.*inválid|invalid.*url/.test(lower)) {
    return 'Uma das fotos deste produto está inválida ou não pôde ser baixada pelo canal. Revise as imagens no cadastro do produto.';
  }

  // Preço ou medidas inválidas
  if (/price|preço|preco/.test(lower) && /inválid|invalid|required|obrigat|maior que|greater/.test(lower)) {
    return 'O preço deste produto está vazio ou inválido. Preencha um valor maior que zero no cadastro do Gestor.';
  }
  if (/weight|peso|height|width|length|depth|medida|dimens/.test(lower) && /inválid|invalid|required|obrigat|maior que|greater/.test(lower)) {
    return 'Faltam medidas ou peso válidos para este produto. Revise peso, altura, largura e comprimento no cadastro.';
  }

  // Se vier JSON com objeto "errors", traduz nomes dos campos para português
  const jsonStart = decoded.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(decoded.slice(jsonStart));
      if (parsed?.errors && typeof parsed.errors === 'object') {
        const parts: string[] = [];
        for (const [field, val] of Object.entries(parsed.errors)) {
          const msg = Array.isArray(val) ? val.join(', ') : String(val);
          parts.push(`${translateField(field)}: ${msg}`);
        }
        if (parts.length > 0) {
          return `O canal recusou o cadastro porque precisa revisar: ${parts.join(' · ')}.`;
        }
      }
      if (parsed?.message && typeof parsed.message === 'string') {
        return `O canal não aceitou o envio (${parsed.message}). Revise o cadastro deste item e tente novamente.`;
      }
    } catch {
      /* segue para fallback seguro */
    }
  }

  // Fallback genérico: nunca despejar JSON, stack trace ou código técnico cru
  const looksTechnical = /\{|\}|erro \d{3}|status_code|http\/|exception|stack|undefined|null|syntaxerror/i.test(decoded);
  if (looksTechnical) {
    return 'O canal recusou este item por um problema nos dados ou no processamento. Revise o cadastro (nome, SKU, preço, medidas e imagens) e tente novamente. Se precisar de suporte, abra "Ver detalhe técnico".';
  }

  return decoded;
}