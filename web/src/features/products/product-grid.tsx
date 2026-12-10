import { cn } from '@/lib/utils';
import type { Product } from '@/types';
import { ProductCard } from './product-card';

interface ProductGridProps {
  products: Product[];
  /** Colunas no desktop: 3 no catálogo (prévia v2), 4 nas ofertas relâmpago. */
  cols?: 3 | 4;
  /** Mostra a barra de escassez nos cards com vendas registradas. */
  showScarcity?: boolean;
}

export function ProductGrid({ products, cols = 3, showScarcity = false }: ProductGridProps) {
  return (
    <div
      className={cn(
        'grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3',
        cols === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
      )}
    >
      {products.map((product, index) => (
        <ProductCard key={product.id} product={product} index={index} showScarcity={showScarcity} />
      ))}
    </div>
  );
}
