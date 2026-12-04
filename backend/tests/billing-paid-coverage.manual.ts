import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

async function main(): Promise<void> {
  const url = new URL(process.env.DIRECT_URL!);
  if (url.username !== 'postgres.sowbuvdeampxsbpgtgvo') throw new Error('Destino de testing inválido');
  const client = new pg.Client({ connectionString: process.env.DIRECT_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    await client.query('BEGIN');
    const tag = randomUUID();
    const ownerType = await client.query<{ id: number }>(`SELECT id FROM public."UserType" WHERE role = 'OWNER'`);
    assert.equal(ownerType.rowCount, 1);
    const user = await client.query<{ id: number }>(`INSERT INTO public."User" (email, "updatedAt") VALUES ($1, now()) RETURNING id`, [`paid-coverage-${tag}@example.test`]);
    const ownerId = user.rows[0]!.id;
    const account = await client.query<{ id: number }>(`INSERT INTO public."OwnerBillingAccount" ("ownerId", status, "trialStartedAt", "trialEndsAt") VALUES ($1, 'TRIALING', now() - interval '15 days', now() - interval '1 day') RETURNING id`, [ownerId]);
    const accountId = account.rows[0]!.id;
    const first = await client.query<{ id: number }>(`INSERT INTO public."Company" (name, "createdById", "updatedAt") VALUES ($1, $2, now()) RETURNING id`, [`paid-coverage-${tag}-1`, ownerId]);
    const firstId = first.rows[0]!.id;
    await client.query(`INSERT INTO public."UserCompany" ("userId", "companyId", username, "typeId", "isActive", "updatedAt") VALUES ($1, $2, $3, $4, true, now())`, [ownerId, firstId, `paid-${tag}`, ownerType.rows[0]!.id]);
    const initial = await client.query<{ covered: boolean }>(`SELECT covered FROM public."OwnerBillingCoverage" WHERE "companyId" = $1`, [firstId]);
    assert.equal(initial.rows[0]!.covered, true);
    const contract = await client.query<{ id: number }>(`INSERT INTO public."OwnerBillingContract" ("accountId", provider, "requestKey", amount, currency, "updatedAt") VALUES ($1, 'MERCADOPAGO', $2, 150, 'ARS', now()) RETURNING id`, [accountId, tag]);
    const contractId = contract.rows[0]!.id;
    const payment = await client.query<{ id: number }>(`INSERT INTO public."OwnerBillingPayment" ("contractId", provider, "providerPaymentId", status, amount, currency, "paidAt", "updatedAt") VALUES ($1, 'MERCADOPAGO', $2, 'APPROVED', 150, 'ARS', now(), now()) RETURNING id`, [contractId, tag]);
    await client.query(`INSERT INTO public."OwnerBillingPeriod" ("contractId", "startsAt", "endsAt", amount, currency, "paymentId") VALUES ($1, now() - interval '1 hour', now() + interval '1 day', 150, 'ARS', $2)`, [contractId, payment.rows[0]!.id]);
    const second = await client.query<{ id: number }>(`INSERT INTO public."Company" (name, "createdById", "updatedAt") VALUES ($1, $2, now()) RETURNING id`, [`paid-coverage-${tag}-2`, ownerId]);
    const secondId = second.rows[0]!.id;
    await client.query(`INSERT INTO public."UserCompany" ("userId", "companyId", username, "typeId", "isActive", "updatedAt") VALUES ($1, $2, $3, $4, true, now())`, [ownerId, secondId, `paid-${tag}`, ownerType.rows[0]!.id]);
    const coverage = await client.query<{ companyId: number; covered: boolean }>(`SELECT "companyId", covered FROM public."OwnerBillingCoverage" WHERE "accountId" = $1 ORDER BY "companyId"`, [accountId]);
    assert.deepEqual(coverage.rows, [{ companyId: firstId, covered: true }, { companyId: secondId, covered: false }]);
    console.log('El hotel nuevo queda fuera de la cobertura paga.');
  } finally {
    await client.query('ROLLBACK');
    await client.end();
  }
}

main().catch((error: unknown) => { console.error('[billing] Falló la prueba de cobertura paga', error); process.exitCode = 1; });
