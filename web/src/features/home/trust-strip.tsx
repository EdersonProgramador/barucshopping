import { CreditCard, RotateCcw, ShieldCheck, Truck } from 'lucide-react';

/**
 * Faixa de benefícios logo abaixo do hero — padrão Amazon / Mercado Livre:
 * frete, parcelamento, troca e segurança visíveis antes de qualquer rolagem
 * longa, em vez de escondidos no rodapé.
 */
const benefits = [
  { icon: Truck, title: 'Frete grátis', text: 'em compras acima de R$ 250' },
  { icon: CreditCard, title: 'Parcele em até 10x', text: 'sem juros no cartão' },
  { icon: RotateCcw, title: 'Troca grátis', text: 'em até 30 dias' },
  { icon: ShieldCheck, title: 'Compra segura', text: 'seus dados protegidos' },
];

export function TrustStrip() {
  return (
    <section aria-label="Benefícios da loja" className="border-b border-border bg-muted/40">
      <div className="container grid grid-cols-2 gap-4 py-5 lg:grid-cols-4">
        {benefits.map(({ icon: Icon, title, text }) => (
          <div key={title} className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-500/10">
              <Icon className="h-5 w-5 text-brand-600 dark:text-brand-400" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{title}</p>
              <p className="truncate text-xs text-muted-foreground">{text}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
