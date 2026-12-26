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
import { useRouter } from '@/lib/navigation';

interface ProductCardProps {
  product: Product;
  index?: number;
  /** Mostra a barra de escassez (ofertas relâmpago) quando há vendas registradas. */
  showScarcity?: boolean;
}

/**
 * Cartão da prévia v2: superfície branca, foto 1:1, selo vermelho de
 * desconto, coração, marca em dourado, preço grande com parcela verde,
 * selo de frete + prazo e ações sempre visíveis no rodapé do card
 * (carrinho + "Comprar agora"). Avaliação e "vendidos" só aparecem
 * quando existem dados reais — nunca inventados.
 */
export function ProductCard({ product, index = 0, showScarcity = false }: ProductCardProps) {
  const router = useRouter();
  const addItem = useCartStore((s) => s.addItem);
  const setCartOpen = useUiStore((s) => s.setCartOpen);
  const { toggle } = useToggleWishlist();
  const wished = useIsWished(product.id);
  const outOfStock = product.stock === 0;
  const freeShipping = !outOfStock && finalPrice(product) >= FREE_SHIPPING_THRESHOLD;
  // Prazo de entrega: só quando o produto tem deliveryDays informado
  // (nunca se inventa prazo — produtos sem o campo não mostram nada).
  const deliveryLabel = formatDeliveryRange(product);
  // Escassez real: vendidos / (vendidos + estoque). Só com vendas registradas.
  const soldPct =
    showScarcity && product.sold > 0
      ? Math.round((product.sold / (product.sold + product.stock)) * 100)
      : 0;

  function handleAddToCart(e: React.MouseEvent) {
    e.preventDefault();
    if (outOfStock) return;
    addItem(product);
    trackAddToCart({ id: product.id, name: product.title, priceCents: finalPrice(product), quantity: 1 });
    toast.success('Adicionado ao carrinho 🛍️', product.title);
    setCartOpen(true);
  }

  function handleBuyNow(e: React.MouseEvent) {
    e.preventDefault();
    if (outOfStock) return;
    addItem(product);
    trackAddToCart({ id: product.id, name: product.title, priceCents: finalPrice(product), quantity: 1 });
    router.push('/checkout');
  }

  return (
    <motion.article
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.4, delay: (index % 4) * 0.06, ease: [0.22, 1, 0.36, 1] }}
      className="group h-full"
    >
      <Link
        href={`/products/${product.slug}`}
        className="flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm transition duration-300 hover:-translate-y-1 hover:border-brand-500/40 hover:shadow-lift"
        aria-label={product.title}
      >
        <div className="relative aspect-square overflow-hidden bg-white">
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

          <div className="absolute left-3 top-3 flex flex-col items-start gap-1.5">
            {product.discount > 0 && (
              <span className="rounded-[7px] bg-[#e02b2b] px-2 py-1 text-[0.78rem] font-extrabold text-white">
                −{product.discount}%
              </span>
            )}
            {product.isFeatured && <Badge variant="warning">Destaque</Badge>}
            {outOfStock && <Badge variant="danger">Esgotado</Badge>}
            {!outOfStock && product.stock <= 5 && (
              <Badge variant="warning">Últimas unidades</Badge>
            )}
          </div>

          <button
            onClick={(e) => {
              e.preventDefault();
              toggle(product.id);
            }}
            aria-label={wished ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
            aria-pressed={wished}
            className="absolute right-2.5 top-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-white/95 shadow-soft ring-1 ring-black/5 backdrop-blur transition hover:scale-105"
          >
            <Heart
              className={cn(
                'h-[18px] w-[18px] text-zinc-500 transition-colors',
                wished && 'fill-red-500 text-red-500'
              )}
            />
          </button>
        </div>

        <div className="flex flex-1 flex-col gap-1.5 px-3 pb-3 pt-3 sm:px-3.5 sm:pb-3.5">
          {/* Marca (prévia v2) — quando informada; senão, a categoria. */}
          {product.brand ? (
            <p className="text-[0.72rem] font-extrabold uppercase tracking-[0.07em] text-brand-700 dark:text-brand-400">
              {product.brand}
            </p>
          ) : (
            product.category && (
              <p className="text-[0.72rem] font-extrabold uppercase tracking-[0.07em] text-brand-700 dark:text-brand-400">
                {product.category.name}
              </p>
            )
          )}
          <h3 className="line-clamp-2 min-h-[2.6em] text-[0.9rem] font-semibold leading-[1.32] text-foreground/90 transition-colors group-hover:text-brand-800 dark:group-hover:text-brand-300">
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
          {freeShipping ? (
            <p className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2 py-0.5 text-[0.74rem] font-extrabold text-emerald-600 dark:text-emerald-400">
                <Truck className="h-3.5 w-3.5" aria-hidden /> Frete grátis
              </span>
              {deliveryLabel && (
                <span className="text-[0.8rem] text-muted-foreground">{deliveryLabel}</span>
              )}
            </p>
          ) : (
            deliveryLabel && (
              <p className="flex items-center gap-1.5 text-[0.8rem] text-muted-foreground">
                <Truck className="h-3.5 w-3.5" aria-hidden /> {deliveryLabel}
              </p>
            )
          )}

          {soldPct > 0 && (
            <div className="pt-1">
              <div
                className="h-1.5 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-valuenow={soldPct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`${soldPct}% vendido`}
              >
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${soldPct}%`,
                    background: 'linear-gradient(90deg, #e02b2b 0%, #f2762e 100%)',
                  }}
                />
              </div>
              <p className="mt-1 text-[0.74rem] font-bold text-[#e02b2b]">
                {soldPct}% vendido
              </p>
            </div>
          )}

          {/* Ações sempre visíveis — padrão marketplace. */}
          <div className="mt-auto flex gap-2 pt-2">
            <button
              onClick={handleAddToCart}
              disabled={outOfStock}
              aria-label="Adicionar ao carrinho"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-brand-500/60 bg-brand-50 text-brand-800 transition hover:bg-brand-100 disabled:opacity-40 dark:bg-brand-500/10 dark:text-brand-300"
            >
              <ShoppingBag className="h-5 w-5" />
            </button>
            <button
              onClick={handleBuyNow}
              disabled={outOfStock}
              className="h-11 flex-1 rounded-xl bg-brand-400 px-2 text-[0.88rem] font-extrabold text-[#1c1808] shadow-sm transition hover:bg-brand-300 disabled:opacity-40"
            >
              {outOfStock ? 'Esgotado' : 'Comprar agora'}
            </button>
          </div>
        </div>
      </Link>
    </motion.article>
  );
}
