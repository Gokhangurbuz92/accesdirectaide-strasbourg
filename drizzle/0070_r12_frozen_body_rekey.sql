-- R12 (AUD-021 residual, audit 01/12/2026): key rotation of the FINALISED LAB case-document bodies. ADDITIVE: no table, column, CHECK or row changes.
-- A finalised ProCaseDocumentVersion is frozen by the 0066 trigger ("ada_document_version_freeze"): its body key ("bodyStorageKey"), hash, size, type,
-- template, provenance, number, document and finalisation date can never change — so a body sealed under a retired master key could never be re-wrapped
-- and the rotation status never said « safe to retire » while one existed. As 0067 did for the append-only ledgers ("ada_append_only_sealed_rewrap"),
-- "ada_document_version_freeze_rekey" keeps every rule of the 0066 function EXCEPT one narrowly-scoped key-rotation re-wrap:
--   * the transaction set ada.key_rotation = 'on' (SET LOCAL / set_config(…, true));
--   * ONLY "bodyStorageKey" differs (the whole row, every other column included, is otherwise identical: status, dates, hash, size…);
--   * the old and the new key are both present and both name a LAB ProtectedStore object (never « hdsdoc/… », the HDS service's own body).
-- The new object holds the SAME clear bytes re-sealed under the primary key: api/_services/key-rotation.js opens it and checks its SHA-256 against
-- "contentSha256" BEFORE the UPDATE (the database cannot read the envelope). Without the setting, or with any other change, the 0066 refusal stands.
-- Idempotent (CREATE OR REPLACE, DROP TRIGGER IF EXISTS). Rollback: drizzle/rollback/0070_down.sql (the 0066 trigger back; nothing is lost).
CREATE OR REPLACE FUNCTION "ada_document_version_freeze_rekey"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF OLD."finalisedAt" IS NOT NULL AND (NEW."bodyStorageKey" IS DISTINCT FROM OLD."bodyStorageKey" OR NEW."contentSha256" IS DISTINCT FROM OLD."contentSha256"
     OR NEW."byteLength" IS DISTINCT FROM OLD."byteLength" OR NEW."mimeType" IS DISTINCT FROM OLD."mimeType" OR NEW."templateKey" IS DISTINCT FROM OLD."templateKey"
     OR NEW."templateVersion" IS DISTINCT FROM OLD."templateVersion" OR NEW."prefillProvenance" IS DISTINCT FROM OLD."prefillProvenance"
     OR NEW."versionNumber" IS DISTINCT FROM OLD."versionNumber" OR NEW."documentId" IS DISTINCT FROM OLD."documentId" OR NEW."finalisedAt" IS DISTINCT FROM OLD."finalisedAt") THEN
    IF coalesce(current_setting('ada.key_rotation', true), '') <> 'on' THEN
      RAISE EXCEPTION '% is frozen once finalised', TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF OLD."bodyStorageKey" IS NULL OR NEW."bodyStorageKey" IS NULL OR left(OLD."bodyStorageKey", 7) = 'hdsdoc/' OR left(NEW."bodyStorageKey", 7) = 'hdsdoc/'
       OR (to_jsonb(OLD) - 'bodyStorageKey') IS DISTINCT FROM (to_jsonb(NEW) - 'bodyStorageKey') THEN
      RAISE EXCEPTION '% is frozen once finalised: a re-key changes the body key only', TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END IF;
  RETURN NEW;
END; $$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "ProCaseDocumentVersion_freeze" ON "ProCaseDocumentVersion";--> statement-breakpoint
CREATE TRIGGER "ProCaseDocumentVersion_freeze" BEFORE UPDATE ON "ProCaseDocumentVersion" FOR EACH ROW EXECUTE FUNCTION "ada_document_version_freeze_rekey"();
