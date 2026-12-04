import type { Request, Response } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../config/prisma.js';
import { AppError, badRequest } from '../../lib/AppError.js';
import { getBookingCapacity } from '../booking/booking.capacity.js';

const SETTINGS_SELECT = {
  id: true,
  name: true,
  whatsapp: true,
  phone: true,
  bookingDepositPercent: true,
  bookingSlug: true,
  configPage: true,
} as const;

export async function getCurrentCompany(req: Request, res: Response): Promise<void> {
  const company = await prisma.company.findUnique({
    where: { id: req.user!.companyId },
    select: SETTINGS_SELECT,
  });
  if (!company) throw new AppError(404, 'NOT_FOUND', 'El hotel no existe');
  res.json({ data: { ...company, ...await getBookingCapacity(company.id, company.configPage) } });
}

export async function updateCompanySettings(req: Request, res: Response): Promise<void> {
  const input = updateCompanySettingsSchema.parse(req.body) as UpdateCompanySettingsInput;
  if (input.configPage?.publicServiceIds?.length) {
    const ids = input.configPage.publicServiceIds;
    const count = await prisma.service.count({ where: { id: { in: ids }, companyId: req.user!.companyId, isActive: true, isExtraBed: false } });
    if (count !== ids.length) throw badRequest('Elegí servicios activos de este alojamiento que no sean camas extra');
  }
  if (input.configPage?.publicExtraBeds?.enabled) {
    const service = await prisma.service.findFirst({ where: { id: input.configPage.publicExtraBeds.serviceId!, companyId: req.user!.companyId, isActive: true, isExtraBed: true }, select: { id: true } });
    if (!service) throw badRequest('Elegí un servicio de cama extra activo de este alojamiento');
  }
  if (input.configPage?.maxAvailabilityPersons != null) {
    const capacity = await getBookingCapacity(req.user!.companyId, input.configPage);
    const limit = capacity.publicExtraBedsEnabled ? capacity.hotelCapacityWithExtraBeds : capacity.hotelCapacity;
    if (input.configPage.maxAvailabilityPersons > limit) {
      throw badRequest(`El máximo de personas no puede superar la capacidad del hotel (${limit}).`);
    }
  }
  const company = await prisma.company.update({
    where: { id: req.user!.companyId },
    data: {
      ...(input.whatsapp !== undefined ? { whatsapp: input.whatsapp?.trim() || null } : {}),
      ...(input.phone !== undefined ? { phone: input.phone?.trim() || null } : {}),
      ...(input.bookingDepositPercent !== undefined
        ? { bookingDepositPercent: input.bookingDepositPercent }
        : {}),
      ...(input.bookingSlug !== undefined ? { bookingSlug: input.bookingSlug?.trim() || null } : {}),
      ...(input.configPage !== undefined ? { configPage: input.configPage as Prisma.InputJsonValue } : {}),
    },
    select: SETTINGS_SELECT,
  });
  res.json({ data: { ...company, ...await getBookingCapacity(company.id, company.configPage) } });
}
import type { UpdateCompanySettingsInput } from './companies.schema.js';
import { updateCompanySettingsSchema } from './companies.schema.js';

export async function listCompanies(_req: Request, res: Response): Promise<void> {
  const companies = await prisma.company.findMany({
    orderBy: { name: 'asc' },
    select: { id: true, name: true },
  });
  res.json({ data: companies });
}

export async function listOwnedCompanies(req: Request, res: Response): Promise<void> {
  const companies = await prisma.company.findMany({
    where: { createdById: req.user!.id },
    orderBy: { name: 'asc' },
    select: { id: true, name: true },
  });
  res.json({ data: companies });
}

export async function createCompany(_req: Request, _res: Response): Promise<void> {
  throw new AppError(403, 'HOTEL_CREATION_DISABLED', 'La creación de hoteles adicionales no está disponible por ahora.');
}
