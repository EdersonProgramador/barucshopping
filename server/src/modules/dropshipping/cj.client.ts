import { ApiError } from '../../utils/api-error';
import { env } from '../../config/env';

/**
 * CJ Dropshipping — Open API 2.0, cliente tipado.
 *
 * Documentação oficial (consultada em 10/12/2026):
 *   https://developers.cjdropshipping.com/en/api/api2/
 *   - Auth:    https://developers.cjdropshipping.cn/en/api/api2/api/auth.html
 *   - Product: https://developers.cjdropshipping.cn/en/api/api2/api/product.html
 *   - Shopping:https://developers.cjdropshipping.cn/en/api/api2/api/shopping_new.html
 *   - Logistic:https://developers.cjdropshipping.cn/en/api/api2/api/logistic.html
 *
 * Autenticação (server-friendly, sem OAuth de navegador):
 *   - POST /authentication/getAccessToken, body {"apiKey"} → openId,
 *     accessToken, accessTokenExpiryDate, refreshToken,
 *     refreshTokenExpiryDate, createDate. Validade padrão: 180 dias
 *     (ambos os tokens). Dentro de 24h, a CJ devolve o MESMO token
 *     (cache no servidor deles) — não peça token novo a cada chamada.
 *   - POST /authentication/refreshAccessToken, body {"refreshToken"}.
 *   - Demais chamadas levam o header `CJ-Access-Token` (sem "Bearer").
 *   - Erros de token: 1600001 / 1600002 (token inválido/expirado —
 *     este cliente reautentica 1x e repete a chamada); 1600003
 *     (refresh token inválido — é preciso novo login com a apiKey).
 *   - Envelope de TODAS as respostas:
 *     { code, result, message, data, requestId, success }.
 *
 * Rate limit / pontos (conta gratuita):
 *   - 1 requisição/segundo (QPS = 1); 10 req/s por IP no máximo.
 *     Este cliente impõe um intervalo mínimo de 1,1s entre chamadas
 *     (throttle interno, sem rajadas).
 *   - Desde 01/06/2026 a CJ cobra PONTOS por chamada em alguns
 *     endpoints (ex.: /product/listV2 = 50 pts, /product/query = 10,
 *     /logistic/freightCalculate = 10). A cota de pontos é da conta —
 *     acompanhe no painel da CJ; se os pontos acabarem, as chamadas
 *     são recusadas (não é erro deste cliente).
 *
 * Preços em USD: a CJ precifica tudo em dólar. Os preços voltam para
 * a loja em centavos de BRL pela taxa CJ_USD_BRL_RATE (padrão 5,50 —
 * CONFIRA e ajuste a taxa vigente em produção antes de importar;
 * a taxa aplicada volta na resposta da importação).
 *
 * Frete para o Brasil: POST /logistic/freightCalculate com
 * startCountryCode (origem — país do armazém com estoque),
 * endCountryCode "BR" e products [{vid, quantity}]. As linhas
 * priorizadas para o Brasil (ver README da pesquisa de 09/12/2026):
 * YunExpress Brazil Direct Line (10–20 dias), Brazil Special Line
 * (16–25 dias) e SFC Brazil Line (15–20 dias). O cliente prefere
 * linhas com "Brazil" no nome e, entre elas, a mais rápida.
 *
 * Pedidos: POST /shopping/order/createOrderV2 com payType=3 ("create
 * order only") — o pedido nasce CRIADO, sem cobrar o saldo da conta
 * CJ. O pagamento é feito depois, dentro do painel da CJ (mesmo
 * ritual do AliExpress: pedido nasce NÃO PAGO; pague na conta antes
 * que expire). payType=2 cobra do saldo (balance) na hora — NÃO é
 * usado aqui para não gastar sem revisão do admin.
 *
 * Como obter a API Key (sem ela, nada funciona — não existe chave
 * no repositório): painel da CJ → Apps → instalar o app API → aba
 * API no centro pessoal → Add API → copiar a API Key. Ver
 * CJ_ACTIVATION.md para o passo a passo completo.
 *
 * SECURITY: credenciais só por variável de ambiente (CJ_API_KEY).
 * Nunca são logadas, nunca retornadas em resposta e nunca gravadas
 * no banco. O token de acesso vive só em memória (cache deste
 * módulo) e nunca é persistido em arquivo.
 */

const BASE_URL = 'https://developers.cjdropshipping.com/api2.0/v1';

/** Conta gratuita: 1 req/s. Intervalo mínimo entre chamadas (ms). */
const MIN_CALL_INTERVAL_MS = 1100;
/** Erros da CJ que significam "token inválido/expirado". */
const TOKEN_ERROR_CODES = new Set([1600001, 1600002]);

export interface CJProductSku {
  /** Variant id da CJ — é o identificador usado em frete e pedidos. */
  vid: string;
  skuId: string;
  skuAttr?: string;
  /** Preço de custo ao lojista, em centavos (BRL, convertido). */
  priceCents: number;
  /** Preço de custo ao lojista, em USD (valor original da CJ). */
  priceUsd: number;
  stock: number;
  weightGrams?: number;
  image?: string;
}

export interface CJProduct {
  /** Product id da CJ (pid). */
  productId: string;
  title: string;
  description?: string;
  images: string[];
  /** Menor preço de custo entre as variações, em centavos (BRL). */
  priceCents: number;
  /** Menor preço de custo entre as variações, em USD. */
  priceUsd: number;
  stock: number;
  supplierId?: string;
  supplierName?: string;
  categoryId?: string;
  categoryName?: string;
  /** Nº de pedidos deste produto na CJ (quando informado). */
  ordersCount?: number;
  weightGrams?: number;
  skus: CJProductSku[];
}

export interface CJSearchProduct {
  productId: string;
  title: string;
  image?: string;
  priceCents: number;
  priceUsd: number;
  stock: number;
  supplierName?: string;
  categoryName?: string;
  /** Nº de pedidos do produto na CJ — só quando a busca pede "mais vendidos". */
  ordersCount?: number;
  /** Nº de vezes que o produto foi listado na CJ (proxy de popularidade). */
  listedNum?: number;
}

/** Ordenação da busca na CJ: relevância da CJ ou mais vendidos (por nº de pedidos). */
export type CJSearchSort = 'relevance' | 'best-sellers';

export interface CJSearchResult {
  products: CJSearchProduct[];
  total: number;
  page: number;
  totalPages: number;
}

export interface CJFreightOption {
  serviceName: string;
  /** Prazo de entrega em dias. */
  deliveryDaysMin: number;
  deliveryDaysMax: number;
  /** Frete em centavos (BRL, convertido da cotação em USD). */
  freightCents: number;
  /** Frete em USD (valor original da CJ). */
  freightUsd: number;
  /** A CJ não sinaliza rastreio por opção: toda opção cotada tem rastreio. */
  trackingAvailable: boolean;
}

export interface CJFreightQuoteInput {
  /** Variant ids + quantidades (1+ linhas). */
  lines: { vid: string; quantity: number }[];
  /** País de origem (armazém com estoque). Padrão "CN". */
  fromCountryCode?: string;
  /** CEP de destino (só dígitos, opcional — refina a cotação). */
  zip?: string;
}

export interface CJOrderLine {
  vid: string;
  sku?: string;
  quantity: number;
}

export interface CJCreateOrderInput {
  outOrderId: string; // nosso código local do pedido, para correlação
  lines: CJOrderLine[];
  shipTo: {
    name: string;
    country: string;
    state: string;
    city: string;
    address: string;
    zip: string;
    phone: string;
    email?: string;
  };
  logisticName: string;
  fromCountryCode: string;
}

export interface CJOrderResult {
  cjOrderId: string;
  orderNumber: string;
  status: string;
  trackingNumber?: string;
  carrier?: string;
  productAmountUsd?: number;
  postageAmountUsd?: number;
  orderAmountUsd?: number;
}

export interface CJTrackingInfo {
  trackingNumber: string;
  trackingFrom?: string;
  trackingTo?: string;
  deliveryDay?: string;
  deliveryTime?: string;
  trackingStatus?: string;
  carrier?: string;
  lastTrackNumber?: string;
}

export interface CJInventory {
  /** Países com estoque deste produto (códigos ISO, ex. ["CN", "US", "BR"]). */
  originCountries: string[];
  /** Estoque total somado (todas as variações e armazéns). */
  totalStock: number;
  /** Estoque por variant id. */
  variantStocks: Record<string, number>;
}

export interface CJStockByVid {
  vid: string;
  stock: number;
  warehouses: { countryCode: string; areaEn?: string; totalInventoryNum: number }[];
}

/** Converte USD → centavos de BRL pela taxa configurada. */
export function usdToBrlCents(usd: number): number {
  return Math.max(0, Math.round(Number(usd || 0) * env.CJ_USD_BRL_RATE * 100));
}

/** "7-12" | "7-12 days" | 12 → [min, max]. */
export function parseAging(aging: unknown): [number, number] {
  const text = String(aging ?? '');
  const nums = text.match(/\d+/g)?.map(Number) ?? [];
  if (nums.length >= 2) return [nums[0], nums[1]];
  if (nums.length === 1) return [nums[0], nums[0]];
  return [0, 0];
}

interface CJEnvelope<T = unknown> {
  code?: number;
  result?: boolean;
  message?: string;
  data?: T;
  requestId?: string;
  success?: boolean;
}

interface TokenSet {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: number; // epoch ms
  refreshExpiresAt: number; // epoch ms
}

/** Cache do token em memória — nunca persistido em arquivo ou banco. */
let tokenCache: TokenSet | null = null;
/** Timestamp da última chamada à CJ (throttle de 1 req/s). */
let lastCallAt = 0;

function parseExpiry(value: unknown, fallbackDays: number): number {
  const parsed = typeof value === 'string' ? Date.parse(value) : NaN;
  if (Number.isFinite(parsed)) return parsed;
  return Date.now() + fallbackDays * 86_400_000;
}

async function throttle(): Promise<void> {
  const now = Date.now();
  const wait = MIN_CALL_INTERVAL_MS - (now - lastCallAt);
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastCallAt = Date.now();
}

export function isCJConfigured(): boolean {
  return Boolean(env.CJ_API_KEY);
}

function assertConfigured(): void {
  if (!isCJConfigured()) {
    throw new ApiError(
      503,
      'Integração CJ Dropshipping não configurada: defina CJ_API_KEY nas variáveis de ambiente (veja server/src/modules/dropshipping/CJ_ACTIVATION.md).',
    );
  }
}

function assertEnabled(): void {
  if (!env.CJ_DS_ENABLED) {
    throw new ApiError(
      503,
      'Dropshipping via CJ está desativado: defina CJ_DS_ENABLED=true nas variáveis de ambiente.',
    );
  }
}

/**
 * Chamada crua ao envelope da CJ, sem token (só autenticação).
 * Nunca inclui a apiKey em mensagens de erro.
 */
async function authCall<T>(path: string, body: Record<string, unknown>): Promise<T> {
  assertConfigured();
  await throttle();
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (err) {
    throw new ApiError(502, `Falha de rede ao autenticar na CJ (${path}): ${(err as Error).message}`);
  }
  if (!res.ok) {
    throw new ApiError(502, `CJ respondeu HTTP ${res.status} para ${path}`);
  }
  const json = (await res.json()) as CJEnvelope<T>;
  if (!(json.success === true || json.code === 200)) {
    throw new ApiError(
      502,
      `CJ recusou ${path}: ${json.message ?? 'erro desconhecido'} (código ${json.code ?? '?'})`,
    );
  }
  return json.data as T;
}

interface CJAuthData {
  openId?: number | string;
  accessToken?: string;
  accessTokenExpiryDate?: string;
  refreshToken?: string;
  refreshTokenExpiryDate?: string;
  createDate?: string;
}

async function login(): Promise<TokenSet> {
  const data = await authCall<CJAuthData>('/authentication/getAccessToken', {
    apiKey: env.CJ_API_KEY as string,
  });
  if (!data.accessToken) {
    throw new ApiError(502, 'CJ não devolveu accessToken na autenticação');
  }
  tokenCache = {
    accessToken: data.accessToken,
    refreshToken: data.refreshToken ?? '',
    accessExpiresAt: parseExpiry(data.accessTokenExpiryDate, 180),
    refreshExpiresAt: parseExpiry(data.refreshTokenExpiryDate, 180),
  };
  return tokenCache;
}

async function refreshLogin(): Promise<TokenSet> {
  const current = tokenCache;
  if (!current?.refreshToken) return login();
  const data = await authCall<CJAuthData>('/authentication/refreshAccessToken', {
    refreshToken: current.refreshToken,
  });
  if (!data.accessToken) {
    // Refresh falhou de forma silenciosa — tenta o login completo.
    return login();
  }
  tokenCache = {
    accessToken: data.accessToken,
    refreshToken: data.refreshToken ?? current.refreshToken,
    accessExpiresAt: parseExpiry(data.accessTokenExpiryDate, 180),
    refreshExpiresAt: parseExpiry(data.refreshTokenExpiryDate, 180),
  };
  return tokenCache;
}

/**
 * Token válido para a próxima chamada: reusa o cache enquanto faltar
 * mais de 24h para expirar; renova com o refresh token quando perto
 * do vencimento; faz login novo quando o refresh também venceu.
 */
async function getValidToken(): Promise<string> {
  const now = Date.now();
  const margin = 24 * 3_600_000; // renova 1 dia antes de expirar
  if (tokenCache && tokenCache.accessExpiresAt - now > margin) {
    return tokenCache.accessToken;
  }
  if (tokenCache && tokenCache.refreshToken && tokenCache.refreshExpiresAt - now > margin) {
    return (await refreshLogin()).accessToken;
  }
  return (await login()).accessToken;
}

export const cjClient = {
  isConfigured: isCJConfigured,
  usdToBrlCents,

  /**
   * Chamada genérica autenticada à API da CJ. Em erro de token
   * (1600001/1600002), limpa o cache, reautentica 1x e repete.
   */
  async call<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    retryOnTokenError = true,
  ): Promise<T> {
    assertConfigured();
    assertEnabled();
    await throttle();
    const token = await getValidToken();

    let res: Response;
    try {
      res = await fetch(`${BASE_URL}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'CJ-Access-Token': token,
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch (err) {
      // Nunca incluir o token no erro; só o caminho chamado.
      throw new ApiError(502, `Falha de rede ao chamar CJ (${path}): ${(err as Error).message}`);
    }
    if (res.status === 429) {
      throw new ApiError(
        502,
        `CJ devolveu 429 (rate limit) para ${path}: aguarde e tente de novo — a conta gratuita permite 1 requisição por segundo.`,
      );
    }
    if (!res.ok) {
      throw new ApiError(502, `CJ respondeu HTTP ${res.status} para ${path}`);
    }
    const json = (await res.json()) as CJEnvelope<T>;
    if (!(json.success === true || json.code === 200)) {
      if (retryOnTokenError && json.code != null && TOKEN_ERROR_CODES.has(json.code)) {
        // Token inválido/expirado: limpa o cache e tenta 1x com login novo.
        tokenCache = null;
        return this.call<T>(method, path, body, false);
      }
      throw new ApiError(
        502,
        `CJ recusou ${path}: ${json.message ?? 'erro desconhecido'} (código ${json.code ?? '?'})`,
      );
    }
    return json.data as T;
  },

  /**
   * Busca produtos no catálogo CJ (Product List V2 — Elasticsearch).
   * Retorna produtos normalizados (preço em USD e em centavos BRL).
   *
   * Ordenação (docs oficiais, Product List V2):
   * - "relevance": padrão da CJ (orderBy=0, best match). Sem custo extra.
   * - "best-sellers": a CJ NÃO tem ordenação nativa por nº de pedidos. O
   *   mais próximo é orderBy=1 (listing count = listedNum, nº de vezes que
   *   o produto foi listado — proxy de popularidade, não de vendas). Por
   *   isso, além de pedir a lista já ordenada por listedNum, esta função
   *   busca o detalhe (/product/query, 10 pts cada) dos produtos da página
   *   (no máximo 20) e ordena pelo ordersCount real (nº de pedidos do
   *   SPU, campo orderCount do detalhe). Custo: listV2 (50 pts) + até
   *   20 × 10 pts = até 250 pts por busca, e ~1,1s por detalhe (throttle
   *   de 1 req/s) — até ~22s. Se o detalhe de um produto falhar, ele fica
   *   com pedidos desconhecidos e vai para o fim da lista, sem quebrar
   *   a busca.
   */
  async searchProducts(
    keywords: string,
    page = 1,
    size = 20,
    sort: CJSearchSort = 'relevance',
  ): Promise<CJSearchResult> {
    const query = new URLSearchParams({
      keyWord: keywords,
      page: String(Math.max(1, page)),
      size: String(Math.min(100, Math.max(1, size))),
      // Sem ordenação por pedidos na CJ: usa o nº de listagens como base
      // (grátis) e reordena pelo nº real de pedidos depois (ver abaixo).
      ...(sort === 'best-sellers' ? { orderBy: '1', sort: 'desc' } : {}),
    });
    const data = await this.call<{
      pageNumber?: number;
      totalRecords?: number;
      totalPages?: number;
      content?: { productList?: unknown[] }[];
    }>('GET', `/product/listV2?${query}`);
    const list = data.content?.[0]?.productList ?? [];
    const products: CJSearchProduct[] = (Array.isArray(list) ? list : []).map((raw) => {
      const p = raw as Record<string, unknown>;
      const priceUsd = Number(p.sellPrice ?? p.nowPrice ?? 0);
      const listedNum = Number(p.listedNum ?? 0);
      return {
        productId: String(p.id ?? ''),
        title: String(p.nameEn ?? 'Produto sem título'),
        image: typeof p.bigImage === 'string' ? p.bigImage : undefined,
        priceCents: usdToBrlCents(priceUsd),
        priceUsd,
        stock: Number(p.warehouseInventoryNum ?? 0),
        supplierName: typeof p.supplierName === 'string' ? p.supplierName : undefined,
        categoryName:
          typeof p.threeCategoryName === 'string'
            ? p.threeCategoryName
            : typeof p.oneCategoryName === 'string'
              ? p.oneCategoryName
              : undefined,
        listedNum: listedNum > 0 ? listedNum : undefined,
      };
    });
    if (sort === 'best-sellers') {
      // Enriquecimento com o nº real de pedidos (no máximo 20 produtos).
      for (const product of products.slice(0, 20)) {
        try {
          const detail = await this.getProduct(product.productId);
          product.ordersCount = detail.ordersCount;
        } catch {
          // Detalhe indisponível: pedidos desconhecidos, vai para o fim.
          product.ordersCount = undefined;
        }
      }
      products.sort((a, b) => (b.ordersCount ?? -1) - (a.ordersCount ?? -1));
    }
    return {
      products,
      total: Number(data.totalRecords ?? products.length),
      page: Number(data.pageNumber ?? page),
      totalPages: Number(data.totalPages ?? 1),
    };
  },

  /** Detalhe do produto com variações (GET /product/query?pid=). */
  async getProduct(productId: string): Promise<CJProduct> {
    const raw = await this.call<Record<string, unknown>>(
      'GET',
      `/product/query?pid=${encodeURIComponent(productId)}`,
    );
    return normalizeProduct(raw, productId);
  },

  /** Variações de um produto (GET /product/variant/query?pid=). */
  async getVariants(productId: string): Promise<CJProductSku[]> {
    const raw = await this.call<{ variants?: unknown[] } | unknown[]>(
      'GET',
      `/product/variant/query?pid=${encodeURIComponent(productId)}`,
    );
    const list = Array.isArray(raw) ? raw : (raw.variants ?? []);
    return (Array.isArray(list) ? list : []).map((v) => normalizeSku(v as Record<string, unknown>));
  },

  /**
   * Estoque de uma variação (GET /product/stock/queryByVid?vid=).
   * `data` pode ser um objeto (1 armazém) ou uma lista (vários).
   */
  async getStockByVid(vid: string): Promise<CJStockByVid> {
    const raw = await this.call<Record<string, unknown> | Record<string, unknown>[]>(
      'GET',
      `/product/stock/queryByVid?vid=${encodeURIComponent(vid)}`,
    );
    const rows = Array.isArray(raw) ? raw : [raw];
    const warehouses = rows.map((r) => ({
      countryCode: String(r.countryCode ?? ''),
      areaEn: typeof r.areaEn === 'string' ? r.areaEn : undefined,
      totalInventoryNum: Number(r.totalInventoryNum ?? r.stock ?? 0),
    }));
    return {
      vid,
      stock: warehouses.reduce((sum, w) => sum + w.totalInventoryNum, 0),
      warehouses,
    };
  },

  /**
   * Estoque por produto (GET /product/stock/getInventoryByPid?pid=):
   * países com estoque + estoque por variação, numa só chamada.
   * É a fonte de `shipsFrom` (país de origem) na importação.
   */
  async getInventoryByPid(productId: string): Promise<CJInventory> {
    const raw = await this.call<{
      inventories?: { countryCode?: string; totalInventoryNum?: number }[];
      variantInventories?: {
        vid?: string;
        inventory?: { countryCode?: string; totalInventory?: number }[];
      }[];
    }>('GET', `/product/stock/getInventoryByPid?pid=${encodeURIComponent(productId)}`);
    const inventories = Array.isArray(raw.inventories) ? raw.inventories : [];
    const originCountries = [
      ...new Set(inventories.map((i) => String(i.countryCode ?? '')).filter(Boolean)),
    ];
    const variantStocks: Record<string, number> = {};
    let totalStock = 0;
    for (const v of Array.isArray(raw.variantInventories) ? raw.variantInventories : []) {
      const inv = Array.isArray(v.inventory) ? v.inventory : [];
      const sum = inv.reduce((s, i) => s + Number(i.totalInventory ?? 0), 0);
      if (v.vid) variantStocks[String(v.vid)] = sum;
      totalStock += sum;
    }
    if (totalStock === 0) {
      totalStock = inventories.reduce((s, i) => s + Number(i.totalInventoryNum ?? 0), 0);
    }
    return { originCountries, totalStock, variantStocks };
  },

  /**
   * Cotação de frete para o Brasil (POST /logistic/freightCalculate).
   * `fromCountryCode` = país do armazém com estoque (ex.: "CN").
   * Retorna as opções da CJ (nome, preço em USD, prazo "7-12").
   */
  async getFreightOptions(input: CJFreightQuoteInput): Promise<CJFreightOption[]> {
    const raw = await this.call<unknown[] | { options?: unknown[] }>('POST', '/logistic/freightCalculate', {
      startCountryCode: input.fromCountryCode ?? 'CN',
      endCountryCode: 'BR',
      ...(input.zip ? { zip: input.zip.replace(/\D/g, '') } : {}),
      products: input.lines.map((l) => ({ vid: l.vid, quantity: l.quantity })),
    });
    const list = Array.isArray(raw) ? raw : (raw.options ?? []);
    return (Array.isArray(list) ? list : [])
      .map((o) => {
        const opt = o as Record<string, unknown>;
        const freightUsd = Number(opt.logisticPrice ?? opt.totalPostageFee ?? 0);
        const [min, max] = parseAging(opt.logisticAging);
        return {
          serviceName: String(opt.logisticName ?? 'CJ'),
          deliveryDaysMin: min,
          deliveryDaysMax: max,
          freightCents: usdToBrlCents(freightUsd),
          freightUsd,
          trackingAvailable: true,
        };
      })
      .filter((o) => o.serviceName.length > 0);
  },

  /**
   * Melhor opção de frete para o Brasil: prefere as linhas
   * brasileiras (YunExpress Brazil Direct Line, Brazil Special Line,
   * SFC Brazil Line) e, entre elas, a mais rápida. Sem linha
   * brasileira, usa a mais rápida disponível.
   */
  pickBestFreightOption(options: CJFreightOption[]): CJFreightOption | undefined {
    if (options.length === 0) return undefined;
    const brazilLines = options.filter((o) => /brazil/i.test(o.serviceName));
    const pool = brazilLines.length > 0 ? brazilLines : options;
    return [...pool].sort((a, b) => a.deliveryDaysMax - b.deliveryDaysMax)[0];
  },

  /**
   * Cria um pedido na CJ (createOrderV2, payType=3 = "create order
   * only"). O pedido nasce CRIADO, sem cobrar o saldo da conta CJ —
   * o pagamento é feito depois, dentro do painel da CJ (mesmo ritual
   * do AliExpress). `fromCountryCode` = país do armazém de origem.
   */
  async createOrder(input: CJCreateOrderInput): Promise<CJOrderResult> {
    const raw = await this.call<Record<string, unknown>>('POST', '/shopping/order/createOrderV2', {
      orderNumber: input.outOrderId,
      shippingCountryCode: 'BR',
      shippingCountry: 'Brazil',
      shippingProvince: input.shipTo.state,
      shippingCity: input.shipTo.city,
      shippingCustomerName: input.shipTo.name,
      shippingAddress: input.shipTo.address,
      shippingZip: input.shipTo.zip,
      shippingPhone: input.shipTo.phone,
      ...(input.shipTo.email ? { email: input.shipTo.email } : {}),
      logisticName: input.logisticName,
      fromCountryCode: input.fromCountryCode,
      payType: 3,
      products: input.lines.map((l) => ({
        vid: l.vid,
        ...(l.sku ? { sku: l.sku } : {}),
        quantity: l.quantity,
      })),
    });
    return {
      cjOrderId: String(raw.orderId ?? ''),
      orderNumber: input.outOrderId,
      status: String(raw.orderStatus ?? 'CREATED'),
      trackingNumber: raw.trackNumber ? String(raw.trackNumber) : undefined,
      carrier: raw.trackingProvider ? String(raw.trackingProvider) : undefined,
      productAmountUsd: raw.productAmount != null ? Number(raw.productAmount) : undefined,
      postageAmountUsd: raw.postageAmount != null ? Number(raw.postageAmount) : undefined,
      orderAmountUsd: raw.orderAmount != null ? Number(raw.orderAmount) : undefined,
    };
  },

  /** Lista pedidos da CJ (GET /shopping/order/list). Sem `status`, a CJ devolve só os cancelados — passe o status sempre que filtrar. */
  async listOrders(pageNum = 1, pageSize = 10, status?: string): Promise<unknown> {
    const query = new URLSearchParams({
      pageNum: String(Math.max(1, pageNum)),
      pageSize: String(Math.min(100, Math.max(1, pageSize))),
      ...(status ? { status } : {}),
    });
    return this.call('GET', `/shopping/order/list?${query}`);
  },

  /**
   * Status + rastreio de um pedido (GET /shopping/order/getOrderDetail).
   * `orderId` aceita o id da CJ ou o nosso orderNumber.
   */
  async getOrder(cjOrderId: string): Promise<CJOrderResult> {
    const raw = await this.call<Record<string, unknown>>(
      'GET',
      `/shopping/order/getOrderDetail?orderId=${encodeURIComponent(cjOrderId)}`,
    );
    return {
      cjOrderId: String(raw.orderId ?? raw.cjOrderId ?? cjOrderId),
      orderNumber: String(raw.orderNum ?? raw.orderNumber ?? ''),
      status: String(raw.orderStatus ?? raw.status ?? 'UNKNOWN'),
      trackingNumber: raw.trackNumber ? String(raw.trackNumber) : undefined,
      carrier: raw.trackingProvider ? String(raw.trackingProvider) : undefined,
      productAmountUsd: raw.productAmount != null ? Number(raw.productAmount) : undefined,
      postageAmountUsd: raw.postageAmount != null ? Number(raw.postageAmount) : undefined,
      orderAmountUsd: raw.orderAmount != null ? Number(raw.orderAmount) : undefined,
    };
  },

  /** Rastreio por número (GET /logistic/trackInfo?trackNumber=). */
  async getTracking(trackNumber: string): Promise<CJTrackingInfo> {
    const raw = await this.call<Record<string, unknown>>(
      'GET',
      `/logistic/trackInfo?trackNumber=${encodeURIComponent(trackNumber)}`,
    );
    return {
      trackingNumber: String(raw.trackingNumber ?? trackNumber),
      trackingFrom: typeof raw.trackingFrom === 'string' ? raw.trackingFrom : undefined,
      trackingTo: typeof raw.trackingTo === 'string' ? raw.trackingTo : undefined,
      deliveryDay: typeof raw.deliveryDay === 'string' ? raw.deliveryDay : undefined,
      deliveryTime: typeof raw.deliveryTime === 'string' ? raw.deliveryTime : undefined,
      trackingStatus: typeof raw.trackingStatus === 'string' ? raw.trackingStatus : undefined,
      carrier: typeof raw.lastMileCarrier === 'string' ? raw.lastMileCarrier : undefined,
      lastTrackNumber: typeof raw.lastTrackNumber === 'string' ? raw.lastTrackNumber : undefined,
    };
  },
};

/** Normaliza uma variação da CJ (aceita os dois formatos da API). */
export function normalizeSku(raw: Record<string, unknown>): CJProductSku {
  const priceUsd = Number(raw.variantSellPrice ?? raw.sellprice ?? raw.price ?? 0);
  return {
    vid: String(raw.vid ?? raw.id ?? ''),
    skuId: String(raw.variantSku ?? raw.sku ?? ''),
    skuAttr:
      typeof (raw.variantNameEn ?? raw.nameen) === 'string'
        ? String(raw.variantNameEn ?? raw.nameen)
        : undefined,
    priceCents: usdToBrlCents(priceUsd),
    priceUsd,
    stock: Number(raw.totalInventory ?? raw.inventory ?? raw.stock ?? 0),
    weightGrams:
      raw.variantWeight != null
        ? Number(raw.variantWeight)
        : raw.packweight != null
          ? Number(raw.packweight)
          : undefined,
    image:
      typeof (raw.variantImage ?? raw.img) === 'string'
        ? String(raw.variantImage ?? raw.img)
        : undefined,
  };
}

/** Remove tags HTML da descrição (a CJ devolve descrição em HTML). */
function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 2000);
}

/**
 * Normaliza o payload de produto da CJ para CJProduct.
 * A API tem DOIS formatos: o GET /product/query (camelCase: pid,
 * productNameEn, productSku, bigImage, productImageSet, variants[])
 * e o POST /product/productDetail/query (minúsculas: id, nameen,
 * sellprice, bigimg, stanProducts[]). O normalizador aceita os dois.
 * Preços chegam em USD e são convertidos para centavos de BRL.
 */
export function normalizeProduct(raw: Record<string, unknown>, fallbackId: string): CJProduct {
  const p = (raw.product ?? raw.data ?? raw) as Record<string, unknown>;
  const variantsRaw = Array.isArray(p.variants)
    ? p.variants
    : Array.isArray(p.stanProducts)
      ? p.stanProducts
      : [];
  const skus: CJProductSku[] = variantsRaw.map((v) => normalizeSku(v as Record<string, unknown>));
  const imagesRaw = p.productImageSet ?? p.newImgList ?? p.img;
  const images: string[] = Array.isArray(imagesRaw)
    ? (imagesRaw as unknown[]).map(String).filter(Boolean)
    : typeof p.bigImage === 'string'
      ? [p.bigImage]
      : typeof p.bigimg === 'string'
        ? [p.bigimg]
        : [];
  const priceUsd =
    skus.length > 0
      ? Math.min(...skus.map((s) => s.priceUsd))
      : Number(p.sellPrice ?? p.sellprice ?? 0);
  const stock =
    skus.length > 0
      ? skus.reduce((sum, s) => sum + s.stock, 0)
      : Number(p.totalInventory ?? 0);
  const description =
    typeof (p.description ?? p.descricao) === 'string'
      ? stripHtml(String(p.description ?? p.descricao))
      : undefined;
  return {
    productId: String(p.pid ?? p.productId ?? p.id ?? p.productSku ?? fallbackId),
    title: String(p.productNameEn ?? p.nameen ?? p.nameEn ?? 'Produto sem título'),
    description: description && description.length > 0 ? description : undefined,
    images,
    priceCents: usdToBrlCents(priceUsd),
    priceUsd,
    stock,
    supplierId:
      typeof (p.supplier ?? p.supplier_id ?? p.supplierId) === 'string' &&
      String(p.supplier ?? p.supplier_id ?? p.supplierId).length > 0
        ? String(p.supplier ?? p.supplier_id ?? p.supplierId)
        : undefined,
    supplierName:
      typeof (p.supplierName ?? p.supplierNameEn) === 'string'
        ? String(p.supplierName ?? p.supplierNameEn)
        : undefined,
    categoryId:
      typeof (p.categoryId ?? p.categoryid) === 'string'
        ? String(p.categoryId ?? p.categoryid)
        : undefined,
    categoryName:
      typeof (p.categoryName ?? p.category) === 'string'
        ? String(p.categoryName ?? p.category)
        : undefined,
    ordersCount:
      p.orderCount != null
        ? Number(p.orderCount)
        : p.soldOut != null
          ? Number(p.soldOut)
          : undefined,
    weightGrams:
      p.productWeight != null
        ? Number(p.productWeight)
        : p.weight != null
          ? Number(p.weight)
          : undefined,
    skus,
  };
}
