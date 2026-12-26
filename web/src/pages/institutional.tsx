import { usePageMeta } from '@/hooks/use-page-meta';
import { EmptyState } from '@/components/ui/empty-state';
import { FileText } from 'lucide-react';

interface InstitutionalContent {
  title: string;
  intro: string;
  sections: { heading: string; body: string }[];
}

const pages: Record<string, InstitutionalContent> = {
  sobre: {
    title: 'Sobre nós',
    intro:
      'A Baruc Shopping é uma loja online brasileira que vende de tudo: eletrônicos, casa e cozinha, moda, beleza, esporte e lazer, brinquedos, ferramentas, pet e muito mais. Trabalhamos com curadoria de produtos e atendimento próximo, para que você compre com confiança e receba em casa.',
    sections: [
      {
        heading: 'O que vendemos',
        body: 'De tudo um pouco, com foco em qualidade, preço justo e entrega dentro do prazo informado no checkout.',
      },
      {
        heading: 'Como comprar',
        body: 'Escolha o produto, confira o preço, o parcelamento e o prazo de entrega, finalize a compra e acompanhe o pedido na sua conta.',
      },
      {
        heading: 'Atendimento',
        body: 'Fale com a loja pelo WhatsApp (11) 93483-4957 ou pelo e-mail edersoncronogramadiario@gmail.com. Atendimento em dias úteis, das 9h às 18h.',
      },
    ],
  },
  privacidade: {
    title: 'Política de privacidade',
    intro:
      'Cuidamos dos seus dados com transparência. Esta política explica o que coletamos, para que usamos e como você pode pedir a correção ou a exclusão dos seus dados.',
    sections: [
      {
        heading: 'Dados que coletamos',
        body: 'Nome, e-mail, endereço de entrega e dados do pedido — apenas o necessário para processar a compra, entregar e prestar suporte.',
      },
      {
        heading: 'Como usamos',
        body: 'Usamos seus dados para processar pedidos, calcular frete, enviar atualizações do pedido e, com seu consentimento, enviar ofertas. Não vendemos seus dados a terceiros.',
      },
      {
        heading: 'Seus direitos (LGPD)',
        body: 'Você pode pedir acesso, correção ou exclusão dos seus dados pessoais a qualquer momento, pelos canais de atendimento da loja.',
      },
      {
        heading: 'Cookies e medição',
        body: 'Usamos o Google Analytics 4 para entender quais produtos são mais buscados e melhorar a loja. Você pode bloquear cookies no seu navegador.',
      },
    ],
  },
  termos: {
    title: 'Termos de uso',
    intro:
      'Ao usar a Baruc Shopping, você concorda com estes termos. Leia com atenção antes de comprar.',
    sections: [
      {
        heading: 'Preços e disponibilidade',
        body: 'Preços e estoque podem mudar sem aviso. O preço válido é o exibido no momento da confirmação do pedido. Produtos indisponíveis não podem ser comprados.',
      },
      {
        heading: 'Pedidos e pagamento',
        body: 'O pedido só é confirmado após a aprovação do pagamento. Reservamo-nos o direito de cancelar pedidos com dados inconsistentes ou suspeita de fraude, com estorno integral.',
      },
      {
        heading: 'Entrega',
        body: 'O prazo de entrega é informado no checkout, conforme o CEP e a modalidade de frete escolhida. Atrasos de transportadora serão comunicados ao cliente.',
      },
      {
        heading: 'Responsabilidades',
        body: 'As descrições e imagens dos produtos são fornecidas pelos fabricantes e fornecedores. Pequenas variações de cor podem ocorrer por calibração de tela.',
      },
    ],
  },
  trocas: {
    title: 'Trocas e devoluções',
    intro:
      'Você tem 30 dias para trocar o produto, conforme o Código de Defesa do Consumidor, e 7 dias corridos para desistir da compra após o recebimento.',
    sections: [
      {
        heading: 'Desistência (7 dias)',
        body: 'Você pode desistir da compra em até 7 dias corridos após o recebimento, com reembolso integral. O produto deve ser devolvido nas mesmas condições em que foi recebido.',
      },
      {
        heading: 'Troca por defeito',
        body: 'Produtos com defeito de fabricação podem ser trocados em até 30 dias. Fale com o atendimento informando o número do pedido e o problema.',
      },
      {
        heading: 'Como solicitar',
        body: 'Solicite a troca ou devolução pelos canais de atendimento da loja, informando o número do pedido. O reembolso é feito pelo mesmo meio de pagamento da compra.',
      },
      {
        heading: 'Frete da devolução',
        body: 'Em caso de defeito ou erro nosso, o frete de devolução é por nossa conta. Em desistência sem defeito, o custo do retorno é do cliente.',
      },
    ],
  },
};

export default function InstitutionalPage({ page }: { page: keyof typeof pages }) {
  const content = pages[page];
  usePageMeta(content.title);

  if (!content) {
    return (
      <div className="container py-16">
        <EmptyState icon={FileText} title="Página não encontrada" description="O conteúdo que você procura não existe." />
      </div>
    );
  }

  return (
    <article className="container max-w-4xl py-8 sm:py-12"><div className="rounded-3xl border border-border bg-card px-5 py-7 shadow-soft sm:px-9 sm:py-10">
      <p className="text-[0.7rem] font-extrabold uppercase tracking-[0.22em] text-brand-700 dark:text-brand-400">BarucShopping</p><h1 className="mt-2 font-display text-3xl font-black tracking-tight sm:text-4xl">{content.title}</h1>
      <p className="mt-4 leading-relaxed text-muted-foreground">{content.intro}</p>
      {content.sections.map((section) => (
        <section key={section.heading} className="mt-8 border-t border-border pt-7">
          <h2 className="font-display text-lg font-semibold">{section.heading}</h2>
          <p className="mt-2 leading-relaxed text-muted-foreground">{section.body}</p>
        </section>
      ))}
      <p className="mt-10 rounded-2xl border border-brand-500/25 bg-brand-50 p-4 text-sm text-muted-foreground dark:bg-brand-500/10">
        Baruc Shopping — loja online geral. CNPJ 13.143.403/0001-31 · WhatsApp (11) 93483-4957 ·
        edersoncronogramadiario@gmail.com
      </p>
    </div></article>
  );
}
