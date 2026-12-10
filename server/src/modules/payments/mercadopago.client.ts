import { MercadoPagoConfig, Payment } from 'mercadopago';
import { env } from '../../config/env';
import { ApiError } from '../../utils/api-error';

/**
 * Mercado Pago Checkout Transparente — thin wrapper around the official
 * SDK (`mercadopago` v3.7.0, installed and verified in this workspace).
 *
 * Docs: https://www.mercadopago.com.br/developers/pt/docs/checkout-api
 *
 * SECURITY:
 *   - The access token lives only in MERCADOPAGO_ACCESS_TOKEN (server env).
 *     It is never logged, never returned to the browser and never stored
 *     in the database.
 *   - Card data NEVER reaches this server: the browser tokenizes the card
 *     with MercadoPago.js (public key) and sends only the token
 *     (see web/src/features/checkout/checkout-flow.tsx).
 *   - Every payment is created with a stable X-Idempotency-Key (the order
 *     id), so a retried request cannot charge the buyer twice.
 */

export type MercadoPagoMethod = 'pix' | 'card' | 'boleto';

export interface CreateMercadoPagoPaymentInput {
  orderId: string;
  orderCode: string;
  /** Total in cents (BRL), as stored in Prisma. */
  amountCents: number;
  method: MercadoPagoMethod;
  payerEmail: string;
  payerFirstName?: string;
  payerLastName?: string;
  /** Buyer CPF (digits only) — required by Mercado Pago for card token payments. */
  payerCpf?: string;
  /** Card token from MercadoPago.js — card method only. */
  cardToken?: string;
  /** Installments chosen by the buyer — card method only (default 1). */
  installments?: number;
  description: string;
}

export interface MercadoPagoPaymentResult {
  /** Mercado Pago payment id (stringified). */
  id: string;
  status: string;
  statusDetail?: string;
  /** Pix copia e cola. */
  qrCode?: string;
  /** QR Code image (base64 PNG, no data-URI prefix). */
  qrCodeBase64?: string;
  /** Boleto / ticket URL. */
  ticketUrl?: string;
  /** When the Pix/boleto expires. */
  expiresAt?: Date;
  /** Last 4 digits of the card, when the API reports them. */
  cardLast4?: string;
}

function getClient(): Payment {
  if (!env.MERCADOPAGO_ACCESS_TOKEN) {
    throw new ApiError(
      503,
      'Pagamentos reais indisponíveis: MERCADOPAGO_ACCESS_TOKEN não configurado.'
    );
  }
  return new Payment(new MercadoPagoConfig({ accessToken: env.MERCADOPAGO_ACCESS_TOKEN }));
}

/** Cents (Prisma) -> reais (Mercado Pago), avoiding float dust. */
function centsToReais(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

export const mercadoPagoClient = {
  /**
   * Creates a payment. Pix and boleto come back `pending` with the
   * instructions the buyer needs; a card payment usually comes back
   * `approved` (or `rejected` / `in_process`) right away.
   */
  async createPayment(input: CreateMercadoPagoPaymentInput): Promise<MercadoPagoPaymentResult> {
    const client = getClient();
    const amount = centsToReais(input.amountCents);

    const payer: Record<string, unknown> = { email: input.payerEmail };
    if (input.payerFirstName) payer.first_name = input.payerFirstName;
    if (input.payerLastName) payer.last_name = input.payerLastName;
    if (input.payerCpf) {
      payer.identification = { type: 'CPF', number: input.payerCpf.replace(/\D/g, '') };
    }

    const body: Record<string, unknown> = {
      transaction_amount: amount,
      description: input.description,
      external_reference: input.orderId,
      payer,
    };
    if (env.MERCADOPAGO_NOTIFICATION_URL) {
      body.notification_url = env.MERCADOPAGO_NOTIFICATION_URL;
    }

    if (input.method === 'pix') {
      body.payment_method_id = 'pix';
      // Pix expires in 24h by default; set it explicitly so the buyer sees
      // the same deadline we store in Payment.expiresAt.
      const expires = new Date(Date.now() + 24 * 60 * 60 * 1000);
      body.date_of_expiration = expires.toISOString();
    } else if (input.method === 'boleto') {
      // Boleto registrado exige a identificação do pagador — sem CPF o
      // Mercado Pago devolve 502 ("payer.identification.type/number
      // required"). O serviço já exige o CPF antes de chegar aqui; esta
      // trava é a última linha de defesa, com uma mensagem legível.
      if (!input.payerCpf) {
        throw new ApiError(400, 'CPF do pagador é obrigatório para gerar o boleto.');
      }
      body.payment_method_id = 'bolbradesco';
      const expires = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
      body.date_of_expiration = expires.toISOString();
    } else {
      if (!input.cardToken) {
        throw new ApiError(400, 'Token do cartão ausente: o cartão precisa ser tokenizado no navegador.');
      }
      body.token = input.cardToken;
      body.installments = input.installments ?? 1;
    }

    let response;
    try {
      response = await client.create({
        body: body as never,
        requestOptions: { idempotencyKey: `baruc-order-${input.orderId}` },
      });
    } catch (err) {
      // Never log the request body (it may contain the card token).
      const message = err instanceof Error ? err.message : 'erro desconhecido';
      throw new ApiError(502, `Falha ao criar o pagamento no Mercado Pago: ${message}`);
    }

    const tx = response.point_of_interaction?.transaction_data;
    const expiresAt = response.date_of_expiration
      ? new Date(response.date_of_expiration)
      : undefined;

    return {
      id: String(response.id),
      status: response.status ?? 'pending',
      statusDetail: response.status_detail,
      qrCode: tx?.qr_code,
      qrCodeBase64: tx?.qr_code_base64,
      ticketUrl: tx?.ticket_url,
      expiresAt,
      cardLast4: response.card?.last_four_digits
        ? String(response.card.last_four_digits).slice(-4)
        : undefined,
    };
  },

  /** Fetches the current state of a payment — the webhook trusts this, not the notification body. */
  async getPayment(gatewayPaymentId: string): Promise<MercadoPagoPaymentResult> {
    const client = getClient();
    let response;
    try {
      response = await client.get({ id: Number(gatewayPaymentId) });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'erro desconhecido';
      throw new ApiError(502, `Falha ao consultar o pagamento no Mercado Pago: ${message}`);
    }
    const tx = response.point_of_interaction?.transaction_data;
    return {
      id: String(response.id),
      status: response.status ?? 'pending',
      statusDetail: response.status_detail,
      qrCode: tx?.qr_code,
      qrCodeBase64: tx?.qr_code_base64,
      ticketUrl: tx?.ticket_url,
      expiresAt: response.date_of_expiration ? new Date(response.date_of_expiration) : undefined,
      cardLast4: response.card?.last_four_digits
        ? String(response.card.last_four_digits).slice(-4)
        : undefined,
    };
  },
};
