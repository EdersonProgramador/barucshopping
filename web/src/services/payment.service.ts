import { api } from '@/lib/api';

export interface PaymentsConfig {
  mode: 'fake' | 'mercadopago';
  /** Mercado Pago public key — safe to expose; it only tokenizes cards. */
  publicKey: string | null;
}

export const paymentService = {
  async getConfig() {
    const { data } = await api.get<PaymentsConfig>('/payments/config');
    return data;
  },
};
