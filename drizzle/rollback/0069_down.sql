-- Rollback of 0069_r12_minor_guardian_verification (R12 B12: facts of a verified minor ↔ legal guardian link, contest and end).
-- Journal idx 69, « when » 1795110000000. Run BEFORE 0068_down.sql. Roll back only with the code (the code asks the database before using any of it and
-- then behaves as before 0069: no link can be verified, VERIFICATION_NOT_INSTALLED).
-- Idempotent: a second run changes nothing.
-- REFUSED while something recorded would be lost or misread by the older code:
--   * a link carries a recorded fact (verifiedAt, contestedAt or endedAt);
--   * a link is in a B12 state (REFUSED, CONTESTED, EXPIRED, ENDED) that the code before 0069 would read as a live link.
-- End them (REVOKED) or export them first (the refusal names the reason).
DO $$
DECLARE has_rows boolean := false;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'GuardianRelationship' AND column_name = 'majorityOn') THEN
    EXECUTE $q$SELECT EXISTS (SELECT 1 FROM "GuardianRelationship" WHERE "verifiedAt" IS NOT NULL OR "contestedAt" IS NOT NULL OR "endedAt" IS NOT NULL)$q$ INTO has_rows;
    IF has_rows THEN RAISE EXCEPTION '0069_down refused: a guardian link carries recorded verification, contest or end facts'; END IF;
  END IF;
  IF to_regclass('"GuardianRelationship"') IS NOT NULL THEN
    EXECUTE $q$SELECT EXISTS (SELECT 1 FROM "GuardianRelationship" WHERE status IN ('REFUSED', 'CONTESTED', 'EXPIRED', 'ENDED'))$q$ INTO has_rows;
    IF has_rows THEN RAISE EXCEPTION '0069_down refused: a guardian link is refused, contested, expired or ended'; END IF;
  END IF;
END $$;
DROP INDEX IF EXISTS "GuardianRelationship_guardian_idx";
DROP INDEX IF EXISTS "GuardianRelationship_minor_idx";
ALTER TABLE IF EXISTS "GuardianRelationship" DROP CONSTRAINT IF EXISTS "GuardianRelationship_b12_end_check";
ALTER TABLE IF EXISTS "GuardianRelationship" DROP CONSTRAINT IF EXISTS "GuardianRelationship_b12_verified_check";
ALTER TABLE IF EXISTS "GuardianRelationship" DROP CONSTRAINT IF EXISTS "GuardianRelationship_b12_vocabulary_check";
ALTER TABLE IF EXISTS "GuardianRelationship" DROP COLUMN IF EXISTS "endReason";
ALTER TABLE IF EXISTS "GuardianRelationship" DROP COLUMN IF EXISTS "endedAt";
ALTER TABLE IF EXISTS "GuardianRelationship" DROP COLUMN IF EXISTS "contestedAt";
ALTER TABLE IF EXISTS "GuardianRelationship" DROP COLUMN IF EXISTS "majorityOn";
ALTER TABLE IF EXISTS "GuardianRelationship" DROP COLUMN IF EXISTS "validUntil";
ALTER TABLE IF EXISTS "GuardianRelationship" DROP COLUMN IF EXISTS "verifiedAt";
ALTER TABLE IF EXISTS "GuardianRelationship" DROP COLUMN IF EXISTS "verificationMethod";
ALTER TABLE IF EXISTS "GuardianRelationship" DROP COLUMN IF EXISTS "evidenceKind";
ALTER TABLE IF EXISTS "GuardianRelationship" DROP COLUMN IF EXISTS "exercise";
ALTER TABLE IF EXISTS "GuardianRelationship" DROP COLUMN IF EXISTS "authorityKind";
-- forget the migration too (its journal row, by the journal's « when » of 0069), otherwise a later run believes 0069 is applied and silently skips it
DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1795110000000;
