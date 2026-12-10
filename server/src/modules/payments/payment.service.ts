import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { ApiError } from '../../utils/api-error';
import { mercadoPagoClient } from './mercadopago.client';
import { restockItems } from '../orders/order.service';
import { awardPoints, POINTS } from '../loyalty/loyalty.service';
import { notify } from '../notifications/notification.service';
import { createDropiTasks } from '../dropshipping/dropi-fulfillment.service';

/**
 * Confirms a payment from the gateway side. The webhook only *notifies*;
 * the source of truth is always a fresh GET on the Mercado Pago payment.
 *
 * Idempotent: a notification for an order that is already PAID (or already
 * CANCELLED) is a no-op — points and notifications are only created on the
 * PENDING -> PAID / PENDING -> CANCELLED transition, so a duplicated or
 * replayed webhook can never award points twice.
 *
 * Mercado Pago statuses handled:
 *   approved            -> order PAID, payment APPROVED, points + notify
 *   rejected/cancelled  -> order CANCELLED, payment DECLINED, stock back
 *   refunded/charged_back -> order CANCELLED, payment REFUNDED, stock back
 *   pending/in_process/authorized/in_mediation -> no change (still waiting)
 */

export type PaymentConfirmationResult =
  | { orderId: string; orderCode: string; orderStatus: string; paymentStatus: string }
  | { ignored: true; reason: string };

export const paymentService = {
  async confirmMercadoPagoPayment(
    gatewayPaymentId: string
  ): Promise<PaymentConfirmationResult> {
    const gateway = await mercadoPagoClient.getPayment(gatewayPaymentId);

    const payment = await prisma.payment.findFirst({
      where: { gatewayPaymentId },
      include: { order: { include: { items: true } } },
    });
    if (!payment) {
      throw ApiError.notFound(
        `Pagamento ${gatewayPaymentId} não encontrado na loja (webhook ignorado)`
      );
    }

    const order = payment.order as {
      id: string;
      code: string;
      userId: string;
      status: string;
      total: number;
      items: Array<{ productId: string | null; quantity: number }>;
    };

    if (gateway.status === 'approved') {
      if (order.status !== 'PENDING') {
        return { ignored: true, reason: `order already ${order.status}` };
      }
      const updated = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: 'APPROVED', paidAt: new Date() },
        });
        const earned = POINTS.perOrderTotal(order.total);
        await awardPoints(tx, order.userId, earned, 'ORDER');
        await notify(tx, {
          userId: order.userId,
          type: 'ORDER',
          title: `Pedido ${order.code} confirmado 🎉`,
          body: `Pagamento aprovado. Você ganhou ${earned} pontos Baruc!`,
          link: `/account/orders/${order.id}`,
        });
        return tx.order.update({
          where: { id: order.id },
          data: { status: 'PAID' },
          include: { items: true, payment: true },
        });
      });
      // Fila de atendimento Dropi (Fase 1): pedido pago com item Dropi
      // gera uma tarefa em /admin/fulfillment com os dados prontos para
      // copiar. Só organiza o trabalho manual — NÃO envia pedido a
      // fornecedor nenhum e NÃO paga ninguém. A criação é idempotente, e
      // uma falha aqui não desfaz o pagamento confirmado.
      createDropiTasks(updated.id).catch((err) => {
        console.error('[dropi-queue] falha ao criar tarefa do pedido', updated.code, err);
      });
      return {
        orderId: updated.id,
        orderCode: updated.code,
        orderStatus: 'PAID',
        paymentStatus: 'APPROVED',
      };
    }

    if (gateway.status === 'rejected' || gateway.status === 'cancelled') {
      if (order.status !== 'PENDING') {
        return { ignored: true, reason: `order already ${order.status}` };
      }
      const updated = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        await restockItems(tx, order.items);
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: 'DECLINED' },
        });
        await notify(tx, {
          userId: order.userId,
          type: 'ORDER',
          title: `Pagamento do pedido ${order.code} não aprovado`,
          body: 'Tente novamente com outro meio de pagamento.',
          link: `/account/orders/${order.id}`,
        });
        return tx.order.update({
          where: { id: order.id },
          data: { status: 'CANCELLED' },
          include: { items: true, payment: true },
        });
      });
      return {
        orderId: updated.id,
        orderCode: updated.code,
        orderStatus: 'CANCELLED',
        paymentStatus: 'DECLINED',
      };
    }

    if (gateway.status === 'refunded' || gateway.status === 'charged_back') {
      if (order.status === 'CANCELLED') {
        return { ignored: true, reason: 'order already CANCELLED' };
      }
      const updated = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        await restockItems(tx, order.items);
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: 'REFUNDED' },
        });
        return tx.order.update({
          where: { id: order.id },
          data: { status: 'CANCELLED' },
          include: { items: true, payment: true },
        });
      });
      return {
        orderId: updated.id,
        orderCode: updated.code,
        orderStatus: 'CANCELLED',
        paymentStatus: 'REFUNDED',
      };
    }

    // pending / in_process / authorized / in_mediation: still waiting.
    return { ignored: true, reason: `gateway status ${gateway.status}` };
  },
};
