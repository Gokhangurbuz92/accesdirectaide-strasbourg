-- Rollback of 0072_r122_support_requester (R12.2 D4-§24-01: support requester key and duplicate link).
-- Journal idx 72, « when » 1795140000000. Run BEFORE 0071_down.sql. Roll back only with the code (the code before 0072 never reads these columns).
-- Idempotent: a second run changes nothing. Nothing the older code needs is lost: the requests stay; only the pseudonymous requester key and the
-- duplicate link go (a duplicate already linked keeps its own text and reference).
DROP INDEX IF EXISTS "SupportRequest_requester_idx";
ALTER TABLE IF EXISTS "SupportRequest" DROP COLUMN IF EXISTS "duplicateOf";
ALTER TABLE IF EXISTS "SupportRequest" DROP COLUMN IF EXISTS "requesterKey";
-- forget the migration too (its journal row, by the journal's « when » of 0072), otherwise a later run believes 0072 is applied and silently skips it
DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1795140000000;
