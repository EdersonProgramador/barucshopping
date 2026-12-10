import { CalendarDays } from 'lucide-react';
import { daysLeftInSeason, getSeasonalTheme } from '@/lib/seasonality';

/**
 * Faixa sazonal da prévia v2: tira fina dourada logo abaixo do hero —
 * "Campanha ativa: <data>" + contagem de dias restantes, calculada da
 * janela real do tema. Só aparece durante uma campanha; fora de qualquer
 * janela (tema padrão) a faixa some — o hero já cobre o tema padrão.
 */
export function SeasonalBanner({ date = new Date() }: { date?: Date }) {
  const theme = getSeasonalTheme(date);
  if (theme.id === 'default') return null;

  const daysLeft = daysLeftInSeason(theme, date);

  return (
    <section aria-label={`Campanha ativa: ${theme.name}`} className="container pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-brand-500 bg-brand-50 px-4 py-3 dark:bg-brand-500/10">
        <p className="flex items-center gap-2 text-sm text-foreground">
          <CalendarDays className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-400" aria-hidden />
          <span>
            <span className="font-bold">Campanha ativa: {theme.name}</span>
            <span className="text-muted-foreground"> — {theme.label}. A loja inteira está no clima da data.</span>
          </span>
        </p>
        {daysLeft > 0 && (
          <p className="shrink-0 text-sm font-extrabold text-brand-600 dark:text-brand-400">
            Faltam {daysLeft} {daysLeft === 1 ? 'dia' : 'dias'}
          </p>
        )}
      </div>
    </section>
  );
}
