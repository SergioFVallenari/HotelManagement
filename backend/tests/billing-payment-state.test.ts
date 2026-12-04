import { test } from 'node:test';
import assert from 'node:assert/strict';
import { billingPaymentState } from '../src/modules/billing/billing.paymentState.js';

const now = new Date('2026-12-04T14:30:00Z');
const contract = { status: 'PENDING', providerSubscriptionId: 'sub-1', checkoutUrl: 'https://www.mercadopago.com.ar/subscriptions/checkout?id=sub-1', createdAt: new Date('2026-12-04T14:25:00Z') };
const period = {
  contractId: 1, startsAt: new Date('2026-12-04T14:28:00Z'), endsAt: new Date('2027-01-04T14:28:00Z'), amount: '150.00', currency: 'ARS',
  payment: { contractId: 1, amount: '150.00', currency: 'ARS', paidAt: new Date('2026-12-04T14:28:00Z'), status: 'APPROVED' },
};

test('un checkout creado o autorizado espera confirmación sin inventar un pago', () => {
  assert.deepEqual(billingPaymentState(contract, null, now), { status: 'PENDING', startedAt: contract.createdAt, checkoutUrl: contract.checkoutUrl });
  assert.deepEqual(billingPaymentState({ ...contract, status: 'AUTHORIZED' }, null, now), { status: 'PENDING', startedAt: contract.createdAt, checkoutUrl: null });
});

test('un intento incierto requiere revisión y no expone un enlace para volver a pagar', () => {
  assert.deepEqual(billingPaymentState({ ...contract, providerSubscriptionId: null, checkoutUrl: null }, null, now), { status: 'REVIEW', startedAt: contract.createdAt, checkoutUrl: null });
  assert.equal(billingPaymentState({ ...contract, checkoutUrl: null }, null, now).status, 'REVIEW');
});

test('solo confirma con un período vigente y evidencia coherente del pago aprobado', () => {
  assert.deepEqual(billingPaymentState(contract, period, now), { status: 'CONFIRMED', startedAt: period.payment.paidAt, checkoutUrl: null });
  for (const payment of [
    null,
    { ...period.payment, status: 'PENDING' },
    { ...period.payment, status: 'REJECTED' },
    { ...period.payment, status: 'REFUNDED' },
    { ...period.payment, contractId: 2 },
    { ...period.payment, amount: '100.00' },
    { ...period.payment, currency: 'USD' },
    { ...period.payment, paidAt: null },
  ]) {
    assert.notEqual(billingPaymentState(contract, { ...period, payment }, now).status, 'CONFIRMED');
  }
});

test('un período futuro o vencido no aparece como pago vigente confirmado', () => {
  assert.equal(billingPaymentState(contract, { ...period, startsAt: new Date(now.getTime() + 1) }, now).status, 'PENDING');
  assert.equal(billingPaymentState(contract, { ...period, endsAt: now }, now).status, 'PENDING');
});

test('sin contrato abierto no queda un mensaje de procesamiento permanente', () => {
  for (const item of [null, { ...contract, status: 'CANCELED' }, { ...contract, status: 'PAUSED' }]) {
    assert.deepEqual(billingPaymentState(item, null, now), { status: 'NONE', startedAt: null, checkoutUrl: null });
  }
  assert.equal(billingPaymentState({ ...contract, status: 'CANCELED' }, period, now).status, 'CONFIRMED');
});
