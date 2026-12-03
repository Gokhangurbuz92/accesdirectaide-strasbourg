-- R12 (P8-SEL, owner decision 02/12/2026 D-2026-12-02-01 « Sélections » § 2: three usage contexts, retention, revocation; ADR in the decision file
-- CONTROL/master/completion/OWNER_DECISION_2026-12-02_PILOTAGE_SELECTIONS.md). ADDITIVE, plus ONE foreign-key action change:
--   "ProOrientationBasket"."mode"        RESOURCE (a general thematic collection: no person, no case, never transmitted) | INDIVIDUAL (ordinary unlinked
--                                        preparation, non-sensitive only) | PROTECTED (health / disability / special category, or linked to a dossier: the
--                                        working label and reasons go through the protected-record mechanism). Chosen at creation, never changed afterwards
--                                        (api/_services/orientation-basket.js). Backfill: a basket linked to a case, or holding a sensitive need code (SANTE,
--                                        HANDICAP, AUTONOMIE, SEJOUR), becomes PROTECTED; every other one INDIVIDUAL.
--   "ProOrientationBasket"."lastUsedAt"  the last SUBSTANTIVE use (create, update, add, item, remove, link, share, confirm_need — never a read): the anchor
--                                        of ORIENTATION_BASKET_ACTIVE_DAYS (365). Backfill: "updatedAt".
--   "ProOrientationBasket"."archivedAt"  set when the basket is archived, cleared when it is reopened: the anchor of ORIENTATION_BASKET_ARCHIVED_DAYS (90).
--   CHECKs: the mode vocabulary; a RESOURCE collection is never linked to a case.
--   "ProOrientationBasket_case_fkey" ON DELETE SET NULL → ON DELETE CASCADE: a basket linked to a case is deleted with the case (« do not merely detach the
--                                        case identifier while leaving personal information available »), never left with its private text and no case.
-- AMENDED before any application (R12 gaps, 02/12/2026; 0071 was applied nowhere): the new table "StructureLegalBasis" — the controller's declaration of
-- its legal basis per structure and capability (owner decision § 1 and § 2 Decision 1 / 2 C: « determined per organisation, never blanket », art. 6(1)
-- point e / c / f / b, the LIA reference when f, the art. 9(2) condition and its reference before PROTECTED selections; declaring administrator, date,
-- text version). One row per (structureId, capability); recorded by a structure administrator, never approved by ADA. Pilotage and Sélections refuse
-- real use until it exists (api/_services/legal-basis.js). Additive.
-- AMENDED again before any application (R12 anonymisation validation, 03/12/2026; 0071 still applied nowhere): the new table "PilotageAbsSnapshot" — the
-- ABS export of a (structure, quarter) frozen on its first delivery (AIPD R11-2-M § 12 residual risks 2 and 4: a late observation or an erasure must not
-- show as a difference between two exports of the same quarter). It holds the protected published lines only (classification ANONYMOUS_AGGREGATE; no
-- person key, no author); one row per (structure, quarter, schema); kept three years after frozenAt (owner decision 02/12/2026, D-2026-12-02-01 § 1:
-- anonymous historical snapshots; retention PILOTAGE_ABS_SNAPSHOT_DAYS); deleted with the structure. Additive.
-- AMENDED again before any application (D0303, 03/12/2026; 0071 still applied nowhere — not in Production): with its declaration the administrator
-- accepts FOR THE STRUCTURE the current structure conditions and annex 2E (art. 28, Pilotage and Sélections): "conditionsVersion", "annexVersion",
-- "acceptedByProUserId", "acceptedAt" (audit D0212_TEXT_CONFORMITY_AUDIT_2026-12-03 « Corrections needed » 3b). The gate refuses a declaration whose
-- accepted versions are not the current ones (403 LEGAL_BASIS_TERMS_NOT_ACCEPTED).
-- The three columns, the two CHECKs and the tables ARE declared in src/db/schema.ts (snapshot 0071). Rollback: drizzle/rollback/0071_down.sql (refused
-- while a RESOURCE collection, an unlinked PROTECTED selection, a legal-basis declaration or a frozen ABS export exists, which the code before 0071 would
-- misread or lose).
ALTER TABLE "ProOrientationBasket" ADD COLUMN "mode" text DEFAULT 'INDIVIDUAL' NOT NULL;--> statement-breakpoint
ALTER TABLE "ProOrientationBasket" ADD COLUMN "lastUsedAt" timestamp (3);--> statement-breakpoint
ALTER TABLE "ProOrientationBasket" ADD COLUMN "archivedAt" timestamp (3);--> statement-breakpoint
UPDATE "ProOrientationBasket" SET "mode" = 'PROTECTED' WHERE "caseId" IS NOT NULL OR "needCodes" && ARRAY['SANTE', 'HANDICAP', 'AUTONOMIE', 'SEJOUR']::text[];--> statement-breakpoint
UPDATE "ProOrientationBasket" SET "lastUsedAt" = "updatedAt" WHERE "lastUsedAt" IS NULL;--> statement-breakpoint
UPDATE "ProOrientationBasket" SET "archivedAt" = "updatedAt" WHERE status = 'ARCHIVED' AND "archivedAt" IS NULL;--> statement-breakpoint
ALTER TABLE "ProOrientationBasket" ADD CONSTRAINT "ProOrientationBasket_mode_check" CHECK ("ProOrientationBasket"."mode" IN ('RESOURCE', 'INDIVIDUAL', 'PROTECTED'));--> statement-breakpoint
ALTER TABLE "ProOrientationBasket" ADD CONSTRAINT "ProOrientationBasket_resource_case_check" CHECK ("ProOrientationBasket"."mode" <> 'RESOURCE' OR "ProOrientationBasket"."caseId" IS NULL);--> statement-breakpoint
ALTER TABLE "ProOrientationBasket" DROP CONSTRAINT "ProOrientationBasket_case_fkey";--> statement-breakpoint
ALTER TABLE "ProOrientationBasket" ADD CONSTRAINT "ProOrientationBasket_case_fkey" FOREIGN KEY ("caseId") REFERENCES "public"."ProCase"("id") ON DELETE cascade ON UPDATE cascade;;--> statement-breakpoint
CREATE TABLE "StructureLegalBasis" (
	"id" text PRIMARY KEY NOT NULL,
	"structureId" text NOT NULL,
	"capability" text NOT NULL,
	"legalBasis" text NOT NULL,
	"liaReference" text,
	"art9Condition" text,
	"art9Reference" text,
	"declaredByProUserId" text NOT NULL,
	"declaredAt" timestamp (3) DEFAULT now() NOT NULL,
	"textVersion" text NOT NULL,
	"conditionsVersion" text NOT NULL,
	"annexVersion" text NOT NULL,
	"acceptedByProUserId" text NOT NULL,
	"acceptedAt" timestamp (3) DEFAULT now() NOT NULL,
	CONSTRAINT "StructureLegalBasis_capability_check" CHECK ("StructureLegalBasis"."capability" IN ('pro.outcome_measurement', 'pro.orientation_selections')),
	CONSTRAINT "StructureLegalBasis_basis_check" CHECK ("StructureLegalBasis"."legalBasis" IN ('e', 'c', 'f', 'b')),
	CONSTRAINT "StructureLegalBasis_lia_check" CHECK ("StructureLegalBasis"."legalBasis" <> 'f' OR length(btrim(COALESCE("StructureLegalBasis"."liaReference", ''))) >= 3),
	CONSTRAINT "StructureLegalBasis_art9_check" CHECK (("StructureLegalBasis"."art9Condition" IS NULL OR "StructureLegalBasis"."art9Condition" IN ('a', 'b', 'c', 'g', 'h')) AND ("StructureLegalBasis"."art9Condition" IS NULL) = ("StructureLegalBasis"."art9Reference" IS NULL))
);--> statement-breakpoint
ALTER TABLE "StructureLegalBasis" ADD CONSTRAINT "StructureLegalBasis_structure_fkey" FOREIGN KEY ("structureId") REFERENCES "public"."Structure"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "StructureLegalBasis_structure_capability_key" ON "StructureLegalBasis" USING btree ("structureId","capability");--> statement-breakpoint
CREATE TABLE "PilotageAbsSnapshot" (
	"id" text PRIMARY KEY NOT NULL,
	"structureId" text NOT NULL,
	"period" text NOT NULL,
	"schema" text NOT NULL,
	"classification" text NOT NULL,
	"lines" jsonb NOT NULL,
	"frozenAt" timestamp (3) DEFAULT now() NOT NULL,
	CONSTRAINT "PilotageAbsSnapshot_period_check" CHECK ("PilotageAbsSnapshot"."period" ~ '^[0-9]{4}-T[1-4]$'),
	CONSTRAINT "PilotageAbsSnapshot_classification_check" CHECK ("PilotageAbsSnapshot"."classification" = 'ANONYMOUS_AGGREGATE'),
	CONSTRAINT "PilotageAbsSnapshot_lines_check" CHECK (jsonb_typeof("PilotageAbsSnapshot"."lines") = 'array')
);--> statement-breakpoint
ALTER TABLE "PilotageAbsSnapshot" ADD CONSTRAINT "PilotageAbsSnapshot_structure_fkey" FOREIGN KEY ("structureId") REFERENCES "public"."Structure"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "PilotageAbsSnapshot_structure_period_key" ON "PilotageAbsSnapshot" USING btree ("structureId","period","schema");--> statement-breakpoint
CREATE INDEX "PilotageAbsSnapshot_frozenAt_idx" ON "PilotageAbsSnapshot" USING btree ("frozenAt");
