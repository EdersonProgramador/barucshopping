import { useEffect, useState } from 'react';
import { Zap } from 'lucide-react';
import { useProducts } from '@/hooks/use-products';
import { ProductGrid } from '@/features/products/product-grid';
import { ProductGridSkeleton } from '@/components/ui/skeleton';

/** Contagem regressiva ao vivo até 23:59:59 do dia (horário local). */
function useCountdownToMidnight(): [string, string, string] {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  const diff = Math.max(0, end.getTime() - now.getTime());
  const pad = (n: number) => String(n).padStart(2, '0');
  return [
    pad(Math.floor(diff / 3_600_000)),
    pad(Math.floor((diff % 3_600_000) / 60_000)),
    pad(Math.floor((diff % 60_000) / 1000)),
  ];
}

/**
 * Ofertas Relâmpago — prévia v2: cabeçalho em gradiente vermelho com
 * contagem regressiva ao vivo e grade de produtos em promoção, com
 * barra de escassez (só quando o produto já tem vendas registradas).
 * Some sozinha quando não há nenhum produto em promoção.
 */
export function FlashDeals() {
  const { data, isLoading, isError } = useProducts({ limit: 8, onSale: true });
  const [hours, minutes, seconds] = useCountdownToMidnight();

  if (isError || (data && data.data.length === 0)) return null;

  return (
    <section className="container pt-6" aria-label="Ofertas relâmpago">
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
        <div
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-white"
          style={{ background: 'linear-gradient(90deg, #171410 0%, #6d1d16 58%, #b42318 100%)' }}
        >
          <h2 className="flex items-center gap-2 text-[1.3rem] font-black leading-none">
            <Zap className="h-5 w-5" aria-hidden />
            Ofertas Relâmpago
          </h2>
          <p className="flex items-center gap-2 text-sm font-semibold">
            Termina em
            <span className="flex items-center gap-1 font-mono text-sm font-extrabold tabular-nums text-[#8c1d1d]">
              <span className="rounded-md bg-white px-2 py-1">{hours}</span>:
              <span className="rounded-md bg-white px-2 py-1">{minutes}</span>:
              <span className="rounded-md bg-white px-2 py-1">{seconds}</span>
            </span>
          </p>
        </div>
        <div className="p-3 sm:p-4">
          {isLoading ? (
            <ProductGridSkeleton count={4} />
          ) : (
            <ProductGrid products={data!.data} cols={4} showScarcity />
          )}
        </div>
      </div>
    </section>
  );
}
