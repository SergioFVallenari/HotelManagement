import type { PublicAvailability } from '../api/types.ts';
import { dateShort } from './format.ts';

export function buildAvailabilityMessage({ stay }: Pick<PublicAvailability, 'stay'>): string {
  const checkIn = dateShort(stay.checkIn).replaceAll('-', '/');
  const checkOut = dateShort(stay.checkOut).replaceAll('-', '/');
  return `¡Hola! Quisiera reservar del ${checkIn} al ${checkOut} para ${stay.persons} ${stay.persons === 1 ? 'persona' : 'personas'}.`;
}
