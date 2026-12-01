CREATE TABLE "SupportMessage" (
	"id" text PRIMARY KEY NOT NULL,
	"requestId" text NOT NULL,
	"authorKind" text NOT NULL,
	"authorRef" text,
	"visibility" text NOT NULL,
	"bodySealed" text NOT NULL,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	CONSTRAINT "SupportMessage_author_check" CHECK ("authorKind" IN ('ADMIN', 'REQUESTER', 'SYSTEM') AND ("authorKind" = 'ADMIN') = ("authorRef" IS NOT NULL)),
	CONSTRAINT "SupportMessage_visibility_check" CHECK ("visibility" IN ('INTERNAL', 'REPLY')),
	CONSTRAINT "SupportMessage_sealed_check" CHECK ("bodySealed" LIKE 'v2:%')
);
--> statement-breakpoint
ALTER TABLE "AdminUser" ADD COLUMN "mfaRecoveryCodes" text[];--> statement-breakpoint
ALTER TABLE "AdminUser" ADD COLUMN "mfaRecoveryCodesIssuedAt" timestamp (3);--> statement-breakpoint
ALTER TABLE "SupportRequest" ADD COLUMN "priority" text DEFAULT 'NORMAL' NOT NULL;--> statement-breakpoint
ALTER TABLE "SupportRequest" ADD COLUMN "reference" text;--> statement-breakpoint
ALTER TABLE "SupportRequest" ADD COLUMN "assigneeRole" text;--> statement-breakpoint
ALTER TABLE "SupportRequest" ADD COLUMN "independentRouting" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "SupportRequest" ADD COLUMN "followUpAt" timestamp (3);--> statement-breakpoint
ALTER TABLE "SupportRequest" ADD COLUMN "reopenedAt" timestamp (3);--> statement-breakpoint
ALTER TABLE "SupportMessage" ADD CONSTRAINT "SupportMessage_request_fkey" FOREIGN KEY ("requestId") REFERENCES "public"."SupportRequest"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "SupportMessage_request_idx" ON "SupportMessage" USING btree ("requestId","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "SupportRequest_reference_key" ON "SupportRequest" USING btree ("reference");--> statement-breakpoint
ALTER TABLE "SupportRequest" ADD CONSTRAINT "SupportRequest_priority_check" CHECK ("priority" IN ('LOW', 'NORMAL', 'HIGH', 'URGENT'));--> statement-breakpoint
ALTER TABLE "SupportRequest" ADD CONSTRAINT "SupportRequest_assignee_role_check" CHECK ("assigneeRole" IS NULL OR "assigneeRole" IN ('SUPPORT', 'PRIVACY', 'SECURITY', 'ACCESSIBILITY', 'CONTENT'));--> statement-breakpoint
ALTER TABLE "SupportRequest" ADD CONSTRAINT "SupportRequest_reference_check" CHECK ("reference" IS NULL OR "reference" ~ '^S-[0-9A-HJKMNP-TV-Z]{10}$');--> statement-breakpoint
-- ── R11 / 0067 (hand-written part; docs/adr/R11-0067-recovery-support-rekey.md). Additive: no row is rewritten, every widened CHECK is a strict superset.
-- (1) Support ticket lifecycle (D4 § 22–25, D3 § 3.7): categories COMPLAINT, CORRECTION, SECURITY, TECHNICAL and the states AWAITING_REQUESTER,
--     ESCALATED are added to the CHECKs of 0026 (drop + re-add superset; scripts/db-migrate-guard.mjs CHECK_MARKERS records both).
ALTER TABLE "SupportRequest" DROP CONSTRAINT IF EXISTS "SupportRequest_category_check";--> statement-breakpoint
ALTER TABLE "SupportRequest" ADD CONSTRAINT "SupportRequest_category_check" CHECK ("category" IN ('ACCOUNT', 'BOOKING', 'CONTENT', 'PRIVACY', 'ACCESSIBILITY', 'OTHER', 'COMPLAINT', 'CORRECTION', 'SECURITY', 'TECHNICAL'));--> statement-breakpoint
ALTER TABLE "SupportRequest" DROP CONSTRAINT IF EXISTS "SupportRequest_status_check";--> statement-breakpoint
ALTER TABLE "SupportRequest" ADD CONSTRAINT "SupportRequest_status_check" CHECK ("status" IN ('OPEN', 'IN_PROGRESS', 'AWAITING_REQUESTER', 'ESCALATED', 'ANSWERED', 'CLOSED') AND ("status" <> 'CLOSED' OR "closedAt" IS NOT NULL));--> statement-breakpoint
-- (2) The AppointmentNotice ledger accepts the notices of the R11 request actions and waiting list (REQUEST_UPDATE, WAITLIST_OFFER, WAITLIST_UPDATE):
--     the new CHECK is the CURRENT one (whatever 0020 / 0043 / 0045 left: read from pg_constraint) plus these three kinds. Idempotent.
DO $$
DECLARE
  previous text := (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'AppointmentNotice' AND t.relnamespace = current_schema()::regnamespace AND c.conname = 'AppointmentNotice_kind_check');
  kinds text;
BEGIN
  SELECT string_agg(quote_literal(k), ', ' ORDER BY k) INTO kinds FROM (
    SELECT (regexp_matches(coalesce(previous, ''), '''([A-Z0-9_]+)''', 'g'))[1] AS k
    UNION SELECT unnest(ARRAY['REQUEST_UPDATE', 'WAITLIST_OFFER', 'WAITLIST_UPDATE'])) s;
  ALTER TABLE "AppointmentNotice" DROP CONSTRAINT IF EXISTS "AppointmentNotice_kind_check";
  EXECUTE format('ALTER TABLE "AppointmentNotice" ADD CONSTRAINT "AppointmentNotice_kind_check" CHECK ("kind" IN (%s))', kinds);
END $$;--> statement-breakpoint
-- (3) Key rotation of append-only sealed columns. ada_append_only_sealed_rewrap(<sealed columns>) refuses every UPDATE exactly like ada_append_only, EXCEPT
--     a key-rotation re-wrap: the transaction set ada.key_rotation = 'on' (SET LOCAL / set_config(…, true)), only the named sealed columns change, and each
--     changed one goes from a sealed value to a sealed value (« v2: », never NULL). That the plaintext is unchanged is verified by the application before the
--     UPDATE (api/_services/key-rotation.js opens both envelopes) — the database cannot read them. Everything else is still refused, GUC or not.
CREATE OR REPLACE FUNCTION "ada_append_only_sealed_rewrap"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o jsonb := to_jsonb(OLD); n jsonb := to_jsonb(NEW); c text;
BEGIN
  IF coalesce(current_setting('ada.key_rotation', true), '') <> 'on' THEN
    RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  FOREACH c IN ARRAY TG_ARGV LOOP
    IF (o -> c) IS DISTINCT FROM (n -> c) AND ((o ->> c) IS NULL OR (n ->> c) IS NULL OR left(n ->> c, 3) <> 'v2:') THEN
      RAISE EXCEPTION '% is append-only: a re-wrap keeps a sealed value', TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    o := o - c; n := n - c;
  END LOOP;
  IF o IS DISTINCT FROM n THEN
    RAISE EXCEPTION '% is append-only: only sealed columns may be re-wrapped', TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END; $$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "AppointmentRequestAction_append_only" ON "AppointmentRequestAction";--> statement-breakpoint
CREATE TRIGGER "AppointmentRequestAction_append_only" BEFORE UPDATE ON "AppointmentRequestAction" FOR EACH ROW EXECUTE FUNCTION "ada_append_only_sealed_rewrap"('citizenExtraSealed', 'internalNoteSealed');--> statement-breakpoint
DROP TRIGGER IF EXISTS "ProCaseGoal_append_only" ON "ProCaseGoal";--> statement-breakpoint
CREATE TRIGGER "ProCaseGoal_append_only" BEFORE UPDATE ON "ProCaseGoal" FOR EACH ROW EXECUTE FUNCTION "ada_append_only_sealed_rewrap"('labelSealed', 'citizenCommentSealed');--> statement-breakpoint
DROP TRIGGER IF EXISTS "ProCaseContact_append_only" ON "ProCaseContact";--> statement-breakpoint
CREATE TRIGGER "ProCaseContact_append_only" BEFORE UPDATE ON "ProCaseContact" FOR EACH ROW EXECUTE FUNCTION "ada_append_only_sealed_rewrap"('summarySealed');--> statement-breakpoint
CREATE TRIGGER "SupportMessage_append_only" BEFORE UPDATE ON "SupportMessage" FOR EACH ROW EXECUTE FUNCTION "ada_append_only_sealed_rewrap"('bodySealed');
