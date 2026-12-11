import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import { ApiError } from '../../utils/api-error';
import { slugify } from '../../utils/slugify';
import {
  aliexpressClient,
  AliExpressFreightRateLimitError,
  type AliExpressProduct,
} from './aliexpress.client';
import { dropifyClient, type DropifyProduct } from './dropify.client';
import { cjClient, type CJFreightOption, type CJProduct } from './cj.client';
import { scoreCJSupplier, scoreSupplier } from './supplier.score';

export interface ImportProductInput {
  aliexpressProductId: string;
  categoryId: string;
  /** Markup over supplier cost, percent. Default 100 = sell at 2x cost. */
  markupPercent?: number;
  titleOverride?: string;
  /** If true, the imported product is published immediately. Default false: admin reviews first. */
  publish?: boolean;
}

export interface ImportDropifyProductInput {
  dropifyProductId: string;
  categoryId: string;
  /** Markup over supplier cost, percent. Default 100 = sell at 2x cost. */
  markupPercent?: number;
  titleOverride?: string;
  /** If true, the imported product is published immediately. Default false: admin reviews first. */
  publish?: boolean;
}

export interface ImportCJProductInput {
  cjProductId: string;
  categoryId: string;
  /** Markup over supplier cost, percent. Default 100 = sell at 2x cost. */
  markupPercent?: number;
  titleOverride?: string;
  /** If true, the imported product is published immediately. Default false: admin reviews first. */
  publish?: boolean;
}

function toSellingPrice(costCents: number, markupPercent: number): number {
  return Math.max(1, Math.round(costCents * (1 + markupPercent / 100)));
}

/** CEP de destino padrão nas cotações de frete CJ (CEP da loja, Ananindeua/PA). */
export const CJ_QUOTE_ZIP = '67033-215';
/** Score mínimo para importar um produto CJ (ver scoreCJSupplier). */
export const CJ_MIN_SCORE = 95;

/** Shape of an OrderItem with its Product, as loaded by fulfillOrder. */
interface FulfillItem {
  quantity: number;
  price: number;
  product: {
    supplierId: string | null;
    supplierSku: string | null;
    costPrice: number | null;
    aliexpressProductId: string | null;
    dropifyProductId: string | null;
    cjProductId: string | null;
    dropshipEnabled: boolean;
  } | null;
}

function isDropshipItem(item: FulfillItem): boolean {
  return Boolean(item.product?.dropshipEnabled && item.product.aliexpressProductId);
}

function isDropifyItem(item: FulfillItem): boolean {
  return Boolean(item.product?.dropshipEnabled && item.product.dropifyProductId);
}

function isCJItem(item: FulfillItem): boolean {
  return Boolean(item.product?.dropshipEnabled && item.product.cjProductId);
}

export const dropshippingService = {
  /**
   * Imports ONE AliExpress product as a local Product linked to its Supplier.
   * The product is created INACTIVE by default so an admin reviews title,
   * images, price and margin before it appears in the storefront.
   * Only real dropship products appear in the store: the fictitious
   * products are removed (see clearDemoProducts + seed.ts).
   */
  async importProduct(input: ImportProductInput) {
    const markup = input.markupPercent ?? 100;
    if (markup < 0 || markup > 1000) throw ApiError.badRequest('markupPercent deve estar entre 0 e 1000');

    const category = await prisma.category.findUnique({ where: { id: input.categoryId } });
    if (!category) throw ApiError.notFound('Categoria não encontrada');

    const existing = await prisma.product.findFirst({
      where: { aliexpressProductId: input.aliexpressProductId },
    });
    if (existing) throw ApiError.conflict(`Produto ${input.aliexpressProductId} já importado (id local ${existing.id})`);

    const aeProduct: AliExpressProduct = await aliexpressClient.getProduct(input.aliexpressProductId);
    if (aeProduct.skus.length === 0) {
      throw ApiError.badRequest('Produto do AliExpress sem variações (SKU) — não é possível importar');
    }

    // Freight quote is best-effort: if the freight method fails (no delivery
    // to Brazil for this SKU, API error), the import continues without a
    // delivery estimate — the score notes it and the result warns. Blocking
    // the import on freight would hide products that can still be sold with
    // a manually confirmed deadline.
    let logistics: Awaited<ReturnType<typeof aliexpressClient.getLogisticsOptions>> = [];
    let freightRateLimited = false;
    try {
      logistics = await aliexpressClient.getLogisticsOptions(
        input.aliexpressProductId,
        aeProduct.skus[0].skuId,
        'BR',
      );
    } catch (err) {
      // Diagnostic only: log the platform error code/message (no secrets)
      // so a failed freight quote is distinguishable from "no delivery".
      // A per-product rate limit (508) is not missing freight — the quote
      // exists, it just cannot be re-asked right now.
      freightRateLimited = err instanceof AliExpressFreightRateLimitError;
      console.warn(
        '[aliexpress/freight] cotação falhou',
        err instanceof Error ? `${err.name}: ${err.message}`.slice(0, 300) : String(err).slice(0, 300),
      );
      logistics = [];
    }
    const fastest = logistics.length > 0 ? [...logistics].sort((a, b) => a.deliveryDaysMax - b.deliveryDaysMax)[0] : undefined;

    const score = scoreSupplier({
      positiveFeedbackRate: aeProduct.positiveFeedbackRate,
      storeAgeYears: aeProduct.storeAgeYears,
      ordersCount: aeProduct.ordersCount,
      shipsFrom: aeProduct.shipsFrom,
      isChoice: aeProduct.isChoice,
      deliveryDaysMax: fastest?.deliveryDaysMax,
      trackingAvailable: fastest?.trackingAvailable,
    });
    if (score.rejected) {
      throw ApiError.badRequest(
        `Fornecedor reprovado na avaliação (score 0): ${score.reasons.join('; ')}. Escolha outro fornecedor para este produto.`,
      );
    }

    const sellingPrice = toSellingPrice(aeProduct.priceCents, markup);
    const slugBase = slugify(input.titleOverride ?? aeProduct.title).slice(0, 100) || 'produto';
    const slug = `${slugBase}-${aeProduct.productId}`.slice(0, 140);

    const product = await prisma.$transaction(async (tx) => {
      const supplier = await tx.supplier.upsert({
        where: { aliexpressStoreId: aeProduct.storeId },
        update: {
          name: aeProduct.storeName,
          positiveFeedbackRate: aeProduct.positiveFeedbackRate ?? null,
          storeAgeYears: aeProduct.storeAgeYears ?? null,
          ordersCount: aeProduct.ordersCount ?? null,
          shipsFrom: aeProduct.shipsFrom ?? null,
          isChoice: aeProduct.isChoice ?? false,
          score: score.score,
        },
        create: {
          name: aeProduct.storeName,
          aliexpressStoreId: aeProduct.storeId,
          positiveFeedbackRate: aeProduct.positiveFeedbackRate ?? null,
          storeAgeYears: aeProduct.storeAgeYears ?? null,
          ordersCount: aeProduct.ordersCount ?? null,
          shipsFrom: aeProduct.shipsFrom ?? null,
          isChoice: aeProduct.isChoice ?? false,
          score: score.score,
        },
      });

      return tx.product.create({
        data: {
          title: input.titleOverride ?? aeProduct.title,
          slug,
          description: aeProduct.description ?? aeProduct.title,
          price: sellingPrice,
          discount: 0,
          images: aeProduct.images.slice(0, 8),
          categoryId: input.categoryId,
          stock: aeProduct.stock,
          tags: ['dropshipping', 'aliexpress'],
          isFeatured: false,
          isActive: input.publish === true,
          supplierId: supplier.id,
          supplierSku: aeProduct.skus[0].skuId,
          costPrice: aeProduct.priceCents,
          aliexpressProductId: aeProduct.productId,
          dropshipEnabled: true,
        },
        include: { supplier: true },
      });
    });

    const warnings: string[] = [];
    if (score.score < 70) {
      warnings.push(
        `Score do fornecedor ${score.score} (abaixo do recomendado 70): ${score.reasons.join('; ')}`,
      );
    }
    if (logistics.length === 0) {
      warnings.push(
        freightRateLimited
          ? 'Limite de cotações de frete atingido para este produto — o frete existe, mas a plataforma limita consultas repetidas; tente de novo em alguns minutos antes de publicar.'
          : 'Frete não cotado para o Brasil — confirme o prazo e o custo de envio antes de publicar.',
      );
    }

    return {
      product,
      supplierScore: score,
      costCents: aeProduct.priceCents,
      sellingPriceCents: sellingPrice,
      marginCents: sellingPrice - aeProduct.priceCents,
      warning: warnings.length > 0 ? warnings.join(' ') : null,
    };
  },

  /**
   * Seller evaluation BEFORE importing: fetches the full product, quotes
   * freight to Brazil and scores the supplier — exactly the evaluation the
   * import runs — but writes nothing to the database and creates no product.
   * Used by the AliExpress search page ("Avaliar vendedor") so the admin
   * can compare suppliers before choosing what to import.
   */
  async previewAliExpressProduct(aliexpressProductId: string) {
    const aeProduct: AliExpressProduct = await aliexpressClient.getProduct(aliexpressProductId);
    if (aeProduct.skus.length === 0) {
      throw ApiError.badRequest('Produto do AliExpress sem variações (SKU) — não é possível avaliar');
    }

    let logistics: Awaited<ReturnType<typeof aliexpressClient.getLogisticsOptions>> = [];
    let freightRateLimited = false;
    try {
      logistics = await aliexpressClient.getLogisticsOptions(
        aliexpressProductId,
        aeProduct.skus[0].skuId,
        'BR',
      );
    } catch (err) {
      // A per-product rate limit (508) is not missing freight — the quote
      // exists, it just cannot be re-asked right now.
      freightRateLimited = err instanceof AliExpressFreightRateLimitError;
      console.warn(
        '[aliexpress/freight] cotação falhou (prévia)',
        err instanceof Error ? `${err.name}: ${err.message}`.slice(0, 300) : String(err).slice(0, 300),
      );
      logistics = [];
    }
    const fastest = logistics.length > 0 ? [...logistics].sort((a, b) => a.deliveryDaysMax - b.deliveryDaysMax)[0] : undefined;

    const score = scoreSupplier({
      positiveFeedbackRate: aeProduct.positiveFeedbackRate,
      storeAgeYears: aeProduct.storeAgeYears,
      ordersCount: aeProduct.ordersCount,
      shipsFrom: aeProduct.shipsFrom,
      isChoice: aeProduct.isChoice,
      deliveryDaysMax: fastest?.deliveryDaysMax,
      trackingAvailable: fastest?.trackingAvailable,
    });

    const warnings: string[] = [];
    if (score.rejected) {
      warnings.push(`Fornecedor reprovado na avaliação: ${score.reasons.join('; ')}`);
    } else if (score.score < 70) {
      warnings.push(`Score do fornecedor ${score.score} (abaixo do recomendado 70): ${score.reasons.join('; ')}`);
    }
    if (logistics.length === 0) {
      warnings.push(
        freightRateLimited
          ? 'Limite de cotações de frete atingido para este produto — o frete existe, mas a plataforma limita consultas repetidas; tente de novo em alguns minutos antes de importar.'
          : 'Frete não cotado para o Brasil — confirme o prazo e o custo de envio antes de importar.',
      );
    }

    return {
      product: {
        id: aeProduct.productId,
        title: aeProduct.title,
        image: aeProduct.images[0] ?? null,
        costCents: aeProduct.priceCents,
        stock: aeProduct.stock,
        storeId: aeProduct.storeId,
        storeName: aeProduct.storeName,
        shipsFrom: aeProduct.shipsFrom ?? null,
        isChoice: aeProduct.isChoice,
        positiveFeedbackRate: aeProduct.positiveFeedbackRate ?? null,
        ordersCount: aeProduct.ordersCount ?? null,
      },
      supplierScore: score,
      logistics,
      warning: warnings.length > 0 ? warnings.join(' ') : null,
    };
  },

  /** Re-reads supplier stock/price for one imported product and updates it locally. */
  async syncStock(productId: string) {
    const product = await prisma.product.findUnique({ where: { id: productId } });
    if (!product) throw ApiError.notFound('Produto não encontrado');
    if (!product.aliexpressProductId) {
      throw ApiError.badRequest('Produto não é de dropshipping (sem aliexpressProductId)');
    }
    const aeProduct = await aliexpressClient.getProduct(product.aliexpressProductId);
    const updated = await prisma.product.update({
      where: { id: productId },
      data: {
        stock: aeProduct.stock,
        costPrice: aeProduct.priceCents,
        // Keep the selling price as-is: repricing is a deliberate admin decision.
      },
    });
    return { product: updated, supplierStock: aeProduct.stock, supplierCostCents: aeProduct.priceCents };
  },

  /**
   * MANUAL fulfillment only. Creates the supplier order(s) on AliExpress for a
   * PAID local order whose items are dropshipping products, and records the
   * DropshipOrder rows with the AliExpress order id + tracking (when returned).
   *
   * NOT called automatically from checkout (see the TODO hook in
   * order.service.ts). An admin triggers it after confirming the payment is
   * real — the current checkout uses a simulated payment gateway.
   *
   * The AliExpress order is created UNPAID: it must be paid inside the
   * AliExpress account (edersoncronogramadiario@gmail.com) before shipping.
   */
  async fulfillOrder(orderId: string) {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        user: { select: { name: true, email: true } },
        items: { include: { product: { include: { supplier: true } } } },
        dropshipOrders: true,
      },
    });
    if (!order) throw ApiError.notFound('Pedido não encontrado');
    if (order.status !== 'PAID') {
      throw ApiError.badRequest(`Pedido ${order.code} está ${order.status} — só pedidos PAID podem ser enviados ao fornecedor`);
    }
    if (order.dropshipOrders.length > 0) {
      throw ApiError.conflict(`Pedido ${order.code} já foi enviado ao fornecedor`);
    }

    const address = order.shippingAddress as Record<string, unknown>;
    const phone = typeof address.phone === 'string' ? address.phone : '';
    if (!phone) {
      throw ApiError.badRequest(
        'Telefone do destinatário não cadastrado no endereço de entrega — o AliExpress exige telefone para criar o pedido. Cadastre o telefone no endereço antes de enviar ao fornecedor.',
      );
    }

    // Nome do destinatário: da conta (pedido logado) ou de guestName
    // (pedido de visitante, sem conta).
    const recipientName = order.user?.name ?? order.guestName ?? '';
    if (!recipientName) {
      throw ApiError.badRequest(
        'Nome do destinatário não encontrado no pedido — não é possível enviar ao fornecedor.',
      );
    }

    const items = order.items as FulfillItem[];
    const dropshipItems = items.filter(isDropshipItem);
    if (dropshipItems.length === 0) {
      throw ApiError.badRequest('Pedido não tem itens de dropshipping');
    }
    if (dropshipItems.length !== order.items.length) {
      throw ApiError.badRequest(
        'Pedido misto (itens de dropshipping + itens de estoque próprio) — separe os pedidos antes de enviar ao fornecedor',
      );
    }

    // Group lines by supplier: one AliExpress order per supplier.
    const bySupplier = new Map<string, FulfillItem[]>();
    for (const item of dropshipItems) {
      const key = item.product!.supplierId ?? 'unknown';
      const list = bySupplier.get(key) ?? [];
      list.push(item);
      bySupplier.set(key, list);
    }

    const created = [];
    for (const [supplierId, items] of bySupplier) {
      const result = await aliexpressClient.createOrder({
        outOrderId: `${order.code}-${supplierId.slice(0, 8)}`,
        lines: items.map((i) => ({
          productId: i.product!.aliexpressProductId as string,
          skuId: i.product!.supplierSku ?? '',
          quantity: i.quantity,
        })),
        shipTo: {
          name: recipientName,
          country: 'BR',
          state: String(address.state ?? ''),
          city: String(address.city ?? ''),
          address: `${String(address.street ?? '')}, ${String(address.number ?? '')}${address.complement ? ` - ${address.complement}` : ''} - ${String(address.district ?? '')}`,
          zip: String(address.zipCode ?? ''),
          phone,
        },
      });

      const totalCost = items.reduce(
        (sum: number, i: FulfillItem) => sum + (i.product!.costPrice ?? i.price) * i.quantity,
        0,
      );
      const row = await prisma.dropshipOrder.create({
        data: {
          orderId: order.id,
          supplierId,
          aliexpressOrderId: result.aliexpressOrderId,
          status: result.status,
          trackingNumber: result.trackingNumber ?? null,
          carrier: result.carrier ?? null,
          costCents: totalCost,
        },
      });
      created.push(row);
    }

    const updatedOrder = await prisma.order.update({
      where: { id: order.id },
      data: { status: 'PROCESSING' },
      include: { dropshipOrders: true },
    });
    return { order: updatedOrder, dropshipOrders: created };
  },

  /** Refreshes tracking/status of a DropshipOrder from AliExpress. */
  async syncTracking(dropshipOrderId: string) {
    const row = await prisma.dropshipOrder.findUnique({ where: { id: dropshipOrderId } });
    if (!row) throw ApiError.notFound('Pedido de dropshipping não encontrado');
    if (!row.aliexpressOrderId) {
      throw ApiError.badRequest('Pedido de dropshipping sem aliexpressOrderId — não é um pedido AliExpress (use o rastreio Dropify)');
    }
    const result = await aliexpressClient.getOrder(row.aliexpressOrderId);
    return prisma.dropshipOrder.update({
      where: { id: row.id },
      data: {
        status: result.status,
        trackingNumber: result.trackingNumber ?? row.trackingNumber,
        carrier: result.carrier ?? row.carrier,
      },
    });
  },

  // -------------------------------------------------------------------------
  // Dropify (dropshipping nacional) — mesma interface, outro fornecedor.
  // A documentação da API não é pública: endpoints, autenticação e campos
  // são "a confirmar no painel da Dropify" (ver dropify.client.ts). Nenhuma
  // chamada real sai daqui até essa confirmação (trava em dropify.client).
  // -------------------------------------------------------------------------

  /**
   * Imports ONE Dropify product as a local Product linked to the Dropify
   * supplier (single row, name "Dropify"). Created INACTIVE by default so
   * an admin reviews title, images, price and margin before it appears.
   *
   * Differences vs AliExpress:
   * - No supplier score: the Dropify score (supplier.score.ts) is
   *   AliExpress-specific. Dropify is a national platform with validated
   *   suppliers; the supplier row is created with score null.
   * - No freight quote at import: freight needs the destination CEP and is
   *   quoted per order (getFreightQuote). The selling price here covers
   *   cost + markup only — include an average freight in the markup or
   *   charge freight at checkout so the margin survives.
   * - Price returned by Dropify is the merchant's cost ("preço por
   *   usuário"), in BRL.
   */
  async importDropifyProduct(input: ImportDropifyProductInput) {
    const markup = input.markupPercent ?? 100;
    if (markup < 0 || markup > 1000) throw ApiError.badRequest('markupPercent deve estar entre 0 e 1000');

    const category = await prisma.category.findUnique({ where: { id: input.categoryId } });
    if (!category) throw ApiError.notFound('Categoria não encontrada');

    const existing = await prisma.product.findFirst({
      where: { dropifyProductId: input.dropifyProductId },
    });
    if (existing) throw ApiError.conflict(`Produto ${input.dropifyProductId} já importado (id local ${existing.id})`);

    const dfProduct: DropifyProduct = await dropifyClient.getProduct(input.dropifyProductId);

    const sellingPrice = toSellingPrice(dfProduct.priceCents, markup);
    const slugBase = slugify(input.titleOverride ?? dfProduct.title).slice(0, 100) || 'produto';
    const slug = `${slugBase}-dropify-${dfProduct.productId}`.slice(0, 140);

    const product = await prisma.$transaction(async (tx) => {
      const supplier = await tx.supplier.upsert({
        where: { dropifySupplierCode: 'dropify' },
        update: { name: 'Dropify' },
        create: {
          name: 'Dropify',
          aliexpressStoreId: null,
          dropifySupplierCode: 'dropify',
          score: null,
        },
      });

      return tx.product.create({
        data: {
          title: input.titleOverride ?? dfProduct.title,
          slug,
          description: dfProduct.description ?? dfProduct.title,
          price: sellingPrice,
          discount: 0,
          images: dfProduct.images.slice(0, 8),
          categoryId: input.categoryId,
          stock: dfProduct.stock,
          tags: ['dropshipping', 'dropify'],
          isFeatured: false,
          isActive: input.publish === true,
          supplierId: supplier.id,
          supplierSku: dfProduct.skus[0]?.skuId ?? dfProduct.productId,
          costPrice: dfProduct.priceCents,
          dropifyProductId: dfProduct.productId,
          dropshipEnabled: true,
        },
        include: { supplier: true },
      });
    });

    return {
      product,
      supplierScore: null,
      costCents: dfProduct.priceCents,
      sellingPriceCents: sellingPrice,
      marginCents: sellingPrice - dfProduct.priceCents,
      warning:
        'Frete Dropify não incluído no custo: o frete é cotado por pedido (CEP de destino). Inclua uma margem para o frete ou cobre o frete no checkout.',
    };
  },

  /** Re-reads Dropify stock/price for one imported product and updates it locally. */
  async syncDropifyStock(productId: string) {
    const product = await prisma.product.findUnique({ where: { id: productId } });
    if (!product) throw ApiError.notFound('Produto não encontrado');
    if (!product.dropifyProductId) {
      throw ApiError.badRequest('Produto não é de dropshipping Dropify (sem dropifyProductId)');
    }
    const dfProduct = await dropifyClient.getProduct(product.dropifyProductId);
    const updated = await prisma.product.update({
      where: { id: productId },
      data: {
        stock: dfProduct.stock,
        costPrice: dfProduct.priceCents,
        // Keep the selling price as-is: repricing is a deliberate admin decision.
      },
    });
    return { product: updated, supplierStock: dfProduct.stock, supplierCostCents: dfProduct.priceCents };
  },

  /**
   * MANUAL fulfillment only, via Dropify. Creates ONE Dropify order for a
   * PAID local order whose items are all Dropify dropshipping products
   * (Dropify is a single supplier — no grouping by supplier needed).
   *
   * NOT called automatically from checkout. An admin triggers it after
   * confirming the payment is real — the current checkout uses a simulated
   * payment gateway.
   *
   * Dropify works with a PREPAID VIRTUAL WALLET: the order is only approved
   * if the merchant's wallet has enough balance. Check the wallet balance
   * in the Dropify panel before fulfilling — an order without balance is
   * not approved. NF-e is mandatory: the recipient's CPF may be required
   * in the order payload (confirm in the panel; see dropify.client.ts).
   */
  async fulfillDropifyOrder(orderId: string) {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        user: { select: { name: true, email: true } },
        items: { include: { product: { include: { supplier: true } } } },
        dropshipOrders: true,
      },
    });
    if (!order) throw ApiError.notFound('Pedido não encontrado');
    if (order.status !== 'PAID') {
      throw ApiError.badRequest(`Pedido ${order.code} está ${order.status} — só pedidos PAID podem ser enviados ao fornecedor`);
    }
    if (order.dropshipOrders.length > 0) {
      throw ApiError.conflict(`Pedido ${order.code} já foi enviado ao fornecedor`);
    }

    const address = order.shippingAddress as Record<string, unknown>;
    const phone = typeof address.phone === 'string' ? address.phone : '';
    if (!phone) {
      throw ApiError.badRequest(
        'Telefone do destinatário não cadastrado no endereço de entrega — a Dropify exige telefone para criar o pedido. Cadastre o telefone no endereço antes de enviar ao fornecedor.',
      );
    }

    // Nome do destinatário: da conta (pedido logado) ou de guestName
    // (pedido de visitante, sem conta).
    const recipientName = order.user?.name ?? order.guestName ?? '';
    if (!recipientName) {
      throw ApiError.badRequest(
        'Nome do destinatário não encontrado no pedido — não é possível enviar ao fornecedor.',
      );
    }

    const items = order.items as FulfillItem[];
    const dropifyItems = items.filter(isDropifyItem);
    if (dropifyItems.length === 0) {
      throw ApiError.badRequest('Pedido não tem itens de dropshipping Dropify');
    }
    if (dropifyItems.length !== order.items.length) {
      throw ApiError.badRequest(
        'Pedido misto (itens Dropify + outros itens) — separe os pedidos antes de enviar ao fornecedor',
      );
    }

    const supplierId = dropifyItems[0].product!.supplierId ?? 'unknown';
    const result = await dropifyClient.createOrder({
      outOrderId: `${order.code}-dropify`,
      lines: dropifyItems.map((i) => ({
        productId: i.product!.dropifyProductId as string,
        skuId: i.product!.supplierSku ?? '',
        quantity: i.quantity,
      })),
      shipTo: {
        name: recipientName,
        ...(typeof address.cpf === 'string' ? { cpf: address.cpf } : {}),
        country: 'BR',
        state: String(address.state ?? ''),
        city: String(address.city ?? ''),
        address: `${String(address.street ?? '')}, ${String(address.number ?? '')}${address.complement ? ` - ${address.complement}` : ''} - ${String(address.district ?? '')}`,
        zip: String(address.zipCode ?? ''),
        phone,
      },
    });

    const totalCost = dropifyItems.reduce(
      (sum: number, i: FulfillItem) => sum + (i.product!.costPrice ?? i.price) * i.quantity,
      0,
    );
    const row = await prisma.dropshipOrder.create({
      data: {
        orderId: order.id,
        supplierId,
        source: 'dropify',
        aliexpressOrderId: null,
        dropifyOrderId: result.dropifyOrderId,
        status: result.status,
        trackingNumber: result.trackingNumber ?? null,
        carrier: result.carrier ?? null,
        costCents: totalCost,
      },
    });

    const updatedOrder = await prisma.order.update({
      where: { id: order.id },
      data: { status: 'PROCESSING' },
      include: { dropshipOrders: true },
    });
    return { order: updatedOrder, dropshipOrders: [row] };
  },

  /** Refreshes tracking/status of a Dropify DropshipOrder. */
  async syncDropifyTracking(dropshipOrderId: string) {
    const row = await prisma.dropshipOrder.findUnique({ where: { id: dropshipOrderId } });
    if (!row) throw ApiError.notFound('Pedido de dropshipping não encontrado');
    if (!row.dropifyOrderId) {
      throw ApiError.badRequest('Pedido de dropshipping sem dropifyOrderId — não é um pedido Dropify (use o rastreio AliExpress)');
    }
    const result = await dropifyClient.getOrder(row.dropifyOrderId);
    return prisma.dropshipOrder.update({
      where: { id: row.id },
      data: {
        status: result.status,
        trackingNumber: result.trackingNumber ?? row.trackingNumber,
        carrier: result.carrier ?? row.carrier,
      },
    });
  },

  // -------------------------------------------------------------------------
  // CJ Dropshipping (Open API 2.0) — 2ª fonte internacional, mesma
  // interface dos outros fornecedores. Documentação PÚBLICA e confirmada
  // (ver cj.client.ts): auth por API Key, produtos em USD (convertidos
  // para BRL pela taxa CJ_USD_BRL_RATE), frete cotado para o Brasil e
  // pedidos com payType=3 (cria sem cobrar o saldo — o pagamento é
  // feito depois, dentro do painel da CJ). Sem CJ_API_KEY, nenhuma
  // chamada sai (trava em cj.client). Nenhuma conta foi criada.
  // -------------------------------------------------------------------------

  /**
   * Imports ONE CJ product as a local Product linked to its CJ supplier.
   * Created INACTIVE by default so an admin reviews title, images,
   * price and margin before it appears in the storefront.
   *
   * Differences vs AliExpress:
   * - Prices are in USD: the CJ client converts them to BRL cents with
   *   CJ_USD_BRL_RATE. The applied rate is returned so the admin can
   *   sanity-check the cost before publishing.
   * - No store age / positive-feedback data: the CJ-specific score
   *   (scoreCJSupplier) runs with what CJ reports (orders under the
   *   product, shipping origin, delivery estimate from the fastest
   *   Brazil freight line, tracking). Minimum 95 to import when a
   *   freight quote exists; without any quote the import proceeds
   *   with a warning and a partial score.
   * - Freight is quoted at import (cheapest/fastest Brazil line) and
   *   returned in the response, but the selling price covers cost +
   *   markup only — include a margin for freight or charge freight at
   *   checkout (same rule as Dropify).
   * - The freight quote uses the store ZIP as the destination, because CJ
   *   quotes freight per destination ZIP and has returned zero options
   *   for Brazil without one.
   * - `supplierSku` holds the CJ variant id (vid) of the first variant;
   *   the order is fulfilled by vid.
   */
  async importCJProduct(input: ImportCJProductInput) {
    const markup = input.markupPercent ?? 100;
    if (markup < 0 || markup > 1000) throw ApiError.badRequest('markupPercent deve estar entre 0 e 1000');

    const category = await prisma.category.findUnique({ where: { id: input.categoryId } });
    if (!category) throw ApiError.notFound('Categoria não encontrada');

    const existing = await prisma.product.findFirst({
      where: { cjProductId: input.cjProductId },
    });
    if (existing) throw ApiError.conflict(`Produto ${input.cjProductId} já importado (id local ${existing.id})`);

    const cjProduct: CJProduct = await cjClient.getProduct(input.cjProductId);
    if (cjProduct.skus.length === 0) {
      throw ApiError.badRequest('Produto da CJ sem variações (SKU) — não é possível importar');
    }

    // Origem (país do armazém com estoque) + estoque por variação.
    const inventory = await cjClient.getInventoryByPid(input.cjProductId);
    const originCountries = inventory.originCountries.length > 0 ? inventory.originCountries : ['CN'];
    const fromCountry = originCountries.includes('BR') ? 'BR' : originCountries[0];
    const stock =
      inventory.totalStock > 0
        ? inventory.totalStock
        : cjProduct.skus.reduce((sum, s) => sum + s.stock, 0);

    // Frete para o Brasil (linha brasileira preferida, senão a mais rápida).
    // A CJ cota o frete por CEP de destino — sem CEP ela já devolveu zero
    // opções para o Brasil — por isso a cotação usa o CEP da loja
    // (CJ_QUOTE_ZIP) como destino padrão. A CJ nem sempre cota frete para
    // a 1ª variação: tenta o vid de cada variação (até 5) até uma devolver
    // opções. O vid que cotou vai para supplierSku, pois é a variação
    // pedida na CJ na hora de cumprir o pedido. Se nenhuma variação cotar,
    // a importação continua com frete indefinido e aviso — não é bloqueio:
    // sem cotação não dá para afirmar que o envio não tem rastreio, e o
    // produto nasce inativo para revisão do admin.
    let freightOptions: CJFreightOption[] = [];
    let freightVid = cjProduct.skus[0].vid;
    for (const sku of cjProduct.skus.slice(0, 5)) {
      try {
        const options = await cjClient.getFreightOptions({
          lines: [{ vid: sku.vid, quantity: 1 }],
          fromCountryCode: fromCountry,
          zip: CJ_QUOTE_ZIP,
        });
        if (options.length > 0) {
          freightOptions = options;
          freightVid = sku.vid;
          break;
        }
      } catch {
        // Cotação falhou para esta variação — tenta a próxima.
      }
    }
    const bestFreight = cjClient.pickBestFreightOption(freightOptions);
    const brazilLineAvailable = freightOptions.some((o) => /brazil/i.test(o.serviceName));

    // Score CJ recalibrado (só dados que a CJ informa — ver scoreCJSupplier):
    // mínimo 95 para importar quando há cotação de frete. Sem cotação o
    // score fica incompleto (prazo e rastreio desconhecidos) e a importação
    // continua com aviso, como antes, em vez de bloquear.
    const score = scoreCJSupplier({
      ordersCount: cjProduct.ordersCount,
      shipsFrom: fromCountry,
      brazilLineAvailable,
      deliveryDaysMax: bestFreight?.deliveryDaysMax,
      // undefined (não false) quando não há cotação: perde pontos, não
      // reprova — o score CJ não tem rejeição por falta de rastreio.
      trackingAvailable: freightOptions.length > 0 ? true : undefined,
    });
    if (bestFreight != null && score.score < CJ_MIN_SCORE) {
      throw ApiError.badRequest(
        `Fornecedor CJ abaixo do mínimo (score ${score.score}/100, mínimo ${CJ_MIN_SCORE}): ${score.reasons.join('; ')}. Escolha outro produto.`,
      );
    }

    const sellingPrice = toSellingPrice(cjProduct.priceCents, markup);
    const slugBase = slugify(input.titleOverride ?? cjProduct.title).slice(0, 100) || 'produto';
    const slug = `${slugBase}-cj-${cjProduct.productId}`.slice(0, 140);
    const supplierKey = cjProduct.supplierId ?? 'cj';

    const product = await prisma.$transaction(async (tx) => {
      const supplier = await tx.supplier.upsert({
        where: { cjSupplierId: supplierKey },
        update: {
          name: cjProduct.supplierName ?? 'CJ Dropshipping',
          shipsFrom: fromCountry,
          score: score.score,
        },
        create: {
          name: cjProduct.supplierName ?? 'CJ Dropshipping',
          cjSupplierId: supplierKey,
          shipsFrom: fromCountry,
          score: score.score,
        },
      });

      return tx.product.create({
        data: {
          title: input.titleOverride ?? cjProduct.title,
          slug,
          description: cjProduct.description ?? cjProduct.title,
          price: sellingPrice,
          discount: 0,
          images: cjProduct.images.slice(0, 8),
          categoryId: input.categoryId,
          stock,
          tags: ['dropshipping', 'cj'],
          isFeatured: false,
          isActive: input.publish === true,
          supplierId: supplier.id,
          supplierSku: freightVid,
          costPrice: cjProduct.priceCents,
          cjProductId: cjProduct.productId,
          dropshipEnabled: true,
          deliveryDaysMin: bestFreight?.deliveryDaysMin ?? null,
          deliveryDaysMax: bestFreight?.deliveryDaysMax ?? null,
        },
        include: { supplier: true },
      });
    });

    // Avisos combinados: o de frete ausente não pode sumir atrás do aviso
    // de score baixo — os dois vão para a tela de resultado.
    const warnings: string[] = [];
    if (bestFreight == null) {
      // Sem cotação o score é parcial (prazo e rastreio desconhecidos) e
      // a importação passou com aviso — deixa isso explícito na tela.
      warnings.push(
        `Frete para o Brasil não cotado pela CJ mesmo com CEP de destino — confirmar antes de publicar ou pedir. Score parcial ${score.score}/100 (avaliação incompleta: ${score.reasons.join('; ')}).`,
      );
    } else {
      if (score.score < 100 && score.reasons.length > 0) {
        warnings.push(`Score do fornecedor ${score.score}/100: ${score.reasons.join('; ')}.`);
      }
      warnings.push(
        `Frete CJ não incluído no custo (a opção mais rápida para o Brasil custa ${bestFreight.freightUsd.toFixed(2)} USD). Inclua uma margem para o frete ou cobre o frete no checkout.`,
      );
    }

    return {
      product,
      supplierScore: score,
      costCents: cjProduct.priceCents,
      costUsd: cjProduct.priceUsd,
      usdBrlRate: env.CJ_USD_BRL_RATE,
      sellingPriceCents: sellingPrice,
      marginCents: sellingPrice - cjProduct.priceCents,
      freight: bestFreight
        ? {
            serviceName: bestFreight.serviceName,
            deliveryDaysMin: bestFreight.deliveryDaysMin,
            deliveryDaysMax: bestFreight.deliveryDaysMax,
            freightCents: bestFreight.freightCents,
            freightUsd: bestFreight.freightUsd,
          }
        : null,
      warning: warnings.join(' '),
    };
  },

  /** Re-reads CJ stock/price for one imported product and updates it locally. */
  async syncCJStock(productId: string) {
    const product = await prisma.product.findUnique({ where: { id: productId } });
    if (!product) throw ApiError.notFound('Produto não encontrado');
    if (!product.cjProductId) {
      throw ApiError.badRequest('Produto não é de dropshipping CJ (sem cjProductId)');
    }
    const [cjProduct, inventory] = await Promise.all([
      cjClient.getProduct(product.cjProductId),
      cjClient.getInventoryByPid(product.cjProductId),
    ]);
    const stock =
      inventory.totalStock > 0
        ? inventory.totalStock
        : cjProduct.skus.reduce((sum, s) => sum + s.stock, 0);
    const updated = await prisma.product.update({
      where: { id: productId },
      data: {
        stock,
        costPrice: cjProduct.priceCents,
        // Keep the selling price as-is: repricing is a deliberate admin decision.
      },
    });
    return { product: updated, supplierStock: stock, supplierCostCents: cjProduct.priceCents };
  },

  /**
   * MANUAL fulfillment only, via CJ. Creates ONE CJ order per warehouse
   * origin country for a PAID local order whose items are all CJ
   * dropshipping products, and records the DropshipOrder rows with the
   * CJ order id + tracking (when returned).
   *
   * NOT called automatically from checkout. An admin triggers it after
   * confirming the payment is real.
   *
   * The CJ order is created with payType=3 ("create order only"): it
   * does NOT charge the CJ wallet balance. The order must be paid
   * inside the CJ account before the supplier ships — unpaid orders
   * expire. The freight line used is the best Brazil option quoted
   * for the group (Brazil lines preferred, then fastest).
   */
  async fulfillCJOrder(orderId: string) {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        user: { select: { name: true, email: true } },
        items: { include: { product: { include: { supplier: true } } } },
        dropshipOrders: true,
      },
    });
    if (!order) throw ApiError.notFound('Pedido não encontrado');
    if (order.status !== 'PAID') {
      throw ApiError.badRequest(`Pedido ${order.code} está ${order.status} — só pedidos PAID podem ser enviados ao fornecedor`);
    }
    if (order.dropshipOrders.length > 0) {
      throw ApiError.conflict(`Pedido ${order.code} já foi enviado ao fornecedor`);
    }

    const address = order.shippingAddress as Record<string, unknown>;
    const phone = typeof address.phone === 'string' ? address.phone : '';
    if (!phone) {
      throw ApiError.badRequest(
        'Telefone do destinatário não cadastrado no endereço de entrega — a CJ exige telefone para criar o pedido. Cadastre o telefone no endereço antes de enviar ao fornecedor.',
      );
    }

    const recipientName = order.user?.name ?? order.guestName ?? '';
    if (!recipientName) {
      throw ApiError.badRequest(
        'Nome do destinatário não encontrado no pedido — não é possível enviar ao fornecedor.',
      );
    }

    const items = order.items as FulfillItem[];
    const cjItems = items.filter(isCJItem);
    if (cjItems.length === 0) {
      throw ApiError.badRequest('Pedido não tem itens de dropshipping CJ');
    }
    if (cjItems.length !== order.items.length) {
      throw ApiError.badRequest(
        'Pedido misto (itens CJ + outros itens) — separe os pedidos antes de enviar ao fornecedor',
      );
    }

    // Origem de cada item (país do armazém com estoque): um pedido CJ
    // por país de origem, como o AliExpress faz um pedido por fornecedor.
    const byOrigin = new Map<string, FulfillItem[]>();
    for (const item of cjItems) {
      const inventory = await cjClient.getInventoryByPid(item.product!.cjProductId as string);
      const origin =
        inventory.originCountries.length > 0 ? inventory.originCountries[0] : 'CN';
      const list = byOrigin.get(origin) ?? [];
      list.push(item);
      byOrigin.set(origin, list);
    }

    const created = [];
    for (const [origin, groupItems] of byOrigin) {
      const freightOptions = await cjClient.getFreightOptions({
        lines: groupItems.map((i) => ({
          vid: i.product!.supplierSku ?? '',
          quantity: i.quantity,
        })),
        fromCountryCode: origin,
        zip: String(address.zipCode ?? ''),
      });
      const bestFreight = cjClient.pickBestFreightOption(freightOptions);
      if (!bestFreight) {
        throw ApiError.badRequest(
          `Sem opção de frete da CJ para o Brasil (origem ${origin}) — não foi possível criar o pedido no fornecedor.`,
        );
      }

      const supplierId = groupItems[0].product!.supplierId ?? 'unknown';
      const result = await cjClient.createOrder({
        outOrderId: `${order.code}-cj-${origin.toLowerCase()}`,
        lines: groupItems.map((i) => ({
          vid: i.product!.supplierSku ?? '',
          quantity: i.quantity,
        })),
        shipTo: {
          name: recipientName,
          country: 'BR',
          state: String(address.state ?? ''),
          city: String(address.city ?? ''),
          address: `${String(address.street ?? '')}, ${String(address.number ?? '')}${address.complement ? ` - ${address.complement}` : ''} - ${String(address.district ?? '')}`,
          zip: String(address.zipCode ?? ''),
          phone,
          ...(order.user?.email ? { email: order.user.email } : {}),
        },
        logisticName: bestFreight.serviceName,
        fromCountryCode: origin,
      });

      const totalCost = groupItems.reduce(
        (sum: number, i: FulfillItem) => sum + (i.product!.costPrice ?? i.price) * i.quantity,
        0,
      );
      const row = await prisma.dropshipOrder.create({
        data: {
          orderId: order.id,
          supplierId,
          source: 'cj',
          aliexpressOrderId: null,
          cjOrderId: result.cjOrderId,
          status: result.status,
          trackingNumber: result.trackingNumber ?? null,
          carrier: result.carrier ?? null,
          costCents: totalCost,
        },
      });
      created.push(row);
    }

    const updatedOrder = await prisma.order.update({
      where: { id: order.id },
      data: { status: 'PROCESSING' },
      include: { dropshipOrders: true },
    });
    return { order: updatedOrder, dropshipOrders: created };
  },

  /** Refreshes tracking/status of a CJ DropshipOrder. */
  async syncCJTracking(dropshipOrderId: string) {
    const row = await prisma.dropshipOrder.findUnique({ where: { id: dropshipOrderId } });
    if (!row) throw ApiError.notFound('Pedido de dropshipping não encontrado');
    if (!row.cjOrderId) {
      throw ApiError.badRequest('Pedido de dropshipping sem cjOrderId — não é um pedido CJ (use o rastreio AliExpress ou Dropify)');
    }
    const result = await cjClient.getOrder(row.cjOrderId);
    return prisma.dropshipOrder.update({
      where: { id: row.id },
      data: {
        status: result.status,
        trackingNumber: result.trackingNumber ?? row.trackingNumber,
        carrier: result.carrier ?? row.carrier,
      },
    });
  },

  /**
   * Fornecedores de dropshipping (linhas da tabela Supplier).
   * O cadastro manual do Dropi precisa de uma linha de fornecedor para
   * vincular os produtos (supplierId): crie a linha "Dropi" UMA vez com
   * createSupplier e reuse o id em todos os produtos vindos do Dropi.
   * O Dropi não tem API — não há importação automática; o fornecedor é
   * só um registro local para rastrear custo, SKU e origem do produto.
   */
  async listSuppliers() {
    return prisma.supplier.findMany({ orderBy: { name: 'asc' } });
  },

  async createSupplier(input: { name: string; shipsFrom?: string }) {
    return prisma.supplier.create({
      data: { name: input.name, shipsFrom: input.shipsFrom ?? 'BR' },
    });
  },

  /** Health/overview for the admin panel. Never returns credentials. */
  async getStatus() {
    const [suppliers, dropshipProducts, dropshipOrders, dropifyProducts, dropifyOrders, cjProducts, cjOrders] =
      await Promise.all([
        prisma.supplier.count(),
        prisma.product.count({ where: { dropshipEnabled: true } }),
        prisma.dropshipOrder.count(),
        prisma.product.count({ where: { dropshipEnabled: true, dropifyProductId: { not: null } } }),
        prisma.dropshipOrder.count({ where: { source: 'dropify' } }),
        prisma.product.count({ where: { dropshipEnabled: true, cjProductId: { not: null } } }),
        prisma.dropshipOrder.count({ where: { source: 'cj' } }),
      ]);
    return {
      configured: aliexpressClient.isConfigured(),
      enabled: env.ALIEXPRESS_DS_ENABLED,
      counts: { suppliers, dropshipProducts, dropshipOrders },
      dropify: {
        configured: dropifyClient.isConfigured(),
        enabled: env.DROPIFY_ENABLED,
        counts: { products: dropifyProducts, orders: dropifyOrders },
      },
      cj: {
        configured: cjClient.isConfigured(),
        enabled: env.CJ_DS_ENABLED,
        usdBrlRate: env.CJ_USD_BRL_RATE,
        counts: { products: cjProducts, orders: cjOrders },
      },
    };
  },

  /**
   * IRREVERSÍVEL — apaga TODOS os produtos fictícios do banco.
   *
   * "Fictício" = produto que NÃO veio do dropshipping: dropshipEnabled=false
   * E aliexpressProductId IS NULL E dropifyProductId IS NULL E cjProductId
   * IS NULL. Produtos importados do AliExpress, da Dropify ou da CJ nunca
   * são tocados por esta operação.
   *
   * Dependentes (reviews, itens de carrinho/wishlist e alertas de estoque)
   * são apagados antes, na ordem certa; itens de pedidos históricos são
   * preservados — o FK de OrderItem.product é SET NULL, então o pedido
   * continua existindo com título/preço, só perde o vínculo ao produto.
   * Rodar SOMENTE depois de deployar o código novo em produção (Render/
   * Neon). NÃO existe banco de produção neste workspace — nunca rode aqui.
   */
  async clearDemoProducts() {
    const demoProducts = await prisma.product.findMany({
      where: { dropshipEnabled: false, aliexpressProductId: null, dropifyProductId: null, cjProductId: null },
      select: { id: true },
    });
    const ids = demoProducts.map((p: { id: string }) => p.id);
    if (ids.length === 0) return { deletedProducts: 0, deletedReviews: 0, deletedCartItems: 0, deletedWishlistItems: 0, deletedStockAlerts: 0 };

    return prisma.$transaction(async (tx) => {
      const [deletedReviews, deletedCartItems, deletedWishlistItems, deletedStockAlerts] = await Promise.all([
        tx.review.deleteMany({ where: { productId: { in: ids } } }),
        tx.cartItem.deleteMany({ where: { productId: { in: ids } } }),
        tx.wishlistItem.deleteMany({ where: { productId: { in: ids } } }),
        tx.stockAlert.deleteMany({ where: { productId: { in: ids } } }),
      ]);
      const deleted = await tx.product.deleteMany({ where: { id: { in: ids } } });
      return {
        deletedProducts: deleted.count,
        deletedReviews: deletedReviews.count,
        deletedCartItems: deletedCartItems.count,
        deletedWishlistItems: deletedWishlistItems.count,
        deletedStockAlerts: deletedStockAlerts.count,
      };
    });
  },

  /**
   * Relatório de seleção de produtos (base para a decisão via Google
   * Analytics): lista os produtos de dropshipping publicados, com data de
   * importação, fornecedor, custo e preço de venda.
   *
   * GA4: o servidor NÃO lê o Google Analytics — os termos mais buscados
   * (`gaTopSearchedTerms`) ficam vazios até que o GA4 esteja configurado no
   * front (VITE_GA_MEASUREMENT_ID, ver web/src/lib/analytics.ts) e haja
   * dados de busca na propriedade. Nenhum ID de medição foi informado ainda.
   */
  async selectionReport() {
    const products = await prisma.product.findMany({
      where: { dropshipEnabled: true, isActive: true },
      select: {
        id: true,
        title: true,
        slug: true,
        price: true,
        costPrice: true,
        stock: true,
        createdAt: true,
        aliexpressProductId: true,
        dropifyProductId: true,
        cjProductId: true,
        supplier: { select: { name: true, score: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return {
      publishedDropshipProducts: products.length,
      products,
      ga: {
        measurementConfigured: false,
        topSearchedTerms: [] as string[],
        note: 'Google Analytics 4 ainda não configurado: nenhum VITE_GA_MEASUREMENT_ID informado. Os termos mais buscados só aparecem depois que o GA4 estiver ligado no front e acumular dados de busca.',
      },
    };
  },
};
