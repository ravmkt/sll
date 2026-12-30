import LegalLayout, { CONTACT_EMAIL } from "./LegalLayout";

const h2 = "text-xl font-semibold mt-8 mb-2";

export default function TermsPage() {
  return (
    <LegalLayout title="Termos de Serviço">
      <p>
        Ao criar uma conta ou usar o SLL Hub, em app.sllhub.com.br, operado pela RAV Marketing e Treinamento LTDA (CNPJ 62.894.336/0001-00), você
        concorda com estes termos.
      </p>

      <h2 className={h2}>1. O serviço</h2>
      <p>
        O SLL Hub oferece módulos para lojistas de e-commerce, como vídeos interativos (Vidlytics) e
        Stream Sell, com widgets instalados na loja via script ou Google Tag Manager, além de
        painéis de métricas.
      </p>

      <h2 className={h2}>2. Conta</h2>
      <p>
        Você é responsável pelas informações da conta, pela segurança do acesso e por toda atividade
        feita nela. Informe dados verdadeiros e mantenha-os atualizados.
      </p>

      <h2 className={h2}>3. Planos e pagamento</h2>
      <p>
        Os módulos disponíveis dependem do plano contratado. A cobrança é recorrente e feita pelo
        processador de pagamentos. A falta de pagamento pode suspender módulos ou a conta. Você pode
        cancelar a qualquer momento, e o acesso vale até o fim do período já pago.
      </p>

      <h2 className={h2}>4. Conteúdo do lojista</h2>
      <p>
        Você mantém a propriedade dos vídeos, imagens e textos que envia e nos autoriza a hospedá-los
        e exibi-los para operar o serviço. Você declara ter os direitos sobre esse conteúdo e se
        responsabiliza por ele, inclusive por material importado de redes sociais.
      </p>

      <h2 className={h2}>5. Uso proibido</h2>
      <ul className="list-disc space-y-1 pl-6">
        <li>Publicar conteúdo ilegal, enganoso ou que viole direitos de terceiros.</li>
        <li>Tentar acessar dados de outras lojas ou burlar limites do plano.</li>
        <li>Prejudicar a estabilidade ou a segurança da plataforma.</li>
      </ul>

      <h2 className={h2}>6. Disponibilidade</h2>
      <p>
        Buscamos manter o serviço disponível, mas não garantimos funcionamento ininterrupto.
        Manutenções e falhas de terceiros podem causar indisponibilidade.
      </p>

      <h2 className={h2}>7. Limitação de responsabilidade</h2>
      <p>
        Na extensão permitida por lei, não respondemos por lucros cessantes ou danos indiretos
        decorrentes do uso do serviço. Os resultados de vendas dependem da operação de cada loja.
      </p>

      <h2 className={h2}>8. Privacidade</h2>
      <p>O tratamento de dados pessoais segue nossa Política de Privacidade.</p>

      <h2 className={h2}>9. Alterações e contato</h2>
      <p>
        Podemos atualizar estes termos, e o uso contínuo após a mudança indica aceitação. Dúvidas:{" "}
        <a className="underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. Foro: Curitiba/PR.
      </p>
          <section className="space-y-2">
        <h2 className="text-base font-semibold text-[color:var(--sll-text)]">
          Prestação de Serviços Financeiros (BaaS)
        </h2>
        <p>
          Os serviços financeiros e de pagamentos disponibilizados por meio da presente plataforma, incluindo abertura e
          manutenção de conta de pagamento, processamento de transações, emissão de boletos, transferências, pagamentos
          e demais movimentações de valores, são prestados pelo{' '}
          <strong>ASAAS GESTÃO FINANCEIRA INSTITUIÇÃO DE PAGAMENTOS S.A.</strong>, instituição de pagamento autorizada a
          funcionar pelo Banco Central do Brasil.
        </p>
        <p>
          A <strong>SLL Hub (RAV Marketing e Treinamento Ltda.)</strong> atua exclusivamente como integradora tecnológica
          e distribuidora da experiência do produto, não sendo instituição financeira ou de pagamento, nem realizando
          intermediação financeira em nome próprio.
        </p>
        <p>
          O cliente declara ciência de que o relacionamento financeiro/de pagamentos e a responsabilidade regulatória
          pelos serviços acima descritos são do <strong>ASAAS GESTÃO FINANCEIRA S.A.</strong>, nos termos da
          regulamentação vigente (Resolução Conjunta nº 16/2025 do Banco Central). Canais de atendimento Asaas:
          0800 009 0037 (somente PJ / somente mensagens) e contato@asaas.com.br.
        </p>
      </section>
    </LegalLayout>
  );
}