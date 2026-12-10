import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { PackageSearch, Search, X } from 'lucide-react';
import Image from '@/components/common/image';
import { productService } from '@/services/product.service';
import { useDebounce } from '@/hooks/use-debounce';
import { useRouter } from '@/lib/navigation';
import { finalPrice, formatPrice } from '@/lib/utils';
import { cn } from '@/lib/utils';

/**
 * Busca inline no header, padrão Shopee / Amazon / Mercado Livre:
 * campo sempre visível (não escondido atrás de ícone), com sugestões
 * de produtos enquanto digita. Enter ou "ver todos" abre o catálogo
 * com o termo — o que também alimenta o GA4 (trackSearch no catálogo).
 */
export function HeaderSearch({ className, autoFocus = false }: { className?: string; autoFocus?: boolean }) {
  const router = useRouter();
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const debounced = useDebounce(term, 300);
  const boxRef = useRef<HTMLDivElement>(null);

  const { data, isFetching } = useQuery({
    queryKey: ['header-search', debounced],
    queryFn: () => productService.list({ search: debounced, limit: 5 }),
    enabled: debounced.length >= 2,
  });

  // Fecha sugestões ao clicar fora
  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  function goToCatalog(q: string) {
    const trimmed = q.trim();
    if (!trimmed) return;
    setOpen(false);
    router.push(`/products?search=${encodeURIComponent(trimmed)}`);
  }

  function goToProduct(slug: string) {
    setOpen(false);
    router.push(`/products/${slug}`);
  }

  const showSuggestions = open && focused && debounced.length >= 2;
  const results = data?.data ?? [];

  return (
    <div ref={boxRef} className={cn('relative', className)}>
      <div className="flex h-11 items-stretch overflow-hidden rounded-[10px] bg-white ring-1 ring-white/25 transition-shadow focus-within:ring-2 focus-within:ring-brand-400">
        <div className="flex min-w-0 flex-1 items-center gap-2 px-3.5">
          <Search className="h-4 w-4 shrink-0 text-[#55534e]" aria-hidden />
          <label htmlFor="header-search" className="sr-only">
            Buscar produtos
          </label>
          <input
            id="header-search"
            autoFocus={autoFocus}
            value={term}
            onChange={(e) => {
              setTerm(e.target.value);
              setOpen(true);
            }}
            onFocus={() => {
              setFocused(true);
              setOpen(true);
            }}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') goToCatalog(term);
              if (e.key === 'Escape') setOpen(false);
            }}
            placeholder="Busque por produto, marca… pode digitar com erro, a gente entende"
            autoComplete="off"
            className="h-full min-w-0 flex-1 bg-transparent text-sm text-[#191919] outline-none placeholder:text-[#55534e]/70"
          />
          {term && (
            <button
              onClick={() => setTerm('')}
              aria-label="Limpar busca"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[#55534e] transition-colors hover:bg-black/5 hover:text-[#191919]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <button
          onClick={() => goToCatalog(term)}
          aria-label="Buscar"
          className="flex shrink-0 items-center gap-1.5 bg-brand-400 px-4 text-sm font-extrabold text-[#1c1808] transition-colors hover:bg-brand-300"
        >
          <Search className="h-4 w-4" aria-hidden />
          Buscar
        </button>
      </div>

      {showSuggestions && (
        <div
          role="listbox"
          aria-label="Sugestões de produtos"
          className="absolute inset-x-0 top-full z-50 mt-2 overflow-hidden rounded-2xl border border-border bg-card shadow-lift"
        >
          {isFetching && results.length === 0 && (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">Buscando…</p>
          )}
          {!isFetching && results.length === 0 && (
            <p className="flex items-center justify-center gap-2 px-4 py-6 text-center text-sm text-muted-foreground">
              <PackageSearch className="h-4 w-4" aria-hidden />
              Nenhum resultado para “{debounced}”
            </p>
          )}
          {results.map((product) => (
            <button
              key={product.id}
              role="option"
              aria-selected="false"
              onMouseDown={(e) => {
                // mousedown antes do blur: navega sem fechar a lista antes
                e.preventDefault();
                goToProduct(product.slug);
              }}
              className="flex w-full items-center gap-3 p-2.5 text-left transition-colors hover:bg-muted"
            >
              <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-muted">
                {product.images[0] && (
                  <Image src={product.images[0]} alt="" fill sizes="40px" className="object-cover" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{product.title}</span>
                <span className="text-xs text-muted-foreground">{product.category?.name}</span>
              </span>
              <span className="shrink-0 text-sm font-semibold">
                {formatPrice(finalPrice(product))}
              </span>
            </button>
          ))}
          {results.length > 0 && (
            <button
              onMouseDown={(e) => {
                e.preventDefault();
                goToCatalog(debounced);
              }}
              className="w-full border-t border-border p-3 text-center text-sm font-medium text-brand-600 transition-colors hover:bg-muted dark:text-brand-400"
            >
              Ver todos os resultados para “{debounced}”
            </button>
          )}
        </div>
      )}
    </div>
  );
}
