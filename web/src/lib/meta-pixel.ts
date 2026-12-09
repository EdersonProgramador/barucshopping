/**
 * Meta Pixel — BarucShopping.
 *
 * Carrega o código base do Pixel (fbevents.js) SOMENTE quando
 * VITE_META_PIXEL_ID está configurado (ex.: 123456789012345).
 * Sem o ID, NADA é carregado — nenhum script da Meta, nenhum evento.
 *
 * O Pixel ID ainda NÃO existe: ele precisa ser criado no Events Manager,
 * dentro do portfólio "Ederson Ecommerce" (ver
 * workspace/goals/sair-do-vermelho-e-come-ar-a-investir/files/tracking-pixel-meta-google-tags.md).
 * Depois de criado, basta definir VITE_META_PIXEL_ID na Vercel (Production)
 * e fazer um novo deploy do front — nenhum código precisa mudar.
 *
 * Eventos padrão enviados (só quando o ID está configurado):
 *   - PageView (automático, na inicialização)
 *   - ViewContent { content_ids, content_name, value, currency }
 *   - AddToCart { content_ids, content_name, value, currency }
 *   - InitiateCheckout { value, currency, num_items }
 *   - Purchase { value, currency, content_ids }
 *   - Search { search_string }
 *
 * Todos os eventos passam por `trackMetaEvent`, que enfileira com segurança
 * caso o script ainda não tenha carregado (o fbq padrão já faz isso).
 * Valores sempre em BRL (reais, não centavos); a conversão centavos -> reais
 * acontece em analytics.ts, que centraliza os eventos da loja.
 */

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
    _fbq?: (...args: unknown[]) => void;
  }
}

const pixelId = import.meta.env.VITE_META_PIXEL_ID as string | undefined;

export function isMetaPixelConfigured(): boolean {
  return Boolean(pixelId);
}

export function getMetaPixelId(): string | undefined {
  return pixelId;
}

/** Loads the Meta Pixel base code once, only when VITE_META_PIXEL_ID is set. Safe to call repeatedly. */
export function initMetaPixel(): void {
  if (!pixelId || typeof document === 'undefined') return;
  if (document.querySelector('script[src*="connect.facebook.net/en_US/fbevents.js"]')) return;
  // Meta Pixel base code (versão oficial, sem alterações).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fbqInit = `(function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)})(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');`;
  const inline = document.createElement('script');
  inline.text = fbqInit;
  document.head.appendChild(inline);
  window.fbq?.('init', pixelId);
  window.fbq?.('track', 'PageView');
}

/** Sends a standard Pixel event. No-op when the Pixel is not configured. */
export function trackMetaEvent(name: string, params: Record<string, unknown> = {}): void {
  if (!pixelId || typeof window.fbq !== 'function') return;
  window.fbq('track', name, params);
}

export function trackMetaViewContent(contentId: string, contentName: string, valueBrl: number): void {
  trackMetaEvent('ViewContent', {
    content_ids: [contentId],
    content_type: 'product',
    content_name: contentName,
    value: valueBrl,
    currency: 'BRL',
  });
}

export function trackMetaAddToCart(contentId: string, contentName: string, valueBrl: number): void {
  trackMetaEvent('AddToCart', {
    content_ids: [contentId],
    content_type: 'product',
    content_name: contentName,
    value: valueBrl,
    currency: 'BRL',
  });
}

export function trackMetaInitiateCheckout(valueBrl: number, numItems: number): void {
  trackMetaEvent('InitiateCheckout', {
    value: valueBrl,
    currency: 'BRL',
    num_items: numItems,
  });
}

export function trackMetaPurchase(contentIds: string[], valueBrl: number): void {
  trackMetaEvent('Purchase', {
    content_ids: contentIds,
    content_type: 'product',
    value: valueBrl,
    currency: 'BRL',
  });
}

export function trackMetaSearch(searchString: string): void {
  if (!searchString.trim()) return;
  trackMetaEvent('Search', { search_string: searchString.trim() });
}
