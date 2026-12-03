/**
 * D0303 (03/12/2026, audit D0212_TEXT_CONFORMITY_AUDIT_2026-12-03 « Corrections needed » 3b) — migration 0071 as amended (still applied nowhere) on a
 * THROWAWAY database of the local cluster, synthetic rows only:
 *   up        every migration through drizzle's migrator: "StructureLegalBasis" carries the structure's acceptance (conditionsVersion, annexVersion,
 *             acceptedByProUserId NOT NULL, acceptedAt NOT NULL DEFAULT now()); 0071 recorded; no physical drift
 *   refused   drizzle/rollback/0071_down.sql refuses while a declaration (with its acceptance) exists — the controller's accountability record
 *   down      (twice: idempotent) the table and the 0071 columns gone, the journal row forgotten
 *   up again  0071 re-applied; the acceptance columns are back
 * Later rollbacks (rollbacksAfter(71)) run first. Skipped without DATABASE_URL (a local cluster where the test role may create a database).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { rollbacksAfter } from './migration-rollbacks.js';
import { loadMigrations, physicalDrift, readCatalogue } from '../../scripts/db-migrate-guard.mjs';
import { ANNEX_2E_VERSION, STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION } from '../../src/config/legalBasis.js';

const hasDatabase = !!process.env.DATABASE_URL;
const NAME = `ada_d0303_m71_${Date.now().toString(36)}_test`;
const TAG = '0071_r12_basket_mode';
const DOWN = 'drizzle/rollback/0071_down.sql';
const withDb = (url, name) => { const u = new URL(url); u.pathname = `/${name}`; return u.toString(); };
const ACCEPT = ['conditionsVersion', 'annexVersion', 'acceptedByProUserId', 'acceptedAt'];

describe.skipIf(!hasDatabase)('migration 0071 (D0303 acceptance): up → refused → down → up', () => {
  let admin; let pool; let when;
  const q = async (text, params) => (await pool.query(text, params)).rows;
  const journalRow = async () => (await q('SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations WHERE created_at = $1', [when]))[0].n;
  const acceptCols = async () => (await q(`SELECT column_name AS c, is_nullable AS n, column_default AS d FROM information_schema.columns
    WHERE table_name = 'StructureLegalBasis' AND column_name = ANY($1) ORDER BY column_name`, [ACCEPT]));
  const up = () => migrate(drizzle(pool), { migrationsFolder: 'drizzle' });
  const down = async () => { for (const f of rollbacksAfter(71)) await pool.query(fs.readFileSync(f, 'utf8')); return pool.query(fs.readFileSync(DOWN, 'utf8')); };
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
    pool.on('error', (e) => { if (/** @type {any} */ (e)?.code !== '57P01') throw e; });   // FORCE drop terminates pooled connections
    await pool.query('CREATE EXTENSION IF NOT EXISTS unaccent; CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS vector;');
    await up();
    await q(`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, "updatedAt", "createdAt")
      VALUES ('m71-st', 'Org fictive', 'm71-st', 'association', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['x'], ARRAY['x'], 'actif', now(), now())`);
  }, 240000);
  afterAll(async () => {
    await pool?.end().catch(() => {});
    await admin?.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`).catch(() => {});
    await admin?.end().catch(() => {});
  });

  it('up: the acceptance columns are NOT NULL (acceptedAt defaults to now()); 0071 recorded; no physical drift', async () => {
    expect(await journalRow()).toBe(1);
    const cols = await acceptCols();
    expect(cols.map((c) => [c.c, c.n])).toEqual([['acceptedAt', 'NO'], ['acceptedByProUserId', 'NO'], ['annexVersion', 'NO'], ['conditionsVersion', 'NO']]);
    expect(cols.find((c) => c.c === 'acceptedAt').d).toMatch(/now\(\)/);
    expect((await drift()).findings).toEqual([]);
  });

  it('the rollback is refused while a declaration with its acceptance exists; then down (twice) and up again', async () => {
    await q(`INSERT INTO "StructureLegalBasis" (id, "structureId", capability, "legalBasis", "declaredByProUserId", "textVersion", "conditionsVersion", "annexVersion", "acceptedByProUserId")
      VALUES ('m71-d', 'm71-st', 'pro.outcome_measurement', 'e', 'm71-adm', 'v-test', $1, $2, 'm71-adm')`, [STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION, ANNEX_2E_VERSION]);
    expect((await q(`SELECT "acceptedAt" FROM "StructureLegalBasis" WHERE id = 'm71-d'`))[0].acceptedAt).toBeTruthy();
    await expect(down()).rejects.toThrow(/0071_down refused: a legal-basis declaration exists/);
    expect(await journalRow()).toBe(1);
    await q(`DELETE FROM "StructureLegalBasis" WHERE id = 'm71-d'`);
    await down(); await down();
    expect(await journalRow()).toBe(0);
    expect((await q(`SELECT to_regclass('"StructureLegalBasis"')::text AS t`))[0].t).toBeNull();
    await up();
    expect(await journalRow()).toBe(1);
    expect((await acceptCols()).length).toBe(4);
    expect((await drift()).findings).toEqual([]);
  });
});
