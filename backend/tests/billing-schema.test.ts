import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkoutSchema, updateCoverageSchema } from '../src/modules/billing/billing.schema.js';

test('el checkout no pide datos y no permite elegir el titular ni el precio desde el cliente', () => {
  assert.deepEqual(checkoutSchema.parse({}), {});
  for (const body of [{ payerEmail: 'buyer@example.test' }, { ownerId: 2 }, { amount: 1 }, { companyId: 2 }]) {
    assert.equal(checkoutSchema.safeParse(body).success, false);
  }
});

test('la selección admite solo un hotel', () => {
  assert.equal(updateCoverageSchema.safeParse({ companyIds: [1] }).success, true);
  for (const companyIds of [[1, 2], [1, 1], [0], [-1]]) {
    assert.equal(updateCoverageSchema.safeParse({ companyIds }).success, false);
  }
  assert.equal(updateCoverageSchema.safeParse({ companyIds: [1], ownerId: 2 }).success, false);
});
