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
-- The three columns and the two CHECKs ARE declared in src/db/schema.ts (snapshot 0071). Rollback: drizzle/rollback/0071_down.sql (refused while a
-- RESOURCE collection or an archived basket exists, which the code before 0071 would misread).
ALTER TABLE "ProOrientationBasket" ADD COLUMN "mode" text DEFAULT 'INDIVIDUAL' NOT NULL;--> statement-breakpoint
ALTER TABLE "ProOrientationBasket" ADD COLUMN "lastUsedAt" timestamp (3);--> statement-breakpoint
ALTER TABLE "ProOrientationBasket" ADD COLUMN "archivedAt" timestamp (3);--> statement-breakpoint
UPDATE "ProOrientationBasket" SET "mode" = 'PROTECTED' WHERE "caseId" IS NOT NULL OR "needCodes" && ARRAY['SANTE', 'HANDICAP', 'AUTONOMIE', 'SEJOUR']::text[];--> statement-breakpoint
UPDATE "ProOrientationBasket" SET "lastUsedAt" = "updatedAt" WHERE "lastUsedAt" IS NULL;--> statement-breakpoint
UPDATE "ProOrientationBasket" SET "archivedAt" = "updatedAt" WHERE status = 'ARCHIVED' AND "archivedAt" IS NULL;--> statement-breakpoint
ALTER TABLE "ProOrientationBasket" ADD CONSTRAINT "ProOrientationBasket_mode_check" CHECK ("ProOrientationBasket"."mode" IN ('RESOURCE', 'INDIVIDUAL', 'PROTECTED'));--> statement-breakpoint
ALTER TABLE "ProOrientationBasket" ADD CONSTRAINT "ProOrientationBasket_resource_case_check" CHECK ("ProOrientationBasket"."mode" <> 'RESOURCE' OR "ProOrientationBasket"."caseId" IS NULL);--> statement-breakpoint
ALTER TABLE "ProOrientationBasket" DROP CONSTRAINT "ProOrientationBasket_case_fkey";--> statement-breakpoint
ALTER TABLE "ProOrientationBasket" ADD CONSTRAINT "ProOrientationBasket_case_fkey" FOREIGN KEY ("caseId") REFERENCES "public"."ProCase"("id") ON DELETE cascade ON UPDATE cascade;
