-- R12 (B12, owner decision 30/11/2026 « Minors / guardian verification stay IN scope as work to finish »; ADR docs/adr/R12-minors-b12.md).
-- ADDITIVE only. Nothing is backfilled, no row is rewritten, no existing constraint changes.
--   GuardianRelationship (C05, drizzle/0011): the FACTS an administrator (named session with MFA) confirms after examining the evidence of parental
--   authority / guardianship OUTSIDE the platform — no document is received or stored (as P27, drizzle/0064) — and the end of the link:
--     authorityKind       AUTORITE_PARENTALE | TUTELLE_MINEUR | DELEGATION_AUTORITE_PARENTALE (as the examined evidence states it)
--     exercise            JOINT | SOLE (exercise of the authority as the examined evidence states it; each holder is verified independently)
--     evidenceKind        the KIND of evidence examined (closed list), never its content
--     verificationMethod  how it was examined (a method the DPO policy ADA_AGE_POLICY_JSON.guardianVerification allows)
--     verifiedAt          when the administrator recorded it
--     validUntil          the last day the verified authority is effective (a court decision with an earlier end), at the latest the eve of majorityOn
--     majorityOn          the day the minor turns 18 (C. civ. art. 414), read on the examined evidence: from that day the link has no effect and ends
--     contestedAt         when the minor (or the administrator, on information received outside the platform) contested the link: every effect stops
--     endedAt, endReason  the end of the link (MAJORITY, EMANCIPATION, AUTHORITY_WITHDRAWN, DECISION_CHANGED, DECEASED, CONTEST_UPHELD, OTHER)
--   New status values (REFUSED, CONTESTED, EXPIRED, ENDED) need no change: the status column has no CHECK since 0011.
-- The ten columns, the three CHECKs and the two indexes are deliberately NOT declared in src/db/schema.ts (like 0068): Drizzle names every declared column in
-- select() / insert(), so the code reaches them only through raw SQL behind a presence check (api/_services/guardianship.js guardianFactsInstalled) and,
-- on a database without 0069, no link can be verified (fail-closed: VERIFICATION_NOT_INSTALLED) while the rest of C05 keeps working.
-- Only writer: api/_services/guardianship.js. Rollback: drizzle/rollback/0069_down.sql (refused while a recorded fact or a B12 state exists).
ALTER TABLE "GuardianRelationship" ADD COLUMN "authorityKind" text;--> statement-breakpoint
ALTER TABLE "GuardianRelationship" ADD COLUMN "exercise" text;--> statement-breakpoint
ALTER TABLE "GuardianRelationship" ADD COLUMN "evidenceKind" text;--> statement-breakpoint
ALTER TABLE "GuardianRelationship" ADD COLUMN "verificationMethod" text;--> statement-breakpoint
ALTER TABLE "GuardianRelationship" ADD COLUMN "verifiedAt" timestamp (3);--> statement-breakpoint
ALTER TABLE "GuardianRelationship" ADD COLUMN "validUntil" date;--> statement-breakpoint
ALTER TABLE "GuardianRelationship" ADD COLUMN "majorityOn" date;--> statement-breakpoint
ALTER TABLE "GuardianRelationship" ADD COLUMN "contestedAt" timestamp (3);--> statement-breakpoint
ALTER TABLE "GuardianRelationship" ADD COLUMN "endedAt" timestamp (3);--> statement-breakpoint
ALTER TABLE "GuardianRelationship" ADD COLUMN "endReason" text;--> statement-breakpoint
ALTER TABLE "GuardianRelationship" ADD CONSTRAINT "GuardianRelationship_b12_vocabulary_check" CHECK (("authorityKind" IS NULL OR "authorityKind" IN ('AUTORITE_PARENTALE', 'TUTELLE_MINEUR', 'DELEGATION_AUTORITE_PARENTALE')) AND ("exercise" IS NULL OR "exercise" IN ('JOINT', 'SOLE')) AND ("evidenceKind" IS NULL OR "evidenceKind" IN ('ACTE_NAISSANCE', 'LIVRET_FAMILLE', 'JUGEMENT_JAF', 'DECISION_TUTELLE', 'JUGEMENT_DELEGATION')) AND ("endReason" IS NULL OR "endReason" IN ('MAJORITY', 'EMANCIPATION', 'AUTHORITY_WITHDRAWN', 'DECISION_CHANGED', 'DECEASED', 'CONTEST_UPHELD', 'OTHER')));--> statement-breakpoint
ALTER TABLE "GuardianRelationship" ADD CONSTRAINT "GuardianRelationship_b12_verified_check" CHECK ("verifiedAt" IS NULL OR ("authorityKind" IS NOT NULL AND "exercise" IS NOT NULL AND "evidenceKind" IS NOT NULL AND "verificationMethod" IS NOT NULL AND "majorityOn" IS NOT NULL AND "validUntil" IS NOT NULL AND "validUntil" < "majorityOn"));--> statement-breakpoint
ALTER TABLE "GuardianRelationship" ADD CONSTRAINT "GuardianRelationship_b12_end_check" CHECK (("endedAt" IS NULL) = ("endReason" IS NULL));--> statement-breakpoint
CREATE INDEX "GuardianRelationship_minor_idx" ON "GuardianRelationship" USING btree ("minorId");--> statement-breakpoint
CREATE INDEX "GuardianRelationship_guardian_idx" ON "GuardianRelationship" USING btree ("guardianId");
