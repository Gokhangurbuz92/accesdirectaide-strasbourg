-- R11 phase B — the NARRATIVE of the ADA Pro case work in the HDS service (separate database; never applied to Neon). Design input:
-- CONTROL/master/completion/LEGAL_READINESS_2026-12-01/HDS_APPLICABILITY_AND_PROVIDER_EVIDENCE_MATRIX.md row 12 « port notes/reports to the HDS service ».
-- The main application keeps the workflow (codes, dates, ids in the 0066 tables); the texts written by professionals (meeting and contact summaries, goal
-- wordings, task details, notes, closing messages) and by the person (comments on a goal) live here, server-sealed per record (envelope.js: a data key per
-- record wrapped by HDS_DATA_KEYS; AAD = case + ref + field), reachable only with a ticket bound to ONE case (obj procase:/procasecit:).
-- ADDITIVE ONLY. Rollback: services/hds/migrations/rollback/0003_hds_r11_casework.down.sql (drops only this table).
CREATE TABLE hds.case_narrative (
  id uuid PRIMARY KEY,
  structure_id text NOT NULL CHECK (structure_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  case_id text NOT NULL CHECK (case_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  owner_id text NOT NULL CHECK (owner_id ~ '^[A-Za-z0-9_.:-]{1,128}$'),   -- the person of the case (account id of the main application): erasure / export
  ref text NOT NULL CHECK (ref ~ '^(contact|goal|goalc|task|note|closure):[A-Za-z0-9-]{8,64}(:[1-9][0-9]{0,4})?$'),   -- the row of the main application it belongs to
  visibility text NOT NULL CHECK (visibility IN ('INTERNAL', 'CITIZEN')),
  author_type text NOT NULL CHECK (author_type IN ('pro', 'citizen')),
  author_ref text NOT NULL,              -- sha256 prefix of the author id (never the id)
  body_sealed bytea NOT NULL,            -- server-sealed UTF-8 text (≤ 4000 characters)
  sha256 text NOT NULL,
  kek_id text NOT NULL,
  dek_wrapped bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (case_id, ref)                  -- append-only: one text per row reference; a correction is a new row (new ref), never an overwrite
);
CREATE INDEX case_narrative_structure_idx ON hds.case_narrative (structure_id, case_id);
CREATE INDEX case_narrative_owner_idx ON hds.case_narrative (owner_id);
