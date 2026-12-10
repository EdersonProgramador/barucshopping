import { Search, SlidersHorizontal, Truck, UserRound } from 'lucide-react';

/**
 * "Novidades desta versão" — prévia v2: 4 cartões brancos com o que
 * mudou na loja. Só recursos reais já em produção (checkout de
 * visitante, busca tolerante, filtros e frete/prazo no card).
 */
const items = [
  {
    icon: UserRound,
    title: 'Checkout sem login',
    text: 'Compre sem criar conta: seus dados servem só para entregar e acompanhar o pedido.',
  },
  {
    icon: Search,
    title: 'Busca que entende você',
    text: 'Pode digitar com erro: a busca tolerante encontra o produto mesmo assim.',
  },
  {
    icon: SlidersHorizontal,
    title: 'Filtros por marca e tamanho',
    text: 'Refine por marca, tamanho, preço e entrega sem sair da lista.',
  },
  {
    icon: Truck,
    title: 'Frete + prazo no card',
    text: 'Frete grátis e prazo de entrega visíveis antes mesmo de abrir o produto.',
  },
];

export function NewStrip() {
  return (
    <section aria-label="Novidades desta versão" className="container pt-6">
      <h2 className="text-[1.45rem] font-black leading-tight">Novidades desta versão</h2>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {items.map(({ icon: Icon, title, text }) => (
          <article
            key={title}
            className="rounded-[14px] border border-border bg-card p-4 shadow-sm"
          >
            <span className="flex items-center gap-2 text-[0.72rem] font-extrabold uppercase tracking-[0.08em] text-emerald-600 dark:text-emerald-400">
              <Icon className="h-4 w-4" aria-hidden />
              Novo
            </span>
            <h3 className="mt-2 text-[0.95rem] font-bold leading-snug">{title}</h3>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{text}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
