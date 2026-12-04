BEGIN;

CREATE OR REPLACE FUNCTION public.owner_billing_on_membership() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  v_account integer;
  v_status public."BillingSubscriptionStatus";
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
  INSERT INTO public."OwnerBillingCoverage" ("accountId", "companyId", covered)
    VALUES (v_account, NEW."companyId", v_status <> 'GRANDFATHERED' AND
      (SELECT count(*) < 1 FROM public."OwnerBillingCoverage" WHERE "accountId" = v_account AND covered))
    ON CONFLICT ("companyId") DO NOTHING;
  RETURN NEW;
END;
$fn$;

WITH ranked AS (
  SELECT coverage.id, row_number() OVER (PARTITION BY coverage."accountId" ORDER BY coverage."companyId") AS position
  FROM public."OwnerBillingCoverage" coverage
  JOIN public."OwnerBillingAccount" account ON account.id = coverage."accountId"
  WHERE coverage.covered AND account.status <> 'GRANDFATHERED'
)
UPDATE public."OwnerBillingCoverage" coverage SET covered = false
FROM ranked WHERE coverage.id = ranked.id AND ranked.position > 1;

COMMIT;
