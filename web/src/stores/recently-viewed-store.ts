import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { CartProduct } from '@/stores/cart-store';

const MAX_ITEMS = 8;

interface RecentlyViewedState {
  products: CartProduct[];
  add: (product: CartProduct) => void;
  prune: (activeIds: Set<string>) => void;
}

export const useRecentlyViewedStore = create<RecentlyViewedState>()(
  persist(
    (set) => ({
      products: [],
      add: (product) =>
        set((state) => ({
          products: [product, ...state.products.filter((p) => p.id !== product.id)].slice(
            0,
            MAX_ITEMS
          ),
        })),
      prune: (activeIds) =>
        set((state) => {
          const kept = state.products.filter((p) => activeIds.has(p.id));
          return kept.length === state.products.length ? state : { products: kept };
        }),
    }),
    { name: 'baruc:recently-viewed' }
  )
);
