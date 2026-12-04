import { TRIAL_LIMITS, type ObservedLimit } from './billing.entitlements.js';

export const PLAN_LIMITS = {
  LAIXIA: { MAX_HOTELS: 1, ...TRIAL_LIMITS },
  LAIXIA_MULTIHOTEL: { MAX_HOTELS: 3, MAX_ROOMS: 10, MAX_USERS: 5 },
} as const;

export function limitForSubscription(plan: keyof typeof PLAN_LIMITS, limit: ObservedLimit): number {
  return PLAN_LIMITS[plan][limit];
}

export function wouldExceedLimit(active: number, maximum: number, activating: boolean): boolean {
  return activating && active >= maximum;
}
