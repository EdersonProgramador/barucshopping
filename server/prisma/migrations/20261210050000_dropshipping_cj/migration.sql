-- Dropshipping via CJ Dropshipping (Open API 2.0): CJ product id on
-- Product (supplierSku holds the CJ variant id — vid), CJ supplier id on
-- Supplier (one row per CJ supplier; products without a supplier id share
-- the single "CJ Dropshipping" row, cjSupplierId = 'cj'), and CJ order id
-- on DropshipOrder (source 'cj').
-- Generated manually (no DATABASE_URL available in this workspace, so
-- `prisma migrate dev` was NOT run). Apply with `prisma migrate deploy`
-- after review; verify with `prisma validate` locally.
-- NOTE: the CJ API is documented publicly (Open API 2.0, see
-- server/src/modules/dropshipping/cj.client.ts) but NO account was
-- created and NO credentials exist yet. This migration only prepares
-- the database; it does not activate CJ (CJ_DS_ENABLED defaults false).

-- AlterTable: CJ product id on Product
ALTER TABLE "products" ADD COLUMN "cjProductId" TEXT;

-- AlterTable: CJ supplier id on Supplier
ALTER TABLE "suppliers" ADD COLUMN "cjSupplierId" TEXT;

-- AlterTable: CJ order id on DropshipOrder
ALTER TABLE "dropship_orders" ADD COLUMN "cjOrderId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_cjSupplierId_key" ON "suppliers"("cjSupplierId");
CREATE UNIQUE INDEX "dropship_orders_cjOrderId_key" ON "dropship_orders"("cjOrderId");
CREATE INDEX "products_cjProductId_idx" ON "products"("cjProductId");
CREATE INDEX "dropship_orders_cjOrderId_idx" ON "dropship_orders"("cjOrderId");
