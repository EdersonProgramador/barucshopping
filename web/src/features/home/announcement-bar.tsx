import { ArrowRight } from 'lucide-react';
import Link from '@/components/common/link';

export function AnnouncementBar() {
  return (
    <div className="border-b border-brand-500/30 bg-[#0f0e0c] text-brand-200">
      <Link
        href="/products"
        className="container flex min-h-9 items-center justify-center gap-2 py-1.5 text-center text-[11px] font-bold uppercase tracking-[0.14em] transition-opacity hover:opacity-80 sm:text-xs"
      >
        Frete grátis em compras acima de R$ 250 · Pix, cartão e boleto
        <ArrowRight className="h-3 w-3" aria-hidden />
      </Link>
    </div>
  );
}
