import { z } from 'zod';

export const shippingQuoteSchema = z.object({
  zipCode: z.string().regex(/^\d{5}-?\d{3}$/, 'CEP inválido'),
  subtotal: z.number().int().min(0),
});

export const checkoutItemsSchema = z
  .array(
    z.object({
      productId: z.string().min(1),
      quantity: z.number().int().min(1).max(99),
    })
  )
  .min(1, 'O carrinho está vazio');

export const checkoutPaymentSchema = z.object({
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
  // Buyer CPF (digits only). Required by Mercado Pago for boleto (o
  // boleto registrado não é gerado sem payer.identification) and for
  // card payments. Enforced in runCheckout (order.service.ts) when the
  // mercadopago gateway is active — Pix never needs it, and the fake
  // provider doesn't collect it. Validated as exactly 11 digits here.
  payerCpf: z
    .string()
    .regex(/^\d{11}$/, 'CPF inválido')
    .optional(),
});

export const checkoutSchema = z.object({
  items: checkoutItemsSchema,
  addressId: z.string().min(1),
  shippingMethod: z.enum(['standard', 'express', 'priority']),
  couponCode: z
    .string()
    .transform((v) => v.trim().toUpperCase())
    .optional(),
  payment: checkoutPaymentSchema,
});

export type CheckoutInput = z.infer<typeof checkoutSchema>;

// Endereço digitado pelo visitante (não é salvo como Address — não há
// conta). Os mesmos campos do AddressForm do front.
const guestAddressSchema = z.object({
  label: z.string().max(30).default('Casa'),
  zipCode: z.string().regex(/^\d{5}-?\d{3}$/, 'CEP inválido'),
  street: z.string().min(2, 'Informe a rua'),
  number: z.string().min(1, 'Informe o número'),
  complement: z.string().max(80).optional(),
  district: z.string().min(2, 'Informe o bairro'),
  city: z.string().min(2, 'Informe a cidade'),
  state: z.string().length(2, 'UF com 2 letras'),
  // Telefone do destinatário — obrigatório: o fornecedor (Dropi) exige
  // telefone para criar o pedido e entregar.
  phone: z.string().regex(/^\(\d{2}\) \d{4,5}-\d{4}$/, 'Telefone inválido'),
});

// Checkout como visitante (prévia v2): sem login, sem senha, sem conta.
// Nome, e-mail e telefone identificam o comprador; o e-mail é necessário
// para o pagamento via Mercado Pago (payer.email) e para consultar o
// pedido depois (GET /orders/track). Nenhuma conta é criada.
export const guestCheckoutSchema = z.object({
  items: checkoutItemsSchema,
  guest: z.object({
    name: z.string().trim().min(3, 'Informe seu nome').max(120),
    email: z.string().trim().toLowerCase().email('E-mail inválido'),
    phone: z.string().regex(/^\(\d{2}\) \d{4,5}-\d{4}$/, 'Telefone inválido'),
  }),
  address: guestAddressSchema,
  shippingMethod: z.enum(['standard', 'express', 'priority']),
  couponCode: z
    .string()
    .transform((v) => v.trim().toUpperCase())
    .optional(),
  payment: checkoutPaymentSchema,
});

export type GuestCheckoutInput = z.infer<typeof guestCheckoutSchema>;

// Consulta de pedido de visitante: código do pedido + e-mail do comprador.
export const trackOrderSchema = z.object({
  code: z.string().trim().min(1).max(20),
  email: z.string().trim().toLowerCase().email('E-mail inválido'),
});

export const updateStatusSchema = z.object({
  status: z.enum(['PENDING', 'PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED']),
  // Rastreio manual (fluxo Dropi, sem API): o admin informa o código e a
  // transportadora ao marcar o pedido como SHIPPED. Opcional e aceito em
  // qualquer transição — o front do cliente exibe na página do pedido.
  trackingNumber: z.string().trim().min(3).max(60).optional(),
  carrier: z.string().trim().min(2).max(60).optional(),
});
