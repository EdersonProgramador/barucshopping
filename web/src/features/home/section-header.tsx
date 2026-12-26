import { ArrowRight } from 'lucide-react';
import Link from '@/components/common/link';
import { Reveal } from '@/components/common/reveal';
import { SplitReveal } from '@/components/common/split-reveal';

interface SectionHeaderProps {
  eyebrow?: string;
  title: string;
  description?: string;
  href?: string;
  linkLabel?: string;
}

export function SectionHeader({ eyebrow, title, description, href, linkLabel }: SectionHeaderProps) {
  return (
    <Reveal className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="space-y-1.5">
        {eyebrow && (
          <p className="text-[0.7rem] font-extrabold uppercase tracking-[0.22em] text-brand-700 dark:text-brand-400">
            {eyebrow}
          </p>
        )}
        <SplitReveal
          text={title}
          as="h2"
          className="font-display text-2xl font-black leading-tight tracking-tight sm:text-[2rem]"
        />
        {description && <p className="max-w-lg text-sm text-muted-foreground">{description}</p>}
      </div>
      {href && (
        <Link
          href={href}
          className="group inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2 text-xs font-extrabold shadow-sm transition hover:border-brand-500 hover:text-brand-700 dark:hover:text-brand-300"
        >
          {linkLabel ?? 'Ver tudo'}
          <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
        </Link>
      )}
    </Reveal>
  );
}
