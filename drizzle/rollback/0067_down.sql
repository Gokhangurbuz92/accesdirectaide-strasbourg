-- Rollback of 0067_r11_recovery_support_rekey (R11: administrator MFA recovery codes, support ticket lifecycle, append-only re-wrap, notice-ledger kinds).
-- Journal idx 67, « when » 1795090000000. Run BEFORE 0066_down.sql. Roll back only with the code (the code asks the database before using any of it).
-- Idempotent: a second run changes nothing.
-- REFUSED while a record owed to a person or to the operator would be lost:
--   * a SupportMessage row exists (thread of a support request), or a support request uses a 0067 category / state or a 0067 column value
--     (priority other than NORMAL, a reference, an assignee role, independent routing, a follow-up hint, a reopening);
--   * an administrator holds recovery codes (dropping them would silently void the sealed emergency kit — owner decision Y05: regenerate after a re-apply).
-- AppointmentNotice rows of the three 0067 kinds are DELETED (as 0045_down does): they only record the outcome of a notice (kind, recipient, channel,
-- status; never a text or an address); the notices themselves were sent. Export them first if they are needed.
DO $$
DECLARE has_rows boolean := false;
BEGIN
  IF to_regclass('"SupportMessage"') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM "SupportMessage")' INTO has_rows;
    IF has_rows THEN RAISE EXCEPTION '0067_down refused: rows exist in SupportMessage'; END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'SupportRequest' AND column_name = 'priority') THEN
    EXECUTE $q$SELECT EXISTS (SELECT 1 FROM "SupportRequest" WHERE category IN ('COMPLAINT', 'CORRECTION', 'SECURITY', 'TECHNICAL') OR status IN ('AWAITING_REQUESTER', 'ESCALATED')
      OR priority <> 'NORMAL' OR reference IS NOT NULL OR "assigneeRole" IS NOT NULL OR "independentRouting" OR "followUpAt" IS NOT NULL OR "reopenedAt" IS NOT NULL)$q$ INTO has_rows;
    IF has_rows THEN RAISE EXCEPTION '0067_down refused: a support request uses a 0067 category, state or column'; END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'AdminUser' AND column_name = 'mfaRecoveryCodes') THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM "AdminUser" WHERE "mfaRecoveryCodes" IS NOT NULL AND cardinality("mfaRecoveryCodes") > 0)' INTO has_rows;
    IF has_rows THEN RAISE EXCEPTION '0067_down refused: an administrator holds MFA recovery codes'; END IF;
  END IF;
END $$;
-- (3) append-only triggers back to ada_append_only (0066); the re-wrap function goes
DROP TRIGGER IF EXISTS "SupportMessage_append_only" ON "SupportMessage";
DO $$
BEGIN
  IF to_regclass('"AppointmentRequestAction"') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS "AppointmentRequestAction_append_only" ON "AppointmentRequestAction";
    CREATE TRIGGER "AppointmentRequestAction_append_only" BEFORE UPDATE ON "AppointmentRequestAction" FOR EACH ROW EXECUTE FUNCTION "ada_append_only"();
  END IF;
  IF to_regclass('"ProCaseGoal"') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS "ProCaseGoal_append_only" ON "ProCaseGoal";
    CREATE TRIGGER "ProCaseGoal_append_only" BEFORE UPDATE ON "ProCaseGoal" FOR EACH ROW EXECUTE FUNCTION "ada_append_only"();
  END IF;
  IF to_regclass('"ProCaseContact"') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS "ProCaseContact_append_only" ON "ProCaseContact";
    CREATE TRIGGER "ProCaseContact_append_only" BEFORE UPDATE ON "ProCaseContact" FOR EACH ROW EXECUTE FUNCTION "ada_append_only"();
  END IF;
END $$;
DROP FUNCTION IF EXISTS "ada_append_only_sealed_rewrap"();
-- (2) the notice ledger: rows of the 0067 kinds go, the CHECK loses exactly these three kinds (the 0020 / 0043 / 0045 kinds present stay)
DELETE FROM "AppointmentNotice" WHERE "kind" IN ('REQUEST_UPDATE', 'WAITLIST_OFFER', 'WAITLIST_UPDATE');
DO $$
DECLARE
  previous text := (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'AppointmentNotice' AND t.relnamespace = current_schema()::regnamespace AND c.conname = 'AppointmentNotice_kind_check');
  kinds text;
BEGIN
  -- AUD-020: restore the exact 0045 text — the kinds in 0045's own order (0020 kinds, then the 0043 guest kinds, then the 0045 kinds); an unknown kind
  -- (none expected) keeps its place after them, alphabetically. 0067 sorted the list, so the order cannot be read back from « previous ».
  SELECT string_agg(quote_literal(k), ', ' ORDER BY coalesce(array_position(ARRAY['BOOKED_BY_STRUCTURE', 'CANCELLED_BY_CITIZEN', 'CANCELLED_BY_STRUCTURE',
    'RESCHEDULED', 'REMINDER_J1', 'VISIO_APPROVED', 'VISIO_REVOKED', 'BOOKED_BY_GUEST', 'GUEST_CODE', 'BOOKED_BY_CITIZEN', 'REQUEST_RECEIVED', 'REQUEST_ACCEPTED',
    'REQUEST_REFUSED'], k), 1000), k) INTO kinds FROM (
    SELECT DISTINCT (regexp_matches(coalesce(previous, ''), '''([A-Z0-9_]+)''', 'g'))[1] AS k) s
    WHERE k NOT IN ('REQUEST_UPDATE', 'WAITLIST_OFFER', 'WAITLIST_UPDATE');
  IF kinds IS NOT NULL THEN
    ALTER TABLE "AppointmentNotice" DROP CONSTRAINT IF EXISTS "AppointmentNotice_kind_check";
    EXECUTE format('ALTER TABLE "AppointmentNotice" ADD CONSTRAINT "AppointmentNotice_kind_check" CHECK ("kind" IN (%s))', kinds);
  END IF;
END $$;
-- (1) support: the CHECKs of 0026, the thread table, the new columns
ALTER TABLE "SupportRequest" DROP CONSTRAINT IF EXISTS "SupportRequest_category_check";
ALTER TABLE "SupportRequest" ADD CONSTRAINT "SupportRequest_category_check" CHECK ("category" IN ('ACCOUNT', 'BOOKING', 'CONTENT', 'PRIVACY', 'ACCESSIBILITY', 'OTHER'));
ALTER TABLE "SupportRequest" DROP CONSTRAINT IF EXISTS "SupportRequest_status_check";
ALTER TABLE "SupportRequest" ADD CONSTRAINT "SupportRequest_status_check" CHECK ("status" IN ('OPEN', 'IN_PROGRESS', 'ANSWERED', 'CLOSED') AND ("status" <> 'CLOSED' OR "closedAt" IS NOT NULL));
DROP TABLE IF EXISTS "SupportMessage";
DROP INDEX IF EXISTS "SupportRequest_reference_key";
ALTER TABLE "SupportRequest" DROP CONSTRAINT IF EXISTS "SupportRequest_priority_check";
ALTER TABLE "SupportRequest" DROP CONSTRAINT IF EXISTS "SupportRequest_assignee_role_check";
ALTER TABLE "SupportRequest" DROP CONSTRAINT IF EXISTS "SupportRequest_reference_check";
ALTER TABLE "SupportRequest" DROP COLUMN IF EXISTS "priority", DROP COLUMN IF EXISTS "reference", DROP COLUMN IF EXISTS "assigneeRole",
  DROP COLUMN IF EXISTS "independentRouting", DROP COLUMN IF EXISTS "followUpAt", DROP COLUMN IF EXISTS "reopenedAt";
ALTER TABLE "AdminUser" DROP COLUMN IF EXISTS "mfaRecoveryCodes", DROP COLUMN IF EXISTS "mfaRecoveryCodesIssuedAt";
-- forget the migration too (its journal row, by the journal's « when » of 0067, idx 67)
DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1795090000000;
