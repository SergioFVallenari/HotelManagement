import { z } from 'zod';
import { TRIAL_MAX_HOTELS } from './billing.coverage.js';

export const updateCoverageSchema = z.object({
  companyIds: z.array(z.number().int().positive()).max(TRIAL_MAX_HOTELS).refine((ids) => new Set(ids).size === ids.length, 'No repitas hoteles'),
}).strict();

export const checkoutSchema = z.object({
  payerEmail: z.string().trim().max(254).email('Ingresá un email de contacto válido para el pago'),
}).strict();
