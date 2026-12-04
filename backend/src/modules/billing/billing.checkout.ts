import { randomUUID } from 'node:crypto';
import { prisma } from '../../config/prisma.js';
import { env } from '../../config/env.js';
import { AppError } from '../../lib/AppError.js';
import { buildMercadoPagoPendingSubscription } from './providers/mercadoPagoCheckout.js';
import { createMercadoPagoPendingSubscription } from './providers/mercadoPagoClient.js';
import { trialIsActive } from './billing.period.js';
import { testCheckoutUnavailableReason } from './billing.checkoutAvailability.js';
import { completeCheckoutAttempt, reusableCheckoutUrl } from './billing.checkoutAttempt.js';

export async function beginTestCheckout(ownerId: number, payerEmail: string) {
  const config = env.billingMpTest;
  const unavailableReason = testCheckoutUnavailableReason(config, env.appEnv, env.frontendUrl);
  if (unavailableReason) throw new AppError(503, 'BILLING_CHECKOUT_DISABLED', unavailableReason);
  const returnUrl = new URL('/settings?tab=suscripcion', env.frontendUrl).toString();
  try {
    buildMercadoPagoPendingSubscription({ accountId: 1, contractId: 1, payerEmail, amount: config.monthlyPrice, currency: 'ARS', returnUrl, idempotencyKey: 'validacion' });
  } catch {
    throw new AppError(503, 'BILLING_CHECKOUT_CONFIG', 'La configuración del checkout de prueba no es válida.');
  }

  const result = await prisma.$transaction(async (tx) => {
    const accounts = await tx.$queryRaw<Array<{ id: number; trialEndsAt: Date | null }>>`SELECT id, "trialEndsAt" FROM "OwnerBillingAccount" WHERE "ownerId" = ${ownerId} FOR UPDATE`;
    const account = accounts[0];
    if (!account) throw new AppError(404, 'BILLING_NOT_FOUND', 'No se encontró tu cuenta de suscripción');
    if (trialIsActive(account.trialEndsAt, new Date())) {
      throw new AppError(409, 'BILLING_TRIAL_ACTIVE', 'El checkout de prueba estará disponible al terminar el período gratuito.');
    }
    const existing = await tx.ownerBillingContract.findFirst({ where: { accountId: account.id, status: { in: ['PENDING', 'AUTHORIZED'] } }, orderBy: { id: 'desc' } });
    if (existing) {
      const checkoutUrl = reusableCheckoutUrl(existing, payerEmail);
      return { contract: { ...existing, checkoutUrl }, created: false };
    }
    const contract = await tx.ownerBillingContract.create({ data: {
      accountId: account.id, provider: 'MERCADOPAGO', amount: config.monthlyPrice, currency: 'ARS', requestKey: randomUUID(), payerEmail,
    } });
    return { contract, created: true };
  });

  const { contract } = result;
  if (!result.created) return { checkoutUrl: contract.checkoutUrl!, status: 'PENDING' as const };
  const provider = await completeCheckoutAttempt(contract.id, {
    create: () => createMercadoPagoPendingSubscription({
      accountId: contract.accountId, contractId: contract.id, payerEmail, amount: contract.amount.toFixed(2), currency: 'ARS', returnUrl, idempotencyKey: contract.requestKey,
    }, { enabled: config.enabled, environment: env.appEnv, accessToken: config.accessToken, transport: fetch }),
    save: async (subscription) => {
      await prisma.ownerBillingContract.update({ where: { id: contract.id }, data: { providerSubscriptionId: subscription.externalId, checkoutUrl: subscription.authorizationUrl } });
    },
    cancelRejected: async () => {
      const canceled = await prisma.ownerBillingContract.updateMany({
        where: { id: contract.id, accountId: contract.accountId, provider: 'MERCADOPAGO', status: 'PENDING', providerSubscriptionId: null, checkoutUrl: null, payments: { none: {} }, periods: { none: {} } },
        data: { status: 'CANCELED' },
      });
      return canceled.count === 1;
    },
    log: (message, details) => console.warn(message, details),
  });
  return { checkoutUrl: provider.authorizationUrl, status: 'PENDING' as const };
}
