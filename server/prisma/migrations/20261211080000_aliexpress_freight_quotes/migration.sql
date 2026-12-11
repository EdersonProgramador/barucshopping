-- Cached AliExpress freight quotes (aliexpress.ds.freight.query), one row
-- per product/SKU/country. The platform rate-limits freight queries per
-- product (code 508, DELIVERY_RATE_LIMIT_FOR_SINGLE_PRODUCT — verified live
-- 11/12/2026), so a successful quote is reused for a few hours instead of
-- re-querying on every seller preview / import. Only successful quotes
-- (with delivery options) are stored; failures are never cached.
-- Generated manually (no DATABASE_URL available in this workspace, so
-- `prisma migrate dev` was NOT run). Apply with `prisma migrate deploy`.

-- CreateTable
CREATE TABLE "aliexpress_freight_quotes" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "skuId" TEXT NOT NULL,
    "country" TEXT NOT NULL DEFAULT 'BR',
    "options" JSONB NOT NULL,
    "quotedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "aliexpress_freight_quotes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "aliexpress_freight_quotes_productId_skuId_country_key" ON "aliexpress_freight_quotes"("productId", "skuId", "country");
