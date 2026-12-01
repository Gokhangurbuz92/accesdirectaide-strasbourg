-- R11 phase C — the BODIES of the individual case documents (reports, plans, recaps) of ADA Pro in the HDS service (separate database; never applied to
-- Neon). Design input: LEGAL_READINESS_2026-12-01/HDS_APPLICABILITY_AND_PROVIDER_EVIDENCE_MATRIX.md row 12 « port notes/reports to the HDS service before any
-- ESSMS opening ». The main application keeps the workflow (ProCaseDocument / ProCaseDocumentVersion: codes, dates, ids, the SHA-256 it receives from here);
-- the canonical bytes of each version live here, server-sealed per record (AAD = case + version), reachable with a ticket bound to ONE case (obj procase:)
-- or, for the person, to ONE shared version (obj procasecitdoc:). A draft body may be replaced; a FROZEN (finalised) body never changes.
-- Also: the person may write a comment / correction request on a shared document (ref docc:<taskId>) in hds.case_narrative.
-- ADDITIVE ONLY (+ a widened CHECK). Rollback: services/hds/migrations/rollback/0004_hds_r11_case_documents.down.sql.
CREATE TABLE hds.case_document_body (
  version_id text PRIMARY KEY CHECK (version_id ~ '^[A-Za-z0-9_-]{8,64}$'),   -- ProCaseDocumentVersion.id of the main application
  structure_id text NOT NULL CHECK (structure_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  case_id text NOT NULL CHECK (case_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  owner_id text NOT NULL CHECK (owner_id ~ '^[A-Za-z0-9_.:-]{1,128}$'),        -- the person of the case: erasure / export
  audience text NOT NULL CHECK (audience IN ('INTERNAL', 'CITIZEN', 'PARTNER')),
  body_sealed bytea NOT NULL,            -- server-sealed canonical JSON bytes (≤ 400 000 bytes in clear)
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_length integer NOT NULL CHECK (byte_length > 0),
  kek_id text NOT NULL,
  dek_wrapped bytea NOT NULL,
  author_ref text NOT NULL,              -- sha256 prefix of the last writer id (never the id)
  frozen_at timestamptz,                 -- set once by the main API at finalisation (system ticket); a frozen body is never replaced
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX case_document_body_case_idx ON hds.case_document_body (structure_id, case_id);
CREATE INDEX case_document_body_owner_idx ON hds.case_document_body (owner_id);
CREATE FUNCTION hds.case_document_body_freeze() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF OLD.frozen_at IS NOT NULL AND (NEW.body_sealed IS DISTINCT FROM OLD.body_sealed OR NEW.sha256 IS DISTINCT FROM OLD.sha256 OR NEW.frozen_at IS DISTINCT FROM OLD.frozen_at) THEN
    RAISE EXCEPTION 'case_document_body is frozen' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER case_document_body_freeze BEFORE UPDATE ON hds.case_document_body FOR EACH ROW EXECUTE FUNCTION hds.case_document_body_freeze();
-- the person's comment / correction request on a shared document (docc:<taskId>) joins the narrative references
ALTER TABLE hds.case_narrative DROP CONSTRAINT IF EXISTS case_narrative_ref_check;
ALTER TABLE hds.case_narrative ADD CONSTRAINT case_narrative_ref_check CHECK (ref ~ '^(contact|goal|goalc|task|note|closure|docc):[A-Za-z0-9-]{8,64}(:[1-9][0-9]{0,4})?$');
