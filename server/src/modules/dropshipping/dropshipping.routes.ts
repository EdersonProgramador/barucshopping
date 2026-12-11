import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middlewares/validate.middleware';
import { requireAdmin } from '../../middlewares/auth.middleware';
import { ApiError } from '../../utils/api-error';
import { dropshippingService, CJ_QUOTE_ZIP } from './dropshipping.service';
import { cjClient } from './cj.client';
import {
  backfillDropiQueue,
  listDropiQueue,
  markDropiOrdered,
} from './dropi-fulfillment.service';
import { getAliExpressAuthStatus, handleAliExpressCallback } from './aliexpress.auth';
import { aliexpressClient } from './aliexpress.client';

/**
 * Public AliExpress OAuth callback — mounted at /api/dropshipping (see
 * routes/index.ts), i.e. GET /api/dropshipping/aliexpress/callback, the URL
 * registered for the BarucShopping app (AppKey 564688) in the AliExpress
 * Open Platform. NO auth: AliExpress redirects the seller's browser here.
 */
export const dropshippingPublicRoutes = Router();

dropshippingPublicRoutes.get('/aliexpress/callback', async (req, res, next) => {
  try {
    const result = await handleAliExpressCallback({
      code: typeof req.query.code === 'string' ? req.query.code : undefined,
      state: typeof req.query.state === 'string' ? req.query.state : undefined,
      error: typeof req.query.error === 'string' ? req.query.error : undefined,
    });
    // Human-friendly landing for the seller's browser; the API result is
    // JSON so the admin panel can also consume it.
    if (req.accepts('html')) {
      res.send(
        '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>BarucShopping — AliExpress conectado</title></head>' +
          '<body style="font-family:sans-serif;padding:2rem"><h1>AliExpress conectado com sucesso</h1>' +
          '<p>O app BarucShopping foi autorizado. Você pode fechar esta janela e voltar ao painel da loja.</p></body></html>',
      );
      return;
    }
    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Admin routes — mounted at /api/admin/dropshipping (see routes/index.ts).
// All admin routes are admin-only. No customer-facing endpoint exposes
// supplier costs, AliExpress ids, fulfillment state or tokens.
// ---------------------------------------------------------------------------
export const dropshippingRoutes = Router();

dropshippingRoutes.use(requireAdmin);

dropshippingRoutes.get('/status', async (_req, res, next) => {
  try {
    res.json(await dropshippingService.getStatus());
  } catch (err) {
    next(err);
  }
});

dropshippingRoutes.get('/auth/status', async (_req, res, next) => {
  try {
    res.json(await getAliExpressAuthStatus());
  } catch (err) {
    next(err);
  }
});

// Busca no catálogo DS do AliExpress (método aliexpress.ds.text.search).
// Devolve os produtos extraídos no servidor, cada um com a categoria do
// AliExpress (id + nome em português, via aliexpress.ds.category.get) e o
// total de resultados — mais o payload bruto para a tela mostrar quando o
// formato não for reconhecido. Aceita um filtro opcional por categoria
// (categoryId do AliExpress). Usa o token OAuth guardado no banco (sessão),
// com refresh automático.
const aliexpressSearchSchema = z.object({
  // keywords may be empty: keyWord is optional in text.search, and an empty
  // keyword + categoryId browses the catalogue without typing (DSers-like).
  keywords: z.string().trim().max(200).default(''),
  page: z.number().int().min(1).max(100).default(1),
  categoryId: z.string().trim().min(1).max(30).optional(),
  // 'selection' (padrão) | 'recommend' (lista recommend do payload) |
  // 'orders' (seleção ordenada por pedidos dentro da página).
  mode: z.enum(['selection', 'recommend', 'orders']).optional(),
});

dropshippingRoutes.post(
  '/aliexpress/search',
  validate({ body: aliexpressSearchSchema }),
  async (req, res, next) => {
    try {
      res.json(
        await aliexpressClient.searchEnriched(
          req.body.keywords,
          req.body.page,
          req.body.categoryId,
          req.body.mode ?? 'selection',
        ),
      );
    } catch (err) {
      next(err);
    }
  },
);

// Árvore de categorias do AliExpress (método aliexpress.ds.category.tree.get)
// para o filtro da busca. Quando a API de categorias não está disponível
// (ex.: fora das permissões do app), devolve unavailable: true e a tela
// esconde o filtro — a busca continua funcionando sem ele.
dropshippingRoutes.get('/aliexpress/categories', async (_req, res, next) => {
  try {
    res.json({ categories: await aliexpressClient.getCategoryTree(), unavailable: false });
  } catch (err) {
    console.warn(
      '[aliexpress/categories] indisponível',
      err instanceof Error ? err.message.slice(0, 300) : String(err).slice(0, 300),
    );
    res.json({ categories: [], unavailable: true });
  }
});

// Avaliação do vendedor ANTES de importar: dados da loja, score do
// fornecedor e cotação de frete — sem criar produto nem escrever no banco.
dropshippingRoutes.get('/aliexpress/product/:id/preview', async (req, res, next) => {
  try {
    res.json(await dropshippingService.previewAliExpressProduct(req.params.id));
  } catch (err) {
    next(err);
  }
});

dropshippingRoutes.get('/suppliers', async (_req, res, next) => {
  try {
    res.json(await dropshippingService.listSuppliers());
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Fila de atendimento Dropi (Fase 1 — semi-automação, sem API da Dropi).
// Quando um pedido vira PAID, uma tarefa é criada aqui com os dados prontos
// para copiar. O pedido na Dropi e o pagamento ao fornecedor (Pix) são
// manuais — esta fila só organiza o trabalho. Nenhuma chamada externa.
// ---------------------------------------------------------------------------
dropshippingRoutes.get('/fulfillment', async (req, res, next) => {
  try {
    const status =
      typeof req.query.status === 'string' && req.query.status.length > 0
        ? req.query.status
        : undefined;
    res.json(await listDropiQueue(status));
  } catch (err) {
    next(err);
  }
});

dropshippingRoutes.post('/fulfillment/backfill', async (_req, res, next) => {
  try {
    res.json(await backfillDropiQueue());
  } catch (err) {
    next(err);
  }
});

const markOrderedSchema = z.object({
  // Nº do pedido na Dropi (opcional — preencha depois de comprar no painel).
  supplierOrderId: z.string().trim().min(1).max(60).optional(),
});

dropshippingRoutes.post(
  '/fulfillment/:id/ordered',
  validate({ body: markOrderedSchema }),
  async (req, res, next) => {
    try {
      res.json(
        await markDropiOrdered(req.params.id, req.body.supplierOrderId),
      );
    } catch (err) {
      next(err);
    }
  },
);

const createSupplierSchema = z.object({
  name: z.string().min(2).max(120),
  shipsFrom: z.string().min(2).max(60).optional(),
});

// Cadastro manual de fornecedor — ex.: { "name": "Dropi" } (uma única vez;
// os produtos do Dropi usam o id retornado como supplierId).
dropshippingRoutes.post(
  '/suppliers',
  validate({ body: createSupplierSchema }),
  async (req, res, next) => {
    try {
      res.status(201).json(await dropshippingService.createSupplier(req.body));
    } catch (err) {
      next(err);
    }
  },
);

dropshippingRoutes.get('/selection-report', async (_req, res, next) => {
  try {
    res.json(await dropshippingService.selectionReport());
  } catch (err) {
    next(err);
  }
});

const importSchema = z.object({
  aliexpressProductId: z.string().min(1),
  categoryId: z.string().min(1),
  markupPercent: z.number().min(0).max(1000).default(100),
  titleOverride: z.string().min(3).max(140).optional(),
  publish: z.boolean().default(false),
});

dropshippingRoutes.post('/import', validate({ body: importSchema }), async (req, res, next) => {
  try {
    res.status(201).json(await dropshippingService.importProduct(req.body));
  } catch (err) {
    next(err);
  }
});

dropshippingRoutes.post('/sync/:productId', async (req, res, next) => {
  try {
    res.json(await dropshippingService.syncStock(req.params.productId));
  } catch (err) {
    next(err);
  }
});

dropshippingRoutes.post('/fulfill/:orderId', async (req, res, next) => {
  try {
    res.json(await dropshippingService.fulfillOrder(req.params.orderId));
  } catch (err) {
    next(err);
  }
});

dropshippingRoutes.post('/tracking/:dropshipOrderId/sync', async (req, res, next) => {
  try {
    res.json(await dropshippingService.syncTracking(req.params.dropshipOrderId));
  } catch (err) {
    next(err);
  }
});

const importDropifySchema = z.object({
  dropifyProductId: z.string().min(1),
  categoryId: z.string().min(1),
  markupPercent: z.number().min(0).max(1000).default(100),
  titleOverride: z.string().min(3).max(140).optional(),
  publish: z.boolean().default(false),
});

dropshippingRoutes.post('/dropify/import', validate({ body: importDropifySchema }), async (req, res, next) => {
  try {
    res.status(201).json(await dropshippingService.importDropifyProduct(req.body));
  } catch (err) {
    next(err);
  }
});

dropshippingRoutes.post('/dropify/sync/:productId', async (req, res, next) => {
  try {
    res.json(await dropshippingService.syncDropifyStock(req.params.productId));
  } catch (err) {
    next(err);
  }
});

dropshippingRoutes.post('/dropify/fulfill/:orderId', async (req, res, next) => {
  try {
    res.json(await dropshippingService.fulfillDropifyOrder(req.params.orderId));
  } catch (err) {
    next(err);
  }
});

dropshippingRoutes.post('/dropify/tracking/:dropshipOrderId/sync', async (req, res, next) => {
  try {
    res.json(await dropshippingService.syncDropifyTracking(req.params.dropshipOrderId));
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// CJ Dropshipping (Open API 2.0) — 2ª fonte internacional. Documentação
// pública confirmada (ver cj.client.ts). Sem CJ_API_KEY, as chamadas
// falham fechado (503) — nenhuma chamada real sai sem credencial.
// ---------------------------------------------------------------------------

const cjSearchSchema = z.object({
  keywords: z.string().trim().min(1).max(200),
  page: z.number().int().min(1).max(1000).default(1),
  sort: z.enum(['relevance', 'best-sellers']).default('relevance'),
});

dropshippingRoutes.post('/cj/search', validate({ body: cjSearchSchema }), async (req, res, next) => {
  try {
    res.json(
      await cjClient.searchProducts(req.body.keywords, req.body.page, 20, req.body.sort),
    );
  } catch (err) {
    next(err);
  }
});

const cjFreightSchema = z.object({
  vid: z.string().min(1),
  quantity: z.number().int().min(1).max(999).default(1),
  zip: z.string().trim().min(8).max(9).optional(),
  fromCountryCode: z.string().trim().length(2).optional(),
});

dropshippingRoutes.post('/cj/freight', validate({ body: cjFreightSchema }), async (req, res, next) => {
  try {
    const options = await cjClient.getFreightOptions({
      lines: [{ vid: req.body.vid, quantity: req.body.quantity }],
      ...(req.body.fromCountryCode ? { fromCountryCode: req.body.fromCountryCode } : {}),
      // Sem CEP a CJ já devolveu zero opções para o Brasil: usa o CEP da
      // loja como destino padrão quando o chamador não informa um.
      zip: req.body.zip ?? CJ_QUOTE_ZIP,
    });
    res.json({ options, best: cjClient.pickBestFreightOption(options) ?? null });
  } catch (err) {
    next(err);
  }
});

const importCJSchema = z.object({
  cjProductId: z.string().min(1),
  categoryId: z.string().min(1),
  markupPercent: z.number().min(0).max(1000).default(100),
  titleOverride: z.string().min(3).max(140).optional(),
  publish: z.boolean().default(false),
});

dropshippingRoutes.post('/cj/import', validate({ body: importCJSchema }), async (req, res, next) => {
  try {
    res.status(201).json(await dropshippingService.importCJProduct(req.body));
  } catch (err) {
    // ApiError não gera log no errorHandler: registra só status e mensagem,
    // nunca token, chave ou corpo da requisição.
    const status = err instanceof ApiError ? err.statusCode : 500;
    const message = err instanceof Error ? err.message : 'Erro desconhecido';
    console.error(`[cj/import] falha na importação (status ${status}): ${message}`);
    next(err);
  }
});

dropshippingRoutes.post('/cj/sync/:productId', async (req, res, next) => {
  try {
    res.json(await dropshippingService.syncCJStock(req.params.productId));
  } catch (err) {
    next(err);
  }
});

dropshippingRoutes.post('/cj/fulfill/:orderId', async (req, res, next) => {
  try {
    res.json(await dropshippingService.fulfillCJOrder(req.params.orderId));
  } catch (err) {
    next(err);
  }
});

dropshippingRoutes.post('/cj/tracking/:dropshipOrderId/sync', async (req, res, next) => {
  try {
    res.json(await dropshippingService.syncCJTracking(req.params.dropshipOrderId));
  } catch (err) {
    next(err);
  }
});

dropshippingRoutes.get('/cj/orders', async (req, res, next) => {
  try {
    const pageNum = Math.max(1, Number(req.query.pageNum ?? 1) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 10) || 10));
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    res.json(await cjClient.listOrders(pageNum, pageSize, status));
  } catch (err) {
    next(err);
  }
});

const clearDemoSchema = z.object({
  // Typed confirmation: the operator must send { "confirm": "APAGAR" }.
  confirm: z.literal('APAGAR'),
});

dropshippingRoutes.post(
  '/clear-demo-products',
  validate({ body: clearDemoSchema }),
  async (req, res, next) => {
    try {
      void req;
      res.json({
        ...(await dropshippingService.clearDemoProducts()),
        warning:
          'Operação irreversível: os produtos fictícios foram apagados do banco. Produtos de dropshipping não foram tocados.',
      });
    } catch (err) {
      next(err);
    }
  },
);
