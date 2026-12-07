-- R12.2 (D4-§24-01, support duplicate detection). ADDITIVE ONLY — two nullable columns and one index on "SupportRequest":
--   "requesterKey"  the signed-in account that sent the request, as a keyed HMAC of « citizen:<id> » or « pro:<id> » (api/_services/support.js
--                   requesterKeyOf): never readable, only compared to find an earlier open request of the same account; NULL for an anonymous request
--                   and for every request made before 0072. Once the account is deleted it points to no one. Purged with the request (E9b).
--   "duplicateOf"   the id of that earlier open request when the requester confirmed this one is new anyway (support staff see the link).
--   "SupportRequest_requester_idx" (requesterKey, category, createdAt): the duplicate lookup.
-- Used only where the ticket lifecycle is served (capability support.tickets + 0067); without 0072 the code creates requests exactly as before.
-- Declared in src/db/schema.ts (snapshot 0072). Rollback: drizzle/rollback/0072_down.sql.
ALTER TABLE "SupportRequest" ADD COLUMN "requesterKey" text;--> statement-breakpoint
ALTER TABLE "SupportRequest" ADD COLUMN "duplicateOf" text;--> statement-breakpoint
CREATE INDEX "SupportRequest_requester_idx" ON "SupportRequest" USING btree ("requesterKey","category","createdAt");