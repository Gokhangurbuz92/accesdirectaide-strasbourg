-- CR-01 D-15 (H1, file 06 § 2) — the scope of a dossier share under the consent text partage-dossier@v2: a concrete PURPOSE chosen from a closed list, the SECTIONS
-- shared (SUMMARY always; DOCUMENTS optional; HEALTH only with the SEPARATE explicit health box), an end date (expires_at, existing column). A grant given
-- under v1 keeps NULL here (v1 consents are never rewritten). The health box is its own consent row (purpose dossier_share_health); each consent row records
-- its scope (purpose, sections, end date: never content). HDS database only (separate database; never applied to Neon).
-- ADDITIVE ONLY (+ a widened CHECK). Rollback: services/hds/migrations/rollback/0005_hds_cr01_share_scope.down.sql.
ALTER TABLE hds.dossier_grant ADD COLUMN share_purpose text
  CHECK (share_purpose IS NULL OR share_purpose IN ('ACCOMPANIMENT', 'RIGHTS_APPLICATION', 'HOUSING', 'ORIENTATION'));
ALTER TABLE hds.dossier_grant ADD COLUMN shared_sections text[]
  CHECK (shared_sections IS NULL OR (shared_sections <@ ARRAY['SUMMARY', 'DOCUMENTS', 'HEALTH']::text[] AND 'SUMMARY' = ANY (shared_sections)));
ALTER TABLE hds.dossier_grant ADD COLUMN health_consent_at timestamptz;
-- health data are never shared without the separate box; a scoped grant always names its purpose
ALTER TABLE hds.dossier_grant ADD CONSTRAINT dossier_grant_health_box_check
  CHECK (shared_sections IS NULL OR NOT ('HEALTH' = ANY (shared_sections)) OR health_consent_at IS NOT NULL);
ALTER TABLE hds.dossier_grant ADD CONSTRAINT dossier_grant_scope_check
  CHECK ((shared_sections IS NULL) = (share_purpose IS NULL));

ALTER TABLE hds.consent_record DROP CONSTRAINT IF EXISTS consent_record_purpose_check;
ALTER TABLE hds.consent_record ADD CONSTRAINT consent_record_purpose_check CHECK (purpose IN ('vault_health_documents', 'dossier_share', 'dossier_share_health'));
ALTER TABLE hds.consent_record ADD COLUMN scope jsonb;                     -- { purpose, sections, until } of a v2 share consent (codes and a date only)
