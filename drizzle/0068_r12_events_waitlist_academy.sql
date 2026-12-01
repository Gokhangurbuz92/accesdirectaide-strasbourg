-- R12 (B13, owner decision 30/11/2026 « Academy/events: complete missing user flows, content and admin functions »; ADR docs/adr/R12-x04-b17.md).
-- ADDITIVE only. Nothing is backfilled, no row is rewritten, every widened CHECK is a strict superset of the one of 0053.
--   EventRegistration (the event waiting list designed in docs/adr/R11-crosscutting-mechanisms.md § 4, open item 1):
--     two nullable columns, the state CHECK re-added as a superset (WAITLISTED, OFFERED, EXPIRED), a consistency CHECK for the two columns, the need-state
--     CHECK widened so that a WAITLISTED or OFFERED row may keep its accessibility need, and a partial index for « the oldest waiting person ».
--   AcademyItem: the audience of a page (ALL / CITIZEN / PRO), its official sources (a JSON list of { url, title, sourceDate, verifiedAt }) and the attendance
--     COUNTS of an event recorded by the ADA administration (never a person).
-- The three AcademyItem columns, the two EventRegistration columns, the two new CHECKs and the index are deliberately NOT declared in src/db/schema.ts
-- (like the bge-m3 objects of 0060): Drizzle names every declared column in select() / insert(), so the code reaches them only through raw SQL behind
-- a presence check (api/_services/academy-events.js academyV2Available) and keeps working, without the waiting list, sources or attendance, on a database
-- without 0068. The two widened CHECKs ARE declared (scripts/db-migrate-guard.mjs CHECK_MARKERS records them).
-- Only writer: api/_services/academy-events.js. Rollback: drizzle/rollback/0068_down.sql (refused while a waiting-list row or a recorded content exists).
ALTER TABLE "EventRegistration" ADD COLUMN "waitlistedAt" timestamp (3);--> statement-breakpoint
ALTER TABLE "EventRegistration" ADD COLUMN "offerExpiresAt" timestamp (3);--> statement-breakpoint
ALTER TABLE "EventRegistration" DROP CONSTRAINT "EventRegistration_status_check";--> statement-breakpoint
ALTER TABLE "EventRegistration" ADD CONSTRAINT "EventRegistration_status_check" CHECK ("EventRegistration"."status" IN ('REGISTERED', 'CANCELLED', 'WAITLISTED', 'OFFERED', 'EXPIRED'));--> statement-breakpoint
ALTER TABLE "EventRegistration" DROP CONSTRAINT "EventRegistration_need_state_check";--> statement-breakpoint
ALTER TABLE "EventRegistration" ADD CONSTRAINT "EventRegistration_need_state_check" CHECK (("EventRegistration"."accessibilityNeed" IS NULL) = ("EventRegistration"."accessibilityNeedAt" IS NULL) AND ("EventRegistration"."status" IN ('REGISTERED', 'WAITLISTED', 'OFFERED') OR "EventRegistration"."accessibilityNeed" IS NULL));--> statement-breakpoint
ALTER TABLE "EventRegistration" ADD CONSTRAINT "EventRegistration_waitlist_check" CHECK (("status" NOT IN ('WAITLISTED', 'OFFERED') OR "waitlistedAt" IS NOT NULL) AND (("status" = 'OFFERED') = ("offerExpiresAt" IS NOT NULL)));--> statement-breakpoint
CREATE INDEX "EventRegistration_waitlist_idx" ON "EventRegistration" USING btree ("itemId","waitlistedAt") WHERE "status" = 'WAITLISTED';--> statement-breakpoint
ALTER TABLE "AcademyItem" ADD COLUMN "audience" text DEFAULT 'ALL' NOT NULL;--> statement-breakpoint
ALTER TABLE "AcademyItem" ADD COLUMN "sources" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "AcademyItem" ADD COLUMN "attendance" jsonb;--> statement-breakpoint
ALTER TABLE "AcademyItem" ADD CONSTRAINT "AcademyItem_audience_check" CHECK ("audience" IN ('ALL', 'CITIZEN', 'PRO'));--> statement-breakpoint
ALTER TABLE "AcademyItem" ADD CONSTRAINT "AcademyItem_v2_shape_check" CHECK (jsonb_typeof("sources") = 'array' AND jsonb_array_length("sources") <= 8 AND ("attendance" IS NULL OR ("kind" = 'EVENT' AND jsonb_typeof("attendance") = 'object')));
