import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useApi } from '../api/useApi';
import { dateTimeShort } from '../lib/format';
import { billingPaymentMessage, type BillingPaymentState } from '../lib/billing';
import { useBillingRefresh } from '../api/useBillingRefresh';

type Subscription = {
  status: 'TRIALING' | 'EXPIRED' | 'GRANDFATHERED' | 'ACTIVE';
  daysRemaining: number | null;
  trialEndsAt: string | null;
  covered: boolean;
  needsHotelSelection: boolean;
  currentPeriodEnd: string | null;
  paymentState?: BillingPaymentState;
};

export function SubscriptionBanner({ companyId }: { companyId: number }) {
  const { data, refresh } = useApi<{ data: Subscription }>('/billing/subscription', { pollMs: 300_000 });
  const location = useLocation();
  const subscription = data?.data;
  useBillingRefresh(subscription?.status === 'EXPIRED' ? subscription.paymentState?.status : undefined, refresh);
  useEffect(() => {
    const onCoverageUpdated = () => { void refresh(); };
    window.addEventListener('billing:coverage-updated', onCoverageUpdated);
    return () => window.removeEventListener('billing:coverage-updated', onCoverageUpdated);
  }, [refresh]);
  if (!subscription || (subscription.status === 'GRANDFATHERED' && subscription.covered)) return null;
  const expired = subscription.status === 'EXPIRED';
  const paymentMessage = expired ? billingPaymentMessage(subscription.paymentState) : null;
  return <div className={`alert ${(expired && !paymentMessage) || !subscription.covered || subscription.needsHotelSelection ? 'alert-warning' : 'alert-info'} mb-3`} role="status" key={companyId}>
    {subscription.needsHotelSelection
      ? 'Elegí un solo hotel para cubrir con tu plan pago. Los demás conservan sus datos.'
      : !subscription.covered
      ? 'Este hotel no está cubierto por tu suscripción. Sus datos se conservan.'
      : paymentMessage
        ? paymentMessage
      : expired
        ? 'Tu prueba gratuita venció. Gestioná tu suscripción para continuar.'
        : subscription.status === 'ACTIVE'
          ? `Tu suscripción está activa${subscription.currentPeriodEnd ? ` hasta ${dateTimeShort(subscription.currentPeriodEnd)}` : ''}.`
        : `Tu prueba gratuita está activa: ${subscription.daysRemaining} ${subscription.daysRemaining === 1 ? 'día restante' : 'días restantes'}${subscription.trialEndsAt ? `, hasta ${dateTimeShort(subscription.trialEndsAt)}` : ''}.`}
    {location.pathname !== '/settings' && <> <Link to="/settings?tab=suscripcion" className="alert-link">Ver suscripción y hoteles</Link></>}
  </div>;
}
