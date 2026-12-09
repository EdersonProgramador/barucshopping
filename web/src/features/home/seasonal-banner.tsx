import { ArrowRight, Sparkles } from 'lucide-react';
import Link from '@/components/common/link';
import Image from '@/components/common/image';
import { getSeasonalTheme } from '@/lib/seasonality';

/**
 * Banner da campanha sazonal ativa — padrão Shopee / Amazon / Mercado Livre:
 * a vitrine muda com o calendário do varejo (Black Friday, Natal, Dia das
 * Mães...), sem tocar no código da home. Fora de qualquer janela, mostra
 * o tema padrão da loja. A imagem de fundo é só ambientação (sem texto
 * embutido); o texto da campanha vem do tema, em HTML.
 */
export function SeasonalBanner({ date = new Date() }: { date?: Date }) {
  const theme = getSeasonalTheme(date);

  return (
    <section aria-label={`Campanha: ${theme.name}`} className="relative overflow-hidden text-white">
      <div className="absolute inset-0" style={{ background: theme.gradient }} aria-hidden />
      {theme.image && (
        <Image
          src={theme.image}
          alt=""
          fill
          className="absolute inset-0 h-full w-full object-cover opacity-45"
        />
      )}
      <div
        className="absolute inset-0 bg-gradient-to-r from-black/60 via-black/25 to-transparent"
        aria-hidden
      />

      <div className="container relative py-12 sm:py-16">
        <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/25 bg-black/30 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.25em] backdrop-blur-sm">
          <Sparkles className="h-3.5 w-3.5" style={{ color: theme.accent }} aria-hidden />
          {theme.badge}
          <span className="font-medium normal-case tracking-normal text-white/70">
            · {theme.label}
          </span>
        </p>
        <h2 className="max-w-2xl font-heading text-3xl uppercase leading-[0.95] sm:text-5xl">
          {theme.headline}
        </h2>
        <p className="mt-3 max-w-xl text-sm text-white/80 sm:text-base">{theme.subheadline}</p>
        <Link
          href="/products?onSale=true"
          className="mt-6 inline-flex items-center gap-2 rounded-full px-7 py-3 text-sm font-bold uppercase tracking-wide text-navy-950 shadow-glow transition-transform active:scale-[0.98]"
          style={{ background: `linear-gradient(135deg, ${theme.accent}, #D4AF37)` }}
        >
          {theme.cta}
          <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>
    </section>
  );
}
