/**
 * R12 (AUD-021 residual) — migration 0070 (key-rotation re-wrap of the FINALISED LAB case-document bodies) on a THROWAWAY database of the local cluster
 * (name ada_r12g_m70_*), synthetic rows, synthetic keys and an in-memory ProtectedStore only:
 *   up        every migration through drizzle's migrator: the freeze trigger runs ada_document_version_freeze_rekey, 0070 recorded, no physical drift
 *   trigger   a normal UPDATE of a finalised body key is refused (as in 0066); with ada.key_rotation = 'on' ONLY the body key may change, LAB key to LAB
 *             key (never to / from « hdsdoc/ », never NULL, never with another column); a draft and the non-frozen columns behave as before
 *   rotation  rewrapAll re-keys a finalised body after checking the SHA-256 of the clear bytes: it opens with the new key alone, the status is « safe »
 *   down      (twice) the 0066 trigger and function are back, 0070 function gone, journal row forgotten, no drift; the code then counts the re-key as
 *             `failed` (fail closed, the new object removed, nothing written) and a re-keyed body stays readable
 *   up again  0070 re-applied on the rows as they are; the re-key succeeds
 *   forged    a finalised body whose clear bytes do not match its recorded SHA-256 is never switched
 * Run: ADA_TEST_DB=ada_r12g_<name>_test node …/runint2.mjs tests/integration/r12-migration-0070-db.test.js
 */
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { rollbacksAfter } from './migration-rollbacks.js';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadMigrations, physicalDrift, readCatalogue } from '../../scripts/db-migrate-guard.mjs';

const hasDatabase = !!process.env.DATABASE_URL;
const NAME = `ada_r12g_m70_${Date.now().toString(36)}_test`;
const TAG = '0070_r12_frozen_body_rekey';
const DOWN = 'drizzle/rollback/0070_down.sql';
const withDb = (url, name) => { const u = new URL(url); u.pathname = `/${name}`; return u.toString(); };
const K1 = crypto.randomBytes(32).toString('hex'); const K2 = crypto.randomBytes(32).toString('hex'); const K3 = crypto.randomBytes(32).toString('hex'); const K4 = crypto.randomBytes(32).toString('hex');
const CLEAR = Buffer.from(JSON.stringify({ answers: { motif: 'synthétique' } }));

/** an in-memory ProtectedStore (same shape: upload / download / delete) */
function memStore() {
  const m = new Map(); let n = 0;
  return { m, upload: async (buf) => { const k = `memstore/${String(++n).padStart(6, '0')}`; m.set(k, Buffer.from(buf)); return k; }, download: async (k) => { if (!m.has(k)) throw new Error('missing'); return m.get(k); }, delete: async (k) => { m.delete(k); } };
}

describe.skipIf(!hasDatabase)('migration 0070: up → trigger → rotation → down → code without it → up', () => {
  let admin; let pool; let db; let when; let rot; let body;
  const store = memStore();
  const ORIG = process.env.ADA_ENCRYPTION_KEY; const ORIG_PREV = process.env.ADA_ENCRYPTION_KEY_PREVIOUS;
  const ring = (primary, previous = []) => { process.env.ADA_ENCRYPTION_KEY = primary; process.env.ADA_ENCRYPTION_KEY_PREVIOUS = previous.join(','); };
  const q = async (text, params) => (await pool.query(text, params)).rows;
  const code = async (text, params, rotation = false) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (rotation) await client.query(`SELECT set_config('ada.key_rotation', 'on', true)`);
      await client.query(text, params);
      await client.query('ROLLBACK');
      return '';
    } catch (e) { await client.query('ROLLBACK').catch(() => {}); return e.code || String(e.message); } finally { client.release(); }
  };
  const journalRow = async () => (await q('SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations WHERE created_at = $1', [when]))[0].n;
  const triggerFn = async () => (await q(`SELECT p.proname AS f FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE t.tgname = 'ProCaseDocumentVersion_freeze' AND NOT t.tgisinternal`))[0]?.f || null;
  const fnCount = async () => (await q(`SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'ada_document_version_freeze_rekey'`))[0].n;
  const keyOf = async (id) => (await q(`SELECT "bodyStorageKey" AS k FROM "ProCaseDocumentVersion" WHERE id = $1`, [id]))[0].k;
  const rowOf = async (id) => (await q(`SELECT row_to_json(v)::text AS j FROM "ProCaseDocumentVersion" v WHERE id = $1`, [id]))[0].j;
  const up = () => migrate(drizzle(pool), { migrationsFolder: 'drizzle' });
  // R12 P8-SEL: 0071 follows 0070 — the later rollbacks run first (drizzle would otherwise skip a forgotten 0070 behind the newer 0071)
  const down = async () => { for (const f of rollbacksAfter(70)) await pool.query(fs.readFileSync(f, 'utf8')); return pool.query(fs.readFileSync(DOWN, 'utf8')); };
  const drift = async () => {
    const m = loadMigrations('drizzle');
    const whens = new Set((await q('SELECT created_at::text AS w FROM drizzle.__drizzle_migrations')).map((r) => r.w));
    const client = await pool.connect();
    try { return physicalDrift(m.entries, m.files, m.entries.filter((e) => whens.has(String(e.when))).map((e) => e.tag), await readCatalogue(client)); } finally { client.release(); }
  };
  /** a version of document `doc` with a body sealed under the CURRENT primary key */
  const version = async (id, doc, { finalised, n = 1 }) => {
    const stored = await body.putBody('m70-case', id, CLEAR, { store });
    await q(`INSERT INTO "ProCaseDocumentVersion" (id, "structureId", "documentId", "versionNumber", status, "templateKey", "templateVersion", "bodyStorageKey", "contentSha256", "byteLength", "mimeType", "finalisedAt", "updatedAt")
      VALUES ($1, 'm70-st', $2, $3, $4, 'trame.test', '1', $5, $6, $7, 'application/json', $8, now())`, [id, doc, n, finalised ? 'FINALISED' : 'DRAFT', stored.key, stored.sha256, stored.byteLength, finalised ? new Date() : null]);
    return stored.key;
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
    db = drizzle(pool);
    rot = await import('../../api/_services/key-rotation.js');
    body = await import('../../api/_services/case-document-body.js');
    ring(K1);
    await q(`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, "updatedAt", "createdAt")
      VALUES ('m70-st', 'Org fictive', 'm70-st', 'association', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['x'], ARRAY['x'], 'actif', now(), now())`);
    await q(`INSERT INTO "SharedDiagnostic" (id, "expiresAt", situation, results, "viewCount", "subjectType") VALUES ('m70-d', now() + interval '30 days', '{}'::jsonb, '{}'::jsonb, 0, 'CASE_ANCHOR')`);
    await q(`INSERT INTO "ProCase" (id, "sharedDiagnosticId", "structureId", status, "updatedAt") VALUES ('m70-case', 'm70-d', 'm70-st', 'IN_PROGRESS', now())`);
    await q(`INSERT INTO "ProCaseDocument" (id, "structureId", "caseId", "documentTypeCode", "updatedAt") VALUES ('m70-docA', 'm70-st', 'm70-case', 'INTERNAL_NOTE', now()), ('m70-docB', 'm70-st', 'm70-case', 'INTERNAL_NOTE', now())`);
  }, 240000);
  afterAll(async () => {
    process.env.ADA_ENCRYPTION_KEY = ORIG; if (ORIG_PREV === undefined) delete process.env.ADA_ENCRYPTION_KEY_PREVIOUS; else process.env.ADA_ENCRYPTION_KEY_PREVIOUS = ORIG_PREV;
    await pool?.end().catch(() => {});
    await admin?.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`).catch(() => {});
    await admin?.end().catch(() => {});
  });

  it('up: the freeze trigger runs the re-key function; 0070 is recorded at idx 70; no physical drift', async () => {
    const entries = JSON.parse(fs.readFileSync('drizzle/meta/_journal.json', 'utf8')).entries;
    expect(entries[70]).toMatchObject({ idx: 70, tag: TAG }); expect(entries[70].when).toBeGreaterThan(entries[69].when);
    expect(fs.readFileSync(DOWN, 'utf8')).toContain(`DELETE FROM drizzle.__drizzle_migrations WHERE created_at = ${when};`);
    expect(await journalRow()).toBe(1);
    expect(await triggerFn()).toBe('ada_document_version_freeze_rekey');
    expect((await drift()).findings).toEqual([]);
  });

  it('trigger: a finalised body stays frozen; only the body key may change, LAB to LAB, inside the rotation', async () => {
    const k = await version('m70-vf', 'm70-docA', { finalised: true });
    const before = await rowOf('m70-vf');
    // without the setting: every frozen column refused, the body key included
    expect(await code(`UPDATE "ProCaseDocumentVersion" SET "bodyStorageKey" = 'memstore/other-1' WHERE id = 'm70-vf'`)).toBe('23000');
    expect(await code(`UPDATE "ProCaseDocumentVersion" SET "contentSha256" = $1 WHERE id = 'm70-vf'`, ['0'.repeat(64)])).toBe('23000');
    // with the setting: anything but the body key alone is refused
    expect(await code(`UPDATE "ProCaseDocumentVersion" SET "contentSha256" = $1 WHERE id = 'm70-vf'`, ['0'.repeat(64)], true)).toBe('23000');
    expect(await code(`UPDATE "ProCaseDocumentVersion" SET "bodyStorageKey" = 'memstore/other-1', "byteLength" = 1 WHERE id = 'm70-vf'`, [], true)).toBe('23000');
    expect(await code(`UPDATE "ProCaseDocumentVersion" SET "bodyStorageKey" = 'memstore/other-1', status = 'SUPERSEDED', "supersededAt" = now() WHERE id = 'm70-vf'`, [], true)).toBe('23000');
    expect(await code(`UPDATE "ProCaseDocumentVersion" SET "bodyStorageKey" = 'memstore/other-1', "updatedAt" = now() + interval '1 minute' WHERE id = 'm70-vf'`, [], true)).toBe('23000');
    expect(await code(`UPDATE "ProCaseDocumentVersion" SET "bodyStorageKey" = 'hdsdoc/m70-vf' WHERE id = 'm70-vf'`, [], true)).toBe('23000');
    expect(await code(`UPDATE "ProCaseDocumentVersion" SET "bodyStorageKey" = NULL WHERE id = 'm70-vf'`, [], true)).toBe('23000');   // (the CHECK would refuse it too)
    expect(await rowOf('m70-vf')).toBe(before);
    // the narrowly-scoped re-wrap: the body key alone, LAB to LAB, with the setting
    expect(await code(`UPDATE "ProCaseDocumentVersion" SET "bodyStorageKey" = 'memstore/other-1' WHERE id = 'm70-vf'`, [], true)).toBe('');
    // the non-frozen columns of a finalised version and a draft behave as in 0066
    expect(await code(`UPDATE "ProCaseDocumentVersion" SET status = 'SHARED', "sharedAt" = now() WHERE id = 'm70-vf'`)).toBe('');
    await version('m70-vd', 'm70-docB', { finalised: false });
    expect(await code(`UPDATE "ProCaseDocumentVersion" SET "bodyStorageKey" = 'memstore/other-2', "byteLength" = 3 WHERE id = 'm70-vd'`)).toBe('');
    expect(await keyOf('m70-vf')).toBe(k);
  });

  it('rotation: rewrapAll re-keys the finalised body (hash checked), it opens with the new key alone', async () => {
    const k = await keyOf('m70-vf');
    ring(K2, [K1]);
    const dry = await rot.rewrapAll({ db, protectedStore: store });
    expect(dry.frozenDocumentBodies).toBe(1);
    expect(dry.byKind['ProCaseDocumentVersion.body']).toMatchObject({ needing: 2 });
    const before = JSON.parse(await rowOf('m70-vf'));
    const run = await rot.rewrapAll({ apply: true, db, protectedStore: store });
    expect(run.byKind['ProCaseDocumentVersion.body']).toMatchObject({ updated: 2, failed: 0 });
    expect(run.orphans).toEqual([]);
    const after = JSON.parse(await rowOf('m70-vf'));
    expect(after.bodyStorageKey).not.toBe(k); expect(store.m.has(k)).toBe(false);
    expect({ ...after, bodyStorageKey: null }).toEqual({ ...before, bodyStorageKey: null });   // only the body key changed
    ring(K2);   // K1 retired
    expect(Buffer.from(await body.getBody('m70-case', 'm70-vf', after.bodyStorageKey, { store })).equals(CLEAR)).toBe(true);
    const status = await rot.rotationStatus({ db, protectedStore: store });
    expect(status.frozenDocumentBodies).toBe(0);
    expect(status.byKind['ProCaseDocumentVersion.body']).toBeUndefined();
    ring(K2);
  });

  it('down (twice): the 0066 trigger is back, the 0070 function gone, the journal row forgotten, no drift; the rows unchanged', async () => {
    const rows = await rowOf('m70-vf');
    for (let i = 0; i < 2; i += 1) {
      await down();
      expect(await triggerFn()).toBe('ada_document_version_freeze');
      expect(await fnCount()).toBe(0);
      expect(await journalRow()).toBe(0);
      expect((await drift()).findings).toEqual([]);
      expect(await rowOf('m70-vf')).toBe(rows);
      expect(await code(`UPDATE "ProCaseDocumentVersion" SET "bodyStorageKey" = 'memstore/other-3' WHERE id = 'm70-vf'`, [], true)).toBe('23000');   // no re-key path
    }
  });

  it('the code on a database without 0070: the re-key is refused and counted failed (never « safe »), nothing left behind; the body still opens', async () => {
    const k = await keyOf('m70-vf'); const objects = store.m.size;
    ring(K3, [K2]);
    const run = await rot.rewrapAll({ apply: true, db, protectedStore: store });
    expect(run.byKind['ProCaseDocumentVersion.body']).toMatchObject({ needing: 2, failed: 1, updated: 1 });   // the draft is re-wrapped, the finalised one refused
    expect(run.orphans).toEqual([]);
    expect(await keyOf('m70-vf')).toBe(k); expect(store.m.size).toBe(objects);
    expect((await rot.rotationStatus({ db, protectedStore: store })).safeToRetireOldKeys).toBe(false);
    expect(Buffer.from(await body.getBody('m70-case', 'm70-vf', k, { store })).equals(CLEAR)).toBe(true);
  });

  it('up again: 0070 is re-applied on the rows as they are; the re-key then succeeds and the body opens with the newest key alone', async () => {
    const rows = await rowOf('m70-vf');
    await up();
    expect(await journalRow()).toBe(1);
    expect(await triggerFn()).toBe('ada_document_version_freeze_rekey');
    expect((await drift()).findings).toEqual([]);
    expect(await rowOf('m70-vf')).toBe(rows);
    const run = await rot.rewrapAll({ apply: true, db, protectedStore: store });
    expect(run.byKind['ProCaseDocumentVersion.body']).toMatchObject({ updated: 1, failed: 0 });
    ring(K3);
    expect(Buffer.from(await body.getBody('m70-case', 'm70-vf', await keyOf('m70-vf'), { store })).equals(CLEAR)).toBe(true);
    expect((await rot.rotationStatus({ db, protectedStore: store })).safeToRetireOldKeys).toBe(true);
  });

  it('a finalised body whose clear bytes do not match the recorded SHA-256 is never switched (counted failed, nothing left in the store)', async () => {
    await version('m70-vx', 'm70-docB', { finalised: true, n: 2 });
    await q(`ALTER TABLE "ProCaseDocumentVersion" DISABLE TRIGGER "ProCaseDocumentVersion_freeze"`);
    await q(`UPDATE "ProCaseDocumentVersion" SET "contentSha256" = $1 WHERE id = 'm70-vx'`, ['f'.repeat(64)]);   // forged hash (test-only bypass of the trigger)
    await q(`ALTER TABLE "ProCaseDocumentVersion" ENABLE TRIGGER "ProCaseDocumentVersion_freeze"`);
    const forgedKey = await keyOf('m70-vx'); const objects = store.m.size;
    ring(K4, [K3]);
    const bad = await rot.rewrapAll({ apply: true, db, protectedStore: store });
    expect(bad.byKind['ProCaseDocumentVersion.body']).toMatchObject({ needing: 3, updated: 2, failed: 1 });   // the two others are re-keyed
    expect(await keyOf('m70-vx')).toBe(forgedKey); expect(store.m.size).toBe(objects);   // no new object kept for it
    expect(bad.orphans).toEqual([]);
    expect((await rot.rotationStatus({ db, protectedStore: store })).safeToRetireOldKeys).toBe(false);
    await q(`ALTER TABLE "ProCaseDocumentVersion" DISABLE TRIGGER "ProCaseDocumentVersion_freeze"`);
    await q(`DELETE FROM "ProCaseDocumentVersion" WHERE id = 'm70-vx'`);
    await q(`ALTER TABLE "ProCaseDocumentVersion" ENABLE TRIGGER "ProCaseDocumentVersion_freeze"`);
    store.m.delete(forgedKey);
  });
});
