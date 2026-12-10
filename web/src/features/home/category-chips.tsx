import Link from '@/components/common/link';
import Image from '@/components/common/image';
import { useCategories } from '@/hooks/use-products';
import { DEPARTMENTS } from '@/lib/categories';
import { LayoutGrid } from 'lucide-react';

/**
 * Atalhos de categoria em círculos — padrão da prévia v2: foto do
 * departamento em anel de 76px, com o nome abaixo. Categorias reais da
 * API (só as que têm produtos); sem foto, o círculo mostra a inicial
 * em dourado. Sem categorias cadastradas, mostra os departamentos
 * genéricos da loja (a Baruc vende de tudo).
 */
function initials(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean);
  return parts
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
}

export function CategoryChips() {
  const { data: categories } = useCategories();

  const withProducts = (categories ?? []).filter((c) => (c._count?.products ?? 0) > 0);
  const hasCategories = withProducts.length > 0;

  return (
    <nav aria-label="Comprar por categoria" className="container pt-6">
      <ul className="flex gap-4 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <li className="shrink-0">
          <Link href="/products" className="group flex w-20 flex-col items-center gap-2">
            <span className="flex h-[76px] w-[76px] items-center justify-center rounded-full border-2 border-border bg-brand-500/10 text-brand-700 transition-colors group-hover:border-brand-500 dark:text-brand-400">
              <LayoutGrid className="h-7 w-7" aria-hidden />
            </span>
            <span className="text-center text-xs font-medium leading-tight">Todos</span>
          </Link>
        </li>
        {hasCategories
          ? withProducts.map((category) => (
              <li key={category.id} className="shrink-0">
                <Link
                  href={`/products?category=${category.slug}`}
                  className="group flex w-20 flex-col items-center gap-2"
                >
                  <span className="relative h-[76px] w-[76px] overflow-hidden rounded-full border-2 border-border transition-colors group-hover:border-brand-500">
                    {category.image ? (
                      <Image
                        src={category.image}
                        alt=""
                        fill
                        sizes="76px"
                        className="object-cover"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center bg-brand-500/10 text-xl font-black text-brand-700 dark:text-brand-400">
                        {initials(category.name)}
                      </span>
                    )}
                  </span>
                  <span className="text-center text-xs font-medium leading-tight">
                    {category.name}
                  </span>
                </Link>
              </li>
            ))
          : DEPARTMENTS.map((department) => (
              <li key={department.name} className="shrink-0">
                <Link
                  href={`/products?search=${encodeURIComponent(department.search)}`}
                  className="group flex w-20 flex-col items-center gap-2"
                >
                  <span className="flex h-[76px] w-[76px] items-center justify-center rounded-full border-2 border-border bg-brand-500/10 text-xl font-black text-brand-700 transition-colors group-hover:border-brand-500 dark:text-brand-400">
                    {initials(department.name)}
                  </span>
                  <span className="text-center text-xs font-medium leading-tight">
                    {department.name}
                  </span>
                </Link>
              </li>
            ))}
      </ul>
    </nav>
  );
}
