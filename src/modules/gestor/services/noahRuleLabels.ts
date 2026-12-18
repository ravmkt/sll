export interface NoahRulePlainMeta {
  title: string;
  description: string;
  recommendedMin: number;
}

export const NOAH_RULE_PLAIN: Record<number, NoahRulePlainMeta> = {
  1: { title: 'Frete grátis que se paga por região', description: 'Mostra quando oferecer frete grátis acima de um valor mínimo pode aumentar vendas sem corroer a margem.', recommendedMin: 20 },
  2: { title: 'Frete muito caro em algum estado', description: 'Avisa quando o frete médio de um estado está bem acima da média geral da loja.', recommendedMin: 20 },
  3: { title: 'Subsídio real de frete', description: 'Compara o valor da etiqueta paga com o frete cobrado do cliente para revelar quanto a loja absorveu.', recommendedMin: 5 },
  4: { title: 'Retorno do frete promocional', description: 'Mede quanto cada real investido em frete promocional trouxe de volta em receita.', recommendedMin: 5 },
  5: { title: 'Retirada na loja pouco usada', description: 'Sinaliza quando poucos pedidos usam retirada gratuita, uma opção que reduz custo de envio.', recommendedMin: 20 },
  6: { title: 'Oportunidade de desconto no Pix', description: 'Estima a economia ao dar um pequeno desconto no Pix para migrar vendas do cartão.', recommendedMin: 20 },
  7: { title: 'Parcelamento que puxa o ticket', description: 'Identifica a faixa de parcelas no cartão que gera o maior ticket médio.', recommendedMin: 10 },
  8: { title: 'Boletos com baixa conversão', description: 'Avisa quando poucos boletos emitidos estão sendo pagos dentro do prazo.', recommendedMin: 10 },
  9: { title: 'Taxas de pagamento fora da curva', description: 'Alerta quando o total pago em taxas de cartão e gateway passa do patamar saudável.', recommendedMin: 20 },
  10: { title: 'Pix forte no faturamento', description: 'Destaca quando o Pix já representa uma fatia saudável das suas vendas.', recommendedMin: 20 },
  11: { title: 'Desconto sem aumentar o ticket', description: 'Avisa quando pedidos com desconto saem com valor igual ou menor aos pedidos sem desconto.', recommendedMin: 10 },
  12: { title: 'Desconto profundo gerando prejuízo', description: 'Sinaliza produtos vendidos com margem negativa durante períodos de desconto alto.', recommendedMin: 1 },
  13: { title: 'Desconto que está funcionando', description: 'Comemora quando os descontos realmente aumentaram o ticket mantendo a margem positiva.', recommendedMin: 10 },
  14: { title: 'Produtos prestes a acabar', description: 'Lista itens cujo estoque deve acabar antes do prazo de entrega do fornecedor.', recommendedMin: 1 },
  15: { title: 'Dinheiro parado em estoque', description: 'Encontra produtos sem venda há mais de 60 dias travando capital de giro.', recommendedMin: 1 },
  16: { title: 'Produtos com estoque negativo', description: 'Aponta cadastros com saldo abaixo de zero que distorcem os relatórios de compra e giro.', recommendedMin: 1 },
  17: { title: 'Campeões de venda com estoque baixo', description: 'Prioriza a reposição dos itens Classe A (os que mais faturam) com poucos dias de cobertura.', recommendedMin: 1 },
  18: { title: 'Produtos vendidos sem custo cadastrado', description: 'Avisa quais vendas não têm custo preenchido, impedindo o cálculo real da margem.', recommendedMin: 1 },
  19: { title: 'Clientes em risco de sumir', description: 'Mostra clientes recorrentes que pararam de comprar para ação de recuperação.', recommendedMin: 10 },
  20: { title: 'Retorno para segunda compra em 60 dias', description: 'Acompanha quantos clientes voltam a comprar até 60 dias após a primeira compra.', recommendedMin: 20 },
  21: { title: 'Destaque dos clientes Campeões', description: 'Mostra o peso dos seus melhores clientes no faturamento total.', recommendedMin: 5 },
  22: { title: 'Queda de novos clientes', description: 'Alerta quando a entrada de clientes novos cai em relação ao mês anterior.', recommendedMin: 2 },
  23: { title: 'Situação do ponto de equilíbrio', description: 'Compara o ritmo mensal de vendas com o faturamento mínimo necessário para pagar as contas.', recommendedMin: 20 },
  24: { title: 'Projeção de caixa negativo', description: 'Avisa se o ritmo atual de entradas e saídas tende a fechar o mês no vermelho.', recommendedMin: 20 },
  25: { title: 'Contas a receber atrasadas há mais de 30 dias', description: 'Soma títulos vencidos antigos que precisam de conferência ou cobrança.', recommendedMin: 1 },
  26: { title: 'Maior vilão da margem', description: 'Mostra qual custo (frete, taxas ou descontos) mais pesou no lucro do período.', recommendedMin: 20 },
  27: { title: 'Ciclo de giro e reposição', description: 'Combina o intervalo médio de recompra com o prazo do fornecedor para calibrar compras.', recommendedMin: 10 },
  28: { title: 'Canal com ticket abaixo da média', description: 'Avisa quando um canal vende com valor médio bem menor que o restante da loja.', recommendedMin: 20 },
  29: { title: 'Taxa de cancelamento alta', description: 'Alerta quando o volume de pedidos cancelados passa de um limite saudável.', recommendedMin: 20 },
  30: { title: 'Estado promissor com ticket alto', description: 'Aponta estados com poucos pedidos mas ticket médio acima da média para testar campanhas.', recommendedMin: 20 },
  31: { title: 'Pedidos sem vendedor atribuído', description: 'Avisa quando todos os pedidos estão sem vendedor, deixando o ranking incompleto.', recommendedMin: 20 },
  32: { title: 'Falta de dados essenciais na base', description: 'Avisa quando UF, forma de pagamento ou custo estão vazios em boa parte dos pedidos.', recommendedMin: 10 },
  33: { title: 'Histórico migrado ligado', description: 'Lembra que vendas antigas importadas do Bling/Legado estão somadas aos números atuais.', recommendedMin: 1 },
  34: { title: 'Categoria estourando orçamento há 3 meses', description: 'Avisa quando uma categoria de despesas passa do valor previsto por 3 meses seguidos e lista as contas.', recommendedMin: 3 },
};
