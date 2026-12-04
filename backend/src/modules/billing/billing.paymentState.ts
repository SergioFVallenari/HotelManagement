interface PaidPeriodEvidence {
  contractId: number;
  amount: { toString(): string };
  currency: string;
  payment: { contractId: number; amount: { toString(): string }; currency: string; paidAt: Date | null } | null;
}

export interface BillingPaymentState {
  status: 'NONE' | 'PENDING' | 'REVIEW' | 'CONFIRMED';
  startedAt: Date | null;
  checkoutUrl: string | null;
}

export function validPaidPeriod(period: PaidPeriodEvidence | null): boolean {
  return Boolean(period && period.payment?.contractId === period.contractId && period.payment.paidAt && period.payment.currency === period.currency && period.payment.amount.toString() === period.amount.toString());
}

export function billingPaymentState(
  contract: { status: string; providerSubscriptionId: string | null; checkoutUrl: string | null; createdAt: Date } | null,
  period: (PaidPeriodEvidence & { startsAt: Date; endsAt: Date; payment: NonNullable<PaidPeriodEvidence['payment']> & { status: string } | null }) | null,
  now: Date,
): BillingPaymentState {
  if (period && period.startsAt <= now && period.endsAt > now && period.payment?.status === 'APPROVED' && validPaidPeriod(period)) {
    return { status: 'CONFIRMED', startedAt: period.payment.paidAt, checkoutUrl: null };
  }
  if (contract?.status === 'PENDING' || contract?.status === 'AUTHORIZED') {
    if (!contract.providerSubscriptionId || (contract.status === 'PENDING' && !contract.checkoutUrl)) {
      return { status: 'REVIEW', startedAt: contract.createdAt, checkoutUrl: null };
    }
    return { status: 'PENDING', startedAt: contract.createdAt, checkoutUrl: contract.status === 'PENDING' ? contract.checkoutUrl : null };
  }
  return { status: 'NONE', startedAt: null, checkoutUrl: null };
}
