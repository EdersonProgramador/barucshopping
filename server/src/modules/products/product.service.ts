import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { ApiError } from '../../utils/api-error';
import { paginate } from '../../utils/pagination';
import { slugify } from '../../utils/slugify';
import type { ListProductsQuery, upsertProductSchema } from './product.schema';

type UpsertProductInput = z.infer<typeof upsertProductSchema>;

const SORT_MAP: Record<ListProductsQuery['sort'], Prisma.ProductOrderByWithRelationInput> = {
  newest: { createdAt: 'desc' },
  price_asc: { price: 'asc' },
  price_desc: { price: 'desc' },
  rating: { rating: 'desc' },
  bestselling: { sold: 'desc' },
  discount: { discount: 'desc' },
};

const productInclude = {
  category: { select: { id: true, name: true, slug: true } },
} satisfies Prisma.ProductInclude;

export const productService = {
  /** Marcas e tamanhos presentes no catálogo ativo — alimenta o painel de filtros do front. */
  async filterOptions() {
    const [brands, sizes] = await Promise.all([
      prisma.product.groupBy({
        by: ['brand'],
        where: { isActive: true, brand: { not: null } },
        orderBy: { brand: 'asc' },
      }),
      prisma.product.groupBy({
        by: ['size'],
        where: { isActive: true, size: { not: null } },
        orderBy: { size: 'asc' },
      }),
    ]);
    return {
      brands: brands.map((b) => b.brand).filter((b): b is string => Boolean(b)),
      sizes: sizes.map((s) => s.size).filter((s): s is string => Boolean(s)),
    };
  },

  async list(query: ListProductsQuery, includeInactive = false) {
    // Busca tolerante (prévia v2): tenta o Postgres (unaccent + pg_trgm)
    // e cai para o ILIKE simples quando as extensões não estão disponíveis.
    let searchIds: string[] | null = null;
    let searchRank = new Map<string, number>();
    if (query.search) {
      const ids = await trigramSearchIds(query.search);
      if (ids) {
        searchIds = ids;
        ids.forEach((id, i) => searchRank.set(id, i));
      }
    }

    const where: Prisma.ProductWhereInput = {
      ...(includeInactive ? {} : { isActive: true }),
      ...(query.category ? { category: { slug: query.category } } : {}),
      ...(query.inStock ? { stock: { gt: 0 } } : {}),
      ...(query.featured ? { isFeatured: true } : {}),
      ...(query.onSale ? { discount: { gt: 0 } } : {}),
      ...(query.minRating ? { rating: { gte: query.minRating } } : {}),
      ...(query.minPrice != null || query.maxPrice != null
        ? { price: { gte: query.minPrice, lte: query.maxPrice } }
        : {}),
      ...(query.brand ? { brand: query.brand } : {}),
      ...(query.size ? { size: query.size } : {}),
      // "Chega amanhã": só produtos com prazo máximo de entrega <= 1 dia
      // útil. Produtos sem prazo informado (NULL) ficam fora — nunca se
      // inventa prazo. Hoje os produtos do Dropi levam 5 a 15 dias, então
      // o filtro pode não retornar nada até haver produto com prazo curto.
      ...(query.arrivesTomorrow ? { deliveryDaysMax: { lte: 1 } } : {}),
      ...(query.search
        ? searchIds
          ? { id: { in: searchIds } }
          : {
              // Fallback sem as extensões: ILIKE insensível a maiúsculas.
              // (Sem unaccent, "tenis" não casa "tênis" — limitação conhecida.)
              OR: [
                { title: { contains: query.search, mode: 'insensitive' } },
                { description: { contains: query.search, mode: 'insensitive' } },
              ],
            }
        : {}),
    };

    const [data, total] = await prisma.$transaction([
      prisma.product.findMany({
        where,
        include: productInclude,
        orderBy: SORT_MAP[query.sort],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.product.count({ where }),
    ]);

    // Relevância da busca: reordena a página pelo ranking de similaridade.
    const ordered =
      searchIds !== null
        ? [...data].sort(
            (a, b) => (searchRank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (searchRank.get(b.id) ?? Number.MAX_SAFE_INTEGER)
          )
        : data;

    return paginate(ordered, total, query);
  },

  async getBySlug(slug: string) {
    const product = await prisma.product.findUnique({
      where: { slug },
      include: productInclude,
    });
    if (!product || !product.isActive) throw ApiError.notFound('Produto não encontrado');
    return product;
  },

  async getById(id: string) {
    const product = await prisma.product.findUnique({ where: { id }, include: productInclude });
    if (!product) throw ApiError.notFound('Produto não encontrado');
    return product;
  },

  async related(slug: string, limit = 4) {
    const product = await prisma.product.findUnique({ where: { slug } });
    if (!product) throw ApiError.notFound('Produto não encontrado');

    return prisma.product.findMany({
      where: { categoryId: product.categoryId, isActive: true, id: { not: product.id } },
      include: productInclude,
      orderBy: { sold: 'desc' },
      take: limit,
    });
  },

  async create(input: UpsertProductInput) {
    const slug = await uniqueSlug(input.title);
    return prisma.product.create({ data: { ...input, slug }, include: productInclude });
  },

  async update(id: string, input: Partial<UpsertProductInput>) {
    const existing = await prisma.product.findUnique({ where: { id } });
    if (!existing) throw ApiError.notFound('Produto não encontrado');

    const slug =
      input.title && input.title !== existing.title ? await uniqueSlug(input.title) : undefined;

    const updated = await prisma.product.update({
      where: { id },
      data: { ...input, ...(slug ? { slug } : {}) },
      include: productInclude,
    });

    // Back-in-stock: fire pending alerts when stock crosses from 0 to positive
    if (existing.stock === 0 && updated.stock > 0) {
      await this.fireStockAlerts(updated.id, updated.title, updated.slug);
    }

    return updated;
  },

  /** Notifies everyone waiting for this product. Portfolio project: logs instead of e-mailing. */
  async fireStockAlerts(productId: string, title: string, slug: string) {
    const alerts = await prisma.stockAlert.findMany({
      where: { productId, notifiedAt: null },
    });
    if (alerts.length === 0) return;

    for (const alert of alerts) {
      console.log(`📩 Back-in-stock: "${title}" → ${alert.email} (/products/${slug})`);
      // If the subscriber is a registered user, drop an in-app notification too
      const user = await prisma.user.findUnique({ where: { email: alert.email } });
      if (user) {
        await prisma.notification.create({
          data: {
            userId: user.id,
            type: 'STOCK',
            title: 'Voltou ao estoque! 🎉',
            body: `"${title}" está disponível novamente. Corre antes que acabe.`,
            link: `/products/${slug}`,
          },
        });
      }
    }

    await prisma.stockAlert.updateMany({
      where: { productId, notifiedAt: null },
      data: { notifiedAt: new Date() },
    });
  },

  async remove(id: string) {
    await prisma.product.delete({ where: { id } });
  },

  /**
   * Simulated price history: a deterministic walk seeded by the product id,
   * always converging to the current price. Stable across calls so the chart
   * doesn't change on every refresh.
   */
  async priceHistory(id: string, days: number) {
    const product = await prisma.product.findUnique({ where: { id } });
    if (!product) throw ApiError.notFound('Produto não encontrado');

    const current = Math.round(product.price * (1 - product.discount / 100));
    const seed = [...id].reduce((acc, char) => acc + char.charCodeAt(0), 0);

    const points: { date: string; price: number }[] = [];
    for (let i = days; i >= 0; i--) {
      const wave =
        Math.sin((seed + i) * 0.35) * 0.06 +
        Math.sin((seed + i) * 0.08) * 0.1 +
        (product.discount > 0 ? 0.08 : 0.02); // pre-discount era costs a bit more
      const decay = i / days; // influence of history fades toward today
      const price = Math.round(current * (1 + Math.max(0, wave) * decay));
      const date = new Date();
      date.setDate(date.getDate() - i);
      points.push({ date: date.toISOString().slice(0, 10), price });
    }
    points[points.length - 1].price = current;

    const last90 = points.slice(-91);
    const lowest90 = Math.min(...last90.map((p) => p.price));

    return { data: points, current, lowest90, isLowest: current <= lowest90 };
  },
};

async function uniqueSlug(title: string): Promise<string> {
  const base = slugify(title);
  let candidate = base;
  let i = 1;
  while (await prisma.product.findUnique({ where: { slug: candidate }, select: { id: true } })) {
    candidate = `${base}-${++i}`;
  }
  return candidate;
}

// Busca tolerante (Postgres): `unaccent` tira os acentos ("tênis" vira
// "tenis") e o `pg_trgm` casa typos por similaridade de trigramas.
// Devolve os ids na ordem de relevância, ou null quando as extensões não
// estão disponíveis no banco — o chamador usa o ILIKE simples nesses casos.
// A disponibilidade é memorizada após a primeira tentativa para não pagar
// uma query falha em toda busca.
let trigramAvailable: boolean | null = null;

async function trigramSearchIds(term: string): Promise<string[] | null> {
  if (trigramAvailable === false) return null;
  try {
    const rows = await prisma.$queryRaw<{ id: string }[]>`
      SELECT "id"
      FROM "products"
      WHERE "isActive" = true
        AND (
          unaccent(lower("title")) ILIKE '%' || unaccent(lower(${term})) || '%'
          OR unaccent(lower("description")) ILIKE '%' || unaccent(lower(${term})) || '%'
          OR unaccent(lower("brand")) ILIKE '%' || unaccent(lower(${term})) || '%'
          OR word_similarity(unaccent(lower(${term})), unaccent(lower("title"))) > 0.4
          OR word_similarity(unaccent(lower(${term})), unaccent(lower("description"))) > 0.4
          OR word_similarity(unaccent(lower(${term})), unaccent(lower("brand"))) > 0.4
        )
      ORDER BY GREATEST(
        word_similarity(unaccent(lower(${term})), unaccent(lower("title"))),
        word_similarity(unaccent(lower(${term})), unaccent(lower("description"))),
        word_similarity(unaccent(lower(${term})), unaccent(lower("brand")))
      ) DESC
      LIMIT 500
    `;
    trigramAvailable = true;
    return rows.map((r) => r.id);
  } catch {
    trigramAvailable = false;
    return null;
  }
}
