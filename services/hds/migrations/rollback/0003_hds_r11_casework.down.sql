-- Rollback of 0003_hds_r11_casework.sql (HDS database only). Run ONLY after a snapshot (Scalingo backup / PITR point) and only if the R11 case-work release
-- is withdrawn: it destroys the case-work narratives stored here. 0001 / 0002 objects are untouched.
BEGIN;
DROP TABLE IF EXISTS hds.case_narrative;
DELETE FROM public.hds_schema_migrations WHERE name = '0003_hds_r11_casework.sql';
COMMIT;
