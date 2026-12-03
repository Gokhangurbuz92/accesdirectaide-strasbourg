/**
 * R12 anonymisation validation — the ABS export FROZEN on its first delivery (AIPD R11-2-M § 12 residual risks 2 and 4), on REAL PostgreSQL (synthetic
 * data only; skipped without DATABASE_URL; needs migration 0071 "PilotageAbsSnapshot"):
 *   freeze     the first export of a (structure, quarter) stores the protected published lines (no person key, no author); a later export — after a late
 *              appointment dated in the quarter and an erased one — returns the same file byte for byte; the journal says first / later, never a figure
 *   checks     the CHECKs (quarter label, classification, lines an array), one row per (structure, quarter, schema), cascade with the structure
 *   retention  the dry-run purge step pilotageAbsSnapshotsDeleted counts the snapshots frozen more than 1095 days ago, not under a legal hold
 *   rollback   on a THROWAWAY database: 0071_down is refused while a frozen export exists; once removed, down drops the table and up re-creates it
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { rollbacksAfter } from './migration-rollbacks.js';

const hasDatabase = !!process.env.DATABASE_URL;
const T = Date.now().toString(36);
const S = `r12fz-s-${T}`; const S2 = `r12fz-s2-${T}`; const ADM = `r12fz-a-${T}`;
const cit = (i) => `r12fz-c${i}-${T}`;
const NOW = new Date('2026-12-01T10:00:00Z');   // last complete quarter: 2026-T3 = [2026-06-30T22:00Z, 2026-09-30T22:00Z)
const DAY = 86_400_000;

describe.skipIf(!hasDatabase)('R12 — ABS export frozen on its first delivery (real DB)', () => {
  let db; let OM; let svc;
  const ctx = { userId: ADM, structureId: S, role: 'structure_admin' };
  const code = async (p) => { try { await p; return ''; } catch (e) { return e?.cause?.code || e?.code || 'ERR'; } };
  const appt = (i, at) => db.execute(sql`INSERT INTO "ProAppointment" (id, "structureId", "serviceId", "startAt", "endAt", status, "beneficiaryName", "citizenUserId", "createdByProUserId", "updatedAt")
    VALUES (${`r12fz-ap${i}-${T}`}, ${S}, ${svc}, ${new Date(at)}, ${new Date(new Date(at).getTime() + 1800000)}, 'done', 'Fixture', ${cit(i)}, ${ADM}, NOW())`);

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    OM = await import('../../api/_services/outcome-metrics.js');
    for (const s of [S, S2]) await db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, verification_status, "updatedAt", "createdAt")
      VALUES (${s}, ${'Fixture ' + s}, ${s}, 'Association', '1 rue Fixture', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['tout_public'], ARRAY['social'], 'actif', 'VERIFIED', NOW(), NOW())`);
    await db.execute(sql`INSERT INTO "ProUser" (id, email, password_hash, role, status, "structureId", "notificationEmailEnabled", "updatedAt") VALUES (${ADM}, ${ADM + '@example.test'}, 'x', 'STRUCTURE_ADMIN', 'active', ${S}, false, NOW())`);
    for (let i = 0; i < 9; i += 1) await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES (${cit(i)}, ${cit(i) + '@example.test'}, 'x', NOW(), NOW())`);
    svc = `r12fz-svc-${T}`;
    await db.execute(sql`INSERT INTO "ProRdvService" (id, "structureId", name, "durationMinutes", "updatedAt") VALUES (${svc}, ${S}, 'Accueil', 30, NOW())`);
    for (let i = 0; i < 6; i += 1) await appt(i, `2026-08-0${i + 1}T09:00:00Z`);   // six appointments of six account holders in 2026-T3
  }, 60000);

  afterAll(async () => {
    if (!db) return;
    await db.execute(sql`DELETE FROM "AuditLog" WHERE action = 'PILOTAGE_ABS_EXPORTED' AND actor_id = ${ADM}`);
    await db.execute(sql`DELETE FROM "LegalHold" WHERE id = ${`r12fz-hold-${T}`}`);
    await db.execute(sql`DELETE FROM "DSRRequest" WHERE id = ${`r12fz-close-${T}`}`);
    await db.execute(sql`DELETE FROM "ProAppointment" WHERE "structureId" = ${S}`);
    await db.execute(sql`DELETE FROM "ProRdvService" WHERE "structureId" = ${S}`);
    await db.execute(sql`DELETE FROM "ProUser" WHERE id = ${ADM}`);
    await db.execute(sql`DELETE FROM "Structure" WHERE id IN (${S}, ${S2})`);   // the snapshots go with the structures (ON DELETE CASCADE)
    await db.execute(sql`DELETE FROM "CitizenUser" WHERE id LIKE ${'r12fz-c%-' + T}`);
  });

  it('freeze: the second export of the quarter is the first one, byte for byte, after a late appointment and an erasure; the snapshot holds no person key', async () => {
    const first = await OM.exportAbs(ctx, {}, '203.0.113.5', { db, now: NOW });
    expect(first.ok, JSON.stringify(first)).toBe(true);
    expect(first.period.label).toBe('2026-T3');
    expect(first.csv).toMatch(/att\.appointments_past,[^\r]*,total,6,,PUBLIE,ANONYMOUS_AGGREGATE/);
    await appt(7, '2026-09-15T09:00:00Z'); await appt(8, '2026-09-16T09:00:00Z');   // recorded late, dated in the quarter
    await db.execute(sql`DELETE FROM "ProAppointment" WHERE id = ${`r12fz-ap0-${T}`}`);   // an erasure
    const live = await OM.absCsv(ctx, {}, { db, now: NOW });
    expect(live.csv).toMatch(/att\.appointments_past,[^\r]*,total,7,,PUBLIE/);   // the live figure moved (internal, never routed)
    const second = await OM.exportAbs(ctx, {}, '203.0.113.5', { db, now: new Date('2026-12-28T10:00:00Z') });
    expect(second.csv).toBe(first.csv);
    expect(second.frozenAt).toBe(first.frozenAt);
    const snaps = (await db.execute(sql`SELECT period, schema, classification, lines::text AS lines FROM "PilotageAbsSnapshot" WHERE "structureId" = ${S}`)).rows;
    expect(snaps).toHaveLength(1);
    expect(snaps[0]).toMatchObject({ period: '2026-T3', schema: 'ada.abs-structure.v1', classification: 'ANONYMOUS_AGGREGATE' });
    for (const secret of [ADM, S, cit(1), 'example.test', '203.0.113.5', 'Fixture']) expect(snaps[0].lines).not.toContain(secret);
    const j = (await db.execute(sql`SELECT details FROM "AuditLog" WHERE action = 'PILOTAGE_ABS_EXPORTED' AND actor_id = ${ADM} ORDER BY "timestamp"`)).rows.map((r) => r.details);
    expect(j.map((d) => [d.period, d.firstExport, d.frozenAt])).toEqual([['2026-T3', true, first.frozenAt], ['2026-T3', false, first.frozenAt]]);
    // the next quarter is a new snapshot (its own first export)
    const q4 = await OM.exportAbs(ctx, {}, null, { db, now: new Date('2027-01-10T10:00:00Z') });
    expect(q4.period.label).toBe('2026-T4');
    expect(Number((await db.execute(sql`SELECT count(*)::int AS n FROM "PilotageAbsSnapshot" WHERE "structureId" = ${S}`)).rows[0].n)).toBe(2);
  });

  it('RC-10 finding 2: once an organisation closure (completed after the quarter ended) has erased the snapshot, the quarter is never exported again', async () => {
    // the 2026-T4 snapshot frozen above is erased with the structure's data by a closure completed on 05/01/2027 (RC-09, org-closure.js)
    await db.execute(sql`INSERT INTO "DSRRequest" (id, "subjectType", "subjectId", "requestType", status, "executionMode", "createdAt", "completedAt")
      VALUES (${`r12fz-close-${T}`}, 'ORGANIZATION', ${S}, 'ORGANIZATION_CLOSURE', 'COMPLETED', 'TWO_PERSON_REVIEW', ${new Date('2027-01-04T10:00:00Z')}, ${new Date('2027-01-05T10:00:00Z')})`);
    await db.execute(sql`DELETE FROM "PilotageAbsSnapshot" WHERE "structureId" = ${S} AND period = '2026-T4'`);
    const again = await OM.exportAbs(ctx, {}, null, { db, now: new Date('2027-01-10T10:00:00Z') });
    expect(again).toMatchObject({ ok: false, status: 409, code: 'PILOTAGE_EXPORT_AFTER_CLOSURE' });
    expect(Number((await db.execute(sql`SELECT count(*)::int AS n FROM "PilotageAbsSnapshot" WHERE "structureId" = ${S} AND period = '2026-T4'`)).rows[0].n)).toBe(0);
    // a quarter that ENDED after the closure has no earlier version: exported as usual (2027-T1, read in April 2027)
    expect((await OM.exportAbs(ctx, {}, null, { db, now: new Date('2027-04-10T10:00:00Z') })).ok).toBe(true);
  });

  it('checks: quarter label, classification, lines an array; one row per (structure, quarter, schema)', async () => {
    const ins = (over = {}) => db.execute(sql`INSERT INTO "PilotageAbsSnapshot" (id, "structureId", period, schema, classification, lines)
      VALUES (${crypto.randomUUID()}, ${S2}, ${over.period ?? '2026-T1'}, 'ada.abs-structure.v1', ${over.classification ?? 'ANONYMOUS_AGGREGATE'}, ${over.lines ?? '[]'}::jsonb)`);
    expect(await code(ins({ period: '2026-11' }))).toBe('23514');
    expect(await code(ins({ period: '2026-T5' }))).toBe('23514');
    expect(await code(ins({ classification: 'INTERNAL_RESTRICTED' }))).toBe('23514');
    expect(await code(ins({ lines: '{"a":1}' }))).toBe('23514');
    expect(await code(ins())).toBe('');
    expect(await code(ins())).toBe('23505');
  });

  it('retention: the dry-run step counts the snapshots frozen more than 1095 days ago, not those under a legal hold; decided, not approved', async () => {
    const { RETENTION_POLICY, policyDays } = await import('../../api/_services/retention-policy.js');
    const step = (await import('../../api/_handlers/cron/gdpr-purge.js')).PURGE_STEPS.find((s) => s.id === 'pilotageAbsSnapshotsDeleted');
    const now = new Date();
    const pctx = { now, cutoff: (k) => new Date(now.getTime() - policyDays(RETENTION_POLICY, k) * DAY) };
    const before = await step.count(db, pctx);
    await db.execute(sql`INSERT INTO "PilotageAbsSnapshot" (id, "structureId", period, schema, classification, lines, "frozenAt") VALUES
      (${`r12fz-old-${T}`}, ${S2}, '2022-T1', 'ada.abs-structure.v1', 'ANONYMOUS_AGGREGATE', '[]'::jsonb, ${new Date(now.getTime() - 1100 * DAY)}),
      (${`r12fz-recent-${T}`}, ${S2}, '2024-T1', 'ada.abs-structure.v1', 'ANONYMOUS_AGGREGATE', '[]'::jsonb, ${new Date(now.getTime() - 1000 * DAY)})`);
    expect(await step.count(db, pctx)).toBe(before + 1);
    await db.execute(sql`INSERT INTO "LegalHold" (id, "dataCategory", "recordId", "reasonCode", "createdBy", status) VALUES (${`r12fz-hold-${T}`}, 'Structure', ${S2}, 'LITIGATION', 'test', 'ACTIVE')`);
    expect(await step.count(db, pctx)).toBe(before);
    expect(RETENTION_POLICY.approvedSteps[step.id]).toBeUndefined();
    expect(RETENTION_POLICY.durations.PILOTAGE_ABS_SNAPSHOT_DAYS.days).toBe(1095);
  });
});

describe.skipIf(!hasDatabase)('migration 0071 and the frozen exports: rollback refused while one exists (throwaway database)', () => {
  const NAME = `ada_r12fz_${T}_test`;
  const withDb = (url, name) => { const u = new URL(url); u.pathname = `/${name}`; return u.toString(); };
  let admin; let pool;
  const q = async (text, params) => (await pool.query(text, params)).rows;
  const down = async () => { for (const f of rollbacksAfter(70)) await pool.query(fs.readFileSync(f, 'utf8')); };

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: process.env.DATABASE_URL }); await admin.connect();
    await admin.query(`CREATE DATABASE ${NAME}`);
    await admin.query(`ALTER DATABASE ${NAME} SET timezone TO 'UTC'`);
    pool = new pg.Pool({ connectionString: withDb(process.env.DATABASE_URL, NAME), max: 2 });
    pool.on('error', (e) => { if (/** @type {any} */ (e)?.code !== '57P01') throw e; });
    await pool.query('CREATE EXTENSION IF NOT EXISTS unaccent; CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS vector;');
    await migrate(drizzle(pool), { migrationsFolder: 'drizzle' });
  }, 240000);
  afterAll(async () => {
    await pool?.end().catch(() => {});
    await admin?.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`).catch(() => {});
    await admin?.end().catch(() => {});
  });

  it('refused while a frozen export exists; once removed: table dropped, journal row forgotten; up re-creates it', async () => {
    await q(`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, "updatedAt", "createdAt")
      VALUES ('fz-st', 'Org fictive', 'fz-st', 'association', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['x'], ARRAY['x'], 'actif', now(), now())`);
    await q(`INSERT INTO "PilotageAbsSnapshot" (id, "structureId", period, schema, classification, lines) VALUES ('fz-1', 'fz-st', '2026-T3', 'ada.abs-structure.v1', 'ANONYMOUS_AGGREGATE', '[]'::jsonb)`);
    await expect(down()).rejects.toThrow(/0071_down refused: a frozen ABS export exists/);
    expect((await q(`SELECT to_regclass('"PilotageAbsSnapshot"') IS NOT NULL AS t`))[0].t).toBe(true);
    await q(`DELETE FROM "PilotageAbsSnapshot"`);
    await down();
    expect((await q(`SELECT to_regclass('"PilotageAbsSnapshot"') IS NOT NULL AS t`))[0].t).toBe(false);
    await down();   // idempotent
    await migrate(drizzle(pool), { migrationsFolder: 'drizzle' });
    expect((await q(`SELECT to_regclass('"PilotageAbsSnapshot"') IS NOT NULL AS t`))[0].t).toBe(true);
    expect((await q(`SELECT count(*)::int AS n FROM pg_indexes WHERE tablename = 'PilotageAbsSnapshot'`))[0].n).toBe(3);
  }, 240000);
});
