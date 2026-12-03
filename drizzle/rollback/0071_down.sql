-- Rollback of 0071_r12_basket_mode (R12 P8-SEL: selection mode, last substantive use, archiving date; case foreign key ON DELETE CASCADE).
-- Journal idx 71, « when » 1795130000000. Run BEFORE 0070_down.sql. Roll back only with the code (the code before 0071 knows no mode).
-- Idempotent: a second run changes nothing.
-- REFUSED while something recorded would be misread by the older code:
--   * a RESOURCE collection exists (the older code would treat it as an individual selection, linkable and transmissible);
--   * a PROTECTED basket is NOT linked to a case (its private text is sealed by the protected-record mechanism, which the older code cannot open).
--   * a legal-basis declaration exists ("StructureLegalBasis": the controller's accountability record, with the structure's acceptance of the conditions
--     and annex 2E since D0303 — export it first; the older code would not read it). The acceptance columns go with the table.
--   * a frozen ABS export exists ("PilotageAbsSnapshot": dropping it would let the older code recompute an exported quarter, and two exports of the same
--     quarter could then be compared — AIPD R11-2-M § 12 risks 2 and 4).
-- Delete or export them first (the refusal names the reason). The foreign key goes back to ON DELETE SET NULL.
DO $$
DECLARE has_rows boolean := false;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'ProOrientationBasket' AND column_name = 'mode') THEN
    EXECUTE $q$SELECT EXISTS (SELECT 1 FROM "ProOrientationBasket" WHERE "mode" = 'RESOURCE')$q$ INTO has_rows;
    IF has_rows THEN RAISE EXCEPTION '0071_down refused: a RESOURCE collection exists'; END IF;
    EXECUTE $q$SELECT EXISTS (SELECT 1 FROM "ProOrientationBasket" WHERE "mode" = 'PROTECTED' AND "caseId" IS NULL)$q$ INTO has_rows;
    IF has_rows THEN RAISE EXCEPTION '0071_down refused: an unlinked PROTECTED selection exists'; END IF;
  END IF;
  IF to_regclass('"StructureLegalBasis"') IS NOT NULL THEN
    EXECUTE $q$SELECT EXISTS (SELECT 1 FROM "StructureLegalBasis")$q$ INTO has_rows;
    IF has_rows THEN RAISE EXCEPTION '0071_down refused: a legal-basis declaration exists (StructureLegalBasis)'; END IF;
  END IF;
  IF to_regclass('"PilotageAbsSnapshot"') IS NOT NULL THEN
    EXECUTE $q$SELECT EXISTS (SELECT 1 FROM "PilotageAbsSnapshot")$q$ INTO has_rows;
    IF has_rows THEN RAISE EXCEPTION '0071_down refused: a frozen ABS export exists (PilotageAbsSnapshot)'; END IF;
  END IF;
  IF to_regclass('"ProOrientationBasket"') IS NOT NULL THEN
    ALTER TABLE "ProOrientationBasket" DROP CONSTRAINT IF EXISTS "ProOrientationBasket_case_fkey";
    ALTER TABLE "ProOrientationBasket" ADD CONSTRAINT "ProOrientationBasket_case_fkey" FOREIGN KEY ("caseId") REFERENCES "public"."ProCase"("id") ON DELETE set null ON UPDATE cascade;
  END IF;
END $$;
DROP TABLE IF EXISTS "PilotageAbsSnapshot";
DROP TABLE IF EXISTS "StructureLegalBasis";
ALTER TABLE IF EXISTS "ProOrientationBasket" DROP CONSTRAINT IF EXISTS "ProOrientationBasket_resource_case_check";
ALTER TABLE IF EXISTS "ProOrientationBasket" DROP CONSTRAINT IF EXISTS "ProOrientationBasket_mode_check";
ALTER TABLE IF EXISTS "ProOrientationBasket" DROP COLUMN IF EXISTS "archivedAt";
ALTER TABLE IF EXISTS "ProOrientationBasket" DROP COLUMN IF EXISTS "lastUsedAt";
ALTER TABLE IF EXISTS "ProOrientationBasket" DROP COLUMN IF EXISTS "mode";
-- forget the migration too (its journal row, by the journal's « when » of 0071), otherwise a later run believes 0071 is applied and silently skips it
DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1795130000000;
