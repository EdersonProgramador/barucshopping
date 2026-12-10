import { motion } from 'framer-motion';
import { ArrowRight, Gift } from 'lucide-react';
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
    <section className="container pt-4" aria-label="Campanha em destaque">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: 'easeOut' }}
        className="relative grid overflow-hidden rounded-[20px] shadow-soft lg:min-h-[320px] lg:grid-cols-[1.05fr_0.95fr]"
        style={{ background: theme.gradient }}
      >
        <div className="flex flex-col items-start justify-center gap-4 px-6 py-8 sm:px-9 sm:py-10 lg:px-10">
          <span className="text-[0.78rem] font-extrabold uppercase tracking-[0.18em] text-brand-400">
            {isCampaign ? `Especial de ${theme.name}` : theme.badge}
          </span>
          <h1 className="font-display text-[clamp(1.7rem,3.4vw,2.6rem)] font-black leading-[1.08] text-white">
            {theme.headline}
          </h1>
          <p className="max-w-lg text-base leading-relaxed text-[#d8d2bf]">
            {theme.subheadline}
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/products"
              className="inline-flex items-center gap-2 rounded-[10px] bg-brand-400 px-5 py-3 text-sm font-extrabold text-[#1c1808] shadow-soft transition-colors hover:bg-brand-300"
            >
              {theme.cta}
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            <Link
              href="/products"
              className="inline-flex items-center rounded-[10px] border-[1.5px] border-white/45 px-5 py-3 text-sm font-bold text-white transition-colors hover:border-white hover:bg-white/10"
            >
              Ideias de presente
            </Link>
          </div>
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
