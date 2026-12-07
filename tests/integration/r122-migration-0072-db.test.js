/**
 * R12.2 D4-§24-01 — migration 0072 (support requester key, duplicate link) on a THROWAWAY database of the local cluster:
 *   up        every migration through drizzle's own migrator: two nullable columns and one index; 0072 recorded; no physical drift
 *   code      support.tickets open: a signed-in account repeating an open request creates nothing (the earlier reference is shown); confirmed, it is created
 *             and linked; staff see the link and the other open requests of the same account (never the key); anonymous requests are never compared
 *   down      the columns and the index gone, the journal row forgotten, the requests kept; idempotent; the code then creates requests as before
 *   up again  0072 is applied on the rows as they are
 * Synthetic rows only. Skipped without DATABASE_URL (a local cluster where the test role may create a database).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { rollbacksAfter } from './migration-rollbacks.js';
import * as schema from '../../src/db/schema.js';
import { loadMigrations, physicalDrift, readCatalogue } from '../../scripts/db-migrate-guard.mjs';

const hasDatabase = !!process.env.DATABASE_URL;
const NAME = `ada_r122_mig_${Date.now().toString(36)}_test`;
const TAG = '0072_r122_support_requester';
const DOWN = 'drizzle/rollback/0072_down.sql';
const OPEN_ENV = { ADA_CAPABILITY_ENFORCEMENT: '1', ADA_CAPABILITIES_OPEN: 'support.tickets' };
const withDb = (url, name) => { const u = new URL(url); u.pathname = `/${name}`; return u.toString(); };
const ME = { kind: 'citizen', id: 'r122-cit-a' };
const FIRST = 'Je n’arrive plus à me connecter à mon compte depuis hier soir, le mot de passe est refusé.';
const AGAIN = 'Impossible de me connecter à mon compte depuis hier : mot de passe refusé.';

describe.skipIf(!hasDatabase)('migration 0072: up → code → down → code without it → up', () => {
  let admin; let pool; let when; let support; let features;
  const q = async (text, params) => (await pool.query(text, params)).rows;
  const cols = async () => (await q(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'SupportRequest' AND column_name IN ('requesterKey', 'duplicateOf')`))[0].n;
  const journalRow = async () => (await q('SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations WHERE created_at = $1', [when]))[0].n;
  const up = () => migrate(drizzle(pool), { migrationsFolder: 'drizzle' });
  const down = async () => { for (const f of rollbacksAfter(72)) await pool.query(fs.readFileSync(f, 'utf8')); return pool.query(fs.readFileSync(DOWN, 'utf8')); };
  /** a FRESH drizzle client each time (the schema probes are cached per client) */
  const fresh = () => drizzle(pool, { schema });

  beforeAll(async () => {
    when = JSON.parse(fs.readFileSync('drizzle/meta/_journal.json', 'utf8')).entries.find((e) => e.tag === TAG).when;
    admin = new pg.Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    await admin.query(`CREATE DATABASE ${NAME}`);
    await admin.query(`ALTER DATABASE ${NAME} SET timezone TO 'UTC'`);
    pool = new pg.Pool({ connectionString: withDb(process.env.DATABASE_URL, NAME), max: 3 });
    pool.on('error', (e) => { if (/** @type {any} */ (e)?.code !== '57P01') throw e; });
    await pool.query('CREATE EXTENSION IF NOT EXISTS unaccent; CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS vector;');
    await up();
    support = await import('../../api/_services/support.js');
    features = await import('../../api/_utils/schema-features.js');
  }, 180000);
  afterAll(async () => {
    await pool?.end().catch(() => {});
    await admin?.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`).catch(() => {});
    await admin?.end().catch(() => {});
  });

  it('up: two columns and the index; 0072 recorded; no physical drift; the code sees it', async () => {
    expect(await cols()).toBe(2); expect(await journalRow()).toBe(1);
    expect((await q(`SELECT count(*)::int AS n FROM pg_indexes WHERE indexname = 'SupportRequest_requester_idx'`))[0].n).toBe(1);
    const m = loadMigrations('drizzle');
    const whens = new Set((await q('SELECT created_at::text AS w FROM drizzle.__drizzle_migrations')).map((r) => r.w));
    const client = await pool.connect();
    try { expect(physicalDrift(m.entries, m.files, m.entries.filter((e) => whens.has(String(e.when))).map((e) => e.tag), await readCatalogue(client)).findings).toEqual([]); } finally { client.release(); }
    expect(await features.supportDuplicateSchemaInstalled(fresh())).toBe(true);
  });

  it('a repeat is shown instead of created; confirmed, it is linked; staff see the link and the count, never the key', async () => {
    const db = fresh();
    const a = await support.createRequest({ category: 'ACCOUNT', message: FIRST }, db, OPEN_ENV, { requester: ME });
    expect(a.ok).toBe(true);
    const b = await support.createRequest({ category: 'ACCOUNT', message: AGAIN }, db, OPEN_ENV, { requester: ME });
    expect(b).toMatchObject({ ok: true, duplicate: true, existing: { reference: a.reference } });
    expect((await q('SELECT count(*)::int AS n FROM "SupportRequest"'))[0].n).toBe(1);
    const anon = await support.createRequest({ category: 'ACCOUNT', message: AGAIN }, db, OPEN_ENV, { requester: null });
    expect(anon.duplicate).toBeUndefined();
    const c = await support.createRequest({ category: 'ACCOUNT', message: AGAIN, confirmNew: true }, db, OPEN_ENV, { requester: ME });
    expect(c).toMatchObject({ ok: true, duplicateOf: a.reference });
    const rows = await q('SELECT id, "requesterKey", "duplicateOf" FROM "SupportRequest" ORDER BY "createdAt"');
    expect(rows[0].requesterKey).toMatch(/^[0-9a-f]{64}$/); expect(rows[1].requesterKey).toBeNull(); expect(rows[2].duplicateOf).toBe(rows[0].id);
    const list = await support.listRequests({ actor: 'admin@example.test' }, db, OPEN_ENV);
    const linked = list.requests.find((r) => r.reference === c.reference);
    expect(linked).toMatchObject({ duplicateOfReference: a.reference, sameRequesterOpen: 1 });
    expect(list.requests.find((r) => r.reference === anon.reference)).toMatchObject({ duplicateOfReference: null, sameRequesterOpen: 0 });
    expect(JSON.stringify(list)).not.toMatch(/requesterKey|[0-9a-f]{64}/);
    // an answered request is no longer a duplicate target
    await q(`UPDATE "SupportRequest" SET status = 'ANSWERED' WHERE id IN ($1, $2)`, [rows[0].id, rows[2].id]);
    expect((await support.createRequest({ category: 'ACCOUNT', message: AGAIN }, db, OPEN_ENV, { requester: ME })).duplicate).toBeUndefined();
  });

  it('down: the columns and the index go, the requests stay, idempotent; the code then creates requests as before', async () => {
    const before = (await q('SELECT count(*)::int AS n FROM "SupportRequest"'))[0].n;
    await down(); await down();
    expect(await cols()).toBe(0); expect(await journalRow()).toBe(0);
    expect((await q('SELECT count(*)::int AS n FROM "SupportRequest"'))[0].n).toBe(before);
    const db = fresh();
    expect(await features.supportDuplicateSchemaInstalled(db)).toBe(false);
    const r = await support.createRequest({ category: 'ACCOUNT', message: AGAIN }, db, OPEN_ENV, { requester: ME });
    expect(r).toMatchObject({ ok: true }); expect(r.duplicate).toBeUndefined();
    expect((await support.listRequests({ actor: 'admin@example.test' }, db, OPEN_ENV)).ok).toBe(true);
  });

  it('up again: 0072 is applied on the rows as they are', async () => {
    await up();
    expect(await cols()).toBe(2); expect(await journalRow()).toBe(1);
    expect((await q('SELECT count(*)::int AS n FROM "SupportRequest" WHERE "requesterKey" IS NOT NULL'))[0].n).toBe(0);
  });
});
