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
  { icon: RotateCcw, title: 'Troca grátis', text: 'em até 30 dias' },
  { icon: ShieldCheck, title: 'Compra segura', text: 'seus dados protegidos' },
];

export function TrustStrip() {
  return (
    <section aria-label="Benefícios da loja" className="container pt-4">
      <div className="grid grid-cols-2 gap-4 rounded-[14px] border border-border bg-card px-4 py-5 shadow-sm lg:grid-cols-4">
        {benefits.map(({ icon: Icon, title, text }) => (
          <div key={title} className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-500/10">
              <Icon className="h-[30px] w-[30px] text-brand-600 dark:text-brand-400" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[0.92rem] font-bold">{title}</p>
              <p className="truncate text-[0.8rem] text-muted-foreground">{text}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
