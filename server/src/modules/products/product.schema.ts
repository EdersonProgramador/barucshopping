import { z } from 'zod';

export const listProductsSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(60).default(12),
  search: z.string().trim().max(120).optional(),
  category: z.string().optional(),
  minPrice: z.coerce.number().int().min(0).optional(), // cents
  maxPrice: z.coerce.number().int().min(0).optional(), // cents
  minRating: z.coerce.number().min(0).max(5).optional(),
  inStock: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  featured: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  onSale: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  // Prévia v2: filtros combináveis por marca e tamanho (campos novos do
  // Product; nulos nos produtos antigos até o backfill).
  brand: z.string().trim().min(1).max(80).optional(),
  size: z.string().trim().min(1).max(40).optional(),
  // "Chega amanhã": só produtos com prazo máximo de entrega <= 1 dia útil.
  // Honesto: os produtos atuais do Dropi levam 5 a 15 dias, então o filtro
  // pode não retornar nada até haver produto com prazo curto cadastrado.
  arrivesTomorrow: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  sort: z
    .enum(['newest', 'price_asc', 'price_desc', 'rating', 'bestselling', 'discount'])
    .default('newest'),
});

export type ListProductsQuery = z.infer<typeof listProductsSchema>;

export const upsertProductSchema = z.object({
  title: z.string().min(3).max(140),
  description: z.string().min(10),
  price: z.number().int().min(1), // cents
  discount: z.number().int().min(0).max(90).default(0),
  images: z.array(z.string().url()).min(1, 'Adicione pelo menos uma imagem'),
  categoryId: z.string().min(1),
  stock: z.number().int().min(0),
  tags: z.array(z.string()).default([]),
  isFeatured: z.boolean().default(false),
  isActive: z.boolean().default(true),
  // Dropshipping — cadastro manual (ex.: produto vindo do Dropi, sem API).
  // Todos opcionais: produto de estoque próprio não usa nenhum deles.
  // supplierId: id do fornecedor (ver GET /api/admin/dropshipping/suppliers;
  // crie a linha "Dropi" uma vez com POST no mesmo caminho).
  supplierId: z.string().min(1).nullable().optional(),
  // supplierSku: SKU/código do produto no fornecedor (Dropi: código do produto).
  supplierSku: z.string().min(1).max(120).nullable().optional(),
  // costPrice: custo no fornecedor, em centavos — base da margem.
  costPrice: z.number().int().min(0).nullable().optional(),
  // aliexpressProductId / dropifyProductId / cjProductId: só para produtos
  // importados via API; o cadastro manual do Dropi deixa os três nulos.
  aliexpressProductId: z.string().min(1).nullable().optional(),
  dropifyProductId: z.string().min(1).nullable().optional(),
  cjProductId: z.string().min(1).nullable().optional(),
  // dropshipEnabled: true = o pedido é enviado ao fornecedor (manual ou
  // via API). Para o Dropi manual, true marca o item como dropshipping e
  // impede a confusão com estoque próprio.
  dropshipEnabled: z.boolean().default(false),
  // Prévia v2: marca, tamanho e prazo de entrega (dropshipping) — todos
  // opcionais; o front exibe marca e prazo só quando informados.
  brand: z.string().trim().min(1).max(80).nullable().optional(),
  size: z.string().trim().min(1).max(40).nullable().optional(),
  deliveryDaysMin: z.number().int().min(0).max(365).nullable().optional(),
  deliveryDaysMax: z.number().int().min(0).max(365).nullable().optional(),
});
