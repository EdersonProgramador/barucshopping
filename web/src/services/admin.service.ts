import { api } from '@/lib/api';
import type {
  Category,
  CJFreightOption,
  CJImportResult,
  CJSearchResult,
  CJSearchSort,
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

  // ---- CJ Dropshipping (2ª fonte internacional). A busca não devolve o
  // código da variação (vid): o frete é cotado na importação (o retorno
  // traz a melhor opção) e, depois, pelo supplierSku do produto importado.
  async cjSearch(keywords: string, page = 1, sort: CJSearchSort = 'relevance') {
    const { data } = await api.post<CJSearchResult>('/admin/dropshipping/cj/search', {
      keywords,
      page,
      sort,
    });
    return data;
  },

  async cjFreight(vid: string, quantity = 1) {
    const { data } = await api.post<{
      options: CJFreightOption[];
      best: CJFreightOption | null;
    }>('/admin/dropshipping/cj/freight', { vid, quantity });
    return data;
  },

  /**
   * Importa um produto CJ sempre como INATIVO (publish: false) para revisão.
   * Nada é publicado por esta chamada.
   */
  async cjImport(input: {
    cjProductId: string;
    categoryId: string;
    markupPercent: number;
    titleOverride?: string;
  }) {
    const { data } = await api.post<CJImportResult>('/admin/dropshipping/cj/import', {
      ...input,
      publish: false,
    });
    return data;
  },

  // ---- AliExpress Dropshipping. A busca devolve o payload bruto da
  // plataforma (o formato varia por versão da API); a tela extrai os
  // produtos dele com tolerância e mostra o JSON bruto quando não reconhece
  // a estrutura. Usa o token OAuth guardado no banco (sessão).
  async aliexpressAuthStatus() {
    const { data } = await api.get<{
      authorized: boolean;
      sellerId: string | null;
      expiresAt: string | null;
      expired: boolean;
    }>('/admin/dropshipping/auth/status');
    return data;
  },

  async aliexpressSearch(
    keywords: string,
    page = 1,
    categoryId?: string,
    mode?: 'selection' | 'recommend' | 'orders',
  ) {
    const { data } = await api.post<{
      products: Array<{
        id: string;
        title: string;
        price?: string;
        image?: string;
        orders?: string;
        rating?: string;
        categoryId?: string;
        categoryName?: string | null;
        brand?: string;
        storeName?: string;
      }> | null;
      totalCount: number | null;
      raw: unknown;
    }>('/admin/dropshipping/aliexpress/search', {
      keywords,
      page,
      ...(categoryId ? { categoryId } : {}),
      ...(mode ? { mode } : {}),
    });
    return data;
  },

  /** Árvore de categorias do AliExpress para o filtro da busca. */
  async aliexpressCategories() {
    const { data } = await api.get<{
      categories: Array<{
        id: string;
        name: string;
        level: number;
        isLeaf: boolean;
        children: Array<{
          id: string;
          name: string;
          level: number;
          isLeaf: boolean;
          children: unknown[];
        }>;
      }>;
      unavailable: boolean;
    }>('/admin/dropshipping/aliexpress/categories');
    return data;
  },

  /**
   * Avaliação do vendedor antes de importar: dados da loja, score do
   * fornecedor e frete — sem criar produto. Nada é publicado por aqui.
   */
  async aliexpressPreview(productId: string) {
    const { data } = await api.get<{
      product: {
        id: string;
        title: string;
        image: string | null;
        costCents: number;
        stock: number;
        storeId: string;
        storeName: string;
        shipsFrom: string | null;
        isChoice: boolean;
        positiveFeedbackRate: number | null;
        ordersCount: number | null;
      };
      supplierScore: { score: number; rejected: boolean; reasons: string[] };
      logistics: Array<{
        serviceName: string;
        deliveryDaysMin: number;
        deliveryDaysMax: number;
        freightCents: number;
      }>;
      warning: string | null;
    }>(`/admin/dropshipping/aliexpress/product/${encodeURIComponent(productId)}/preview`);
    return data;
  },

  /**
   * Importa um produto AliExpress sempre como INATIVO (publish: false) para
   * revisão. Nada é publicado por esta chamada.
   */
  async aliexpressImport(input: {
    aliexpressProductId: string;
    categoryId: string;
    markupPercent: number;
    titleOverride?: string;
  }) {
    const { data } = await api.post<{
      product: { id: string; title: string };
      supplierScore: { score: number; rejected: boolean; reasons: string[] };
      costCents: number;
      sellingPriceCents: number;
      marginCents: number;
      warning: string | null;
    }>('/admin/dropshipping/import', {
      ...input,
      publish: false,
    });
    return data;
  },
};
