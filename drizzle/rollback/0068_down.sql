-- Rollback of 0068_r12_events_waitlist_academy (R12 B13: event waiting list, academy audience / sources, event attendance counts).
-- Journal idx 68, « when » 1795100000000. Run BEFORE 0067_down.sql. Roll back only with the code (the code asks the database before using any of it and
-- then behaves as before 0068: no waiting list, no sources, no attendance counts).
-- Idempotent: a second run changes nothing.
-- REFUSED while something owed to a person or recorded by the operator would be lost:
--   * a registration row is WAITLISTED, OFFERED or EXPIRED (a person waiting for, or offered, a place);
--   * an academy item carries sources, a non-default audience or recorded attendance counts.
-- Clear or export them first (the refusal names the reason). A REGISTERED row that came from the waiting list keeps its registration; only the
-- « waitlistedAt » provenance column goes.
DO $$
DECLARE has_rows boolean := false;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'EventRegistration' AND column_name = 'waitlistedAt') THEN
    EXECUTE $q$SELECT EXISTS (SELECT 1 FROM "EventRegistration" WHERE status IN ('WAITLISTED', 'OFFERED', 'EXPIRED'))$q$ INTO has_rows;
    IF has_rows THEN RAISE EXCEPTION '0068_down refused: a registration is on the waiting list, offered or expired'; END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'AcademyItem' AND column_name = 'audience') THEN
    EXECUTE $q$SELECT EXISTS (SELECT 1 FROM "AcademyItem" WHERE audience <> 'ALL' OR jsonb_array_length(sources) > 0 OR attendance IS NOT NULL)$q$ INTO has_rows;
    IF has_rows THEN RAISE EXCEPTION '0068_down refused: an academy item carries sources, an audience or attendance counts'; END IF;
  END IF;
END $$;
ALTER TABLE IF EXISTS "AcademyItem" DROP CONSTRAINT IF EXISTS "AcademyItem_v2_shape_check";
ALTER TABLE IF EXISTS "AcademyItem" DROP CONSTRAINT IF EXISTS "AcademyItem_audience_check";
ALTER TABLE IF EXISTS "AcademyItem" DROP COLUMN IF EXISTS "attendance";
ALTER TABLE IF EXISTS "AcademyItem" DROP COLUMN IF EXISTS "sources";
ALTER TABLE IF EXISTS "AcademyItem" DROP COLUMN IF EXISTS "audience";
DROP INDEX IF EXISTS "EventRegistration_waitlist_idx";
ALTER TABLE IF EXISTS "EventRegistration" DROP CONSTRAINT IF EXISTS "EventRegistration_waitlist_check";
-- the two CHECKs of 0053, restored in their exact text (only REGISTERED / CANCELLED rows are left: the guard above)
ALTER TABLE IF EXISTS "EventRegistration" DROP CONSTRAINT IF EXISTS "EventRegistration_need_state_check";
ALTER TABLE IF EXISTS "EventRegistration" ADD CONSTRAINT "EventRegistration_need_state_check" CHECK (("EventRegistration"."accessibilityNeed" IS NULL) = ("EventRegistration"."accessibilityNeedAt" IS NULL) AND ("EventRegistration"."status" = 'REGISTERED' OR "EventRegistration"."accessibilityNeed" IS NULL));
ALTER TABLE IF EXISTS "EventRegistration" DROP CONSTRAINT IF EXISTS "EventRegistration_status_check";
ALTER TABLE IF EXISTS "EventRegistration" ADD CONSTRAINT "EventRegistration_status_check" CHECK ("EventRegistration"."status" IN ('REGISTERED', 'CANCELLED'));
ALTER TABLE IF EXISTS "EventRegistration" DROP COLUMN IF EXISTS "offerExpiresAt";
ALTER TABLE IF EXISTS "EventRegistration" DROP COLUMN IF EXISTS "waitlistedAt";
-- forget the migration too (its journal row, by the journal's « when » of 0068), otherwise a later run believes 0068 is applied and silently skips it
DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1795100000000;
