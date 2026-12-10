import { lazy, Suspense, type ComponentProps } from 'react';
import { usePageMeta } from '@/hooks/use-page-meta';
import { Hero } from '@/features/home/hero';
import { ProductRail } from '@/features/home/product-rail';
import { DeferredSection } from '@/components/common/deferred-section';
import { TrustStrip } from '@/features/home/trust-strip';
import { SeasonalBanner } from '@/features/home/seasonal-banner';
import { CategoryChips } from '@/features/home/category-chips';
import { NewStrip } from '@/features/home/new-strip';
import { FlashDeals } from '@/features/home/flash-deals';
import { useProducts } from '@/hooks/use-products';
import { EmptyState } from '@/components/ui/empty-state';
import { PackageSearch } from 'lucide-react';

const CampaignsOfYear = lazy(() =>
  import('@/features/home/campaigns-year').then((m) => ({ default: m.CampaignsOfYear }))
);
const MergedInV2 = lazy(() =>
  import('@/features/home/merged-v2').then((m) => ({ default: m.MergedInV2 }))
);

function SectionFallback({ height = 320 }: { height?: number }) {
  return <div className="w-full animate-pulse bg-muted/40" style={{ minHeight: height }} aria-hidden />;
}

function DeferredRail(props: ComponentProps<typeof ProductRail> & { minHeight?: number }) {
  const { minHeight = 360, ...railProps } = props;
  return (
    <DeferredSection minHeight={minHeight}>
      <ProductRail {...railProps} />
    </DeferredSection>
  );
}

/**
 * Home no layout da prévia v2 (ordem): hero da campanha sazonal, faixa
 * sazonal, confiança, novidades, categorias em círculos, ofertas
 * relâmpago, mais vendidos, campanhas do ano e seção escura "Nesta v2".
 * O formulário de newsletter continua no rodapé.
 */
export default function HomePage() {
  usePageMeta();
  // Catálogo vazio = nenhuma vitrine tem o que mostrar: em vez de uma home
  // só com hero e banners, mostra o estado "chegando" (sem inventar produtos).
  const { data: probe, isLoading: probeLoading } = useProducts({ limit: 1 });
  const catalogEmpty = !probeLoading && (probe?.meta.total ?? 0) === 0;

  return (
    <>
      <Hero />
      <SeasonalBanner />
      <TrustStrip />
      <NewStrip />
      <CategoryChips />

      {catalogEmpty ? (
        <div className="container py-16">
          <EmptyState
            icon={PackageSearch}
            title="Novos produtos chegando"
            description="Estamos selecionando os primeiros produtos reais para a loja. Volte em breve — nada aqui é de demonstração."
          />
        </div>
      ) : (
        <>
          <FlashDeals />

          <DeferredRail
            eyebrow="Os queridinhos"
            title="Mais vendidos"
            href="/products?sort=bestselling"
            filters={{ sort: 'bestselling', limit: 8 }}
          />
        </>
      )}

      <DeferredSection minHeight={320}>
        <Suspense fallback={<SectionFallback height={320} />}>
          <CampaignsOfYear />
        </Suspense>
      </DeferredSection>

      <DeferredSection minHeight={420}>
        <Suspense fallback={<SectionFallback height={420} />}>
          <MergedInV2 />
        </Suspense>
      </DeferredSection>

      {/* Espaço final antes do rodapé (a seção escura é a última da home). */}
      <div className="pb-12" aria-hidden />
    </>
  );
}
