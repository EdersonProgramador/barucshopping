import { cn, finalPrice, formatInstallments, formatPrice } from '@/lib/utils';
import type { Product } from '@/types';

interface PriceProps {
  product: Pick<Product, 'price' | 'discount'>;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  /** Mostra "em até 10x sem juros" (padrão marketplace). Desligado só em listas densas. */
  showInstallments?: boolean;
}

export function Price({ product, size = 'md', className, showInstallments }: PriceProps) {
  const hasDiscount = product.discount > 0;
  const installments = showInstallments ?? size !== 'sm';

  return (
    <div className={cn('flex flex-col', className)}>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span
          className={cn(
            'font-display font-black tracking-tight',
            size === 'sm' && 'text-sm',
            size === 'md' && 'text-[1.32rem] leading-none',
            size === 'lg' && 'text-3xl'
          )}
        >
          {formatPrice(finalPrice(product))}
        </span>
        {hasDiscount && (
          <span
            className={cn(
              'text-muted-foreground line-through',
              size === 'sm' ? 'text-xs' : 'text-sm'
            )}
          >
            {formatPrice(product.price)}
          </span>
        )}
      </div>
      {installments && (
        <span
          className={cn(
            'font-semibold text-emerald-600 dark:text-emerald-400',
            size === 'lg' ? 'text-sm' : 'text-xs'
          )}
        >
          {formatInstallments(finalPrice(product))}
        </span>
      )}
    </div>
  );
}
