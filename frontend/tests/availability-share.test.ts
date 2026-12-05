import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAvailabilityMessage } from '../src/lib/availabilityShare.ts';
import type { PublicAvailability } from '../src/api/types.ts';
import { serviceQuantity } from '../src/lib/pricing.ts';
import { serviceRateLabel } from '../src/lib/services.ts';
import { selectAvailabilityOption } from '../src/lib/availabilitySelection.ts';

function quote(): Pick<PublicAvailability, 'hotel' | 'stay' | 'combination' | 'services'> {
  return {
    services: [],
    hotel: { name: 'Posada El Nómada', whatsapp: null, phone: null },
    stay: { checkIn: '2026-11-01', checkOut: '2026-11-04', nights: 3, persons: 5, includesExtraBeds: true },
    combination: {
      roomCount: 1, persons: 5, total: 330000, roomTotal: 300000, extraBeds: 1, extraBedsTotal: 30000,
      extraBedService: { name: 'CAMA EXTRA', price: 10000, chargeType: 'PER_DAY' },
      rooms: [{ roomType: 'Dormi', capacity: 4, persons: 5, extraBeds: 1, roomTotal: 300000, extraBedsTotal: 30000, total: 330000 }],
    },
  };
}

test('el mensaje de WhatsApp solo incluye fechas y cantidad de personas', () => {
  const result = quote();
  result.stay.roomType = 'Dormi';
  result.stay.room = { id: 8, number: '108', name: 'Vista al jardín', capacity: 4, maxExtraBeds: 1 };
  result.services = [{ serviceId: 2, name: 'Desayuno', chargeType: 'PER_PERSON', quantity: 15, unitPrice: 10, lineTotal: 150 }];
  assert.equal(buildAvailabilityMessage(result), '¡Hola! Quisiera reservar del 01/11/2026 al 04/11/2026 para 5 personas.');
});

test('el mensaje usa singular para una persona', () => {
  const result = quote();
  result.stay = { ...result.stay, persons: 1, checkOut: '2026-11-02', nights: 1 };
  assert.equal(buildAvailabilityMessage(result), '¡Hola! Quisiera reservar del 01/11/2026 al 02/11/2026 para 1 persona.');
});

test('el mensaje no agrega detalles aunque no haya una combinación disponible', () => {
  const result = quote();
  result.combination = null;
  assert.equal(buildAvailabilityMessage(result), '¡Hola! Quisiera reservar del 01/11/2026 al 04/11/2026 para 5 personas.');
});

test('la estimación interna usa frecuencia por habitación y excluye el check-out', () => {
  assert.equal(serviceQuantity('PER_ROOM_INTERVAL', { persons: 4, extraBeds: 0, nights: 10, roomCount: 2 }, 999, false, 3), 6);
  assert.equal(serviceQuantity('PER_ROOM_INTERVAL', { persons: 4, extraBeds: 0, nights: 6, roomCount: 2 }, undefined, false, 3), 2);
  assert.equal(serviceQuantity('PER_ROOM_INTERVAL', { persons: 4, extraBeds: 0, nights: 3, roomCount: 2 }, undefined, false, 3), 0);
  assert.equal(serviceQuantity('PER_ROOM_INTERVAL', { persons: 4, extraBeds: 0, nights: 10, roomCount: 0 }, undefined, false, 3), 0);
  assert.equal(serviceQuantity('PER_PERSON', { persons: 5, extraBeds: 1, nights: 3 }, 5), 15);
  assert.ok(serviceRateLabel({ chargeType: 'PER_ROOM_INTERVAL', intervalDays: 3, price: 5000 }).includes('por habitación e intervención · cada 3 días'));
});

test('elegir una suite desde cualquier tipo cambia la cotización y conserva las alternativas', () => {
  const original = quote();
  const dormi = original.combination!;
  const suite = { ...dormi, total: 450000, roomTotal: 450000, extraBeds: 0, extraBedsTotal: 0, extraBedService: null, rooms: [{ ...dormi.rooms[0], roomType: 'Suite Superior', capacity: 5, extraBeds: 0, roomTotal: 450000, extraBedsTotal: 0, total: 450000 }] };
  const result: PublicAvailability = {
    ...original, availableRoomCount: 2, availableRoomCapacity: 5, servicesTotal: 0,
    options: [
      { roomType: 'Dormi', available: 1, capacity: 4, fromPrice: 100000, roomCount: 1, total: dormi.total, roomTotal: dormi.roomTotal, services: [], servicesTotal: 0, combination: dormi },
      { roomType: 'Suite Superior', available: 1, capacity: 5, fromPrice: 150000, roomCount: 1, total: suite.total, roomTotal: suite.roomTotal, services: [], servicesTotal: 0, combination: suite },
    ],
  };
  const selected = selectAvailabilityOption(result, 'Suite Superior');
  assert.equal(selected.stay.roomType, 'Suite Superior');
  assert.equal(selected.combination?.total, 450000);
  assert.equal(selected.combination?.extraBeds, 0);
  assert.equal(buildAvailabilityMessage(selected), buildAvailabilityMessage(result));
  assert.equal(selected.options.length, 2);
  assert.equal(result.combination?.total, 330000);
  assert.equal(selectAvailabilityOption(selected, 'Dormi').combination?.total, 330000);
  assert.throws(() => selectAvailabilityOption(result, 'Inexistente'), /no está disponible/);
});

test('al elegir otra distribución se usan sus cantidades de limpieza y su total completo', () => {
  const original = quote();
  const room = original.combination!.rooms[0];
  const combination = { ...original.combination!, roomCount: 2, total: 330000, extraBeds: 0, extraBedsTotal: 0, extraBedService: null, rooms: [
    { ...room, persons: 2, extraBeds: 0, roomTotal: 150000, extraBedsTotal: 0, total: 150000 },
    { ...room, persons: 3, extraBeds: 0, roomTotal: 150000, extraBedsTotal: 0, total: 150000 },
  ] };
  const services: PublicAvailability['services'] = [{ serviceId: 4, name: 'Limpieza', chargeType: 'PER_ROOM_INTERVAL', intervalDays: 1, quantity: 4, unitPrice: 7500, lineTotal: 30000 }];
  const result: PublicAvailability = { ...original, availableRoomCount: 3, availableRoomCapacity: 4, servicesTotal: 0, options: [
    { roomType: 'Dormi', available: 2, capacity: 4, fromPrice: 50000, roomCount: 2, total: 330000, roomTotal: 300000, combination, services, servicesTotal: 30000 },
  ] };
  const selected = selectAvailabilityOption(result, 'Dormi');
  assert.deepEqual(selected.services, services);
  assert.equal(selected.servicesTotal, 30000);
  assert.equal(selected.combination?.total, 330000);
  assert.equal(buildAvailabilityMessage(selected), '¡Hola! Quisiera reservar del 01/11/2026 al 04/11/2026 para 5 personas.');
});
