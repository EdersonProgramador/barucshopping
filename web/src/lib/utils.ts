import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { Product } from '@/types';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatPrice(cents: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
}

/** Price after the product's own discount, in cents. */
export function finalPrice(product: Pick<Product, 'price' | 'discount'>): number {
  return Math.round(product.price * (1 - product.discount / 100));
}

/**
 * Prazo de entrega do produto em dias úteis (prévia v2) — só quando o
 * produto tem deliveryDaysMin/Max informados. Sem eles, devolve null e o
 * card não exibe prazo (nunca se inventa prazo).
 */
export function formatDeliveryRange(
  product: Pick<Product, 'deliveryDaysMin' | 'deliveryDaysMax'>
): string | null {
  const { deliveryDaysMin: min, deliveryDaysMax: max } = product;
  // Sem prazo real informado (null ou 0 — ex.: importação em que a
  // plataforma não deu estimativa) a loja não mostra prazo nenhum,
  // nunca "Entrega em 0 dias úteis".
  if (max == null || max <= 0) return null;
  if (min != null && min > 0 && min < max) {
    return `Entrega em ${min} a ${max} dias úteis`;
  }
  if (min === max) return `Entrega em ${max} dia${max === 1 ? '' : 's'} úteis`;
  return `Entrega em até ${max} dia${max === 1 ? '' : 's'} úteis`;
}

/** Máximo de parcelas sem juros anunciado pela loja (10x). */
export const MAX_INSTALLMENTS = 10;

/** Valor de cada parcela sem juros, em centavos. */
export function installmentValue(cents: number, parts: number = MAX_INSTALLMENTS): number {
  return Math.round(cents / parts);
}

/** "em até 10x de R$ 12,34 sem juros" — padrão de exibição dos marketplaces. */
export function formatInstallments(cents: number, parts: number = MAX_INSTALLMENTS): string {
  return `em até ${parts}x de ${formatPrice(installmentValue(cents, parts))} sem juros`;
}

export function formatDate(date: string | Date): string {
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium' }).format(new Date(date));
}

export function formatDateTime(date: string | Date): string {
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(
    new Date(date)
  );
}

export function getInitials(name: string): string {
  return name
    .split(' ')
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

/** Estimated delivery date derived from the shipping method chosen at checkout. */
export function estimateDeliveryDate(createdAt: string, shippingMethod: string): Date {
  const days = shippingMethod.includes('Prioritário')
    ? 2
    : shippingMethod.includes('Expresso')
      ? 5
      : 11;
  const date = new Date(createdAt);
  date.setDate(date.getDate() + days);
  return date;
}

/** "(11) 93483-4957" — máscara de telefone brasileiro (DDD + 8 ou 9 dígitos). */
export function formatPhone(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 11);
  if (digits.length <= 2) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export function formatZipCode(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 8);
  return digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
}
