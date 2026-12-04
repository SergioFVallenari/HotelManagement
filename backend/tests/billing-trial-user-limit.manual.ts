import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

async function main(): Promise<void> {
  const direct = new URL(process.env.DIRECT_URL!);
  if (direct.username !== 'postgres.sowbuvdeampxsbpgtgvo') throw new Error('Destino de testing inválido');
  const client = new pg.Client({ connectionString: process.env.DIRECT_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    await client.query('BEGIN');
    const control = await client.query<{ userLimitEnabled: boolean }>(`SELECT "userLimitEnabled" FROM public."BillingLimitControl" WHERE id = 1`);
    assert.equal(control.rows[0]?.userLimitEnabled, true);
    const roles = await client.query<{ id: number; role: string }>(`SELECT id, role FROM public."UserType" WHERE role IN ('OWNER', 'RECEPCIONISTA')`);
    const ownerType = roles.rows.find((row) => row.role === 'OWNER');
    const employeeType = roles.rows.find((row) => row.role === 'RECEPCIONISTA');
    assert.ok(ownerType && employeeType);
    const tag = randomUUID();
    const users: number[] = [];
    for (let n = 0; n < 4; n++) {
      const user = await client.query<{ id: number }>(`INSERT INTO public."User" (email, "updatedAt") VALUES ($1, now()) RETURNING id`, [`trial-limit-${tag}-${n}@example.test`]);
      users.push(user.rows[0]!.id);
    }
    const hotel = await client.query<{ id: number }>(`INSERT INTO public."Company" (name, "createdById", "updatedAt") VALUES ($1, $2, now()) RETURNING id`, [`trial-limit-${tag}`, users[0]]);
    for (let n = 0; n < 3; n++) {
      await client.query(`INSERT INTO public."UserCompany" ("userId", "companyId", username, "typeId", "isActive", "updatedAt") VALUES ($1, $2, $3, $4, true, now())`, [users[n], hotel.rows[0]!.id, `trial-${tag}-${n}`, n === 0 ? ownerType.id : employeeType.id]);
    }
    await client.query('SAVEPOINT fourth_user');
    await assert.rejects(client.query(`INSERT INTO public."UserCompany" ("userId", "companyId", username, "typeId", "isActive", "updatedAt") VALUES ($1, $2, $3, $4, true, now())`, [users[3], hotel.rows[0]!.id, `trial-${tag}-3`, employeeType.id]), /USER_LIMIT_REACHED/);
    await client.query('ROLLBACK TO SAVEPOINT fourth_user');
    await client.query(`INSERT INTO public."UserCompany" ("userId", "companyId", username, "typeId", "isActive", "updatedAt") VALUES ($1, $2, $3, $4, false, now())`, [users[3], hotel.rows[0]!.id, `trial-${tag}-3`, employeeType.id]);
    await client.query('SAVEPOINT reactivation');
    await assert.rejects(client.query(`UPDATE public."UserCompany" SET "isActive" = true WHERE "userId" = $1 AND "companyId" = $2`, [users[3], hotel.rows[0]!.id]), /USER_LIMIT_REACHED/);
    console.log('El cuarto usuario activo y su reactivación quedan bloqueados.');
  } finally {
    await client.query('ROLLBACK');
    await client.end();
  }
}

main().catch((error: unknown) => { console.error('[billing] Falló la prueba del límite de usuarios', error); process.exitCode = 1; });
