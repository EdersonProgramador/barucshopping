import Image from '@/components/common/image';
import Link from '@/components/common/link';
import { motion } from 'framer-motion';
import { Heart, ShoppingBag, Truck } from 'lucide-react';
import type { Product } from '@/types';
import { cn, finalPrice, formatDeliveryRange } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Price } from '@/components/ui/price';
import { RatingStars } from '@/components/ui/rating-stars';
import { useCartStore } from '@/stores/cart-store';
import { useUiStore } from '@/stores/ui-store';
import { toast } from '@/stores/toast-store';
import { trackAddToCart } from '@/lib/analytics';
import { useIsWished, useToggleWishlist } from '@/hooks/use-wishlist';
import { FREE_SHIPPING_THRESHOLD } from '@/features/cart/free-shipping-bar';

interface ProductCardProps {
  product: Product;
  index?: number;
}

export function ProductCard({ product, index = 0 }: ProductCardProps) {
  const addItem = useCartStore((s) => s.addItem);
  const setCartOpen = useUiStore((s) => s.setCartOpen);
  const { toggle } = useToggleWishlist();
  const wished = useIsWished(product.id);
  const outOfStock = product.stock === 0;
  const freeShipping = !outOfStock && finalPrice(product) >= FREE_SHIPPING_THRESHOLD;
  // Prazo de entrega: só quando o produto tem deliveryDays informado
  // (nunca se inventa prazo — produtos sem o campo não mostram nada).
  const deliveryLabel = formatDeliveryRange(product);

  function handleAddToCart(e: React.MouseEvent) {
    e.preventDefault();
    if (outOfStock) return;
    addItem(product);
    trackAddToCart({ id: product.id, name: product.title, priceCents: finalPrice(product), quantity: 1 });
    toast.success('Adicionado ao carrinho 🛍️', product.title);
    setCartOpen(true);
  }

  return (
    <motion.article
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.4, delay: (index % 4) * 0.06, ease: [0.22, 1, 0.36, 1] }}
      className="group"
    >
      <Link href={`/products/${product.slug}`} className="block" aria-label={product.title}>
        <div className="relative aspect-[4/5] overflow-hidden rounded-2xl bg-muted">
          {product.images[0] && (
            <Image
              src={product.images[0]}
              alt={product.title}
              fill
              sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
              className={cn(
                'object-cover transition-transform duration-500 group-hover:scale-105',
                outOfStock && 'opacity-60 grayscale'
              )}
            />
          )}

          <div className="absolute left-3 top-3 flex flex-col gap-1.5">
            {product.discount > 0 && <Badge variant="gradient">-{product.discount}%</Badge>}
            {product.isFeatured && <Badge variant="warning">Destaque</Badge>}
            {outOfStock && <Badge variant="danger">Esgotado</Badge>}
            {!outOfStock && product.stock <= 5 && (
              <Badge variant="warning">Últimas unidades</Badge>
            )}
          </div>

          {/* Ações sempre visíveis no toque (mobile): no hover não existe em telas de toque. */}
          <button
            onClick={(e) => {
              e.preventDefault();
              toggle(product.id);
            }}
            aria-label={wished ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
            aria-pressed={wished}
            className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full glass shadow-soft transition-all duration-300 hover:scale-110 focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
          >
            <Heart
              className={cn('h-4 w-4 transition-colors', wished && 'fill-red-500 text-red-500')}
            />
          </button>

          {!outOfStock && (
            <button
              onClick={handleAddToCart}
              className="absolute inset-x-3 bottom-3 flex h-11 items-center justify-center gap-2 rounded-xl glass text-sm font-semibold shadow-soft transition-all duration-300 hover:bg-background focus-visible:translate-y-0 focus-visible:opacity-100 md:translate-y-2 md:opacity-0 md:group-hover:translate-y-0 md:group-hover:opacity-100"
            >
              <ShoppingBag className="h-4 w-4" /> Adicionar
            </button>
          )}
        </div>

        <div className="space-y-1.5 pt-3">
          {/* Marca (prévia v2) — quando informada; senão, a categoria. */}
          {product.brand ? (
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {product.brand}
            </p>
          ) : (
            product.category && (
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {product.category.name}
              </p>
            )
          )}
          <h3 className="line-clamp-2 text-sm font-medium leading-snug transition-colors group-hover:text-brand-600 dark:group-hover:text-brand-400">
            {product.title}
          </h3>
          {product.reviewCount > 0 ? (
            <RatingStars rating={product.rating} count={product.reviewCount} size="sm" />
          ) : (
            product.sold > 0 && (
              <p className="text-xs text-muted-foreground">{product.sold} vendidos</p>
            )
          )}
          {product.sold > 0 && product.reviewCount > 0 && (
            <p className="text-xs text-muted-foreground">{product.sold} vendidos</p>
          )}
          <Price product={product} size="md" />
          {freeShipping && (
            <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              <Truck className="h-3.5 w-3.5" aria-hidden /> Frete grátis
              {deliveryLabel && <span className="font-normal text-muted-foreground">· {deliveryLabel}</span>}
            </p>
          )}
          {!freeShipping && deliveryLabel && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Truck className="h-3.5 w-3.5" aria-hidden /> {deliveryLabel}
            </p>
          )}
        </div>
      </Link>
    </motion.article>
  );
}
