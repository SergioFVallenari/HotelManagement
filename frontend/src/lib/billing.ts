export type BillingPaymentState = {
  status: 'NONE' | 'PENDING' | 'REVIEW' | 'CONFIRMED';
  startedAt: string | null;
  checkoutUrl: string | null;
};

export function billingPaymentMessage(payment: BillingPaymentState | undefined, now = Date.now()): string | null {
  if (payment?.status === 'PENDING') {
    const startedAt = payment.startedAt ? Date.parse(payment.startedAt) : NaN;
    return Number.isFinite(startedAt) && now - startedAt >= 10 * 60_000
      ? 'La confirmación de Mercado Pago está demorando más de lo habitual. Si ya pagaste, verificá el estado antes de volver a pagar. Tu solicitud sigue registrada.'
      : 'Estamos esperando la confirmación de Mercado Pago. Si ya completaste el pago, la verificación puede demorar unos minutos. El estado se actualizará automáticamente.';
  }
  if (payment?.status === 'REVIEW') return 'Tu solicitud necesita revisión antes de continuar. Todavía no hay una confirmación de pago; no se iniciará otra suscripción automáticamente.';
  if (payment?.status === 'CONFIRMED') return 'El pago fue confirmado. La activación del acceso de prueba está pendiente de habilitación en este entorno.';
  return null;
}
