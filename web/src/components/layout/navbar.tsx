import { useState } from 'react';
import { motion, useMotionValueEvent, useScroll } from 'framer-motion';
import Link from '@/components/common/link';
import { usePathname, useSearchParams } from '@/lib/navigation';
import {
  Heart,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  ShoppingBag,
  User as UserIcon,
} from 'lucide-react';
import { cn, getInitials } from '@/lib/utils';
import { useAuth } from '@/hooks/use-auth';
import { useCartStore, selectCartCount } from '@/stores/cart-store';
import { useUiStore } from '@/stores/ui-store';
import { useCategories } from '@/hooks/use-products';
import { ThemeToggle } from './theme-toggle';
import { NotificationBell } from './notification-bell';
import { HeaderSearch } from './header-search';
import { Logo } from './logo';
import { Dropdown, DropdownItem } from '@/components/ui/dropdown';
import { Drawer } from '@/components/ui/drawer';
import { useRouter } from '@/lib/navigation';

/**
 * Cabeçalho: preto (#141310), busca central com botão
 * dourado e segunda linha de navegação por departamento (catnav) com
 * rolagem horizontal — padrão Shopee / Amazon / Mercado Livre.
 * Categorias vêm da API (só as que têm produtos). O link de ofertas
 * só volta quando houver produtos em promoção de verdade.
 */
export function Navbar() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, isAdmin, logout } = useAuth();
  const cartCount = useCartStore(selectCartCount);
  const { setCartOpen, mobileMenuOpen, setMobileMenuOpen } = useUiStore();
  const { data: categories } = useCategories();

  // Hide when scrolling down, reappear on the first scroll up
  const [hidden, setHidden] = useState(false);
  const { scrollY } = useScroll();
  useMotionValueEvent(scrollY, 'change', (latest) => {
    const previous = scrollY.getPrevious() ?? 0;
    setHidden(latest > previous && latest > 160);
  });

  const activeCategory = searchParams.get('category');
  const onSale = searchParams.get('onSale') === 'true';
  const onCatalog = pathname === '/products';
  const visibleCategories = (categories ?? []).filter((c) => (c._count?.products ?? 0) > 0);

  const catLink = (active: boolean) =>
    cn(
      'shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-semibold text-white/75 transition-colors hover:bg-white/10 hover:text-white',
      active && 'bg-brand-400 text-[#1c1808] hover:bg-brand-300 hover:text-[#1c1808]'
    );

  return (
    <motion.header
      animate={{ y: hidden ? '-100%' : 0 }}
      transition={{ duration: 0.3, ease: 'easeInOut' }}
      className="sticky top-0 z-50 border-b border-brand-500/25 bg-[#12110f]/[0.98] text-[#f5f1e6] shadow-lift backdrop-blur"
    >
      <div className="container flex h-[68px] items-center justify-between gap-3 sm:gap-5">
        <Logo />

        {/* Busca sempre visível no desktop — padrão marketplace. */}
        <HeaderSearch className="hidden min-w-0 flex-1 md:block md:max-w-md lg:max-w-xl" />

        <div className="flex shrink-0 items-center gap-1">
          <ThemeToggle className="hover:bg-white/10" />

          <NotificationBell className="hover:bg-white/10" />

          <Link
            href="/account/wishlist"
            aria-label="Favoritos"
            className="hidden h-10 w-10 items-center justify-center rounded-xl transition-colors hover:bg-white/10 sm:flex"
          >
            <Heart className="h-5 w-5" />
          </Link>

          <button
            onClick={() => setCartOpen(true)}
            aria-label={`Carrinho com ${cartCount} itens`}
            className="relative flex h-10 w-10 items-center justify-center rounded-xl transition-colors hover:bg-white/10"
          >
            <ShoppingBag className="h-5 w-5" />
            {cartCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#e02b2b] px-1 text-[10px] font-bold text-white">
                {cartCount > 9 ? '9+' : cartCount}
              </span>
            )}
          </button>

          {user ? (
            <Dropdown
              trigger={
                <span className="ml-1 flex h-9 w-9 items-center justify-center rounded-full gradient-brand text-xs font-bold text-navy-950 ring-2 ring-white/20">
                  {getInitials(user.name)}
                </span>
              }
            >
              <div className="border-b border-border px-3 py-2.5">
                <p className="truncate text-sm font-semibold">{user.name}</p>
                <p className="truncate text-xs text-muted-foreground">{user.email}</p>
              </div>
              <div className="pt-1.5">
                <DropdownItem onClick={() => router.push('/account')}>
                  <UserIcon className="h-4 w-4" /> Minha conta
                </DropdownItem>
                <DropdownItem onClick={() => router.push('/account/orders')}>
                  <Package className="h-4 w-4" /> Meus pedidos
                </DropdownItem>
                <DropdownItem onClick={() => router.push('/account/wishlist')}>
                  <Heart className="h-4 w-4" /> Favoritos
                </DropdownItem>
                {isAdmin && (
                  <DropdownItem onClick={() => router.push('/admin')}>
                    <LayoutDashboard className="h-4 w-4" /> Painel admin
                  </DropdownItem>
                )}
                <DropdownItem onClick={logout} className="text-red-600 hover:bg-red-500/10 dark:text-red-400">
                  <LogOut className="h-4 w-4" /> Sair
                </DropdownItem>
              </div>
            </Dropdown>
          ) : (
            <Link
              href="/login"
              className="ml-1 hidden h-10 items-center rounded-xl gradient-brand px-4 text-sm font-medium text-navy-950 shadow-soft transition-all hover:shadow-glow sm:flex"
            >
              Entrar
            </Link>
          )}

          <button
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Abrir menu"
            className="flex h-10 w-10 items-center justify-center rounded-xl transition-colors hover:bg-white/10 md:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Busca em largura total no mobile — nos marketplaces ela nunca fica escondida no menu. */}
      <div className="container pb-3 md:hidden">
        <HeaderSearch className="w-full" />
      </div>

      {/* Catnav — departamentos da loja + ofertas (rolagem horizontal). */}
      <nav aria-label="Departamentos" className="border-t border-white/[0.07] bg-black/20">
        <div className="container flex items-center gap-1 overflow-x-auto py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <Link
            href="/products"
            className={catLink(onCatalog && !activeCategory && !onSale)}
          >
            Todas
          </Link>
          {visibleCategories.map((category) => (
            <Link
              key={category.id}
              href={`/products?category=${category.slug}`}
              className={catLink(onCatalog && activeCategory === category.slug)}
            >
              {category.name}
            </Link>
          ))}
        </div>
      </nav>

      <Drawer
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        title="Menu"
        side="left"
      >
        <nav aria-label="Menu móvel" className="flex flex-col gap-1 p-4">
          <Link
            href="/"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-xl px-4 py-3 text-sm font-medium transition-colors hover:bg-muted"
          >
            Início
          </Link>
          <Link
            href="/products"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-xl px-4 py-3 text-sm font-medium transition-colors hover:bg-muted"
          >
            Produtos
          </Link>
          {!user && (
            <Link
              href="/login"
              onClick={() => setMobileMenuOpen(false)}
              className="mt-2 rounded-xl gradient-brand px-4 py-3 text-center text-sm font-medium text-navy-950"
            >
              Entrar
            </Link>
          )}
        </nav>
      </Drawer>
    </motion.header>
  );
}
