/**
 * CR-01 C2 / cgu-professionnel v15 org_access_v15 (PASSAGES P-1) — art. 15 copy of a professional's OWN organisation data on a REAL PostgreSQL (0066).
 * Synthetic data only. Run against a throwaway *_test database with every migration applied (scripts/ci-integration.mjs).
 *
 * Covers: history included (an ended membership and an ended function are exported); minimal fields (the colleague replaced is a boolean, the creator /
 * confirmer of a row is never exported, no e-mail); no other member's rows, no other structure's rows; the export is journalised (counts only).
 */
import { vi } from 'vitest';
vi.stubEnv('MAILER_PROVIDER', 'test');
vi.stubEnv('MAILER_FROM', 'noreply@example.test');
vi.stubEnv('AUTH_SECRET', 'test-auth-secret-for-r12-workspace-own-export-db');
vi.mock('@sentry/node', () => ({ captureException: vi.fn(), default: { captureException: vi.fn() } }));
vi.mock('../../api/_utils/rateLimit.js', () => ({
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }),
  getClientIp: vi.fn().mockReturnValue('127.0.0.1'),
  getRateLimitStatus: vi.fn().mockReturnValue(429),
}));
vi.mock('../../api/_utils/kv.js', () => ({ kv: { incr: async () => 1, expire: async () => 1, get: async () => null, set: async () => 'OK', del: async () => 0 } }));

import { beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { DAY, clients, ids, seedPros, seedStructure } from './helpers/r11d-fixtures.mjs';

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now();
const { S, pro } = ids('r12x', TS);
const A = S('a'); const B = S('b');
const ADM = pro('adm', A.id, { role: 'STRUCTURE_ADMIN' });
const ME = pro('me', A.id); const COL = pro('col', A.id); const BB = pro('bb', B.id);

describe.skipIf(!hasDatabase)('R12 workspace own export (real DB)', () => {
  let db, wsHandler, invoke;
  const exportOf = (who) => invoke(wsHandler, who, { url: '/api/pro/workspace', query: { export: '1' } });

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    const auth = await import('../../api/_utils/auth.js');
    const userAuth = await import('../../api/_utils/user-auth.js');
    wsHandler = (await import('../../api/_handlers/pro/workspace.js')).default;
    ({ invoke } = clients({ rdv: () => null, userAuth, auth }));
    await seedStructure(db, sql, A, []);
    await seedStructure(db, sql, B, []);
    await seedPros(db, sql, [ADM, ME, COL, BB]);
    const past = new Date(Date.now() - 200 * DAY); const ended = new Date(Date.now() - 100 * DAY); const later = new Date(Date.now() + 30 * DAY);
    await db.execute(sql`INSERT INTO "OrgUnit" (id, "structureId", kind, name, "isActive", "updatedAt") VALUES (${'ua-' + TS}, ${A.id}, 'SERVICE', 'Accueil fictif', true, NOW()),
      (${'ub-' + TS}, ${B.id}, 'SERVICE', 'Unité B', true, NOW())`);
    await db.execute(sql`INSERT INTO "OrgUnitMember" (id, "structureId", "orgUnitId", "proUserId", "roleInUnit", "assignmentKind", "replacesProUserId", "validFrom", "validTo", "createdByProUserId", "updatedAt") VALUES
      (${'m-ended-' + TS}, ${A.id}, ${'ua-' + TS}, ${ME.id}, 'MEMBER', 'PERMANENT', NULL, ${past}, ${ended}, ${ADM.id}, NOW()),
      (${'m-repl-' + TS}, ${A.id}, ${'ua-' + TS}, ${ME.id}, 'COORDINATOR', 'REPLACEMENT', ${COL.id}, ${ended}, ${later}, ${ADM.id}, NOW()),
      (${'m-col-' + TS}, ${A.id}, ${'ua-' + TS}, ${COL.id}, 'MEMBER', 'PERMANENT', NULL, ${past}, NULL, ${ADM.id}, NOW()),
      (${'m-b-' + TS}, ${B.id}, ${'ub-' + TS}, ${BB.id}, 'MEMBER', 'PERMANENT', NULL, ${past}, NULL, NULL, NOW())`);
    await db.execute(sql`INSERT INTO "ProUserFunction" (id, "structureId", "proUserId", "functionCode", "libraryVersion", "isPrimary", "confirmedByProUserId", "confirmedAt", "validFrom", "validTo", "updatedAt") VALUES
      (${'f-ended-' + TS}, ${A.id}, ${ME.id}, 'social.referent_rsa', 'v1', false, ${ADM.id}, ${past}, ${past}, ${ended}, NOW()),
      (${'f-now-' + TS}, ${A.id}, ${ME.id}, 'social.accueil', 'v1', true, NULL, NULL, ${ended}, NULL, NOW()),
      (${'f-col-' + TS}, ${A.id}, ${COL.id}, 'social.accueil', 'v1', true, ${ADM.id}, ${past}, ${past}, NULL, NOW())`);
    await db.execute(sql`INSERT INTO "ProWorkspacePreference" ("proUserId", "structureId", layout, "savedViews", "updatedAt") VALUES
      (${ME.id}, ${A.id}, ${JSON.stringify({ widgets: ['agenda'] })}::jsonb, '[]'::jsonb, NOW()), (${COL.id}, ${A.id}, ${JSON.stringify({ widgets: ['cases'] })}::jsonb, '[]'::jsonb, NOW())`);
  }, 60000);

  it('the member gets their own rows, history included, minimal fields, nothing of a colleague or another structure; the export is journalised', async () => {
    const r = await exportOf(ME);
    expect(r.statusCode, JSON.stringify(r.body)).toBe(200);
    expect(r.headers['Content-Disposition']).toMatch(/attachment; filename="export-mon-organisation\.json"/);
    const e = r.body.export;
    expect(e.memberships.map((m) => [m.roleInUnit, m.assignmentKind, m.isReplacement, m.unitName])).toEqual([['MEMBER', 'PERMANENT', false, 'Accueil fictif'], ['COORDINATOR', 'REPLACEMENT', true, 'Accueil fictif']]);
    expect(e.memberships[0].validTo).not.toBeNull();   // the ended membership: history
    expect(e.functions.map((f) => [f.functionCode, f.confirmed, f.validTo === null])).toEqual([['social.referent_rsa', true, false], ['social.accueil', false, true]]);
    expect(e.preferences.layout).toEqual({ widgets: ['agenda'] });
    const text = JSON.stringify(r.body);
    for (const other of [COL.id, ADM.id, BB.id, COL.email, ADM.email, ME.email, 'Unité B', 'cases']) expect(text, other).not.toContain(other);
    const log = (await db.execute(sql`SELECT details FROM "AuditLog" WHERE action = 'PRO_WORKSPACE_EXPORTED' AND actor_id = ${ME.id}`)).rows;
    expect(log).toHaveLength(1);
    expect(log[0].details).toMatchObject({ structureId: A.id, memberships: 2, functions: 2, preferences: 1 });
  });

  it('a member of another structure sees only their own (here: one membership, no function, no preference)', async () => {
    const r = await exportOf(BB);
    expect(r.statusCode).toBe(200);
    expect(r.body.export.memberships).toHaveLength(1);
    expect(r.body.export.functions).toEqual([]);
    expect(r.body.export.preferences).toBeNull();
    expect(JSON.stringify(r.body)).not.toContain(ME.id);
  });

  it('the plain GET still answers the composed workspace (no export)', async () => {
    const r = await invoke(wsHandler, ME, { url: '/api/pro/workspace' });
    expect(r.statusCode).toBe(200);
    expect(r.body.export).toBeUndefined();
    expect(r.headers['Content-Disposition']).toBeUndefined();
  });
});
