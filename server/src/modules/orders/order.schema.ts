import { z } from 'zod';

export const shippingQuoteSchema = z.object({
  zipCode: z.string().regex(/^\d{5}-?\d{3}$/, 'CEP inválido'),
  subtotal: z.number().int().min(0),
});

export const checkoutSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().int().min(1).max(99),
      })
    )
    .min(1, 'O carrinho está vazio'),
  addressId: z.string().min(1),
  shippingMethod: z.enum(['standard', 'express', 'priority']),
  couponCode: z
    .string()
    .transform((v) => v.trim().toUpperCase())
    .optional(),
  payment: z.object({
    method: z.enum(['CREDIT_CARD', 'PIX', 'BOLETO']),
    // Fake mode only: raw card number (simulation rule — 0000 = declined).
    // Never sent to a real gateway.
    cardNumber: z
      .string()
      .regex(/^\d{16}$/, 'Número do cartão inválido')
      .optional(),
    cardHolder: z.string().max(80).optional(),
    // Real mode (Mercado Pago) only: card token created in the browser with
    // MercadoPago.js + the public key. Raw card data never reaches the server.
    cardToken: z.string().min(1).optional(),
    installments: z.number().int().min(1).max(12).default(1),
    // Buyer CPF (digits only) — required by Mercado Pago for card payments.
    payerCpf: z
      .string()
      .regex(/^\d{11}$/, 'CPF inválido')
      .optional(),
  }),
});

export type CheckoutInput = z.infer<typeof checkoutSchema>;

export const updateStatusSchema = z.object({
  status: z.enum(['PENDING', 'PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED']),
  // Rastreio manual (fluxo Dropi, sem API): o admin informa o código e a
  // transportadora ao marcar o pedido como SHIPPED. Opcional e aceito em
  // qualquer transição — o front do cliente exibe na página do pedido.
  trackingNumber: z.string().trim().min(3).max(60).optional(),
  carrier: z.string().trim().min(2).max(60).optional(),
});
