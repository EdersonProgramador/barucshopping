import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { AlertTriangle, Copy, Download, Package, Search, X } from 'lucide-react';
import { adminService } from '@/services/admin.service';
import { productService } from '@/services/product.service';
import { toast } from '@/stores/toast-store';
import { getApiErrorMessage } from '@/lib/api';
import { formatPrice } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import Link from '@/components/common/link';

type AliProduct = {
  id: string;
  title: string;
  price?: string;
  image?: string;
  orders?: string;
  rating?: string;
  /** Categoria do produto no AliExpress (id numérico). */
  categoryId?: string;
  /** Nome da categoria em português, quando resolvido pelo servidor. */
  categoryName?: string | null;
  brand?: string;
  storeName?: string;
};

type AliMode = 'selection' | 'recommend' | 'orders';

type AliCategoryNode = {
  id: string;
  name: string;
  level: number;
  isLeaf: boolean;
  children: AliCategoryNode[];
};

type AliPreviewResult = Awaited<ReturnType<typeof adminService.aliexpressPreview>>;

type AliImportResult = {
  product: { id: string; title: string };
  supplierScore: { score: number; rejected: boolean; reasons: string[] };
  costCents: number;
  sellingPriceCents: number;
  marginCents: number;
  warning: string | null;
};

function formatOrders(value: string): string {
  const n = Number(value);
  return Number.isFinite(n) ? new Intl.NumberFormat('pt-BR').format(n) : value;
}

function ScoreBadge({ score }: { score: number }) {
  const variant = score >= 70 ? 'success' : score >= 40 ? 'warning' : 'danger';
  return <Badge variant={variant}>Score do fornecedor: {score}/100</Badge>;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function pickString(obj: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === 'string' && value.trim()) return value;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return undefined;
}

/**
 * Extração no cliente, usada SÓ como fallback quando a API ainda é a versão
 * antiga (sem o formato enriquecido): a tela nova espera
 * { products, totalCount, raw } e a API antiga devolve o payload bruto.
 * Sem este fallback, a busca quebra a página inteira quando front e API
 * estão desencontrados (visto ao vivo em 11/12 ~00:11). A extração é a mesma
 * que a tela antiga fazia; o servidor continua sendo a fonte preferida.
 */
function extractProducts(raw: unknown): AliProduct[] | null {
  const root = asRecord(raw);
  if (!root) return null;
  const envelope = asRecord(root.aliexpress_ds_text_search_response);
  const result = envelope ?? asRecord(root.result) ?? root;
  const data = asRecord(result.data) ?? result;
  const productsObj = data.products;
  let list: unknown;
  if (Array.isArray(productsObj)) {
    list = productsObj;
  } else {
    const obj = asRecord(productsObj);
    list =
      obj?.selection_search_product ??
      obj?.recommend_search_product ??
      (obj ? Object.values(obj).find((v) => Array.isArray(v)) : undefined);
  }
  if (!Array.isArray(list)) return null;
  return list
    .map((item) => asRecord(item))
    .filter((item): item is Record<string, unknown> => item !== null)
    .map((item): AliProduct | null => {
      const id = pickString(item, ['itemId', 'item_id', 'product_id', 'productId', 'id']);
      const title = pickString(item, ['title', 'subject', 'product_title', 'productTitle']);
      if (!id || !title) return null;
      const priceFormat = pickString(item, ['salePriceFormat', 'sale_price_format']);
      const priceValue = pickString(item, ['salePrice', 'sale_price', 'price', 'targetSalePrice']);
      const priceCurrency = pickString(item, ['salePriceCurrency', 'sale_price_currency']);
      const product: AliProduct = {
        id,
        title,
        price: priceFormat ?? (priceValue ? `${priceValue}${priceCurrency ? ` ${priceCurrency}` : ''}` : undefined),
        image: pickString(item, ['itemMainPic', 'item_main_pic', 'product_main_image_url', 'image', 'main_image']),
        orders: pickString(item, ['orders', 'ordersCount', 'orders_count']),
        rating: pickString(item, ['evaluateRate', 'evaluate_rate', 'score']),
        categoryId: pickString(item, ['cateId', 'cate_id', 'categoryId', 'category_id']),
      };
      return product;
    })
    .filter((item): item is AliProduct => item !== null);
}

function extractTotalCount(raw: unknown): number | null {
  const root = asRecord(raw);
  if (!root) return null;
  const envelope = asRecord(root.aliexpress_ds_text_search_response);
  const result = envelope ?? asRecord(root.result) ?? root;
  const data = asRecord(result.data);
  const total = data?.totalCount;
  return typeof total === 'number' ? total : null;
}

/** Mensagens claras para os erros que a tela do AliExpress pode devolver. */
function aliErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    if (status === 503) {
      return 'O AliExpress está desligado ou sem credencial: confira ALIEXPRESS_APP_KEY, ALIEXPRESS_APP_SECRET e ALIEXPRESS_DS_ENABLED na Vercel e faça um novo deploy.';
    }
    if (status === 401) return 'Sua sessão expirou — entre novamente no painel.';
    if (status === 409) return getApiErrorMessage(error);
  }
  return getApiErrorMessage(error);
}

export default function AdminAliExpressPage() {
  // Começa vazio: a tela abre já puxando o catálogo (sem precisar digitar),
  // igual ao DSers. Palavra-chave, marca e categoria refinam a navegação.
  const [keywords, setKeywords] = useState('');
  const [brand, setBrand] = useState('');
  const [mode, setMode] = useState<AliMode>('selection');
  const [page, setPage] = useState(1);
  const [products, setProducts] = useState<AliProduct[] | null>(null);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [raw, setRaw] = useState<unknown>(null);
  const [searched, setSearched] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);

  // Filtro por categoria do AliExpress (nível 1 e 2 da árvore oficial).
  const [categoryL1, setCategoryL1] = useState('');
  const [categoryL2, setCategoryL2] = useState('');

  // Produto com o formulário de importação aberto.
  const [importing, setImporting] = useState<AliProduct | null>(null);
  const [categoryId, setCategoryId] = useState('');
  const [markup, setMarkup] = useState('100');
  const [titleOverride, setTitleOverride] = useState('');
  const [importResult, setImportResult] = useState<AliImportResult | null>(null);

  // Avaliação do vendedor antes de importar (prévia sem criar produto).
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [preview, setPreview] = useState<AliPreviewResult | null>(null);

  const { data: authStatus, isLoading: authLoading } = useQuery({
    queryKey: ['aliexpress-auth-status'],
    queryFn: () => adminService.aliexpressAuthStatus(),
  });

  const { data: categories } = useQuery({
    queryKey: ['categories'],
    queryFn: () => productService.categories(),
  });

  const { data: aliCategories } = useQuery({
    queryKey: ['aliexpress-categories'],
    queryFn: () => adminService.aliexpressCategories(),
    staleTime: 1000 * 60 * 60,
  });

  const search = useMutation({
    mutationFn: (vars: { keywords: string; page: number; categoryId?: string; mode: AliMode }) =>
      adminService.aliexpressSearch(vars.keywords, vars.page, vars.categoryId, vars.mode),
    onSuccess: (data, vars) => {
      // A página exibida só muda com a resposta confirmada — em erro, o
      // rótulo continua na página dos produtos que estão na tela.
      setPage(vars.page);
      // Formato novo (servidor enriquecido): { products, totalCount, raw }.
      // Formato antigo (API sem o código novo): o payload bruto — extrai no
      // cliente para a busca não quebrar quando front e API desencontram.
      setRaw(data.raw ?? data);
      if (Array.isArray(data.products)) {
        setProducts(data.products);
        setTotalCount(data.totalCount);
      } else {
        setProducts(extractProducts(data));
        setTotalCount(extractTotalCount(data));
      }
      setSearched(true);
      setLastError(null);
      setPreview(null);
      setPreviewingId(null);
    },
    onError: (error) => {
      setLastError(aliErrorMessage(error));
      toast.error(aliErrorMessage(error));
    },
  });

  /** Dispara a navegação no catálogo com os filtros atuais (página 1, salvo indicação). */
  function runSearch(overrides?: { page?: number; mode?: AliMode; categoryId?: string }) {
    const nextPage = overrides?.page ?? 1;
    const nextMode = overrides?.mode ?? mode;
    const nextCategory =
      overrides && 'categoryId' in overrides
        ? overrides.categoryId
        : categoryL2 || categoryL1 || undefined;
    if (overrides?.mode) setMode(overrides.mode);
    // Sem palavra-chave, a marca vira a busca (o text.search não tem filtro
    // de marca próprio); com palavra-chave, a marca só filtra os cartões
    // que trazem marca/loja no payload.
    const kw = keywords.trim() || brand.trim();
    search.mutate({ keywords: kw, page: nextPage, categoryId: nextCategory, mode: nextMode });
  }

  // Ao abrir a tela, já puxa a primeira página do catálogo — nada digitado.
  useEffect(() => {
    search.mutate({ keywords: '', page: 1, mode: 'selection' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const previewProduct = useMutation({
    mutationFn: (productId: string) => adminService.aliexpressPreview(productId),
    onSuccess: (data, productId) => {
      setPreview(data);
      setPreviewingId(productId);
    },
    onError: (error) => {
      setPreview(null);
      setPreviewingId(null);
      toast.error(aliErrorMessage(error));
    },
  });

  const importProduct = useMutation({
    mutationFn: (input: {
      aliexpressProductId: string;
      categoryId: string;
      markupPercent: number;
      titleOverride?: string;
    }) => adminService.aliexpressImport(input),
    onSuccess: (data) => {
      setImportResult(data);
      setImporting(null);
      setLastError(null);
      toast.success('Produto importado como inativo — revise antes de publicar');
    },
    onError: (error) => {
      setLastError(aliErrorMessage(error));
      toast.error(aliErrorMessage(error));
    },
  });

  function handleSearch() {
    // Navegar sem digitar é o comportamento padrão (catálogo/categoria/marca).
    runSearch({ page: 1 });
  }

  function copyId(id: string) {
    void navigator.clipboard.writeText(id);
    toast.success('ID do produto copiado');
  }

  function handleImportSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!importing) return;
    if (!categoryId) {
      toast.error('Escolha a categoria do produto na loja');
      return;
    }
    const markupPercent = Number(markup);
    if (!Number.isFinite(markupPercent) || markupPercent < 0 || markupPercent > 1000) {
      toast.error('Markup deve ser um número entre 0 e 1000');
      return;
    }
    importProduct.mutate({
      aliexpressProductId: importing.id,
      categoryId,
      markupPercent,
      titleOverride: titleOverride.trim() || undefined,
    });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">AliExpress Dropshipping</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Fonte internacional da loja. Navegue pelo catálogo de dropshipping do
          AliExpress como no DSers: a tela já abre com produtos listados, sem
          precisar digitar — use as categorias, as abas Recomendados/Mais
          vendidos e o campo de marca para garimpar. Cada resultado mostra a
          categoria do produto e permite avaliar o vendedor (loja, avaliação,
          frete e score) antes de importar. O produto nasce inativo e só vai para
          a loja depois de revisado — nada é publicado por esta tela e nenhum
          pedido é criado aqui.
        </p>
        <div className="mt-3 flex items-center gap-2">
          {authLoading ? (
            <Skeleton className="h-6 w-40" />
          ) : authStatus?.authorized ? (
            <Badge variant="success">
              Conectado{authStatus.expiresAt ? ` — token válido até ${new Date(authStatus.expiresAt).toLocaleDateString('pt-BR')}` : ''}
            </Badge>
          ) : (
            <Badge variant="danger">Não autorizado — autorize o app no AliExpress</Badge>
          )}
        </div>
      </div>

      {lastError && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-400"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Não foi possível concluir</p>
            <p className="mt-1 break-words">{lastError}</p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setLastError(null)}
            aria-label="Dispensar erro"
            className="shrink-0 px-2"
          >
            <X className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      )}

      <Card>
        <CardContent className="pt-6">
          <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Modo de navegação do catálogo">
            {(
              [
                ['selection', 'Catálogo'],
                ['recommend', 'Recomendados'],
                ['orders', 'Mais vendidos'],
              ] as Array<[AliMode, string]>
            ).map(([value, label]) => (
              <Button
                key={value}
                type="button"
                role="tab"
                aria-selected={mode === value}
                variant={mode === value ? 'primary' : 'outline'}
                size="sm"
                onClick={() => runSearch({ page: 1, mode: value })}
              >
                {label}
              </Button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSearch();
            }}
            className="flex flex-wrap items-end gap-2"
          >
            <div className="min-w-64 flex-1">
              <Input
                label="Buscar no AliExpress (opcional)"
                value={keywords}
                onChange={(e) => setKeywords(e.target.value)}
                placeholder="Ex.: resistance band set — ou deixe vazio e navegue"
                hint="Sem palavra-chave, a tela lista o catálogo da categoria escolhida."
              />
            </div>
            <div className="min-w-48 flex-1">
              <Input
                label="Marca (opcional)"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="Ex.: Philips, Xiaomi…"
                hint="Sem palavra-chave, busca pela marca; com palavra-chave, filtra os cartões com marca/loja."
              />
            </div>
            {!aliCategories?.unavailable && (aliCategories?.categories?.length ?? 0) > 0 && (
              <>
                <div className="min-w-48 flex-1">
                  <Select
                    label="Categoria"
                    value={categoryL1}
                    onChange={(e) => {
                      setCategoryL1(e.target.value);
                      setCategoryL2('');
                    }}
                  >
                    <option value="">Todas as categorias</option>
                    {(aliCategories?.categories ?? []).map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </Select>
                </div>
                {categoryL1 && (
                  <div className="min-w-48 flex-1">
                    <Select
                      label="Subcategoria"
                      value={categoryL2}
                      onChange={(e) => setCategoryL2(e.target.value)}
                    >
                      <option value="">Todas as subcategorias</option>
                      {(aliCategories?.categories ?? [])
                        .find((c) => c.id === categoryL1)
                        ?.children.map((child) => (
                          <option key={child.id} value={child.id}>
                            {child.name}
                          </option>
                        ))}
                    </Select>
                  </div>
                )}
              </>
            )}
            <Button type="submit" isLoading={search.isPending}>
              <Search className="h-4 w-4" aria-hidden />
              Buscar
            </Button>
          </form>
          {!aliCategories?.unavailable && (aliCategories?.categories?.length ?? 0) > 0 && (
            <div className="mt-4 flex flex-wrap gap-2" aria-label="Categorias do AliExpress">
              <Button
                type="button"
                size="sm"
                variant={categoryL1 === '' ? 'primary' : 'outline'}
                onClick={() => {
                  setCategoryL1('');
                  setCategoryL2('');
                  runSearch({ page: 1, categoryId: undefined });
                }}
              >
                Todas as categorias
              </Button>
              {(aliCategories?.categories ?? []).map((category) => (
                <Button
                  key={category.id}
                  type="button"
                  size="sm"
                  variant={categoryL1 === category.id ? 'primary' : 'outline'}
                  onClick={() => {
                    setCategoryL1(category.id);
                    setCategoryL2('');
                    runSearch({ page: 1, categoryId: category.id });
                  }}
                >
                  {category.name}
                </Button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {search.isPending ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-40 w-full" />
          ))}
        </div>
      ) : searched && products !== null && products.length === 0 ? (
        <EmptyState
          icon={Search}
          title="Nenhum resultado"
          description="A busca não retornou produtos para essa palavra-chave. Tente outra palavra em inglês."
        />
      ) : searched && products !== null && products.length > 0 ? (
        <>
          <p className="text-sm text-muted-foreground">
            {totalCount != null && totalCount > 0
              ? `${new Intl.NumberFormat('pt-BR').format(totalCount)} produto(s) encontrado(s) — mostrando ${products.length} nesta página`
              : `${products.length} produto(s) nesta página`}
          </p>
          <div className="space-y-4">
            {products
              .filter((product) => {
                // Com palavra-chave digitada, a marca filtra os cartões que
                // trazem marca/loja (ou o nome no título). Sem palavra-chave,
                // a marca já foi enviada como busca ao servidor.
                if (!keywords.trim() || !brand.trim()) return true;
                const needle = brand.trim().toLowerCase();
                return [product.brand, product.storeName, product.title]
                  .filter(Boolean)
                  .some((v) => String(v).toLowerCase().includes(needle));
              })
              .map((product) => {
              const isImporting = importing?.id === product.id;
              return (
                <Card key={product.id}>
                  <CardContent className="flex flex-wrap gap-4 pt-6">
                    {product.image ? (
                      <img
                        src={product.image}
                        alt={product.title}
                        className="h-24 w-24 shrink-0 rounded-xl border border-border object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-xl border border-border bg-muted">
                        <Package className="h-8 w-8 text-muted-foreground" aria-hidden />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{product.title}</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {product.price ? (
                          <>
                            Preço: <span className="font-semibold text-foreground">{product.price}</span>
                          </>
                        ) : (
                          'Preço não informado'
                        )}
                        {product.orders ? (
                          <>
                            {' · '}Pedidos: <span className="tabular-nums">{formatOrders(product.orders)}</span>
                          </>
                        ) : null}
                        {product.rating ? (
                          <>
                            {' · '}Avaliação: <span className="tabular-nums">{product.rating}</span>
                          </>
                        ) : null}
                      </p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Categoria:{' '}
                        <span className="font-medium text-foreground">
                          {product.categoryName ?? (product.categoryId ? `AliExpress ${product.categoryId}` : 'não informada')}
                        </span>
                      </p>
                      {(product.brand || product.storeName) && (
                        <p className="mt-1 text-sm text-muted-foreground">
                          {product.brand ? (
                            <>
                              Marca: <span className="font-medium text-foreground">{product.brand}</span>
                            </>
                          ) : null}
                          {product.brand && product.storeName ? ' · ' : null}
                          {product.storeName ? (
                            <>
                              Loja: <span className="font-medium text-foreground">{product.storeName}</span>
                            </>
                          ) : null}
                        </p>
                      )}
                      <p className="font-mono text-xs text-muted-foreground">ID: {product.id}</p>

                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button type="button" size="sm" variant="outline" onClick={() => copyId(product.id)}>
                          <Copy className="h-4 w-4" aria-hidden />
                          Copiar ID
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          isLoading={previewProduct.isPending && previewingId === product.id}
                          onClick={() => {
                            if (previewingId === product.id) {
                              setPreviewingId(null);
                              setPreview(null);
                            } else {
                              setPreview(null);
                              setPreviewingId(product.id);
                              previewProduct.mutate(product.id);
                            }
                          }}
                        >
                          <Search className="h-4 w-4" aria-hidden />
                          {previewingId === product.id ? 'Fechar avaliação' : 'Avaliar vendedor'}
                        </Button>
                        <Button
                          size="sm"
                          variant={isImporting ? 'ghost' : 'primary'}
                          onClick={() => {
                            setImportResult(null);
                            setImporting(isImporting ? null : product);
                          }}
                        >
                          <Download className="h-4 w-4" aria-hidden />
                          {isImporting ? 'Fechar importação' : 'Importar'}
                        </Button>
                      </div>

                      {previewingId === product.id && preview && (
                        <div className="mt-4 space-y-3 rounded-xl border border-border bg-muted/30 p-4">
                          <p className="text-sm font-medium">
                            Vendedor: {preview.product.storeName || 'Loja sem nome'}
                            {preview.product.shipsFrom ? ` · envia de ${preview.product.shipsFrom}` : ''}
                            {preview.product.isChoice ? ' · Choice' : ''}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {preview.product.positiveFeedbackRate != null ? (
                              <>Avaliação positiva: <span className="tabular-nums">{preview.product.positiveFeedbackRate}%</span></>
                            ) : (
                              'Avaliação positiva não informada'
                            )}
                            {preview.product.ordersCount != null ? (
                              <> · Pedidos: <span className="tabular-nums">{new Intl.NumberFormat('pt-BR').format(preview.product.ordersCount)}</span></>
                            ) : null}
                            {' · '}Custo: <span className="font-semibold text-foreground">{formatPrice(preview.product.costCents)}</span>
                            {' · '}Estoque: <span className="tabular-nums">{preview.product.stock}</span>
                          </p>
                          <p>
                            <ScoreBadge score={preview.supplierScore.score} />
                          </p>
                          {preview.supplierScore.reasons.length > 0 && (
                            <p className="text-sm text-muted-foreground">
                              {preview.supplierScore.reasons.join('; ')}
                            </p>
                          )}
                          {preview.logistics.length > 0 ? (
                            <ul className="space-y-1 text-sm">
                              {preview.logistics.map((option) => (
                                <li key={option.serviceName} className="text-muted-foreground">
                                  {option.serviceName}:{' '}
                                  {option.deliveryDaysMin === 0 && option.deliveryDaysMax === 0
                                    ? 'prazo não informado'
                                    : `${option.deliveryDaysMin}–${option.deliveryDaysMax} dias`}
                                  {' · '}frete {option.freightCents === 0 ? 'grátis' : formatPrice(option.freightCents)}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-sm text-muted-foreground">Frete não cotado para o Brasil.</p>
                          )}
                          {preview.warning && (
                            <p className="rounded-xl bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-400">
                              {preview.warning}
                            </p>
                          )}
                        </div>
                      )}

                      {isImporting && (
                        <form
                          onSubmit={handleImportSubmit}
                          className="mt-4 space-y-3 rounded-xl border border-border bg-muted/30 p-4"
                        >
                          <p className="text-sm font-medium">
                            Importar “{product.title}” como inativo
                          </p>
                          <Select
                            label="Categoria na loja"
                            value={categoryId}
                            onChange={(e) => setCategoryId(e.target.value)}
                          >
                            <option value="">Selecione uma categoria</option>
                            {(categories ?? []).map((category) => (
                              <option key={category.id} value={category.id}>
                                {category.name}
                              </option>
                            ))}
                          </Select>
                          <Input
                            label="Markup (%)"
                            type="number"
                            min={0}
                            max={1000}
                            value={markup}
                            onChange={(e) => setMarkup(e.target.value)}
                            hint="100% dobra o custo. O preço de venda sai do custo em BRL + markup; o frete não entra no custo."
                          />
                          <Input
                            label="Título na loja (opcional)"
                            value={titleOverride}
                            onChange={(e) => setTitleOverride(e.target.value)}
                            placeholder="Deixe em branco para usar o título do AliExpress"
                          />
                          <div className="flex flex-wrap gap-2">
                            <Button type="submit" size="sm" isLoading={importProduct.isPending}>
                              Importar como inativo
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => setImporting(null)}
                            >
                              Cancelar
                            </Button>
                          </div>
                        </form>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={page <= 1 || search.isPending}
              onClick={() => runSearch({ page: page - 1 })}
            >
              Página anterior
            </Button>
            <span className="text-sm text-muted-foreground">Página {page}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={search.isPending || (totalCount != null && totalCount > 0 && page * 20 >= totalCount) || products.length < 20}
              onClick={() => runSearch({ page: page + 1 })}
            >
              Próxima página
            </Button>
          </div>
        </>
      ) : searched && products === null ? (
        <Card>
          <CardHeader>
            <CardTitle>Resposta recebida, mas sem produtos reconhecidos</CardTitle>
            <CardDescription>
              A busca retornou, mas o formato da resposta não é um dos conhecidos. O JSON
              bruto está abaixo para análise — nenhum produto foi importado.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <pre className="max-h-96 overflow-auto rounded-xl border border-border bg-muted/50 p-4 text-xs">
              {JSON.stringify(raw, null, 2)}
            </pre>
          </CardContent>
        </Card>
      ) : (
        !searched && (
          <EmptyState
            icon={Search}
            title="Carregando o catálogo do AliExpress"
            description="Os produtos aparecem aqui assim que a primeira página carrega — sem precisar digitar nada."
          />
        )
      )}

      {importResult && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Produto importado (inativo)</CardTitle>
            <CardDescription>
              Revise os dados antes de publicar. O produto está inativo e não aparece na
              loja.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <p className="font-medium">{importResult.product.title}</p>
              <p className="text-sm text-muted-foreground">
                ID local: <span className="font-mono">{importResult.product.id}</span>
                {' · '}Preço de venda: {formatPrice(importResult.sellingPriceCents)}
                {' · '}Custo: {formatPrice(importResult.costCents)}
                {' · '}Margem: {formatPrice(importResult.marginCents)}
              </p>
              <p className="mt-2">
                <ScoreBadge score={importResult.supplierScore.score} />
              </p>
              {importResult.supplierScore.reasons.length > 0 && (
                <p className="mt-1 text-sm text-muted-foreground">
                  {importResult.supplierScore.reasons.join('; ')}
                </p>
              )}
              {importResult.warning && (
                <p className="mt-2 rounded-xl bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-400">
                  {importResult.warning}
                </p>
              )}
            </div>

            <Link
              href={`/admin/products/${importResult.product.id}`}
              className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:underline dark:text-brand-400"
            >
              Revisar e editar o produto
            </Link>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
