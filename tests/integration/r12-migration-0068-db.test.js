/**
 * R12 — migration 0068 (event waiting list, academy audience / sources, event attendance counts) on a THROWAWAY database of the local cluster:
 *   up       every migration through drizzle's own migrator: the columns, the widened CHECKs (text), the new CHECKs and the partial index; no drift
 *   refused  drizzle/rollback/0068_down.sql refuses while a person waits / is offered a place, or an item carries sources, an audience or attendance
 *   down     the two 0053 CHECKs restored exactly, the columns, CHECKs and index gone, the journal row forgotten; idempotent; registrations kept
 *   without  the code on a database without 0068: registration works, a full event has no waiting list, a page cannot be approved (no source can be
 *            stored), the indicators say « not measured » for the waiting list, the export reads null for the 0068 columns
 *   up again only 0068 is applied, on the rows as they are
 * Synthetic rows only. Skipped without DATABASE_URL (a local cluster where the test role may create a database).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { rollbacksAfter } from './migration-rollbacks.js';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import * as schema from '../../src/db/schema.js';
import { loadMigrations, physicalDrift, readCatalogue } from '../../scripts/db-migrate-guard.mjs';

const hasDatabase = !!process.env.DATABASE_URL;
const NAME = `ada_r12_mig_${Date.now().toString(36)}_test`;
const TAG = '0068_r12_events_waitlist_academy';
const DOWN = 'drizzle/rollback/0068_down.sql';
const withDb = (url, name) => { const u = new URL(url); u.pathname = `/${name}`; return u.toString(); };
const DAY = 86400e3;
const OLD_STATUS = `CHECK ((status = ANY (ARRAY['REGISTERED'::text, 'CANCELLED'::text])))`;

describe.skipIf(!hasDatabase)('migration 0068: up → refused → down → code without it → up', () => {
  let admin; let pool; let when; let db;
  const q = async (text, params) => (await pool.query(text, params)).rows;
  const journalRow = async () => (await q('SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations WHERE created_at = $1', [when]))[0].n;
  const cols = async () => (await q(`SELECT count(*)::int AS n FROM information_schema.columns WHERE (table_name = 'EventRegistration' AND column_name IN ('waitlistedAt', 'offerExpiresAt'))
    OR (table_name = 'AcademyItem' AND column_name IN ('audience', 'sources', 'attendance'))`))[0].n;
  const checkDef = async (name) => (await q(`SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname = $1`, [name]))[0]?.d || '';
  const up = () => migrate(drizzle(pool), { migrationsFolder: 'drizzle' });
  // R12 B12 / AUD-021 / P8-SEL: 0069, 0070, 0071 (and any later one) follow 0068 — their rollbacks run first (drizzle would otherwise skip a forgotten 0068 behind the newer 0069)
  const down = async () => { for (const f of rollbacksAfter(68)) await pool.query(fs.readFileSync(f, 'utf8')); return pool.query(fs.readFileSync(DOWN, 'utf8')); };
  const drift = async () => {
    const m = loadMigrations('drizzle');
    const whens = new Set((await q('SELECT created_at::text AS w FROM drizzle.__drizzle_migrations')).map((r) => r.w));
    const client = await pool.connect();
    try { return physicalDrift(m.entries, m.files, m.entries.filter((e) => whens.has(String(e.when))).map((e) => e.tag), await readCatalogue(client)); } finally { client.release(); }
  };

  beforeAll(async () => {
    when = JSON.parse(fs.readFileSync('drizzle/meta/_journal.json', 'utf8')).entries.find((e) => e.tag === TAG).when;
    admin = new pg.Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    await admin.query(`CREATE DATABASE ${NAME}`);
    await admin.query(`ALTER DATABASE ${NAME} SET timezone TO 'UTC'`);
    pool = new pg.Pool({ connectionString: withDb(process.env.DATABASE_URL, NAME), max: 3 });
    pool.on('error', (e) => { if (/** @type {any} */ (e)?.code !== '57P01') throw e; });   // AUD-411: FORCE drop terminates pooled connections
    await pool.query('CREATE EXTENSION IF NOT EXISTS unaccent; CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS vector;');
    db = drizzle(pool, { schema });
    await up();
    await pool.query(`INSERT INTO "CitizenUser" (id, email, "passwordHash", "updatedAt") VALUES ('c1', 'c1@example.test', 'x', NOW()), ('c2', 'c2@example.test', 'x', NOW()), ('c3', 'c3@example.test', 'x', NOW())`);
    await pool.query(`INSERT INTO "AcademyItem" (id, kind, status, slug, title, "createdBy", "updatedBy", "updatedAt", "publishedAt", "approvedBy", "startsAt", "endsAt", capacity, "venueName", "venueAddress", "venueCommune", "organizerName", "accessibilityFeatures")
      VALUES ('e1', 'EVENT', 'published', 'atelier-e1', 'Atelier', 'a@example.test', 'a@example.test', NOW(), NOW(), 'b@example.test', $1, $2, 1, 'Salle', '1 rue', 'Strasbourg', 'Asso', ARRAY['STEP_FREE_ACCESS'])`,
    [new Date(Date.now() + 5 * DAY), new Date(Date.now() + 5 * DAY + 3600e3)]);
  }, 180000);
  afterAll(async () => {
    await pool?.end().catch(() => {});
    await admin?.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`).catch(() => {});
    await admin?.end().catch(() => {});
  });

  it('up: the five columns, the widened CHECKs, the new CHECKs and the partial index exist; 0068 is recorded; no physical drift', async () => {
    expect(await cols()).toBe(5); expect(await journalRow()).toBe(1);
    expect(await checkDef('EventRegistration_status_check')).toMatch(/WAITLISTED.*OFFERED.*EXPIRED/);
    expect(await checkDef('EventRegistration_need_state_check')).toMatch(/WAITLISTED/);
    expect(await checkDef('EventRegistration_waitlist_check')).toMatch(/offerExpiresAt/);
    expect(await checkDef('AcademyItem_audience_check')).toMatch(/CITIZEN/);
    expect((await q(`SELECT indexdef FROM pg_indexes WHERE indexname = 'EventRegistration_waitlist_idx'`))[0].indexdef).toMatch(/WHERE \(status = 'WAITLISTED'::text\)/);
    expect((await drift()).findings).toEqual([]);
    const ev = await import('../../api/_services/academy-events.js');
    expect(await ev.academyV2Available(db)).toBe(true);
  });

  it('the rollback is refused while a person waits for a place, or while an item carries sources / audience / attendance', async () => {
    await pool.query(`INSERT INTO "EventRegistration" (id, "itemId", "citizenUserId", status, "updatedAt") VALUES ('r1', 'e1', 'c1', 'REGISTERED', NOW())`);
    await pool.query(`INSERT INTO "EventRegistration" (id, "itemId", "citizenUserId", status, "waitlistedAt", "updatedAt") VALUES ('r2', 'e1', 'c2', 'WAITLISTED', NOW(), NOW())`);
    await expect(down()).rejects.toThrow(/0068_down refused: a registration is on the waiting list/);
    await pool.query(`UPDATE "EventRegistration" SET status = 'CANCELLED', "cancelledAt" = NOW() WHERE id = 'r2'`);
    await pool.query(`UPDATE "AcademyItem" SET audience = 'PRO' WHERE id = 'e1'`);
    await expect(down()).rejects.toThrow(/0068_down refused: an academy item carries/);
    await pool.query(`UPDATE "AcademyItem" SET audience = 'ALL' WHERE id = 'e1'`);
    expect(await cols()).toBe(5); expect(await journalRow()).toBe(1);
  });

  it('down: the 0053 CHECKs restored exactly, the 0068 objects gone, the journal row forgotten; twice is harmless; the registrations stay', async () => {
    await down(); await down();
    expect(await cols()).toBe(0); expect(await journalRow()).toBe(0);
    expect(await checkDef('EventRegistration_status_check')).toBe(OLD_STATUS);
    expect(await checkDef('EventRegistration_need_state_check')).not.toMatch(/WAITLISTED/);
    expect(await checkDef('EventRegistration_waitlist_check')).toBe('');
    expect((await q(`SELECT count(*)::int AS n FROM pg_indexes WHERE indexname = 'EventRegistration_waitlist_idx'`))[0].n).toBe(0);
    expect((await q(`SELECT id, status FROM "EventRegistration" ORDER BY id`))).toEqual([{ id: 'r1', status: 'REGISTERED' }, { id: 'r2', status: 'CANCELLED' }]);
    expect((await drift()).findings).toEqual([]);
  });

  it('the code on a database without 0068: registration works, no waiting list, a page cannot be approved, indicators « not measured », export null', async () => {
    const ev = await import('../../api/_services/academy-events.js');
    const ind = await import('../../api/_services/event-indicators.js');
    // a fresh client object: the presence check is cached per client for a minute
    const db2 = drizzle(pool, { schema });
    expect(await ev.academySchemaAvailable(db2)).toBe(true);
    expect(await ev.academyV2Available(db2)).toBe(false);
    const reg = ev.eventRegistrations({ db: db2, isAdult: async () => true });
    const full = await reg.register('c3', { itemId: 'e1', waitlist: true });   // r1 holds the only place
    expect(full).toMatchObject({ ok: false, status: 409, code: 'EVENT_FULL', waitlistAvailable: false });
    expect(await reg.accept('c3', 'e1')).toMatchObject({ ok: false, code: 'NO_OFFER' });
    expect(await reg.cancel('c1', 'e1')).toMatchObject({ ok: true, cancelled: true });
    expect(await reg.register('c3', { itemId: 'e1' })).toMatchObject({ ok: true, registered: true });
    const list = await ev.publicList('EVENT', { db: db2 });
    expect(list.find((i) => i.slug === 'atelier-e1')).toMatchObject({ remaining: 0, waitlistOpen: false, audience: 'ALL', sources: [] });
    const wf = ev.academyEditorial({ db: db2, env: {} });
    const lesson = await wf.save('a@example.test', { kind: 'LESSON', title: 'Comprendre un courrier', summary: 'Les rubriques d’un courrier administratif.', body: 'x'.repeat(220),
      sources: [{ url: 'https://www.service-public.fr/x', title: 'Fiche', sourceDate: '2026-10-01', verifiedAt: new Date().toISOString().slice(0, 10) }] });
    expect(lesson.problems).toEqual([]);   // the draft as typed is complete…
    await wf.submit('a@example.test', lesson.id);
    await expect(wf.approve('b@example.test', lesson.id)).rejects.toMatchObject({ code: 'APPROVAL_REFUSED', problems: ['SOURCE_REQUIRED'] });   // …but nothing could be stored
    await expect(wf.attendance('a@example.test', 'e1', {})).rejects.toMatchObject({ code: 'ATTENDANCE_NOT_AVAILABLE', status: 503 });
    const r = await ind.eventIndicators({ db: db2, period: { from: new Date().toISOString().slice(0, 10), to: new Date(Date.now() + 30 * DAY).toISOString().slice(0, 10) }, envVars: {} });
    expect(r.waitlistMeasured).toBe(false);
    expect([r.values.waitlistJoined, r.values.waitlistWaiting, r.values.lessonsPublished.byAudience]).toEqual([null, null, null]);
    expect(r.values.registrations).toBe(1);
    const rows = (await db2.execute(ev.eventRegistrationsExportSql('c3'))).rows;
    expect(rows).toHaveLength(1); expect(rows[0]).toMatchObject({ status: 'REGISTERED', waitlistedAt: null, offerExpiresAt: null });
    expect(await ev.eventInboxItems('c3', { db: db2 })).toEqual([]);
  });

  it('up again applies 0068 only, on the rows as they are', async () => {
    await up();
    expect(await cols()).toBe(5); expect(await journalRow()).toBe(1);
    expect((await q(`SELECT count(*)::int AS n FROM "EventRegistration"`))[0].n).toBe(3);
    expect((await q(`SELECT DISTINCT audience FROM "AcademyItem"`)).map((r) => r.audience)).toEqual(['ALL']);
    expect((await drift()).findings).toEqual([]);
  });
});
