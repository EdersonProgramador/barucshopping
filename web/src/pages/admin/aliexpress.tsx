import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { AlertTriangle, Copy, Package, Search, X } from 'lucide-react';
import { adminService } from '@/services/admin.service';
import { toast } from '@/stores/toast-store';
import { getApiErrorMessage } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';

type AliProduct = {
  id: string;
  title: string;
  price?: string;
  image?: string;
  orders?: string;
  rating?: string;
};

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
 * Extrai os produtos do payload bruto de aliexpress.ds.text.search (docs
 * oficiais, AE-Dropshipper; formato real verificado ao vivo): envelope
 * aliexpress_ds_text_search_response { code, data: { totalCount, products:
 * { selection_search_product: [{ itemId, title, itemMainPic, salePrice,
 * salePriceCurrency, salePriceFormat, orders, evaluateRate, ... }] } } }.
 * Os produtos vêm aninhados em products.selection_search_product (array
 * dentro do objeto products), não como array direto — e pode haver também
 * recommend_search_product. Devolve null quando não reconhece a estrutura
 * (a tela mostra o JSON bruto) e lista vazia quando reconhece a estrutura
 * mas não há produtos. itemId é o identificador do produto (não há
 * "product_id" na busca).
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
      };
      return product;
    })
    .filter((item): item is AliProduct => item !== null);
}

/** Mensagens claras para os erros que a tela do AliExpress pode devolver. */
function aliErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    if (status === 503) {
      return 'O AliExpress está desligado ou sem credencial: confira ALIEXPRESS_APP_KEY, ALIEXPRESS_APP_SECRET e ALIEXPRESS_DS_ENABLED na Vercel e faça um novo deploy.';
    }
    if (status === 401) return 'Sua sessão expirou — entre novamente no painel.';
  }
  return getApiErrorMessage(error);
}

export default function AdminAliExpressPage() {
  const [keywords, setKeywords] = useState('resistance band set');
  const [products, setProducts] = useState<AliProduct[] | null>(null);
  const [raw, setRaw] = useState<unknown>(null);
  const [searched, setSearched] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);

  const { data: authStatus, isLoading: authLoading } = useQuery({
    queryKey: ['aliexpress-auth-status'],
    queryFn: () => adminService.aliexpressAuthStatus(),
  });

  const search = useMutation({
    mutationFn: (page: number) => adminService.aliexpressSearch(keywords.trim(), page),
    onSuccess: (data) => {
      setRaw(data);
      setProducts(extractProducts(data));
      setSearched(true);
      setLastError(null);
    },
    onError: (error) => {
      setLastError(aliErrorMessage(error));
      toast.error(aliErrorMessage(error));
    },
  });

  function handleSearch() {
    if (!keywords.trim()) {
      toast.error('Digite uma palavra-chave para buscar no AliExpress');
      return;
    }
    search.mutate(1);
  }

  function copyId(id: string) {
    void navigator.clipboard.writeText(id);
    toast.success('ID do produto copiado');
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">AliExpress Dropshipping</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Fonte internacional da loja. Busque produtos no catálogo de dropshipping do
          AliExpress com o token da conta autorizada. Esta tela só busca — nada é
          importado nem publicado por aqui. Para importar, use o ID do produto na rota
          de importação do painel.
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
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSearch();
            }}
            className="flex flex-wrap items-end gap-2"
          >
            <div className="min-w-64 flex-1">
              <Input
                label="Buscar no AliExpress"
                value={keywords}
                onChange={(e) => setKeywords(e.target.value)}
                placeholder="Ex.: resistance band set"
                hint="Palavra-chave em inglês, como no painel do AliExpress."
              />
            </div>
            <Button type="submit" isLoading={search.isPending}>
              <Search className="h-4 w-4" aria-hidden />
              Buscar
            </Button>
          </form>
        </CardContent>
      </Card>

      {search.isPending && (
        <div className="space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      )}

      {searched && !search.isPending && products !== null && products.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Resultados ({products.length})</CardTitle>
            <CardDescription>
              Copie o ID do produto para importar pela rota do painel. Nada foi importado.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border">
              {products.map((product) => (
                <li key={product.id} className="flex items-start gap-4 py-4 first:pt-0 last:pb-0">
                  {product.image ? (
                    <img
                      src={product.image}
                      alt=""
                      className="h-16 w-16 shrink-0 rounded-lg border border-border object-cover"
                    />
                  ) : (
                    <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg border border-border bg-muted">
                      <Package className="h-6 w-6 text-muted-foreground" aria-hidden />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium leading-snug">{product.title}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      ID: {product.id}
                      {product.price ? ` · Preço: ${product.price}` : ''}
                      {product.orders ? ` · ${product.orders} pedidos` : ''}
                      {product.rating ? ` · Avaliação: ${product.rating}` : ''}
                    </p>
                  </div>
                  <Button type="button" size="sm" variant="outline" onClick={() => copyId(product.id)}>
                    <Copy className="h-4 w-4" aria-hidden />
                    Copiar ID
                  </Button>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {searched && !search.isPending && products !== null && products.length === 0 && (
        <EmptyState
          icon={Search}
          title="Nenhum resultado"
          description="A busca não retornou produtos para essa palavra-chave. Tente outra palavra em inglês."
        />
      )}

      {searched && !search.isPending && products === null && (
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
      )}
    </div>
  );
}
