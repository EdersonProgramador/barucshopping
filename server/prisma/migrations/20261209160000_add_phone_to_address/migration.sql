-- Telefone do destinatário no endereço de entrega.
-- O AliExpress e a Dropify exigem telefone para criar o pedido no
-- fornecedor (dropshipping.service.ts: fulfillOrder / fulfillDropifyOrder
-- leem `shippingAddress.phone` e recusam o envio sem ele). Até esta
-- migration, nenhum endereço tinha telefone: pedidos antigos continuam
-- válidos, mas o checkout passa a exigir o telefone (ver
-- order.service.ts) e o formulário de endereço passa a pedi-lo.
-- Generated manually (no DATABASE_URL available in this workspace, so
-- `prisma migrate dev` was NOT run). Apply with `prisma migrate deploy`
-- after review; verify with `prisma validate` locally.

-- AlterTable
ALTER TABLE "addresses" ADD COLUMN "phone" TEXT;
