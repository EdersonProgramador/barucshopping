-- Dropshipping via AliExpress: Supplier + DropshipOrder models and
-- dropshipping fields on Product.
-- Generated manually (no DATABASE_URL available in this workspace, so
-- `prisma migrate dev` was NOT run). Apply with `prisma migrate deploy`
-- on Render after review; verify with `prisma validate` locally.

-- CreateTable
CREATE TABLE "suppliers" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "aliexpressStoreId" TEXT NOT NULL,
    "positiveFeedbackRate" DOUBLE PRECISION,
    "storeAgeYears" DOUBLE PRECISION,
    "ordersCount" INTEGER,
    "shipsFrom" TEXT,
    "isChoice" BOOLEAN NOT NULL DEFAULT false,
    "score" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dropship_orders" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "aliexpressOrderId" TEXT NOT NULL,
    "supplierOrderId" TEXT,
    "trackingNumber" TEXT,
    "carrier" TEXT,
    "status" TEXT NOT NULL DEFAULT 'AWAITING_PAYMENT',
    "costCents" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dropship_orders_pkey" PRIMARY KEY ("id")
);

-- AlterTable: dropshipping fields on Product (all nullable / defaulted,
-- so existing fictitious products are unaffected)
ALTER TABLE "products" ADD COLUMN "supplierId" TEXT;
ALTER TABLE "products" ADD COLUMN "supplierSku" TEXT;
ALTER TABLE "products" ADD COLUMN "costPrice" INTEGER;
ALTER TABLE "products" ADD COLUMN "aliexpressProductId" TEXT;
ALTER TABLE "products" ADD COLUMN "dropshipEnabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_aliexpressStoreId_key" ON "suppliers"("aliexpressStoreId");
CREATE UNIQUE INDEX "dropship_orders_aliexpressOrderId_key" ON "dropship_orders"("aliexpressOrderId");
CREATE INDEX "dropship_orders_orderId_idx" ON "dropship_orders"("orderId");
CREATE INDEX "dropship_orders_aliexpressOrderId_idx" ON "dropship_orders"("aliexpressOrderId");
CREATE INDEX "products_supplierId_idx" ON "products"("supplierId");
CREATE INDEX "products_aliexpressProductId_idx" ON "products"("aliexpressProductId");

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "dropship_orders" ADD CONSTRAINT "dropship_orders_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "dropship_orders" ADD CONSTRAINT "dropship_orders_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
