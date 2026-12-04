import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testCheckoutAvailable, testCheckoutUnavailableReason } from '../src/modules/billing/billing.checkoutAvailability.js';

const config = { enabled: true, webhookEnabled: true, accessToken: 'prueba', webhookSecret: 'secreto', monthlyPrice: '150.00' };

test('el checkout requiere configuración completa y precio válido', () => {
  assert.equal(testCheckoutAvailable(config), true);
  for (const overrides of [{ enabled: false }, { webhookEnabled: false }, { accessToken: '' }, { webhookSecret: '' }, { monthlyPrice: '0' }, { monthlyPrice: '1e3' }, { monthlyPrice: '1.234' }]) {
    assert.equal(testCheckoutAvailable({ ...config, ...overrides }), false);
  }
});

test('informa qué configuración falta sin exponer valores de credenciales', () => {
  assert.equal(testCheckoutUnavailableReason(config, 'testing', 'https://testing.example.test'), null);
  for (const environment of ['development', 'production']) {
    assert.match(testCheckoutUnavailableReason(config, environment, 'https://testing.example.test')!, /APP_ENV=testing/);
  }
  for (const [overrides, variable] of [
    [{ enabled: false }, 'BILLING_MP_TEST_ENABLED'],
    [{ accessToken: ' ' }, 'BILLING_MP_TEST_ACCESS_TOKEN'],
    [{ monthlyPrice: '0' }, 'BILLING_MP_TEST_MONTHLY_PRICE'],
    [{ monthlyPrice: '1e3' }, 'BILLING_MP_TEST_MONTHLY_PRICE'],
    [{ webhookEnabled: false }, 'BILLING_MP_TEST_WEBHOOK_ENABLED'],
    [{ webhookSecret: ' ' }, 'BILLING_MP_TEST_WEBHOOK_SECRET'],
  ] as const) {
    const reason = testCheckoutUnavailableReason({ ...config, ...overrides }, 'testing', 'https://testing.example.test')!;
    assert.ok(reason.includes(variable));
    assert.ok(!reason.includes(config.webhookSecret));
  }
});

test('no ofrece checkout con retorno HTTP o credenciales dentro de la URL', () => {
  for (const frontendUrl of ['http://localhost:5173', 'http://testing.example.test', 'invalida', 'https://usuario:clave@testing.example.test']) {
    const reason = testCheckoutUnavailableReason(config, 'testing', frontendUrl)!;
    assert.match(reason, /FRONTEND_URL/);
    assert.ok(!reason.includes(frontendUrl));
  }
});
