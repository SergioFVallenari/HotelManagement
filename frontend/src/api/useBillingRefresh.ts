import { useEffect } from 'react';
import type { BillingPaymentState } from '../lib/billing';

export function useBillingRefresh(status: BillingPaymentState['status'] | undefined, refresh: () => Promise<unknown>) {
  useEffect(() => {
    let pending = false;
    const check = () => {
      if (document.visibilityState !== 'visible' || pending) return;
      pending = true;
      void refresh().finally(() => { pending = false; });
    };
    const interval = status === 'PENDING' ? window.setInterval(check, 10_000) : null;
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      if (interval !== null) window.clearInterval(interval);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [status, refresh]);
}
