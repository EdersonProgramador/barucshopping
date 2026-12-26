import { type ComponentProps } from 'react';
import { usePageMeta } from '@/hooks/use-page-meta';
import { Hero } from '@/features/home/hero';
import { ProductRail } from '@/features/home/product-rail';
import { DeferredSection } from '@/components/common/deferred-section';
import { TrustStrip } from '@/features/home/trust-strip';
import { SeasonalBanner } from '@/features/home/seasonal-banner';
import { CategoryChips } from '@/features/home/category-chips';
import { FlashDeals } from '@/features/home/flash-deals';
import { useProducts } from '@/hooks/use-products';
import { EmptyState } from '@/components/ui/empty-state';
import { PackageSearch } from 'lucide-react';

function DeferredRail(props: ComponentProps<typeof ProductRail> & { minHeight?: number }) {
  const { minHeight = 360, ...railProps } = props;
  return (
    <DeferredSection minHeight={minHeight}>
      <ProductRail {...railProps} />
    </DeferredSection>
  );
}

/**
 * Home da loja: hero da campanha vigente, faixa sazonal, benefícios,
 * departamentos, ofertas relâmpago (só quando há produtos em promoção),
 * mais vendidos e lançamentos. Só a campanha da data atual aparece —
 * o calendário anual de campanhas não é exibido na página.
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
            eyebrow="Seleção da loja"
            title="Produtos em destaque"
            href="/products?sort=bestselling"
            filters={{ sort: 'bestselling', limit: 8 }}
          />

          <DeferredRail
            eyebrow="Novidades"
            title="Acabaram de chegar"
            href="/products?sort=newest"
            filters={{ sort: 'newest', limit: 8 }}
          />
        </>
      )}

      {/* Espaço final antes do rodapé. */}
      <div className="pb-8" aria-hidden />
    </>
  );
}
