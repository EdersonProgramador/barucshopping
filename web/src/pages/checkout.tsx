import { useEffect } from 'react';
import { useRouter } from '@/lib/navigation';
import { useCartStore } from '@/stores/cart-store';
import { CheckoutFlow } from '@/features/checkout/checkout-flow';

/**
 * Checkout aberto a visitantes (prévia v2): sem AuthGuard — quem não tem
 * conta compra como visitante; quem tem conta usa o fluxo logado.
 */
export default function CheckoutPage() {
  const items = useCartStore((s) => s.items);
  const router = useRouter();

  useEffect(() => {
    if (items.length === 0) router.replace('/cart');
  }, [items.length, router]);

  return (
    <div className="container py-7 sm:py-10">
      <p className="text-[0.7rem] font-extrabold uppercase tracking-[0.22em] text-brand-700 dark:text-brand-400">Compra segura</p><h1 className="mb-6 mt-1 font-display text-3xl font-black tracking-tight">Finalizar compra</h1>
      {items.length > 0 && <CheckoutFlow />}
    </div>
  );
}
