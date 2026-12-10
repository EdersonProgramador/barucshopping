import { api } from '@/lib/api';
import type {
  Category,
  Coupon,
  CustomerDetail,
  DashboardData,
  FulfillmentTask,
  Paginated,
  User,
} from '@/types';

export const adminService = {
  async dashboard() {
    const { data } = await api.get<DashboardData>('/dashboard');
    return data;
  },

  async users(params: { page?: number; search?: string } = {}) {
    const { data } = await api.get<Paginated<User & { _count: { orders: number } }>>('/users', {
      params,
    });
    return data;
  },

  async userDetail(id: string) {
    const { data } = await api.get<CustomerDetail>(`/users/${id}`);
    return data;
  },

  // ---- Categories
  async createCategory(input: { name: string; description?: string; image?: string }) {
    const { data } = await api.post<Category>('/categories', input);
    return data;
  },

  async updateCategory(id: string, input: { name?: string; description?: string; image?: string }) {
    const { data } = await api.patch<Category>(`/categories/${id}`, input);
    return data;
  },

  async removeCategory(id: string) {
    await api.delete(`/categories/${id}`);
  },

  // ---- Coupons
  async coupons() {
    const { data } = await api.get<Coupon[]>('/coupons');
    return data;
  },

  async createCoupon(input: Partial<Coupon> & { code: string; type: Coupon['type']; value: number }) {
    const { data } = await api.post<Coupon>('/coupons', input);
    return data;
  },

  async updateCoupon(id: string, input: Partial<Coupon>) {
    const { data } = await api.patch<Coupon>(`/coupons/${id}`, input);
    return data;
  },

  async removeCoupon(id: string) {
    await api.delete(`/coupons/${id}`);
  },

  // ---- Fila de atendimento Dropi (pedidos pagos aguardando compra no
  // painel da Dropi). O pagamento ao fornecedor é manual — a fila só
  // organiza o trabalho.
  async fulfillment(status?: string) {
    const { data } = await api.get<FulfillmentTask[]>('/admin/dropshipping/fulfillment', {
      params: { status },
    });
    return data;
  },

  async markFulfillmentOrdered(id: string, supplierOrderId?: string) {
    const { data } = await api.post<FulfillmentTask>(
      `/admin/dropshipping/fulfillment/${id}/ordered`,
      { supplierOrderId },
    );
    return data;
  },

  /** Cria as tarefas que faltam para pedidos já PAID (ex.: pagos antes do deploy da fila). */
  async backfillFulfillment() {
    const { data } = await api.post<{ checkedOrders: number; createdTasks: number }>(
      '/admin/dropshipping/fulfillment/backfill',
    );
    return data;
  },
};
