-- A18 (owner decision 09/12/2026, register A18) — first-party, COOKIELESS, aggregate audience measurement, designed for the CNIL audience-measurement
-- consent exemption (docs/adr/ADR-024-first-party-audience-measurement.md, superseding ADR-022). ADDITIVE ONLY: one new table and its CHECK constraints.
-- No existing table, column, constraint or row changes; nothing is backfilled. The code works without it (nothing is counted, the admin view says so).
--
-- What a row holds (and nothing else): the UTC day, a route TEMPLATE of the public allow-list (src/lib/audienceRoutes.js, e.g. /aides/:slug) or 'other', the
-- UI language (fr en tr ar de uk) or 'other', and a count. No identifier, no IP address, no user agent, no full address or query string, no time of day:
-- the CHECK constraints refuse any other shape. Written only by POST /api/public/hit (capability public.audience_measurement, closed by default); read only
-- by GET /api/admin/audience (cells below 5 suppressed). Retention proposal: step audienceCountersDeleted, 13 months (decided, not approved: dry run).
-- Declared in src/db/schema.ts (snapshot 0073). Rollback: drizzle/rollback/0073_down.sql.
CREATE TABLE "AudienceDailyCounter" (
	"day" date NOT NULL,
	"path" varchar(120) NOT NULL,
	"lang" varchar(5) NOT NULL,
	"hits" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "AudienceDailyCounter_pkey" PRIMARY KEY("day","path","lang"),
	CONSTRAINT "AudienceDailyCounter_path_check" CHECK ("AudienceDailyCounter"."path" = 'other' OR "AudienceDailyCounter"."path" ~ '^/[A-Za-z0-9:/_-]{0,118}$'),
	CONSTRAINT "AudienceDailyCounter_lang_check" CHECK ("AudienceDailyCounter"."lang" IN ('fr', 'en', 'tr', 'ar', 'de', 'uk', 'other')),
	CONSTRAINT "AudienceDailyCounter_hits_check" CHECK ("AudienceDailyCounter"."hits" >= 0)
);
