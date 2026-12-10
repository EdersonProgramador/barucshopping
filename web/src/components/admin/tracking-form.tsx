import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { orderService } from '@/services/order.service';
import { toast } from '@/stores/toast-store';
import { getApiErrorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

interface TrackingFormProps {
  orderId: string;
  orderCode: string;
  initialTrackingNumber?: string | null;
  initialCarrier?: string | null;
  /** Versão compacta (sem rótulos) para uso dentro de tabelas. */
  compact?: boolean;
  onSaved?: () => void;
}

/**
 * Registra o envio de um pedido: código de rastreio + transportadora.
 * Salva via PATCH /orders/:id/status com status SHIPPED — o servidor
 * propaga o rastreio para a tarefa Dropi e avisa o cliente (quando tem
 * conta). Usado na fila de atendimento e na lista de pedidos do admin.
 */
export function TrackingForm({
  orderId,
  orderCode,
  initialTrackingNumber,
  initialCarrier,
  compact = false,
  onSaved,
}: TrackingFormProps) {
  const queryClient = useQueryClient();
  const [trackingNumber, setTrackingNumber] = useState(initialTrackingNumber ?? '');
  const [carrier, setCarrier] = useState(initialCarrier ?? '');

  const save = useMutation({
    mutationFn: () =>
      orderService.updateStatus(orderId, 'SHIPPED', {
        trackingNumber: trackingNumber.trim(),
        carrier: carrier.trim() || undefined,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-fulfillment'] });
      queryClient.invalidateQueries({ queryKey: ['admin-orders'] });
      queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] });
      toast.success(`Pedido ${orderCode} marcado como enviado`);
      onSaved?.();
    },
    onError: (error) => toast.error(getApiErrorMessage(error)),
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (trackingNumber.trim()) save.mutate();
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={cn('flex flex-wrap gap-2', compact ? 'items-center' : 'items-end')}
    >
      <div className={compact ? 'w-40' : 'min-w-44 flex-1'}>
        <Input
          label={compact ? undefined : 'Código de rastreio'}
          aria-label="Código de rastreio"
          value={trackingNumber}
          onChange={(e) => setTrackingNumber(e.target.value)}
          placeholder="Ex.: BR123456789BR"
        />
      </div>
      <div className={compact ? 'w-28' : 'w-36'}>
        <Input
          label={compact ? undefined : 'Transportadora'}
          aria-label="Transportadora"
          value={carrier}
          onChange={(e) => setCarrier(e.target.value)}
          placeholder="Ex.: Correios"
        />
      </div>
      <Button type="submit" size="sm" isLoading={save.isPending} disabled={!trackingNumber.trim()}>
        Registrar envio
      </Button>
    </form>
  );
}
