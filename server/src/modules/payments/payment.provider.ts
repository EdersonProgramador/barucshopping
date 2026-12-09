import crypto from 'node:crypto';
import type { PaymentMethod } from '../../types';
import { env, isMercadoPagoConfigured } from '../../config/env';
import { ApiError } from '../../utils/api-error';
import { mercadoPagoClient, type MercadoPagoMethod } from './mercadopago.client';

/**
 * Payment provider abstraction. The checkout flow talks only to this
 * interface; swapping gateways later means adding one provider here,
 * not touching the order flow.
 *
 * Modes (PAYMENTS_MODE):
 *   - `fake` (default): deterministic simulation, same as before — a card
 *     ending in 0000 is declined, everything else is approved instantly.
 *   - `mercadopago`: real charges via the Mercado Pago Checkout
 *     Transparente (see mercadopago.client.ts). Requires
 *     MERCADOPAGO_ACCESS_TOKEN; without it checkout fails closed with 503.
 */

export type ProviderPaymentStatus = 'APPROVED' | 'PENDING' | 'DECLINED';

export interface CreatePaymentInput {
  orderId: string;
  orderCode: string;
  amountCents: number;
  method: PaymentMethod;
  payerEmail: string;
  payerFirstName?: string;
  payerLastName?: string;
  payerCpf?: string;
  /** Card token from MercadoPago.js — real card payments only. */
  cardToken?: string;
  /** Raw card number — FAKE mode only (simulation rule). Never sent to a real gateway. */
  cardNumber?: string;
  installments?: number;
  description: string;
}

export interface CreatedPayment {
  status: ProviderPaymentStatus;
  /** Local transaction id stored in Payment.transactionId. */
  transactionId: string;
  gateway: 'fake' | 'mercadopago';
  gatewayPaymentId?: string;
  pixQrCode?: string;
  pixQrCodeBase64?: string;
  boletoUrl?: string;
  expiresAt?: Date;
  cardLast4?: string;
}

export interface PaymentProvider {
  readonly gateway: 'fake' | 'mercadopago';
  createPayment(input: CreatePaymentInput): Promise<CreatedPayment>;
}

const toMercadoPagoMethod = (method: PaymentMethod): MercadoPagoMethod =>
  method === 'PIX' ? 'pix' : method === 'BOLETO' ? 'boleto' : 'card';

const fakePaymentProvider: PaymentProvider = {
  gateway: 'fake',
  async createPayment(input: CreatePaymentInput): Promise<CreatedPayment> {
    // Deterministic simulation (unchanged from the old processFakePayment):
    // a card number ending in 0000 is declined; everything else is approved.
    const declined = input.method === 'CREDIT_CARD' && input.cardNumber?.endsWith('0000');
    return {
      status: declined ? 'DECLINED' : 'APPROVED',
      transactionId: `txn_${crypto.randomBytes(10).toString('hex')}`,
      gateway: 'fake',
      cardLast4: input.cardNumber?.slice(-4),
    };
  },
};

const mercadoPagoProvider: PaymentProvider = {
  gateway: 'mercadopago',
  async createPayment(input: CreatePaymentInput): Promise<CreatedPayment> {
    const result = await mercadoPagoClient.createPayment({
      orderId: input.orderId,
      orderCode: input.orderCode,
      amountCents: input.amountCents,
      method: toMercadoPagoMethod(input.method),
      payerEmail: input.payerEmail,
      payerFirstName: input.payerFirstName,
      payerLastName: input.payerLastName,
      payerCpf: input.payerCpf,
      cardToken: input.cardToken,
      installments: input.installments,
      description: input.description,
    });

    const status: ProviderPaymentStatus =
      result.status === 'approved'
        ? 'APPROVED'
        : result.status === 'rejected' || result.status === 'cancelled'
          ? 'DECLINED'
          : 'PENDING';

    return {
      status,
      transactionId: `mp_${result.id}`,
      gateway: 'mercadopago',
      gatewayPaymentId: result.id,
      pixQrCode: result.qrCode,
      pixQrCodeBase64: result.qrCodeBase64,
      boletoUrl: result.ticketUrl,
      expiresAt: result.expiresAt,
      cardLast4: result.cardLast4,
    };
  },
};

/**
 * Resolves the active provider. Fails closed: asking for real payments
 * without credentials is a 503, never a silent fallback to fake.
 */
export function resolvePaymentProvider(): PaymentProvider {
  if (env.PAYMENTS_MODE === 'mercadopago') {
    if (!isMercadoPagoConfigured) {
      throw new ApiError(
        503,
        'Pagamentos reais indisponíveis: configure MERCADOPAGO_ACCESS_TOKEN ou volte PAYMENTS_MODE para fake.'
      );
    }
    return mercadoPagoProvider;
  }
  return fakePaymentProvider;
}
