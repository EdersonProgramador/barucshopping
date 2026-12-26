import crypto from 'node:crypto';
import { prisma } from '../../lib/prisma';
import { ApiError } from '../../utils/api-error';
import { env } from '../../config/env';
import { refreshAccessToken } from './aliexpress.auth';

/**
 * AliExpress Open Platform — Dropshipping API client.
 *
 * Docs / portals:
 *   DS Center (accept the Dropshipping Program agreement): https://ds.aliexpress.com
 *   Open Platform (create the app, category "Dropshipping"): https://openservice.aliexpress.com
 *
 * Auth model (Open Platform):
 *   - Every request carries `app_key`, a Unix `timestamp` (ms) and a `sign`.
 *   - `sign` = MD5(app_secret + sorted(key+value pairs) + app_secret), uppercase hex.
 *     Only the business parameters + the fixed system parameters take part in
 *     the signature; `sign` itself is excluded.
 *   - Order-scoped calls also carry `session` = the dropshipper access token.
 *     The session comes from the stored OAuth token (AliExpressAuth, id
 *     "default", written by the callback in aliexpress.auth.ts) — refreshed
 *     automatically when expired — with ALIEXPRESS_ACCESS_TOKEN (env) as a
 *     manual fallback. The token endpoint's winning signature variant is
 *     logged in Vercel as "[aliexpress/auth] token ... via <variant>".
 *
 * Method names used here are the Dropshipping (ds.*) surface. Verify the exact
 * method name / parameter list in the Open Platform API test tool before the
 * first live call — AliExpress renames or versions methods without notice.
 *
 * SECURITY: credentials come only from environment variables. They are never
 * logged, never returned in API responses and never stored in the database.
 */

const GATEWAY = 'https://api-sg.aliexpress.com/sync';

export interface AliExpressProductSku {
  skuId: string;
  skuAttr?: string;
  priceCents: number; // price in cents of the store currency (BRL when target=BR)
  stock: number;
}

export interface AliExpressProduct {
  productId: string;
  title: string;
  description?: string;
  images: string[];
  priceCents: number; // lowest SKU price, cents
  stock: number;
  storeId: string;
  storeName: string;
  /** 0-100, e.g. 98.5 */
  positiveFeedbackRate?: number;
  /** Full years the store has been on AliExpress. */
  storeAgeYears?: number;
  /** Lifetime orders for this product/store, when reported. */
  ordersCount?: number;
  shipsFrom?: string;
  /** AliExpress Choice badge. */
  isChoice?: boolean;
  skus: AliExpressProductSku[];
}

export interface AliExpressLogisticsOption {
  serviceName: string;
  /** Delivery estimate in days. */
  deliveryDaysMin: number;
  deliveryDaysMax: number;
  /** Freight in cents (0 = free). */
  freightCents: number;
  /** Cache payload version (set only on quotes stored by the current parser). */
  quoteVersion?: number;
  /**
   * Whether the logistics option provides tracking. freight.query does not
   * report tracking, so this is undefined (unknown) — never assume tracked.
   */
  trackingAvailable?: boolean;
}

export interface AliExpressOrderLine {
  productId: string;
  skuId: string;
  quantity: number;
}

export interface AliExpressCreateOrderInput {
  outOrderId: string; // our local order code, used to correlate back
  lines: AliExpressOrderLine[];
  shipTo: {
    name: string;
    country: string;
    state: string;
    city: string;
    address: string;
    zip: string;
    phone: string;
  };
  logisticsServiceName?: string;
}

export interface AliExpressOrderResult {
  aliexpressOrderId: string;
  status: string;
  trackingNumber?: string;
  carrier?: string;
}

export interface AliExpressCategoryNode {
  id: string;
  name: string;
  level: number;
  isLeaf: boolean;
  children: AliExpressCategoryNode[];
}

export interface AliExpressSearchProduct {
  id: string;
  title: string;
  price?: string;
  image?: string;
  orders?: string;
  rating?: string;
  /** Numeric AliExpress category id from the search payload. */
  categoryId?: string;
  /** Category name in Portuguese, resolved from the category tree (fallback: aliexpress.ds.category.get). */
  categoryName?: string | null;
  /** Brand/store name when the search payload carries one (tolerant keys). */
  brand?: string;
  storeName?: string;
}

/**
 * How the admin catalogue page lists products:
 * - 'selection': the standard text.search list (selection_search_product)
 * - 'recommend': the recommend_search_product list the same payload carries
 *   (the DS Center "Recommend for You" feed), falling back to selection
 * - 'orders': selection list re-sorted by orders within the page (the API
 *   sortBy values are not verified live, so no invented enum is sent)
 */
export type AliExpressSearchMode = 'selection' | 'recommend' | 'orders';

export interface AliExpressSearchResult {
  products: AliExpressSearchProduct[] | null;
  totalCount: number | null;
  raw: unknown;
}

// --- Category name/tree caches (process-lifetime; a miss just re-calls) ---
const categoryNameCache = new Map<string, string | null>();
let categoryTreeCache: AliExpressCategoryNode[] | null = null;
let categoryTreeFailed = false;

function pickString(obj: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === 'string' && value.trim()) return value;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return undefined;
}

/** Parses one raw tree node (level/name/id/isleaf/children) recursively. */
function parseCategoryNode(node: unknown): AliExpressCategoryNode | null {
  const rec = asRecord(node);
  if (!rec) return null;
  const id = pickString(rec, ['id', 'category_id']);
  const name = pickString(rec, ['name', 'category_name']);
  if (!id || !name) return null;
  const childrenRaw = rec.children;
  const children = Array.isArray(childrenRaw)
    ? childrenRaw.map(parseCategoryNode).filter((n): n is AliExpressCategoryNode => n !== null)
    : [];
  return {
    id,
    name,
    level: typeof rec.level === 'number' ? rec.level : 0,
    isLeaf: rec.isleaf === true || children.length === 0,
    children,
  };
}

/** Finds a category name by id anywhere in the tree (levels 1–4). */
function findCategoryNameInTree(nodes: AliExpressCategoryNode[], id: string): string | null {
  for (const node of nodes) {
    if (node.id === id) return node.name;
    if (node.children.length > 0) {
      const found = findCategoryNameInTree(node.children, id);
      if (found) return found;
    }
  }
  return null;
}

/**
 * Thrown when aliexpress.ds.freight.query answers code 508
 * (DELIVERY_RATE_LIMIT_FOR_SINGLE_PRODUCT): the platform rate-limits
 * freight queries per product. This is NOT "no delivery to Brazil" — the
 * quote exists, it just cannot be re-asked right now. Callers warn
 * accordingly instead of reporting missing freight.
 */
export class AliExpressFreightRateLimitError extends Error {
  constructor(productId: string) {
    super(
      `Limite de cotações de frete atingido para o produto ${productId} (DELIVERY_RATE_LIMIT_FOR_SINGLE_PRODUCT)`,
    );
    this.name = 'AliExpressFreightRateLimitError';
  }
}

/** How long a cached freight quote stays fresh (see AliExpressFreightQuote). */
const FREIGHT_QUOTE_TTL_MS = 6 * 60 * 60 * 1000;

/** Validates a cached options payload read back from the database. */
function parseCachedFreightOptions(value: unknown): AliExpressLogisticsOption[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const options: AliExpressLogisticsOption[] = [];
  for (const item of value) {
    const rec = asRecord(item);
    if (!rec || typeof rec.serviceName !== 'string') return null;
    options.push({
      serviceName: rec.serviceName,
      deliveryDaysMin: typeof rec.deliveryDaysMin === 'number' ? rec.deliveryDaysMin : 0,
      deliveryDaysMax: typeof rec.deliveryDaysMax === 'number' ? rec.deliveryDaysMax : 0,
      freightCents: typeof rec.freightCents === 'number' ? rec.freightCents : 0,
      quoteVersion: typeof rec.quoteVersion === 'number' ? rec.quoteVersion : undefined,
      trackingAvailable: typeof rec.trackingAvailable === 'boolean' ? rec.trackingAvailable : undefined,
    });
  }
  return options;
}

/**
 * Extracts day numbers from one freight option field value. Handles a
 * number, a range string ("10-15 dias", "10~15"), a plain numeric string,
 * a [min, max] array and small objects ({minDays, maxDays}, {min, max},
 * {days}). ISO-date strings are ignored (their parts are not day counts)
 * and numbers above 365 are rejected as date parts, never day counts.
 */
function dayNumbersFrom(value: unknown, depth = 0): number[] {
  if (depth > 2 || value === null || value === undefined) return [];
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 && value <= 365 ? [Math.round(value)] : [];
  }
  if (typeof value === 'string') {
    const text = value.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(text)) return [];
    return (text.match(/\d+/g) ?? [])
      .map(Number)
      .filter((n) => n >= 0 && n <= 365);
  }
  if (Array.isArray(value)) {
    return value.flatMap((item) => dayNumbersFrom(item, depth + 1)).slice(0, 2);
  }
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    const minKeys = ['minDays', 'min_days', 'minDeliveryDays', 'min', 'startDays', 'start', 'from'];
    const maxKeys = ['maxDays', 'max_days', 'maxDeliveryDays', 'max', 'endDays', 'end', 'to'];
    for (const key of minKeys) {
      if (key in rec) {
        const min = dayNumbersFrom(rec[key], depth + 1);
        if (min.length > 0) {
          for (const maxKey of maxKeys) {
            if (maxKey in rec) {
              const max = dayNumbersFrom(rec[maxKey], depth + 1);
              if (max.length > 0) return [min[0], max[0]];
            }
          }
          return min;
        }
      }
    }
    for (const key of ['days', 'deliveryDays', 'estimatedDays', 'value']) {
      if (key in rec) {
        const days = dayNumbersFrom(rec[key], depth + 1);
        if (days.length > 0) return days;
      }
    }
  }
  return [];
}

/**
 * Delivery window for one freight option. The documented shape is a
 * range string in estimated_delivery plus min_delivery, but live quotes
 * (AliExpress Selection Standard, 11/12/2026) came back "0–0 dias": the
 * estimate arrives in a shape the old string-only parse missed (object,
 * separate min/max fields or a range in min_delivery). This reads every
 * documented/plausible field tolerantly; when nothing parses, the caller
 * logs the raw option so the next live quote shows the real shape.
 */
function parseDeliveryDays(opt: Record<string, unknown>): { min: number; max: number } {
  const minFields = ['min_delivery', 'minDelivery', 'min_days', 'minDays'];
  const maxFields = ['max_delivery', 'maxDelivery', 'max_days', 'maxDays'];
  let min: number | undefined;
  let max: number | undefined;
  for (const key of minFields) {
    const nums = dayNumbersFrom(opt[key]);
    if (nums.length > 0) {
      min = nums[0];
      if (nums.length > 1 && max === undefined) max = nums[1];
      break;
    }
  }
  for (const key of maxFields) {
    const nums = dayNumbersFrom(opt[key]);
    if (nums.length > 0) {
      max = nums[0];
      break;
    }
  }
  if (min === undefined || max === undefined) {
    const estimateFields = [
      'estimated_delivery',
      'estimatedDelivery',
      'estimated_delivery_time',
      'delivery_estimate',
      'delivery_time',
      'deliveryDays',
      'estimated_days',
      'estimatedDays',
    ];
    for (const key of estimateFields) {
      const nums = dayNumbersFrom(opt[key]);
      if (nums.length > 0) {
        if (min === undefined) min = nums[0];
        if (max === undefined) max = nums.length > 1 ? nums[1] : nums[0];
        break;
      }
    }
  }
  const lo = min ?? 0;
  const hi = max ?? lo;
  return { min: lo, max: Math.max(lo, hi) };
}

function md5Hex(input: string): string {
  return crypto.createHash('md5').update(input, 'utf8').digest('hex').toUpperCase();
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Normalizes a list field that the DS API returns in any of these shapes:
 * a real array, a single object, a JSON-encoded string, or wrapped in an
 * object whose single key is the singular type name — e.g.
 * ae_item_sku_info_dtos = { ae_item_sku_info_d_t_o: [...] }.
 * Verified live 2026-12-10: the SKU field is exactly that wrapper object.
 */
function toArray(value: unknown, wrapperKey?: string): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      return toArray(JSON.parse(value) as unknown, wrapperKey);
    } catch {
      return [];
    }
  }
  if (value != null && typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    if (wrapperKey && rec[wrapperKey] !== undefined) {
      return toArray(rec[wrapperKey], wrapperKey);
    }
    const keys = Object.keys(rec);
    if (keys.length === 1 && rec[keys[0]] != null && typeof rec[keys[0]] === 'object') {
      return toArray(rec[keys[0]], wrapperKey);
    }
    return [value];
  }
  return [];
}

/**
 * Resolves the `session` token for ds.* calls. Prefers the stored OAuth token
 * (AliExpressAuth, id "default"); refreshes it when expired (the refresh
 * stores the new pair). Falls back to ALIEXPRESS_ACCESS_TOKEN (env) when the
 * database has no token or the refresh fails. Returns null when no token is
 * available anywhere — the call then proceeds without a session. Never logs
 * or returns the token itself.
 */
async function getSessionToken(): Promise<string | null> {
  try {
    const auth = await prisma.aliExpressAuth.findUnique({ where: { id: 'default' } });
    if (auth?.accessToken) {
      const expired = auth.expiresAt ? auth.expiresAt.getTime() <= Date.now() + 60_000 : false;
      if (!expired) return auth.accessToken;
      if (auth.refreshToken) {
        try {
          const tokens = await refreshAccessToken(auth.refreshToken);
          return tokens.access_token;
        } catch {
          // Refresh failed — fall through to the env fallback below.
        }
      }
    }
  } catch {
    // Database unavailable — fall through to the env fallback below.
  }
  return env.ALIEXPRESS_ACCESS_TOKEN ?? null;
}

/** Builds the Open Platform signature. Exported for unit tests only. */
export function signParams(appSecret: string, params: Record<string, string>): string {
  const sorted = Object.keys(params)
    .sort()
    .map((k) => `${k}${params[k]}`)
    .join('');
  return md5Hex(`${appSecret}${sorted}${appSecret}`);
}

export function isAliExpressConfigured(): boolean {
  return Boolean(env.ALIEXPRESS_APP_KEY && env.ALIEXPRESS_APP_SECRET);
}

function assertConfigured(): void {
  if (!isAliExpressConfigured()) {
    throw new ApiError(
      503,
      'Integração AliExpress não configurada: defina ALIEXPRESS_APP_KEY e ALIEXPRESS_APP_SECRET nas variáveis de ambiente da Vercel (veja server/src/modules/dropshipping/README.md).',
    );
  }
}

function assertEnabled(): void {
  if (!env.ALIEXPRESS_DS_ENABLED) {
    throw new ApiError(
      503,
      'Dropshipping via AliExpress está desativado: defina ALIEXPRESS_DS_ENABLED=true nas variáveis de ambiente.',
    );
  }
}

export const aliexpressClient = {
  isConfigured: isAliExpressConfigured,

  /** Generic signed call. `method` is the ds.* API name, `params` its arguments. */
  async call<T>(method: string, params: Record<string, string | number | boolean> = {}): Promise<T> {
    assertConfigured();
    assertEnabled();

    const appKey = env.ALIEXPRESS_APP_KEY as string;
    const appSecret = env.ALIEXPRESS_APP_SECRET as string;

    const systemParams: Record<string, string> = {
      method,
      app_key: appKey,
      timestamp: String(Date.now()),
      format: 'json',
      v: '2.0',
      sign_method: 'md5',
    };
    const session = await getSessionToken();
    if (session) systemParams.session = session;

    const businessParams: Record<string, string> = {};
    for (const [k, v] of Object.entries(params)) businessParams[k] = String(v);

    const sign = signParams(appSecret, { ...systemParams, ...businessParams });
    const body = new URLSearchParams({ ...systemParams, ...businessParams, sign });

    let res: Response;
    try {
      res = await fetch(GATEWAY, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
    } catch (err) {
      // Never include credentials in the error; only the method name.
      throw new ApiError(502, `Falha de rede ao chamar AliExpress (${method}): ${(err as Error).message}`);
    }
    if (!res.ok) {
      throw new ApiError(502, `AliExpress respondeu HTTP ${res.status} para ${method}`);
    }
    const json = (await res.json()) as { error_response?: { code?: string; msg?: string } };
    if (json.error_response) {
      throw new ApiError(
        502,
        `AliExpress recusou ${method}: ${json.error_response.msg ?? json.error_response.code ?? 'erro desconhecido'}`,
      );
    }
    return json as T;
  },

  /**
   * Keyword search in the DS catalogue.
   * Method aliexpress.ds.text.search (official docs, AE-Dropshipper):
   *   keyWord (optional), local (required, "en_US"), countryCode (required,
   *   ship-to), currency (required), pageIndex, pageSize, sortBy, categoryId.
   * Returns the raw payload: { code, msg, data: { totalCount, products:
   * [{ itemId, title, itemMainPic, salePrice, salePriceCurrency,
   * salePriceFormat, orders, evaluateRate, ... }] } }. itemId is the product
   * identifier used by product.get (there is no "product_id" in search).
   * The old name aliexpress.ds.product.search does not exist — the gateway
   * rejects it with "The specified API Path is invalid" (verified live).
   */
  async searchProducts(keywords: string, page = 1, categoryId?: string): Promise<unknown> {
    // keyWord is OPTIONAL in the docs, but omitting it does NOT browse the
    // catalogue: the platform answers with its recommend feed — the same
    // 20-item pool for every categoryId, and pageIndex > 1 fails with
    // data.code RECOMMEND_ERROR (verified live 26/12/2026). Browsing by
    // category therefore searches by the category's own name (plus the
    // categoryId filter), and the plain catalogue tab uses a broad term,
    // so pagination and the category filter actually move.
    let kw = keywords.trim();
    if (!kw && categoryId) {
      kw = (await this.getCategoryName(categoryId)) ?? '';
    }
    if (!kw) kw = 'best sellers';
    return this.call('aliexpress.ds.text.search', {
      keyWord: kw,
      local: 'en_US',
      countryCode: 'BR',
      currency: 'BRL',
      pageIndex: page,
      pageSize: 20,
      ...(categoryId ? { categoryId } : {}),
    });
  },

  /**
   * Category name for one AliExpress category id, in Portuguese.
   * The `cateId` from text.search is often a comma-separated path
   * ("18,100005371,201384511,200001973") — the leaf (last) id is the
   * product's category. Resolution order: (1) the category tree
   * (aliexpress.ds.category.tree.get, already proven to work for this app
   * — the filter uses it — and cached for the process); (2) the direct
   * lookup aliexpress.ds.category.get (params categoryId + language 'pt').
   * Cached per leaf id. Returns null when the name cannot be resolved —
   * callers fall back to showing the raw id. Never throws for a lookup.
   */
  async getCategoryName(categoryId: string): Promise<string | null> {
    const segments = String(categoryId).split(',').map((s) => s.trim()).filter(Boolean);
    const id = segments[segments.length - 1] ?? '';
    if (!id) return null;
    if (categoryNameCache.has(id)) return categoryNameCache.get(id) ?? null;
    let name: string | null = null;
    try {
      const tree = await this.getCategoryTree();
      name = findCategoryNameInTree(tree, id);
    } catch {
      // Tree unavailable — fall through to the direct lookup.
    }
    if (!name) {
      try {
        const raw = await this.call<Record<string, unknown>>('aliexpress.ds.category.get', {
          categoryId: id,
          language: 'pt',
        });
        const envelope = asRecord(raw.aliexpress_ds_category_get_response) ?? raw;
        const respResult = asRecord(envelope.resp_result) ?? envelope;
        const result = asRecord(respResult.result) ?? respResult;
        const categories = toArray(result.categories, 'category');
        const first = asRecord(categories[0]);
        const found = first ? pickString(first, ['category_name', 'name']) : undefined;
        if (found) name = found;
      } catch (err) {
        console.warn(
          '[aliexpress/category] nome não resolvido para',
          id,
          err instanceof Error ? err.message.slice(0, 200) : String(err).slice(0, 200),
        );
      }
    }
    categoryNameCache.set(id, name);
    return name;
  },

  /**
   * Full AliExpress category tree (levels 1–4) with names in Portuguese.
   * Method aliexpress.ds.category.tree.get (official docs, AE-Dropshipper):
   * single required param `lang`; the response `result` is a JSON string
   * with nested nodes { level, name, id, isleaf, children }. Tries 'pt_BR'
   * first, then 'en_US'. Cached for the process lifetime. Throws when both
   * attempts fail — the route turns that into "unavailable" for the UI.
   */
  async getCategoryTree(): Promise<AliExpressCategoryNode[]> {
    if (categoryTreeCache) return categoryTreeCache;
    if (categoryTreeFailed) throw new ApiError(502, 'Árvore de categorias do AliExpress indisponível');
    let lastErr: unknown = null;
    for (const lang of ['pt_BR', 'en_US']) {
      try {
        const raw = await this.call<Record<string, unknown>>('aliexpress.ds.category.tree.get', { lang });
        const envelope = asRecord(raw.aliexpress_ds_category_tree_get_response) ?? raw;
        const resultRaw = envelope.result ?? raw.result;
        const parsed: unknown =
          typeof resultRaw === 'string' ? JSON.parse(resultRaw) : resultRaw;
        const nodes = toArray(parsed)
          .map(parseCategoryNode)
          .filter((n): n is AliExpressCategoryNode => n !== null);
        if (nodes.length === 0) throw new Error('árvore vazia');
        categoryTreeCache = nodes;
        return nodes;
      } catch (err) {
        lastErr = err;
      }
    }
    categoryTreeFailed = true;
    throw new ApiError(
      502,
      `Não foi possível carregar a árvore de categorias do AliExpress: ${lastErr instanceof Error ? lastErr.message.slice(0, 200) : 'erro desconhecido'}`,
    );
  },

  /**
   * Keyword search with products extracted server-side (same tolerant
   * parsing the admin page used to do client-side) plus each product's
   * AliExpress category id and its Portuguese name (resolved from the
   * category tree, fallback aliexpress.ds.category.get; cached; null when
   * unresolvable). Returns `products: null` when the payload shape is not
   * recognized, so the UI can fall back to showing the raw JSON.
   */
  async searchEnriched(
    keywords: string,
    page = 1,
    categoryId?: string,
    mode: AliExpressSearchMode = 'selection',
  ): Promise<AliExpressSearchResult> {
    const raw = await this.searchProducts(keywords, page, categoryId);
    const root = asRecord(raw);
    if (!root) return { products: null, totalCount: null, raw };
    const envelope = asRecord(root.aliexpress_ds_text_search_response);
    const result = envelope ?? asRecord(root.result) ?? root;
    const data = asRecord(result.data) ?? result;
    const total = asRecord(result.data)?.totalCount;
    const totalCount = typeof total === 'number' ? total : null;
    const productsObj = data.products;
    let list: unknown;
    if (Array.isArray(productsObj)) {
      list = productsObj;
    } else {
      const obj = asRecord(productsObj);
      // 'recommend' mode prefers the recommend list the payload carries;
      // every other mode keeps the selection list first (previous behavior).
      list =
        mode === 'recommend'
          ? (obj?.recommend_search_product ?? obj?.selection_search_product)
          : (obj?.selection_search_product ?? obj?.recommend_search_product) ??
            (obj ? Object.values(obj).find((v) => Array.isArray(v)) : undefined);
    }
    if (!Array.isArray(list)) {
      // Business errors arrive inside the payload (data.code/msg, e.g.
      // RECOMMEND_ERROR), not as error_response — surface them as a clear
      // API error instead of "formato não reconhecido" with raw JSON.
      const code = pickString(data, ['code']) ?? pickString(result, ['code']);
      const msg = pickString(data, ['msg', 'message']) ?? pickString(result, ['msg', 'message']);
      if (code && !/^(0|200|success)$/i.test(code)) {
        throw new ApiError(502, `AliExpress recusou a busca (${code})${msg ? `: ${msg}` : ''}`);
      }
      return { products: null, totalCount, raw };
    }
    const extracted: AliExpressSearchProduct[] = list
      .map((item) => asRecord(item))
      .filter((item): item is Record<string, unknown> => item !== null)
      .map((item): AliExpressSearchProduct | null => {
        const id = pickString(item, ['itemId', 'item_id', 'product_id', 'productId', 'id']);
        const title = pickString(item, ['title', 'subject', 'product_title', 'productTitle']);
        if (!id || !title) return null;
        const priceFormat = pickString(item, ['salePriceFormat', 'sale_price_format']);
        const priceValue = pickString(item, ['salePrice', 'sale_price', 'price', 'targetSalePrice']);
        const priceCurrency = pickString(item, ['salePriceCurrency', 'sale_price_currency']);
        return {
          id,
          title,
          price: priceFormat ?? (priceValue ? `${priceValue}${priceCurrency ? ` ${priceCurrency}` : ''}` : undefined),
          image: pickString(item, ['itemMainPic', 'item_main_pic', 'product_main_image_url', 'image', 'main_image']),
          orders: pickString(item, ['orders', 'ordersCount', 'orders_count']),
          rating: pickString(item, ['evaluateRate', 'evaluate_rate', 'score']),
          categoryId: pickString(item, ['cateId', 'cate_id', 'categoryId', 'category_id']),
          brand: pickString(item, ['brand', 'brandName', 'brand_name', 'trademark']),
          storeName: pickString(item, ['storeName', 'store_name', 'shopName', 'shop_name', 'sellerName']),
        };
      })
      .filter((item): item is AliExpressSearchProduct => item !== null);
    if (mode === 'orders') {
      // Page-local sort by orders (descending); unparseable counts go last.
      extracted.sort((a, b) => {
        const na = Number(String(a.orders ?? '').replace(/[^\d.]/g, ''));
        const nb = Number(String(b.orders ?? '').replace(/[^\d.]/g, ''));
        return (Number.isFinite(nb) ? nb : -1) - (Number.isFinite(na) ? na : -1);
      });
    }
    // Resolve the distinct category ids to Portuguese names (cached; a
    // failure for one id only leaves that product without a name).
    const distinctIds = [...new Set(extracted.map((p) => p.categoryId).filter((c): c is string => Boolean(c)))];
    const names = new Map<string, string | null>();
    await Promise.all(
      distinctIds.map(async (cid) => {
        names.set(cid, await this.getCategoryName(cid));
      }),
    );
    for (const product of extracted) {
      if (product.categoryId) product.categoryName = names.get(product.categoryId) ?? null;
    }
    // Category browsing often returns products without cateId (verified
    // live 11/12: cards showed "não informada" under the Eletrônicos
    // filter). When the search was filtered by a category, that category
    // IS the products' category — use its name as the fallback.
    if (categoryId && extracted.some((p) => !p.categoryName)) {
      const filterName = await this.getCategoryName(categoryId);
      if (filterName) {
        for (const product of extracted) {
          if (!product.categoryName) product.categoryName = filterName;
        }
      }
    }
    // Browsing without a keyword makes the platform report totalCount 0
    // while still listing a full page (verified live 11/12). A total that
    // contradicts the page is unknown, not zero — the UI then shows only
    // the page size instead of "0 encontrados".
    const saneTotal =
      totalCount !== null && totalCount >= extracted.length && totalCount > 0 ? totalCount : null;
    return { products: extracted, totalCount: saneTotal, raw };
  },

  async getProduct(productId: string): Promise<AliExpressProduct> {
    // ship_to_country is REQUIRED by the official docs (product.get); the
    // old call sent only product_id. target_currency/language are optional.
    const raw = await this.call<Record<string, unknown>>('aliexpress.ds.product.get', {
      product_id: productId,
      ship_to_country: 'BR',
      target_currency: 'BRL',
      target_language: 'pt',
    });
    return normalizeProduct(raw, productId);
  },

  /**
   * Freight quote for one product/SKU to Brazil.
   * Method aliexpress.ds.freight.query (official docs, AE-Dropshipper):
   * a single top-level object `queryDeliveryReq` (sent as a JSON string,
   * the TOP convention for object params) with quantity, shipToCountry,
   * productId, selectedSkuId, language, locale, currency (all required).
   * Returns result.delivery_options[] with company, estimated_delivery,
   * ship_from, min_delivery, shipping_fee, free_shipping. The method does
   * not report tracking, so trackingAvailable stays undefined (unknown).
   * The old name aliexpress.ds.logistics.get does not exist.
   *
   * Successful quotes are cached in the database (AliExpressFreightQuote,
   * FREIGHT_QUOTE_TTL_MS) because the platform rate-limits freight queries
   * per product (code 508, DELIVERY_RATE_LIMIT_FOR_SINGLE_PRODUCT —
   * verified live 11/12/2026): re-asking on every preview/import burns the
   * limit and reads as "no freight". A fresh cache hit never calls the
   * platform; a 508 throws AliExpressFreightRateLimitError so callers can
   * say "try again in a few minutes" instead of "no delivery to Brazil".
   * Cache read/write failures never break the quote.
   */
  async getLogisticsOptions(
    productId: string,
    skuId: string,
    country = 'BR',
  ): Promise<AliExpressLogisticsOption[]> {
    try {
      const cached = await prisma.aliExpressFreightQuote.findUnique({
        where: { productId_skuId_country: { productId, skuId, country } },
      });
      if (cached && Date.now() - cached.quotedAt.getTime() < FREIGHT_QUOTE_TTL_MS) {
        const options = parseCachedFreightOptions(cached.options);
        // Quotes stored by the old parser can carry "0–0 dias" (the live
        // estimate shape was missed). Discard those once (no quoteVersion)
        // and re-quote with the current parser instead of serving 0–0 for
        // the rest of the 6h TTL. Current-parser quotes are kept as-is.
        const staleZeroDays =
          options !== null &&
          options.every((o) => o.quoteVersion === undefined && o.deliveryDaysMin === 0 && o.deliveryDaysMax === 0);
        if (options && !staleZeroDays) return options;
        if (staleZeroDays) {
          console.warn('[aliexpress/freight] cache antigo com prazo 0–0 descartado para nova cotação', JSON.stringify({ productId, skuId, country }));
        }
      }
    } catch (err) {
      console.warn(
        '[aliexpress/freight] leitura do cache falhou',
        err instanceof Error ? err.message.slice(0, 200) : String(err).slice(0, 200),
      );
    }

    const raw = await this.call<Record<string, unknown>>('aliexpress.ds.freight.query', {
      queryDeliveryReq: JSON.stringify({
        quantity: 1,
        shipToCountry: country,
        productId,
        selectedSkuId: skuId,
        language: 'pt',
        locale: 'pt_BR',
        currency: 'BRL',
      }),
    });
    const envelope = (raw.aliexpress_ds_freight_query_response ?? {}) as Record<string, unknown>;
    let result = (envelope.result ?? raw.result ?? raw) as Record<string, unknown>;
    if (typeof result === 'string') {
      try {
        result = JSON.parse(result) as Record<string, unknown>;
      } catch {
        result = {};
      }
    }
    // delivery_options may arrive wrapped in an object (same pattern as
    // ae_item_sku_info_dtos in product.get): unwrap the first array inside.
    let options: unknown[] = [];
    const rawOptions = result.delivery_options;
    if (Array.isArray(rawOptions)) {
      options = rawOptions;
    } else if (rawOptions && typeof rawOptions === 'object') {
      const wrapped = Object.values(rawOptions as Record<string, unknown>).find((v) => Array.isArray(v));
      options = Array.isArray(wrapped) ? wrapped : [];
    }
    if (options.length === 0) {
      const code = typeof result.code === 'number' ? result.code : null;
      const msg = typeof result.msg === 'string' ? result.msg : null;
      if (code === 508 || (msg !== null && msg.includes('DELIVERY_RATE_LIMIT'))) {
        console.warn(
          '[aliexpress/freight] limite de cotações atingido',
          JSON.stringify({ productId, skuId, country, code, msg }),
        );
        throw new AliExpressFreightRateLimitError(productId);
      }
      // Diagnostic only (platform status fields, no secrets): code/msg/success
      // say WHY there are no options; the keys show the response shape.
      console.warn(
        '[aliexpress/freight] sem opções',
        JSON.stringify({
          productId,
          skuId,
          country,
          code,
          msg: msg !== null ? msg.slice(0, 300) : null,
          success: result.success ?? null,
          topKeys: Object.keys(raw),
          envelopeKeys: Object.keys(envelope),
          resultKeys: Object.keys(result),
          deliveryOptionsType: Array.isArray(rawOptions) ? 'array' : typeof rawOptions,
        }),
      );
      return [];
    }
    const mapped = options.map((o) => {
      const opt = o as Record<string, unknown>;
      const { min: deliveryDaysMin, max: deliveryDaysMax } = parseDeliveryDays(opt);
      if (deliveryDaysMin === 0 && deliveryDaysMax === 0) {
        // Diagnostic only (the freight option itself, no secrets): shows
        // the real estimate shape so the parser can be fixed from evidence.
        console.warn(
          '[aliexpress/freight] prazo não lido na opção',
          JSON.stringify({ productId, skuId, country, option: opt }).slice(0, 800),
        );
      }
      const free = opt.free_shipping === true || opt.free_shipping === 'true';
      return {
        serviceName: String(opt.company ?? opt.code ?? 'Standard'),
        deliveryDaysMin,
        deliveryDaysMax,
        freightCents: free ? 0 : Math.round(Number(opt.shipping_fee ?? 0) * 100),
        quoteVersion: 2,
        trackingAvailable: undefined,
      };
    });
    try {
      await prisma.aliExpressFreightQuote.upsert({
        where: { productId_skuId_country: { productId, skuId, country } },
        update: { options: mapped, quotedAt: new Date() },
        create: { productId, skuId, country, options: mapped },
      });
    } catch (err) {
      console.warn(
        '[aliexpress/freight] gravação do cache falhou',
        err instanceof Error ? err.message.slice(0, 200) : String(err).slice(0, 200),
      );
    }
    return mapped;
  },

  /**
   * Places an order with the supplier. The AliExpress order is created UNPAID
   * (status "awaiting payment") — it must be paid in the AliExpress account
   * before the supplier ships. Unpaid orders expire automatically.
   */
  async createOrder(input: AliExpressCreateOrderInput): Promise<AliExpressOrderResult> {
    const raw = await this.call<Record<string, unknown>>('aliexpress.ds.order.create', {
      out_order_id: input.outOrderId,
      product_items: JSON.stringify(
        input.lines.map((l) => ({ product_id: l.productId, sku_id: l.skuId, quantity: l.quantity })),
      ),
      ship_to: JSON.stringify(input.shipTo),
      ...(input.logisticsServiceName ? { logistics_service_name: input.logisticsServiceName } : {}),
    });
    return {
      aliexpressOrderId: String(raw.order_id ?? raw.aliexpress_order_id ?? ''),
      status: String(raw.status ?? 'AWAITING_PAYMENT'),
      trackingNumber: raw.tracking_number ? String(raw.tracking_number) : undefined,
      carrier: raw.carrier ? String(raw.carrier) : undefined,
    };
  },

  /** Order status + tracking. Poll at most hourly; AliExpress rate-limits this. */
  async getOrder(aliexpressOrderId: string): Promise<AliExpressOrderResult> {
    const raw = await this.call<Record<string, unknown>>('aliexpress.ds.trade.order.get', {
      order_id: aliexpressOrderId,
    });
    return {
      aliexpressOrderId,
      status: String(raw.order_status ?? raw.status ?? 'UNKNOWN'),
      trackingNumber: raw.tracking_number ? String(raw.tracking_number) : undefined,
      carrier: raw.carrier ? String(raw.carrier) : undefined,
    };
  },
};

/**
 * Normalizes the (version-dependent) product payload into AliExpressProduct.
 * Amounts from the API arrive in the store currency as decimals; they are
 * converted to integer cents here so the rest of the codebase keeps using cents.
 *
 * Current shape — aliexpress.ds.product.get (official docs, AE-Dropshipper):
 *   result.ae_item_base_info_dto: product_id, subject (title), detail,
 *     sales_count, avg_evaluation_rating, evaluation_count, currency_code
 *   result.ae_item_sku_info_dtos[]: sku_id, sku_attr, sku_available_stock,
 *     sku_price (origin), offer_sale_price (discounted),
 *     channel_discount_price (DS channel price — the dropshipping cost)
 *   result.ae_multimedia_info_dto.image_urls: main images as one string
 *     (semicolon/comma separated)
 *   result.ae_store_info: store_id, store_name, store_country_code and the
 *     three 1–5 ratings (item_as_described, communication, shipping_speed)
 *   result.logistics_info_dto: ship_to_country, delivery_time (lead time)
 * There is NO store-age field in this response, so storeAgeYears stays
 * undefined (the score notes it, without rejecting). positiveFeedbackRate is
 * derived from the three store ratings: average / 5 × 100.
 * The old flat shape (product/skus/images/...) is kept as a fallback.
 */
export function normalizeProduct(raw: Record<string, unknown>, fallbackId: string): AliExpressProduct {
  // Prices may arrive as numbers, plain strings ("9.45") or formatted
  // strings ("R$ 9,45", "1.234,56"); strip currency marks and normalize
  // the decimal separator before converting.
  const toCents = (v: unknown): number => {
    if (typeof v === 'number') return Math.round((Number.isFinite(v) ? v : 0) * 100);
    if (typeof v === 'string') {
      let s = v.trim().replace(/[^\d.,-]/g, '');
      if (/,\d{1,2}$/.test(s)) {
        s = s.replace(/\./g, '').replace(',', '.');
      } else {
        s = s.replace(/,/g, '');
      }
      const n = Number(s);
      return Math.round((Number.isFinite(n) ? n : 0) * 100);
    }
    return 0;
  };

  // The product.get payload arrives in one of several containers, depending
  // on the API version: the TOP envelope (aliexpress_ds_product_get_response)
  // with a nested `result`, the envelope itself holding the DTOs directly
  // (as text.search does — no `result` wrapper), a bare `result`, or the
  // payload itself. `result` may also arrive as a JSON string. Pick the
  // first container that actually holds the DTOs (or the old flat shape).
  const parseIfString = (v: unknown): unknown => {
    if (typeof v === 'string') {
      try {
        return JSON.parse(v) as unknown;
      } catch {
        return v;
      }
    }
    return v;
  };
  const dtoKeys = [
    'ae_item_base_info_dto',
    'ae_item_sku_info_dtos',
    'ae_multimedia_info_dto',
    'ae_store_info',
    'ae_item_properties',
  ];
  const flatKeys = ['product', 'skus', 'title', 'subject', 'price'];
  const hasDtoOrFlat = (c: unknown): boolean => {
    const r = asRecord(c);
    if (!r) return false;
    return [...dtoKeys, ...flatKeys].some((k) => r[k] != null);
  };
  const envelope = parseIfString(raw.aliexpress_ds_product_get_response);
  const candidates = [
    parseIfString(asRecord(envelope)?.result),
    envelope,
    parseIfString(raw.result),
    raw,
  ];
  const container = candidates.find((c) => hasDtoOrFlat(c));
  if (!container) {
    // Diagnostic, not a secret: only the top-level key names, so the next
    // fix can target the real container instead of guessing.
    const topKeys = Object.keys(raw).join(', ') || '(vazio)';
    const envKeys = asRecord(envelope) ? Object.keys(asRecord(envelope) as Record<string, unknown>).join(', ') : '(sem envelope)';
    throw new ApiError(
      502,
      `AliExpress product.get devolveu formato inesperado (chaves no topo: ${topKeys}; no envelope: ${envKeys})`,
    );
  }
  const result = container as Record<string, unknown>;
  const p = (result.product ?? result) as Record<string, unknown>;
  const base = (result.ae_item_base_info_dto ?? {}) as Record<string, unknown>;
  const store = (result.ae_store_info ?? {}) as Record<string, unknown>;
  const media = (result.ae_multimedia_info_dto ?? {}) as Record<string, unknown>;

  const skusRaw = toArray(
    result.ae_item_sku_info_dtos ?? result.ae_item_sku_info_dto ?? p.skus,
    'ae_item_sku_info_d_t_o',
  );
  const skus: AliExpressProductSku[] = (skusRaw as unknown[]).map((s) => {
    const sku = s as Record<string, unknown>;
    return {
      skuId: String(sku.sku_id ?? sku.skuId ?? sku.id ?? ''),
      skuAttr: sku.sku_attr ? String(sku.sku_attr) : undefined,
      // DS channel price is the dropshipping cost; fall back to the
      // discounted price, then the origin price.
      priceCents: toCents(
        sku.channel_discount_price ?? sku.offer_sale_price ?? sku.sku_price ?? sku.price,
      ),
      stock: Number(sku.sku_available_stock ?? sku.stock ?? sku.inventory ?? 0),
    };
  });

  // image_urls is usually one string with the main images, separated by
  // semicolons — but it may also arrive as an array. Fall back to the old
  // array/string shapes.
  let images: string[] = [];
  if (typeof media.image_urls === 'string' && media.image_urls.trim()) {
    images = media.image_urls
      .split(/[;,]/)
      .map((u) => u.trim())
      .filter(Boolean);
  } else if (Array.isArray(media.image_urls)) {
    images = (media.image_urls as unknown[]).map(String);
  } else if (Array.isArray(p.images)) {
    images = (p.images as unknown[]).map(String);
  } else if (typeof p.image === 'string') {
    images = [p.image];
  }

  // Store ratings are 1–5 stars; the score expects a 0–100% positive rate.
  const ratings = [
    store.item_as_described_rating,
    store.communication_rating,
    store.shipping_speed_rating,
  ]
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0);
  const positiveFeedbackRate =
    ratings.length > 0
      ? Math.round(((ratings.reduce((a, b) => a + b, 0) / ratings.length / 5) * 100) * 10) / 10
      : p.positive_feedback_rate != null
        ? Number(p.positive_feedback_rate)
        : undefined;

  const detail = typeof base.detail === 'string' ? base.detail : undefined;
  const description =
    detail != null
      ? detail.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 5000) || undefined
      : typeof p.description === 'string'
        ? p.description
        : undefined;

  const priceCents = skus.length > 0 ? Math.min(...skus.map((s) => s.priceCents)) : toCents(p.price);
  return {
    productId: String(base.product_id ?? p.product_id ?? p.productId ?? fallbackId),
    title: String(base.subject ?? p.title ?? p.subject ?? 'Produto sem título'),
    description,
    images,
    priceCents,
    stock: skus.reduce((sum, s) => sum + s.stock, 0),
    storeId: String(store.store_id ?? p.store_id ?? p.storeId ?? ''),
    storeName: String(store.store_name ?? p.store_name ?? p.storeName ?? ''),
    positiveFeedbackRate,
    storeAgeYears: p.store_age_years != null ? Number(p.store_age_years) : undefined,
    ordersCount:
      base.sales_count != null
        ? Number(base.sales_count)
        : p.orders_count != null
          ? Number(p.orders_count)
          : undefined,
    shipsFrom:
      typeof store.store_country_code === 'string'
        ? store.store_country_code
        : typeof p.ship_from === 'string'
          ? p.ship_from
          : undefined,
    isChoice: Boolean(p.is_choice ?? p.choice ?? false),
    skus,
  };
}
