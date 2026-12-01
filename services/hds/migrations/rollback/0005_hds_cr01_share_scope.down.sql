-- Rollback of 0005_hds_cr01_share_scope.sql (HDS database only). Run ONLY after a snapshot (Scalingo backup / PITR point) and only if the CR-01 share-consent v2
-- release is withdrawn. Grants given under partage-dossier@v2 lose their recorded scope: they are WITHDRAWN first (the v1 code would otherwise show a health
-- share without its separate box), and the separate health consents are deleted with the column. v1 grants and 0001–0004 objects are untouched.
BEGIN;
WITH r AS (UPDATE hds.dossier_grant SET status = 'revoked', revoked_at = coalesce(revoked_at, now()), wrapped_key = NULL WHERE shared_sections IS NOT NULL AND status = 'active'
  RETURNING dossier_id, structure_id)
-- the withdrawn organisation may hold the dossier key: the owner's browser re-keys (signalled until DOSSIER_REKEYED, as for a revocation)
INSERT INTO hds.access_event (owner_id, actor_type, actor_ref, structure_id, action, object_type, object_id)
  SELECT d.owner_id, 'system', 'rollback-0005', r.structure_id, a.action, 'dossier', d.id FROM r JOIN hds.dossier d ON d.id = r.dossier_id
  CROSS JOIN (VALUES ('DOSSIER_ACCESS_REVOKED'), ('DOSSIER_REKEY_REQUIRED')) AS a(action);
UPDATE hds.consent_record SET withdrawn_at = coalesce(withdrawn_at, now()) WHERE purpose = 'dossier_share' AND scope IS NOT NULL;
DELETE FROM hds.consent_record WHERE purpose = 'dossier_share_health';
ALTER TABLE hds.consent_record DROP COLUMN IF EXISTS scope;
ALTER TABLE hds.consent_record DROP CONSTRAINT IF EXISTS consent_record_purpose_check;
ALTER TABLE hds.consent_record ADD CONSTRAINT consent_record_purpose_check CHECK (purpose IN ('vault_health_documents', 'dossier_share'));
ALTER TABLE hds.dossier_grant DROP CONSTRAINT IF EXISTS dossier_grant_scope_check, DROP CONSTRAINT IF EXISTS dossier_grant_health_box_check;
ALTER TABLE hds.dossier_grant DROP COLUMN IF EXISTS health_consent_at, DROP COLUMN IF EXISTS shared_sections, DROP COLUMN IF EXISTS share_purpose;
DELETE FROM public.hds_schema_migrations WHERE name = '0005_hds_cr01_share_scope.sql';
COMMIT;
