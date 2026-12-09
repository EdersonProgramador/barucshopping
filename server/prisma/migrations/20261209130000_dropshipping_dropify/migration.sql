-- Dropshipping via Dropify (nacional): Dropify product id on Product,
-- Dropify supplier code on Supplier, source + Dropify order id on
-- DropshipOrder. AliExpress order id becomes nullable (a Dropify row has
-- no AliExpress order id).
-- Generated manually (no DATABASE_URL available in this workspace, so
-- `prisma migrate dev` was NOT run). Apply with `prisma migrate deploy`
-- after review; verify with `prisma validate` locally.
-- NOTE: the Dropify API documentation is NOT public — endpoints, auth
-- scheme and payload shapes are still to be confirmed inside the Dropify
-- merchant panel (see server/src/modules/dropshipping/dropify.client.ts).
-- This migration only prepares the database; it does not activate Dropify.

-- AlterTable: Dropify product id on Product
ALTER TABLE "products" ADD COLUMN "dropifyProductId" TEXT;

-- AlterTable: Dropify supplier code on Supplier; AliExpress store id
-- becomes nullable (the Dropify supplier row has no AliExpress store).
ALTER TABLE "suppliers" ADD COLUMN "dropifySupplierCode" TEXT;
ALTER TABLE "suppliers" ALTER COLUMN "aliexpressStoreId" DROP NOT NULL;

-- AlterTable: source + Dropify order id on DropshipOrder; AliExpress
-- order id becomes nullable (a Dropify row has no AliExpress order id).
ALTER TABLE "dropship_orders" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'aliexpress';
ALTER TABLE "dropship_orders" ADD COLUMN "dropifyOrderId" TEXT;
ALTER TABLE "dropship_orders" ALTER COLUMN "aliexpressOrderId" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_dropifySupplierCode_key" ON "suppliers"("dropifySupplierCode");
CREATE UNIQUE INDEX "dropship_orders_dropifyOrderId_key" ON "dropship_orders"("dropifyOrderId");
CREATE INDEX "products_dropifyProductId_idx" ON "products"("dropifyProductId");
CREATE INDEX "dropship_orders_dropifyOrderId_idx" ON "dropship_orders"("dropifyOrderId");
