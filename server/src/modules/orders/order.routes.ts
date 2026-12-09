import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { validate } from '../../middlewares/validate.middleware';
import { requireAdmin, requireAuth } from '../../middlewares/auth.middleware';
import { orderService } from './order.service';
import {
  checkoutSchema,
  guestCheckoutSchema,
  shippingQuoteSchema,
  trackOrderSchema,
  updateStatusSchema,
} from './order.schema';
import { quoteShipping } from './shipping.service';

export const orderRoutes = Router();

// Checkout como visitante é público: limite de tentativas para evitar
// abuso (mesmo padrão do login: 15 min por janela).
const guestCheckoutLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  message: { message: 'Muitas tentativas. Tente novamente em alguns minutos.' },
  standardHeaders: true,
  legacyHeaders: false,
});

orderRoutes.post('/shipping/quote', validate({ body: shippingQuoteSchema }), (req, res) => {
  res.json(quoteShipping(req.body.zipCode, req.body.subtotal));
});

orderRoutes.post('/checkout', requireAuth, validate({ body: checkoutSchema }), async (req, res, next) => {
  try {
    res.status(201).json(await orderService.checkout(req.user!.sub, req.body));
  } catch (err) {
    next(err);
  }
});

// Checkout como visitante (prévia v2): sem login, sem conta. O pedido é
// consultável depois por código + e-mail (GET /orders/track).
orderRoutes.post(
  '/checkout/guest',
  guestCheckoutLimiter,
  validate({ body: guestCheckoutSchema }),
  async (req, res, next) => {
    try {
      res.status(201).json(await orderService.guestCheckout(req.body));
    } catch (err) {
      next(err);
    }
  }
);

// Consulta pública de pedido por código + e-mail (visitante ou cliente).
orderRoutes.get('/track', validate({ query: trackOrderSchema }), async (req, res, next) => {
  try {
    const { code, email } = req.query as unknown as z.infer<typeof trackOrderSchema>;
    res.json(await orderService.trackOrder(code, email));
  } catch (err) {
    next(err);
  }
});

orderRoutes.get('/mine', requireAuth, async (req, res, next) => {
  try {
    res.json(await orderService.listMine(req.user!.sub));
  } catch (err) {
    next(err);
  }
});

orderRoutes.get('/mine/:id', requireAuth, async (req, res, next) => {
  try {
    res.json(await orderService.getMine(req.user!.sub, req.params.id));
  } catch (err) {
    next(err);
  }
});

orderRoutes.post('/mine/:id/cancel', requireAuth, async (req, res, next) => {
  try {
    res.json(await orderService.cancelMine(req.user!.sub, req.params.id));
  } catch (err) {
    next(err);
  }
});

orderRoutes.post('/mine/:id/reorder', requireAuth, async (req, res, next) => {
  try {
    res.json(await orderService.reorder(req.user!.sub, req.params.id));
  } catch (err) {
    next(err);
  }
});

// ---------- Admin ----------

const listAllSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(60).default(15),
  status: z.enum(['PENDING', 'PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED']).optional(),
});

orderRoutes.get('/', requireAdmin, validate({ query: listAllSchema }), async (req, res, next) => {
  try {
    res.json(await orderService.listAll(req.query as unknown as z.infer<typeof listAllSchema>));
  } catch (err) {
    next(err);
  }
});

orderRoutes.patch(
  '/:id/status',
  requireAdmin,
  validate({ body: updateStatusSchema }),
  async (req, res, next) => {
    try {
      res.json(
        await orderService.updateStatus(req.params.id, req.body.status, {
          trackingNumber: req.body.trackingNumber,
          carrier: req.body.carrier,
        }),
      );
    } catch (err) {
      next(err);
    }
  }
);
