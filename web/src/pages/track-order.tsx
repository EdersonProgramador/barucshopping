import { useState } from 'react';
import Link from '@/components/common/link';
import { useMutation } from '@tanstack/react-query';
import { Package, PackageSearch, Truck } from 'lucide-react';
import { orderService } from '@/services/order.service';
import { estimateDeliveryDate, formatDate, formatPrice } from '@/lib/utils';
import { OrderStatusBadge } from '@/features/orders/order-status-badge';
import { getApiErrorMessage } from '@/lib/api';
import { toast } from '@/stores/toast-store';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { Order } from '@/types';

/**
 * Acompanhar pedido (prévia v2): consulta pública por código + e-mail.
 * Serve tanto o visitante (sem conta) quanto o cliente logado — o
 * servidor só revela o pedido quando o e-mail confere com o do pedido.
 */
export default function TrackOrderPage() {
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [order, setOrder] = useState<Order | null>(null);

  const track = useMutation({
    mutationFn: () => orderService.trackOrder(code.trim().toUpperCase(), email.trim()),
    onSuccess: (found) => setOrder(found),
    onError: (error) => {
      setOrder(null);
      toast.error('Pedido não encontrado', getApiErrorMessage(error));
    },
  });

  return (
    <div className="container flex min-h-[70vh] flex-col items-center gap-8 py-10">
      <div className="w-full max-w-md space-y-2 text-center">
        <h1 className="font-display text-3xl font-bold tracking-tight">Acompanhar pedido</h1>
        <p className="text-sm text-muted-foreground">
          Informe o código do pedido e o e-mail usado na compra — funciona para
          compras com conta e como visitante.
        </p>
      </div>

      <form
        className="w-full max-w-md space-y-4 rounded-2xl border border-border bg-card p-6 shadow-soft"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim() && email.trim()) track.mutate();
        }}
      >
        <Input
          label="Código do pedido"
          placeholder="BS-ABC123"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
        />
        <Input
          label="E-mail da compra"
          type="email"
          placeholder="voce@email.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Button type="submit" size="lg" className="w-full" isLoading={track.isPending}>
          <PackageSearch className="h-4 w-4" /> Buscar pedido
        </Button>
      </form>

      {track.isPending && <Skeleton className="h-40 w-full max-w-md" />}

      {order && (
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-border bg-card p-6 shadow-soft">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-sm font-semibold">
              <Package className="h-4 w-4 text-brand-500" aria-hidden />
              Pedido {order.code}
            </span>
            <OrderStatusBadge status={order.status} />
          </div>

          <ul className="space-y-2 border-t border-border pt-4">
            {order.items.map((item) => (
              <li key={item.id} className="flex justify-between gap-3 text-sm">
                <span className="text-muted-foreground">
                  {item.quantity}x {item.title}
                </span>
                <span className="font-medium">{formatPrice(item.price * item.quantity)}</span>
              </li>
            ))}
          </ul>

          <dl className="space-y-2 border-t border-border pt-4 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Entrega</dt>
              <dd className="font-medium">{order.shippingMethod}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Previsão de entrega</dt>
              <dd className="font-medium">
                {formatDate(estimateDeliveryDate(order.createdAt, order.shippingMethod))}
              </dd>
            </div>
            {order.trackingNumber && (
              <div className="flex justify-between">
                <dt className="flex items-center gap-1.5 text-muted-foreground">
                  <Truck className="h-3.5 w-3.5" aria-hidden /> Rastreio
                </dt>
                <dd className="font-mono font-medium">
                  {order.trackingNumber}
                  {order.carrier ? ` (${order.carrier})` : ''}
                </dd>
              </div>
            )}
            <div className="flex justify-between border-t border-border pt-3">
              <dt className="font-semibold">Total</dt>
              <dd className="font-display text-xl font-bold">{formatPrice(order.total)}</dd>
            </div>
          </dl>

          <Link
            href="/products"
            className="flex h-11 items-center justify-center rounded-xl border border-border px-6 text-sm font-medium transition-colors hover:bg-muted"
          >
            Continuar comprando
          </Link>
        </div>
      )}
    </div>
  );
}
