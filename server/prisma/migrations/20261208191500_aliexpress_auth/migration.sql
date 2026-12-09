-- AliExpress OAuth token storage (single-row AliExpressAuth table).
-- Generated manually (no DATABASE_URL available in this workspace, so
-- `prisma migrate dev` was NOT run). Apply with `prisma migrate deploy`
-- on Render after review; verify with `prisma validate` locally.
-- Tokens are stored as plain text for now — see the TODO on the
-- AliExpressAuth model in schema.prisma: encrypt at rest before going live.

-- CreateTable
CREATE TABLE "aliexpress_auth" (
    "id" TEXT NOT NULL,
    "accessToken" TEXT NOT NULL,
    "refreshToken" TEXT,
    "expiresAt" TIMESTAMP(3),
    "sellerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "aliexpress_auth_pkey" PRIMARY KEY ("id")
);
