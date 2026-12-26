import { Router } from 'express';
import { prisma } from '../../lib/prisma';

/**
 * SEO / Google: sitemap.xml e feed de produtos do Google Merchant Center
 * (listagens gratuitas do Google Shopping). Servidos pela API e expostos
 * no domínio da loja via rewrites do front (/sitemap.xml, /feed/google.xml).
 * Só produtos ativos entram — o que não está à venda não é anunciado.
 */
export const seoRoutes = Router();

const SITE = 'https://www.barucshopping.com.br';

function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function finalPriceCents(price: number, discount: number): number {
  return Math.round(price * (1 - discount / 100));
}

function brl(cents: number): string {
  return `${(cents / 100).toFixed(2)} BRL`;
}

async function activeProducts() {
  return prisma.product.findMany({
    where: { isActive: true },
    orderBy: { updatedAt: 'desc' },
    include: { category: { select: { name: true } } },
  });
}

seoRoutes.get('/sitemap.xml', async (_req, res, next) => {
  try {
    const products = await activeProducts();
    const staticPages = ['/', '/products', '/sobre', '/trocas-e-devolucoes', '/privacidade', '/termos'];
    const urls = [
      ...staticPages.map(
        (path) => `  <url><loc>${SITE}${path}</loc><changefreq>weekly</changefreq></url>`,
      ),
      ...products.map(
        (p) =>
          `  <url><loc>${SITE}/products/${esc(p.slug)}</loc>` +
          `<lastmod>${p.updatedAt.toISOString().slice(0, 10)}</lastmod>` +
          `<changefreq>weekly</changefreq></url>`,
      ),
    ];
    const xml =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
    res.set('Content-Type', 'application/xml; charset=utf-8');
    res.set('Cache-Control', 'public, max-age=0, must-revalidate');
    res.send(xml);
  } catch (err) {
    next(err);
  }
});

seoRoutes.get('/google-feed.xml', async (_req, res, next) => {
  try {
    const products = await activeProducts();
    const items = products
      .filter((p) => p.images.length > 0)
      .map((p) => {
        const final = finalPriceCents(p.price, p.discount);
        const lines = [
          `    <item>`,
          // g:id tem limite de 50 caracteres no Google — slug estoura;
          // o id interno (cuid) é curto e estável.
          `      <g:id>${esc(p.id)}</g:id>`,
          `      <g:title>${esc(p.title.slice(0, 150))}</g:title>`,
          `      <g:description>${esc(p.description.slice(0, 5000))}</g:description>`,
          `      <g:link>${SITE}/products/${esc(p.slug)}</g:link>`,
          `      <g:image_link>${esc(p.images[0])}</g:image_link>`,
          ...p.images
            .slice(1, 11)
            .map((img) => `      <g:additional_image_link>${esc(img)}</g:additional_image_link>`),
          `      <g:availability>${p.stock > 0 ? 'in_stock' : 'out_of_stock'}</g:availability>`,
          `      <g:price>${brl(p.price)}</g:price>`,
          ...(p.discount > 0 ? [`      <g:sale_price>${brl(final)}</g:sale_price>`] : []),
          `      <g:condition>new</g:condition>`,
          ...(p.brand
            ? [`      <g:brand>${esc(p.brand)}</g:brand>`]
            : [`      <g:identifier_exists>no</g:identifier_exists>`]),
          `      <g:product_type>${esc(p.category.name)}</g:product_type>`,
          `    </item>`,
        ];
        return lines.join('\n');
      });
    const xml =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">\n` +
      `  <channel>\n` +
      `    <title>Baruc Shopping</title>\n` +
      `    <link>${SITE}</link>\n` +
      `    <description>Baruc Shopping — sua loja online</description>\n` +
      `${items.join('\n')}\n` +
      `  </channel>\n</rss>\n`;
    res.set('Content-Type', 'application/xml; charset=utf-8');
    res.set('Cache-Control', 'public, max-age=0, must-revalidate');
    res.send(xml);
  } catch (err) {
    next(err);
  }
});
