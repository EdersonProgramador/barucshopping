import { formatPhone, formatZipCode } from '@/lib/utils';
import { Input } from '@/components/ui/input';

/**
 * Dados do comprador visitante (prévia v2): sem login, sem senha, sem
 * conta. Nome, e-mail e telefone identificam o comprador; o e-mail é
 * necessário para o pagamento via Mercado Pago e para consultar o pedido
 * depois. O endereço é digitado na hora e não é salvo em nenhuma conta.
 */
export interface GuestDetails {
  name: string;
  email: string;
  phone: string;
  label: string;
  zipCode: string;
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  state: string;
}

export const emptyGuestDetails: GuestDetails = {
  name: '',
  email: '',
  phone: '',
  label: 'Casa',
  zipCode: '',
  street: '',
  number: '',
  complement: '',
  district: '',
  city: '',
  state: '',
};

/** Mesmas regras do servidor (guestCheckoutSchema) — o botão de avançar só libera quando válido. */
export function isGuestDetailsValid(g: GuestDetails): boolean {
  return (
    g.name.trim().length >= 3 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(g.email.trim()) &&
    /^\(\d{2}\) \d{4,5}-\d{4}$/.test(g.phone) &&
    /^\d{5}-?\d{3}$/.test(g.zipCode) &&
    g.street.trim().length >= 2 &&
    g.number.trim().length >= 1 &&
    g.district.trim().length >= 2 &&
    g.city.trim().length >= 2 &&
    g.state.trim().length === 2
  );
}

interface GuestDetailsFormProps {
  value: GuestDetails;
  onChange: (next: GuestDetails) => void;
}

export function GuestDetailsForm({ value, onChange }: GuestDetailsFormProps) {
  const set = (field: keyof GuestDetails, val: string) =>
    onChange({ ...value, [field]: val });

  return (
    <div className="space-y-4">
      <p className="rounded-2xl border border-border bg-muted/50 p-4 text-sm text-muted-foreground">
        Compre sem criar conta — seus dados servem só para a entrega e o pagamento.
        Você acompanha o pedido depois pelo código e pelo e-mail.
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Seu nome"
          placeholder="Nome completo"
          autoComplete="name"
          value={value.name}
          onChange={(e) => set('name', e.target.value)}
        />
        <Input
          label="E-mail"
          placeholder="voce@email.com"
          type="email"
          autoComplete="email"
          value={value.email}
          onChange={(e) => set('email', e.target.value)}
          hint="Para o pagamento e para acompanhar o pedido."
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Telefone (WhatsApp)"
          placeholder="(11) 99999-9999"
          inputMode="tel"
          autoComplete="tel"
          value={value.phone}
          onChange={(e) => set('phone', formatPhone(e.target.value))}
          hint="O fornecedor exige o telefone do destinatário para entregar o pedido."
        />
        <Input
          label="CEP"
          placeholder="00000-000"
          inputMode="numeric"
          value={value.zipCode}
          onChange={(e) => set('zipCode', formatZipCode(e.target.value))}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-[1fr_130px]">
        <Input
          label="Rua"
          placeholder="Rua, avenida…"
          value={value.street}
          onChange={(e) => set('street', e.target.value)}
        />
        <Input
          label="Número"
          placeholder="123"
          value={value.number}
          onChange={(e) => set('number', e.target.value)}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Complemento (opcional)"
          placeholder="Apto, bloco…"
          value={value.complement}
          onChange={(e) => set('complement', e.target.value)}
        />
        <Input
          label="Bairro"
          value={value.district}
          onChange={(e) => set('district', e.target.value)}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-[1fr_110px]">
        <Input
          label="Cidade"
          value={value.city}
          onChange={(e) => set('city', e.target.value)}
        />
        <Input
          label="UF"
          maxLength={2}
          placeholder="SP"
          value={value.state}
          onChange={(e) => set('state', e.target.value.toUpperCase())}
        />
      </div>
    </div>
  );
}
