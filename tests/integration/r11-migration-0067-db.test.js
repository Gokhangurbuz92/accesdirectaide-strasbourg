/**
 * R11 — migration 0067 (administrator MFA recovery codes, support ticket lifecycle + SupportMessage thread, append-only re-wrap trigger, notice-ledger
 * kinds) on THROWAWAY databases of the local cluster (names ada_s67_*), synthetic rows and synthetic keys only.
 *   fresh    every migration through drizzle's migrator: the new columns / table / constraints, the widened CHECKs (strict supersets), the re-wrap trigger
 *            on the four append-only ledgers, no physical drift; the trigger: a normal UPDATE is still refused; with ada.key_rotation = 'on' only a sealed
 *            column may change, sealed to sealed; the application re-wrap (rewrapAppendOnlySealed / rewrapAll) re-keys append-only rows and refuses an
 *            envelope whose plaintext differs even with the GUC.
 *   upgrade  0000–0066 applied (journal cut at 0066) + representative rows (support requests, notices, administrator, append-only ledgers) → 0067 →
 *            rollback (refusals first, then twice) → 0067 again: existing rows identical at every step, no drift.
 * Skipped without DATABASE_URL.
 */
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadMigrations, physicalDrift, readCatalogue } from '../../scripts/db-migrate-guard.mjs';

const hasDatabase = !!process.env.DATABASE_URL;
const TAG = '0067_r11_recovery_support_rekey';
const DOWN = 'drizzle/rollback/0067_down.sql';
const SEALED = 'v2:kid:q:wrapped:payload';
const withDb = (url, name) => { const u = new URL(url); u.pathname = `/${name}`; return u.toString(); };
const stamp = Date.now().toString(36);
const NEW_SUPPORT_COLUMNS = ['priority', 'reference', 'assigneeRole', 'independentRouting', 'followUpAt', 'reopenedAt'];
const REWRAP_TRIGGERS = ['AppointmentRequestAction_append_only', 'ProCaseGoal_append_only', 'ProCaseContact_append_only', 'SupportMessage_append_only'];

async function makeDb(admin, name) {
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.query(`ALTER DATABASE ${name} SET timezone TO 'UTC'`);
  const pool = new pg.Pool({ connectionString: withDb(process.env.DATABASE_URL, name), max: 3 });
  // DROP DATABASE … WITH (FORCE) in afterAll terminates any connection still open (57P01); pg emits it on the pool — only that one is expected
  pool.on('error', (e) => { if (/** @type {any} */ (e)?.code !== '57P01') throw e; });
  await pool.query('CREATE EXTENSION IF NOT EXISTS unaccent; CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS vector;');
  return pool;
}
const codeOf = async (pool, text, params) => { try { await pool.query(text, params); return ''; } catch (e) { return e.code || String(e.message); } };
const recorded = async (pool) => (await pool.query('SELECT created_at::text AS w FROM drizzle.__drizzle_migrations ORDER BY created_at')).rows.map((r) => r.w);
const checkDef = async (pool, name) => (await pool.query(`SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname = $1`, [name])).rows[0]?.d || '';
const triggerFn = async (pool, tg) => (await pool.query(`SELECT p.proname AS f FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE t.tgname = $1 AND NOT t.tgisinternal`, [tg])).rows[0]?.f || null;
const supportColumns = async (pool) => (await pool.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'SupportRequest' AND column_name = ANY($1)`, [NEW_SUPPORT_COLUMNS])).rows[0].n;
const adminColumns = async (pool) => (await pool.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'AdminUser' AND column_name IN ('mfaRecoveryCodes', 'mfaRecoveryCodesIssuedAt')`)).rows[0].n;
const hasTable = async (pool, t) => (await pool.query(`SELECT to_regclass($1) IS NOT NULL AS ok`, [`"${t}"`])).rows[0].ok;
async function drift(pool) {
  const m = loadMigrations('drizzle');
  const whens = new Set(await recorded(pool));
  const applied = m.entries.filter((e) => whens.has(String(e.when))).map((e) => e.tag);
  const client = await pool.connect();
  try { return physicalDrift(m.entries, m.files, applied, await readCatalogue(client)); } finally { client.release(); }
}

/** the base rows (from the 0066 test): two structures, members, services, appointments, a citizen, a dossier, a case, a referral */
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
/** 0066-level rows the upgrade must keep: support requests (0026 shape), notices of the 0045 kinds, an administrator, append-only ledger rows */
async function seedLegacy(pool, p) {
  await seedBase(pool, p);
  await pool.query(`INSERT INTO "SupportRequest" (id, category, "messageEncrypted", status, "createdAt", "updatedAt", "closedAt") VALUES
    ($1, 'ACCOUNT', $3, 'OPEN', now(), now(), NULL), ($2, 'PRIVACY', $3, 'CLOSED', now(), now(), now())`, [`${p}-sr1`, `${p}-sr2`, SEALED]);
  await pool.query(`INSERT INTO "AppointmentNotice" (id, "appointmentId", kind, recipient, channel, status) VALUES ($1, $2, 'REQUEST_RECEIVED', 'structure', 'in_app', 'DELIVERED'), ($3, $2, 'RESCHEDULED', 'citizen', 'email', 'TEST_RECORDED')`,
    [`${p}-n1`, `${p}-ra`, `${p}-n2`]);
  await pool.query(`INSERT INTO "AdminUser" (id, email, password, role, "createdAt", "updatedAt", "failedLoginAttempts", "mfaEnabled") VALUES ($1, $2, 'x', 'admin', now(), now(), 0, true)`, [`${p}-adm`, `${p}-adm@example.test`]);
  await pool.query(`INSERT INTO "ProCaseContact" (id, "structureId", "caseId", channel, "purposeCode", "occurredAt", "summarySealed") VALUES ($1, $2, $3, 'IN_PERSON', 'FIRST_MEETING', now(), $4)`, [`${p}-cc`, `${p}-sa`, `${p}-case`, SEALED]);
  await pool.query(`INSERT INTO "AppointmentRequestAction" (id, "structureId", "appointmentId", kind, "internalNoteSealed", "idempotencyKey") VALUES ($1, $2, $3, 'ACCEPT', $4, 'key-legacy-0001')`, [`${p}-ara`, `${p}-sa`, `${p}-ra`, SEALED]);
}
const existingRows = async (pool) => {
  const out = {};
  for (const t of ['Structure', 'ProUser', 'ProAppointment', 'ProCase', 'ProCaseEvent', 'Referral', 'AppointmentNotice', 'ProCaseContact', 'AppointmentRequestAction']) {
    out[t] = (await pool.query(`SELECT row_to_json(x)::text AS j FROM "${t}" x ORDER BY id`)).rows.map((r) => r.j);
  }
  // columns of 0026 / 0058 only (0067 adds columns to these two tables; the existing values must not change)
  out.SupportRequest = (await pool.query(`SELECT id, category, "messageEncrypted", "contactEncrypted", status, "assignedTo", "resolutionNote", "createdAt", "updatedAt", "closedAt" FROM "SupportRequest" ORDER BY id`)).rows;
  out.AdminUser = (await pool.query(`SELECT id, email, password, role, "createdAt", "updatedAt", "failedLoginAttempts", "mfaEnabled", "mfaSecret", "sessionsValidAfter" FROM "AdminUser" ORDER BY id`)).rows;
  return out;
};

describe.skipIf(!hasDatabase)('migration 0067 on a fresh database', () => {
  const NAME = `ada_s67_fresh_${stamp}`;
  const p = 's67f';
  let admin; let pool;
  const code = (text, params) => codeOf(pool, text, params);

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    pool = await makeDb(admin, NAME);
    await migrate(drizzle(pool), { migrationsFolder: 'drizzle' });
    await seedLegacy(pool, p);
  }, 240000);
  afterAll(async () => {
    await pool?.end().catch(() => {});
    await admin?.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`).catch(() => {});
    await admin?.end().catch(() => {});
  });

  it('the journal has 0067 at idx 67 (« when » after 0066; R12: 0068 follows it) and the rollback forgets exactly that row', () => {
    const entries = JSON.parse(fs.readFileSync('drizzle/meta/_journal.json', 'utf8')).entries;
    const last = entries.find((e) => e.tag === TAG);
    expect([last.idx, last.tag]).toEqual([67, TAG]);
    expect(last.when).toBeGreaterThan(entries[66].when);
    expect(entries[68]?.tag).toBe('0068_r12_events_waitlist_academy');
    expect(fs.readFileSync(DOWN, 'utf8')).toContain(`DELETE FROM drizzle.__drizzle_migrations WHERE created_at = ${last.when};`);
  });

  it('objects: AdminUser codes, SupportRequest ticket columns, SupportMessage, the re-wrap trigger on four ledgers; CHECKs are strict supersets; no drift', async () => {
    expect((await recorded(pool)).length).toBe(JSON.parse(fs.readFileSync('drizzle/meta/_journal.json', 'utf8')).entries.length);
    expect(await adminColumns(pool)).toBe(2);
    expect(await supportColumns(pool)).toBe(NEW_SUPPORT_COLUMNS.length);
    expect(await hasTable(pool, 'SupportMessage')).toBe(true);
    for (const tg of REWRAP_TRIGGERS) expect(await triggerFn(pool, tg), tg).toBe('ada_append_only_sealed_rewrap');
    // the other append-only ledgers keep the plain trigger
    for (const tg of ['AppointmentAllocation_append_only', 'AcknowledgementEvent_append_only', 'OutcomeObservation_append_only', 'ProCaseEvent_append_only']) expect(await triggerFn(pool, tg), tg).toBe('ada_append_only');
    const cat = await checkDef(pool, 'SupportRequest_category_check');
    for (const k of ['ACCOUNT', 'BOOKING', 'CONTENT', 'PRIVACY', 'ACCESSIBILITY', 'OTHER', 'COMPLAINT', 'CORRECTION', 'SECURITY', 'TECHNICAL']) expect(cat).toContain(`'${k}'`);
    const st = await checkDef(pool, 'SupportRequest_status_check');
    for (const k of ['OPEN', 'IN_PROGRESS', 'ANSWERED', 'CLOSED', 'AWAITING_REQUESTER', 'ESCALATED']) expect(st).toContain(`'${k}'`);
    expect(st).toContain('closedAt');
    const nk = await checkDef(pool, 'AppointmentNotice_kind_check');
    for (const k of ['BOOKED_BY_STRUCTURE', 'REMINDER_J1', 'BOOKED_BY_GUEST', 'GUEST_CODE', 'BOOKED_BY_CITIZEN', 'REQUEST_RECEIVED', 'REQUEST_ACCEPTED', 'REQUEST_REFUSED', 'REQUEST_UPDATE', 'WAITLIST_OFFER', 'WAITLIST_UPDATE']) expect(nk, k).toContain(`'${k}'`);
    expect((await drift(pool)).findings).toEqual([]);
  });

  it('support constraints: categories, states, priority, queue role, reference format and uniqueness, the thread is sealed, append-only and goes with its request', async () => {
    const ins = (id, over = '') => code(`INSERT INTO "SupportRequest" (id, category, "messageEncrypted", status, "createdAt", "updatedAt"${over ? ', ' + over.split('=')[0] : ''}) VALUES ($1, 'COMPLAINT', $2, 'OPEN', now(), now()${over ? ', ' + over.split('=')[1] : ''})`, [id, SEALED]);
    expect(await ins('t1')).toBe('');
    expect(await ins('t2', `priority='SOMETIMES'`)).toBe('23514');
    expect(await ins('t3', `"assigneeRole"='OWNER'`)).toBe('23514');
    expect(await ins('t4', `reference='S-ABCDEFGHJK'`)).toBe('');
    expect(await ins('t5', `reference='S-ABCDEFGHJK'`)).toBe('23505');
    expect(await ins('t6', `reference='12345678'`)).toBe('23514');
    expect(await code(`UPDATE "SupportRequest" SET status = 'AWAITING_REQUESTER' WHERE id = 't1'`)).toBe('');
    expect(await code(`UPDATE "SupportRequest" SET status = 'CLOSED' WHERE id = 't1'`)).toBe('23514');   // closed without its date
    expect(await code(`UPDATE "SupportRequest" SET category = 'WHATEVER' WHERE id = 't1'`)).toBe('23514');
    const msg = (id, over = {}) => code(`INSERT INTO "SupportMessage" (id, "requestId", "authorKind", "authorRef", visibility, "bodySealed") VALUES ($1, 't1', $2, $3, $4, $5)`,
      [id, over.kind ?? 'ADMIN', over.ref === undefined ? 'adm@example.test' : over.ref, over.vis ?? 'INTERNAL', over.body ?? SEALED]);
    expect(await msg('m1')).toBe('');
    expect(await msg('m2', { body: 'texte en clair' })).toBe('23514');
    expect(await msg('m3', { vis: 'PUBLIC' })).toBe('23514');
    expect(await msg('m4', { ref: null })).toBe('23514');   // an ADMIN message names its author
    expect(await msg('m5', { kind: 'SYSTEM', ref: 'x' })).toBe('23514');
    expect(await code(`UPDATE "SupportMessage" SET visibility = 'REPLY' WHERE id = 'm1'`)).toBe('23000');
    expect(await code(`INSERT INTO "SupportMessage" (id, "requestId", "authorKind", visibility, "bodySealed") VALUES ('m6', 'nope', 'SYSTEM', 'INTERNAL', $1)`, [SEALED])).toBe('23503');
    expect(await code(`DELETE FROM "SupportRequest" WHERE id = 't1'`)).toBe('');
    expect((await pool.query(`SELECT count(*)::int AS n FROM "SupportMessage" WHERE id = 'm1'`)).rows[0].n).toBe(0);
  });

  it('notice ledger: the three R11 kinds are accepted, an unknown kind is still refused', async () => {
    for (const k of ['REQUEST_UPDATE', 'WAITLIST_OFFER', 'WAITLIST_UPDATE']) expect(await code(`INSERT INTO "AppointmentNotice" (id, "appointmentId", kind, recipient, channel, status) VALUES ($1, $2, $3, 'citizen', 'email', 'TEST_RECORDED')`, [`nk-${k}`, `${p}-ra`, k]), k).toBe('');
    expect(await code(`INSERT INTO "AppointmentNotice" (id, "appointmentId", kind, recipient, channel, status) VALUES ('nk-x', $1, 'NOT_A_KIND', 'citizen', 'email', 'TEST_RECORDED')`, [`${p}-ra`])).toBe('23514');
  });

  it('re-wrap trigger: a normal UPDATE is refused; with ada.key_rotation only a sealed column may change, sealed to sealed; everything else refused', async () => {
    const C = `${p}-cc`;
    expect(await code(`UPDATE "ProCaseContact" SET "summarySealed" = 'v2:kid:q:other:payload' WHERE id = $1`, [C])).toBe('23000');   // no GUC
    const inRotation = async (stmt, params) => {
      const client = await pool.connect();
      try { await client.query('BEGIN'); await client.query(`SELECT set_config('ada.key_rotation', 'on', true)`); await client.query(stmt, params); await client.query('COMMIT'); return ''; }
      catch (e) { await client.query('ROLLBACK').catch(() => {}); return e.code || String(e.message); } finally { client.release(); }
    };
    expect(await inRotation(`UPDATE "ProCaseContact" SET "purposeCode" = 'OTHER_PURPOSE' WHERE id = $1`, [C])).toBe('23000');
    expect(await inRotation(`UPDATE "ProCaseContact" SET "summarySealed" = 'v2:kid:q:other:payload', "purposeCode" = 'OTHER_PURPOSE' WHERE id = $1`, [C])).toBe('23000');
    expect(await inRotation(`UPDATE "ProCaseContact" SET "summarySealed" = NULL WHERE id = $1`, [C])).toBe('23000');
    expect(await inRotation(`UPDATE "AppointmentRequestAction" SET "citizenExtraSealed" = $2 WHERE id = $1`, [`${p}-ara`, SEALED])).toBe('23000');   // NULL → value is not a re-wrap
    expect(await inRotation(`UPDATE "ProCaseContact" SET "summarySealed" = 'v2:kid:q:other:payload' WHERE id = $1`, [C])).toBe('');
    // the GUC is transaction-local: the next statement outside the rotation is refused again
    expect(await code(`UPDATE "ProCaseContact" SET "summarySealed" = $2 WHERE id = $1`, [C, SEALED])).toBe('23000');
    // the plain ledgers never accept it
    expect(await inRotation(`UPDATE "ProCaseEvent" SET "toValue" = 'X' WHERE id = $1`, [`${p}-ev1`])).toBe('23000');
  });

  it('application re-wrap: rewrapAll re-keys append-only rows (plaintext unchanged); a different plaintext is refused even inside the rotation', async () => {
    const dk = await import('../../api/lib/data-keys.js');
    const rot = await import('../../api/_services/key-rotation.js');
    const features = await import('../../api/_utils/schema-features.js');
    const ORIG = process.env.ADA_ENCRYPTION_KEY; const ORIG_PREV = process.env.ADA_ENCRYPTION_KEY_PREVIOUS;
    const K1 = crypto.randomBytes(32).toString('hex'); const K2 = crypto.randomBytes(32).toString('hex');
    const db = drizzle(pool);
    try {
      process.env.ADA_ENCRYPTION_KEY = K1; process.env.ADA_ENCRYPTION_KEY_PREVIOUS = '';
      const ctxCase = { purpose: 'case-note', context: `case:${p}-case` }; const ctxReq = { purpose: 'case-note', context: `rdv-request:${p}-ra` };
      await pool.query(`INSERT INTO "SupportRequest" (id, category, "messageEncrypted", status, "createdAt", "updatedAt") VALUES ('rk-sr', 'OTHER', $1, 'OPEN', now(), now())`, [dk.sealText('demande', { purpose: 'support-request', context: 'support:rk-sr' })]);
      await pool.query(`INSERT INTO "SupportMessage" (id, "requestId", "authorKind", "authorRef", visibility, "bodySealed") VALUES ('rk-m', 'rk-sr', 'ADMIN', 'a@example.test', 'INTERNAL', $1)`, [dk.sealText('note du fil', { purpose: 'support-request', context: 'support-message:rk-sr' })]);
      await pool.query(`INSERT INTO "ProCaseContact" (id, "structureId", "caseId", channel, "purposeCode", "occurredAt", "summarySealed") VALUES ('rk-cc', $1, $2, 'PHONE', 'FOLLOW_UP', now(), $3)`, [`${p}-sa`, `${p}-case`, dk.sealText('résumé factuel', ctxCase)]);
      await pool.query(`INSERT INTO "AppointmentRequestAction" (id, "structureId", "appointmentId", kind, "internalNoteSealed", "idempotencyKey") VALUES ('rk-ara', $1, $2, 'REQUEST_CLARIFICATION', $3, 'key-rk-ara-0001')`, [`${p}-sa`, `${p}-ra`, dk.sealText('note interne', ctxReq)]);
      // the rows sealed with the shape-only SEALED value are not real envelopes: they are removed from this database before the run (counted as failed otherwise)
      await pool.query(`DELETE FROM "ProCaseContact" WHERE id <> 'rk-cc'`); await pool.query(`DELETE FROM "AppointmentRequestAction" WHERE id <> 'rk-ara'`);
      await pool.query(`DELETE FROM "SupportRequest" WHERE id <> 'rk-sr'`);
      process.env.ADA_ENCRYPTION_KEY = K2; process.env.ADA_ENCRYPTION_KEY_PREVIOUS = K1;
      features.forgetCaseworkSchema(db); features.forgetSupportTicketSchema(db);
      const dry = await rot.rewrapAll({ apply: false, db });
      for (const kind of ['ProCaseContact.summarySealed', 'AppointmentRequestAction.internalNoteSealed', 'SupportMessage.bodySealed']) expect(dry.byKind[kind]?.needing, kind).toBe(1);
      // the application refuses an envelope of another plaintext, even with the GUC it would set
      const [row] = (await pool.query(`SELECT "summarySealed" AS v FROM "ProCaseContact" WHERE id = 'rk-cc'`)).rows;
      const forged = dk.sealText('résumé MODIFIÉ', ctxCase);
      await expect(rot.rewrapAppendOnlySealed(db, { table: 'ProCaseContact', idCol: 'id', col: 'summarySealed', purpose: 'case-note' }, 'rk-cc', row.v, forged, ctxCase.context)).rejects.toThrow(/REWRAP_PLAINTEXT_MISMATCH/);
      expect((await pool.query(`SELECT "summarySealed" AS v FROM "ProCaseContact" WHERE id = 'rk-cc'`)).rows[0].v).toBe(row.v);
      const run = await rot.rewrapAll({ apply: true, db });
      expect(run.failed).toBe(0);
      for (const kind of ['ProCaseContact.summarySealed', 'AppointmentRequestAction.internalNoteSealed', 'SupportMessage.bodySealed']) expect(run.byKind[kind]?.updated, kind).toBe(1);
      const status = await rot.rewrapAll({ apply: false, db });
      expect(status.needing).toBe(0); expect(status.failed).toBe(0);
      process.env.ADA_ENCRYPTION_KEY_PREVIOUS = '';   // K1 retired: everything still opens with K2
      const one = async (q) => (await pool.query(q)).rows[0].v;
      expect(dk.openText(await one(`SELECT "summarySealed" AS v FROM "ProCaseContact" WHERE id = 'rk-cc'`), ctxCase)).toBe('résumé factuel');
      expect(dk.openText(await one(`SELECT "internalNoteSealed" AS v FROM "AppointmentRequestAction" WHERE id = 'rk-ara'`), ctxReq)).toBe('note interne');
      expect(dk.openText(await one(`SELECT "bodySealed" AS v FROM "SupportMessage" WHERE id = 'rk-m'`), { purpose: 'support-request', context: 'support-message:rk-sr' })).toBe('note du fil');
      // after the rotation, the ledgers are append-only again
      expect(await code(`UPDATE "ProCaseContact" SET "summarySealed" = "summarySealed" || '' WHERE id = 'rk-cc'`)).toBe('23000');
    } finally {
      process.env.ADA_ENCRYPTION_KEY = ORIG; process.env.ADA_ENCRYPTION_KEY_PREVIOUS = ORIG_PREV ?? '';
    }
  });
});

describe.skipIf(!hasDatabase)('migration 0067 on an existing database: 0066 → 0067 → rollback → 0067', () => {
  const NAME = `ada_s67_upgrade_${stamp}`;
  const p = 's67u';
  let admin; let pool; let cut; let cut67; let before; let noticeDef0066;
  // R12: the journal continues with 0068; this scenario is 0066 → 0067 → rollback → 0067, so it migrates from a folder cut at 0067
  const journal = () => JSON.parse(fs.readFileSync('drizzle/meta/_journal.json', 'utf8')).entries.filter((e) => e.idx <= 67);
  const down = () => pool.query(fs.readFileSync(DOWN, 'utf8'));
  const up = () => migrate(drizzle(pool), { migrationsFolder: cut67 });
  const state = async () => ({ admin: await adminColumns(pool), support: await supportColumns(pool), thread: await hasTable(pool, 'SupportMessage'),
    trigger: await triggerFn(pool, 'ProCaseContact_append_only'), fn: (await pool.query(`SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'ada_append_only_sealed_rewrap'`)).rows[0].n,
    category: (await checkDef(pool, 'SupportRequest_category_check')).includes("'COMPLAINT'"), status: (await checkDef(pool, 'SupportRequest_status_check')).includes("'ESCALATED'"),
    notice: (await checkDef(pool, 'AppointmentNotice_kind_check')).includes("'WAITLIST_OFFER'"), notice45: (await checkDef(pool, 'AppointmentNotice_kind_check')).includes("'REQUEST_RECEIVED'") });
  const BEFORE = { admin: 0, support: 0, thread: false, trigger: 'ada_append_only', fn: 0, category: false, status: false, notice: false, notice45: true };
  const AFTER = { admin: 2, support: 6, thread: true, trigger: 'ada_append_only_sealed_rewrap', fn: 1, category: true, status: true, notice: true, notice45: true };

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    pool = await makeDb(admin, NAME);
    cut = fs.mkdtempSync(path.join(os.tmpdir(), 'ada-s67-'));
    fs.mkdirSync(path.join(cut, 'meta'));
    const entries = journal().filter((e) => e.idx <= 66);
    fs.writeFileSync(path.join(cut, 'meta', '_journal.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync('drizzle/meta/_journal.json', 'utf8')), entries }));
    for (const e of entries) fs.copyFileSync(path.join('drizzle', `${e.tag}.sql`), path.join(cut, `${e.tag}.sql`));
    await migrate(drizzle(pool), { migrationsFolder: cut });
    cut67 = fs.mkdtempSync(path.join(os.tmpdir(), 'ada-s67b-'));
    fs.mkdirSync(path.join(cut67, 'meta'));
    fs.writeFileSync(path.join(cut67, 'meta', '_journal.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync('drizzle/meta/_journal.json', 'utf8')), entries: journal() }));
    for (const e of journal()) fs.copyFileSync(path.join('drizzle', `${e.tag}.sql`), path.join(cut67, `${e.tag}.sql`));
    await seedLegacy(pool, p);
    before = await existingRows(pool);
    noticeDef0066 = await checkDef(pool, 'AppointmentNotice_kind_check');
  }, 240000);
  afterAll(async () => {
    await pool?.end().catch(() => {});
    await admin?.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`).catch(() => {});
    await admin?.end().catch(() => {});
    if (cut) fs.rmSync(cut, { recursive: true, force: true });
    if (cut67) fs.rmSync(cut67, { recursive: true, force: true });
  });

  it('before: 0066 is the newest recorded migration, no 0067 object, no drift', async () => {
    expect((await recorded(pool)).at(-1)).toBe(String(journal().find((e) => e.tag === '0066_r11_casework_allocation').when));
    expect(await state()).toEqual(BEFORE);
    expect((await drift(pool)).findings).toEqual([]);
  });

  it('up: exactly 0067 is applied; every existing row is identical (new columns at their defaults); no drift', async () => {
    await up();
    expect(await recorded(pool)).toEqual(journal().map((e) => String(e.when)));
    expect(await state()).toEqual(AFTER);
    expect(await existingRows(pool)).toEqual(before);
    expect((await pool.query(`SELECT DISTINCT priority, reference, "independentRouting" FROM "SupportRequest"`)).rows).toEqual([{ priority: 'NORMAL', reference: null, independentRouting: false }]);
    expect((await pool.query(`SELECT "mfaRecoveryCodes" FROM "AdminUser"`)).rows).toEqual([{ mfaRecoveryCodes: null }]);
    expect((await drift(pool)).findings).toEqual([]);
  });

  it('the rollback refuses while a thread message, a 0067 ticket value or recovery codes exist — and changes nothing then', async () => {
    await pool.query(`INSERT INTO "SupportMessage" (id, "requestId", "authorKind", "authorRef", visibility, "bodySealed") VALUES ('um1', $1, 'ADMIN', 'a@example.test', 'INTERNAL', $2)`, [`${p}-sr1`, SEALED]);
    await expect(down()).rejects.toThrow(/0067_down refused: rows exist in SupportMessage/);
    await pool.query(`DELETE FROM "SupportMessage" WHERE id = 'um1'`);
    await pool.query(`UPDATE "SupportRequest" SET priority = 'HIGH' WHERE id = $1`, [`${p}-sr1`]);
    await expect(down()).rejects.toThrow(/0067_down refused: a support request/);
    await pool.query(`UPDATE "SupportRequest" SET priority = 'NORMAL' WHERE id = $1`, [`${p}-sr1`]);
    await pool.query(`UPDATE "AdminUser" SET "mfaRecoveryCodes" = '{r1$abc}' WHERE id = $1`, [`${p}-adm`]);
    await expect(down()).rejects.toThrow(/0067_down refused: an administrator holds/);
    await pool.query(`UPDATE "AdminUser" SET "mfaRecoveryCodes" = NULL WHERE id = $1`, [`${p}-adm`]);
    expect(await state()).toEqual(AFTER);
    expect(await recorded(pool)).toEqual(journal().map((e) => String(e.when)));
  });

  it('down (twice): every 0067 object is gone, the 0066 triggers and CHECKs are back, R11 notice rows deleted, journal row forgotten, no drift, existing rows identical', async () => {
    await pool.query(`INSERT INTO "AppointmentNotice" (id, "appointmentId", kind, recipient, channel, status) VALUES ('un1', $1, 'WAITLIST_OFFER', 'citizen', 'email', 'TEST_RECORDED')`, [`${p}-ra`]);
    for (let i = 0; i < 2; i += 1) {
      await down();
      expect(await state()).toEqual(BEFORE);
      // AUD-020: the notice CHECK is back with 0045's exact text (order included), not a sorted equivalent
      expect(await checkDef(pool, 'AppointmentNotice_kind_check')).toBe(noticeDef0066);
      expect((await pool.query(`SELECT count(*)::int AS n FROM "AppointmentNotice" WHERE id = 'un1'`)).rows[0].n).toBe(0);
      expect(await recorded(pool)).toEqual(journal().slice(0, -1).map((e) => String(e.when)));
      expect((await drift(pool)).findings).toEqual([]);
      expect(await existingRows(pool)).toEqual(before);
      expect(await codeOf(pool, `UPDATE "ProCaseContact" SET "purposeCode" = 'X_Y' WHERE id = $1`, [`${p}-cc`])).toBe('23000');
    }
  });

  it('up again: exactly 0067 is re-applied, existing rows identical, no drift', async () => {
    await up();
    expect(await recorded(pool)).toEqual(journal().map((e) => String(e.when)));
    expect(await state()).toEqual(AFTER);
    expect(await existingRows(pool)).toEqual(before);
    expect((await drift(pool)).findings).toEqual([]);
  });
});
