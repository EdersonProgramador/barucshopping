/* eslint-disable no-console */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

/**
 * BarucShopping seed — admin bootstrap ONLY.
 *
 * Os produtos fictícios foram REMOVIDOS em 08/12/2026: a loja não vende
 * mais produtos de demonstração. Nenhum produto, categoria, cliente,
 * pedido ou avaliação é criado aqui.
 *
 * Como os produtos entram agora:
 *   1. Crie as categorias no painel admin (ou via API /categories).
 *   2. Importe produtos reais do AliExpress via
 *      POST /api/admin/dropshipping/import (publish: false para revisar).
 *   3. Só publique (isActive: true) depois de revisar título, imagens,
 *      preço e margem — e de escolher o produto com base nos dados do
 *      Google Analytics (ver web/src/lib/analytics.ts).
 *
 * Para limpar os produtos fictícios que já estão no banco de produção
 * (Render/Neon), use POST /api/admin/dropshipping/clear-demo-products
 * com { "confirm": "APAGAR" } DEPOIS de deployar o código novo.
 * Essa operação é irreversível e NÃO deve ser rodada neste workspace
 * (não há banco de produção aqui).
 */
async function main() {
  console.log('🌱 Seeding database (admin bootstrap only — no products)...');

  const adminEmail = process.env.ADMIN_EMAIL ?? 'admin@barucshopping.dev';
  const adminPassword = process.env.ADMIN_PASSWORD ?? 'Admin@123';

  const existing = await prisma.user.findUnique({ where: { email: adminEmail } });
  if (existing) {
    console.log(`⏭️  Admin ${adminEmail} já existe — nada a fazer.`);
    return;
  }

  await prisma.user.create({
    data: {
      name: 'Admin Baruc',
      email: adminEmail,
      password: await bcrypt.hash(adminPassword, 10),
      role: 'ADMIN',
    },
  });

  console.log('✅ Seed complete (admin only, sem produtos)!');
  console.log(`   Admin → ${adminEmail} (troque a senha padrão no primeiro acesso)`);
  if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) {
    console.log('   ⚠️  ADMIN_EMAIL/ADMIN_PASSWORD não definidos — usando valores padrão de desenvolvimento.');
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
