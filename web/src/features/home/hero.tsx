import { motion } from 'framer-motion';
import { ArrowRight, CreditCard, Gift, PackageCheck, ShieldCheck } from 'lucide-react';
import Link from '@/components/common/link';
import Image from '@/components/common/image';
import { daysLeftInSeason, getSeasonalTheme } from '@/lib/seasonality';

/**
 * Hero: campanha sazonal vigente em duas colunas — texto à esquerda
 * (selo da data, título, subtítulo, CTAs) e foto da campanha à direita
 * com selo dourado de contagem regressiva. Textos, gradiente e imagem
 * vêm do tema sazonal ativo (lib/seasonality.ts); fora de qualquer
 * janela vale o tema padrão da loja. Nenhum desconto é prometido:
 * os textos falam de presentes e seleção, e o botão principal abre
 * o catálogo (não uma página de ofertas vazia).
 */
export function Hero() {
  const theme = getSeasonalTheme();
  const isCampaign = theme.id !== 'default';
  const daysLeft = isCampaign ? daysLeftInSeason(theme) : 0;

  return (
    <section className="container pt-3 sm:pt-5" aria-label="Campanha em destaque">
      <motion.div
        initial={false}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: 'easeOut' }}
        className="relative grid overflow-hidden rounded-[24px] border border-white/10 shadow-lift lg:min-h-[360px] lg:grid-cols-[1.05fr_0.95fr]"
        style={{ background: theme.gradient }}
      >
        <div className="relative flex flex-col items-start justify-center gap-4 px-5 py-8 sm:px-9 sm:py-11 lg:px-12"><div aria-hidden className="pointer-events-none absolute -left-20 -top-24 h-56 w-56 rounded-full border border-brand-400/20" /><div aria-hidden className="pointer-events-none absolute -bottom-28 left-1/3 h-56 w-56 rounded-full bg-brand-400/10 blur-3xl" />
          <span className="relative rounded-full border border-brand-400/40 bg-brand-400/10 px-3 py-1 text-[0.72rem] font-extrabold uppercase tracking-[0.18em] text-brand-300">
            {isCampaign ? `Especial de ${theme.name}` : theme.badge}
          </span>
          <h1 className="relative max-w-xl font-display text-[clamp(1.85rem,4vw,3.15rem)] font-black leading-[1.04] tracking-tight text-white">
            {theme.headline}
          </h1>
          <p className="relative max-w-lg text-[0.98rem] leading-relaxed text-[#e4ddc9] sm:text-base">
            {theme.subheadline}
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/products"
              className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-brand-400 px-6 py-3 text-sm font-extrabold text-[#1c1808] shadow-lift transition hover:-translate-y-0.5 hover:bg-brand-300"
            >
              {theme.cta}
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            <Link
              href="/acompanhar-pedido"
              className="inline-flex min-h-12 items-center rounded-xl border border-white/35 bg-white/5 px-6 py-3 text-sm font-bold text-white backdrop-blur transition hover:border-white/70 hover:bg-white/10"
            >
              Acompanhar pedido
            </Link>
          </div>
          <ul className="relative flex flex-wrap gap-2 pt-2 text-xs font-semibold text-white/85" aria-label="Formas de pagamento e segurança">
            <li className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5"><PackageCheck className="h-3.5 w-3.5 text-brand-300" aria-hidden /> Pix e boleto</li>
            <li className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5"><CreditCard className="h-3.5 w-3.5 text-brand-300" aria-hidden /> Cartão parcelado</li>
            <li className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5"><ShieldCheck className="h-3.5 w-3.5 text-brand-300" aria-hidden /> Pagamento pelo Mercado Pago</li>
          </ul>
        </div>

        <div className="relative min-h-[190px] lg:min-h-0">
          {theme.image ? (
            <>
              <Image
                src={theme.image}
                alt={`Campanha ${theme.name}`}
                fill
                sizes="(max-width: 1024px) 100vw, 50vw"
                className="object-cover"
              />
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(90deg, rgba(10,10,8,0.55) 0%, rgba(10,10,8,0) 38%)',
                }}
                aria-hidden
              />
            </>
          ) : (
            <div
              className="absolute inset-0 flex items-center justify-center"
              style={{
                background: `radial-gradient(60% 80% at 70% 40%, ${theme.accent}33 0%, transparent 70%)`,
              }}
              aria-hidden
            >
              <Gift className="h-24 w-24 text-white/15" aria-hidden />
            </div>
          )}
          {isCampaign && daysLeft > 0 && (
            <div className="absolute bottom-4 right-4 rounded-xl bg-brand-400 px-3.5 py-2.5 text-[#1c1808] shadow-lift">
              <span className="block text-xl font-black leading-none">
                Faltam {daysLeft} {daysLeft === 1 ? 'dia' : 'dias'}
              </span>
              <span className="mt-1 block text-xs font-semibold">para {theme.name}</span>
            </div>
          )}
        </div>
      </motion.div>
    </section>
  );
}
