import { env } from '../config/env.js';
import { prisma } from '../config/prisma.js';

async function main(): Promise<void> {
  const direct = new URL(env.directUrl);
  const runtime = new URL(env.databaseUrl);
  const supabase = new URL(env.supabase.url);
  if (env.appEnv === 'production' || !env.billingLimitsTesting ||
      direct.username !== 'postgres.sowbuvdeampxsbpgtgvo' || runtime.username !== direct.username ||
      supabase.hostname !== 'sowbuvdeampxsbpgtgvo.supabase.co' ||
      direct.port !== '5432' || !direct.hostname.endsWith('.pooler.supabase.com')) {
    throw new Error('Los límites solo se habilitan con la configuración del proyecto de testing.');
  }
  await prisma.billingLimitControl.update({ where: { id: 1 }, data: { userLimitEnabled: true } });
  console.log('[billing] Límite de usuarios habilitado en la base de testing.');
}

main().catch((error: unknown) => { console.error('[billing] No se pudieron habilitar los límites:', error instanceof Error ? error.message : error); process.exitCode = 1; })
  .finally(async () => { await prisma.$disconnect(); });
