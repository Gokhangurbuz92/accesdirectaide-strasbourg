/**
 * AUD-410 (QA v102 DTA-B29, 01/12/2026) on REAL PostgreSQL through the real /api/pro/casework handler: a dossier the person has just shared with an
 * organisation (an active SharedDossierGrant, no ProCase yet) must appear in « À attribuer » of « Dossiers suivis » and in the « Mon bureau du jour »
 * counter, exactly as it did in the pre-R11 queue (pro-cases listQueue → syncQueue). R11 phase B moved the screen to the caseload views without the
 * materialisation, so a new share stayed invisible (« À attribuer (0) ») until someone opened another screen that called the old queue.
 * Also: idempotent (one case, one OPENED event), tenant-isolated (another organisation's call opens nothing), a revoked grant opens nothing.
 * Skipped without DATABASE_URL.
 */
import { vi, afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';

vi.mock('../../api/_utils/pro-rdv-rate-limit.js', () => ({ enforceProRdvRateLimit: vi.fn().mockResolvedValue({ allowed: true }) }));
vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1'), getRateLimitStatus: vi.fn().mockReturnValue(429) }));

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now().toString(36);
const S = { A: `aud410-A-${TS}`, B: `aud410-B-${TS}` };
const P = { pro: { id: `aud410-p-${TS}`, st: S.A, role: 'PRO' }, admin: { id: `aud410-adm-${TS}`, st: S.A, role: 'STRUCTURE_ADMIN' }, b: { id: `aud410-b-${TS}`, st: S.B, role: 'STRUCTURE_ADMIN' } };
const CIT = { id: `aud410-cit-${TS}`, email: `aud410-cit-${TS}@example.test` };
const DOSSIER = `aud410-dos-${TS}`; const REVOKED = `aud410-rev-${TS}`;
const mk = () => ({ statusCode: 200, body: null, headers: {}, status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; }, send(d) { this.body = d; return this; }, setHeader(k, v) { this.headers[k] = v; }, end() { return this; } });

describe.skipIf(!hasDatabase)('AUD-410 — a new share appears in « À attribuer » of the caseload and in the desk (real DB)', () => {
  let db, auth, casework;
  const tok = (p) => auth.signProToken({ id: p.id, email: `${p.id}@example.test`, structureId: p.st, role: p.role });
  const cw = async (p, query) => { const r = mk(); await casework({ method: 'GET', url: '/api/pro/casework', query, headers: { host: 'localhost', authorization: `Bearer ${tok(p)}` } }, r); return r; };
  const one = async (q) => (await db.execute(q)).rows[0];

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    auth = await import('../../api/_utils/auth.js');
    casework = (await import('../../api/_handlers/pro/casework.js')).default;
    for (const id of [S.A, S.B]) {
      await db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, verification_status, "updatedAt", "createdAt")
        VALUES (${id}, ${'Org ' + id}, ${id}, 'association', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['tout_public'], ARRAY['social'], 'actif', 'VERIFIED', NOW(), NOW())`);
    }
    for (const p of Object.values(P)) await db.execute(sql`INSERT INTO "ProUser" (id, email, password_hash, role, status, "structureId", "notificationEmailEnabled", "updatedAt") VALUES (${p.id}, ${p.id + '@example.test'}, 'x', ${p.role}, 'active', ${p.st}, false, NOW())`);
    await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES (${CIT.id}, ${CIT.email}, 'x', NOW(), NOW())`);
    for (const [d, n] of [[DOSSIER, 1], [REVOKED, 2]]) {
      await db.execute(sql`INSERT INTO "SharedDiagnostic" (id, "expiresAt", situation, results, "viewCount", "rightsSecretHash", "shareTokenHash", "subjectType", "ownerCitizenId") VALUES (${d}, NOW() + interval '30 days', '{}'::jsonb, '{}'::jsonb, 0, ${'h' + n + TS}, ${'t' + n + TS}, 'GUEST_SHARE', ${CIT.id})`);
    }
    // the person shared DOSSIER with A (the grant only — no case yet, as after the sharing screen); REVOKED was shared then withdrawn
    await db.execute(sql`INSERT INTO "SharedDossierGrant" (id, "sharedDiagnosticId", "structureId", "grantedByProUserId", "grantedVia") VALUES (${'g1-' + TS}, ${DOSSIER}, ${S.A}, ${P.pro.id}, 'invite')`);
    await db.execute(sql`INSERT INTO "SharedDossierGrant" (id, "sharedDiagnosticId", "structureId", "grantedByProUserId", "grantedVia", "revokedAt") VALUES (${'g2-' + TS}, ${REVOKED}, ${S.A}, ${P.pro.id}, 'invite', NOW())`);
  }, 60000);

  afterAll(async () => {
    if (!db) return;
    await db.execute(sql`DELETE FROM "SharedDiagnostic" WHERE "ownerCitizenId" = ${CIT.id}`);
    for (const st of [S.A, S.B]) {
      await db.execute(sql`DELETE FROM "ProNotification" WHERE "structureId" = ${st}`).catch(() => {});
      await db.execute(sql`DELETE FROM "ProUser" WHERE "structureId" = ${st}`);
    }
    await db.execute(sql`DELETE FROM "Structure" WHERE id IN (${S.A}, ${S.B})`);
    await db.execute(sql`DELETE FROM "CitizenUser" WHERE id = ${CIT.id}`);
  });

  it('another organisation\'s caseload and desk open nothing on A\'s dossier', async () => {
    expect((await cw(P.b, { view: 'caseload', list: 'to_assign' })).body.counts.to_assign).toBe(0);
    expect((await cw(P.b, { view: 'desk' })).body.counters.toAssign).toBe(0);
    expect(Number((await one(sql`SELECT count(*)::int n FROM "ProCase" WHERE "sharedDiagnosticId" IN (${DOSSIER}, ${REVOKED})`)).n)).toBe(0);
  });

  it('a member of A opening « Dossiers suivis » › « À attribuer » sees the new share (one TRIAGE case, nobody in charge); the desk counts it', async () => {
    const out = await cw(P.pro, { view: 'caseload', list: 'to_assign' });
    expect(out.statusCode, JSON.stringify(out.body)).toBe(200);
    const c = await one(sql`SELECT id, status, "assigneeProUserId" a FROM "ProCase" WHERE "sharedDiagnosticId" = ${DOSSIER} AND "structureId" = ${S.A}`);
    expect(c, 'the grant is materialised as a case').toBeTruthy();
    expect([c.status, c.a]).toEqual(['NEW', null]);
    expect(out.body.counts.to_assign).toBe(1);
    expect(out.body.cases.map((x) => x.id)).toEqual([c.id]);
    expect(out.body.cases[0]).toMatchObject({ ref: c.id.slice(0, 8), assigneeId: null, episode: { kind: 'TRIAGE' } });
    expect((await cw(P.admin, { view: 'desk' })).body.counters.toAssign).toBe(1);
  });

  it('idempotent: repeated views keep one case and one OPENED event; a revoked share never becomes a case', async () => {
    await cw(P.pro, { view: 'caseload', list: 'mine' }); await cw(P.admin, { view: 'desk' }); await cw(P.admin, { view: 'caseload', list: 'to_assign' });
    expect(Number((await one(sql`SELECT count(*)::int n FROM "ProCase" WHERE "sharedDiagnosticId" = ${DOSSIER}`)).n)).toBe(1);
    expect(Number((await one(sql`SELECT count(*)::int n FROM "ProCaseEvent" e JOIN "ProCase" c ON c.id = e."caseId" WHERE c."sharedDiagnosticId" = ${DOSSIER} AND e.kind = 'OPENED'`)).n)).toBe(1);
    expect(Number((await one(sql`SELECT count(*)::int n FROM "ProCase" WHERE "sharedDiagnosticId" = ${REVOKED}`)).n)).toBe(0);
  });
});
