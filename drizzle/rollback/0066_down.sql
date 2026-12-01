-- Rollback of 0066_r11_casework_allocation (R11 casework, allocation, waiting list, resources, organisation model). Journal idx 66, « when » 1795080000000.
-- Roll back only with the code (nothing reads these tables without it except the A-14 export, which checks their presence). Idempotent: a second run
-- changes nothing.
-- REFUSED while ANY row exists in one of the 19 tables, or while a ProCaseEvent row uses one of the 10 kinds 0066 added: they are records owed to persons
-- and organisations (episodes, plans, contacts, documents, acknowledgements, waiting-list entries, allocation explanations) or a structure's own
-- configuration — export them first, then delete them deliberately. Nothing else is touched: ProCase, ProAppointment, ProUser, ProRdvService,
-- Referral, SocialReferral and every other row stay as they are; the 4 (id, structureId) unique indexes are dropped and the ProCaseEvent kind CHECK of
-- 0022 (11 kinds) is restored.
DO $$
DECLARE t text; has_rows boolean;
BEGIN
  FOREACH t IN ARRAY ARRAY['OrgUnit', 'OrgUnitMember', 'ProUserFunction', 'ProWorkspacePreference', 'StructureResource', 'AppointmentResource',
    'AppointmentAllocation', 'AppointmentRequestAction', 'ServiceWaitlistEntry', 'ProCaseEpisode', 'ProCaseAppointmentLink', 'ProCaseGoal', 'ProTask',
    'ProCaseContact', 'ProCaseDocument', 'ProCaseDocumentVersion', 'AcknowledgementRequest', 'AcknowledgementEvent', 'OutcomeObservation'] LOOP
    IF to_regclass(format('%I', t)) IS NOT NULL THEN
      EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I)', t) INTO has_rows;
      IF has_rows THEN RAISE EXCEPTION '0066_down refused: rows exist in a 0066 table'; END IF;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM "ProCaseEvent" WHERE kind IN ('EPISODE_OPENED', 'EPISODE_STATUS', 'EPISODE_CLOSED', 'APPOINTMENT_LINKED', 'GOAL_VERSIONED', 'TASK',
      'CONTACT_RECORDED', 'DOCUMENT_VERSION', 'ACKNOWLEDGEMENT', 'OUTCOME_OBSERVED')) THEN
    RAISE EXCEPTION '0066_down refused: case history uses a 0066 event kind';
  END IF;
END $$;
DROP TABLE IF EXISTS "AcknowledgementEvent";
DROP TABLE IF EXISTS "AcknowledgementRequest";
DROP TABLE IF EXISTS "ProCaseDocumentVersion";
DROP TABLE IF EXISTS "ProCaseDocument";
DROP TABLE IF EXISTS "OutcomeObservation";
DROP TABLE IF EXISTS "ProCaseContact";
DROP TABLE IF EXISTS "ProTask";
DROP TABLE IF EXISTS "ProCaseGoal";
DROP TABLE IF EXISTS "ProCaseAppointmentLink";
DROP TABLE IF EXISTS "ProCaseEpisode";
DROP TABLE IF EXISTS "ServiceWaitlistEntry";
DROP TABLE IF EXISTS "AppointmentRequestAction";
DROP TABLE IF EXISTS "AppointmentAllocation";
DROP TABLE IF EXISTS "AppointmentResource";
DROP TABLE IF EXISTS "StructureResource";
DROP TABLE IF EXISTS "ProWorkspacePreference";
DROP TABLE IF EXISTS "ProUserFunction";
DROP TABLE IF EXISTS "OrgUnitMember";
DROP TABLE IF EXISTS "OrgUnit";
DROP FUNCTION IF EXISTS "ada_document_version_freeze"();
DROP INDEX IF EXISTS "ProCase_id_structure_key";
DROP INDEX IF EXISTS "ProAppointment_id_structure_key";
DROP INDEX IF EXISTS "ProUser_id_structure_key";
DROP INDEX IF EXISTS "ProRdvService_id_structure_key";
ALTER TABLE "ProCaseEvent" DROP CONSTRAINT IF EXISTS "ProCaseEvent_kind_check";
ALTER TABLE "ProCaseEvent" ADD CONSTRAINT "ProCaseEvent_kind_check" CHECK ("kind" IN ('OPENED', 'STATUS', 'ASSIGNED', 'UNASSIGNED', 'HANDOVER', 'NOTE_INTERNAL', 'NOTE_CITIZEN', 'OUTCOME', 'CLOSED', 'REOPENED', 'REFERRAL'));
-- forget the migration too (its journal row, by the journal's « when » of 0066, idx 66)
DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1795080000000;
