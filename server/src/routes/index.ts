import { Router } from 'express';
import { authRoutes } from '../modules/auth/auth.routes';
import { userRoutes } from '../modules/users/user.routes';
import { productRoutes } from '../modules/products/product.routes';
import { categoryRoutes } from '../modules/categories/category.routes';
import { cartRoutes } from '../modules/cart/cart.routes';
import { wishlistRoutes } from '../modules/wishlist/wishlist.routes';
import { reviewRoutes } from '../modules/reviews/review.routes';
import { couponRoutes } from '../modules/coupons/coupon.routes';
import { addressRoutes } from '../modules/addresses/address.routes';
import { orderRoutes } from '../modules/orders/order.routes';
import { dashboardRoutes } from '../modules/dashboard/dashboard.routes';
import { uploadRoutes } from '../modules/uploads/upload.routes';
import { newsletterRoutes } from '../modules/newsletter/newsletter.routes';
import { leadsRoutes } from '../modules/leads/leads.routes';
import { loyaltyRoutes } from '../modules/loyalty/loyalty.routes';
import { notificationRoutes } from '../modules/notifications/notification.routes';
import { stockAlertRoutes } from '../modules/stock-alerts/stock-alert.routes';
import { dropshippingRoutes, dropshippingPublicRoutes } from '../modules/dropshipping/dropshipping.routes';
import { paymentRoutes } from '../modules/payments/payments.routes';
import { seoRoutes } from '../modules/seo/seo.routes';
import { whatsappRoutes } from '../modules/whatsapp/whatsapp.routes';

export const routes = Router();

routes.use('/auth', authRoutes);
routes.use('/users', userRoutes);
routes.use('/products', productRoutes);
routes.use('/categories', categoryRoutes);
routes.use('/cart', cartRoutes);
routes.use('/wishlist', wishlistRoutes);
routes.use('/reviews', reviewRoutes);
routes.use('/coupons', couponRoutes);
routes.use('/addresses', addressRoutes);
routes.use('/orders', orderRoutes);
routes.use('/dashboard', dashboardRoutes);
routes.use('/uploads', uploadRoutes);
routes.use('/newsletter', newsletterRoutes);
// Leads da agência: rota pública com CORS próprio (origin '*', sem
// credentials) — a página de vendas pode estar em outro domínio.
routes.use('/leads', leadsRoutes);
routes.use('/loyalty', loyaltyRoutes);
routes.use('/notifications', notificationRoutes);
routes.use('/stock-alerts', stockAlertRoutes);
// Public AliExpress OAuth callback (no auth — AliExpress redirects here):
// GET /api/dropshipping/aliexpress/callback
routes.use('/dropshipping', dropshippingPublicRoutes);
routes.use('/admin/dropshipping', dropshippingRoutes);
// Payments: public config (mode + public key) and the Mercado Pago webhook
// (no auth — authenticity comes from the x-signature header, see
// server/src/modules/payments/payments.routes.ts).
routes.use('/payments', paymentRoutes);
// SEO/Google: sitemap.xml + feed do Merchant Center (públicos, só
// produtos ativos). O front expõe em /sitemap.xml e /feed/google.xml.
routes.use('/seo', seoRoutes);
// WhatsApp API oficial (Meta): webhook público com verificação por token
// e assinatura HMAC — ver server/src/modules/whatsapp/whatsapp.routes.ts.
routes.use('/whatsapp', whatsappRoutes);
