/**
 * R12 B12 — migration 0069 (facts of a verified minor ↔ legal guardian link, contest, end) on a THROWAWAY database of the local cluster:
 *   up       every migration through drizzle's own migrator: ten columns, three CHECKs, two indexes; 0069 recorded; no physical drift
 *   refused  drizzle/rollback/0069_down.sql refuses while a link carries recorded facts or is in a B12 state (the older code would read it as live)
 *   down     the columns, CHECKs and indexes gone, the journal row forgotten; idempotent; the C05 links themselves kept
 *   without  the code on a database without 0069: the links are listed, nothing can be verified or contested (VERIFICATION_NOT_INSTALLED), no
 *            guardian is effective (the age gate stays closed)
 *   up again 0069 is applied on the rows as they are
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
const NAME = `ada_r12b_mig_${Date.now().toString(36)}_test`;
const TAG = '0069_r12_minor_guardian_verification';
const DOWN = 'drizzle/rollback/0069_down.sql';
const withDb = (url, name) => { const u = new URL(url); u.pathname = `/${name}`; return u.toString(); };
const COLS = ['authorityKind', 'exercise', 'evidenceKind', 'verificationMethod', 'verifiedAt', 'validUntil', 'majorityOn', 'contestedAt', 'endedAt', 'endReason'];
const POLICY = { configured: true, strongMethods: ['ORIGINAL_SHOWN'], scopes: ['ACCOUNT_STATUS'] };

describe.skipIf(!hasDatabase)('migration 0069: up → refused → down → code without it → up', () => {
  let admin; let pool; let when;
  const q = async (text, params) => (await pool.query(text, params)).rows;
  const journalRow = async () => (await q('SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations WHERE created_at = $1', [when]))[0].n;
  const cols = async () => (await q(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'GuardianRelationship' AND column_name = ANY($1)`, [COLS]))[0].n;
  const constraints = async () => (await q(`SELECT conname FROM pg_constraint WHERE conname LIKE 'GuardianRelationship_b12_%' ORDER BY conname`)).map((r) => r.conname);
  const up = () => migrate(drizzle(pool), { migrationsFolder: 'drizzle' });
  // R12 AUD-021 / P8-SEL: 0070, 0071 (and any later one) follow 0069 — their rollbacks run first (drizzle would otherwise skip a forgotten 0069 behind the newer 0070)
  const down = async () => { for (const f of rollbacksAfter(69)) await pool.query(fs.readFileSync(f, 'utf8')); return pool.query(fs.readFileSync(DOWN, 'utf8')); };
  const drift = async () => {
    const m = loadMigrations('drizzle');
    const whens = new Set((await q('SELECT created_at::text AS w FROM drizzle.__drizzle_migrations')).map((r) => r.w));
    const client = await pool.connect();
    try { return physicalDrift(m.entries, m.files, m.entries.filter((e) => whens.has(String(e.when))).map((e) => e.tag), await readCatalogue(client)); } finally { client.release(); }
  };
  /** the production store on a FRESH drizzle client (the presence check is cached per client for a minute) */
  const freshStore = async () => {
    const g = await import('../../api/_services/guardianship.js');
    const db = drizzle(pool, { schema });
    const s = g.drizzleGuardianStore(db, schema, async () => {}, { ADA_AGE_POLICY_JSON: '' });
    return { g, db, s: { ...s, policy: () => POLICY } };
  };

  beforeAll(async () => {
    when = JSON.parse(fs.readFileSync('drizzle/meta/_journal.json', 'utf8')).entries.find((e) => e.tag === TAG).when;
    admin = new pg.Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    await admin.query(`CREATE DATABASE ${NAME}`);
    await admin.query(`ALTER DATABASE ${NAME} SET timezone TO 'UTC'`);
    pool = new pg.Pool({ connectionString: withDb(process.env.DATABASE_URL, NAME), max: 3 });
    pool.on('error', (e) => { if (/** @type {any} */ (e)?.code !== '57P01') throw e; });   // AUD-411: FORCE drop terminates pooled connections
    await pool.query('CREATE EXTENSION IF NOT EXISTS unaccent; CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS vector;');
    await up();
    await pool.query(`INSERT INTO "CitizenUser" (id, email, "passwordHash", "updatedAt") VALUES ('m1', 'm1@example.test', 'x', NOW()), ('p1', 'p1@example.test', 'x', NOW())`);
    await pool.query(`INSERT INTO "CitizenProfile" ("userId", "ageBand", "updatedAt") VALUES ('m1', 'moins-de-18', NOW()), ('p1', '25-59', NOW())`);
    await pool.query(`INSERT INTO "GuardianRelationship" (id, "minorId", "guardianId", status, scopes, "updatedAt") VALUES ('l1', 'm1', 'p1', 'STRONGER_VERIFICATION_REQUIRED', '[]'::jsonb, NOW())`);
  }, 180000);
  afterAll(async () => {
    await pool?.end().catch(() => {});
    await admin?.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`).catch(() => {});
    await admin?.end().catch(() => {});
  });

  it('up: ten columns, three CHECKs, two indexes; 0069 is recorded; no physical drift; the code sees it', async () => {
    expect(await cols()).toBe(10); expect(await journalRow()).toBe(1);
    expect(await constraints()).toEqual(['GuardianRelationship_b12_end_check', 'GuardianRelationship_b12_verified_check', 'GuardianRelationship_b12_vocabulary_check']);
    expect((await q(`SELECT count(*)::int AS n FROM pg_indexes WHERE indexname IN ('GuardianRelationship_minor_idx', 'GuardianRelationship_guardian_idx')`))[0].n).toBe(2);
    expect((await drift()).findings).toEqual([]);
    const { g, db } = await freshStore();
    expect(await g.guardianFactsInstalled(db)).toBe(true);
  });

  it('the rollback is refused while a link carries recorded facts, or is contested / refused / expired / ended', async () => {
    const { g, s } = await freshStore();
    const majorityOn = new Date(Date.now() + 3 * 365 * 864e5).toISOString().slice(0, 10);
    const v = await g.adminVerify('admin@example.test', { id: 'l1', authorityKind: 'AUTORITE_PARENTALE', exercise: 'JOINT', evidenceKind: 'ACTE_NAISSANCE', method: 'ORIGINAL_SHOWN', majorityOn,
      note: 'Acte de naissance synthétique présenté' }, s);
    expect(v.ok).toBe(true);
    await expect(down()).rejects.toThrow(/0069_down refused: a guardian link carries recorded verification, contest or end facts/);
    await pool.query(`UPDATE "GuardianRelationship" SET status = 'CONTESTED', "verifiedAt" = NULL, "authorityKind" = NULL, exercise = NULL, "evidenceKind" = NULL, "verificationMethod" = NULL,
      "validUntil" = NULL, "majorityOn" = NULL, "contestedAt" = NULL WHERE id = 'l1'`);
    await expect(down()).rejects.toThrow(/0069_down refused: a guardian link is refused, contested, expired or ended/);
    expect(await cols()).toBe(10); expect(await journalRow()).toBe(1);
    await pool.query(`UPDATE "GuardianRelationship" SET status = 'STRONGER_VERIFICATION_REQUIRED' WHERE id = 'l1'`);
  });

  it('down: columns, CHECKs and indexes gone, the journal row forgotten; twice is harmless; the link itself is kept', async () => {
    await down(); await down();
    expect(await cols()).toBe(0); expect(await journalRow()).toBe(0);
    expect(await constraints()).toEqual([]);
    expect((await q(`SELECT id, status FROM "GuardianRelationship"`))).toEqual([{ id: 'l1', status: 'STRONGER_VERIFICATION_REQUIRED' }]);
    expect((await drift()).findings).toEqual([]);
  });

  it('the code on a database without 0069: links are listed, nothing can be verified or contested, no guardian is effective', async () => {
    const { g, s } = await freshStore();
    expect(await s.factsInstalled()).toBe(false);
    const listed = await g.listGuardianships('m1', s);
    expect(listed.guardianships).toMatchObject([{ id: 'l1', lifecycle: 'UNDER_REVIEW', effective: false }]);
    expect((await g.adminVerify('admin@example.test', { id: 'l1', authorityKind: 'AUTORITE_PARENTALE', exercise: 'JOINT', evidenceKind: 'ACTE_NAISSANCE', method: 'ORIGINAL_SHOWN',
      majorityOn: '2029-01-01', note: 'Acte de naissance synthétique présenté' }, s)).code).toBe('VERIFICATION_NOT_INSTALLED');
    expect((await g.contestAsMinor('m1', 'l1', s)).code).toBe('VERIFICATION_NOT_INSTALLED');
    expect((await g.adminQueue(s)).installed).toBe(false);
    expect(g.hasEffectiveGuardian(await s.relationshipsOf('m1'))).toBe(false);
    // a revocation (C05, no B12 column) still works
    expect((await g.revokeGuardianship('p1', 'l1', s)).guardianship.status).toBe('REVOKED');
    await pool.query(`UPDATE "GuardianRelationship" SET status = 'STRONGER_VERIFICATION_REQUIRED' WHERE id = 'l1'`);
  });

  it('up again applies 0069 on the rows as they are', async () => {
    await up();
    expect(await cols()).toBe(10); expect(await journalRow()).toBe(1);
    expect((await q(`SELECT id, status, "verifiedAt" FROM "GuardianRelationship"`))).toEqual([{ id: 'l1', status: 'STRONGER_VERIFICATION_REQUIRED', verifiedAt: null }]);
    expect((await drift()).findings).toEqual([]);
  });
});
