import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconcilePendingCheckout } from '../src/modules/billing/providers/mercadoPagoReconciliation.js';

const candidate = {
  id: 'sub-123', status: 'pending', init_point: 'https://www.mercadopago.com.ar/subscriptions/checkout?id=123',
  external_reference: 'LAIXIA-CONTRACT-42', payer_email: 'owner@example.test',
  auto_recurring: { transaction_amount: 150, currency_id: 'ARS', frequency: 1, frequency_type: 'months' },
};
const input = { contractId: 42, expectedAmount: '150.00', candidates: [candidate], complete: true };

test('recupera una sola suscripción pendiente con referencia y condiciones idénticas', () => {
  assert.deepEqual(reconcilePendingCheckout(input), { result: 'RECOVERED', externalId: 'sub-123', checkoutUrl: candidate.init_point });
});

test('no autoriza un nuevo intento si la búsqueda es incompleta, vacía o duplicada', () => {
  assert.deepEqual(reconcilePendingCheckout({ ...input, complete: false }), { result: 'REVIEW', reason: 'INCOMPLETE' });
  assert.deepEqual(reconcilePendingCheckout({ ...input, candidates: [] }), { result: 'REVIEW', reason: 'NOT_FOUND' });
  assert.deepEqual(reconcilePendingCheckout({ ...input, candidates: [candidate, candidate] }), { result: 'REVIEW', reason: 'MULTIPLE' });
});

test('rechaza pagos, frecuencia o estado que no coinciden', () => {
  for (const changed of [
    { ...candidate, auto_recurring: { ...candidate.auto_recurring, transaction_amount: 151 } },
    { ...candidate, auto_recurring: { ...candidate.auto_recurring, currency_id: 'USD' } },
    { ...candidate, auto_recurring: { ...candidate.auto_recurring, frequency: 12 } },
    { ...candidate, status: 'authorized' },
  ]) assert.deepEqual(reconcilePendingCheckout({ ...input, candidates: [changed] }), { result: 'REVIEW', reason: 'MISMATCH' });
});

test('no recupera si falta la referencia de un candidato o el contrato no es válido', () => {
  assert.deepEqual(reconcilePendingCheckout({ ...input, candidates: [candidate, { id: 'otro' }] }), { result: 'REVIEW', reason: 'INCOMPLETE' });
  assert.deepEqual(reconcilePendingCheckout({ ...input, candidates: [candidate, null] }), { result: 'REVIEW', reason: 'INCOMPLETE' });
  assert.deepEqual(reconcilePendingCheckout({ ...input, contractId: 0 }), { result: 'REVIEW', reason: 'MISMATCH' });
});

test('vincula por referencia y condiciones aunque el email de Mercado Pago sea distinto o no venga', () => {
  for (const payer_email of ['otra-cuenta@example.test', undefined, '']) {
    assert.deepEqual(reconcilePendingCheckout({ ...input, candidates: [{ ...candidate, payer_email }] }), { result: 'RECOVERED', externalId: candidate.id, checkoutUrl: candidate.init_point });
  }
  assert.deepEqual(reconcilePendingCheckout({ ...input, candidates: [{ ...candidate, external_reference: 'LAIXIA-CONTRACT-43', payer_email: candidate.payer_email }] }), { result: 'REVIEW', reason: 'NOT_FOUND' });
});
