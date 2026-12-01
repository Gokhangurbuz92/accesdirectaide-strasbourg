-- Rollback of 0070_r12_frozen_body_rekey (R12 AUD-021: key-rotation re-wrap of the finalised LAB case-document bodies).
-- Journal idx 70, « when » 1795120000000. Run BEFORE 0069_down.sql. Roll back only with the code: without 0070 the re-wrap of a finalised body is refused
-- by the 0066 trigger and counted as `failed` (the rotation status never says « safe to retire » — fail closed).
-- Idempotent: a second run changes nothing. Nothing is lost: a body already re-wrapped stays readable with the primary key (its row and its hash are
-- unchanged; only the trigger and the function go).
DO $$
BEGIN
  IF to_regclass('"ProCaseDocumentVersion"') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS "ProCaseDocumentVersion_freeze" ON "ProCaseDocumentVersion";
    CREATE TRIGGER "ProCaseDocumentVersion_freeze" BEFORE UPDATE ON "ProCaseDocumentVersion" FOR EACH ROW EXECUTE FUNCTION "ada_document_version_freeze"();
  END IF;
END $$;
DROP FUNCTION IF EXISTS "ada_document_version_freeze_rekey"();
-- forget the migration too (its journal row, by the journal's « when » of 0070, idx 70)
DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1795120000000;
