import { prisma } from '../../lib/prisma';
import { ApiError } from '../../utils/api-error';

/**
 * Fila de atendimento de pedidos Dropi (Fase 1 — semi-automação).
 *
 * A Dropi não tem API pública nem integração para loja própria: quando o
 * cliente paga, o pedido fica só no sistema da loja e NADA vai para a
 * Dropi sozinho. O atendimento continua manual — ver o pedido pago, comprar
 * no painel da Dropi com os dados do cliente, pagar o fornecedor via Pix e
 * registrar o rastreio na loja.
 *
 * O que esta fila faz: quando um pedido vira PAID, cria uma tarefa de
 * atendimento (uma linha DropshipOrder com source='dropi') com todos os
 * dados prontos para copiar. O pagamento ao fornecedor NUNCA é automático:
 * não há chamada externa aqui — só organização do trabalho manual dentro
 * do painel da loja.
 *
 * Reaproveitamento do modelo DropshipOrder (em vez de tabela nova): ele já
 * tem orderId, supplierId, source (String livre), supplierOrderId (nº do
 * pedido na Dropi), trackingNumber, carrier, status com default
 * 'AWAITING_PAYMENT' (que é exatamente o fluxo Dropi — o fornecedor só
 * despacha depois de receber à vista) e costCents. A tabela já existe em
 * produção, então nenhuma migration é necessária.
 */

// Status da tarefa Dropi (campo livre em DropshipOrder.status).
export const DROPI_TASK_STATUSES = ['AWAITING_PAYMENT', 'PROCESSING'] as const;

/**
 * Item de dropshipping manual (Dropi): produto com dropship habilitado e
 * SEM id de AliExpress, de Dropify nem de CJ. Hoje a Dropi é a única fonte
 * manual da loja — produtos de estoque próprio têm dropshipEnabled=false.
 */
function isDropiProduct(product: {
  dropshipEnabled: boolean;
  aliexpressProductId: string | null;
  dropifyProductId: string | null;
  cjProductId: string | null;
}): boolean {
  return (
    product.dropshipEnabled && !product.aliexpressProductId && !product.dropifyProductId && !product.cjProductId
  );
}

type OrderWithItems = {
  id: string;
  status: string;
  items: Array<{
    productId: string | null;
    quantity: number;
    price: number;
    product: {
      id: string;
      supplierId: string | null;
      supplierSku: string | null;
      costPrice: number | null;
      dropshipEnabled: boolean;
      aliexpressProductId: string | null;
      dropifyProductId: string | null;
      cjProductId: string | null;
    } | null;
  }>;
};

/**
 * Cria as tarefas de atendimento Dropi de um pedido PAID. Idempotente:
 * não cria nada se o pedido não está PAID, se não tem item Dropi, ou se a
 * tarefa (por fornecedor) já existe — pode ser chamada de novo sem medo
 * (webhook repetido, backfill, etc.).
 */
export async function createDropiTasks(orderId: string) {
  const order = (await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      items: { include: { product: true } },
      dropshipOrders: { where: { source: 'dropi' } },
    },
  })) as (OrderWithItems & { dropshipOrders: Array<{ supplierId: string }> }) | null;
  if (!order || order.status !== 'PAID') return [];

  // Agrupa os itens Dropi por fornecedor: uma tarefa por fornecedor.
  const bySupplier = new Map<string, OrderWithItems['items'][number][]>();
  for (const item of order.items) {
    const product = item.product;
    if (!product || !isDropiProduct(product)) continue;
    if (!product.supplierId) continue;
    const list = bySupplier.get(product.supplierId) ?? [];
    list.push(item);
    bySupplier.set(product.supplierId, list);
  }

  const created = [];
  for (const [supplierId, items] of bySupplier) {
    const exists = order.dropshipOrders.some((row) => row.supplierId === supplierId);
    if (exists) continue;
    const costCents = items.reduce(
      (sum, i) => sum + (i.product!.costPrice ?? i.price) * i.quantity,
      0,
    );
    created.push(
      await prisma.dropshipOrder.create({
        data: {
          orderId: order.id,
          supplierId,
          source: 'dropi',
          status: 'AWAITING_PAYMENT',
          costCents,
        },
      }),
    );
  }
  return created;
}

/** Inclui do pedido para a fila: tudo que o admin precisa copiar. */
const queueOrderInclude = {
  items: {
    include: {
      product: {
        select: {
          supplierSku: true,
          costPrice: true,
          supplier: { select: { name: true } },
        },
      },
    },
  },
  user: { select: { id: true, name: true, email: true } },
  payment: true,
} as const;

/** Lista as tarefas Dropi, mais recentes primeiro. */
export async function listDropiQueue(status?: string) {
  return prisma.dropshipOrder.findMany({
    where: { source: 'dropi', ...(status ? { status } : {}) },
    include: {
      order: { include: queueOrderInclude },
      supplier: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: 'desc' },
  });
}

/**
 * Marca a tarefa como "pedido feito na Dropi" (manual, no painel da
 * Dropi). Guarda o nº do pedido na Dropi quando informado e avança o
 * pedido da loja para PROCESSING (só se ainda estiver PAID — nunca
 * regride um pedido já enviado/entregue). NÃO paga o fornecedor: o
 * pagamento via Pix continua manual, no painel da Dropi.
 */
export async function markDropiOrdered(id: string, supplierOrderId?: string) {
  const row = await prisma.dropshipOrder.findUnique({
    where: { id },
    include: { order: { select: { id: true, status: true, code: true } } },
  });
  if (!row) throw ApiError.notFound('Tarefa de atendimento não encontrada');
  if (row.source !== 'dropi') {
    throw ApiError.badRequest('Esta tarefa não é da Dropi');
  }
  if (row.status !== 'AWAITING_PAYMENT') {
    throw ApiError.conflict(
      `Pedido ${row.order.code} já foi marcado como pedido na Dropi`,
    );
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.dropshipOrder.update({
      where: { id },
      data: {
        status: 'PROCESSING',
        ...(supplierOrderId ? { supplierOrderId } : {}),
      },
      include: {
        order: { include: queueOrderInclude },
        supplier: { select: { id: true, name: true } },
      },
    });
    // Avança o pedido da loja para PROCESSING (só se ainda estiver PAID).
    await tx.order.updateMany({
      where: { id: row.orderId, status: 'PAID' },
      data: { status: 'PROCESSING' },
    });
    return updated;
  });
}

/**
 * Backfill: cria as tarefas que faltam para pedidos já PAID (ex.: pagos
 * antes do deploy da fila). Idempotente — roda de novo sem duplicar.
 */
export async function backfillDropiQueue() {
  const paidOrders = await prisma.order.findMany({
    where: { status: 'PAID' },
    select: { id: true },
  });
  let created = 0;
  for (const { id } of paidOrders) {
    created += (await createDropiTasks(id)).length;
  }
  return { checkedOrders: paidOrders.length, createdTasks: created };
}
