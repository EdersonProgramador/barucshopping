import { ApiError } from '../../utils/api-error';
import { env } from '../../config/env';

/**
 * Dropify (dropify.com.br) — dropshipping nacional, cliente da API JSON/REST.
 *
 * O QUE É A DROPIFY (verificado em 09/12/2026):
 *   - Atacadista digital brasileiro (DROPIFY S.A., CNPJ 41.913.041/0001-56),
 *     catálogo com 4.000+ produtos de marcas nacionais (Philco, Britânia,
 *     Multilaser, Tramontina, Pais & Filhos, Big Star), estoque no Brasil,
 *     sem pedido mínimo, operação com carteira virtual pré-paga.
 *   - A API JSON/REST existe e cobre (página "Seja um Integrador",
 *     https://dropify.com.br/seja-integrador): Controle de Pedidos,
 *     Cálculo de Frete, Estoque por usuário, Preço dos produtos por
 *     usuário, Produtos & Categorias, Envio/Recebimento de Notas Fiscais,
 *     Envio/Recebimento de Etiquetas e Webhooks.
 *   - Para usar a API como integrador é preciso homologação: CNPJ válido
 *     (MEI aceito), 2+ anos de experiência com desenvolvimento, portfólio
 *     e assinatura do termo de homologação — contato com a equipe comercial.
 *     Não há custo para o integrador usar a API; o lojista paga a
 *     mensalidade do plano + os produtos.
 *   - Para o LOJISTA, o acesso à API aparece a partir do plano Start
 *     (R$ 249/mês, fidelidade de 12 meses). O plano Experience (R$ 149/mês)
 *     NÃO lista acesso à API. Fonte: https://dropify.com.br/llms-full.txt
 *     (atualizado em 02/11/2025), acessado em 09/12/2026.
 *   - Requisitos do lojista: CNPJ ativo + Inscrição Estadual (MEI com
 *     atividades de comércio varejista — Classe 47 — aceito, com
 *     certificado digital), emissão de NF-e obrigatória, carteira pré-paga.
 *
 * ⚠️ A CONFIRMAR NO PAINEL DA DROPIFY — a documentação da API NÃO é
 * pública: a página https://dropify.com.br/api tem apenas um botão
 * "Acessar documentação" que leva ao painel do lojista
 * (https://app.dropify.com.br, exige login). Por isso NENHUM dos itens
 * abaixo pôde ser confirmado em fonte pública em 09/12/2026:
 *   - a URL base da API (DROPIFY_API_BASE_URL é configurável por env e
 *     NÃO tem valor padrão neste cliente);
 *   - os caminhos dos endpoints (constante ENDPOINTS abaixo — valores
 *     provisórios em estilo REST, a corrigir após ler a documentação
 *     dentro do painel);
 *   - o esquema de autenticação (o cliente usa `Authorization: Bearer
 *     <token>` como hipótese provisória — pode ser outro cabeçalho, ex.
 *     `X-API-Key`; confirmar no painel);
 *   - os nomes exatos dos campos de request/response (os normalizadores
 *     abaixo leem vários apelidos de campo e toleram variações, mas o
 *     formato real só se confirma com a documentação do painel).
 * NÃO faça chamadas reais antes de confirmar esses 4 pontos e corrigir
 * este arquivo. Nenhuma conta foi criada e nenhum produto foi cadastrado.
 *
 * ATENÇÃO — NÃO CONFUNDIR: existem outras empresas chamadas "Dropify"
 * (dropify.shop — plataforma internacional de COD, em USD; dropify.dev —
 * ferramenta de fila virtual; dropify.cloud — MCP de merch). Esta
 * integração é SOMENTE com a brasileira dropify.com.br.
 *
 * SECURITY: credenciais só por variável de ambiente. Nunca são logadas,
 * nunca retornadas em resposta e nunca gravadas no banco.
 */

export interface DropifyProductSku {
  skuId: string;
  skuAttr?: string;
  /** Preço de custo ao lojista, em centavos (BRL). */
  priceCents: number;
  stock: number;
}

export interface DropifyProduct {
  productId: string;
  title: string;
  description?: string;
  images: string[];
  /** Menor preço de custo entre as variações, em centavos (BRL). */
  priceCents: number;
  stock: number;
  brand?: string;
  gtin?: string;
  /** Peso em gramas, quando informado (usado no cálculo de frete). */
  weightGrams?: number;
  skus: DropifyProductSku[];
}

export interface DropifyFreightOption {
  serviceName: string;
  /** Prazo de entrega em dias. */
  deliveryDaysMin: number;
  deliveryDaysMax: number;
  /** Frete em centavos (0 = grátis). */
  freightCents: number;
  trackingAvailable: boolean;
}

export interface DropifyFreightQuoteInput {
  /** CEP de destino (só dígitos). */
  zipCode: string;
  items: { productId: string; skuId?: string; quantity: number }[];
}

export interface DropifyOrderLine {
  productId: string;
  skuId: string;
  quantity: number;
}

export interface DropifyCreateOrderInput {
  outOrderId: string; // nosso código local do pedido, para correlação
  lines: DropifyOrderLine[];
  shipTo: {
    name: string;
    /** CPF do destinatário — a NF-e é obrigatória na Dropify; confirmar no painel se vai no payload do pedido. */
    cpf?: string;
    country: string;
    state: string;
    city: string;
    address: string;
    zip: string;
    phone: string;
  };
  freightServiceName?: string;
}

export interface DropifyOrderResult {
  dropifyOrderId: string;
  status: string;
  trackingNumber?: string;
  carrier?: string;
}

/**
 * Caminhos dos endpoints — A CONFIRMAR NO PAINEL DA DROPIFY.
 * Valores provisórios em estilo REST; corrija cada um após ler a
 * documentação em https://app.dropify.com.br. Não use em produção
 * antes dessa confirmação.
 */
export const DROPIFY_ENDPOINTS = {
  listProducts: '/products',
  getProduct: '/products/{id}',
  listCategories: '/categories',
  freightQuote: '/freight/quote',
  createOrder: '/orders',
  getOrder: '/orders/{id}',
} as const;

export function isDropifyConfigured(): boolean {
  return Boolean(env.DROPIFY_API_BASE_URL && env.DROPIFY_API_TOKEN);
}

function assertConfigured(): void {
  if (!isDropifyConfigured()) {
    throw new ApiError(
      503,
      'Integração Dropify não configurada: defina DROPIFY_API_BASE_URL e DROPIFY_API_TOKEN nas variáveis de ambiente (veja server/src/modules/dropshipping/README.md).',
    );
  }
}

function assertEnabled(): void {
  if (!env.DROPIFY_ENABLED) {
    throw new ApiError(
      503,
      'Dropshipping via Dropify está desativado: defina DROPIFY_ENABLED=true nas variáveis de ambiente.',
    );
  }
}

function assertEndpointsConfirmed(): void {
  // Trava de segurança: os endpoints ainda são provisórios (a documentação
  // da API não é pública). Quando os caminhos reais forem confirmados no
  // painel da Dropify e corrigidos em DROPIFY_ENDPOINTS, apague esta
  // função e suas chamadas — até lá, nenhuma chamada real sai daqui.
  throw new ApiError(
    503,
    'Endpoints da Dropify ainda não confirmados: a documentação da API fica dentro do painel do lojista (https://app.dropify.com.br). Confirme a URL base, os caminhos dos endpoints, o esquema de autenticação e os campos de request/response, corrija DROPIFY_ENDPOINTS em dropify.client.ts e remova a trava assertEndpointsConfirmed().',
  );
}

export const dropifyClient = {
  isConfigured: isDropifyConfigured,

  /**
   * Chamada genérica à API JSON/REST da Dropify.
   * Autenticação provisória: `Authorization: Bearer <token>`
   * — A CONFIRMAR NO PAINEL DA DROPIFY (pode ser outro cabeçalho).
   */
  async call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    assertConfigured();
    assertEnabled();
    assertEndpointsConfirmed();

    const baseUrl = (env.DROPIFY_API_BASE_URL as string).replace(/\/$/, '');
    const token = env.DROPIFY_API_TOKEN as string;

    let res: Response;
    try {
      res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          // Esquema de autenticação A CONFIRMAR NO PAINEL DA DROPIFY.
          Authorization: `Bearer ${token}`,
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch (err) {
      // Nunca incluir o token no erro; só o caminho chamado.
      throw new ApiError(502, `Falha de rede ao chamar Dropify (${path}): ${(err as Error).message}`);
    }
    if (!res.ok) {
      throw new ApiError(502, `Dropify respondeu HTTP ${res.status} para ${path}`);
    }
    const json = (await res.json()) as { error?: { message?: string; code?: string }; message?: string };
    if (json.error) {
      throw new ApiError(502, `Dropify recusou ${path}: ${json.error.message ?? json.error.code ?? 'erro desconhecido'}`);
    }
    return json as T;
  },

  /** Lista/busca produtos do catálogo. Retorna o payload bruto — o mapeamento acontece no serviço. */
  async searchProducts(keywords: string, page = 1): Promise<unknown> {
    const query = new URLSearchParams({ search: keywords, page: String(page), limit: '20' });
    return this.call('GET', `${DROPIFY_ENDPOINTS.listProducts}?${query}`);
  },

  async getProduct(productId: string): Promise<DropifyProduct> {
    const raw = await this.call<Record<string, unknown>>(
      'GET',
      DROPIFY_ENDPOINTS.getProduct.replace('{id}', encodeURIComponent(productId)),
    );
    return normalizeProduct(raw, productId);
  },

  /**
   * Cotação de frete para um CEP de destino.
   * A Dropify tem frete próprio ("Cálculo de Frete" na API) — o valor e o
   * prazo entram no custo do pedido e devem ser considerados na margem.
   */
  async getFreightQuote(input: DropifyFreightQuoteInput): Promise<DropifyFreightOption[]> {
    const raw = await this.call<{ options?: unknown[] }>('POST', DROPIFY_ENDPOINTS.freightQuote, {
      zip_code: input.zipCode,
      items: input.items.map((i) => ({
        product_id: i.productId,
        ...(i.skuId ? { sku_id: i.skuId } : {}),
        quantity: i.quantity,
      })),
    });
    const options = Array.isArray(raw.options) ? raw.options : [];
    return options.map((o) => {
      const opt = o as Record<string, unknown>;
      return {
        serviceName: String(opt.service_name ?? opt.serviceName ?? 'Dropify'),
        deliveryDaysMin: Number(opt.delivery_days_min ?? opt.deliveryDaysMin ?? 0),
        deliveryDaysMax: Number(opt.delivery_days_max ?? opt.deliveryDaysMax ?? 0),
        freightCents: Math.round(Number(opt.freight ?? opt.price ?? 0) * 100),
        trackingAvailable: Boolean(opt.tracking_available ?? true),
      };
    });
  },

  /**
   * Cria um pedido na Dropify.
   * A Dropify opera com CARTEIRA VIRTUAL PRÉ-PAGA: o pedido só é aprovado
   * se houver saldo suficiente na carteira do lojista. Sem saldo, o pedido
   * não é aprovado — confira o saldo antes de enviar o pedido.
   * A NF-e é obrigatória — confirmar no painel se o CPF do destinatário
   * vai neste payload ou se a Dropify emite a nota com os dados do pedido.
   */
  async createOrder(input: DropifyCreateOrderInput): Promise<DropifyOrderResult> {
    const raw = await this.call<Record<string, unknown>>('POST', DROPIFY_ENDPOINTS.createOrder, {
      external_order_id: input.outOrderId,
      items: input.lines.map((l) => ({ product_id: l.productId, sku_id: l.skuId, quantity: l.quantity })),
      shipping_address: {
        name: input.shipTo.name,
        ...(input.shipTo.cpf ? { cpf: input.shipTo.cpf } : {}),
        country: input.shipTo.country,
        state: input.shipTo.state,
        city: input.shipTo.city,
        address: input.shipTo.address,
        zip_code: input.shipTo.zip,
        phone: input.shipTo.phone,
      },
      ...(input.freightServiceName ? { freight_service: input.freightServiceName } : {}),
    });
    return {
      dropifyOrderId: String(raw.order_id ?? raw.id ?? raw.dropify_order_id ?? ''),
      status: String(raw.status ?? 'PENDING'),
      trackingNumber: raw.tracking_number ? String(raw.tracking_number) : undefined,
      carrier: raw.carrier ? String(raw.carrier) : undefined,
    };
  },

  /** Status + rastreio de um pedido. */
  async getOrder(dropifyOrderId: string): Promise<DropifyOrderResult> {
    const raw = await this.call<Record<string, unknown>>(
      'GET',
      DROPIFY_ENDPOINTS.getOrder.replace('{id}', encodeURIComponent(dropifyOrderId)),
    );
    return {
      dropifyOrderId,
      status: String(raw.status ?? 'UNKNOWN'),
      trackingNumber: raw.tracking_number ? String(raw.tracking_number) : undefined,
      carrier: raw.carrier ? String(raw.carrier) : undefined,
    };
  },
};

/**
 * Normaliza o payload de produto da Dropify para DropifyProduct.
 * Os nomes exatos dos campos são A CONFIRMAR NO PAINEL DA DROPIFY —
 * o normalizador lê vários apelidos prováveis (id/codigo, nome/title,
 * preco/price, estoque/stock etc.) e tolera variações de formato.
 * Valores chegam em reais (decimal) e são convertidos para centavos
 * inteiros, como no resto do código.
 */
export function normalizeProduct(raw: Record<string, unknown>, fallbackId: string): DropifyProduct {
  const p = (raw.product ?? raw.data ?? raw) as Record<string, unknown>;
  const toCents = (v: unknown): number => Math.round(Number(v ?? 0) * 100);
  const skusRaw = Array.isArray(p.skus)
    ? p.skus
    : Array.isArray(p.variations)
      ? p.variations
      : Array.isArray(p.variants)
        ? p.variants
        : [];
  const skus: DropifyProductSku[] = skusRaw.map((s) => {
    const sku = s as Record<string, unknown>;
    return {
      skuId: String(sku.sku_id ?? sku.skuId ?? sku.id ?? sku.codigo ?? ''),
      skuAttr: sku.sku_attr ? String(sku.sku_attr) : sku.variation ? String(sku.variation) : undefined,
      priceCents: toCents(sku.price ?? sku.preco ?? sku.sku_price),
      stock: Number(sku.stock ?? sku.estoque ?? sku.inventory ?? sku.quantity ?? 0),
    };
  });
  const imagesRaw = p.images ?? p.imagens ?? p.fotos;
  const images = Array.isArray(imagesRaw)
    ? (imagesRaw as unknown[]).map((i) =>
        typeof i === 'string' ? i : String((i as Record<string, unknown>).url ?? (i as Record<string, unknown>).src ?? ''),
      ).filter(Boolean)
    : typeof p.image === 'string'
      ? [p.image]
      : [];
  const priceCents =
    skus.length > 0 ? Math.min(...skus.map((s) => s.priceCents)) : toCents(p.price ?? p.preco);
  const stock =
    skus.length > 0
      ? skus.reduce((sum, s) => sum + s.stock, 0)
      : Number(p.stock ?? p.estoque ?? 0);
  return {
    productId: String(p.product_id ?? p.productId ?? p.id ?? p.codigo ?? fallbackId),
    title: String(p.title ?? p.nome ?? p.name ?? 'Produto sem título'),
    description:
      typeof (p.description ?? p.descricao) === 'string'
        ? String(p.description ?? p.descricao)
        : undefined,
    images,
    priceCents,
    stock,
    brand: typeof (p.brand ?? p.marca) === 'string' ? String(p.brand ?? p.marca) : undefined,
    gtin: typeof (p.gtin ?? p.ean) === 'string' ? String(p.gtin ?? p.ean) : undefined,
    weightGrams:
      p.weight_grams != null
        ? Number(p.weight_grams)
        : p.peso != null
          ? Math.round(Number(p.peso) * 1000)
          : undefined,
    skus,
  };
}
