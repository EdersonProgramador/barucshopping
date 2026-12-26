import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from '@/lib/navigation';
import { Loader2, PackageSearch, SlidersHorizontal, X } from 'lucide-react';
import { useCategories, useInfiniteProducts } from '@/hooks/use-products';
import type { ProductFilters } from '@/services/product.service';
import { ProductGrid } from './product-grid';
import { CatalogFilters } from './catalog-filters';
import { trackSearch } from '@/lib/analytics';
import { ProductGridSkeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Drawer } from '@/components/ui/drawer';
import { formatPrice } from '@/lib/utils';

function parseFilters(params: URLSearchParams): ProductFilters {
  return {
    search: params.get('search') ?? undefined,
    category: params.get('category') ?? undefined,
    minPrice: params.get('minPrice') ? Number(params.get('minPrice')) : undefined,
    maxPrice: params.get('maxPrice') ? Number(params.get('maxPrice')) : undefined,
    minRating: params.get('minRating') ? Number(params.get('minRating')) : undefined,
    inStock: params.get('inStock') === 'true' || undefined,
    onSale: params.get('onSale') === 'true' || undefined,
    featured: params.get('featured') === 'true' || undefined,
    brand: params.get('brand') ?? undefined,
    size: params.get('size') ?? undefined,
    arrivesTomorrow: params.get('arrivesTomorrow') === 'true' || undefined,
    sort: (params.get('sort') as ProductFilters['sort']) ?? 'newest',
  };
}

export function Catalog() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const filters = useMemo(() => parseFilters(searchParams), [searchParams]);

  const updateFilters = useCallback(
    (partial: Partial<ProductFilters>) => {
      const next = { ...filters, ...partial };
      const params = new URLSearchParams();
      Object.entries(next).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '' && value !== false) {
          params.set(key, String(value));
        }
      });
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [filters, pathname, router]
  );

  const clearFilters = useCallback(() => {
    router.replace(pathname, { scroll: false });
  }, [pathname, router]);

  const { data, isLoading, isFetchingNextPage, hasNextPage, fetchNextPage } =
    useInfiniteProducts({ ...filters, limit: 12 });
  const { data: categories } = useCategories();

  // Chips de filtros ativos — padrão marketplace: o visitante vê o que está
  // aplicado e remove um filtro com 1 toque, sem reabrir o painel.
  const activeChips = useMemo(() => {
    const chips: { key: string; label: string; clear: Partial<ProductFilters> }[] = [];
    if (filters.search)
      chips.push({ key: 'search', label: `“${filters.search}”`, clear: { search: undefined } });
    if (filters.category) {
      const name = categories?.find((c) => c.slug === filters.category)?.name ?? filters.category;
      chips.push({ key: 'category', label: name, clear: { category: undefined } });
    }
    if (filters.minPrice != null || filters.maxPrice != null) {
      const min = filters.minPrice != null ? formatPrice(filters.minPrice) : 'R$ 0';
      const max = filters.maxPrice != null ? formatPrice(filters.maxPrice) : 'sem limite';
      chips.push({ key: 'price', label: `${min} – ${max}`, clear: { minPrice: undefined, maxPrice: undefined } });
    }
    if (filters.minRating != null)
      chips.push({ key: 'rating', label: `${filters.minRating}★ ou mais`, clear: { minRating: undefined } });
    if (filters.onSale) chips.push({ key: 'onSale', label: 'Em promoção', clear: { onSale: undefined } });
    if (filters.inStock) chips.push({ key: 'inStock', label: 'Em estoque', clear: { inStock: undefined } });
    if (filters.featured) chips.push({ key: 'featured', label: 'Destaques', clear: { featured: undefined } });
    if (filters.brand) chips.push({ key: 'brand', label: filters.brand, clear: { brand: undefined } });
    if (filters.size) chips.push({ key: 'size', label: filters.size, clear: { size: undefined } });
    if (filters.arrivesTomorrow)
      chips.push({ key: 'arrivesTomorrow', label: 'Chega amanhã', clear: { arrivesTomorrow: undefined } });
    return chips;
  }, [filters, categories]);

  // GA4: regista o termo buscado para a seleção de produtos por dados.
  useEffect(() => {
    if (filters.search) trackSearch(filters.search);
  }, [filters.search]);

  const products = useMemo(() => data?.pages.flatMap((page) => page.data) ?? [], [data]);
  const total = data?.pages[0]?.meta.total ?? 0;

  // Infinite scroll sentinel
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasNextPage) return;
    const observer = new IntersectionObserver(
      (entries) => entries[0].isIntersecting && !isFetchingNextPage && fetchNextPage(),
      { rootMargin: '400px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  return (
    <div className="container py-7 sm:py-10">
      <div className="mb-6 rounded-2xl border border-border bg-card px-5 py-5 shadow-soft sm:px-6">
        <p className="text-[0.7rem] font-extrabold uppercase tracking-[0.22em] text-brand-700 dark:text-brand-400">Catálogo BarucShopping</p><h1 className="mt-1 font-display text-2xl font-black tracking-tight sm:text-3xl">
          {filters.search ? `Resultados para “${filters.search}”` : 'Todos os produtos'}
        </h1>
        <p aria-live="polite" className="text-sm text-muted-foreground">
          {isLoading ? 'Carregando…' : `${total} produto${total === 1 ? '' : 's'} encontrado${total === 1 ? '' : 's'}`}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        <div className="hidden lg:block">
          <div className="sticky top-32">
            <CatalogFilters filters={filters} onChange={updateFilters} onClear={clearFilters} />
          </div>
        </div>

        <div className="space-y-5">
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card px-3 py-2.5 shadow-sm">
            <Button
              variant="outline"
              size="sm"
              className="lg:hidden"
              onClick={() => setMobileFiltersOpen(true)}
            >
              <SlidersHorizontal className="h-4 w-4" /> Filtros
            </Button>
            <div className="ml-auto w-52">
              <Select
                aria-label="Ordenar por"
                value={filters.sort}
                onChange={(e) => updateFilters({ sort: e.target.value as ProductFilters['sort'] })}
              >
                <option value="newest">Mais recentes</option>
                <option value="bestselling">Mais vendidos</option>
                <option value="rating">Melhor avaliados</option>
                <option value="price_asc">Menor preço</option>
                <option value="price_desc">Maior preço</option>
                <option value="discount">Maior desconto</option>
              </Select>
            </div>
          </div>

          {activeChips.length > 0 && (
            <ul aria-label="Filtros ativos" className="flex flex-wrap gap-2">
              {activeChips.map((chip) => (
                <li key={chip.key}>
                  <button
                    onClick={() => updateFilters(chip.clear)}
                    aria-label={`Remover filtro ${chip.label}`}
                    className="flex items-center gap-1.5 rounded-full bg-brand-500/10 px-3 py-1.5 text-xs font-medium text-brand-600 transition-colors hover:bg-brand-500/20 dark:text-brand-400"
                  >
                    {chip.label}
                    <X className="h-3 w-3" aria-hidden />
                  </button>
                </li>
              ))}
              <li>
                <button
                  onClick={clearFilters}
                  className="rounded-full px-3 py-1.5 text-xs font-medium text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline"
                >
                  Limpar tudo
                </button>
              </li>
            </ul>
          )}

          {isLoading ? (
            <ProductGridSkeleton count={12} />
          ) : products.length === 0 ? (
            <EmptyState
              icon={PackageSearch}
              title={
                filters.search || filters.category || filters.onSale || filters.featured || filters.minPrice != null || filters.maxPrice != null || filters.minRating != null || filters.brand || filters.size || filters.arrivesTomorrow
                  ? 'Nenhum produto encontrado'
                  : 'Novos produtos chegando'
              }
              description={
                filters.arrivesTomorrow
                  ? 'Nenhum produto com entrega para amanhã por enquanto — os produtos atuais levam de 5 a 15 dias úteis. Tente sem esse filtro.'
                  : filters.search || filters.category || filters.onSale || filters.featured || filters.minPrice != null || filters.maxPrice != null || filters.minRating != null || filters.brand || filters.size
                    ? 'Tente ajustar os filtros ou buscar por outro termo.'
                    : 'Estamos selecionando os primeiros produtos reais para a loja. Volte em breve — nada aqui é de demonstração.'
              }
              action={
                filters.search || filters.category || filters.onSale || filters.featured || filters.minPrice != null || filters.maxPrice != null || filters.minRating != null || filters.brand || filters.size || filters.arrivesTomorrow ? (
                  <Button variant="outline" onClick={clearFilters}>
                    Limpar filtros
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <ProductGrid products={products} />
              <div ref={sentinelRef} aria-hidden />
              {isFetchingNextPage && (
                <div className="flex justify-center py-6" role="status" aria-label="Carregando mais produtos">
                  <Loader2 className="h-6 w-6 animate-spin text-brand-500" />
                </div>
              )}
              {hasNextPage && !isFetchingNextPage && (
                <div className="flex justify-center pb-2">
                  <Button variant="outline" size="lg" onClick={() => fetchNextPage()}>
                    Carregar mais produtos
                  </Button>
                </div>
              )}
              {!hasNextPage && products.length >= 12 && (
                <p className="pb-2 text-center text-xs text-muted-foreground">
                  Você chegou ao fim — {total} produtos exibidos
                </p>
              )}
            </>
          )}
        </div>
      </div>

      <Drawer
        open={mobileFiltersOpen}
        onClose={() => setMobileFiltersOpen(false)}
        title="Filtros"
        side="left"
      >
        <div className="p-5">
          <CatalogFilters filters={filters} onChange={updateFilters} onClear={clearFilters} />
        </div>
      </Drawer>
    </div>
  );
}
