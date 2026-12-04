import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../config/prisma.js';
import { AppError, forbidden } from '../lib/AppError.js';
import { unscoped } from '../lib/tenant.js';
import { limitForSubscription, wouldExceedLimit } from '../modules/billing/billing.limits.js';
import { resolveOwnerBillingStatus } from '../modules/billing/billing.effective.js';
import { preflightUserLimit } from '../modules/billing/billing.userLimit.js';

async function checkRoomLimit(req: Request): Promise<void> {
  if (req.body?.isActive === false || req.body?.isActive !== true && req.method !== 'POST') return;
  const companyId = req.user!.companyId;
  if (req.method !== 'POST') {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return;
    const room = await prisma.room.findUnique({ where: { id }, select: { isActive: true } });
    if (!room || room.isActive) return;
  }
  const coverage = await prisma.ownerBillingCoverage.findUnique({
    where: { companyId },
    select: { account: { select: { id: true, status: true, trialEndsAt: true } } },
  });
  if (!coverage) throw new AppError(503, 'BILLING_INCOMPLETE', 'No se pudo verificar la suscripción del alojamiento');
  const { status } = await resolveOwnerBillingStatus(coverage.account, new Date());
  if (status === 'GRANDFATHERED') return;
  const maximum = limitForSubscription('LAIXIA', 'MAX_ROOMS');
  const active = await prisma.room.count({ where: { companyId, isActive: true } });
  if (wouldExceedLimit(active, maximum, true)) {
    throw new AppError(409, 'ROOM_LIMIT_REACHED', `Tu alojamiento alcanzó el límite de ${maximum} habitaciones activas.`);
  }
}

async function checkUserLimit(req: Request): Promise<void> {
  if (req.body?.isActive === false) return;
  let companyId = req.user!.companyId;
  if (req.user!.role === 'OWNER') {
    const id = req.body?.companyId;
    if (!Number.isSafeInteger(id) || id <= 0) return;
    const company = await unscoped(() => prisma.company.findUnique({ where: { id }, select: { createdById: true } }));
    if (!company || company.createdById !== req.user!.id) throw forbidden('Solo podés crear usuarios en tus hoteles');
    companyId = id;
  }
  await preflightUserLimit(companyId);
}

export function roomSubscriptionLimitGuard(req: Request, _res: Response, next: NextFunction): void {
  void checkRoomLimit(req).then(() => next(), next);
}

export function userSubscriptionLimitGuard(req: Request, _res: Response, next: NextFunction): void {
  void checkUserLimit(req).then(() => next(), next);
}
