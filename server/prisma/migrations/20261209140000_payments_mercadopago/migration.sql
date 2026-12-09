-- Payments via Mercado Pago (Checkout Transparente): gateway data on Payment.
-- Generated manually (no DATABASE_URL available in this workspace, so
-- `prisma migrate dev` was NOT run). Apply with `prisma migrate deploy`
-- after review; verify with `prisma validate` locally.
-- All columns are nullable: existing (fake/simulated) payments keep working
-- and the gateway stays off until PAYMENTS_MODE=mercadopago + credentials
-- are set (see server/src/modules/payments/README.md).

-- AlterTable: gateway + payment instructions on Payment
ALTER TABLE "payments" ADD COLUMN "gateway" TEXT;
ALTER TABLE "payments" ADD COLUMN "gatewayPaymentId" TEXT;
ALTER TABLE "payments" ADD COLUMN "pixQrCode" TEXT;
ALTER TABLE "payments" ADD COLUMN "pixQrCodeBase64" TEXT;
ALTER TABLE "payments" ADD COLUMN "boletoUrl" TEXT;
ALTER TABLE "payments" ADD COLUMN "expiresAt" TIMESTAMP(3);

-- CreateIndex: look up a payment by its Mercado Pago id (webhook)
CREATE INDEX "payments_gatewayPaymentId_idx" ON "payments"("gatewayPaymentId");
