BEGIN;

CREATE OR REPLACE FUNCTION public.owner_billing_on_membership() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  v_account integer;
  v_status public."BillingSubscriptionStatus";
  v_paid boolean;
  v_now timestamp(3) := CURRENT_TIMESTAMP AT TIME ZONE 'UTC';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public."UserType" WHERE id = NEW."typeId" AND role = 'OWNER') THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."Company" WHERE id = NEW."companyId" AND ("createdById" = NEW."userId" OR "createdById" IS NULL)) THEN
    RETURN NEW;
  END IF;
  INSERT INTO public."OwnerBillingAccount" ("ownerId", status, "trialStartedAt", "trialEndsAt")
    VALUES (NEW."userId", 'TRIALING', v_now, v_now + interval '336 hours')
    ON CONFLICT ("ownerId") DO NOTHING;
  SELECT id, status INTO STRICT v_account, v_status FROM public."OwnerBillingAccount" WHERE "ownerId" = NEW."userId" FOR UPDATE;
  SELECT EXISTS (
    SELECT 1 FROM public."OwnerBillingPeriod" period
    JOIN public."OwnerBillingContract" contract ON contract.id = period."contractId"
    JOIN public."OwnerBillingPayment" payment ON payment.id = period."paymentId"
    WHERE contract."accountId" = v_account
      AND period."startsAt" <= v_now AND period."endsAt" > v_now
      AND payment.status = 'APPROVED' AND payment."paidAt" IS NOT NULL
      AND payment."contractId" = contract.id
      AND payment.amount = period.amount AND payment.currency = period.currency
  ) INTO v_paid;
  INSERT INTO public."OwnerBillingCoverage" ("accountId", "companyId", covered)
    VALUES (v_account, NEW."companyId", v_status <> 'GRANDFATHERED' AND
      (SELECT count(*) < CASE WHEN v_paid THEN 1 ELSE 3 END FROM public."OwnerBillingCoverage" WHERE "accountId" = v_account AND covered))
    ON CONFLICT ("companyId") DO NOTHING;
  RETURN NEW;
END;
$fn$;

WITH active_paid AS (
  SELECT DISTINCT contract."accountId"
  FROM public."OwnerBillingPeriod" period
  JOIN public."OwnerBillingContract" contract ON contract.id = period."contractId"
  JOIN public."OwnerBillingPayment" payment ON payment.id = period."paymentId"
  WHERE period."startsAt" <= CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
    AND period."endsAt" > CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
    AND payment.status = 'APPROVED' AND payment."paidAt" IS NOT NULL
    AND payment."contractId" = contract.id
    AND payment.amount = period.amount AND payment.currency = period.currency
), ranked AS (
  SELECT coverage.id, row_number() OVER (PARTITION BY coverage."accountId" ORDER BY coverage."companyId") AS position
  FROM public."OwnerBillingCoverage" coverage
  JOIN active_paid ON active_paid."accountId" = coverage."accountId"
  WHERE coverage.covered
)
UPDATE public."OwnerBillingCoverage" coverage SET covered = false
FROM ranked WHERE coverage.id = ranked.id AND ranked.position > 1;

COMMIT;
