-- Rastreio do pedido no Order.
-- O fluxo manual do Dropi (sem API) precisa registrar o código de
-- rastreio e a transportadora informados pelo painel do Dropi, para o
-- cliente acompanhar na página do pedido. O admin preenche via
-- PATCH /api/orders/:id/status { status, trackingNumber, carrier }.
-- Pedidos de AliExpress/Dropify guardam o rastreio em DropshipOrder;
-- estes campos no Order cobrem o caso manual (e valem para qualquer
-- pedido enviado pelo admin).
-- Generated manually (no DATABASE_URL available in this workspace, so
-- `prisma migrate dev` was NOT run). Apply with `prisma migrate deploy`
-- after review; verify with `prisma validate` locally.

-- AlterTable
ALTER TABLE "orders" ADD COLUMN "trackingNumber" TEXT;
ALTER TABLE "orders" ADD COLUMN "carrier" TEXT;
