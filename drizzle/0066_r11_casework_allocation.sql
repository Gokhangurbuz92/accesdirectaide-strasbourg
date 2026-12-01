-- R11 (owner programme of 01/12/2026, directives 01 / 02 / 03, phases B–D) — the data foundation of the casework workspace, the explainable appointment
-- allocation, request handling, waiting list, shared resources and the organisation model. ADR: docs/adr/R11-0066-casework-allocation-schema.md.
--
-- Journal idx 66, « when » 1795080000000 (> 0065's 1795070000000); snapshot drizzle/meta/0066_snapshot.json; tables declared in src/db/schema.ts.
-- Rollback: drizzle/rollback/0066_down.sql. Valid on LAB (PostgreSQL 17) and Production (PostgreSQL 18). A release carrying it needs the qa_migrate
-- coverage update (journal 67 entries, rollback 0066_down.sql). NOT for Production until the owner runs it.
--
-- EXTENDS, never duplicates (PHASE_A_CODE_BASELINE § 9): every new table is a CHILD of an existing object — ProAppointment (allocation record, request
-- actions, resources), ProRdvService (waiting list), Structure / ProUser (units, unit members, functions, workspace preferences, resources), ProCase
-- (episodes, appointment links, goals, tasks, contacts, documents, acknowledgements, outcome observations). No second case, allocation, referral,
-- notification, event or task engine; transfers point at the existing Referral / SocialReferral. Occupational / organisation TEMPLATES are NOT tables:
-- they are code-versioned reference JSON (data/reference/); only per-member choices are rows.
--
-- ADDITIVE: 19 new tables, their CHECKs, indexes, foreign keys, 6 append-only triggers (function "ada_append_only" of 0022), one new trigger function
-- ("ada_document_version_freeze"); 4 new UNIQUE indexes (id, structureId) on ProCase, ProAppointment, ProUser, ProRdvService (targets of the tenant-bound
-- composite foreign keys — "id" is already unique there, so they cannot fail); and ONE WIDENING, NON-DESTRUCTIVE constraint change (section 7: the
-- ProCaseEvent kind CHECK re-added as a strict superset). No existing column, row or other constraint changes; nothing is backfilled or seeded.
--
-- Boundaries: no narrative in clear. Free text is SEALED in the row (« v2: » envelope values of api/lib/data-keys.js, written through
-- api/_services/pro-protected-records.js — a CHECK refuses anything else) or lives in the ProtectedStore (api/lib/protected-store/), of which only the key
-- and the SHA-256 are kept here (ProCaseDocumentVersion). An acknowledgement is never recorded as a qualified electronic signature.
--
-- The code works WITHOUT this migration: no handler reads or writes these tables yet; the A-14 export reads its two account-keyed tables only behind
-- caseworkSchemaInstalled (api/_utils/schema-features.js).
-- 1. the 19 new tables (columns, primary keys, CHECKs)
CREATE TABLE "AcknowledgementEvent" (
	"id" text PRIMARY KEY NOT NULL,
	"structureId" text NOT NULL,
	"requestId" text NOT NULL,
	"kind" text NOT NULL,
	"actorKind" text NOT NULL,
	"actorId" text,
	"contentSha256" text,
	"assurance" text,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	CONSTRAINT "AcknowledgementEvent_kind_check" CHECK ("kind" IN ('CREATED', 'VIEWED', 'DOWNLOADED', 'ACKNOWLEDGED', 'DECLINED', 'EXPIRED', 'CANCELLED', 'REMINDED')),
	CONSTRAINT "AcknowledgementEvent_actor_check" CHECK ("actorKind" IN ('CITIZEN', 'REPRESENTATIVE', 'PROFESSIONAL', 'SYSTEM')),
	CONSTRAINT "AcknowledgementEvent_values_check" CHECK (("contentSha256" IS NULL OR "contentSha256" ~ '^[0-9a-f]{64}$') AND ("assurance" IS NULL OR "assurance" IN ('SESSION', 'SESSION_MFA', 'ASSISTED_IN_PERSON')))
);
--> statement-breakpoint
CREATE TABLE "AcknowledgementRequest" (
	"id" text PRIMARY KEY NOT NULL,
	"structureId" text NOT NULL,
	"caseId" text NOT NULL,
	"documentVersionId" text NOT NULL,
	"contentSha256" text NOT NULL,
	"intent" text NOT NULL,
	"evidenceLevel" text DEFAULT 'NATIVE_ACKNOWLEDGEMENT' NOT NULL,
	"signerKind" text NOT NULL,
	"signerCitizenUserId" text,
	"signerProUserId" text,
	"signerOrder" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"requiredAssurance" text NOT NULL,
	"achievedAssurance" text,
	"textVersion" text NOT NULL,
	"language" text NOT NULL,
	"nonceHash" text NOT NULL,
	"nonceUsedAt" timestamp (3),
	"expiresAt" timestamp (3) NOT NULL,
	"decidedAt" timestamp (3),
	"declineReasonCode" text,
	"createdByProUserId" text,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) NOT NULL,
	CONSTRAINT "AcknowledgementRequest_intent_check" CHECK ("intent" IN ('ACKNOWLEDGE_RECEIPT', 'CONFIRM_READ', 'AGREE_CONTENT')),
	CONSTRAINT "AcknowledgementRequest_evidence_check" CHECK ("evidenceLevel" IN ('NATIVE_ACKNOWLEDGEMENT', 'PAPER_RECORDED')),
	CONSTRAINT "AcknowledgementRequest_signer_check" CHECK ("signerKind" IN ('CITIZEN', 'REPRESENTATIVE', 'PROFESSIONAL', 'PARTNER') AND "signerOrder" BETWEEN 1 AND 20),
	CONSTRAINT "AcknowledgementRequest_status_check" CHECK ("status" IN ('PENDING', 'ACKNOWLEDGED', 'DECLINED', 'EXPIRED', 'CANCELLED') AND ("status" = 'PENDING') = ("decidedAt" IS NULL)),
	CONSTRAINT "AcknowledgementRequest_ack_check" CHECK ("status" <> 'ACKNOWLEDGED' OR ("achievedAssurance" IS NOT NULL AND "nonceUsedAt" IS NOT NULL)),
	CONSTRAINT "AcknowledgementRequest_assurance_check" CHECK ("requiredAssurance" IN ('SESSION', 'SESSION_MFA', 'ASSISTED_IN_PERSON') AND ("achievedAssurance" IS NULL OR "achievedAssurance" IN ('SESSION', 'SESSION_MFA', 'ASSISTED_IN_PERSON'))),
	CONSTRAINT "AcknowledgementRequest_hash_check" CHECK ("contentSha256" ~ '^[0-9a-f]{64}$' AND "nonceHash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "AcknowledgementRequest_text_check" CHECK ("textVersion" ~ '^[A-Za-z0-9_.-]{1,32}$' AND "language" ~ '^[a-z]{2}$' AND ("declineReasonCode" IS NULL OR "declineReasonCode" ~ '^[A-Z][A-Z0-9_]{1,63}$')),
	CONSTRAINT "AcknowledgementRequest_expiry_check" CHECK ("expiresAt" > "createdAt")
);
--> statement-breakpoint
CREATE TABLE "AppointmentAllocation" (
	"id" text PRIMARY KEY NOT NULL,
	"structureId" text NOT NULL,
	"appointmentId" text NOT NULL,
	"mode" text NOT NULL,
	"ruleVersion" text NOT NULL,
	"candidates" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"candidateCount" integer NOT NULL,
	"eligibleCount" integer NOT NULL,
	"chosenProUserId" text,
	"reasonCodes" text[] DEFAULT ARRAY[]::text[] NOT NULL,
	"continuity" boolean DEFAULT false NOT NULL,
	"capacityBasis" text NOT NULL,
	"capacityWindowDays" integer,
	"decidedByProUserId" text,
	"supersedesAllocationId" text,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	CONSTRAINT "AppointmentAllocation_mode_check" CHECK ("mode" IN ('AUTO', 'CHOSEN', 'PREVIOUS', 'MANUAL', 'REASSIGNED', 'EXCEPTION')),
	CONSTRAINT "AppointmentAllocation_rule_check" CHECK ("ruleVersion" ~ '^[a-z][a-z0-9_.-]{0,31}/[0-9]{1,4}$'),
	CONSTRAINT "AppointmentAllocation_counts_check" CHECK ("candidateCount" >= 0 AND "eligibleCount" BETWEEN 0 AND "candidateCount" AND jsonb_typeof("candidates") = 'array'),
	CONSTRAINT "AppointmentAllocation_chosen_check" CHECK (("mode" = 'EXCEPTION') = ("chosenProUserId" IS NULL)),
	CONSTRAINT "AppointmentAllocation_reasons_check" CHECK (array_to_string("reasonCodes", ',') ~ '^([A-Z][A-Z0-9_]{1,47}(,[A-Z][A-Z0-9_]{1,47})*)?$'),
	CONSTRAINT "AppointmentAllocation_basis_check" CHECK ("capacityBasis" IN ('DECLARED_CAPACITY', 'MEMBER_HOURS', 'DAILY_COUNT', 'NONE')),
	CONSTRAINT "AppointmentAllocation_window_check" CHECK ("capacityWindowDays" IS NULL OR "capacityWindowDays" BETWEEN 1 AND 366)
);
--> statement-breakpoint
CREATE TABLE "AppointmentRequestAction" (
	"id" text PRIMARY KEY NOT NULL,
	"structureId" text NOT NULL,
	"appointmentId" text NOT NULL,
	"kind" text NOT NULL,
	"actorProUserId" text,
	"reasonCode" text,
	"citizenExplanationCode" text,
	"citizenExtraSealed" text,
	"internalNoteSealed" text,
	"targetProUserId" text,
	"proposedStartAt" timestamp (3),
	"proposedEndAt" timestamp (3),
	"referralKind" text,
	"referralId" text,
	"requiresCitizenConfirmation" boolean DEFAULT false NOT NULL,
	"fromStatus" text,
	"toStatus" text,
	"idempotencyKey" text NOT NULL,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	CONSTRAINT "AppointmentRequestAction_kind_check" CHECK ("kind" IN ('ACCEPT', 'REASSIGN_INTERNAL', 'PROPOSE_TRANSFER', 'REQUEST_CLARIFICATION', 'PROPOSE_SLOT', 'REFUSE')),
	CONSTRAINT "AppointmentRequestAction_reason_format_check" CHECK (("reasonCode" IS NULL OR "reasonCode" ~ '^[A-Z][A-Z0-9_]{1,63}$') AND ("citizenExplanationCode" IS NULL OR "citizenExplanationCode" ~ '^[A-Z][A-Z0-9_]{1,63}$')),
	CONSTRAINT "AppointmentRequestAction_refusal_check" CHECK ("kind" <> 'REFUSE' OR ("reasonCode" IS NOT NULL AND "citizenExplanationCode" IS NOT NULL AND ("reasonCode" <> 'OTHER' OR "citizenExtraSealed" IS NOT NULL))),
	CONSTRAINT "AppointmentRequestAction_sealed_check" CHECK (("citizenExtraSealed" IS NULL OR "citizenExtraSealed" LIKE 'v2:%') AND ("internalNoteSealed" IS NULL OR "internalNoteSealed" LIKE 'v2:%')),
	CONSTRAINT "AppointmentRequestAction_reassign_check" CHECK (("kind" = 'REASSIGN_INTERNAL') = ("targetProUserId" IS NOT NULL)),
	CONSTRAINT "AppointmentRequestAction_slot_check" CHECK (("kind" = 'PROPOSE_SLOT') = ("proposedStartAt" IS NOT NULL) AND ("proposedEndAt" IS NULL OR ("proposedStartAt" IS NOT NULL AND "proposedEndAt" > "proposedStartAt"))),
	CONSTRAINT "AppointmentRequestAction_transfer_check" CHECK (("kind" = 'PROPOSE_TRANSFER') = ("referralKind" IS NOT NULL) AND ("referralKind" IS NULL) = ("referralId" IS NULL) AND ("referralKind" IS NULL OR "referralKind" IN ('REFERRAL', 'SOCIAL_REFERRAL'))),
	CONSTRAINT "AppointmentRequestAction_idempotency_check" CHECK (char_length("idempotencyKey") BETWEEN 8 AND 128)
);
--> statement-breakpoint
CREATE TABLE "AppointmentResource" (
	"appointmentId" text NOT NULL,
	"resourceId" text NOT NULL,
	"structureId" text NOT NULL,
	"unitsReserved" integer DEFAULT 1 NOT NULL,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) NOT NULL,
	CONSTRAINT "AppointmentResource_pkey" PRIMARY KEY("appointmentId","resourceId"),
	CONSTRAINT "AppointmentResource_units_check" CHECK ("unitsReserved" BETWEEN 1 AND 1000)
);
--> statement-breakpoint
CREATE TABLE "OrgUnit" (
	"id" text PRIMARY KEY NOT NULL,
	"structureId" text NOT NULL,
	"parentId" text,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"siret" text,
	"finessEt" text,
	"isActive" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) NOT NULL,
	CONSTRAINT "OrgUnit_kind_check" CHECK ("kind" IN ('ESTABLISHMENT', 'SITE', 'SERVICE', 'TEAM')),
	CONSTRAINT "OrgUnit_name_check" CHECK (char_length("name") BETWEEN 1 AND 160),
	CONSTRAINT "OrgUnit_not_self_check" CHECK ("parentId" IS NULL OR "parentId" <> "id"),
	CONSTRAINT "OrgUnit_siret_check" CHECK ("siret" IS NULL OR "siret" ~ '^[0-9]{14}$'),
	CONSTRAINT "OrgUnit_finess_check" CHECK ("finessEt" IS NULL OR "finessEt" ~ '^[0-9][0-9AB][0-9]{7}$')
);
--> statement-breakpoint
CREATE TABLE "OrgUnitMember" (
	"id" text PRIMARY KEY NOT NULL,
	"structureId" text NOT NULL,
	"orgUnitId" text NOT NULL,
	"proUserId" text NOT NULL,
	"roleInUnit" text DEFAULT 'MEMBER' NOT NULL,
	"assignmentKind" text DEFAULT 'PERMANENT' NOT NULL,
	"replacesProUserId" text,
	"validFrom" timestamp (3) DEFAULT now() NOT NULL,
	"validTo" timestamp (3),
	"createdByProUserId" text,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) NOT NULL,
	CONSTRAINT "OrgUnitMember_role_check" CHECK ("roleInUnit" IN ('MEMBER', 'COORDINATOR', 'MANAGER')),
	CONSTRAINT "OrgUnitMember_kind_check" CHECK ("assignmentKind" IN ('PERMANENT', 'TEMPORARY', 'REPLACEMENT')),
	CONSTRAINT "OrgUnitMember_window_check" CHECK (("validTo" IS NULL OR "validTo" > "validFrom") AND ("assignmentKind" = 'PERMANENT' OR "validTo" IS NOT NULL)),
	CONSTRAINT "OrgUnitMember_not_self_check" CHECK ("replacesProUserId" IS NULL OR "replacesProUserId" <> "proUserId")
);
--> statement-breakpoint
CREATE TABLE "OutcomeObservation" (
	"id" text PRIMARY KEY NOT NULL,
	"structureId" text NOT NULL,
	"caseId" text NOT NULL,
	"episodeId" text,
	"goalKey" text,
	"dimension" text NOT NULL,
	"valueCode" text NOT NULL,
	"source" text NOT NULL,
	"sourceRef" text,
	"definitionVersion" text NOT NULL,
	"observedAt" timestamp (3) NOT NULL,
	"recordedByProUserId" text,
	"correctionOfId" text,
	"correctionReasonCode" text,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	CONSTRAINT "OutcomeObservation_dimension_check" CHECK ("dimension" IN ('NEED_GOAL', 'REFERRAL', 'SERVICE_DELIVERED', 'APPLICATION', 'OFFICIAL_RESPONSE', 'CITIZEN_REPORTED_RECEIPT', 'GOAL_ACHIEVEMENT', 'CLOSURE_REASON', 'CITIZEN_FEEDBACK')),
	CONSTRAINT "OutcomeObservation_source_check" CHECK ("source" IN ('CITIZEN', 'PROFESSIONAL', 'OFFICIAL', 'PARTNER', 'SYSTEM')),
	CONSTRAINT "OutcomeObservation_codes_check" CHECK ("valueCode" ~ '^[A-Z][A-Z0-9_]{1,47}$' AND "definitionVersion" ~ '^[A-Za-z0-9_.-]{1,32}$' AND ("sourceRef" IS NULL OR "sourceRef" ~ '^[a-z_]{2,32}:[A-Za-z0-9-]{1,64}$')),
	CONSTRAINT "OutcomeObservation_correction_check" CHECK (("correctionOfId" IS NULL) = ("correctionReasonCode" IS NULL) AND ("correctionReasonCode" IS NULL OR "correctionReasonCode" ~ '^[A-Z][A-Z0-9_]{1,63}$') AND ("correctionOfId" IS NULL OR "correctionOfId" <> "id") AND ("goalKey" IS NULL OR "goalKey" ~ '^[A-Za-z0-9-]{8,64}$'))
);
--> statement-breakpoint
CREATE TABLE "ProCaseAppointmentLink" (
	"id" text PRIMARY KEY NOT NULL,
	"structureId" text NOT NULL,
	"caseId" text NOT NULL,
	"appointmentId" text NOT NULL,
	"episodeId" text,
	"linkKind" text DEFAULT 'FOLLOW_UP' NOT NULL,
	"linkedByProUserId" text,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) NOT NULL,
	CONSTRAINT "ProCaseAppointmentLink_kind_check" CHECK ("linkKind" IN ('INTAKE', 'FOLLOW_UP', 'REVIEW', 'OTHER'))
);
--> statement-breakpoint
CREATE TABLE "ProCaseContact" (
	"id" text PRIMARY KEY NOT NULL,
	"structureId" text NOT NULL,
	"caseId" text NOT NULL,
	"episodeId" text,
	"appointmentId" text,
	"channel" text NOT NULL,
	"purposeCode" text NOT NULL,
	"attendance" text DEFAULT 'HELD' NOT NULL,
	"occurredAt" timestamp (3) NOT NULL,
	"durationMinutes" integer,
	"visibility" text DEFAULT 'INTERNAL' NOT NULL,
	"summarySealed" text,
	"correctionOfContactId" text,
	"correctionReasonCode" text,
	"authorProUserId" text,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	CONSTRAINT "ProCaseContact_channel_check" CHECK ("channel" IN ('IN_PERSON', 'PHONE', 'VIDEO', 'EMAIL', 'MESSAGE', 'HOME_VISIT', 'LETTER', 'OTHER')),
	CONSTRAINT "ProCaseContact_attendance_check" CHECK ("attendance" IN ('HELD', 'NO_SHOW', 'CANCELLED_BY_PERSON', 'CANCELLED_BY_STRUCTURE')),
	CONSTRAINT "ProCaseContact_visibility_check" CHECK ("visibility" IN ('INTERNAL', 'CITIZEN')),
	CONSTRAINT "ProCaseContact_codes_check" CHECK ("purposeCode" ~ '^[A-Z][A-Z0-9_]{1,63}$' AND ("correctionOfContactId" IS NULL) = ("correctionReasonCode" IS NULL) AND ("correctionReasonCode" IS NULL OR "correctionReasonCode" ~ '^[A-Z][A-Z0-9_]{1,63}$')),
	CONSTRAINT "ProCaseContact_duration_check" CHECK ("durationMinutes" IS NULL OR "durationMinutes" BETWEEN 0 AND 1440),
	CONSTRAINT "ProCaseContact_sealed_check" CHECK ("summarySealed" IS NULL OR "summarySealed" LIKE 'v2:%')
);
--> statement-breakpoint
CREATE TABLE "ProCaseDocument" (
	"id" text PRIMARY KEY NOT NULL,
	"structureId" text NOT NULL,
	"caseId" text NOT NULL,
	"episodeId" text,
	"documentTypeCode" text NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"withdrawnAt" timestamp (3),
	"withdrawnReasonCode" text,
	"createdByProUserId" text,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) NOT NULL,
	CONSTRAINT "ProCaseDocument_type_check" CHECK ("documentTypeCode" ~ '^[A-Z][A-Z0-9_]{1,63}$'),
	CONSTRAINT "ProCaseDocument_status_check" CHECK ("status" IN ('ACTIVE', 'WITHDRAWN', 'ARCHIVED') AND ("status" = 'WITHDRAWN') = ("withdrawnAt" IS NOT NULL) AND ("withdrawnAt" IS NULL) = ("withdrawnReasonCode" IS NULL) AND ("withdrawnReasonCode" IS NULL OR "withdrawnReasonCode" ~ '^[A-Z][A-Z0-9_]{1,63}$'))
);
--> statement-breakpoint
CREATE TABLE "ProCaseDocumentVersion" (
	"id" text PRIMARY KEY NOT NULL,
	"structureId" text NOT NULL,
	"documentId" text NOT NULL,
	"versionNumber" integer NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"templateKey" text NOT NULL,
	"templateVersion" text NOT NULL,
	"prefillProvenance" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"bodyStorageKey" text,
	"contentSha256" text,
	"byteLength" integer,
	"mimeType" text,
	"amendmentReasonCode" text,
	"authorProUserId" text,
	"reviewedByProUserId" text,
	"finalisedByProUserId" text,
	"finalisedAt" timestamp (3),
	"sharedAt" timestamp (3),
	"supersededAt" timestamp (3),
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) NOT NULL,
	CONSTRAINT "ProCaseDocumentVersion_status_check" CHECK ("status" IN ('DRAFT', 'IN_REVIEW', 'FINALISED', 'SHARED', 'SUPERSEDED') AND "versionNumber" >= 1),
	CONSTRAINT "ProCaseDocumentVersion_final_check" CHECK (("status" IN ('FINALISED', 'SHARED', 'SUPERSEDED')) = ("finalisedAt" IS NOT NULL) AND ("finalisedAt" IS NULL OR ("bodyStorageKey" IS NOT NULL AND "contentSha256" IS NOT NULL)) AND ("status" <> 'SHARED' OR "sharedAt" IS NOT NULL) AND (("status" = 'SUPERSEDED') = ("supersededAt" IS NOT NULL))),
	CONSTRAINT "ProCaseDocumentVersion_content_check" CHECK (("contentSha256" IS NULL OR "contentSha256" ~ '^[0-9a-f]{64}$') AND ("byteLength" IS NULL OR "byteLength" >= 0) AND ("bodyStorageKey" IS NULL OR char_length("bodyStorageKey") BETWEEN 8 AND 512) AND ("mimeType" IS NULL OR "mimeType" ~ '^[a-z]+/[a-z0-9.+-]+$')),
	CONSTRAINT "ProCaseDocumentVersion_template_check" CHECK ("templateKey" ~ '^[a-z][a-z0-9_.-]{1,63}$' AND "templateVersion" ~ '^[A-Za-z0-9_.-]{1,32}$' AND jsonb_typeof("prefillProvenance") = 'array' AND ("amendmentReasonCode" IS NULL OR "amendmentReasonCode" ~ '^[A-Z][A-Z0-9_]{1,63}$'))
);
--> statement-breakpoint
CREATE TABLE "ProCaseEpisode" (
	"id" text PRIMARY KEY NOT NULL,
	"structureId" text NOT NULL,
	"caseId" text NOT NULL,
	"sequence" integer NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'PROPOSED' NOT NULL,
	"previousEpisodeId" text,
	"sourceAppointmentId" text,
	"nextStepCode" text,
	"citizenDecision" text DEFAULT 'NOT_ASKED' NOT NULL,
	"citizenDecisionAt" timestamp (3),
	"openedByProUserId" text,
	"openedAt" timestamp (3) DEFAULT now() NOT NULL,
	"closedAt" timestamp (3),
	"closureReasonCode" text,
	"idempotencyKey" text,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) NOT NULL,
	CONSTRAINT "ProCaseEpisode_kind_check" CHECK ("kind" IN ('TRIAGE', 'ONE_OFF', 'FOLLOW_UP', 'ONGOING')),
	CONSTRAINT "ProCaseEpisode_status_check" CHECK ("status" IN ('PROPOSED', 'ACTIVE', 'PAUSED', 'CLOSED')),
	CONSTRAINT "ProCaseEpisode_decision_check" CHECK ("citizenDecision" IN ('NOT_ASKED', 'ACCEPTED', 'DECLINED', 'UNKNOWN') AND (("citizenDecision" IN ('ACCEPTED', 'DECLINED')) = ("citizenDecisionAt" IS NOT NULL))),
	CONSTRAINT "ProCaseEpisode_closed_check" CHECK (("status" = 'CLOSED') = ("closedAt" IS NOT NULL) AND ("status" <> 'CLOSED' OR "closureReasonCode" IS NOT NULL)),
	CONSTRAINT "ProCaseEpisode_codes_check" CHECK (("nextStepCode" IS NULL OR "nextStepCode" ~ '^[A-Z][A-Z0-9_]{1,63}$') AND ("closureReasonCode" IS NULL OR "closureReasonCode" ~ '^[A-Z][A-Z0-9_]{1,63}$')),
	CONSTRAINT "ProCaseEpisode_sequence_check" CHECK ("sequence" >= 1 AND ("previousEpisodeId" IS NULL OR "previousEpisodeId" <> "id"))
);
--> statement-breakpoint
CREATE TABLE "ProCaseGoal" (
	"id" text PRIMARY KEY NOT NULL,
	"structureId" text NOT NULL,
	"caseId" text NOT NULL,
	"episodeId" text,
	"goalKey" text NOT NULL,
	"version" integer NOT NULL,
	"domainCode" text,
	"labelSealed" text NOT NULL,
	"status" text NOT NULL,
	"statusReasonCode" text,
	"citizenAgreement" text DEFAULT 'NOT_ASKED' NOT NULL,
	"citizenCommentSealed" text,
	"dueAt" timestamp (3),
	"authorProUserId" text,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	CONSTRAINT "ProCaseGoal_key_check" CHECK ("goalKey" ~ '^[A-Za-z0-9-]{8,64}$' AND "version" >= 1),
	CONSTRAINT "ProCaseGoal_status_check" CHECK ("status" IN ('PROPOSED', 'ACTIVE', 'PAUSED', 'MET', 'PARTIALLY_MET', 'NOT_MET', 'ABANDONED', 'UNKNOWN')),
	CONSTRAINT "ProCaseGoal_agreement_check" CHECK ("citizenAgreement" IN ('NOT_ASKED', 'AGREED', 'DISAGREED', 'UNKNOWN')),
	CONSTRAINT "ProCaseGoal_codes_check" CHECK (("statusReasonCode" IS NULL OR "statusReasonCode" ~ '^[A-Z][A-Z0-9_]{1,63}$') AND ("domainCode" IS NULL OR "domainCode" ~ '^[a-z0-9][a-z0-9_.-]{0,63}$')),
	CONSTRAINT "ProCaseGoal_sealed_check" CHECK ("labelSealed" LIKE 'v2:%' AND ("citizenCommentSealed" IS NULL OR "citizenCommentSealed" LIKE 'v2:%'))
);
--> statement-breakpoint
CREATE TABLE "ProTask" (
	"id" text PRIMARY KEY NOT NULL,
	"structureId" text NOT NULL,
	"caseId" text,
	"episodeId" text,
	"goalKey" text,
	"appointmentId" text,
	"referralId" text,
	"socialReferralId" text,
	"taskTypeCode" text NOT NULL,
	"detailSealed" text,
	"assigneeKind" text NOT NULL,
	"assigneeProUserId" text,
	"assigneeOrgUnitId" text,
	"assigneeStructureId" text,
	"parcoursItemId" text,
	"status" text DEFAULT 'OPEN' NOT NULL,
	"priority" text DEFAULT 'NORMAL' NOT NULL,
	"dueAt" timestamp (3),
	"snoozedUntil" timestamp (3),
	"recurrence" text,
	"dependsOnTaskId" text,
	"completedAt" timestamp (3),
	"completedByProUserId" text,
	"completionEvidenceRef" text,
	"createdByProUserId" text,
	"idempotencyKey" text,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) NOT NULL,
	CONSTRAINT "ProTask_type_check" CHECK ("taskTypeCode" ~ '^[A-Z][A-Z0-9_]{1,63}$'),
	CONSTRAINT "ProTask_sealed_check" CHECK ("detailSealed" IS NULL OR "detailSealed" LIKE 'v2:%'),
	CONSTRAINT "ProTask_assignee_check" CHECK ("assigneeKind" IN ('PROFESSIONAL', 'TEAM', 'CITIZEN', 'PARTNER') AND ("assigneeKind" <> 'TEAM' OR "assigneeOrgUnitId" IS NOT NULL) AND ("assigneeKind" <> 'CITIZEN' OR "caseId" IS NOT NULL) AND ("parcoursItemId" IS NULL OR "assigneeKind" = 'CITIZEN')),
	CONSTRAINT "ProTask_status_check" CHECK ("status" IN ('OPEN', 'IN_PROGRESS', 'WAITING', 'DONE', 'CANCELLED') AND ("status" = 'DONE') = ("completedAt" IS NOT NULL)),
	CONSTRAINT "ProTask_priority_check" CHECK ("priority" IN ('LOW', 'NORMAL', 'HIGH')),
	CONSTRAINT "ProTask_recurrence_check" CHECK ("recurrence" IS NULL OR "recurrence" ~ '^P[1-9][0-9]{0,2}[DWM]$'),
	CONSTRAINT "ProTask_depends_check" CHECK ("dependsOnTaskId" IS NULL OR "dependsOnTaskId" <> "id"),
	CONSTRAINT "ProTask_evidence_check" CHECK ("completionEvidenceRef" IS NULL OR "completionEvidenceRef" ~ '^[a-z_]{2,32}:[A-Za-z0-9-]{1,64}$'),
	CONSTRAINT "ProTask_episode_check" CHECK (("episodeId" IS NULL OR "caseId" IS NOT NULL) AND ("goalKey" IS NULL OR "caseId" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "ProUserFunction" (
	"id" text PRIMARY KEY NOT NULL,
	"structureId" text NOT NULL,
	"proUserId" text NOT NULL,
	"functionCode" text NOT NULL,
	"libraryVersion" text NOT NULL,
	"isPrimary" boolean DEFAULT false NOT NULL,
	"confirmedByProUserId" text,
	"confirmedAt" timestamp (3),
	"validFrom" timestamp (3) DEFAULT now() NOT NULL,
	"validTo" timestamp (3),
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) NOT NULL,
	CONSTRAINT "ProUserFunction_code_check" CHECK ("functionCode" ~ '^[a-z][a-z0-9_.-]{1,63}$'),
	CONSTRAINT "ProUserFunction_library_check" CHECK ("libraryVersion" ~ '^[a-z0-9][a-z0-9_.-]{0,63}$'),
	CONSTRAINT "ProUserFunction_window_check" CHECK ("validTo" IS NULL OR "validTo" > "validFrom")
);
--> statement-breakpoint
CREATE TABLE "ProWorkspacePreference" (
	"proUserId" text PRIMARY KEY NOT NULL,
	"structureId" text NOT NULL,
	"templateKey" text,
	"templateVersion" text,
	"layout" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"savedViews" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) NOT NULL,
	CONSTRAINT "ProWorkspacePreference_template_check" CHECK (("templateKey" IS NULL) = ("templateVersion" IS NULL) AND ("templateKey" IS NULL OR "templateKey" ~ '^[a-z][a-z0-9_.-]{1,63}$')),
	CONSTRAINT "ProWorkspacePreference_shape_check" CHECK (jsonb_typeof("layout") = 'object' AND jsonb_typeof("savedViews") = 'array' AND octet_length("layout"::text) <= 16384 AND octet_length("savedViews"::text) <= 32768)
);
--> statement-breakpoint
CREATE TABLE "ServiceWaitlistEntry" (
	"id" text PRIMARY KEY NOT NULL,
	"structureId" text NOT NULL,
	"serviceId" text NOT NULL,
	"citizenUserId" text NOT NULL,
	"status" text DEFAULT 'OPEN' NOT NULL,
	"createdVia" text NOT NULL,
	"optInAt" timestamp (3) NOT NULL,
	"noticeVersion" text NOT NULL,
	"expiresAt" timestamp (3) NOT NULL,
	"offeredAppointmentId" text,
	"offeredAt" timestamp (3),
	"offerExpiresAt" timestamp (3),
	"offerCount" integer DEFAULT 0 NOT NULL,
	"respondedAt" timestamp (3),
	"closedAt" timestamp (3),
	"closeReasonCode" text,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) NOT NULL,
	CONSTRAINT "ServiceWaitlistEntry_status_check" CHECK ("status" IN ('OPEN', 'OFFERED', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'CANCELLED')),
	CONSTRAINT "ServiceWaitlistEntry_via_check" CHECK ("createdVia" IN ('CITIZEN_ONLINE', 'ASSISTED_BY_PROFESSIONAL')),
	CONSTRAINT "ServiceWaitlistEntry_offer_check" CHECK ("status" <> 'OFFERED' OR ("offeredAppointmentId" IS NOT NULL AND "offeredAt" IS NOT NULL AND "offerExpiresAt" IS NOT NULL AND "offerExpiresAt" > "offeredAt")),
	CONSTRAINT "ServiceWaitlistEntry_closed_check" CHECK (("status" IN ('OPEN', 'OFFERED')) = ("closedAt" IS NULL) AND ("status" NOT IN ('ACCEPTED', 'DECLINED') OR "respondedAt" IS NOT NULL)),
	CONSTRAINT "ServiceWaitlistEntry_dates_check" CHECK ("expiresAt" > "optInAt" AND "offerCount" >= 0 AND ("closeReasonCode" IS NULL OR "closeReasonCode" ~ '^[A-Z][A-Z0-9_]{1,63}$'))
);
--> statement-breakpoint
CREATE TABLE "StructureResource" (
	"id" text PRIMARY KEY NOT NULL,
	"structureId" text NOT NULL,
	"orgUnitId" text,
	"kind" text NOT NULL,
	"label" text NOT NULL,
	"capacity" integer DEFAULT 1 NOT NULL,
	"languageCodes" text[] DEFAULT ARRAY[]::text[] NOT NULL,
	"stepFreeAccess" boolean DEFAULT false NOT NULL,
	"isActive" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) NOT NULL,
	CONSTRAINT "StructureResource_kind_check" CHECK ("kind" IN ('ROOM', 'INTERPRETER', 'EQUIPMENT', 'VEHICLE', 'OTHER')),
	CONSTRAINT "StructureResource_label_check" CHECK (char_length("label") BETWEEN 1 AND 120),
	CONSTRAINT "StructureResource_capacity_check" CHECK ("capacity" BETWEEN 1 AND 1000),
	CONSTRAINT "StructureResource_languages_check" CHECK (array_to_string("languageCodes", ',') ~ '^([a-z]{2,3}(,[a-z]{2,3})*)?$')
);
--> statement-breakpoint
-- 2. targets of the tenant-bound composite foreign keys on four EXISTING tables (additive unique indexes: "id" is already unique, so they cannot fail)
CREATE UNIQUE INDEX "ProAppointment_id_structure_key" ON "ProAppointment" USING btree ("id","structureId");--> statement-breakpoint
CREATE UNIQUE INDEX "ProCase_id_structure_key" ON "ProCase" USING btree ("id","structureId");--> statement-breakpoint
CREATE UNIQUE INDEX "ProRdvService_id_structure_key" ON "ProRdvService" USING btree ("id","structureId");--> statement-breakpoint
CREATE UNIQUE INDEX "ProUser_id_structure_key" ON "ProUser" USING btree ("id","structureId");--> statement-breakpoint
-- 3. indexes of the new tables (before the foreign keys: the composite keys reference the (id, structureId) / (id, caseId) unique indexes)
CREATE INDEX "AcknowledgementEvent_request_idx" ON "AcknowledgementEvent" USING btree ("requestId","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "AcknowledgementRequest_nonce_key" ON "AcknowledgementRequest" USING btree ("nonceHash");--> statement-breakpoint
CREATE UNIQUE INDEX "AcknowledgementRequest_live_signer_key" ON "AcknowledgementRequest" USING btree ("documentVersionId","signerOrder") WHERE "status" IN ('PENDING', 'ACKNOWLEDGED');--> statement-breakpoint
CREATE INDEX "AcknowledgementRequest_case_idx" ON "AcknowledgementRequest" USING btree ("caseId");--> statement-breakpoint
CREATE INDEX "AcknowledgementRequest_citizen_idx" ON "AcknowledgementRequest" USING btree ("signerCitizenUserId");--> statement-breakpoint
CREATE INDEX "AppointmentAllocation_appointment_idx" ON "AppointmentAllocation" USING btree ("appointmentId","createdAt");--> statement-breakpoint
CREATE INDEX "AppointmentAllocation_structure_idx" ON "AppointmentAllocation" USING btree ("structureId","createdAt");--> statement-breakpoint
CREATE INDEX "AppointmentAllocation_chosen_idx" ON "AppointmentAllocation" USING btree ("chosenProUserId","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "AppointmentRequestAction_idempotency_key" ON "AppointmentRequestAction" USING btree ("appointmentId","idempotencyKey");--> statement-breakpoint
CREATE INDEX "AppointmentRequestAction_appointment_idx" ON "AppointmentRequestAction" USING btree ("appointmentId","createdAt");--> statement-breakpoint
CREATE INDEX "AppointmentRequestAction_structure_kind_idx" ON "AppointmentRequestAction" USING btree ("structureId","kind","createdAt");--> statement-breakpoint
CREATE INDEX "AppointmentResource_resource_idx" ON "AppointmentResource" USING btree ("resourceId");--> statement-breakpoint
CREATE UNIQUE INDEX "OrgUnit_id_structure_key" ON "OrgUnit" USING btree ("id","structureId");--> statement-breakpoint
CREATE INDEX "OrgUnit_structure_parent_idx" ON "OrgUnit" USING btree ("structureId","parentId");--> statement-breakpoint
CREATE INDEX "OrgUnitMember_unit_idx" ON "OrgUnitMember" USING btree ("orgUnitId","validTo");--> statement-breakpoint
CREATE INDEX "OrgUnitMember_member_idx" ON "OrgUnitMember" USING btree ("proUserId");--> statement-breakpoint
CREATE UNIQUE INDEX "OrgUnitMember_open_permanent_key" ON "OrgUnitMember" USING btree ("orgUnitId","proUserId") WHERE "assignmentKind" = 'PERMANENT' AND "validTo" IS NULL;--> statement-breakpoint
CREATE INDEX "OutcomeObservation_case_idx" ON "OutcomeObservation" USING btree ("caseId","dimension","observedAt");--> statement-breakpoint
CREATE INDEX "OutcomeObservation_structure_idx" ON "OutcomeObservation" USING btree ("structureId","dimension","observedAt");--> statement-breakpoint
CREATE UNIQUE INDEX "ProCaseAppointmentLink_key" ON "ProCaseAppointmentLink" USING btree ("caseId","appointmentId");--> statement-breakpoint
CREATE INDEX "ProCaseAppointmentLink_appointment_idx" ON "ProCaseAppointmentLink" USING btree ("appointmentId");--> statement-breakpoint
CREATE INDEX "ProCaseContact_case_idx" ON "ProCaseContact" USING btree ("caseId","occurredAt");--> statement-breakpoint
CREATE INDEX "ProCaseContact_structure_idx" ON "ProCaseContact" USING btree ("structureId","occurredAt");--> statement-breakpoint
CREATE UNIQUE INDEX "ProCaseDocument_id_structure_key" ON "ProCaseDocument" USING btree ("id","structureId");--> statement-breakpoint
CREATE INDEX "ProCaseDocument_case_idx" ON "ProCaseDocument" USING btree ("caseId");--> statement-breakpoint
CREATE UNIQUE INDEX "ProCaseDocumentVersion_id_structure_key" ON "ProCaseDocumentVersion" USING btree ("id","structureId");--> statement-breakpoint
CREATE UNIQUE INDEX "ProCaseDocumentVersion_number_key" ON "ProCaseDocumentVersion" USING btree ("documentId","versionNumber");--> statement-breakpoint
CREATE UNIQUE INDEX "ProCaseDocumentVersion_one_current_key" ON "ProCaseDocumentVersion" USING btree ("documentId") WHERE "status" IN ('FINALISED', 'SHARED');--> statement-breakpoint
CREATE UNIQUE INDEX "ProCaseDocumentVersion_one_draft_key" ON "ProCaseDocumentVersion" USING btree ("documentId") WHERE "status" IN ('DRAFT', 'IN_REVIEW');--> statement-breakpoint
CREATE UNIQUE INDEX "ProCaseEpisode_id_structure_key" ON "ProCaseEpisode" USING btree ("id","structureId");--> statement-breakpoint
CREATE UNIQUE INDEX "ProCaseEpisode_id_case_key" ON "ProCaseEpisode" USING btree ("id","caseId");--> statement-breakpoint
CREATE UNIQUE INDEX "ProCaseEpisode_sequence_key" ON "ProCaseEpisode" USING btree ("caseId","sequence");--> statement-breakpoint
CREATE UNIQUE INDEX "ProCaseEpisode_idempotency_key" ON "ProCaseEpisode" USING btree ("caseId","idempotencyKey");--> statement-breakpoint
CREATE UNIQUE INDEX "ProCaseEpisode_live_kind_key" ON "ProCaseEpisode" USING btree ("caseId","kind") WHERE "status" IN ('PROPOSED', 'ACTIVE', 'PAUSED');--> statement-breakpoint
CREATE INDEX "ProCaseEpisode_structure_status_idx" ON "ProCaseEpisode" USING btree ("structureId","status");--> statement-breakpoint
CREATE UNIQUE INDEX "ProCaseGoal_version_key" ON "ProCaseGoal" USING btree ("caseId","goalKey","version");--> statement-breakpoint
CREATE INDEX "ProCaseGoal_episode_idx" ON "ProCaseGoal" USING btree ("episodeId");--> statement-breakpoint
CREATE UNIQUE INDEX "ProTask_idempotency_key" ON "ProTask" USING btree ("structureId","idempotencyKey");--> statement-breakpoint
CREATE INDEX "ProTask_structure_status_due_idx" ON "ProTask" USING btree ("structureId","status","dueAt");--> statement-breakpoint
CREATE INDEX "ProTask_assignee_status_idx" ON "ProTask" USING btree ("assigneeProUserId","status");--> statement-breakpoint
CREATE INDEX "ProTask_team_status_idx" ON "ProTask" USING btree ("assigneeOrgUnitId","status");--> statement-breakpoint
CREATE INDEX "ProTask_case_idx" ON "ProTask" USING btree ("caseId");--> statement-breakpoint
CREATE UNIQUE INDEX "ProUserFunction_open_key" ON "ProUserFunction" USING btree ("proUserId","functionCode") WHERE "validTo" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ProUserFunction_primary_key" ON "ProUserFunction" USING btree ("proUserId") WHERE "isPrimary" AND "validTo" IS NULL;--> statement-breakpoint
CREATE INDEX "ProUserFunction_structure_code_idx" ON "ProUserFunction" USING btree ("structureId","functionCode");--> statement-breakpoint
CREATE UNIQUE INDEX "ServiceWaitlistEntry_live_key" ON "ServiceWaitlistEntry" USING btree ("serviceId","citizenUserId") WHERE "status" IN ('OPEN', 'OFFERED');--> statement-breakpoint
CREATE UNIQUE INDEX "ServiceWaitlistEntry_offer_key" ON "ServiceWaitlistEntry" USING btree ("offeredAppointmentId") WHERE "status" IN ('OFFERED', 'ACCEPTED');--> statement-breakpoint
CREATE INDEX "ServiceWaitlistEntry_queue_idx" ON "ServiceWaitlistEntry" USING btree ("structureId","serviceId","status","createdAt");--> statement-breakpoint
CREATE INDEX "ServiceWaitlistEntry_citizen_idx" ON "ServiceWaitlistEntry" USING btree ("citizenUserId");--> statement-breakpoint
CREATE UNIQUE INDEX "StructureResource_id_structure_key" ON "StructureResource" USING btree ("id","structureId");--> statement-breakpoint
CREATE UNIQUE INDEX "StructureResource_label_key" ON "StructureResource" USING btree ("structureId","kind","label");--> statement-breakpoint
-- 4. foreign keys (ON DELETE chosen per column: cascade with the parent, SET NULL for staff / optional pointers of mutable rows, NO ACTION where a
--    row must not vanish silently — units and resources are deactivated, not deleted; a whole structure or case still deletes in one statement)
ALTER TABLE "AcknowledgementEvent" ADD CONSTRAINT "AcknowledgementEvent_structure_fkey" FOREIGN KEY ("structureId") REFERENCES "public"."Structure"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "AcknowledgementEvent" ADD CONSTRAINT "AcknowledgementEvent_request_fkey" FOREIGN KEY ("requestId") REFERENCES "public"."AcknowledgementRequest"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "AcknowledgementRequest" ADD CONSTRAINT "AcknowledgementRequest_structure_fkey" FOREIGN KEY ("structureId") REFERENCES "public"."Structure"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "AcknowledgementRequest" ADD CONSTRAINT "AcknowledgementRequest_case_fkey" FOREIGN KEY ("caseId","structureId") REFERENCES "public"."ProCase"("id","structureId") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "AcknowledgementRequest" ADD CONSTRAINT "AcknowledgementRequest_version_fkey" FOREIGN KEY ("documentVersionId","structureId") REFERENCES "public"."ProCaseDocumentVersion"("id","structureId") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "AcknowledgementRequest" ADD CONSTRAINT "AcknowledgementRequest_citizen_fkey" FOREIGN KEY ("signerCitizenUserId") REFERENCES "public"."CitizenUser"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "AcknowledgementRequest" ADD CONSTRAINT "AcknowledgementRequest_pro_fkey" FOREIGN KEY ("signerProUserId") REFERENCES "public"."ProUser"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "AcknowledgementRequest" ADD CONSTRAINT "AcknowledgementRequest_creator_fkey" FOREIGN KEY ("createdByProUserId") REFERENCES "public"."ProUser"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "AppointmentAllocation" ADD CONSTRAINT "AppointmentAllocation_structure_fkey" FOREIGN KEY ("structureId") REFERENCES "public"."Structure"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "AppointmentAllocation" ADD CONSTRAINT "AppointmentAllocation_appointment_fkey" FOREIGN KEY ("appointmentId","structureId") REFERENCES "public"."ProAppointment"("id","structureId") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "AppointmentAllocation" ADD CONSTRAINT "AppointmentAllocation_supersedes_fkey" FOREIGN KEY ("supersedesAllocationId") REFERENCES "public"."AppointmentAllocation"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "AppointmentRequestAction" ADD CONSTRAINT "AppointmentRequestAction_structure_fkey" FOREIGN KEY ("structureId") REFERENCES "public"."Structure"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "AppointmentRequestAction" ADD CONSTRAINT "AppointmentRequestAction_appointment_fkey" FOREIGN KEY ("appointmentId","structureId") REFERENCES "public"."ProAppointment"("id","structureId") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "AppointmentResource" ADD CONSTRAINT "AppointmentResource_structure_fkey" FOREIGN KEY ("structureId") REFERENCES "public"."Structure"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "AppointmentResource" ADD CONSTRAINT "AppointmentResource_appointment_fkey" FOREIGN KEY ("appointmentId","structureId") REFERENCES "public"."ProAppointment"("id","structureId") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "AppointmentResource" ADD CONSTRAINT "AppointmentResource_resource_fkey" FOREIGN KEY ("resourceId","structureId") REFERENCES "public"."StructureResource"("id","structureId") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "OrgUnit" ADD CONSTRAINT "OrgUnit_structure_fkey" FOREIGN KEY ("structureId") REFERENCES "public"."Structure"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "OrgUnit" ADD CONSTRAINT "OrgUnit_parent_fkey" FOREIGN KEY ("parentId","structureId") REFERENCES "public"."OrgUnit"("id","structureId") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "OrgUnitMember" ADD CONSTRAINT "OrgUnitMember_structure_fkey" FOREIGN KEY ("structureId") REFERENCES "public"."Structure"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "OrgUnitMember" ADD CONSTRAINT "OrgUnitMember_unit_fkey" FOREIGN KEY ("orgUnitId","structureId") REFERENCES "public"."OrgUnit"("id","structureId") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "OrgUnitMember" ADD CONSTRAINT "OrgUnitMember_member_fkey" FOREIGN KEY ("proUserId","structureId") REFERENCES "public"."ProUser"("id","structureId") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "OrgUnitMember" ADD CONSTRAINT "OrgUnitMember_replaces_fkey" FOREIGN KEY ("replacesProUserId") REFERENCES "public"."ProUser"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "OrgUnitMember" ADD CONSTRAINT "OrgUnitMember_creator_fkey" FOREIGN KEY ("createdByProUserId") REFERENCES "public"."ProUser"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "OutcomeObservation" ADD CONSTRAINT "OutcomeObservation_structure_fkey" FOREIGN KEY ("structureId") REFERENCES "public"."Structure"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "OutcomeObservation" ADD CONSTRAINT "OutcomeObservation_case_fkey" FOREIGN KEY ("caseId","structureId") REFERENCES "public"."ProCase"("id","structureId") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "OutcomeObservation" ADD CONSTRAINT "OutcomeObservation_episode_fkey" FOREIGN KEY ("episodeId","caseId") REFERENCES "public"."ProCaseEpisode"("id","caseId") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "OutcomeObservation" ADD CONSTRAINT "OutcomeObservation_correction_fkey" FOREIGN KEY ("correctionOfId") REFERENCES "public"."OutcomeObservation"("id") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseAppointmentLink" ADD CONSTRAINT "ProCaseAppointmentLink_structure_fkey" FOREIGN KEY ("structureId") REFERENCES "public"."Structure"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseAppointmentLink" ADD CONSTRAINT "ProCaseAppointmentLink_case_fkey" FOREIGN KEY ("caseId","structureId") REFERENCES "public"."ProCase"("id","structureId") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseAppointmentLink" ADD CONSTRAINT "ProCaseAppointmentLink_appointment_fkey" FOREIGN KEY ("appointmentId","structureId") REFERENCES "public"."ProAppointment"("id","structureId") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseAppointmentLink" ADD CONSTRAINT "ProCaseAppointmentLink_episode_fkey" FOREIGN KEY ("episodeId","caseId") REFERENCES "public"."ProCaseEpisode"("id","caseId") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseAppointmentLink" ADD CONSTRAINT "ProCaseAppointmentLink_linker_fkey" FOREIGN KEY ("linkedByProUserId") REFERENCES "public"."ProUser"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseContact" ADD CONSTRAINT "ProCaseContact_structure_fkey" FOREIGN KEY ("structureId") REFERENCES "public"."Structure"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseContact" ADD CONSTRAINT "ProCaseContact_case_fkey" FOREIGN KEY ("caseId","structureId") REFERENCES "public"."ProCase"("id","structureId") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseContact" ADD CONSTRAINT "ProCaseContact_episode_fkey" FOREIGN KEY ("episodeId","caseId") REFERENCES "public"."ProCaseEpisode"("id","caseId") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseContact" ADD CONSTRAINT "ProCaseContact_correction_fkey" FOREIGN KEY ("correctionOfContactId") REFERENCES "public"."ProCaseContact"("id") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseDocument" ADD CONSTRAINT "ProCaseDocument_structure_fkey" FOREIGN KEY ("structureId") REFERENCES "public"."Structure"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseDocument" ADD CONSTRAINT "ProCaseDocument_case_fkey" FOREIGN KEY ("caseId","structureId") REFERENCES "public"."ProCase"("id","structureId") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseDocument" ADD CONSTRAINT "ProCaseDocument_episode_fkey" FOREIGN KEY ("episodeId","caseId") REFERENCES "public"."ProCaseEpisode"("id","caseId") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseDocument" ADD CONSTRAINT "ProCaseDocument_creator_fkey" FOREIGN KEY ("createdByProUserId") REFERENCES "public"."ProUser"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseDocumentVersion" ADD CONSTRAINT "ProCaseDocumentVersion_structure_fkey" FOREIGN KEY ("structureId") REFERENCES "public"."Structure"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseDocumentVersion" ADD CONSTRAINT "ProCaseDocumentVersion_document_fkey" FOREIGN KEY ("documentId","structureId") REFERENCES "public"."ProCaseDocument"("id","structureId") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseDocumentVersion" ADD CONSTRAINT "ProCaseDocumentVersion_author_fkey" FOREIGN KEY ("authorProUserId") REFERENCES "public"."ProUser"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseDocumentVersion" ADD CONSTRAINT "ProCaseDocumentVersion_reviewer_fkey" FOREIGN KEY ("reviewedByProUserId") REFERENCES "public"."ProUser"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseDocumentVersion" ADD CONSTRAINT "ProCaseDocumentVersion_finaliser_fkey" FOREIGN KEY ("finalisedByProUserId") REFERENCES "public"."ProUser"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseEpisode" ADD CONSTRAINT "ProCaseEpisode_structure_fkey" FOREIGN KEY ("structureId") REFERENCES "public"."Structure"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseEpisode" ADD CONSTRAINT "ProCaseEpisode_case_fkey" FOREIGN KEY ("caseId","structureId") REFERENCES "public"."ProCase"("id","structureId") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseEpisode" ADD CONSTRAINT "ProCaseEpisode_previous_fkey" FOREIGN KEY ("previousEpisodeId","caseId") REFERENCES "public"."ProCaseEpisode"("id","caseId") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseEpisode" ADD CONSTRAINT "ProCaseEpisode_appointment_fkey" FOREIGN KEY ("sourceAppointmentId") REFERENCES "public"."ProAppointment"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseEpisode" ADD CONSTRAINT "ProCaseEpisode_opener_fkey" FOREIGN KEY ("openedByProUserId") REFERENCES "public"."ProUser"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseGoal" ADD CONSTRAINT "ProCaseGoal_structure_fkey" FOREIGN KEY ("structureId") REFERENCES "public"."Structure"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseGoal" ADD CONSTRAINT "ProCaseGoal_case_fkey" FOREIGN KEY ("caseId","structureId") REFERENCES "public"."ProCase"("id","structureId") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProCaseGoal" ADD CONSTRAINT "ProCaseGoal_episode_fkey" FOREIGN KEY ("episodeId","caseId") REFERENCES "public"."ProCaseEpisode"("id","caseId") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProTask" ADD CONSTRAINT "ProTask_structure_fkey" FOREIGN KEY ("structureId") REFERENCES "public"."Structure"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProTask" ADD CONSTRAINT "ProTask_case_fkey" FOREIGN KEY ("caseId","structureId") REFERENCES "public"."ProCase"("id","structureId") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProTask" ADD CONSTRAINT "ProTask_episode_fkey" FOREIGN KEY ("episodeId","caseId") REFERENCES "public"."ProCaseEpisode"("id","caseId") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProTask" ADD CONSTRAINT "ProTask_appointment_fkey" FOREIGN KEY ("appointmentId") REFERENCES "public"."ProAppointment"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProTask" ADD CONSTRAINT "ProTask_referral_fkey" FOREIGN KEY ("referralId") REFERENCES "public"."Referral"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProTask" ADD CONSTRAINT "ProTask_social_referral_fkey" FOREIGN KEY ("socialReferralId") REFERENCES "public"."SocialReferral"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProTask" ADD CONSTRAINT "ProTask_assignee_fkey" FOREIGN KEY ("assigneeProUserId") REFERENCES "public"."ProUser"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProTask" ADD CONSTRAINT "ProTask_team_fkey" FOREIGN KEY ("assigneeOrgUnitId","structureId") REFERENCES "public"."OrgUnit"("id","structureId") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProTask" ADD CONSTRAINT "ProTask_partner_fkey" FOREIGN KEY ("assigneeStructureId") REFERENCES "public"."Structure"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProTask" ADD CONSTRAINT "ProTask_parcours_fkey" FOREIGN KEY ("parcoursItemId") REFERENCES "public"."ParcoursItem"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProTask" ADD CONSTRAINT "ProTask_depends_fkey" FOREIGN KEY ("dependsOnTaskId") REFERENCES "public"."ProTask"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProTask" ADD CONSTRAINT "ProTask_completer_fkey" FOREIGN KEY ("completedByProUserId") REFERENCES "public"."ProUser"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProTask" ADD CONSTRAINT "ProTask_creator_fkey" FOREIGN KEY ("createdByProUserId") REFERENCES "public"."ProUser"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProUserFunction" ADD CONSTRAINT "ProUserFunction_structure_fkey" FOREIGN KEY ("structureId") REFERENCES "public"."Structure"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProUserFunction" ADD CONSTRAINT "ProUserFunction_member_fkey" FOREIGN KEY ("proUserId","structureId") REFERENCES "public"."ProUser"("id","structureId") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProUserFunction" ADD CONSTRAINT "ProUserFunction_confirmer_fkey" FOREIGN KEY ("confirmedByProUserId") REFERENCES "public"."ProUser"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProWorkspacePreference" ADD CONSTRAINT "ProWorkspacePreference_structure_fkey" FOREIGN KEY ("structureId") REFERENCES "public"."Structure"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ProWorkspacePreference" ADD CONSTRAINT "ProWorkspacePreference_member_fkey" FOREIGN KEY ("proUserId","structureId") REFERENCES "public"."ProUser"("id","structureId") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ServiceWaitlistEntry" ADD CONSTRAINT "ServiceWaitlistEntry_structure_fkey" FOREIGN KEY ("structureId") REFERENCES "public"."Structure"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ServiceWaitlistEntry" ADD CONSTRAINT "ServiceWaitlistEntry_service_fkey" FOREIGN KEY ("serviceId","structureId") REFERENCES "public"."ProRdvService"("id","structureId") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ServiceWaitlistEntry" ADD CONSTRAINT "ServiceWaitlistEntry_citizen_fkey" FOREIGN KEY ("citizenUserId") REFERENCES "public"."CitizenUser"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "ServiceWaitlistEntry" ADD CONSTRAINT "ServiceWaitlistEntry_offer_fkey" FOREIGN KEY ("offeredAppointmentId") REFERENCES "public"."ProAppointment"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "StructureResource" ADD CONSTRAINT "StructureResource_structure_fkey" FOREIGN KEY ("structureId") REFERENCES "public"."Structure"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "StructureResource" ADD CONSTRAINT "StructureResource_unit_fkey" FOREIGN KEY ("orgUnitId","structureId") REFERENCES "public"."OrgUnit"("id","structureId") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
-- 5. append-only ledgers (function "ada_append_only" of 0022): UPDATE refused; DELETE only through the parent cascade or an approved purge
CREATE TRIGGER "AppointmentAllocation_append_only" BEFORE UPDATE ON "AppointmentAllocation" FOR EACH ROW EXECUTE FUNCTION "ada_append_only"();
--> statement-breakpoint
CREATE TRIGGER "AppointmentRequestAction_append_only" BEFORE UPDATE ON "AppointmentRequestAction" FOR EACH ROW EXECUTE FUNCTION "ada_append_only"();
--> statement-breakpoint
CREATE TRIGGER "ProCaseGoal_append_only" BEFORE UPDATE ON "ProCaseGoal" FOR EACH ROW EXECUTE FUNCTION "ada_append_only"();
--> statement-breakpoint
CREATE TRIGGER "ProCaseContact_append_only" BEFORE UPDATE ON "ProCaseContact" FOR EACH ROW EXECUTE FUNCTION "ada_append_only"();
--> statement-breakpoint
CREATE TRIGGER "AcknowledgementEvent_append_only" BEFORE UPDATE ON "AcknowledgementEvent" FOR EACH ROW EXECUTE FUNCTION "ada_append_only"();
--> statement-breakpoint
CREATE TRIGGER "OutcomeObservation_append_only" BEFORE UPDATE ON "OutcomeObservation" FOR EACH ROW EXECUTE FUNCTION "ada_append_only"();
--> statement-breakpoint
-- 6. a finalised document version is frozen: its content identity (storage key, hash, size, type, template, provenance, number, document, finalisation
--    time) can no longer change; only its lifecycle (SHARED, SUPERSEDED) moves. An amendment is a new version.
CREATE FUNCTION "ada_document_version_freeze"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF OLD."finalisedAt" IS NOT NULL AND (NEW."bodyStorageKey" IS DISTINCT FROM OLD."bodyStorageKey" OR NEW."contentSha256" IS DISTINCT FROM OLD."contentSha256"
     OR NEW."byteLength" IS DISTINCT FROM OLD."byteLength" OR NEW."mimeType" IS DISTINCT FROM OLD."mimeType" OR NEW."templateKey" IS DISTINCT FROM OLD."templateKey"
     OR NEW."templateVersion" IS DISTINCT FROM OLD."templateVersion" OR NEW."prefillProvenance" IS DISTINCT FROM OLD."prefillProvenance"
     OR NEW."versionNumber" IS DISTINCT FROM OLD."versionNumber" OR NEW."documentId" IS DISTINCT FROM OLD."documentId" OR NEW."finalisedAt" IS DISTINCT FROM OLD."finalisedAt") THEN
    RAISE EXCEPTION '% is frozen once finalised', TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END; $$;
--> statement-breakpoint
CREATE TRIGGER "ProCaseDocumentVersion_freeze" BEFORE UPDATE ON "ProCaseDocumentVersion" FOR EACH ROW EXECUTE FUNCTION "ada_document_version_freeze"();
--> statement-breakpoint
-- 7. WIDENING, NON-DESTRUCTIVE: the ProCaseEvent kind CHECK of 0022 is dropped and re-added with a strict SUPERSET of its 11 kinds (10 kinds added for
--    the episode, link, goal, task, contact, document, acknowledgement and outcome history). Every existing row satisfies it; nothing is rewritten.
--    "ProCase_status_check" and "ProCase_outcome_check" are deliberately NOT changed: the new lifecycle lives in ProCaseEpisode.
ALTER TABLE "ProCaseEvent" DROP CONSTRAINT IF EXISTS "ProCaseEvent_kind_check";
--> statement-breakpoint
ALTER TABLE "ProCaseEvent" ADD CONSTRAINT "ProCaseEvent_kind_check" CHECK ("kind" IN ('OPENED', 'STATUS', 'ASSIGNED', 'UNASSIGNED', 'HANDOVER', 'NOTE_INTERNAL', 'NOTE_CITIZEN', 'OUTCOME', 'CLOSED', 'REOPENED', 'REFERRAL', 'EPISODE_OPENED', 'EPISODE_STATUS', 'EPISODE_CLOSED', 'APPOINTMENT_LINKED', 'GOAL_VERSIONED', 'TASK', 'CONTACT_RECORDED', 'DOCUMENT_VERSION', 'ACKNOWLEDGEMENT', 'OUTCOME_OBSERVED'));
