-- Fluxo automático do WhatsApp comercial: estado por conversa
-- (pausa do robô quando o humano assume, anti-rajada, última intenção).
-- Generated manually (no DATABASE_URL available in this workspace, so
-- `prisma migrate dev` was NOT run). Apply with `prisma migrate deploy`.

-- CreateTable
CREATE TABLE "whatsapp_conversations" (
    "id" TEXT NOT NULL,
    "waId" TEXT NOT NULL,
    "contactName" TEXT,
    "botPausedUntil" TIMESTAMP(3),
    "lastBotReplyAt" TIMESTAMP(3),
    "lastIntent" TEXT,
    "lastMessageAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "whatsapp_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_conversations_waId_key" ON "whatsapp_conversations"("waId");
