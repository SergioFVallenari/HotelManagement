export type CheckoutRejectionReason = 'CREDENTIALS' | 'PAYER_EMAIL' | 'SAME_ACCOUNT' | 'MIXED_ACCOUNTS' | 'RETURN_URL' | 'AMOUNT' | 'CURRENCY' | 'REQUEST';

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function checkoutRejectionReason(status: number, payload: unknown): CheckoutRejectionReason {
  const body = record(payload);
  const causes = Array.isArray(body?.cause) ? body.cause : [];
  const messages = [body?.message, body?.error, ...causes.flatMap((cause) => {
    const item = record(cause);
    return [item?.code, item?.description, item?.message];
  })].filter((value): value is string => typeof value === 'string').join(' ').toLowerCase();
  if (status === 401 || status === 403) return 'CREDENTIALS';
  if (/payer.*collector.*(?:real.*test|test.*real)|(?:real.*test|test.*real).*users/.test(messages)) return 'MIXED_ACCOUNTS';
  if (/(?:payer.*collector|collector.*payer).*(?:same|equal)|cannot pay yourself/.test(messages)) return 'SAME_ACCOUNT';
  if (/payer_email|payer email|payer.*email|email.*payer/.test(messages)) return 'PAYER_EMAIL';
  if (/back_url|back url|return.*url/.test(messages)) return 'RETURN_URL';
  if (/transaction_amount|transaction amount|amount/.test(messages)) return 'AMOUNT';
  if (/currency/.test(messages)) return 'CURRENCY';
  if (/access.?token|unauthorized|invalid.?token/.test(messages)) return 'CREDENTIALS';
  return 'REQUEST';
}

export function checkoutRejectionMessage(status: number, reason: CheckoutRejectionReason): string {
  const messages: Record<CheckoutRejectionReason, string> = {
    CREDENTIALS: 'Mercado Pago rechazó la credencial de suscripciones o sus permisos. Revisá BILLING_MP_TEST_ACCESS_TOKEN en el backend.',
    PAYER_EMAIL: 'Mercado Pago rechazó el email registrado del titular. Verificá que sea válido para el comprador de prueba usado en esta integración.',
    SAME_ACCOUNT: 'Mercado Pago no permite que el comprador y el vendedor sean la misma cuenta. Usá una cuenta compradora de prueba distinta.',
    MIXED_ACCOUNTS: 'Mercado Pago no permite combinar cuentas reales y de prueba en esta suscripción. Revisá las cuentas compradora y vendedora de testing.',
    RETURN_URL: 'Mercado Pago rechazó la URL de retorno. Revisá FRONTEND_URL y su acceso público por HTTPS.',
    AMOUNT: 'Mercado Pago rechazó el importe de la suscripción. Revisá BILLING_MP_TEST_MONTHLY_PRICE y los límites del proveedor.',
    CURRENCY: 'Mercado Pago rechazó la moneda de la suscripción. Verificá que la cuenta vendedora admita cobros en ARS.',
    REQUEST: `Mercado Pago rechazó la solicitud de suscripción (HTTP ${status}). Revisá la configuración del checkout.`,
  };
  return messages[reason];
}
