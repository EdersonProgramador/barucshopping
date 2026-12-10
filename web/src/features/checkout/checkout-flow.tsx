import { useEffect, useMemo, useRef, useState } from 'react';
import Image from '@/components/common/image';
import Link from '@/components/common/link';
import { useRouter } from '@/lib/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Banknote,
  Check,
  CreditCard,
  Home,
  MapPin,
  Plus,
  QrCode,
  RotateCcw,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { addressService } from '@/services/account.service';
import { orderService, type CheckoutInput, type GuestCheckoutInput } from '@/services/order.service';
import { useAuth } from '@/hooks/use-auth';
import { paymentService } from '@/services/payment.service';
import { createCardToken } from '@/lib/mercadopago';
import { useCartStore, selectCartSubtotal } from '@/stores/cart-store';
import { toast } from '@/stores/toast-store';
import { getApiErrorMessage } from '@/lib/api';
import { cn, finalPrice, formatPrice } from '@/lib/utils';
import { trackInitiateCheckout, trackPurchase } from '@/lib/analytics';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { AddressForm } from './address-form';
import { GuestDetailsForm, emptyGuestDetails, isGuestDetailsValid } from './guest-form';
import { CouponInput } from '@/features/cart/coupon-input';
import type { PaymentMethod, ShippingOption } from '@/types';

const steps = [
  { id: 0, label: 'Endereço', icon: MapPin },
  { id: 1, label: 'Frete', icon: Truck },
  { id: 2, label: 'Pagamento', icon: CreditCard },
] as const;

const paymentMethods: { id: PaymentMethod; label: string; icon: typeof CreditCard; hint: string }[] = [
  { id: 'CREDIT_CARD', label: 'Cartão de crédito', icon: CreditCard, hint: 'Aprovação imediata' },
  { id: 'PIX', label: 'PIX', icon: QrCode, hint: 'Aprovação na hora' },
  { id: 'BOLETO', label: 'Boleto', icon: Banknote, hint: 'Compensa em 1 dia útil' },
];

/** Formata o CPF com a máscara xxx.xxx.xxx-xx (só dígitos, no máximo 11). */
function formatCpf(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 11);
  return digits
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
}

export function CheckoutFlow() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, hydrated } = useAuth();
  // Compra como visitante (prévia v2): sem login, sem conta. Quem está
  // logado continua no fluxo antigo, com os endereços salvos.
  const isGuest = !user;
  const [guest, setGuest] = useState(emptyGuestDetails);
  const [step, setStep] = useState(0);
  const [addressId, setAddressId] = useState<string | null>(null);
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [shippingId, setShippingId] = useState<ShippingOption['id'] | null>(null);
  const [method, setMethod] = useState<PaymentMethod>('CREDIT_CARD');
  const [cardNumber, setCardNumber] = useState('');
  const [cardHolder, setCardHolder] = useState('');
  // Real payments (Mercado Pago): the card is tokenized in the browser with
  // the public key — raw card data never reaches the server (see
  // lib/mercadopago.ts). These fields are only used in that mode.
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');
  const [payerCpf, setPayerCpf] = useState('');
  const [installments, setInstallments] = useState(1);

  // Payments config: `fake` keeps the old simulation; `mercadopago`
  // charges for real and exposes the public key for card tokenization.
  const { data: paymentsConfig } = useQuery({
    queryKey: ['payments-config'],
    queryFn: () => paymentService.getConfig(),
  });
  const isRealPayments = paymentsConfig?.mode === 'mercadopago';

  const { items, coupon, clear } = useCartStore();
  const subtotal = useCartStore(selectCartSubtotal);
  const discount = coupon ? Math.min(coupon.discount, subtotal) : 0;

  const { data: addresses, isLoading: loadingAddresses } = useQuery({
    queryKey: ['addresses'],
    queryFn: () => addressService.list(),
    // Visitante não tem endereços salvos — a rota exige login.
    enabled: !isGuest,
  });

  // Preselect the default address
  useEffect(() => {
    if (addresses && !addressId) {
      const preferred = addresses.find((a) => a.isDefault) ?? addresses[0];
      if (preferred) setAddressId(preferred.id);
    }
  }, [addresses, addressId]);

  const selectedAddress = addresses?.find((a) => a.id === addressId) ?? null;

  // CEP da cotação de frete: do endereço salvo (logado) ou do formulário
  // do visitante.
  const quoteZipCode = isGuest ? guest.zipCode : selectedAddress?.zipCode;

  const { data: shippingOptions, isLoading: loadingShipping } = useQuery({
    queryKey: ['shipping', quoteZipCode, subtotal - discount],
    queryFn: () => orderService.quoteShipping(quoteZipCode!, subtotal - discount),
    enabled: Boolean(quoteZipCode) && step >= 1,
  });

  const selectedShipping = shippingOptions?.find((o) => o.id === shippingId) ?? null;
  const total = subtotal - discount + (selectedShipping?.price ?? 0);

  // Início do checkout: dispara 1x ao entrar na página (GA4 + Pixel).
  const checkoutStartedRef = useRef(false);
  useEffect(() => {
    if (checkoutStartedRef.current) return;
    checkoutStartedRef.current = true;
    trackInitiateCheckout(subtotal - discount, items.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleCheckoutSuccess(order: { id: string; code: string; status: string }, guestMode: boolean, guestEmail?: string) {
    // A conversão só vale quando o pagamento foi aprovado: um pedido
    // PENDING (Pix/boleto aguardando pagamento) não é uma venda paga.
    if (order.status === 'PAID') {
      trackPurchase(
        order.id,
        total,
        items.map((i) => ({
          id: i.product.id,
          name: i.product.title,
          priceCents: finalPrice(i.product),
          quantity: i.quantity,
        })),
      );
    }
    clear();
    // Stock changed server-side — refresh every product view immediately
    queryClient.invalidateQueries({ queryKey: ['products'] });
    queryClient.invalidateQueries({ queryKey: ['product'] });
    if (guestMode && guestEmail) {
      // O visitante acompanha o pedido por código + e-mail — o e-mail fica
      // na sessão desta aba para a tela de sucesso buscar o pedido.
      sessionStorage.setItem('baruc-guest-email', guestEmail);
      router.push(`/checkout/success?order=${order.id}&guest=1&code=${order.code}`);
    } else {
      router.push(`/checkout/success?order=${order.id}`);
    }
  }

  const checkout = useMutation({
    mutationFn: (input: CheckoutInput) => orderService.checkout(input),
    onSuccess: (order) => handleCheckoutSuccess(order, false),
    onError: (error) => toast.error('Pagamento não aprovado', getApiErrorMessage(error)),
  });

  const guestCheckout = useMutation({
    mutationFn: (input: GuestCheckoutInput) => orderService.guestCheckout(input),
    onSuccess: (order) => handleCheckoutSuccess(order, true, guest.email.trim()),
    onError: (error) => toast.error('Pagamento não aprovado', getApiErrorMessage(error)),
  });

  const canConfirm = useMemo(() => {
    if (isGuest) {
      if (!isGuestDetailsValid(guest)) return false;
    } else if (!addressId) {
      return false;
    }
    if (!shippingId) return false;
    if (method === 'CREDIT_CARD') {
      if (cardNumber.replace(/\s/g, '').length !== 16) return false;
      // Real mode needs the full card data to tokenize (MP.js) + CPF.
      if (isRealPayments) {
        return (
          cardHolder.trim().length > 0 &&
          cardExpiry.replace(/\D/g, '').length === 4 &&
          cardCvv.replace(/\D/g, '').length >= 3 &&
          payerCpf.replace(/\D/g, '').length === 11
        );
      }
      return true;
    }
    if (method === 'BOLETO') {
      // Real mode: o Mercado Pago só gera o boleto registrado com o CPF
      // do pagador. Pix não precisa de CPF e o modo fake não coleta nada.
      if (isRealPayments) {
        return payerCpf.replace(/\D/g, '').length === 11;
      }
      return true;
    }
    return true;
  }, [isGuest, guest, addressId, shippingId, method, cardNumber, isRealPayments, cardHolder, cardExpiry, cardCvv, payerCpf]);

  async function handleConfirm() {
    if (!canConfirm || !shippingId) return;
    if (!isGuest && !addressId) return;

    // Real card payment: tokenize in the browser first. The server only
    // ever receives the token — never the number, expiry or CVV.
    let cardToken: string | undefined;
    if (method === 'CREDIT_CARD' && isRealPayments) {
      if (!paymentsConfig?.publicKey) {
        toast.error('Pagamento indisponível', 'Chave pública do Mercado Pago não configurada.');
        return;
      }
      try {
        const digits = cardExpiry.replace(/\D/g, '');
        cardToken = await createCardToken(paymentsConfig.publicKey, {
          cardNumber: cardNumber.replace(/\s/g, ''),
          cardholderName: cardHolder.trim(),
          cardExpirationMonth: digits.slice(0, 2),
          cardExpirationYear: `20${digits.slice(2, 4)}`,
          securityCode: cardCvv.replace(/\D/g, ''),
          identificationType: 'CPF',
          identificationNumber: payerCpf.replace(/\D/g, ''),
        });
      } catch {
        toast.error('Cartão inválido', 'Confira os dados do cartão e tente novamente.');
        return;
      }
    }

    const payment = {
      method,
      ...(method === 'CREDIT_CARD'
        ? cardToken
          ? { cardToken, cardHolder, installments, payerCpf: payerCpf.replace(/\D/g, '') }
          : { cardNumber: cardNumber.replace(/\s/g, ''), cardHolder }
        : {}),
      // Boleto (modo real): o CPF vai como payerCpf — o servidor o envia
      // como payer.identification do Mercado Pago. Só os dígitos.
      ...(method === 'BOLETO' && isRealPayments
        ? { payerCpf: payerCpf.replace(/\D/g, '') }
        : {}),
    };

    if (isGuest) {
      guestCheckout.mutate({
        items: items.map((i) => ({ productId: i.product.id, quantity: i.quantity })),
        guest: {
          name: guest.name.trim(),
          email: guest.email.trim(),
          phone: guest.phone,
        },
        address: {
          label: guest.label.trim() || 'Casa',
          zipCode: guest.zipCode,
          street: guest.street.trim(),
          number: guest.number.trim(),
          complement: guest.complement.trim() || undefined,
          district: guest.district.trim(),
          city: guest.city.trim(),
          state: guest.state.trim().toUpperCase(),
          phone: guest.phone,
        },
        shippingMethod: shippingId,
        couponCode: coupon?.code,
        payment,
      });
      return;
    }

    checkout.mutate({
      items: items.map((i) => ({ productId: i.product.id, quantity: i.quantity })),
      addressId: addressId!,
      shippingMethod: shippingId,
      couponCode: coupon?.code,
      payment,
    });
  }

  // Enquanto a sessão hidrata, não dá para saber se é visitante ou
  // logado — sem isso o formulário de visitante piscaria para quem tem
  // conta. O carregamento é o mesmo do AuthGuard. (Depois de todos os
  // hooks — um retorno antecipado antes deles quebraria o React.)
  if (!hydrated) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center" role="status" aria-label="Carregando">
        <Skeleton className="h-64 w-full max-w-2xl" />
      </div>
    );
  }

  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_400px]">
      <div className="space-y-8">
        {/* Stepper */}
        <ol className="flex items-center gap-2" aria-label="Etapas do checkout">
          {steps.map((s, index) => {
            const active = step === s.id;
            const done = step > s.id;
            return (
              <li key={s.id} className="flex flex-1 items-center gap-2">
                <button
                  onClick={() => done && setStep(s.id)}
                  disabled={!done && !active}
                  aria-current={active ? 'step' : undefined}
                  className={cn(
                    'flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-colors',
                    active && 'gradient-brand text-navy-950 shadow-soft',
                    done && 'text-brand-600 hover:bg-muted dark:text-brand-400',
                    !active && !done && 'text-muted-foreground'
                  )}
                >
                  <span
                    className={cn(
                      'flex h-6 w-6 items-center justify-center rounded-full border text-xs',
                      active ? 'border-white/40' : done ? 'border-brand-500 bg-brand-500 text-white' : 'border-border'
                    )}
                  >
                    {done ? <Check className="h-3.5 w-3.5" /> : s.id + 1}
                  </span>
                  <span className="hidden sm:inline">
                    {s.id === 0 && isGuest ? 'Seus dados' : s.label}
                  </span>
                </button>
                {index < steps.length - 1 && <span className="h-px flex-1 bg-border" aria-hidden />}
              </li>
            );
          })}
        </ol>

        {/* Step 0 — Dados e endereço (visitante) ou endereço salvo (logado) */}
        {step === 0 && (
          <section
            aria-label={isGuest ? 'Seus dados e endereço' : 'Escolha o endereço'}
            className="space-y-4"
          >
            {isGuest ? (
              <>
                <GuestDetailsForm value={guest} onChange={setGuest} />
                <p className="text-sm text-muted-foreground">
                  Já tem conta?{' '}
                  <Link href="/login?next=/checkout" className="font-medium text-brand-600 underline-offset-2 hover:underline dark:text-brand-400">
                    Entrar
                  </Link>{' '}
                  para usar seus endereços salvos e ganhar pontos.
                </p>
                <div className="pt-2">
                  <Button
                    size="lg"
                    disabled={!isGuestDetailsValid(guest)}
                    onClick={() => setStep(1)}
                  >
                    Continuar para o frete
                  </Button>
                </div>
              </>
            ) : (
              <>
                {loadingAddresses && <Skeleton className="h-24 w-full" />}

            {addresses?.map((address) => (
              <button
                key={address.id}
                onClick={() => setAddressId(address.id)}
                aria-pressed={addressId === address.id}
                className={cn(
                  'flex w-full items-start gap-3 rounded-2xl border p-4 text-left transition-all',
                  addressId === address.id
                    ? 'border-brand-500 bg-brand-500/5 shadow-soft'
                    : 'border-border hover:border-muted-foreground/30'
                )}
              >
                <Home className="mt-0.5 h-5 w-5 shrink-0 text-brand-500" aria-hidden />
                <span>
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    {address.label}
                    {address.isDefault && (
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                        Padrão
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block text-sm text-muted-foreground">
                    {address.street}, {address.number}
                    {address.complement ? ` — ${address.complement}` : ''} · {address.district},{' '}
                    {address.city}/{address.state} · CEP {address.zipCode}
                  </span>
                  {address.phone ? (
                    <span className="mt-0.5 block text-sm text-muted-foreground">
                      Tel. {address.phone}
                    </span>
                  ) : (
                    <span className="mt-0.5 block text-sm font-medium text-amber-600 dark:text-amber-400">
                      Sem telefone — edite o endereço para informar o telefone antes de finalizar
                      a compra.
                    </span>
                  )}
                </span>
              </button>
            ))}

            {showAddressForm ? (
              <div className="rounded-2xl border border-border p-5">
                <AddressForm
                  onSuccess={(saved) => {
                    setAddressId(saved.id);
                    setShowAddressForm(false);
                  }}
                  onCancel={() => setShowAddressForm(false)}
                />
              </div>
            ) : (
              <Button variant="outline" onClick={() => setShowAddressForm(true)}>
                <Plus className="h-4 w-4" /> Novo endereço
              </Button>
            )}

            <div className="pt-2">
              <Button size="lg" disabled={!addressId} onClick={() => setStep(1)}>
                Continuar para o frete
              </Button>
            </div>
              </>
            )}
          </section>
        )}

        {/* Step 1 — Shipping */}
        {step === 1 && (
          <section aria-label="Escolha o frete" className="space-y-4">
            {loadingShipping &&
              Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}

            {shippingOptions?.map((option) => (
              <button
                key={option.id}
                onClick={() => setShippingId(option.id)}
                aria-pressed={shippingId === option.id}
                className={cn(
                  'flex w-full items-center justify-between gap-3 rounded-2xl border p-4 text-left transition-all',
                  shippingId === option.id
                    ? 'border-brand-500 bg-brand-500/5 shadow-soft'
                    : 'border-border hover:border-muted-foreground/30'
                )}
              >
                <span className="flex items-center gap-3">
                  <Truck className="h-5 w-5 text-brand-500" aria-hidden />
                  <span>
                    <span className="block text-sm font-semibold">
                      {option.label} <span className="font-normal text-muted-foreground">· {option.carrier}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {option.estimatedDays.min}–{option.estimatedDays.max} dias úteis
                    </span>
                  </span>
                </span>
                <span className="text-sm font-bold">
                  {option.price === 0 ? (
                    <span className="text-emerald-500">Grátis</span>
                  ) : (
                    formatPrice(option.price)
                  )}
                </span>
              </button>
            ))}

            <div className="flex gap-2 pt-2">
              <Button variant="ghost" onClick={() => setStep(0)}>
                Voltar
              </Button>
              <Button size="lg" disabled={!shippingId} onClick={() => setStep(2)}>
                Continuar para o pagamento
              </Button>
            </div>
          </section>
        )}

        {/* Step 2 — Payment */}
        {step === 2 && (
          <section aria-label="Pagamento" className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-3">
              {paymentMethods.map(({ id, label, icon: Icon, hint }) => (
                <button
                  key={id}
                  onClick={() => setMethod(id)}
                  aria-pressed={method === id}
                  className={cn(
                    'flex flex-col items-start gap-2 rounded-2xl border p-4 text-left transition-all',
                    method === id
                      ? 'border-brand-500 bg-brand-500/5 shadow-soft'
                      : 'border-border hover:border-muted-foreground/30'
                  )}
                >
                  <Icon className="h-5 w-5 text-brand-500" aria-hidden />
                  <span className="text-sm font-semibold">{label}</span>
                  <span className="text-xs text-muted-foreground">{hint}</span>
                </button>
              ))}
            </div>

            {method === 'CREDIT_CARD' && (
              <div className="space-y-4 rounded-2xl border border-border p-5">
                <Input
                  label="Número do cartão"
                  inputMode="numeric"
                  placeholder="4242 4242 4242 4242"
                  value={cardNumber}
                  onChange={(e) =>
                    setCardNumber(
                      e.target.value
                        .replace(/\D/g, '')
                        .slice(0, 16)
                        .replace(/(\d{4})(?=\d)/g, '$1 ')
                    )
                  }
                  hint={
                    isRealPayments
                      ? 'Seus dados são tokenizados com segurança pelo Mercado Pago — o número do cartão não fica salvo na loja.'
                      : 'Simulação: qualquer número com 16 dígitos é aprovado — termine em 0000 para testar uma recusa.'
                  }
                />
                <Input
                  label="Nome impresso no cartão"
                  value={cardHolder}
                  onChange={(e) => setCardHolder(e.target.value.toUpperCase())}
                  placeholder="COMO ESTÁ NO CARTÃO"
                />
                <div className="grid grid-cols-2 gap-4">
                  <Input
                    label="Validade"
                    placeholder="12/29"
                    inputMode="numeric"
                    value={cardExpiry}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
                      setCardExpiry(
                        digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits
                      );
                    }}
                  />
                  <Input
                    label="CVV"
                    placeholder="123"
                    maxLength={4}
                    inputMode="numeric"
                    value={cardCvv}
                    onChange={(e) => setCardCvv(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  />
                </div>
                {isRealPayments && (
                  <>
                    <Input
                      label="CPF do titular"
                      placeholder="000.000.000-00"
                      inputMode="numeric"
                      value={payerCpf}
                      onChange={(e) => setPayerCpf(formatCpf(e.target.value))}
                      hint="Exigido pelo Mercado Pago para pagamentos com cartão."
                    />
                    <div className="space-y-1.5">
                      <label htmlFor="installments" className="text-sm font-medium text-foreground">
                        Parcelamento
                      </label>
                      <select
                        id="installments"
                        value={installments}
                        onChange={(e) => setInstallments(Number(e.target.value))}
                        className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      >
                        {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                          <option key={n} value={n}>
                            {n}x de {formatPrice(Math.round(total / n))}{' '}
                            {n === 1 ? 'à vista' : 'sem juros'}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}
              </div>
            )}

            {method === 'PIX' && (
              <div className="flex items-center gap-4 rounded-2xl border border-border p-5">
                <QrCode className="h-10 w-10 text-brand-500" aria-hidden />
                <p className="text-sm text-muted-foreground">
                  {isRealPayments
                    ? 'O QR Code e o Pix Copia e Cola serão gerados após a confirmação. O pedido é confirmado automaticamente quando o pagamento cair.'
                    : 'O QR Code será gerado após a confirmação. Neste projeto de portfólio, o pagamento PIX é aprovado instantaneamente.'}
                </p>
              </div>
            )}

            {method === 'BOLETO' && (
              <div className="space-y-4 rounded-2xl border border-border p-5">
                <div className="flex items-center gap-4">
                  <Banknote className="h-10 w-10 text-brand-500" aria-hidden />
                  <p className="text-sm text-muted-foreground">
                    {isRealPayments
                      ? 'O boleto será gerado após a confirmação (vencimento em 3 dias). O pedido é confirmado automaticamente após a compensação.'
                      : 'O boleto será gerado após a confirmação. Neste projeto de portfólio, a compensação é imediata.'}
                  </p>
                </div>
                {isRealPayments && (
                  <Input
                    label="CPF do pagador"
                    placeholder="000.000.000-00"
                    inputMode="numeric"
                    value={payerCpf}
                    onChange={(e) => setPayerCpf(formatCpf(e.target.value))}
                    hint="Exigido pelo Mercado Pago para gerar o boleto."
                  />
                )}
              </div>
            )}

            <div className="flex gap-2 pt-2">
              <Button variant="ghost" onClick={() => setStep(1)}>
                Voltar
              </Button>
              <Button
                size="lg"
                disabled={!canConfirm}
                isLoading={checkout.isPending || guestCheckout.isPending}
                onClick={handleConfirm}
              >
                Confirmar pedido · {formatPrice(total)}
              </Button>
            </div>
          </section>
        )}
      </div>

      {/* Order summary */}
      <aside className="h-fit space-y-5 rounded-2xl border border-border bg-card p-6 shadow-soft lg:sticky lg:top-24">
        <h2 className="font-display text-lg font-semibold">Seu pedido</h2>

        <div className="space-y-2">
          <p className="text-sm font-medium">Cupom de desconto</p>
          <CouponInput />
        </div>

        <ul className="max-h-72 space-y-3 overflow-y-auto border-t border-border pt-4 pr-1">
          {items.map(({ product, quantity }) => (
            <li key={product.id} className="flex items-center gap-3">
              <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-muted">
                {product.images[0] && (
                  <Image src={product.images[0]} alt="" fill sizes="56px" className="object-cover" />
                )}
                <span className="absolute -right-0 -top-0 flex h-5 min-w-5 items-center justify-center rounded-full gradient-brand px-1 text-[10px] font-bold text-navy-950">
                  {quantity}
                </span>
              </span>
              <span className="min-w-0 flex-1 truncate text-sm">{product.title}</span>
              <span className="text-sm font-medium">
                {formatPrice(finalPrice(product) * quantity)}
              </span>
            </li>
          ))}
        </ul>

        <dl className="space-y-2.5 border-t border-border pt-4 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Subtotal</dt>
            <dd className="font-medium">{formatPrice(subtotal)}</dd>
          </div>
          {discount > 0 && (
            <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
              <dt>Cupom {coupon!.code}</dt>
              <dd>−{formatPrice(discount)}</dd>
            </div>
          )}
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Frete</dt>
            <dd className="font-medium">
              {selectedShipping
                ? selectedShipping.price === 0
                  ? 'Grátis'
                  : formatPrice(selectedShipping.price)
                : '—'}
            </dd>
          </div>
          <div className="flex justify-between border-t border-border pt-3">
            <dt className="font-semibold">Total</dt>
            <dd className="font-display text-xl font-bold">{formatPrice(total)}</dd>
          </div>
        </dl>

        <ul className="flex flex-wrap gap-x-4 gap-y-1.5 border-t border-border pt-4 text-[11px] text-muted-foreground">
          <li className="flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" aria-hidden /> Compra segura
          </li>
          <li className="flex items-center gap-1.5">
            <RotateCcw className="h-3.5 w-3.5 text-brand-500" aria-hidden /> Troca grátis em 30 dias
          </li>
        </ul>
      </aside>
    </div>
  );
}
