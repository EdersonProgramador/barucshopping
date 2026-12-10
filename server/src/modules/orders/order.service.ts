import crypto from 'node:crypto';
import type { Prisma } from '@prisma/client';
import type { OrderStatus } from '../../types';
import { prisma } from '../../lib/prisma';
import { ApiError } from '../../utils/api-error';
import { computeCouponDiscount, findValidCoupon } from '../coupons/coupon.service';
import { findShippingOption } from './shipping.service';
import { awardPoints, POINTS } from '../loyalty/loyalty.service';
import { notify } from '../notifications/notification.service';
import { createDropiTasks } from '../dropshipping/dropi-fulfillment.service';
import {
  resolvePaymentProvider,
  type CreatedPayment,
} from '../payments/payment.provider';
import type { CheckoutInput, GuestCheckoutInput } from './order.schema';

const orderInclude = {
  items: true,
  payment: true,
} satisfies Prisma.OrderInclude;

function generateOrderCode(): string {
  return `BS-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

export const orderService = {
  async checkout(userId: string, input: CheckoutInput) {
    const address = await prisma.address.findFirst({
      where: { id: input.addressId, userId },
    });
    if (!address) throw ApiError.notFound('Endereço não encontrado');
    // O telefone é obrigatório para o fulfilment: AliExpress e Dropify
    // recusam criar o pedido no fornecedor sem telefone do destinatário.
    // Endereços antigos (sem telefone) precisam ser atualizados antes
    // de finalizar a compra.
    if (!address.phone) {
      throw ApiError.badRequest(
        'Informe o telefone no endereço de entrega — o fornecedor exige telefone do destinatário',
      );
    }
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw ApiError.notFound('Usuário não encontrado');

    return runCheckout(
      { userId, name: user.name, email: user.email, phone: address.phone },
      {
        label: address.label,
        street: address.street,
        number: address.number,
        complement: address.complement,
        district: address.district,
        city: address.city,
        state: address.state,
        zipCode: address.zipCode,
        phone: address.phone,
      },
      input,
    );
  },

  /**
   * Checkout como visitante (prévia v2): sem login, sem senha, sem conta.
   * O endereço vem digitado na hora (não é salvo) e o pedido fica com
   * userId nulo + guestName/guestEmail/guestPhone. O pagamento roda no
   * mesmo provider do checkout logado (Mercado Pago real ou fake) — nada
   * da lógica de gateway, webhook ou idempotência muda. Sem pontos de
   * fidelidade e sem limpeza de carrinho do servidor (não há conta).
   */
  async guestCheckout(input: GuestCheckoutInput) {
    return runCheckout(
      { userId: null, name: input.guest.name, email: input.guest.email, phone: input.guest.phone },
      { ...input.address, complement: input.address.complement ?? null },
      input,
    );
  },

  /**
   * Consulta de pedido por código + e-mail (visitante ou cliente logado).
   * O e-mail precisa conferir com o guestEmail do pedido ou com o e-mail
   * da conta dona do pedido — sem ele, o pedido não é revelado.
   */
  async trackOrder(code: string, email: string) {
    const order = await prisma.order.findFirst({
      where: {
        code,
        OR: [
          { guestEmail: { equals: email, mode: 'insensitive' } },
          { user: { email: { equals: email, mode: 'insensitive' } } },
        ],
      },
      include: orderInclude,
    });
    if (!order) throw ApiError.notFound('Pedido não encontrado para este código e e-mail');
    return order;
  },

  /** Rebuilds the cart from a past order, skipping items that are gone/out of stock. */
  async reorder(userId: string, orderId: string) {
    const order = await prisma.order.findFirst({
      where: { id: orderId, userId },
      include: { items: true },
    });
    if (!order) throw ApiError.notFound('Pedido não encontrado');

    const productIds = order.items.map((i) => i.productId).filter((id): id is string => Boolean(id));
    const products = await prisma.product.findMany({
      where: { id: { in: productIds }, isActive: true, stock: { gt: 0 } },
    });

    let added = 0;
    for (const item of order.items) {
      const product = products.find((p) => p.id === item.productId);
      if (!product) continue;
      const quantity = Math.min(item.quantity, product.stock);
      await prisma.cartItem.upsert({
        where: { userId_productId: { userId, productId: product.id } },
        create: { userId, productId: product.id, quantity },
        update: { quantity },
      });
      added += 1;
    }

    return { added, total: order.items.length };
  },

  async listMine(userId: string) {
    return prisma.order.findMany({
      where: { userId },
      include: orderInclude,
      orderBy: { createdAt: 'desc' },
    });
  },

  async getMine(userId: string, id: string) {
    const order = await prisma.order.findFirst({
      where: { id, userId },
      include: orderInclude,
    });
    if (!order) throw ApiError.notFound('Pedido não encontrado');
    return order;
  },

  async listAll(params: { page: number; limit: number; status?: OrderStatus }) {
    const where: Prisma.OrderWhereInput = params.status ? { status: params.status } : {};
    const [data, total] = await prisma.$transaction([
      prisma.order.findMany({
        where,
        include: { ...orderInclude, user: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
      }),
      prisma.order.count({ where }),
    ]);
    return {
      data,
      meta: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / params.limit)),
        hasNextPage: params.page * params.limit < total,
      },
    };
  },

  async updateStatus(
    id: string,
    status: OrderStatus,
    tracking?: { trackingNumber?: string; carrier?: string },
  ) {
    const order = await prisma.order.findUnique({ where: { id }, include: { items: true } });
    if (!order) throw ApiError.notFound('Pedido não encontrado');

    return prisma.$transaction(async (tx) => {
      // Stock bookkeeping when an order crosses the CANCELLED boundary
      if (status === 'CANCELLED' && order.status !== 'CANCELLED') {
        await restockItems(tx, order.items);
        await tx.payment.updateMany({
          where: { orderId: id, status: 'APPROVED' },
          data: { status: 'REFUNDED' },
        });
      } else if (order.status === 'CANCELLED' && status !== 'CANCELLED') {
        await consumeStock(tx, order.items);
        await tx.payment.updateMany({
          where: { orderId: id, status: 'REFUNDED' },
          data: { status: 'APPROVED' },
        });
      }

      const updated = await tx.order.update({
        where: { id },
        data: {
          status,
          // Rastreio manual (fluxo Dropi): só atualiza quando informado.
          ...(tracking?.trackingNumber !== undefined
            ? { trackingNumber: tracking.trackingNumber }
            : {}),
          ...(tracking?.carrier !== undefined ? { carrier: tracking.carrier } : {}),
        },
        include: orderInclude,
      });

      // Rastreio: propaga código/transportadora para as tarefas de
      // dropshipping do pedido (fila Dropi), junto com o pedido.
      if (status === 'SHIPPED' && tracking?.trackingNumber) {
        await tx.dropshipOrder.updateMany({
          where: { orderId: id },
          data: {
            trackingNumber: tracking.trackingNumber,
            ...(tracking.carrier !== undefined ? { carrier: tracking.carrier } : {}),
          },
        });
      }

      // Aviso ao cliente quando o pedido sai para entrega. Só quem tem
      // conta recebe notificação no app — visitante acompanha por código +
      // e-mail em /acompanhar-pedido.
      if (status === 'SHIPPED' && order.status !== 'SHIPPED' && order.userId) {
        await notify(tx, {
          userId: order.userId,
          type: 'ORDER',
          title: `Pedido ${order.code} enviado 📦`,
          body: tracking?.trackingNumber
            ? `Seu pedido está a caminho! Rastreio: ${tracking.trackingNumber}${tracking.carrier ? ` (${tracking.carrier})` : ''}.`
            : 'Seu pedido está a caminho!',
          link: `/account/orders/${id}`,
        });
      }

      return updated;
    });
  },

  /** Customer-initiated cancellation: allowed before the order ships. */
  async cancelMine(userId: string, id: string) {
    const order = await prisma.order.findFirst({
      where: { id, userId },
      include: { items: true },
    });
    if (!order) throw ApiError.notFound('Pedido não encontrado');

    const cancellable: OrderStatus[] = ['PENDING', 'PAID', 'PROCESSING'];
    if (!cancellable.includes(order.status as OrderStatus)) {
      throw ApiError.badRequest(
        order.status === 'CANCELLED'
          ? 'Este pedido já foi cancelado'
          : 'Este pedido já foi enviado e não pode mais ser cancelado'
      );
    }

    return prisma.$transaction(async (tx) => {
      await restockItems(tx, order.items);
      await tx.payment.updateMany({
        where: { orderId: id, status: 'APPROVED' },
        data: { status: 'REFUNDED' },
      });
      // Roll back the loyalty points earned on this order
      await awardPoints(tx, userId, -POINTS.perOrderTotal(order.total), 'ORDER');
      await notify(tx, {
        userId,
        type: 'ORDER',
        title: `Pedido ${order.code} cancelado`,
        body: 'Os itens voltaram ao estoque e o pagamento foi estornado.',
        link: `/account/orders/${id}`,
      });
      return tx.order.update({
        where: { id },
        data: { status: 'CANCELLED' },
        include: orderInclude,
      });
    });
  },
};

type TxClient = Prisma.TransactionClient;
type StockItem = { productId: string | null; quantity: number };

interface CheckoutBuyer {
  /** null = visitante (sem conta). */
  userId: string | null;
  name: string;
  email: string;
  phone: string;
}

interface CheckoutAddressSnapshot {
  label: string;
  street: string;
  number: string;
  complement: string | null;
  district: string;
  city: string;
  state: string;
  zipCode: string;
  phone: string;
}

type CheckoutCoreInput = Pick<CheckoutInput, 'items' | 'shippingMethod' | 'couponCode' | 'payment'>;

/**
 * Núcleo compartilhado do checkout (logado e visitante): valida itens e
 * estoque, aplica cupom e frete, cria o pedido PENDING com o estoque
 * reservado, cobra no gateway e anexa o pagamento. A lógica de gateway,
 * webhook e idempotência é a mesma nos dois casos — só muda quem compra
 * (conta ou visitante) e o que acontece depois da aprovação (pontos e
 * notificação só existem para quem tem conta; o carrinho do servidor só
 * é limpo para quem tem conta).
 */
async function runCheckout(buyer: CheckoutBuyer, address: CheckoutAddressSnapshot, input: CheckoutCoreInput) {
  const products = await prisma.product.findMany({
    where: { id: { in: input.items.map((i) => i.productId) } },
  });

  // Validate items and compute the subtotal server-side — client totals are never trusted
  const lineItems = input.items.map((item) => {
    const product = products.find((p) => p.id === item.productId);
    if (!product || !product.isActive) {
      throw ApiError.badRequest('Um dos produtos não está mais disponível');
    }
    if (product.stock < item.quantity) {
      throw ApiError.badRequest(`Estoque insuficiente para "${product.title}"`);
    }
    const unitPrice = Math.round(product.price * (1 - product.discount / 100));
    return { product, quantity: item.quantity, unitPrice };
  });

  const subtotal = lineItems.reduce((sum, li) => sum + li.unitPrice * li.quantity, 0);

  const coupon = input.couponCode ? await findValidCoupon(input.couponCode, subtotal) : null;
  const discount = coupon ? computeCouponDiscount(coupon, subtotal) : 0;

  const shipping = findShippingOption(input.shippingMethod, address.zipCode, subtotal);
  if (!shipping) throw ApiError.badRequest('Método de frete inválido');

  const total = subtotal - discount + shipping.price;

  const provider = resolvePaymentProvider();

  if (input.payment.method === 'CREDIT_CARD') {
    if (provider.gateway === 'mercadopago' && !input.payment.cardToken) {
      throw ApiError.badRequest(
        'Token do cartão ausente — o cartão precisa ser tokenizado no navegador.'
      );
    }
    if (provider.gateway === 'fake' && !input.payment.cardNumber) {
      throw ApiError.badRequest('Informe os dados do cartão');
    }
  }

  // Mercado Pago exige a identificação do pagador (CPF) para gerar o
  // boleto registrado e para pagamentos com cartão — sem ele o gateway
  // devolve 502 ("payer.identification.type/number required"). O Pix não
  // precisa de CPF, e o provider fake não coleta nada — por isso a
  // exigência só vale no gateway real. (O formato — exatamente 11
  // dígitos — já é validado pelo schema.)
  if (provider.gateway === 'mercadopago') {
    if (input.payment.method === 'BOLETO' && !input.payment.payerCpf) {
      throw ApiError.badRequest('Informe o CPF para gerar o boleto.');
    }
    if (input.payment.method === 'CREDIT_CARD' && !input.payment.payerCpf) {
      throw ApiError.badRequest('Informe o CPF do titular do cartão.');
    }
  }

  const [payerFirstName, ...payerRest] = String(buyer.name ?? '').split(' ');
  const payerLastName = payerRest.join(' ') || undefined;

  // 1) Create the order PENDING and reserve the stock. The payment row is
  // created only after the gateway answers (step 2), so a gateway failure
  // never leaves a phantom APPROVED payment behind.
  const order = await prisma.$transaction(async (tx) => {
    // Atomic stock decrement guards against race conditions between checkouts
    for (const li of lineItems) {
      const updated = await tx.product.updateMany({
        where: { id: li.product.id, stock: { gte: li.quantity } },
        data: { stock: { decrement: li.quantity }, sold: { increment: li.quantity } },
      });
      if (updated.count === 0) {
        throw ApiError.badRequest(`Estoque insuficiente para "${li.product.title}"`);
      }
    }

    if (coupon) {
      await tx.coupon.update({
        where: { id: coupon.id },
        data: { usedCount: { increment: 1 } },
      });
    }

    const created = await tx.order.create({
      data: {
        code: generateOrderCode(),
        userId: buyer.userId,
        ...(buyer.userId === null
          ? { guestName: buyer.name, guestEmail: buyer.email, guestPhone: buyer.phone }
          : {}),
        status: 'PENDING',
        subtotal,
        discount,
        shippingCost: shipping.price,
        total,
        couponCode: coupon?.code ?? null,
        shippingMethod: `${shipping.label} · ${shipping.carrier}`,
        shippingAddress: {
          label: address.label,
          street: address.street,
          number: address.number,
          complement: address.complement,
          district: address.district,
          city: address.city,
          state: address.state,
          zipCode: address.zipCode,
          phone: address.phone,
        },
        items: {
          create: lineItems.map((li) => ({
            productId: li.product.id,
            title: li.product.title,
            image: (li.product.images as string[])[0] ?? '',
            price: li.unitPrice,
            quantity: li.quantity,
          })),
        },
      },
    });

    // The purchased items leave the server-side cart (logged-in only).
    if (buyer.userId) {
      await tx.cartItem.deleteMany({
        where: { userId: buyer.userId, productId: { in: lineItems.map((li) => li.product.id) } },
      });
    }

    return created;
  });

  // 2) Charge at the gateway (outside the transaction — a network call
  // must never hold a DB transaction open).
  let createdPayment: CreatedPayment;
  try {
    createdPayment = await provider.createPayment({
      orderId: order.id,
      orderCode: order.code,
      amountCents: total,
      method: input.payment.method,
      payerEmail: buyer.email,
      payerFirstName,
      payerLastName,
      payerCpf: input.payment.payerCpf,
      cardToken: input.payment.cardToken,
      cardNumber: input.payment.cardNumber,
      installments: input.payment.installments,
      description: `Pedido ${order.code} — BarucShopping`,
    });
  } catch (err) {
    await cancelPendingOrder(order.id);
    throw err;
  }
  if (createdPayment.status === 'DECLINED') {
    await cancelPendingOrder(order.id);
    throw new ApiError(402, 'Pagamento recusado pela operadora. Tente outro cartão.');
  }

  // 3) Attach the payment. Approved (fake mode, or an instantly-approved
  // card) confirms the order now; Pix/boleto stay PENDING until the
  // webhook confirms them (see payment.service.ts). Points are only
  // earned on a real approval — never on a pending Pix/boleto — and only
  // for logged-in buyers.
  const approved = createdPayment.status === 'APPROVED';
  const updated = await prisma.$transaction(async (tx) => {
    await tx.payment.create({
      data: {
        orderId: order.id,
        method: input.payment.method,
        status: approved ? 'APPROVED' : 'PENDING',
        amount: total,
        cardLast4: createdPayment.cardLast4 ?? null,
        transactionId: createdPayment.transactionId,
        paidAt: approved ? new Date() : null,
        gateway: createdPayment.gateway,
        gatewayPaymentId: createdPayment.gatewayPaymentId ?? null,
        pixQrCode: createdPayment.pixQrCode ?? null,
        pixQrCodeBase64: createdPayment.pixQrCodeBase64 ?? null,
        boletoUrl: createdPayment.boletoUrl ?? null,
        expiresAt: createdPayment.expiresAt ?? null,
      },
    });

    if (approved && buyer.userId) {
      const earned = POINTS.perOrderTotal(total);
      await awardPoints(tx, buyer.userId, earned, 'ORDER');
      await notify(tx, {
        userId: buyer.userId,
        type: 'ORDER',
        title: `Pedido ${order.code} confirmado 🎉`,
        body: `Pagamento aprovado. Você ganhou ${earned} pontos Baruc!`,
        link: `/account/orders/${order.id}`,
      });
    }

    return tx.order.update({
      where: { id: order.id },
      data: { status: approved ? 'PAID' : 'PENDING' },
      include: orderInclude,
    });
  });

  // Fila de atendimento Dropi (Fase 1): pedido pago com item Dropi gera
  // uma tarefa em /admin/fulfillment com os dados prontos para copiar.
  // Só organiza o trabalho manual — NÃO envia pedido a fornecedor nenhum
  // e NÃO paga ninguém. Se a criação falhar, o pedido continua PAID e a
  // tarefa pode ser recriada pelo backfill (POST /admin/dropshipping/
  // fulfillment/backfill). Pedido aprovado via webhook (Pix/boleto) cria
  // a tarefa em payment.service.ts — mesmo ponto, mesma função.
  if (updated.status === 'PAID') {
    createDropiTasks(updated.id).catch((err) => {
      console.error('[dropi-queue] falha ao criar tarefa do pedido', updated.code, err);
    });
  }
  return updated;
}

/**
 * Cancels a PENDING order and returns its stock — used when the gateway
 * rejects the payment or the charge itself fails. No-op for orders that
 * already left PENDING (e.g. a webhook confirmed them meanwhile).
 */
async function cancelPendingOrder(orderId: string): Promise<void> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: true },
  });
  if (!order || order.status !== 'PENDING') return;
  await prisma.$transaction(async (tx) => {
    await restockItems(tx, order.items);
    await tx.order.update({ where: { id: orderId }, data: { status: 'CANCELLED' } });
  });
}

/** Returns cancelled items to the shelf and rolls back the sold counter. */
export async function restockItems(tx: TxClient, items: StockItem[]) {
  for (const item of items) {
    if (!item.productId) continue;
    await tx.product.updateMany({
      where: { id: item.productId },
      data: { stock: { increment: item.quantity }, sold: { decrement: item.quantity } },
    });
  }
}

/** Re-consumes stock when an order is reactivated; fails if stock ran out meanwhile. */
async function consumeStock(tx: TxClient, items: StockItem[]) {
  for (const item of items) {
    if (!item.productId) continue;
    const updated = await tx.product.updateMany({
      where: { id: item.productId, stock: { gte: item.quantity } },
      data: { stock: { decrement: item.quantity }, sold: { increment: item.quantity } },
    });
    if (updated.count === 0) {
      throw ApiError.badRequest('Estoque insuficiente para reativar este pedido');
    }
  }
}

