type TestCheckoutConfig = { enabled: boolean; accessToken: string; monthlyPrice: string; webhookEnabled: boolean; webhookSecret: string };

export function testCheckoutAvailable(config: TestCheckoutConfig): boolean {
  const price = config.monthlyPrice.trim();
  return config.enabled && config.webhookEnabled && Boolean(config.accessToken.trim()) && Boolean(config.webhookSecret.trim()) && /^(0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(price) && Number(price) > 0;
}

export function testCheckoutUnavailableReason(config: TestCheckoutConfig, environment: string, frontendUrl: string): string | null {
  if (environment !== 'testing') return 'El checkout de suscripciones requiere APP_ENV=testing en el backend.';
  if (!config.enabled) return 'El checkout de suscripciones está deshabilitado en el backend. Falta activar BILLING_MP_TEST_ENABLED.';
  if (!config.accessToken.trim()) return 'Falta configurar la credencial de Mercado Pago para suscripciones en el backend (BILLING_MP_TEST_ACCESS_TOKEN).';
  const price = config.monthlyPrice.trim();
  if (!/^(0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(price) || Number(price) <= 0) return 'Falta configurar un precio de prueba válido en el backend (BILLING_MP_TEST_MONTHLY_PRICE).';
  if (!config.webhookEnabled || !config.webhookSecret.trim()) return 'Falta habilitar y configurar el webhook de suscripciones en el backend (BILLING_MP_TEST_WEBHOOK_ENABLED y BILLING_MP_TEST_WEBHOOK_SECRET).';
  try {
    const url = new URL(frontendUrl);
    if (url.protocol === 'https:' && !url.username && !url.password) return null;
  } catch {}
  return 'El checkout requiere una URL pública HTTPS de retorno en FRONTEND_URL. Para probar desde localhost, usá la web de testing o un túnel HTTPS.';
}
