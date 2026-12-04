import { test } from 'node:test';
import assert from 'node:assert/strict';
import { completeCheckoutAttempt } from '../src/modules/billing/billing.checkoutAttempt.js';
import { AppError } from '../src/lib/AppError.js';
import { BillingProviderOutcomeUnknown, BillingProviderRejected } from '../src/modules/billing/providers/mercadoPagoClient.js';

const subscription = { externalId: 'sub-123', authorizationUrl: 'https://www.mercadopago.com.ar/subscriptions/checkout?id=sub-123' };

test('un rechazo definitivo cierra solo el intento local y devuelve el motivo sin repetir la solicitud', async () => {
  const steps: string[] = [];
  const logs: unknown[] = [];
  await assert.rejects(completeCheckoutAttempt(42, {
    create: async () => { steps.push('create'); throw new BillingProviderRejected(400, 'PAYER_EMAIL'); },
    cancelRejected: async () => { steps.push('cancel'); return true; },
    save: async () => { steps.push('save'); },
    log: (message, details) => { logs.push({ message, details }); },
  }), (err: unknown) => err instanceof AppError && err.statusCode === 502 && err.code === 'BILLING_CHECKOUT_REJECTED' && err.message.includes('email'));
  assert.deepEqual(steps, ['create', 'cancel']);
  assert.deepEqual((logs[0] as { details: unknown }).details, { contractId: 42, phase: 'PROVEEDOR', outcomeUnknown: false, providerHttpStatus: 400, providerReason: 'PAYER_EMAIL', intentCanceled: true });
});

test('si no se puede cerrar el intento rechazado no permite informar que quedó liberado', async () => {
  for (const cancelRejected of [async () => false, async () => { throw new Error('fallo de base'); }]) {
    await assert.rejects(completeCheckoutAttempt(42, {
      create: async () => { throw new BillingProviderRejected(400); },
      cancelRejected,
      save: async () => { assert.fail('No debe guardar un checkout rechazado'); },
      log: () => {},
    }), (err: unknown) => err instanceof AppError && err.statusCode === 503 && err.code === 'BILLING_CHECKOUT_PENDING');
  }
});

test('un timeout o error inesperado conserva el intento pendiente y no lo cancela ni reintenta', async () => {
  for (const error of [new BillingProviderOutcomeUnknown(), new Error('fallo inesperado')]) {
    let calls = 0;
    await assert.rejects(completeCheckoutAttempt(42, {
      create: async () => { calls++; throw error; },
      cancelRejected: async () => { assert.fail('No se puede cancelar un resultado incierto'); },
      save: async () => { assert.fail('No hay datos confirmados para guardar'); },
      log: () => {},
    }), (err: unknown) => err instanceof AppError && err.code === 'BILLING_CHECKOUT_PENDING');
    assert.equal(calls, 1);
  }
});

test('si Mercado Pago crea la suscripción pero falla el guardado se conserva para conciliación', async () => {
  let calls = 0;
  const logs: Record<string, unknown>[] = [];
  await assert.rejects(completeCheckoutAttempt(42, {
    create: async () => { calls++; return subscription; },
    save: async (value) => { assert.deepEqual(value, subscription); throw new Error('fallo de base'); },
    cancelRejected: async () => { assert.fail('No se puede cancelar una creación confirmada'); },
    log: (_message, details) => { logs.push(details); },
  }), (err: unknown) => err instanceof AppError && err.code === 'BILLING_CHECKOUT_PENDING');
  assert.equal(calls, 1);
  assert.equal(logs[0].phase, 'PERSISTENCIA');
});

test('solo devuelve el checkout después de guardar la respuesta confirmada', async () => {
  const steps: string[] = [];
  assert.deepEqual(await completeCheckoutAttempt(42, {
    create: async () => { steps.push('create'); return subscription; },
    save: async (value) => { steps.push('save'); assert.deepEqual(value, subscription); },
    cancelRejected: async () => { assert.fail('No debe cancelar un checkout válido'); },
    log: () => { assert.fail('No debe registrar un error'); },
  }), subscription);
  assert.deepEqual(steps, ['create', 'save']);
});
