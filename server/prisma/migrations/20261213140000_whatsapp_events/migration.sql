-- WhatsApp Business Platform (API oficial da Meta): eventos recebidos
-- via webhook do número comercial +55 11 93483-4957 (coexistência).
-- Generated manually (no DATABASE_URL available in this workspace, so
-- `prisma migrate dev` was NOT run). Apply with `prisma migrate deploy`.

-- CreateTable
CREATE TABLE "whatsapp_events" (
    "id" TEXT NOT NULL,
    "waMessageId" TEXT,
    "kind" TEXT NOT NULL,
    "fromNumber" TEXT,
    "contactName" TEXT,
    "messageType" TEXT,
    "textBody" TEXT,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "whatsapp_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_events_waMessageId_key" ON "whatsapp_events"("waMessageId");

-- CreateIndex
CREATE INDEX "whatsapp_events_fromNumber_createdAt_idx" ON "whatsapp_events"("fromNumber", "createdAt");
