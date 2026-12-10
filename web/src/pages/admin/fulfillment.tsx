import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCheck, ClipboardCopy, Package, RefreshCw, Truck } from 'lucide-react';
import { adminService } from '@/services/admin.service';
import { toast } from '@/stores/toast-store';
import { getApiErrorMessage } from '@/lib/api';
import { formatDateTime, formatPrice } from '@/lib/utils';
import { OrderStatusBadge } from '@/features/orders/order-status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { TrackingForm } from '@/components/admin/tracking-form';
import { cn } from '@/lib/utils';
import type { FulfillmentTask, Order } from '@/types';

type Filter = 'all' | 'pending' | 'ordered' | 'shipped';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'Todos' },
  { key: 'pending', label: 'Aguardando compra' },
  { key: 'ordered', label: 'Pedido na Dropi' },
  { key: 'shipped', label: 'Enviados' },
];

function taskFilter(task: FulfillmentTask, filter: Filter): boolean {
  if (filter === 'pending') return task.status === 'AWAITING_PAYMENT';
  if (filter === 'ordered')
    return task.status === 'PROCESSING' && !['SHIPPED', 'DELIVERED'].includes(task.order.status);
  if (filter === 'shipped')
    return ['SHIPPED', 'DELIVERED'].includes(task.order.status);
  return true;
}

function formatAddress(a: Order['shippingAddress']): string {
  return `${a.street}, ${a.number}${a.complement ? ` - ${a.complement}` : ''} - ${a.district}, ${a.city}/${a.state} - CEP ${a.zipCode}`;
}

/** Texto pronto para colar no painel da Dropi ao comprar o pedido. */
function buildCopyText(task: FulfillmentTask): string {
  const o = task.order;
  const buyerName = o.user?.name ?? o.guestName ?? '—';
  const buyerEmail = o.user?.email ?? o.guestEmail ?? '—';
  const buyerPhone = o.shippingAddress.phone ?? o.guestPhone ?? '—';
  const lines = [
    `Pedido ${o.code} — BarucShopping`,
    `Cliente: ${buyerName}`,
    `Telefone: ${buyerPhone}`,
    `E-mail: ${buyerEmail}`,
    `Endereço: ${formatAddress(o.shippingAddress)}`,
    '',
    `Itens (${o.items.length}):`,
    ...o.items.map(
      (i) =>
        `- ${i.quantity}x ${i.title} (SKU Dropi: ${i.product?.supplierSku ?? '—'}) — custo ${formatPrice((i.product?.costPrice ?? i.price) * i.quantity)}`,
    ),
    '',
    `Custo total na Dropi: ${formatPrice(task.costCents)}`,
    `Total pago pelo cliente: ${formatPrice(o.total)}`,
  ];
  return lines.join('\n');
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback para contextos sem acesso à área de transferência.
    try {
      const el = document.createElement('textarea');
      el.value = text;
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      return true;
    } catch {
      return false;
    }
  }
}

function TaskStatusBadge({ task }: { task: FulfillmentTask }) {
  if (['SHIPPED', 'DELIVERED'].includes(task.order.status)) {
    return <Badge variant="success">Enviado</Badge>;
  }
  if (task.status === 'PROCESSING') {
    return <Badge variant="brand">Pedido na Dropi</Badge>;
  }
  return <Badge variant="warning">Aguardando compra na Dropi</Badge>;
}

function MarkOrderedForm({ task }: { task: FulfillmentTask }) {
  const queryClient = useQueryClient();
  const [supplierOrderId, setSupplierOrderId] = useState('');
  const [open, setOpen] = useState(false);

  const mark = useMutation({
    mutationFn: () =>
      adminService.markFulfillmentOrdered(task.id, supplierOrderId.trim() || undefined),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-fulfillment'] });
      queryClient.invalidateQueries({ queryKey: ['admin-orders'] });
      toast.success(`Pedido ${task.order.code} marcado como pedido na Dropi`);
    },
    onError: (error) => toast.error(getApiErrorMessage(error)),
  });

  if (!open) {
    return (
      <Button
        size="sm"
        onClick={() => setOpen(true)}
        disabled={task.status !== 'AWAITING_PAYMENT'}
      >
        <CheckCheck className="h-4 w-4" aria-hidden />
        Marcar como pedido na Dropi
      </Button>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        mark.mutate();
      }}
      className="flex flex-wrap items-end gap-2"
    >
      <div className="min-w-44 flex-1">
        <Input
          label="Nº do pedido na Dropi (opcional)"
          value={supplierOrderId}
          onChange={(e) => setSupplierOrderId(e.target.value)}
          placeholder="Ex.: 12345678"
          hint="Preencha depois de comprar no painel da Dropi."
        />
      </div>
      <Button type="submit" size="sm" isLoading={mark.isPending}>
        Confirmar pedido na Dropi
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
        Cancelar
      </Button>
    </form>
  );
}

function TaskCard({ task }: { task: FulfillmentTask }) {
  const o = task.order;
  const buyerName = o.user?.name ?? o.guestName ?? '—';
  const buyerEmail = o.user?.email ?? o.guestEmail ?? '—';
  const buyerPhone = o.shippingAddress.phone ?? o.guestPhone ?? '—';
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    const ok = await copyText(buildCopyText(task));
    if (ok) {
      setCopied(true);
      toast.success('Dados do pedido copiados');
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      toast.error('Não foi possível copiar — copie manualmente');
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="font-mono text-base">{o.code}</CardTitle>
          <div className="flex items-center gap-2">
            <TaskStatusBadge task={task} />
            <OrderStatusBadge status={o.status} />
          </div>
        </div>
        <CardDescription>
          Pago em {formatDateTime(o.createdAt)} · Total pago {formatPrice(o.total)} ·{' '}
          {task.supplier.name}
          {task.supplierOrderId ? ` · Pedido Dropi nº ${task.supplierOrderId}` : ''}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
              Cliente
            </p>
            <p className="text-sm font-medium">{buyerName}</p>
            <p className="text-sm text-muted-foreground">{buyerEmail}</p>
            <p className="text-sm text-muted-foreground">{buyerPhone}</p>
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
              Entrega
            </p>
            <p className="text-sm">{formatAddress(o.shippingAddress)}</p>
            <p className="text-sm text-muted-foreground">{o.shippingMethod}</p>
          </div>
        </div>

        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Itens para comprar na Dropi
          </p>
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-2.5 font-medium">Produto</th>
                  <th className="p-2.5 font-medium">Qtd.</th>
                  <th className="p-2.5 font-medium">SKU Dropi</th>
                  <th className="p-2.5 font-medium">Custo unit.</th>
                  <th className="p-2.5 font-medium">Custo total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-card">
                {o.items.map((item) => (
                  <tr key={item.id}>
                    <td className="p-2.5 font-medium">{item.title}</td>
                    <td className="p-2.5 tabular-nums">{item.quantity}</td>
                    <td className="p-2.5 font-mono text-xs">
                      {item.product?.supplierSku ?? '—'}
                    </td>
                    <td className="p-2.5 tabular-nums">
                      {formatPrice(item.product?.costPrice ?? item.price)}
                    </td>
                    <td className="p-2.5 tabular-nums">
                      {formatPrice((item.product?.costPrice ?? item.price) * item.quantity)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-sm">
            Custo total na Dropi:{' '}
            <span className="font-semibold">{formatPrice(task.costCents)}</span>
            {' · '}Total pago pelo cliente:{' '}
            <span className="font-semibold">{formatPrice(o.total)}</span>
          </p>
        </div>

        <div className="flex flex-wrap gap-2 border-t border-border pt-4">
          <Button size="sm" variant="outline" onClick={handleCopy}>
            <ClipboardCopy className="h-4 w-4" aria-hidden />
            {copied ? 'Copiado!' : 'Copiar dados do pedido'}
          </Button>
          {task.status === 'AWAITING_PAYMENT' && <MarkOrderedForm task={task} />}
        </div>

        {task.status === 'PROCESSING' && !['SHIPPED', 'DELIVERED'].includes(o.status) && (
          <div className="rounded-xl bg-muted/50 p-4">
            <p className="mb-2 text-sm font-medium">
              Pedido feito na Dropi — registre o envio quando o fornecedor despachar
            </p>
            <TrackingForm
              orderId={o.id}
              orderCode={o.code}
              initialTrackingNumber={o.trackingNumber}
              initialCarrier={o.carrier}
            />
          </div>
        )}

        {['SHIPPED', 'DELIVERED'].includes(o.status) && o.trackingNumber && (
          <p className="text-sm text-muted-foreground">
            Rastreio: <span className="font-mono font-medium text-foreground">{o.trackingNumber}</span>
            {o.carrier ? ` (${o.carrier})` : ''}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

export default function AdminFulfillmentPage() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>('all');

  const { data: tasks, isLoading } = useQuery({
    queryKey: ['admin-fulfillment'],
    queryFn: () => adminService.fulfillment(),
  });

  const backfill = useMutation({
    mutationFn: () => adminService.backfillFulfillment(),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['admin-fulfillment'] });
      toast.success(
        result.createdTasks > 0
          ? `${result.createdTasks} tarefa(s) criada(s) para pedidos pagos`
          : 'Nenhum pedido pago sem tarefa encontrado',
      );
    },
    onError: (error) => toast.error(getApiErrorMessage(error)),
  });

  const counts = useMemo(() => {
    const all = tasks ?? [];
    return {
      all: all.length,
      pending: all.filter((t) => taskFilter(t, 'pending')).length,
      ordered: all.filter((t) => taskFilter(t, 'ordered')).length,
      shipped: all.filter((t) => taskFilter(t, 'shipped')).length,
    };
  }, [tasks]);

  const visible = useMemo(
    () => (tasks ?? []).filter((t) => taskFilter(t, filter)),
    [tasks, filter],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Atendimento Dropi</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            A Dropi não tem API: quando o cliente paga, o pedido chega aqui. Copie os
            dados, compre no painel da Dropi e pague o fornecedor via Pix — o
            pagamento ao fornecedor é manual. Depois registre o rastreio para o
            cliente acompanhar.
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => backfill.mutate()}
          isLoading={backfill.isPending}
        >
          <RefreshCw className="h-4 w-4" aria-hidden />
          Buscar pedidos pagos sem tarefa
        </Button>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filtrar tarefas">
        {FILTERS.map(({ key, label }) => (
          <Button
            key={key}
            size="sm"
            variant={filter === key ? 'primary' : 'outline'}
            onClick={() => setFilter(key)}
            className={cn(filter === key && 'pointer-events-none')}
            aria-pressed={filter === key}
          >
            {label} ({counts[key]})
          </Button>
        ))}
      </div>

      {isLoading ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-64 w-full" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <EmptyState
          icon={tasks?.length ? Package : Truck}
          title={tasks?.length ? 'Nada neste filtro' : 'Nenhum pedido aguardando atendimento'}
          description={
            tasks?.length
              ? 'Troque o filtro para ver as outras tarefas.'
              : 'Quando um cliente pagar por um produto Dropi, a tarefa de atendimento aparece aqui com os dados prontos para copiar.'
          }
        />
      ) : (
        <div className="space-y-4">
          {visible.map((task) => (
            <TaskCard key={task.id} task={task} />
          ))}
        </div>
      )}
    </div>
  );
}
