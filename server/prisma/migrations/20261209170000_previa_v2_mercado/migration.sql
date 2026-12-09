-- Prévia v2 (mescla Shopee/Amazon/Mercado Livre): busca tolerante,
-- filtros por marca/tamanho/prazo e checkout como visitante.
-- Generated manually (no DATABASE_URL available in this workspace, so
-- `prisma migrate dev` was NOT run). Apply with `prisma migrate deploy`
-- after review; verify with `prisma validate` locally.

-- Busca tolerante a acento e typos: unaccent + pg_trgm (Postgres/Neon).
-- O código tem fallback para ILIKE caso as extensões não estejam
-- disponíveis no banco.
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Product: marca, tamanho e prazo de entrega (filtros e cards).
-- Todos opcionais: os produtos atuais ficam nulos até o backfill.
ALTER TABLE "products" ADD COLUMN "brand" TEXT;
ALTER TABLE "products" ADD COLUMN "size" TEXT;
ALTER TABLE "products" ADD COLUMN "deliveryDaysMin" INTEGER;
ALTER TABLE "products" ADD COLUMN "deliveryDaysMax" INTEGER;
CREATE INDEX "products_brand_idx" ON "products"("brand");

-- Order: compra como visitante (sem conta). userId passa a ser opcional;
-- os dados do comprador visitante ficam nas colunas guest*.
ALTER TABLE "orders" ALTER COLUMN "userId" DROP NOT NULL;
ALTER TABLE "orders" ADD COLUMN "guestName" TEXT;
ALTER TABLE "orders" ADD COLUMN "guestEmail" TEXT;
ALTER TABLE "orders" ADD COLUMN "guestPhone" TEXT;
CREATE INDEX "orders_guestEmail_idx" ON "orders"("guestEmail");
