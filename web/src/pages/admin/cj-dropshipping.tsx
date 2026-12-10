import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { AlertTriangle, Download, Package, Search, Truck, X } from 'lucide-react';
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
import type {
  CJFreightOption,
  CJImportResult,
  CJSearchProduct,
  CJSearchResult,
  CJSearchSort,
} from '@/types';

function formatUsd(value: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'USD' }).format(value);
}

function formatOrders(value: number): string {
  return new Intl.NumberFormat('pt-BR').format(value);
}

function formatDays(min: number, max: number): string {
  if (min === max) return `${max} dia${max === 1 ? '' : 's'}`;
  return `${min} a ${max} dias`;
}

/** Mensagens claras para os erros que a tela da CJ pode devolver. */
function cjErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    if (status === 503) {
      return 'A CJ está desligada ou sem chave: confira CJ_API_KEY e CJ_DS_ENABLED na Vercel e faça um novo deploy.';
    }
    if (status === 401) return 'Sua sessão expirou — entre novamente no painel.';
    if (status === 409) return getApiErrorMessage(error);
  }
  return getApiErrorMessage(error);
}

function FreightOptions({
  options,
  best,
}: {
  options: CJFreightOption[];
  best: CJFreightOption | null;
}) {
  if (options.length === 0) {
    return <p className="text-sm text-muted-foreground">Nenhuma opção de frete para o Brasil.</p>;
  }
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
          <tr>
            <th className="p-2.5 font-medium">Linha</th>
            <th className="p-2.5 font-medium">Prazo</th>
            <th className="p-2.5 font-medium">Frete</th>
            <th className="p-2.5 font-medium">Rastreio</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border bg-card">
          {options.map((option) => {
            const isBest = best?.serviceName === option.serviceName;
            return (
              <tr key={option.serviceName}>
                <td className="p-2.5 font-medium">
                  {option.serviceName}{' '}
                  {isBest && <Badge variant="brand">Melhor opção</Badge>}
                </td>
                <td className="p-2.5 tabular-nums">
                  {formatDays(option.deliveryDaysMin, option.deliveryDaysMax)}
                </td>
                <td className="p-2.5 tabular-nums">
                  {formatPrice(option.freightCents)} ({formatUsd(option.freightUsd)})
                </td>
                <td className="p-2.5">{option.trackingAvailable ? 'Sim' : 'Não'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ScoreBadge({ score }: { score: number }) {
  const variant = score >= 70 ? 'success' : score >= 40 ? 'warning' : 'danger';
  return <Badge variant={variant}>Score do fornecedor: {score}/100</Badge>;
}

export default function AdminCJDropshippingPage() {
  const [keywords, setKeywords] = useState('resistance band set');
  const [result, setResult] = useState<CJSearchResult | null>(null);
  const [searched, setSearched] = useState(false);
  // Ordenação da busca: relevância da CJ (padrão) ou mais vendidos
  // (nº de pedidos na CJ, do maior para o menor).
  const [sort, setSort] = useState<CJSearchSort>('relevance');

  // Último erro de busca, frete ou importação, exibido numa caixa persistente
  // na página (o toast some em 4s). Fica visível até ser dispensado ou até a
  // próxima ação bem-sucedida.
  const [lastError, setLastError] = useState<string | null>(null);

  // Produto com o formulário de importação aberto.
  const [importing, setImporting] = useState<CJSearchProduct | null>(null);
  const [categoryId, setCategoryId] = useState('');
  const [markup, setMarkup] = useState('100');
  const [titleOverride, setTitleOverride] = useState('');
  const [importResult, setImportResult] = useState<CJImportResult | null>(null);

  // vid por produto CJ já importado (a busca não devolve o vid; o produto
  // importado traz o vid da primeira variação em supplierSku).
  const [importedVids, setImportedVids] = useState<Record<string, string>>({});
  // ID do produto CJ da última importação (o tipo Product do front não traz cjProductId).
  const [importedCjProductId, setImportedCjProductId] = useState<string | null>(null);
  const [freightByPid, setFreightByPid] = useState<
    Record<string, { options: CJFreightOption[]; best: CJFreightOption | null }>
  >({});
  const [freightLoadingPid, setFreightLoadingPid] = useState<string | null>(null);
  const [freightNotePid, setFreightNotePid] = useState<string | null>(null);

  const { data: categories } = useQuery({
    queryKey: ['categories'],
    queryFn: () => productService.categories(),
  });

  const search = useMutation({
    mutationFn: ({ page, sort }: { page: number; sort: CJSearchSort }) =>
      adminService.cjSearch(keywords.trim(), page, sort),
    onSuccess: (data) => {
      setResult(data);
      setSearched(true);
      setLastError(null);
    },
    onError: (error) => {
      setLastError(cjErrorMessage(error));
      toast.error(cjErrorMessage(error));
    },
  });

  const importProduct = useMutation({
    mutationFn: (input: {
      cjProductId: string;
      categoryId: string;
      markupPercent: number;
      titleOverride?: string;
    }) => adminService.cjImport(input),
    onSuccess: (data, variables) => {
      setImportResult(data);
      setLastError(null);
      setImportedCjProductId(variables.cjProductId);
      const vid = data.product.supplierSku;
      if (vid) {
        setImportedVids((prev) => ({ ...prev, [variables.cjProductId]: vid }));
      }
      toast.success('Produto importado como inativo — revise antes de publicar');
    },
    onError: (error) => {
      setLastError(cjErrorMessage(error));
      toast.error(cjErrorMessage(error));
    },
  });

  function handleSearch(page: number, sortOverride?: CJSearchSort) {
    if (!keywords.trim()) {
      toast.error('Digite uma palavra-chave para buscar na CJ');
      return;
    }
    search.mutate({ page, sort: sortOverride ?? sort });
  }

  /** Cota o frete de um resultado. Sem vid (produto ainda não importado), a busca da CJ não devolve o código da variação — o frete é cotado na importação. */
  async function handleFreight(productId: string) {
    const vid = importedVids[productId];
    if (!vid) {
      setFreightNotePid(productId);
      return;
    }
    setFreightNotePid(null);
    setFreightLoadingPid(productId);
    try {
      const data = await adminService.cjFreight(vid, 1);
      setFreightByPid((prev) => ({ ...prev, [productId]: data }));
      setLastError(null);
    } catch (error) {
      setLastError(cjErrorMessage(error));
      toast.error(cjErrorMessage(error));
    } finally {
      setFreightLoadingPid(null);
    }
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
      cjProductId: importing.productId,
      categoryId,
      markupPercent,
      titleOverride: titleOverride.trim() || undefined,
    });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">CJ Dropshipping</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Segunda fonte internacional da loja. Busque produtos na CJ, cote o frete para o
          Brasil e importe como inativo para revisar. Frete para o Brasil: 10 a 25 dias
          conforme a linha, mais 3 a 5 dias de processamento na CJ. Nada é publicado por
          esta tela e nenhum pedido é criado aqui — o produto nasce inativo e só vai para
          a loja depois de revisado.
        </p>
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
              handleSearch(1);
            }}
            className="flex flex-wrap items-end gap-2"
          >
            <div className="min-w-64 flex-1">
              <Input
                label="Buscar na CJ"
                value={keywords}
                onChange={(e) => setKeywords(e.target.value)}
                placeholder="Ex.: resistance band set"
                hint="Palavra-chave em inglês, como no painel da CJ."
              />
            </div>
            <div className="w-52">
              <Select
                label="Ordenar por"
                value={sort}
                onChange={(e) => {
                  const next = e.target.value as CJSearchSort;
                  setSort(next);
                  if (searched) handleSearch(1, next);
                }}
              >
                <option value="relevance">Mais relevantes</option>
                <option value="best-sellers">Mais vendidos</option>
              </Select>
            </div>
            <Button type="submit" isLoading={search.isPending}>
              <Search className="h-4 w-4" aria-hidden />
              Buscar
            </Button>
          </form>
          {sort === 'best-sellers' && (
            <p className="mt-2 text-xs text-muted-foreground">
              “Mais vendidos” consulta o nº de pedidos de cada produto na CJ e ordena do
              maior para o menor — a busca pode demorar alguns segundos. Produtos com
              1.000+ pedidos são os que têm chance de passar no score mínimo 95.
            </p>
          )}
        </CardContent>
      </Card>

      {search.isPending ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-40 w-full" />
          ))}
        </div>
      ) : result && result.products.length === 0 ? (
        <EmptyState
          icon={Package}
          title="Nenhum produto encontrado"
          description="Tente outra palavra-chave em inglês."
        />
      ) : result ? (
        <>
          <p className="text-sm text-muted-foreground">
            {result.total} produto(s) encontrado(s) — página {result.page} de {result.totalPages}
          </p>
          <div className="space-y-4">
            {result.products.map((product) => {
              const freight = freightByPid[product.productId];
              const isImporting = importing?.productId === product.productId;
              return (
                <Card key={product.productId}>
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
                        Custo: <span className="font-semibold text-foreground">{formatUsd(product.priceUsd)}</span>
                        {' '}· {formatPrice(product.priceCents)}
                        {' · '}Estoque: <span className="tabular-nums">{product.stock}</span>
                        {product.ordersCount != null && (
                          <>
                            {' · '}Pedidos na CJ:{' '}
                            <span className="tabular-nums">{formatOrders(product.ordersCount)}</span>
                          </>
                        )}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {product.supplierName ? `Fornecedor: ${product.supplierName}` : 'Fornecedor não informado'}
                        {product.categoryName ? ` · ${product.categoryName}` : ''}
                      </p>
                      <p className="font-mono text-xs text-muted-foreground">
                        ID na CJ: {product.productId}
                      </p>

                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleFreight(product.productId)}
                          isLoading={freightLoadingPid === product.productId}
                        >
                          <Truck className="h-4 w-4" aria-hidden />
                          Cotar frete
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

                      {freightNotePid === product.productId && (
                        <p className="mt-3 rounded-xl bg-muted/50 p-3 text-sm">
                          A busca da CJ não devolve o código da variação (vid), então o
                          frete deste produto ainda não pode ser cotado sozinho — ele é
                          cotado automaticamente na importação e aparece no resultado
                          abaixo. Importe o produto (sempre inativo) para ver a cotação.
                        </p>
                      )}

                      {freight && (
                        <div className="mt-3 space-y-2">
                          <p className="text-sm font-medium">Opções de frete para o Brasil</p>
                          <FreightOptions options={freight.options} best={freight.best} />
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
                            placeholder="Deixe em branco para usar o título da CJ"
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

          {result.totalPages > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={result.page <= 1 || search.isPending}
                onClick={() => handleSearch(result.page - 1)}
              >
                Página anterior
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={result.page >= result.totalPages || search.isPending}
                onClick={() => handleSearch(result.page + 1)}
              >
                Próxima página
              </Button>
            </div>
          )}
        </>
      ) : (
        !searched && (
          <EmptyState
            icon={Search}
            title="Busque um produto na CJ"
            description="Digite uma palavra-chave em inglês e veja os produtos com custo em dólar e em reais, antes de importar qualquer um."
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
                {' · '}Custo: {formatPrice(importResult.costCents)} ({formatUsd(importResult.costUsd)})
                {' · '}Margem: {formatPrice(importResult.marginCents)}
                {' · '}Taxa USD→BRL aplicada: {importResult.usdBrlRate}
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

            {importResult.freight ? (
              <div className="space-y-2">
                <p className="text-sm font-medium">Melhor frete para o Brasil (cotado na importação)</p>
                <FreightOptions options={[importResult.freight]} best={importResult.freight} />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!importedCjProductId}
                  onClick={() => importedCjProductId && handleFreight(importedCjProductId)}
                  isLoading={freightLoadingPid === importedCjProductId}
                >
                  <Truck className="h-4 w-4" aria-hidden />
                  Cotar todas as opções de frete
                </Button>
                {(() => {
                  const freight = importedCjProductId
                    ? freightByPid[importedCjProductId]
                    : undefined;
                  return freight ? (
                    <FreightOptions options={freight.options} best={freight.best} />
                  ) : null;
                })()}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Nenhuma opção de frete da CJ para o Brasil neste produto — revise o prazo
                antes de publicar.
              </p>
            )}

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
