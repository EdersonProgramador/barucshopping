import { Suspense, useEffect, useState } from 'react';
import Link from '@/components/common/link';
import { useSearchParams } from '@/lib/navigation';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Check, CheckCircle2, Clock, Copy, Package } from 'lucide-react';
import { orderService } from '@/services/order.service';
import { estimateDeliveryDate, formatDate, formatPrice } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

/** Celebration burst: two side cannons + a center pop, brand colored. */
async function fireConfetti() {
  const { default: confetti } = await import('canvas-confetti');
  const colors = ['#D4AF37', '#F5E6A8', '#2F6BFF', '#ffffff'];
  confetti({ particleCount: 90, spread: 75, origin: { x: 0.5, y: 0.6 }, colors });
  setTimeout(() => {
    confetti({ particleCount: 50, angle: 60, spread: 55, origin: { x: 0, y: 0.7 }, colors });
    confetti({ particleCount: 50, angle: 120, spread: 55, origin: { x: 1, y: 0.7 }, colors });
  }, 250);
}

function SuccessContent() {
  const searchParams = useSearchParams();
  const orderId = searchParams.get('order');
  const isGuestOrder = searchParams.get('guest') === '1';
  const orderCode = searchParams.get('code');
  // O e-mail do visitante fica na sessão desta aba (gravado no checkout)
  // para buscar o pedido por código + e-mail sem expor nada na URL.
  const [guestEmail, setGuestEmail] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : sessionStorage.getItem('baruc-guest-email')
  );
  const [emailInput, setEmailInput] = useState('');

  const { data: order, isLoading } = useQuery({
    queryKey: ['order', orderId, isGuestOrder, guestEmail],
    queryFn: () =>
      isGuestOrder
        ? orderService.trackOrder(orderCode!, guestEmail!)
        : orderService.getMine(orderId!),
    enabled: Boolean(orderId) && (!isGuestOrder || Boolean(orderCode && guestEmail)),
  });
  const [copied, setCopied] = useState(false);

  // Pedido PENDING (Pix/boleto aguardando pagamento): sem confete — a
  // festa só acontece quando o pagamento aprovar.
  const isPending = order?.status === 'PENDING';

  useEffect(() => {
    if (order && order.status === 'PAID') void fireConfetti();
  }, [order]);

  // Google Avaliações do Consumidor (ativado 14/12/2026 a pedido do
  // Google): convite de avaliação na confirmação do pedido pago.
  useEffect(() => {
    if (!order || order.status !== 'PAID') return;
    const email = order.guestEmail ?? order.user?.email ?? guestEmail;
    if (!email) return;
    const delivery = estimateDeliveryDate(order.createdAt, order.shippingMethod);
    const w = window as unknown as Record<string, unknown>;
    w.renderOptIn = () => {
      const gapi = w.gapi as
        | { load: (m: string, cb: () => void) => void; surveyoptin: { render: (o: object) => void } }
        | undefined;
      if (!gapi) return;
      gapi.load('surveyoptin', () => {
        gapi.surveyoptin.render({
          merchant_id: 5932738028,
          order_id: order.code,
          email,
          delivery_country: 'BR',
          estimated_delivery_date: delivery.toISOString().slice(0, 10),
        });
      });
    };
    const script = document.createElement('script');
    script.src = 'https://apis.google.com/js/platform.js?onload=renderOptIn';
    script.async = true;
    script.defer = true;
    document.body.appendChild(script);
    return () => {
      script.remove();
    };
  }, [order, guestEmail]);

  async function copyPixCode() {
    if (!order?.payment?.pixQrCode) return;
    try {
      await navigator.clipboard.writeText(order.payment.pixQrCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard indisponível (navegador sem permissão): o código segue
      // visível na tela para cópia manual.
    }
  }

  return (
    <div className="container flex min-h-[70vh] flex-col items-center justify-center gap-6 py-16 text-center">
      <motion.div
        initial={{ scale: 0, rotate: -20 }}
        animate={{ scale: 1, rotate: 0 }}
        transition={{ type: 'spring', duration: 0.6, bounce: 0.4 }}
        className="flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500/10"
      >
        {isPending ? (
          <Clock className="h-10 w-10 text-amber-500" aria-hidden />
        ) : (
          <CheckCircle2 className="h-10 w-10 text-emerald-500" aria-hidden />
        )}
      </motion.div>

      <div className="space-y-2">
        <h1 className="font-display text-3xl font-bold">
          {isPending ? 'Aguardando pagamento' : 'Pedido confirmado! 🎉'}
        </h1>
        <p className="max-w-md text-sm text-muted-foreground">
          {isPending
            ? `Seu pedido foi criado. Assim que o pagamento for identificado, ele é confirmado automaticamente — ${isGuestOrder ? 'acompanhe pelo código do pedido e o seu e-mail.' : 'você pode acompanhar tudo em Meus pedidos.'}`
            : `Seu pagamento foi aprovado e o pedido já está sendo preparado. ${isGuestOrder ? 'Acompanhe pelo código do pedido e o seu e-mail.' : 'Você pode acompanhar tudo em Meus pedidos.'}`}
        </p>
      </div>

      {/* Pedido de visitante sem e-mail na sessão (outra aba, por exemplo):
          pede o e-mail para buscar o pedido por código + e-mail. */}
      {isGuestOrder && !guestEmail && (
        <form
          className="w-full max-w-sm space-y-3 rounded-2xl border border-border bg-card p-5 text-left shadow-soft"
          onSubmit={(e) => {
            e.preventDefault();
            const email = emailInput.trim();
            if (!email) return;
            sessionStorage.setItem('baruc-guest-email', email);
            setGuestEmail(email);
          }}
        >
          <p className="text-sm font-medium">Ver seu pedido</p>
          <p className="text-xs text-muted-foreground">
            Informe o e-mail usado na compra para ver o pedido {orderCode}.
          </p>
          <Input
            label="E-mail da compra"
            type="email"
            placeholder="voce@email.com"
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
          />
          <Button type="submit" className="w-full">
            Ver pedido
          </Button>
        </form>
      )}

      {/* Pix/boleto pendente: QR Code, copia e cola e link do boleto. */}
      {isPending && order?.payment && (
        <div className="w-full max-w-sm space-y-4 rounded-2xl border border-border bg-card p-5 text-left shadow-soft">
          {order.payment.pixQrCodeBase64 && (
            <div className="flex flex-col items-center gap-2">
              <img
                src={`data:image/png;base64,${order.payment.pixQrCodeBase64}`}
                alt="QR Code do Pix"
                className="h-48 w-48 rounded-xl"
              />
              <p className="text-xs text-muted-foreground">
                Escaneie o QR Code no app do seu banco
                {order.payment.expiresAt
                  ? ` — válido até ${formatDate(order.payment.expiresAt)}`
                  : ''}
              </p>
            </div>
          )}
          {order.payment.pixQrCode && (
            <div className="space-y-2">
              <p className="text-sm font-medium">Pix Copia e Cola</p>
              <p className="break-all rounded-xl bg-muted p-3 text-xs">{order.payment.pixQrCode}</p>
              <button
                onClick={copyPixCode}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-xl gradient-brand text-sm font-medium text-navy-950"
              >
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied ? 'Código copiado!' : 'Copiar código Pix'}
              </button>
            </div>
          )}
          {order.payment.boletoUrl && (
            <a
              href={order.payment.boletoUrl}
              target="_blank"
              rel="noreferrer"
              className="flex h-11 items-center justify-center rounded-xl border border-border px-6 text-sm font-medium transition-colors hover:bg-muted"
            >
              Abrir boleto para pagar
            </a>
          )}
        </div>
      )}

      {isLoading && <Skeleton className="h-24 w-full max-w-sm" />}

      {order && (
        <div className="w-full max-w-sm space-y-2 rounded-2xl border border-border bg-card p-5 text-left shadow-soft">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Pedido</span>
            <span className="font-mono font-semibold">{order.code}</span>
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Itens</span>
            <span className="font-medium">{order.items.length}</span>
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Entrega</span>
            <span className="font-medium">{order.shippingMethod}</span>
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Frete</span>
            <span className="font-medium">
              {order.shippingCost === 0 ? (
                <span className="text-emerald-500">Grátis 🎉</span>
              ) : (
                formatPrice(order.shippingCost)
              )}
            </span>
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Previsão de entrega</span>
            <span className="font-medium">
              {formatDate(estimateDeliveryDate(order.createdAt, order.shippingMethod))}
            </span>
          </div>
          <div className="flex justify-between border-t border-border pt-2">
            <span className="font-semibold">{isPending ? 'Total a pagar' : 'Total pago'}</span>
            <span className="font-display font-bold">{formatPrice(order.total)}</span>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <Link
          href={isGuestOrder ? '/acompanhar-pedido' : '/account/orders'}
          className="flex h-11 items-center gap-2 rounded-xl gradient-brand px-6 text-sm font-medium text-navy-950 shadow-soft transition-all hover:shadow-glow"
        >
          <Package className="h-4 w-4" /> Acompanhar pedido
        </Link>
        <Link
          href="/products"
          className="flex h-11 items-center justify-center rounded-xl border border-border px-6 text-sm font-medium transition-colors hover:bg-muted"
        >
          Continuar comprando
        </Link>
      </div>
    </div>
  );
}

export default function CheckoutSuccessPage() {
  return (
    <Suspense>
      <SuccessContent />
    </Suspense>
  );
}
