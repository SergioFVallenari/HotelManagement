import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkoutSchema, updateCoverageSchema } from '../src/modules/billing/billing.schema.js';

test('el checkout pide el email de la cuenta compradora y no permite elegir propietario ni precio', () => {
  assert.deepEqual(checkoutSchema.parse({ payerEmail: ' comprador@example.test ' }), { payerEmail: 'comprador@example.test' });
  for (const body of [{}, { payerEmail: '' }, { payerEmail: 'invalido' }, { payerEmail: 'comprador@example.test', ownerId: 2 }, { payerEmail: 'comprador@example.test', amount: 1 }, { payerEmail: 'comprador@example.test', companyId: 2 }]) {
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
