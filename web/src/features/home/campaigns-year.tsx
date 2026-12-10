import Link from '@/components/common/link';
import { SEASONS, getSeasonalTheme } from '@/lib/seasonality';

/**
 * "Campanhas do ano" — prévia v2: as 10 datas do varejo brasileiro que
 * movem a vitrine da loja (lib/seasonality.ts). A campanha ativa ganha
 * o selo dourado; cada cartão abre o catálogo de ofertas.
 */
export function CampaignsOfYear() {
  const active = getSeasonalTheme();

  return (
    <section aria-label="Campanhas do ano" className="container pt-12">
      <h2 className="text-[1.45rem] font-black leading-tight">Campanhas do ano</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        As datas que movem a loja — a vitrine muda sozinha em cada uma delas.
      </p>
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {SEASONS.map((theme) => {
          const isActive = theme.id === active.id;
          return (
            <Link
              key={theme.id}
              href="/products?onSale=true"
              className="rounded-[14px] border border-border bg-card p-4 shadow-sm transition-colors hover:border-brand-500"
            >
              <span className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ background: theme.accent }}
                  aria-hidden
                />
                <span className="text-sm font-bold leading-tight">{theme.name}</span>
              </span>
              <span className="mt-2 block text-xs text-muted-foreground">{theme.label}</span>
              {isActive && (
                <span className="mt-3 inline-block rounded-full bg-brand-500/10 px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-brand-600 dark:text-brand-400">
                  Ativa agora
                </span>
              )}
            </Link>
          );
        })}
      </div>
    </section>
  );
}
