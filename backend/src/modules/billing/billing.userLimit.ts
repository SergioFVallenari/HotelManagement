import { prisma } from '../../config/prisma.js';
import { unscoped } from '../../lib/tenant.js';
import { AppError } from '../../lib/AppError.js';
import { limitForSubscription, wouldExceedLimit } from './billing.limits.js';

export async function preflightUserLimit(companyId: number): Promise<void> {
  const [coverage, active] = await unscoped(() => Promise.all([
    prisma.ownerBillingCoverage.findUnique({ where: { companyId }, select: { account: { select: { status: true } } } }),
    prisma.userCompany.count({ where: { companyId, isActive: true } }),
  ]));
  if (!coverage) throw new AppError(503, 'BILLING_INCOMPLETE', 'No se pudo verificar la suscripción del alojamiento');
  const maximum = limitForSubscription('LAIXIA', 'MAX_USERS');
  if (coverage.account.status !== 'GRANDFATHERED' && wouldExceedLimit(active, maximum, true)) {
    throw new AppError(409, 'USER_LIMIT_REACHED', `Tu alojamiento alcanzó el límite de ${maximum} usuarios activos.`);
  }
}
