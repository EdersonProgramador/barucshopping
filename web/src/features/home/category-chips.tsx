import Link from '@/components/common/link';
import { useCategories } from '@/hooks/use-products';
import { DEPARTMENTS } from '@/lib/categories';

/**
 * Atalhos de categoria em pílulas logo abaixo do hero — padrão Shopee /
 * Mercado Livre: o visitante chega a um departamento em 1 toque, sem
 * precisar rolar até a grade editorial de categorias. Enquanto não há
 * categorias cadastradas, mostra os departamentos genéricos da loja
 * (a Baruc vende de tudo); quando as categorias reais chegam via API,
 * elas passam a ser exibidas.
 */
export function CategoryChips() {
  const { data: categories } = useCategories();

  const hasCategories = categories && categories.length > 0;

  return (
    <nav aria-label="Comprar por categoria" className="container pt-6">
      <ul className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <li className="shrink-0">
          <Link
            href="/products"
            className="block rounded-full border border-border bg-card px-4 py-2 text-sm font-medium transition-colors hover:border-brand-500 hover:text-brand-600 dark:hover:text-brand-400"
          >
            Todos os produtos
          </Link>
        </li>
        {hasCategories
          ? categories!.map((category) => (
              <li key={category.id} className="shrink-0">
                <Link
                  href={`/products?category=${category.slug}`}
                  className="block rounded-full border border-border bg-card px-4 py-2 text-sm font-medium transition-colors hover:border-brand-500 hover:text-brand-600 dark:hover:text-brand-400"
                >
                  {category.name}
                  {category._count ? ` (${category._count.products})` : ''}
                </Link>
              </li>
            ))
          : DEPARTMENTS.map((department) => (
              <li key={department.name} className="shrink-0">
                <Link
                  href={`/products?search=${encodeURIComponent(department.search)}`}
                  className="block rounded-full border border-border bg-card px-4 py-2 text-sm font-medium transition-colors hover:border-brand-500 hover:text-brand-600 dark:hover:text-brand-400"
                >
                  {department.name}
                </Link>
              </li>
            ))}
      </ul>
    </nav>
  );
}
