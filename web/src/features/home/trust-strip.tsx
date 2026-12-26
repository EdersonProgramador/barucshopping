import { CreditCard, RotateCcw, ShieldCheck, Truck } from 'lucide-react';

/**
 * Faixa de confiança da prévia v2: cartão branco com 4 benefícios
 * (frete, parcelamento, troca, segurança) e ícones dourados — padrão
 * Amazon / Mercado Livre. Valores reais da loja (frete grátis acima
 * de R$ 250, 10x sem juros, troca em 30 dias).
 */
const benefits = [
  { icon: Truck, title: 'Frete grátis', text: 'em compras acima de R$ 250' },
  { icon: CreditCard, title: 'Parcele em até 10x', text: 'sem juros no cartão' },
  { icon: RotateCcw, title: 'Troca em até 30 dias', text: 'conforme a política da loja' },
  { icon: ShieldCheck, title: 'Compra segura', text: 'seus dados protegidos' },
];

export function TrustStrip() {
  return (
    <section aria-label="Benefícios da loja" className="container pt-4">
      <div className="grid grid-cols-2 overflow-hidden rounded-2xl border border-border bg-card shadow-soft lg:grid-cols-4">
        {benefits.map(({ icon: Icon, title, text }) => (
          <div key={title} className="flex items-center gap-3 border-border px-4 py-4 odd:border-r lg:border-r lg:last:border-r-0">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 ring-1 ring-brand-500/15 dark:bg-brand-500/10">
              <Icon className="h-5 w-5 text-brand-700 dark:text-brand-400" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-[0.88rem] font-extrabold leading-tight">{title}</p>
              <p className="mt-0.5 text-[0.76rem] leading-snug text-muted-foreground">{text}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
