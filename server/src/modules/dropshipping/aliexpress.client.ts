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
  trackingAvailable: boolean;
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

function md5Hex(input: string): string {
  return crypto.createHash('md5').update(input, 'utf8').digest('hex').toUpperCase();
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
  async searchProducts(keywords: string, page = 1): Promise<unknown> {
    return this.call('aliexpress.ds.text.search', {
      keyWord: keywords,
      local: 'en_US',
      countryCode: 'BR',
      currency: 'BRL',
      pageIndex: page,
      pageSize: 20,
    });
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

  async getLogisticsOptions(productId: string, country = 'BR'): Promise<AliExpressLogisticsOption[]> {
    const raw = await this.call<{ options?: unknown[] }>('aliexpress.ds.logistics.get', {
      product_id: productId,
      to_country: country,
    });
    const options = Array.isArray(raw.options) ? raw.options : [];
    return options.map((o) => {
      const opt = o as Record<string, unknown>;
      return {
        serviceName: String(opt.service_name ?? opt.serviceName ?? 'Standard'),
        deliveryDaysMin: Number(opt.delivery_days_min ?? 0),
        deliveryDaysMax: Number(opt.delivery_days_max ?? 0),
        freightCents: Math.round(Number(opt.freight ?? 0) * 100),
        trackingAvailable: Boolean(opt.tracking_available ?? true),
      };
    });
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
 */
export function normalizeProduct(raw: Record<string, unknown>, fallbackId: string): AliExpressProduct {
  const p = (raw.product ?? raw) as Record<string, unknown>;
  const toCents = (v: unknown): number => Math.round(Number(v ?? 0) * 100);
  const skusRaw = Array.isArray(p.skus) ? p.skus : [];
  const skus: AliExpressProductSku[] = skusRaw.map((s) => {
    const sku = s as Record<string, unknown>;
    return {
      skuId: String(sku.sku_id ?? sku.skuId ?? ''),
      skuAttr: sku.sku_attr ? String(sku.sku_attr) : undefined,
      priceCents: toCents(sku.price ?? sku.sku_price),
      stock: Number(sku.stock ?? sku.inventory ?? 0),
    };
  });
  const images = Array.isArray(p.images)
    ? (p.images as unknown[]).map(String)
    : typeof p.image === 'string'
      ? [p.image]
      : [];
  const priceCents = skus.length > 0 ? Math.min(...skus.map((s) => s.priceCents)) : toCents(p.price);
  return {
    productId: String(p.product_id ?? p.productId ?? fallbackId),
    title: String(p.title ?? p.subject ?? 'Produto sem título'),
    description: typeof p.description === 'string' ? p.description : undefined,
    images,
    priceCents,
    stock: skus.reduce((sum, s) => sum + s.stock, 0),
    storeId: String(p.store_id ?? p.storeId ?? ''),
    storeName: String(p.store_name ?? p.storeName ?? ''),
    positiveFeedbackRate:
      p.positive_feedback_rate != null ? Number(p.positive_feedback_rate) : undefined,
    storeAgeYears: p.store_age_years != null ? Number(p.store_age_years) : undefined,
    ordersCount: p.orders_count != null ? Number(p.orders_count) : undefined,
    shipsFrom: typeof p.ship_from === 'string' ? p.ship_from : undefined,
    isChoice: Boolean(p.is_choice ?? p.choice ?? false),
    skus,
  };
}
