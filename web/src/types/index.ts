export type Role = 'CUSTOMER' | 'ADMIN';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  avatar: string | null;
  loyaltyPoints: number;
  createdAt: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  image: string | null;
  parentId: string | null;
  _count?: { products: number };
}

export interface Product {
  id: string;
  title: string;
  slug: string;
  description: string;
  price: number; // cents
  discount: number; // percentage
  images: string[];
  categoryId: string;
  category?: Pick<Category, 'id' | 'name' | 'slug'>;
  stock: number;
  rating: number;
  reviewCount: number;
  sold: number;
  tags: string[];
  isFeatured: boolean;
  isActive: boolean;
  // Prévia v2: marca, tamanho e prazo de entrega (dropshipping) — nulos
  // até o backfill; o card exibe só quando informados.
  brand: string | null;
  size: string | null;
  deliveryDaysMin: number | null;
  deliveryDaysMax: number | null;
  // Origem do produto: preenchidos só nos importados (AliExpress/CJ).
  // A vitrine usa isso para não prometer envio em 24h nem garantia que
  // o fornecedor internacional ainda não comprovou.
  aliexpressProductId?: string | null;
  cjProductId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
}

export interface Paginated<T> {
  data: T[];
  meta: PaginationMeta;
}

export interface Review {
  id: string;
  rating: number;
  title: string | null;
  comment: string;
  images: string[];
  verified: boolean;
  helpfulCount: number;
  createdAt: string;
  user: Pick<User, 'id' | 'name' | 'avatar'>;
}

export interface RatingBucket {
  rating: number;
  count: number;
}

export type LevelKey = 'BRONZE' | 'SILVER' | 'GOLD' | 'DIAMOND';

export interface LoyaltyLevel {
  key: LevelKey;
  label: string;
  min: number;
  next: number | null;
}

export interface PointsEntry {
  id: string;
  amount: number;
  reason: 'ORDER' | 'REVIEW' | 'SIGNUP' | 'REDEEM';
  createdAt: string;
}

export interface LoyaltySummary {
  points: number;
  level: LoyaltyLevel;
  pointsToNext: number;
  progress: number;
  entries: PointsEntry[];
}

export interface Notification {
  id: string;
  type: 'ORDER' | 'POINTS' | 'STOCK' | 'SYSTEM';
  title: string;
  body: string;
  link: string | null;
  read: boolean;
  createdAt: string;
}

export interface Address {
  id: string;
  label: string;
  street: string;
  number: string;
  complement: string | null;
  district: string;
  city: string;
  state: string;
  zipCode: string;
  // Telefone do destinatário (só dígitos, DDD + número). Obrigatório no
  // checkout: o fornecedor exige telefone para criar o pedido.
  phone: string | null;
  isDefault: boolean;
}

export type OrderStatus = 'PENDING' | 'PAID' | 'PROCESSING' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED';
export type PaymentMethod = 'CREDIT_CARD' | 'PIX' | 'BOLETO';
export type PaymentStatus = 'PENDING' | 'APPROVED' | 'DECLINED' | 'REFUNDED';

export interface OrderItem {
  id: string;
  productId: string | null;
  title: string;
  image: string;
  price: number;
  quantity: number;
}

export interface Payment {
  id: string;
  method: PaymentMethod;
  status: PaymentStatus;
  amount: number;
  cardLast4: string | null;
  paidAt: string | null;
  /** Real gateway (Mercado Pago) — null for the simulated payment. */
  gateway?: string | null;
  gatewayPaymentId?: string | null;
  /** Pix copia e cola. */
  pixQrCode?: string | null;
  /** QR Code image (base64 PNG, no data-URI prefix). */
  pixQrCodeBase64?: string | null;
  /** Boleto / ticket URL. */
  boletoUrl?: string | null;
  /** When the Pix/boleto expires. */
  expiresAt?: string | null;
}

export interface Order {
  id: string;
  code: string;
  status: OrderStatus;
  subtotal: number;
  discount: number;
  shippingCost: number;
  total: number;
  couponCode: string | null;
  shippingMethod: string;
  shippingAddress: Omit<Address, 'id' | 'isDefault'>;
  // Rastreio manual (fluxo Dropi): preenchido pelo admin ao enviar o pedido.
  trackingNumber: string | null;
  carrier: string | null;
  items: OrderItem[];
  payment: Payment | null;
  createdAt: string;
  user?: Pick<User, 'id' | 'name' | 'email'> | null;
  // Compra como visitante (prévia v2): sem conta — user é nulo e os dados
  // do comprador ficam aqui.
  guestName?: string | null;
  guestEmail?: string | null;
  guestPhone?: string | null;
}

export interface ShippingOption {
  id: 'standard' | 'express' | 'priority';
  label: string;
  carrier: string;
  price: number;
  estimatedDays: { min: number; max: number };
}

/**
 * Item da fila de atendimento Dropi: item do pedido + dados do fornecedor
 * (SKU e custo na Dropi) para copiar no painel da Dropi.
 */
export interface FulfillmentItem extends OrderItem {
  product?: {
    supplierSku: string | null;
    costPrice: number | null; // cents
    supplier: { name: string } | null;
  } | null;
}

/**
 * Tarefa da fila de atendimento Dropi (DropshipOrder com source='dropi').
 * status: 'AWAITING_PAYMENT' = aguardando compra na Dropi;
 * 'PROCESSING' = pedido feito na Dropi, aguardando envio do fornecedor.
 */
export interface FulfillmentTask {
  id: string;
  orderId: string;
  supplierId: string;
  status: string;
  supplierOrderId: string | null;
  trackingNumber: string | null;
  carrier: string | null;
  costCents: number;
  createdAt: string;
  updatedAt: string;
  supplier: { id: string; name: string };
  order: Omit<Order, 'items'> & { items: FulfillmentItem[] };
}

export interface CouponValidation {
  code: string;
  type: 'PERCENTAGE' | 'FIXED';
  value: number;
  discount: number; // cents
}

export interface Coupon {
  id: string;
  code: string;
  type: 'PERCENTAGE' | 'FIXED';
  value: number;
  minSubtotal: number | null;
  maxUses: number | null;
  usedCount: number;
  expiresAt: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface WishlistItem {
  id: string;
  createdAt: string;
  product: Product;
}

export interface DashboardData {
  totals: {
    revenue: number;
    orders: number;
    customers: number;
    products: number;
    lowStock: number;
  };
  revenueByMonth: { key: string; label: string; revenue: number; orders: number }[];
  ordersByStatus: { status: OrderStatus; count: number }[];
  topProducts: Pick<Product, 'id' | 'title' | 'slug' | 'images' | 'sold' | 'price' | 'discount'>[];
  recentOrders: (Order & { user: { name: string; email: string } | null })[];
}

export interface AuthResponse {
  user: User;
  accessToken: string;
  refreshToken: string;
}

/** Admin view of a customer: profile + addresses + full order history. */
export interface CustomerDetail extends User {
  addresses: Address[];
  orders: Order[];
}

// ---- CJ Dropshipping (2ª fonte internacional) ---------------------------
// A busca não devolve o código da variação (vid): o frete é cotado na
// importação (o retorno traz a melhor opção) e, depois, pelo supplierSku
// do produto importado.
/** Um item da busca na CJ (POST /admin/dropshipping/cj/search). */
export interface CJSearchProduct {
  productId: string;
  title: string;
  image?: string;
  /** Menor custo entre as variações, em centavos (BRL, convertido). */
  priceCents: number;
  /** Menor custo entre as variações, em USD. */
  priceUsd: number;
  stock: number;
  supplierName?: string;
  categoryName?: string;
  /** Nº de pedidos do produto na CJ — só quando a busca pede "mais vendidos". */
  ordersCount?: number;
  /** Nº de vezes que o produto foi listado na CJ (proxy de popularidade). */
  listedNum?: number;
}

/** Ordenação da busca na CJ. */
export type CJSearchSort = 'relevance' | 'best-sellers';

export interface CJSearchResult {
  products: CJSearchProduct[];
  total: number;
  page: number;
  totalPages: number;
}

export interface CJFreightOption {
  serviceName: string;
  deliveryDaysMin: number;
  deliveryDaysMax: number;
  /** Frete em centavos (BRL, convertido). */
  freightCents: number;
  freightUsd: number;
  trackingAvailable: boolean;
}

export interface CJSupplierScore {
  score: number;
  rejected: boolean;
  reasons: string[];
}

/** Retorno de POST /admin/dropshipping/cj/import (sempre publish: false). */
export interface CJImportResult {
  product: Product & {
    supplierSku?: string | null;
    costPrice?: number | null;
    supplier?: { id: string; name: string; score?: number | null };
  };
  supplierScore: CJSupplierScore;
  costCents: number;
  costUsd: number;
  usdBrlRate: number;
  sellingPriceCents: number;
  marginCents: number;
  freight: CJFreightOption | null;
  warning?: string | null;
}
