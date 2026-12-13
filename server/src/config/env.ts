import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().default(3333),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  CLIENT_URL: z.string().default('http://localhost:3000'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_ACCESS_SECRET: z.string().min(1),
  JWT_REFRESH_SECRET: z.string().min(1),
  JWT_ACCESS_EXPIRES: z.string().default('15m'),
  JWT_REFRESH_EXPIRES: z.string().default('7d'),
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  // AliExpress Dropshipping (optional — integration stays disabled without them)
  ALIEXPRESS_APP_KEY: z.string().optional(),
  ALIEXPRESS_APP_SECRET: z.string().optional(),
  ALIEXPRESS_ACCESS_TOKEN: z.string().optional(),
  ALIEXPRESS_DS_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  // Dropify Dropshipping nacional (optional — integration stays disabled without them).
  // DROPIFY_API_BASE_URL has NO default: the API documentation is inside the
  // Dropify merchant panel (https://app.dropify.com.br) — confirm the base URL,
  // endpoint paths and auth scheme there before enabling (see dropify.client.ts).
  DROPIFY_API_BASE_URL: z.string().optional(),
  DROPIFY_API_TOKEN: z.string().optional(),
  DROPIFY_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  // CJ Dropshipping — Open API 2.0 (optional — integration stays disabled
  // without the key). CJ_API_KEY comes from the CJ panel (Apps → API app →
  // Personal Center → API tab → Add API). Prices at CJ are in USD: the
  // client converts them to BRL cents with CJ_USD_BRL_RATE — confirm the
  // rate before importing (see cj.client.ts and CJ_ACTIVATION.md).
  CJ_API_KEY: z.string().optional(),
  CJ_DS_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  CJ_USD_BRL_RATE: z.coerce.number().positive().default(5.5),
  // Payments — Mercado Pago Checkout Transparente (optional).
  // PAYMENTS_MODE=fake (default) keeps the simulated payment; set
  // PAYMENTS_MODE=mercadopago + MERCADOPAGO_ACCESS_TOKEN to charge for real.
  // No secret is ever logged and card data never reaches this server: in real
  // mode the browser tokenizes the card with MERCADOPAGO_PUBLIC_KEY (see
  // server/src/modules/payments/README.md).
  PAYMENTS_MODE: z.enum(['fake', 'mercadopago']).default('fake'),
  MERCADOPAGO_ACCESS_TOKEN: z.string().optional(),
  MERCADOPAGO_PUBLIC_KEY: z.string().optional(),
  MERCADOPAGO_WEBHOOK_SECRET: z.string().optional(),
  MERCADOPAGO_NOTIFICATION_URL: z.string().url().optional(),
  // Resend — captura de leads da agência e e-mails (opcional: sem a chave,
  // o lead é salvo só no banco e a rota responde captured:false).
  // Domínio barucshopping.com.br verificado no Resend (DKIM/SPF/DMARC).
  RESEND_API_KEY: z.string().optional(),
  RESEND_AUDIENCE_ID: z.string().optional(),
  RESEND_FROM: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.string().default('Ederson Almeida <contato@barucshopping.com.br>')
  ),
  LEAD_NOTIFICATION_EMAIL: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.string().email().optional()
  ),
  // WhatsApp Business Platform — API oficial da Meta (opcional: sem as
  // variáveis, o webhook recusa verificação e eventos). Número comercial
  // +55 11 93483-4957 em coexistência; app 'Ederson IA' no painel da Meta.
  // WHATSAPP_VERIFY_TOKEN: valor escolhido por nós, igual no painel da
  // Meta e aqui. WHATSAPP_APP_SECRET: segredo do app (assinatura do
  // webhook). WHATSAPP_ACCESS_TOKEN: token do usuário do sistema.
  // Nenhum desses valores vai para o código, chat ou log.
  WHATSAPP_VERIFY_TOKEN: z.string().optional(),
  WHATSAPP_APP_SECRET: z.string().optional(),
  WHATSAPP_ACCESS_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Invalid environment variables:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

export const isCloudinaryConfigured = Boolean(
  env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET
);

/** Mercado Pago is usable only when the mode is on AND the access token exists. */
export const isMercadoPagoConfigured = Boolean(
  env.PAYMENTS_MODE === 'mercadopago' && env.MERCADOPAGO_ACCESS_TOKEN
);
