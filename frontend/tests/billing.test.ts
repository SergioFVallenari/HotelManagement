import assert from 'node:assert/strict';
import { test } from 'node:test';
import { billingPaymentMessage, type BillingPaymentState } from '../src/lib/billing.ts';

const now = Date.parse('2026-12-04T14:30:00Z');
const payment: BillingPaymentState = { status: 'PENDING', startedAt: '2026-12-04T14:25:00Z', checkoutUrl: null };

test('un checkout pendiente explica la espera sin afirmar que el pago fue aprobado', () => {
  const message = billingPaymentMessage(payment, now)!;
  assert.match(message, /esperando la confirmación/);
  assert.match(message, /Si ya completaste el pago/);
  assert.doesNotMatch(message, /pago fue confirmado/);
});

test('una demora mayor a diez minutos se explica sin sugerir un nuevo pago', () => {
  const message = billingPaymentMessage({ ...payment, startedAt: '2026-12-04T14:20:00Z' }, now)!;
  assert.match(message, /más de lo habitual/);
  assert.match(message, /antes de volver a pagar/);
  assert.match(billingPaymentMessage({ ...payment, startedAt: 'invalida' }, now)!, /esperando la confirmación/);
});

test('separa la revisión, el pago confirmado y la ausencia de solicitudes', () => {
  assert.match(billingPaymentMessage({ ...payment, status: 'REVIEW' }, now)!, /necesita revisión/);
  assert.match(billingPaymentMessage({ ...payment, status: 'CONFIRMED' }, now)!, /pago fue confirmado/);
  assert.match(billingPaymentMessage({ ...payment, status: 'CONFIRMED' }, now)!, /acceso de prueba/);
  assert.equal(billingPaymentMessage({ ...payment, status: 'NONE' }, now), null);
  assert.equal(billingPaymentMessage(undefined, now), null);
});
