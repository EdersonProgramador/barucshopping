import { Router } from 'express';
import { WebhookSignatureValidator } from 'mercadopago';
import { env } from '../../config/env';
import { paymentService } from './payment.service';

/**
 * Public payment routes — mounted at /api/payments (see routes/index.ts).
 *
 *   GET  /api/payments/config
 *     What the browser needs to render the checkout: the active mode and,
 *     in real mode, the Mercado Pago *public* key (safe to expose — it only
 *     tokenizes cards, it cannot charge anything).
 *
 *   POST /api/payments/webhooks/mercadopago
 *     Mercado Pago payment notifications. NO auth cookie/JWT — Mercado Pago
 *     calls this server-to-server. Authenticity comes from the `x-signature`
 *     header, validated with MERCADOPAGO_WEBHOOK_SECRET (HMAC-SHA256, SDK
 *     validator). The notification body is NEVER trusted as state: the
 *     handler re-fetches the payment from the Mercado Pago API and only
 *     then updates the order. Always answers 200 to Mercado Pago after
 *     processing (a 4xx/5xx makes Mercado Pago retry the notification).
 */

export const paymentRoutes = Router();

paymentRoutes.get('/config', (_req, res) => {
  res.json({
    mode: env.PAYMENTS_MODE,
    publicKey:
      env.PAYMENTS_MODE === 'mercadopago' ? (env.MERCADOPAGO_PUBLIC_KEY ?? null) : null,
  });
});

paymentRoutes.post('/webhooks/mercadopago', async (req, res, next) => {
  try {
    // Mercado Pago sends `?type=payment&data.id=<paymentId>`; some
    // notifications also carry the same fields in the JSON body.
    const query = req.query as Record<string, string | string[] | undefined>;
    const body = (req.body ?? {}) as {
      type?: string;
      topic?: string;
      data?: { id?: string | number };
    };
    const type = typeof query.type === 'string' ? query.type : body.type;
    const dataId =
      typeof query['data.id'] === 'string'
        ? query['data.id']
        : body.data?.id !== undefined
          ? String(body.data.id)
          : undefined;

    // Only payment notifications change orders; merchant_order and test
    // pings are acknowledged and ignored.
    if (type !== 'payment' || !dataId) {
      res.status(200).json({ ok: true, ignored: true });
      return;
    }

    if (!env.MERCADOPAGO_WEBHOOK_SECRET) {
      // Fail closed: without the secret we cannot prove the call came
      // from Mercado Pago. Configure it in "Suas integrações" (see README).
      res.status(503).json({ ok: false, error: 'webhook secret not configured' });
      return;
    }

    try {
      WebhookSignatureValidator.validate({
        xSignature: req.headers['x-signature'],
        xRequestId: req.headers['x-request-id'],
        dataId,
        secret: env.MERCADOPAGO_WEBHOOK_SECRET,
        toleranceSeconds: 300,
      });
    } catch {
      // Invalid signature: forged or misconfigured notification. Log only
      // the request id (never the secret or the header value).
      console.warn(
        '[payments] webhook com assinatura inválida rejeitado',
        `x-request-id=${req.headers['x-request-id'] ?? 'ausente'}`
      );
      res.status(401).json({ ok: false, error: 'invalid signature' });
      return;
    }

    const result = await paymentService.confirmMercadoPagoPayment(dataId);
    res.status(200).json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});
