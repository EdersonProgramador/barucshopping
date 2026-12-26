import { useEffect, useState } from 'react';
import Link from '@/components/common/link';
import { ChevronRight, Heart, Package, RotateCcw, ShieldCheck, ShoppingBag, Zap } from 'lucide-react';
import { useProduct, useRelatedProducts } from '@/hooks/use-products';
import { useCartStore } from '@/stores/cart-store';
import { useUiStore } from '@/stores/ui-store';
import { useRecentlyViewedStore } from '@/stores/recently-viewed-store';
import { useIsWished, useToggleWishlist } from '@/hooks/use-wishlist';
import { toast } from '@/stores/toast-store';
import { useRouter } from '@/lib/navigation';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Price } from '@/components/ui/price';
import { RatingStars } from '@/components/ui/rating-stars';
import { QuantitySelector } from '@/components/ui/quantity-selector';
import { Skeleton } from '@/components/ui/skeleton';
import { ProductGallery } from './product-gallery';
import { ShareButton } from './share-button';
import { ReviewsSection } from './reviews-section';
import { ProductGrid } from './product-grid';
import { RecentlyViewed } from './recently-viewed';
import { ShippingEstimator } from './shipping-estimator';
import { StockAlertForm } from './stock-alert-form';
import { BoughtTogether } from './bought-together';
import { SectionHeader } from '@/features/home/section-header';
import NotFoundPage from '@/pages/not-found';
import { finalPrice, formatDeliveryRange, formatPrice } from '@/lib/utils';
import { FREE_SHIPPING_THRESHOLD } from '@/features/cart/free-shipping-bar';
import { trackAddToCart, trackProductView } from '@/lib/analytics';
import { usePageMeta } from '@/hooks/use-page-meta';

const guarantees = [
  { icon: Package, label: 'Frete e prazo calculados pelo seu CEP' },
  { icon: RotateCcw, label: 'Troca e devolução conforme a política da loja' },
  { icon: ShieldCheck, label: 'Pagamento processado pelo Mercado Pago' },
];

// Produto importado (AliExpress/CJ): o fornecedor internacional ainda não
// comprovou postagem em 24h, troca grátis nem garantia de 12 meses, então
// a página mostra só o que a loja sustenta hoje.
const importedGuarantees = [
  { icon: Package, label: 'Produto importado · envio pelo fornecedor' },
  { icon: RotateCcw, label: 'Troca e devolução conforme a política da loja' },
  { icon: ShieldCheck, label: 'Pagamento processado pelo Mercado Pago' },
];

export function ProductDetail({ slug }: { slug: string }) {
  const { data: product, isLoading, isError } = useProduct(slug);
  const { data: related } = useRelatedProducts(slug);
  const [quantity, setQuantity] = useState(1);
  const router = useRouter();

  const addItem = useCartStore((s) => s.addItem);
  const setCartOpen = useUiStore((s) => s.setCartOpen);
  const addRecentlyViewed = useRecentlyViewedStore((s) => s.add);
  const { toggle } = useToggleWishlist();
  const wished = useIsWished(product?.id ?? '');

  useEffect(() => {
    if (product) {
      addRecentlyViewed(product);
      trackProductView(product.id, product.title, finalPrice(product));
    }
  }, [product, addRecentlyViewed]);

  // SEO: título/descrição da página são do produto, não da home.
  usePageMeta(
    product?.title,
    product
      ? `${product.title} por ${formatPrice(finalPrice(product))} na Baruc Shopping. Pix, cartão e boleto. ${product.description.slice(0, 120)}`
      : undefined,
  );

  if (isError) return <NotFoundPage />;

  if (isLoading || !product) {
    return (
      <div className="container grid gap-6 py-10 lg:grid-cols-[1fr_1.1fr_0.85fr]">
        <Skeleton className="aspect-square rounded-3xl" />
        <div className="space-y-4">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-10 w-4/5" />
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-10 w-36" />
          <Skeleton className="h-32 w-full" />
        </div>
        <Skeleton className="h-96 w-full rounded-3xl" />
      </div>
    );
  }

  const outOfStock = product.stock === 0;
  const freeShipping = !outOfStock && finalPrice(product) >= FREE_SHIPPING_THRESHOLD;
  const deliveryLabel = formatDeliveryRange(product);
  const isImported = Boolean(product.aliexpressProductId || product.cjProductId);
  const productGuarantees = isImported ? importedGuarantees : guarantees;
  const installmentOptions = [1, 2, 3, 5, 10];

  function handleAddToCart() {
    if (!product || outOfStock) return;
    addItem(product, quantity);
    trackAddToCart({ id: product.id, name: product.title, priceCents: finalPrice(product), quantity });
    toast.success('Adicionado ao carrinho 🛍️', `${quantity}x ${product.title}`);
    setCartOpen(true);
  }

  /** Padrão marketplace: pula o carrinho e vai direto ao checkout. */
  function handleBuyNow() {
    if (!product || outOfStock) return;
    addItem(product, quantity);
    trackAddToCart({ id: product.id, name: product.title, priceCents: finalPrice(product), quantity });
    router.push('/checkout');
  }

  // SEO / AI search: dados estruturados do produto (Product + AggregateRating).
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.title,
    image: product.images,
    description: product.description,
    category: product.category?.name,
    ...(product.brand ? { brand: { '@type': 'Brand', name: product.brand } } : {}),
    offers: {
      '@type': 'Offer',
      url: `https://www.barucshopping.com.br/products/${product.slug}`,
      priceCurrency: 'BRL',
      price: (finalPrice(product) / 100).toFixed(2),
      availability:
        product.stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
    },
    ...(product.reviewCount > 0
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: product.rating,
            reviewCount: product.reviewCount,
          },
        }
      : {}),
  };

  return (
    <div className="container space-y-12 pb-24 pt-5 sm:pt-8 lg:pb-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      {/* Breadcrumb */}
      <nav aria-label="Trilha de navegação" className="flex items-center gap-1.5 text-[0.86rem] text-muted-foreground">
        <Link href="/" className="font-medium text-brand-600 transition-colors hover:text-brand-500 dark:text-brand-400">Início</Link>
        <ChevronRight className="h-3 w-3" aria-hidden />
        <Link href="/products" className="transition-colors hover:text-foreground">Produtos</Link>
        {product.category && (
          <>
            <ChevronRight className="h-3 w-3" aria-hidden />
            <Link
              href={`/products?category=${product.category.slug}`}
              className="transition-colors hover:text-foreground"
            >
              {product.category.name}
            </Link>
          </>
        )}
        <ChevronRight className="h-3 w-3" aria-hidden />
        <span aria-current="page" className="truncate text-foreground">{product.title}</span>
      </nav>

      {/* Grade da prévia v2: galeria / informações / caixa de compra. */}
      <div className="grid gap-6 lg:grid-cols-[1fr_1.1fr_0.85fr]">
        <ProductGallery images={product.images} title={product.title} />

        {/* Coluna de informações */}
        <div className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-soft sm:p-6">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {product.discount > 0 && (
                <span className="rounded-[7px] bg-[#e02b2b] px-2 py-1 text-[0.78rem] font-extrabold text-white">
                  −{product.discount}% OFF
                </span>
              )}
              {product.isFeatured && <Badge variant="warning">Destaque</Badge>}
              {product.sold > 20 && <Badge variant="brand">Mais vendido</Badge>}
            </div>
            <h1 className="font-display text-2xl font-extrabold leading-tight tracking-tight">
              {product.title}
            </h1>
            {product.reviewCount > 0 ? (
              <RatingStars rating={product.rating} count={product.reviewCount} />
            ) : product.sold > 0 ? (
              <p className="text-sm text-muted-foreground">{product.sold} vendidos</p>
            ) : null}
          </div>

          <Price product={product} size="lg" />

          {/* Tabela de parcelamento — valores reais, sem juros. */}
          <div className="space-y-1.5 rounded-[10px] bg-muted p-3">
            {installmentOptions.map((parts) => (
              <p key={parts} className="flex items-baseline justify-between text-sm">
                <span className="text-muted-foreground">
                  {parts}x de {formatPrice(Math.round(finalPrice(product) / parts))}
                </span>
                <span className="font-medium">sem juros</span>
              </p>
            ))}
          </div>

          {product.brand && (
            <p className="text-sm text-muted-foreground">
              Marca: <span className="font-semibold text-foreground">{product.brand}</span>
            </p>
          )}
        </div>

        {/* Caixa de compra */}
        <div className="space-y-4 rounded-2xl border border-brand-500/25 bg-card p-5 shadow-soft lg:sticky lg:top-32 lg:self-start">
          {deliveryLabel && (
            <p className="text-sm leading-relaxed">
              <span className="font-bold text-emerald-600 dark:text-emerald-400">
                {deliveryLabel}
              </span>
              {freeShipping && (
                <span className="text-muted-foreground"> · Frete grátis</span>
              )}
            </p>
          )}

          <ShippingEstimator subtotal={finalPrice(product) * quantity} />

          <p
            aria-live="polite"
            className={cn(
              'flex items-center gap-2 text-sm font-medium',
              outOfStock ? 'text-red-500' : product.stock <= 5 ? 'text-amber-500' : 'text-emerald-500'
            )}
          >
            <span className="relative flex h-2.5 w-2.5">
              <span
                className={cn(
                  'absolute inline-flex h-full w-full animate-ping rounded-full opacity-60',
                  outOfStock ? 'bg-red-500' : product.stock <= 5 ? 'bg-amber-500' : 'bg-emerald-500'
                )}
              />
              <span
                className={cn(
                  'relative inline-flex h-2.5 w-2.5 rounded-full',
                  outOfStock ? 'bg-red-500' : product.stock <= 5 ? 'bg-amber-500' : 'bg-emerald-500'
                )}
              />
            </span>
            {outOfStock
              ? 'Produto esgotado'
              : product.stock <= 5
                ? `Últimas ${product.stock} unidades!`
                : 'Em estoque'}
          </p>

          {outOfStock ? (
            <StockAlertForm productId={product.id} />
          ) : (
            <>
              <QuantitySelector
                value={quantity}
                onChange={setQuantity}
                max={Math.min(product.stock, 99)}
              />
              <Button size="lg" onClick={handleBuyNow} className="w-full">
                <Zap className="h-4 w-4" />
                Comprar agora — sem cadastro
              </Button>
              <Button
                size="lg"
                variant="outline"
                onClick={handleAddToCart}
                className="w-full border-brand-500 text-brand-600 hover:bg-brand-500/10 dark:text-brand-400"
              >
                <ShoppingBag className="h-4 w-4" />
                Adicionar ao carrinho
              </Button>
            </>
          )}

          <div className="flex items-center gap-2">
            <button
              onClick={() => toggle(product.id)}
              aria-label={wished ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
              aria-pressed={wished}
              className="flex h-12 w-12 items-center justify-center rounded-xl border border-border transition-all hover:scale-105 hover:bg-muted"
            >
              <Heart className={cn('h-5 w-5 transition-colors', wished && 'fill-red-500 text-red-500')} />
            </button>
            <ShareButton title={product.title} />
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck className="h-4 w-4 text-brand-500" aria-hidden />
              Compra protegida
            </p>
          </div>

          <div className="flex items-center gap-3 border-t border-border pt-4">
            <span className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[10px] bg-[#141310] text-xl font-black text-brand-400">
              B
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold">BarucShopping</p>
              <p className="text-xs text-muted-foreground">Loja oficial</p>
            </div>
          </div>

          <ul className="grid gap-2.5 border-t border-border pt-4">
            {productGuarantees.map(({ icon: Icon, label }) => (
              <li key={label} className="flex items-center gap-2.5 text-xs font-medium text-muted-foreground">
                <Icon className="h-4 w-4 shrink-0 text-brand-500" aria-hidden />
                {label}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Sobre este produto */}
      {product.description && (
        <section className="rounded-2xl border border-border bg-card p-5 shadow-soft sm:p-7">
          <h2 className="text-lg font-extrabold">Sobre este produto</h2>
          <p className="mt-3 max-w-4xl whitespace-pre-line leading-relaxed text-muted-foreground">{product.description}</p>
        </section>
      )}

      {related && <BoughtTogether product={product} related={related} />}

      <ReviewsSection productId={product.id} />

      {related && related.length > 0 && (
        <section>
          <SectionHeader eyebrow="Você também pode gostar" title="Produtos relacionados" />
          <ProductGrid products={related} />
        </section>
      )}

      <RecentlyViewed excludeId={product.id} />

      {/* Barra fixa de compra no mobile — preço + CTA sempre visíveis, padrão
          Shopee / Amazon / Mercado Livre. Some no desktop (CTA já está acima). */}
      {!outOfStock && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur-md lg:hidden">
          <div className="container flex items-center gap-3 py-3 [padding-bottom:max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs text-muted-foreground">{product.title}</p>
              <Price product={product} size="md" showInstallments={false} />
            </div>
            <Button size="lg" onClick={handleBuyNow} className="shrink-0">
              <Zap className="h-4 w-4" />
              Comprar agora
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
