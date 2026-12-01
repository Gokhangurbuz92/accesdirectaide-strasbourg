/**
 * R11 — migration 0066 (casework children of ProCase, appointment allocation record and request actions, waiting list, resources, organisation units,
 * functions, workspace preferences) on THROWAWAY databases of the local cluster (names ada_s66_*), synthetic rows only.
 *   fresh    every migration through drizzle's own migrator on an empty database: the 19 tables, the 4 (id, structureId) unique indexes, the widened
 *            ProCaseEvent kind CHECK, no physical drift (scripts/db-migrate-guard.mjs); then the rules the schema itself enforces: tenant-bound composite
 *            keys (no cross-structure reference), sealed-only narrative columns, mandatory structured refusal, one live waiting-list entry / one offer
 *            per slot, append-only ledgers, the frozen finalised document version, never a « qualified » signature, cascades and the A-14 export.
 *   upgrade  0000–0065 applied (a copy of the journal cut at 0065), representative rows in ProCase / ProCaseEvent / ProAppointment / Referral, then
 *            0066 → its rollback (twice) → 0066 again: the existing rows are identical at every step; the rollback removes every 0066 object, restores
 *            the 11-kind CHECK, forgets its journal row and leaves no drift; it refuses while a 0066 row or a 0066 event kind exists.
 * Skipped without DATABASE_URL (a local cluster where the test role may create a database).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { PgDialect } from 'drizzle-orm/pg-core';
import { loadMigrations, physicalDrift, readCatalogue } from '../../scripts/db-migrate-guard.mjs';
import { accountLinkedSections } from '../../api/_services/export-account-sections.js';

const hasDatabase = !!process.env.DATABASE_URL;
const TAG = '0066_r11_casework_allocation';
const DOWN = 'drizzle/rollback/0066_down.sql';
const TABLES = ['OrgUnit', 'OrgUnitMember', 'ProUserFunction', 'ProWorkspacePreference', 'StructureResource', 'AppointmentResource', 'AppointmentAllocation',
  'AppointmentRequestAction', 'ServiceWaitlistEntry', 'ProCaseEpisode', 'ProCaseAppointmentLink', 'ProCaseGoal', 'ProTask', 'ProCaseContact', 'ProCaseDocument',
  'ProCaseDocumentVersion', 'AcknowledgementRequest', 'AcknowledgementEvent', 'OutcomeObservation'];
const PARENT_KEYS = ['ProCase_id_structure_key', 'ProAppointment_id_structure_key', 'ProUser_id_structure_key', 'ProRdvService_id_structure_key'];
const OLD_KINDS = ['OPENED', 'STATUS', 'ASSIGNED', 'UNASSIGNED', 'HANDOVER', 'NOTE_INTERNAL', 'NOTE_CITIZEN', 'OUTCOME', 'CLOSED', 'REOPENED', 'REFERRAL'];
const SEALED = 'v2:kid:q:wrapped:payload';   // the shape of a sealed value (the CHECK looks at the « v2: » prefix only; no key is needed here)
const H = (c) => c.repeat(64);
const withDb = (url, name) => { const u = new URL(url); u.pathname = `/${name}`; return u.toString(); };
const stamp = Date.now().toString(36);

async function makeDb(admin, name) {
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.query(`ALTER DATABASE ${name} SET timezone TO 'UTC'`);
  const pool = new pg.Pool({ connectionString: withDb(process.env.DATABASE_URL, name), max: 3 });
  pool.on('error', (e) => { if (/** @type {any} */ (e)?.code !== '57P01') throw e; });   // AUD-411: FORCE drop terminates pooled connections
  await pool.query('CREATE EXTENSION IF NOT EXISTS unaccent; CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS vector;');
  return pool;
}
/** the error code PostgreSQL answers for a statement ('' when it succeeds) */
const codeOf = async (pool, text, params) => { try { await pool.query(text, params); return ''; } catch (e) { return e.code || String(e.message); } };
const tablesPresent = async (pool) => (await pool.query(`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_name = ANY($1)`, [TABLES])).rows[0].n;
const parentKeysPresent = async (pool) => (await pool.query(`SELECT count(*)::int AS n FROM pg_indexes WHERE schemaname = 'public' AND indexname = ANY($1)`, [PARENT_KEYS])).rows[0].n;
const kindCheck = async (pool) => (await pool.query(`SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname = 'ProCaseEvent_kind_check'`)).rows[0].d;
const recorded = async (pool) => (await pool.query('SELECT created_at::text AS w FROM drizzle.__drizzle_migrations ORDER BY created_at')).rows.map((r) => r.w);
async function drift(pool) {
  const m = loadMigrations('drizzle');
  const whens = new Set(await recorded(pool));
  const applied = m.entries.filter((e) => whens.has(String(e.when))).map((e) => e.tag);
  const client = await pool.connect();
  try { return physicalDrift(m.entries, m.files, applied, await readCatalogue(client)); } finally { client.release(); }
}

/** the base rows every scenario needs: two structures, members, a service, appointments, a citizen, a dossier, a case, a referral */
async function seedBase(pool, p) {
  await pool.query(`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, "updatedAt", "createdAt")
    VALUES ($1, 'A', $1, 'CCAS', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['x'], ARRAY['x'], 'actif', now(), now()),
           ($2, 'B', $2, 'Association', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['x'], ARRAY['x'], 'actif', now(), now())`, [`${p}-sa`, `${p}-sb`]);
  await pool.query(`INSERT INTO "ProUser" (id, email, password_hash, role, status, "structureId", "updatedAt") VALUES
    ($1, $2, 'x', 'pro', 'active', $3, now()), ($4, $5, 'x', 'pro', 'active', $3, now()), ($6, $7, 'x', 'pro', 'active', $8, now())`,
  [`${p}-pa1`, `${p}-pa1@example.test`, `${p}-sa`, `${p}-pa2`, `${p}-pa2@example.test`, `${p}-pb1`, `${p}-pb1@example.test`, `${p}-sb`]);
  await pool.query(`INSERT INTO "ProRdvService" (id, "structureId", name, "durationMinutes", "updatedAt") VALUES ($1, $2, 'Accueil', 30, now()), ($3, $4, 'Accueil B', 30, now())`,
    [`${p}-sva`, `${p}-sa`, `${p}-svb`, `${p}-sb`]);
  await pool.query(`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES ($1, $2, 'x', now(), now())`, [`${p}-c`, `${p}-c@example.test`]);
  await pool.query(`INSERT INTO "ProAppointment" (id, "structureId", "serviceId", "startAt", "endAt", status, "beneficiaryName", "createdByProUserId", "citizenUserId", "updatedAt") VALUES
    ($1, $2, $3, now() + interval '2 days', now() + interval '2 days 30 minutes', 'requested', 'v1:synthetic', $4, $5, now()),
    ($6, $7, $8, now() + interval '3 days', now() + interval '3 days 30 minutes', 'confirmed', 'v1:synthetic', $9, NULL, now())`,
  [`${p}-ra`, `${p}-sa`, `${p}-sva`, `${p}-pa1`, `${p}-c`, `${p}-rb`, `${p}-sb`, `${p}-svb`, `${p}-pb1`]);
  await pool.query(`INSERT INTO "SharedDiagnostic" (id, "expiresAt", situation, results, "viewCount", "rightsSecretHash", "shareTokenHash", "subjectType", "ownerCitizenId")
    VALUES ($1, now() + interval '30 days', '{}'::jsonb, '{}'::jsonb, 0, $2, $3, 'GUEST_SHARE', $4)`, [`${p}-d`, `${p}-h`, `${p}-t`, `${p}-c`]);
  await pool.query(`INSERT INTO "ProCase" (id, "sharedDiagnosticId", "structureId", status, "assigneeProUserId", "updatedAt") VALUES ($1, $2, $3, 'IN_PROGRESS', $4, now())`,
    [`${p}-case`, `${p}-d`, `${p}-sa`, `${p}-pa1`]);
  await pool.query(`INSERT INTO "ProCaseEvent" (id, "caseId", "structureId", "actorProUserId", kind, "toValue") VALUES ($1, $2, $3, $4, 'OPENED', 'NEW'), ($5, $2, $3, $4, 'STATUS', 'IN_PROGRESS')`,
    [`${p}-ev1`, `${p}-case`, `${p}-sa`, `${p}-pa1`, `${p}-ev2`]);
  await pool.query(`INSERT INTO "Referral" (id, "sharedDiagnosticId", "fromStructureId", "toStructureId", "fromCaseId", "createdByProUserId", status, "reasonCode", "appointmentId", "updatedAt")
    VALUES ($1, $2, $3, $4, $5, $6, 'DRAFT', 'HOUSING', $7, now())`, [`${p}-ref`, `${p}-d`, `${p}-sa`, `${p}-sb`, `${p}-case`, `${p}-pa1`, `${p}-ra`]);
}
/** every pre-existing row the upgrade must preserve, as JSON text (order-stable) */
const existingRows = async (pool) => {
  const out = {};
  for (const t of ['Structure', 'ProUser', 'ProRdvService', 'CitizenUser', 'ProAppointment', 'SharedDiagnostic', 'ProCase', 'ProCaseEvent', 'Referral']) {
    out[t] = (await pool.query(`SELECT row_to_json(x)::text AS j FROM "${t}" x ORDER BY id`)).rows.map((r) => r.j);
  }
  return out;
};

describe.skipIf(!hasDatabase)('migration 0066 on a fresh database', () => {
  const NAME = `ada_s66_fresh_${stamp}`;
  const p = 'r11f';
  let admin; let pool;
  const q = async (text, params) => (await pool.query(text, params)).rows;
  const code = (text, params) => codeOf(pool, text, params);

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    pool = await makeDb(admin, NAME);
    await migrate(drizzle(pool), { migrationsFolder: 'drizzle' });
    await seedBase(pool, p);
  }, 240000);
  afterAll(async () => {
    await pool?.end().catch(() => {});
    await admin?.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`).catch(() => {});
    await admin?.end().catch(() => {});
  });

  it('the journal has 0066 at idx 66 (« when » after 0065) and the rollback forgets exactly that row', () => {
    const entries = JSON.parse(fs.readFileSync('drizzle/meta/_journal.json', 'utf8')).entries;
    const last = entries[66];   // R11 0067 follows (its own test: r11-migration-0067-db)
    expect([last.idx, last.tag]).toEqual([66, TAG]);
    expect(last.when).toBeGreaterThan(entries[65].when);
    expect(fs.readFileSync(DOWN, 'utf8')).toContain(`DELETE FROM drizzle.__drizzle_migrations WHERE created_at = ${last.when};`);
  });

  it('every object exists, every migration is recorded, no physical drift; the ProCaseEvent CHECK is a superset of the 11 kinds of 0022', async () => {
    expect(await tablesPresent(pool)).toBe(TABLES.length);
    expect(await parentKeysPresent(pool)).toBe(PARENT_KEYS.length);
    expect((await recorded(pool)).length).toBe(JSON.parse(fs.readFileSync('drizzle/meta/_journal.json', 'utf8')).entries.length);
    expect((await drift(pool)).findings).toEqual([]);
    const def = await kindCheck(pool);
    for (const k of [...OLD_KINDS, 'EPISODE_OPENED', 'OUTCOME_OBSERVED']) expect(def).toContain(`'${k}'`);
    expect(await code(`INSERT INTO "ProCaseEvent" (id, "caseId", "structureId", kind) VALUES ($1, $2, $3, 'EPISODE_OPENED')`, [`${p}-ev3`, `${p}-case`, `${p}-sa`])).toBe('');
    expect(await code(`INSERT INTO "ProCaseEvent" (id, "caseId", "structureId", kind) VALUES ($1, $2, $3, 'NOT_A_KIND')`, [`${p}-ev4`, `${p}-case`, `${p}-sa`])).toBe('23514');
  });

  it('tenant isolation in the database: a child row can never reference a case, appointment, member or service of another structure', async () => {
    // case of A under structure B
    expect(await code(`INSERT INTO "ProCaseEpisode" (id, "structureId", "caseId", sequence, kind, "updatedAt") VALUES ('x1', $1, $2, 1, 'TRIAGE', now())`, [`${p}-sb`, `${p}-case`])).toBe('23503');
    // appointment of B allocated under A
    expect(await code(`INSERT INTO "AppointmentAllocation" (id, "structureId", "appointmentId", mode, "ruleVersion", "candidateCount", "eligibleCount", "chosenProUserId", "capacityBasis")
      VALUES ('x2', $1, $2, 'AUTO', 'rdv-team/2', 1, 1, 'u', 'MEMBER_HOURS')`, [`${p}-sa`, `${p}-rb`])).toBe('23503');
    // member of B given a function in A, a unit of A, a preference in A
    expect(await code(`INSERT INTO "ProUserFunction" (id, "structureId", "proUserId", "functionCode", "libraryVersion", "updatedAt") VALUES ('x3', $1, $2, 'social.assistant', 'v1', now())`, [`${p}-sa`, `${p}-pb1`])).toBe('23503');
    expect(await code(`INSERT INTO "ProWorkspacePreference" ("proUserId", "structureId", "updatedAt") VALUES ($1, $2, now())`, [`${p}-pb1`, `${p}-sa`])).toBe('23503');
    // waiting list on the service of B under A
    expect(await code(`INSERT INTO "ServiceWaitlistEntry" (id, "structureId", "serviceId", "citizenUserId", "createdVia", "optInAt", "noticeVersion", "expiresAt", "updatedAt")
      VALUES ('x4', $1, $2, $3, 'CITIZEN_ONLINE', now(), 'v1', now() + interval '60 days', now())`, [`${p}-sa`, `${p}-svb`, `${p}-c`])).toBe('23503');
    // the same rows in the right structure are accepted
    expect(await code(`INSERT INTO "ProUserFunction" (id, "structureId", "proUserId", "functionCode", "libraryVersion", "isPrimary", "updatedAt") VALUES ('f1', $1, $2, 'social.assistant', 'occupational-functions.v1', true, now())`, [`${p}-sa`, `${p}-pa1`])).toBe('');
    expect(await code(`INSERT INTO "ProWorkspacePreference" ("proUserId", "structureId", "templateKey", "templateVersion", "updatedAt") VALUES ($1, $2, 'social.default', '1', now())`, [`${p}-pa1`, `${p}-sa`])).toBe('');
    // an org unit under a parent of another structure
    await q(`INSERT INTO "OrgUnit" (id, "structureId", kind, name, "updatedAt") VALUES ('ua', $1, 'ESTABLISHMENT', 'Site A', now()), ('ub', $2, 'ESTABLISHMENT', 'Site B', now())`, [`${p}-sa`, `${p}-sb`]);
    expect(await code(`INSERT INTO "OrgUnit" (id, "structureId", "parentId", kind, name, "updatedAt") VALUES ('ux', $1, 'ub', 'TEAM', 'Équipe', now())`, [`${p}-sa`])).toBe('23503');
    expect(await code(`INSERT INTO "OrgUnit" (id, "structureId", "parentId", kind, name, "updatedAt") VALUES ('ut', $1, 'ua', 'TEAM', 'Équipe', now())`, [`${p}-sa`])).toBe('');
    expect(await code(`INSERT INTO "OrgUnitMember" (id, "structureId", "orgUnitId", "proUserId", "updatedAt") VALUES ('m1', $1, 'ut', $2, now())`, [`${p}-sa`, `${p}-pb1`])).toBe('23503');
    expect(await code(`INSERT INTO "OrgUnitMember" (id, "structureId", "orgUnitId", "proUserId", "updatedAt") VALUES ('m2', $1, 'ut', $2, now())`, [`${p}-sa`, `${p}-pa1`])).toBe('');
    // a temporary replacement needs an end date
    expect(await code(`INSERT INTO "OrgUnitMember" (id, "structureId", "orgUnitId", "proUserId", "assignmentKind", "replacesProUserId", "updatedAt") VALUES ('m3', $1, 'ut', $2, 'REPLACEMENT', $3, now())`, [`${p}-sa`, `${p}-pa2`, `${p}-pa1`])).toBe('23514');
  });

  it('request actions: a refusal needs a structured reason AND a citizen explanation; OTHER needs the sealed extra text; idempotent; append-only', async () => {
    const ins = (id, kind, extra = {}) => code(`INSERT INTO "AppointmentRequestAction" (id, "structureId", "appointmentId", kind, "reasonCode", "citizenExplanationCode", "citizenExtraSealed", "internalNoteSealed",
        "targetProUserId", "proposedStartAt", "referralKind", "referralId", "idempotencyKey") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [id, `${p}-sa`, `${p}-ra`, kind, extra.reason ?? null, extra.expl ?? null, extra.extra ?? null, extra.note ?? null, extra.target ?? null, extra.start ?? null,
      extra.rk ?? null, extra.rid ?? null, extra.key ?? `key-${id}-00000`]);
    expect(await ins('a1', 'REFUSE')).toBe('23514');
    expect(await ins('a2', 'REFUSE', { reason: 'NO_CAPACITY' })).toBe('23514');
    expect(await ins('a3', 'REFUSE', { reason: 'OTHER', expl: 'STANDARD_OTHER' })).toBe('23514');
    expect(await ins('a4', 'REFUSE', { reason: 'OTHER', expl: 'STANDARD_OTHER', extra: 'plain text in clear' })).toBe('23514');
    expect(await ins('a5', 'REFUSE', { reason: 'not a code', expl: 'X_Y' })).toBe('23514');
    expect(await ins('a6', 'REASSIGN_INTERNAL')).toBe('23514');
    expect(await ins('a7', 'PROPOSE_TRANSFER', { rk: 'REFERRAL' })).toBe('23514');
    expect(await ins('ok1', 'REQUEST_CLARIFICATION', { note: SEALED })).toBe('');
    expect(await ins('ok2', 'REASSIGN_INTERNAL', { target: `${p}-pa2` })).toBe('');
    expect(await ins('ok3', 'PROPOSE_TRANSFER', { rk: 'REFERRAL', rid: `${p}-ref` })).toBe('');
    expect(await ins('ok4', 'REFUSE', { reason: 'OTHER', expl: 'STANDARD_OTHER', extra: SEALED, note: SEALED })).toBe('');
    expect(await ins('dup', 'ACCEPT', { key: 'key-ok1-00000' })).toBe('23505');
    expect(await code(`UPDATE "AppointmentRequestAction" SET "reasonCode" = 'NOT_SUITABLE' WHERE id = 'ok4'`)).toBe('23000');
  });

  it('waiting list: one live entry per person and service, one offer per slot, dated end states', async () => {
    const ins = (id, status = 'OPEN', offer = null) => code(`INSERT INTO "ServiceWaitlistEntry" (id, "structureId", "serviceId", "citizenUserId", status, "createdVia", "optInAt", "noticeVersion", "expiresAt",
        "offeredAppointmentId", "offeredAt", "offerExpiresAt", "updatedAt") VALUES ($1, $2, $3, $4, $5, 'CITIZEN_ONLINE', now(), 'v1', now() + interval '60 days', $6, $7, $8, now())`,
    [id, `${p}-sa`, `${p}-sva`, `${p}-c`, status, offer, offer ? new Date() : null, offer ? new Date(Date.now() + 86400000) : null]);
    expect(await ins('w1')).toBe('');
    expect(await ins('w2')).toBe('23505');
    expect(await code(`UPDATE "ServiceWaitlistEntry" SET status = 'OFFERED' WHERE id = 'w1'`)).toBe('23514');   // an offer without its slot and expiry
    expect(await code(`UPDATE "ServiceWaitlistEntry" SET status = 'OFFERED', "offeredAppointmentId" = $1, "offeredAt" = now(), "offerExpiresAt" = now() + interval '1 day', "offerCount" = 1 WHERE id = 'w1'`, [`${p}-ra`])).toBe('');
    expect(await code(`UPDATE "ServiceWaitlistEntry" SET status = 'CANCELLED' WHERE id = 'w1'`)).toBe('23514');   // an end state without its date
    expect(await code(`UPDATE "ServiceWaitlistEntry" SET status = 'CANCELLED', "closedAt" = now(), "offeredAppointmentId" = NULL WHERE id = 'w1'`)).toBe('');
    expect(await ins('w3')).toBe('');
  });

  it('casework: episodes keep history, sealed-only narrative, append-only goals / contacts / observations, the frozen final version, never a qualified signature', async () => {
    const C = `${p}-case`; const S = `${p}-sa`;
    expect(await code(`INSERT INTO "ProCaseEpisode" (id, "structureId", "caseId", sequence, kind, status, "closedAt", "closureReasonCode", "updatedAt") VALUES ('e1', $1, $2, 1, 'ONE_OFF', 'CLOSED', now(), 'SUPPORT_COMPLETED', now())`, [S, C])).toBe('');
    expect(await code(`INSERT INTO "ProCaseEpisode" (id, "structureId", "caseId", sequence, kind, "previousEpisodeId", "updatedAt") VALUES ('e2', $1, $2, 2, 'ONGOING', 'e1', now())`, [S, C])).toBe('');
    expect(await code(`INSERT INTO "ProCaseEpisode" (id, "structureId", "caseId", sequence, kind, "updatedAt") VALUES ('e3', $1, $2, 3, 'ONGOING', now())`, [S, C])).toBe('23505');   // one live episode per kind
    expect(await code(`INSERT INTO "ProCaseEpisode" (id, "structureId", "caseId", sequence, kind, status, "updatedAt") VALUES ('e4', $1, $2, 4, 'TRIAGE', 'CLOSED', now())`, [S, C])).toBe('23514');   // closed without date and reason
    expect(await code(`INSERT INTO "ProCaseAppointmentLink" (id, "structureId", "caseId", "appointmentId", "episodeId", "updatedAt") VALUES ('l1', $1, $2, $3, 'e2', now())`, [S, C, `${p}-ra`])).toBe('');
    expect(await code(`INSERT INTO "ProCaseGoal" (id, "structureId", "caseId", "episodeId", "goalKey", version, "labelSealed", status) VALUES ('g1', $1, $2, 'e2', 'goal-0001', 1, 'Trouver un logement', 'ACTIVE')`, [S, C])).toBe('23514');
    expect(await code(`INSERT INTO "ProCaseGoal" (id, "structureId", "caseId", "episodeId", "goalKey", version, "labelSealed", status) VALUES ('g1', $1, $2, 'e2', 'goal-0001', 1, $3, 'ACTIVE')`, [S, C, SEALED])).toBe('');
    expect(await code(`INSERT INTO "ProCaseGoal" (id, "structureId", "caseId", "episodeId", "goalKey", version, "labelSealed", status) VALUES ('g2', $1, $2, 'e2', 'goal-0001', 2, $3, 'UNKNOWN')`, [S, C, SEALED])).toBe('');
    expect(await code(`UPDATE "ProCaseGoal" SET status = 'MET' WHERE id = 'g1'`)).toBe('23000');
    expect(await code(`INSERT INTO "ProTask" (id, "structureId", "caseId", "taskTypeCode", "assigneeKind", "updatedAt") VALUES ('t1', $1, NULL, 'CALL_BACK', 'CITIZEN', now())`, [S])).toBe('23514');
    expect(await code(`INSERT INTO "ProTask" (id, "structureId", "caseId", "episodeId", "goalKey", "taskTypeCode", "assigneeKind", "assigneeOrgUnitId", "dueAt", "updatedAt") VALUES ('t2', $1, $2, 'e2', 'goal-0001', 'CALL_BACK', 'TEAM', 'ut', now() + interval '3 days', now())`, [S, C])).toBe('');
    expect(await code(`UPDATE "ProTask" SET status = 'DONE' WHERE id = 't2'`)).toBe('23514');
    expect(await code(`UPDATE "ProTask" SET status = 'DONE', "completedAt" = now(), "completionEvidenceRef" = 'contact:c1' WHERE id = 't2'`)).toBe('');
    expect(await code(`INSERT INTO "ProCaseContact" (id, "structureId", "caseId", "episodeId", "appointmentId", channel, "purposeCode", "occurredAt", "summarySealed", "authorProUserId") VALUES ('c1', $1, $2, 'e2', $3, 'IN_PERSON', 'FIRST_MEETING', now(), $4, $5)`, [S, C, `${p}-ra`, SEALED, `${p}-pa1`])).toBe('');
    expect(await code(`INSERT INTO "ProCaseContact" (id, "structureId", "caseId", channel, "purposeCode", "occurredAt", "correctionOfContactId", "correctionReasonCode") VALUES ('c2', $1, $2, 'IN_PERSON', 'FIRST_MEETING', now(), 'c1', 'WRONG_DATE')`, [S, C])).toBe('');
    expect(await code(`UPDATE "ProCaseContact" SET "durationMinutes" = 30 WHERE id = 'c1'`)).toBe('23000');
    expect(await code(`INSERT INTO "OutcomeObservation" (id, "structureId", "caseId", "episodeId", dimension, "valueCode", source, "definitionVersion", "observedAt") VALUES ('o1', $1, $2, 'e2', 'GOAL_ACHIEVEMENT', 'UNKNOWN', 'PROFESSIONAL', 'outcomes.v1', now())`, [S, C])).toBe('');
    expect(await code(`INSERT INTO "OutcomeObservation" (id, "structureId", "caseId", dimension, "valueCode", source, "definitionVersion", "observedAt") VALUES ('o2', $1, $2, 'GOAL_ACHIEVEMENT', 'PREFER_NOT_TO_SAY', 'CITIZEN', 'outcomes.v1', now())`, [S, C])).toBe('');
    expect(await code(`UPDATE "OutcomeObservation" SET "valueCode" = 'MET' WHERE id = 'o1'`)).toBe('23000');
    // documents: the body is a pointer + hash; a finalised version is frozen; one current final per document
    expect(await code(`INSERT INTO "ProCaseDocument" (id, "structureId", "caseId", "episodeId", "documentTypeCode", "updatedAt") VALUES ('d1', $1, $2, 'e2', 'SUPPORT_REPORT', now())`, [S, C])).toBe('');
    expect(await code(`INSERT INTO "ProCaseDocumentVersion" (id, "structureId", "documentId", "versionNumber", status, "templateKey", "templateVersion", "finalisedAt", "updatedAt") VALUES ('v0', $1, 'd1', 1, 'FINALISED', 'report.support', '1', now(), now())`, [S])).toBe('23514');
    expect(await code(`INSERT INTO "ProCaseDocumentVersion" (id, "structureId", "documentId", "versionNumber", status, "templateKey", "templateVersion", "prefillProvenance", "bodyStorageKey", "contentSha256", "finalisedAt", "updatedAt")
      VALUES ('v1', $1, 'd1', 1, 'FINALISED', 'report.support', '1', '[{"field":"identity","source":"dossier"}]', 'phs1/abcdef0123', $2, now(), now())`, [S, H('a')])).toBe('');
    expect(await code(`UPDATE "ProCaseDocumentVersion" SET "contentSha256" = $1 WHERE id = 'v1'`, [H('b')])).toBe('23000');
    expect(await code(`UPDATE "ProCaseDocumentVersion" SET status = 'SHARED', "sharedAt" = now() WHERE id = 'v1'`)).toBe('');
    expect(await code(`INSERT INTO "ProCaseDocumentVersion" (id, "structureId", "documentId", "versionNumber", status, "templateKey", "templateVersion", "bodyStorageKey", "contentSha256", "finalisedAt", "updatedAt")
      VALUES ('v2', $1, 'd1', 2, 'FINALISED', 'report.support', '1', 'phs1/abcdef0124', $2, now(), now())`, [S, H('c')])).toBe('23505');
    // acknowledgement: exact hash, single-use token hash, never a qualified signature
    const ack = (id, extra) => code(`INSERT INTO "AcknowledgementRequest" (id, "structureId", "caseId", "documentVersionId", "contentSha256", intent, "evidenceLevel", "signerKind", "signerCitizenUserId",
        "requiredAssurance", "textVersion", language, "nonceHash", "expiresAt", "updatedAt") VALUES ($1, $2, $3, 'v1', $4, 'ACKNOWLEDGE_RECEIPT', $5, 'CITIZEN', $6, 'SESSION_MFA', 'ack.v1', 'fr', $7, now() + interval '7 days', now())`,
    [id, S, C, H('a'), extra.level, `${p}-c`, extra.nonce]);
    expect(await ack('k0', { level: 'QUALIFIED_SIGNATURE', nonce: H('1') })).toBe('23514');
    expect(await ack('k1', { level: 'NATIVE_ACKNOWLEDGEMENT', nonce: H('1') })).toBe('');
    expect(await ack('k2', { level: 'NATIVE_ACKNOWLEDGEMENT', nonce: H('1') })).toBe('23505');
    expect(await code(`UPDATE "AcknowledgementRequest" SET status = 'ACKNOWLEDGED', "decidedAt" = now() WHERE id = 'k1'`)).toBe('23514');   // no assurance, token not consumed
    expect(await code(`UPDATE "AcknowledgementRequest" SET status = 'ACKNOWLEDGED', "decidedAt" = now(), "achievedAssurance" = 'SESSION_MFA', "nonceUsedAt" = now() WHERE id = 'k1'`)).toBe('');
    expect(await code(`INSERT INTO "AcknowledgementEvent" (id, "structureId", "requestId", kind, "actorKind", "contentSha256", assurance) VALUES ('ke1', $1, 'k1', 'ACKNOWLEDGED', 'CITIZEN', $2, 'SESSION_MFA')`, [S, H('a')])).toBe('');
    expect(await code(`UPDATE "AcknowledgementEvent" SET kind = 'DECLINED' WHERE id = 'ke1'`)).toBe('23000');
  });

  it('the person’s export carries their waiting-list entries and acknowledgements (no token hash, no staff identity)', async () => {
    const dialect = new PgDialect();
    const rows = async (query) => { const { sql: text, params } = dialect.sqlToQuery(query); return (await pool.query(text, params)).rows; };
    const yes = async () => true;
    const out = await accountLinkedSections(`${p}-c`, rows, { hasCaseworkTables: yes, hasEventTables: yes, hasTestimonialTables: yes, hasCommunityTables: yes, hasEntraideTables: yes,
      hasModerationTables: yes, hasSocialReferralTables: yes, hasLegalProtectionTable: yes, hasTelegramTable: yes });
    expect(out.serviceWaitlistEntries.map((r) => [r.id, r.status, r.organization, r.service])).toEqual([['w1', 'CANCELLED', 'A', 'Accueil'], ['w3', 'OPEN', 'A', 'Accueil']]);
    expect(out.acknowledgementRequests.map((r) => [r.id, r.status, r.contentSha256])).toEqual([['k1', 'ACKNOWLEDGED', H('a')]]);
    const text = JSON.stringify([out.serviceWaitlistEntries, out.acknowledgementRequests]);
    for (const f of ['nonceHash', 'createdByProUserId', 'signerProUserId', `${p}-pa1`]) expect(text).not.toContain(f);
    const none = await accountLinkedSections(`${p}-nobody`, rows, { hasCaseworkTables: yes, hasEventTables: yes, hasTestimonialTables: yes, hasCommunityTables: yes, hasEntraideTables: yes,
      hasModerationTables: yes, hasSocialReferralTables: yes, hasLegalProtectionTable: yes, hasTelegramTable: yes });
    expect([none.serviceWaitlistEntries, none.acknowledgementRequests]).toEqual([[], []]);
  });

  it('cascades: deleting the account removes its waiting-list entries and keeps the acknowledgement without the link; deleting the case removes its children', async () => {
    expect((await q(`SELECT count(*)::int AS n FROM "ServiceWaitlistEntry"`))[0].n).toBe(2);
    await q(`DELETE FROM "CitizenUser" WHERE id = $1`, [`${p}-c`]);
    expect((await q(`SELECT count(*)::int AS n FROM "ServiceWaitlistEntry"`))[0].n).toBe(0);
    expect(await q(`SELECT id, "signerCitizenUserId", status FROM "AcknowledgementRequest"`)).toEqual([{ id: 'k1', signerCitizenUserId: null, status: 'ACKNOWLEDGED' }]);
    expect((await q(`SELECT count(*)::int AS n FROM "AcknowledgementEvent"`))[0].n).toBe(1);
    await q(`DELETE FROM "SharedDiagnostic" WHERE id = $1`, [`${p}-d`]);   // (cascades to the case)
    expect((await q(`SELECT count(*)::int AS n FROM "ProCase" WHERE id = $1`, [`${p}-case`]))[0].n).toBe(0);
    for (const t of ['ProCaseEpisode', 'ProCaseAppointmentLink', 'ProCaseGoal', 'ProTask', 'ProCaseContact', 'ProCaseDocument', 'ProCaseDocumentVersion', 'AcknowledgementRequest', 'AcknowledgementEvent', 'OutcomeObservation']) {
      expect((await q(`SELECT count(*)::int AS n FROM "${t}"`))[0].n, t).toBe(0);
    }
    // deleting a whole structure removes every 0066 row of it in one statement (NO ACTION self / unit references included)
    await q(`DELETE FROM "Structure" WHERE id = $1`, [`${p}-sa`]);
    for (const t of TABLES) expect((await q(`SELECT count(*)::int AS n FROM "${t}" WHERE "structureId" = $1`, [`${p}-sa`]))[0].n, t).toBe(0);
  });
});

describe.skipIf(!hasDatabase)('migration 0066 on an existing database: 0065 → 0066 → rollback → 0066', () => {
  const NAME = `ada_s66_upgrade_${stamp}`;
  const p = 'r11u';
  let admin; let pool; let cut; let before;
  // R11 0067: this scenario stops at 0066 (a journal cut at idx 66); 0067 has its own up / down test (r11-migration-0067-db)
  const journal = () => JSON.parse(fs.readFileSync('drizzle/meta/_journal.json', 'utf8')).entries.filter((e) => e.idx <= 66);
  const down = () => pool.query(fs.readFileSync(DOWN, 'utf8'));
  let cut66;
  const up = () => migrate(drizzle(pool), { migrationsFolder: cut66 });

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    pool = await makeDb(admin, NAME);
    // a copy of the migrations folder whose journal stops at 0065 (the state of a database migrated before this change)
    cut = fs.mkdtempSync(path.join(os.tmpdir(), 'ada-s66-'));
    fs.mkdirSync(path.join(cut, 'meta'));
    const entries = journal().filter((e) => e.idx <= 65);
    fs.writeFileSync(path.join(cut, 'meta', '_journal.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync('drizzle/meta/_journal.json', 'utf8')), entries }));
    for (const e of entries) fs.copyFileSync(path.join('drizzle', `${e.tag}.sql`), path.join(cut, `${e.tag}.sql`));
    cut66 = fs.mkdtempSync(path.join(os.tmpdir(), 'ada-s66b-'));
    fs.mkdirSync(path.join(cut66, 'meta'));
    fs.writeFileSync(path.join(cut66, 'meta', '_journal.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync('drizzle/meta/_journal.json', 'utf8')), entries: journal() }));
    for (const e of journal()) fs.copyFileSync(path.join('drizzle', `${e.tag}.sql`), path.join(cut66, `${e.tag}.sql`));
    await migrate(drizzle(pool), { migrationsFolder: cut });
    await seedBase(pool, p);
    before = await existingRows(pool);
  }, 240000);
  afterAll(async () => {
    await pool?.end().catch(() => {});
    await admin?.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`).catch(() => {});
    await admin?.end().catch(() => {});
    if (cut) fs.rmSync(cut, { recursive: true, force: true });
    if (cut66) fs.rmSync(cut66, { recursive: true, force: true });
  });

  it('before: 0065 is the newest recorded migration, no 0066 object exists, the CHECK has its 11 kinds, no drift', async () => {
    expect((await recorded(pool)).at(-1)).toBe(String(journal().find((e) => e.tag === '0065_tg_telegram_link').when));
    expect(await tablesPresent(pool)).toBe(0);
    expect(await parentKeysPresent(pool)).toBe(0);
    expect(await kindCheck(pool)).not.toContain('EPISODE_OPENED');
    expect((await drift(pool)).findings).toEqual([]);
    expect(before.ProCase).toHaveLength(1); expect(before.ProCaseEvent).toHaveLength(2); expect(before.ProAppointment).toHaveLength(2); expect(before.Referral).toHaveLength(1);
  });

  it('up: exactly 0066 is applied; every existing row is identical; no drift', async () => {
    await up();
    expect(await recorded(pool)).toEqual(journal().map((e) => String(e.when)));
    expect(await tablesPresent(pool)).toBe(TABLES.length);
    expect(await parentKeysPresent(pool)).toBe(PARENT_KEYS.length);
    expect(await kindCheck(pool)).toContain("'EPISODE_OPENED'");
    expect(await existingRows(pool)).toEqual(before);
    expect((await drift(pool)).findings).toEqual([]);
  });

  it('the rollback refuses while a 0066 row or a 0066 event kind exists, and changes nothing then', async () => {
    await pool.query(`INSERT INTO "OrgUnit" (id, "structureId", kind, name, "updatedAt") VALUES ('u1', $1, 'SITE', 'Site', now())`, [`${p}-sa`]);
    await expect(down()).rejects.toThrow(/0066_down refused: rows exist/);
    expect(await tablesPresent(pool)).toBe(TABLES.length);
    await pool.query(`DELETE FROM "OrgUnit" WHERE id = 'u1'`);
    await pool.query(`INSERT INTO "ProCaseEvent" (id, "caseId", "structureId", kind) VALUES ('evx', $1, $2, 'EPISODE_OPENED')`, [`${p}-case`, `${p}-sa`]);
    await expect(down()).rejects.toThrow(/0066_down refused: case history/);
    expect(await recorded(pool)).toEqual(journal().map((e) => String(e.when)));
    await pool.query(`DELETE FROM "ProCaseEvent" WHERE id = 'evx'`);
    expect(await existingRows(pool)).toEqual(before);
  });

  it('down (twice): every 0066 object is gone, the 11-kind CHECK is back, the journal row is forgotten, no drift, existing rows identical', async () => {
    for (let i = 0; i < 2; i += 1) {
      await down();
      expect(await tablesPresent(pool)).toBe(0);
      expect(await parentKeysPresent(pool)).toBe(0);
      expect((await pool.query(`SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'ada_document_version_freeze'`)).rows[0].n).toBe(0);
      const def = await kindCheck(pool);
      for (const k of OLD_KINDS) expect(def).toContain(`'${k}'`);
      expect(def).not.toContain('EPISODE_OPENED');
      expect(await recorded(pool)).toEqual(journal().slice(0, -1).map((e) => String(e.when)));
      expect((await drift(pool)).findings).toEqual([]);
      expect(await existingRows(pool)).toEqual(before);
    }
  });

  it('up again: exactly 0066 is re-applied, existing rows identical, no drift', async () => {
    await up();
    expect(await recorded(pool)).toEqual(journal().map((e) => String(e.when)));
    expect(await tablesPresent(pool)).toBe(TABLES.length);
    expect(await existingRows(pool)).toEqual(before);
    expect((await drift(pool)).findings).toEqual([]);
  });
});
