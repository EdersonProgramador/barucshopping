/**
 * "Nesta v2 — o que foi mesclado agora" — prévia v2: seção escura com
 * os recursos novos da loja, todos já em produção. O selo é sempre
 * "Novo na v2" (sem atribuir um recurso a um marketplace específico).
 */
const features = [
  {
    title: 'Checkout sem login',
    text: 'Compre como visitante: entrega, pagamento e acompanhamento sem criar conta.',
  },
  {
    title: 'Busca tolerante a erro',
    text: 'Errou uma letra? A busca entende e mostra os resultados mais próximos.',
  },
  {
    title: 'Filtros por marca e tamanho',
    text: 'Refine por marca, numeração, preço e entrega sem sair da lista.',
  },
  {
    title: 'Filtro “Chega amanhã”',
    text: 'Veja só o que chega no próximo dia útil.',
  },
  {
    title: 'Frete e prazo no card',
    text: 'Selo de frete grátis e prazo de entrega visíveis antes de abrir o produto.',
  },
  {
    title: 'Parcelamento no card',
    text: 'Preço em até 10x sem juros já na vitrine.',
  },
  {
    title: 'Acompanhar pedido sem login',
    text: 'Rastreie pelo código do pedido, direto no site.',
  },
  {
    title: 'Sugestões com foto e preço',
    text: 'Enquanto você digita, a busca mostra o produto, a categoria e o preço.',
  },
  {
    title: '“Comprar agora” no card',
    text: 'Pule o carrinho e vá direto ao checkout.',
  },
  {
    title: 'Barra fixa de compra no celular',
    text: 'Preço e “Comprar agora” sempre à mão na página do produto.',
  },
];

export function MergedInV2() {
  return (
    <section aria-label="Nesta versão" className="container pt-12">
      <div className="rounded-[20px] bg-[#141310] p-6 text-[#f5f1e6] sm:p-8">
        <p className="text-[0.78rem] font-extrabold uppercase tracking-[0.18em] text-brand-400">
          Nesta v2
        </p>
        <h2 className="mt-2 text-[1.45rem] font-black leading-tight">
          O que foi mesclado agora
        </h2>
        <p className="mt-1 max-w-2xl text-sm text-white/70">
          Os padrões dos grandes marketplaces, adaptados para a BarucShopping — tudo já
          funcionando na loja.
        </p>
        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {features.map(({ title, text }) => (
            <article key={title} className="rounded-[14px] bg-white/5 p-4">
              <span className="inline-block rounded-full bg-brand-500/15 px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-brand-400">
                Novo na v2
              </span>
              <h3 className="mt-2.5 text-sm font-bold leading-snug">{title}</h3>
              <p className="mt-1 text-[0.82rem] leading-relaxed text-white/65">{text}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
