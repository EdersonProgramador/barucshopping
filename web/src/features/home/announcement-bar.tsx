import { ArrowRight } from 'lucide-react';
import Link from '@/components/common/link';

export function AnnouncementBar() {
  return (
    <div className="bg-brand-500 text-[#1c1808]">
      <Link
        href="/products"
        className="container flex h-9 items-center justify-center gap-2 text-[11px] font-semibold uppercase tracking-widest transition-opacity hover:opacity-80"
      >
        Frete grátis em compras acima de R$ 250 · 10% OFF na primeira compra com o cupom
        BEMVINDO10
        <ArrowRight className="h-3 w-3" aria-hidden />
      </Link>
    </div>
  );
}
