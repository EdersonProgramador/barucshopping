import Image from '@/components/common/image';
import Link from '@/components/common/link';
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRecentlyViewedStore } from '@/stores/recently-viewed-store';
import { productService } from '@/services/product.service';
import { finalPrice, formatPrice } from '@/lib/utils';
import { SectionHeader } from '@/features/home/section-header';

export function RecentlyViewed({ excludeId }: { excludeId?: string }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const stored = useRecentlyViewedStore((s) => s.products);
  const prune = useRecentlyViewedStore((s) => s.prune);

  // O histórico fica no navegador e pode conter produto pausado depois da
  // visita. Só exibe o que continua ativo no catálogo da API (a listagem
  // pública já filtra isActive) e limpa os inativos do histórico.
  const { data: catalog } = useQuery({
    queryKey: ['products', 'active-ids'],
    queryFn: () => productService.list({ limit: 100 }),
    staleTime: 5 * 60_000,
    enabled: mounted && stored.length > 0,
  });

  const activeIds = useMemo(
    () => (catalog ? new Set(catalog.data.map((p) => p.id)) : null),
    [catalog]
  );

  useEffect(() => {
    if (activeIds) prune(activeIds);
  }, [activeIds, prune]);

  const products = stored.filter(
    (p) => p.id !== excludeId && (activeIds ? activeIds.has(p.id) : false)
  );

  if (!mounted || products.length === 0) return null;

  return (
    <section className="space-y-2">
      <SectionHeader eyebrow="Continue navegando" title="Vistos recentemente" />
      <div className="flex gap-4 overflow-x-auto pb-2">
        {products.map((product) => (
          <Link
            key={product.id}
            href={`/products/${product.slug}`}
            className="group w-40 shrink-0 space-y-2"
          >
            <div className="relative aspect-square overflow-hidden rounded-2xl bg-muted">
              {product.images[0] && (
                <Image
                  src={product.images[0]}
                  alt={product.title}
                  fill
                  sizes="160px"
                  className="object-cover transition-transform duration-300 group-hover:scale-105"
                />
              )}
            </div>
            <p className="line-clamp-2 text-xs font-medium">{product.title}</p>
            <p className="text-sm font-semibold">{formatPrice(finalPrice(product))}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}
