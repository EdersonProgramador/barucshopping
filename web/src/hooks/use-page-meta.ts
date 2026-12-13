import { useEffect } from 'react';

const SITE_NAME = 'Baruc Shopping';
const SITE_URL = 'https://www.barucshopping.com.br';
const DEFAULT_TITLE = `${SITE_NAME} — Perfumes, Eletrônicos, Beleza e mais | Loja Online`;
const DEFAULT_DESCRIPTION =
  'Baruc Shopping: perfumes, eletrônicos, beleza, pet, casa e treino com Pix, cartão e boleto. Frete grátis em compras acima de R$ 250. Compre online com segurança.';

function setMeta(selector: string, value: string) {
  const el = document.querySelector<HTMLMetaElement>(selector);
  if (el) el.content = value;
}

/**
 * SPA equivalent of per-page metadata: keeps <title>, description,
 * canonical and Open Graph tags in sync with the current page, so
 * Google and social shares see the product, not the home page.
 */
export function usePageMeta(title?: string, description?: string) {
  useEffect(() => {
    const fullTitle = title ? `${title} | ${SITE_NAME}` : DEFAULT_TITLE;
    const desc = description ?? DEFAULT_DESCRIPTION;
    const url = `${SITE_URL}${window.location.pathname}`;

    document.title = fullTitle;
    setMeta('meta[name="description"]', desc);
    setMeta('meta[property="og:title"]', fullTitle);
    setMeta('meta[property="og:description"]', desc);
    setMeta('meta[property="og:url"]', url);
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonical) canonical.href = url;

    return () => {
      document.title = DEFAULT_TITLE;
    };
  }, [title, description]);
}
