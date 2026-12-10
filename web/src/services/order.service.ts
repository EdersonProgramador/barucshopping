import { api } from '@/lib/api';
import type { CouponValidation, Order, Paginated, OrderStatus, ShippingOption } from '@/types';

export interface CheckoutInput {
  items: { productId: string; quantity: number }[];
  addressId: string;
  shippingMethod: 'standard' | 'express' | 'priority';
  couponCode?: string;
  payment: {
    method: 'CREDIT_CARD' | 'PIX' | 'BOLETO';
    cardNumber?: string;
    cardHolder?: string;
    /** Real mode only: card token from MercadoPago.js (see lib/mercadopago.ts). */
    cardToken?: string;
    installments?: number;
    /** Real mode only: buyer CPF (digits only), required for boleto and card payments. Pix never needs it. */
    payerCpf?: string;
  };
}

export interface GuestCheckoutInput {
  items: { productId: string; quantity: number }[];
  guest: { name: string; email: string; phone: string };
  address: {
    label?: string;
    zipCode: string;
    street: string;
    number: string;
    complement?: string;
    district: string;
    city: string;
    state: string;
    phone: string;
  };
  shippingMethod: 'standard' | 'express' | 'priority';
  couponCode?: string;
  payment: CheckoutInput['payment'];
}

export const orderService = {
  async quoteShipping(zipCode: string, subtotal: number) {
    const { data } = await api.post<ShippingOption[]>('/orders/shipping/quote', {
      zipCode,
      subtotal,
    });
    return data;
  },

  async validateCoupon(code: string, subtotal: number) {
    const { data } = await api.post<CouponValidation>('/coupons/validate', { code, subtotal });
    return data;
  },

  async checkout(input: CheckoutInput) {
    const { data } = await api.post<Order>('/orders/checkout', input);
    return data;
  },

  /** Checkout como visitante (prévia v2): sem login, sem conta. */
  async guestCheckout(input: GuestCheckoutInput) {
    const { data } = await api.post<Order>('/orders/checkout/guest', input);
    return data;
  },

  /** Consulta de pedido por código + e-mail (visitante ou cliente). */
  async trackOrder(code: string, email: string) {
    const { data } = await api.get<Order>('/orders/track', { params: { code, email } });
    return data;
  },

  async listMine() {
    const { data } = await api.get<Order[]>('/orders/mine');
    return data;
  },

  async getMine(id: string) {
    const { data } = await api.get<Order>(`/orders/mine/${id}`);
    return data;
  },

  async cancelMine(id: string) {
    const { data } = await api.post<Order>(`/orders/mine/${id}/cancel`);
    return data;
  },

  async reorder(id: string) {
    const { data } = await api.post<{ added: number; total: number }>(`/orders/mine/${id}/reorder`);
    return data;
  },

  async listAll(params: { page?: number; status?: OrderStatus } = {}) {
    const { data } = await api.get<Paginated<Order>>('/orders', { params });
    return data;
  },

  async updateStatus(
    id: string,
    status: OrderStatus,
    tracking?: { trackingNumber?: string; carrier?: string },
  ) {
    const { data } = await api.patch<Order>(`/orders/${id}/status`, { status, ...tracking });
    return data;
  },
};
