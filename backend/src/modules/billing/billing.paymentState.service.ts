import { prisma } from '../../config/prisma.js';
import { billingPaymentState, type BillingPaymentState } from './billing.paymentState.js';

export async function getBillingPaymentState(accountId: number, now: Date): Promise<BillingPaymentState> {
  const [contract, period] = await Promise.all([
    prisma.ownerBillingContract.findFirst({
      where: { accountId, provider: 'MERCADOPAGO' },
      orderBy: { id: 'desc' },
      select: { status: true, providerSubscriptionId: true, checkoutUrl: true, createdAt: true },
    }),
    prisma.ownerBillingPeriod.findFirst({
      where: { contract: { accountId }, startsAt: { lte: now }, endsAt: { gt: now }, payment: { is: { status: 'APPROVED' } } },
      orderBy: { endsAt: 'desc' },
      select: { contractId: true, startsAt: true, endsAt: true, amount: true, currency: true, payment: { select: { contractId: true, amount: true, currency: true, paidAt: true, status: true } } },
    }),
  ]);
  return billingPaymentState(contract, period, now);
}
