import { AppError } from '../../lib/AppError.js';
import { BillingProviderRejected } from './providers/mercadoPagoClient.js';

interface PendingSubscription {
  externalId: string;
  authorizationUrl: string;
}

export function reusableCheckoutUrl(contract: { status: string; checkoutUrl: string | null; payerEmail: string | null }, payerEmail: string): string {
  if (contract.status === 'PENDING' && contract.checkoutUrl) {
    if (contract.payerEmail?.trim().toLowerCase() === payerEmail.trim().toLowerCase()) return contract.checkoutUrl;
    throw new AppError(409, 'BILLING_CHECKOUT_PENDING', 'Ya hay una solicitud de pago pendiente con otro email. Retomá esa solicitud o revisala antes de cambiar la cuenta compradora.');
  }
  throw new AppError(409, 'BILLING_CHECKOUT_PENDING', 'Ya existe una suscripción en curso. Esperá la conciliación antes de volver a intentar.');
}

interface CheckoutAttemptDependencies {
  create: () => Promise<PendingSubscription>;
  save: (subscription: PendingSubscription) => Promise<void>;
  cancelRejected: () => Promise<boolean>;
  log: (message: string, details: Record<string, unknown>) => void;
}

function pendingCheckout(): AppError {
  return new AppError(503, 'BILLING_CHECKOUT_PENDING', 'No se pudo completar el checkout. La solicitud quedó pendiente de conciliación; no se inició un segundo intento.');
}

export async function completeCheckoutAttempt(contractId: number, dependencies: CheckoutAttemptDependencies): Promise<PendingSubscription> {
  let subscription: PendingSubscription;
  try {
    subscription = await dependencies.create();
  } catch (err) {
    if (err instanceof BillingProviderRejected) {
      let canceled = false;
      try { canceled = await dependencies.cancelRejected(); } catch {}
      dependencies.log('[billing] Checkout rechazado por el proveedor', {
        contractId, phase: 'PROVEEDOR', outcomeUnknown: false, providerHttpStatus: err.status, providerReason: err.reason, intentCanceled: canceled,
      });
      if (!canceled) throw new AppError(503, 'BILLING_CHECKOUT_PENDING', 'Mercado Pago rechazó la solicitud, pero no se pudo cerrar el intento local. Es necesario revisarlo antes de reintentar.');
      throw new AppError(502, 'BILLING_CHECKOUT_REJECTED', err.message);
    }
    dependencies.log('[billing] Checkout pendiente de conciliación', { contractId, phase: 'PROVEEDOR', outcomeUnknown: true, providerHttpStatus: null });
    throw pendingCheckout();
  }
  try {
    await dependencies.save(subscription);
  } catch {
    dependencies.log('[billing] Checkout pendiente de conciliación', { contractId, phase: 'PERSISTENCIA', outcomeUnknown: true, providerHttpStatus: null });
    throw pendingCheckout();
  }
  return subscription;
}
