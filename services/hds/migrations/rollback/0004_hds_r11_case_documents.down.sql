-- Rollback of 0004_hds_r11_case_documents.sql (HDS database only). Run ONLY after a snapshot (Scalingo backup / PITR point) and only if the R11 phase C
-- release is withdrawn: it destroys the document bodies stored here and the persons' comments on documents. 0001–0003 objects are kept.
BEGIN;
DROP TABLE IF EXISTS hds.case_document_body;
DROP FUNCTION IF EXISTS hds.case_document_body_freeze();
DELETE FROM hds.case_narrative WHERE ref LIKE 'docc:%';
ALTER TABLE hds.case_narrative DROP CONSTRAINT IF EXISTS case_narrative_ref_check;
ALTER TABLE hds.case_narrative ADD CONSTRAINT case_narrative_ref_check CHECK (ref ~ '^(contact|goal|goalc|task|note|closure):[A-Za-z0-9-]{8,64}(:[1-9][0-9]{0,4})?$');
DELETE FROM public.hds_schema_migrations WHERE name = '0004_hds_r11_case_documents.sql';
COMMIT;
