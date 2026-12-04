import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLAN_LIMITS, limitForSubscription, wouldExceedLimit } from '../src/modules/billing/billing.limits.js';

test('LAIXIA comparte cupos con la prueba y Multihotel conserva sus cupos futuros', () => {
  assert.deepEqual(PLAN_LIMITS.LAIXIA, { MAX_HOTELS: 1, MAX_ROOMS: 5, MAX_USERS: 3 });
  assert.deepEqual(PLAN_LIMITS.LAIXIA_MULTIHOTEL, { MAX_HOTELS: 3, MAX_ROOMS: 10, MAX_USERS: 5 });
  assert.equal(limitForSubscription('LAIXIA', 'MAX_ROOMS'), 5);
  assert.equal(limitForSubscription('LAIXIA_MULTIHOTEL', 'MAX_USERS'), 5);
});

test('el límite solo impide nuevas activaciones desde el cupo alcanzado', () => {
  assert.equal(wouldExceedLimit(4, 5, true), false);
  assert.equal(wouldExceedLimit(5, 5, true), true);
  assert.equal(wouldExceedLimit(6, 5, false), false);
});
