/**
 * Google Analytics 4 (GA4) — seleção de produtos orientada por dados.
 *
 * A loja só publica produtos de dropshipping depois de escolhidos com base
 * nos dados do GA4 (termos mais buscados, produtos mais vistos). Nenhum
 * produto fictício aparece enquanto não houver seleção.
 *
 * Configuração: defina VITE_GA_MEASUREMENT_ID no Vercel (ex.: G-XXXXXXX).
 * Propriedade GA4 da BarucShopping criada em 08/12/2026: G-6Y33820K0N
 * (propriedade 568485205, conta Ederson Almeida). O .env.example já traz
 * esse ID como referência; em produção ele vem da variável do Vercel.
 * Sem o ID, NADA é carregado — nenhum script do Google, nenhum evento.
 * Nenhum outro ID está fixado no código.
 *
 * Eventos enviados (só quando o ID está configurado):
 *   - page_view (automático, a cada troca de rota)
 *   - search { search_term } — quando o visitante busca no catálogo
 *   - view_item { item_id, item_name } — quando abre a página de um produto
 *   - add_to_cart { value, currency, items } — quando adiciona ao carrinho
 *   - begin_checkout { value, currency } — quando entra no checkout
 *   - purchase { transaction_id, value, currency, items } — pedido confirmado
 *
 * O Meta Pixel (web/src/lib/meta-pixel.ts) é disparado junto, nos mesmos
 * pontos, quando VITE_META_PIXEL_ID está configurado: PageView, ViewContent,
 * AddToCart, InitiateCheckout, Purchase e Search. Os dois rastreamentos são
 * independentes — se um ID não estiver configurado, o outro segue sozinho.
 * Valores em reais (BRL); preços no código da loja estão em centavos.
 */

import {
  trackMetaAddToCart,
  trackMetaInitiateCheckout,
  trackMetaPurchase,
  trackMetaSearch,
  trackMetaViewContent,
} from './meta-pixel';

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    dataLayer?: unknown[];
  }
}

const measurementId = import.meta.env.VITE_GA_MEASUREMENT_ID as string | undefined;

export function isAnalyticsConfigured(): boolean {
  return Boolean(measurementId);
}

export function getMeasurementId(): string | undefined {
  return measurementId;
}

/** Loads gtag.js once, only when VITE_GA_MEASUREMENT_ID is set. Safe to call repeatedly. */
export function initAnalytics(): void {
  if (!measurementId || typeof document === 'undefined') return;
  if (document.querySelector('script[src*="googletagmanager.com/gtag/js"]')) return;
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
  document.head.appendChild(script);
  window.dataLayer = window.dataLayer ?? [];
  window.gtag = window.gtag ?? ((...args: unknown[]) => window.dataLayer?.push(args));
  window.gtag('js', new Date());
  window.gtag('config', measurementId);
}

export function trackEvent(name: string, params: Record<string, unknown> = {}): void {
  if (!measurementId || typeof window.gtag !== 'function') return;
  window.gtag('event', name, params);
}

export function trackPageView(path: string): void {
  trackEvent('page_view', { page_path: path });
}

export function trackSearch(term: string): void {
  if (!term.trim()) return;
  trackEvent('search', { search_term: term.trim() });
  trackMetaSearch(term);
}

export function trackProductView(productId: string, productName: string, priceCents = 0): void {
  trackEvent('view_item', { item_id: productId, item_name: productName });
  trackMetaViewContent(productId, productName, priceCents / 100);
}

export interface TrackedItem {
  id: string;
  name: string;
  priceCents: number;
  quantity: number;
}

function toGaItems(items: TrackedItem[]) {
  return items.map((i) => ({
    item_id: i.id,
    item_name: i.name,
    price: i.priceCents / 100,
    quantity: i.quantity,
  }));
}

/** AddToCart (GA4) + AddToCart (Pixel). Preço em centavos, convertido para reais. */
export function trackAddToCart(item: TrackedItem): void {
  trackEvent('add_to_cart', {
    currency: 'BRL',
    value: (item.priceCents * item.quantity) / 100,
    items: toGaItems([item]),
  });
  trackMetaAddToCart(item.id, item.name, (item.priceCents * item.quantity) / 100);
}

/** begin_checkout (GA4) + InitiateCheckout (Pixel). Valor em centavos. */
export function trackInitiateCheckout(valueCents: number, numItems: number): void {
  trackEvent('begin_checkout', { currency: 'BRL', value: valueCents / 100 });
  trackMetaInitiateCheckout(valueCents / 100, numItems);
}

/**
 * purchase (GA4) + Purchase (Pixel). Disparar só no pedido confirmado.
 * Em modo fake o evento mede pedidos confirmados no sistema, não
 * pagamentos reais; em modo real (Mercado Pago) o checkout só dispara
 * quando o pedido está PAID, então vale como conversão de venda.
 */
export function trackPurchase(orderId: string, valueCents: number, items: TrackedItem[]): void {
  trackEvent('purchase', {
    transaction_id: orderId,
    currency: 'BRL',
    value: valueCents / 100,
    items: toGaItems(items),
  });
  trackMetaPurchase(
    items.map((i) => i.id),
    valueCents / 100,
  );
}
