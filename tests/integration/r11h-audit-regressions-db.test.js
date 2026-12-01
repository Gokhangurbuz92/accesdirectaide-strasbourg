/**
 * R11-H functional audit — regressions on a REAL PostgreSQL for the findings fixed in wtHFUN (synthetic data only; skipped without DATABASE_URL):
 *   AUD-205  the legacy « Clôturer » with « Accompagnement réalisé » never records GOALS_MET on the episodes it ends (a completed action is not a resolved need);
 *   AUD-206  a one-off intake on a case already worked on without episodes (pre-R11 / grant triage) records the meeting and leaves the case IN_PROGRESS;
 *            on a NEW case it still closes it (no change to the documented behaviour);
 *   AUD-207  the caseload's saved views and « Mon espace de travail » views share ProWorkspacePreference.savedViews — neither save erases the other's.
 * Run: ADA_TEST_DB=ada_hfun_reg_test node …/runint2.mjs tests/integration/r11h-audit-regressions-db.test.js
 */
import { vi } from 'vitest';
vi.mock('@sentry/node', () => ({ captureException: vi.fn(), default: { captureException: vi.fn() } }));
vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1'), getRateLimitStatus: vi.fn().mockReturnValue(429) }));
vi.mock('../../api/_utils/pro-rdv-rate-limit.js', () => ({ enforceProRdvRateLimit: vi.fn().mockResolvedValue({ allowed: true }) }));

import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { mkRes } from './helpers/r11d-fixtures.mjs';

const hasDatabase = !!process.env.DATABASE_URL;
const T = Date.now().toString(36);
const ST = `r11hr-A-${T}`; const SVC = `r11hr-s-${T}`;
const ADMIN = { id: `r11hr-adm-${T}`, st: ST, role: 'STRUCTURE_ADMIN' }; const P1 = { id: `r11hr-p1-${T}`, st: ST, role: 'PRO' };
const CIT = { id: `r11hr-c1-${T}`, email: `r11hr-c1-${T}@example.test` }; const CIT2 = { id: `r11hr-c2-${T}`, email: `r11hr-c2-${T}@example.test` };
const key = () => crypto.randomUUID();

describe.skipIf(!hasDatabase)('R11-H audit regressions (real DB)', () => {
  let db; let auth; let H;
  const tok = (p) => auth.signProToken({ id: p.id, email: `${p.id}@example.test`, structureId: p.st, role: p.role });
  const call = async (h, p, { method = 'GET', query = {}, body, url = '/api/pro/x' } = {}) => { const r = mkRes(); await h({ method, url, query, body, headers: { host: 'localhost', authorization: `Bearer ${tok(p)}` } }, r); return r; };
  const one = async (q) => (await db.execute(q)).rows[0];
  const appt = (id, citizen, days) => db.execute(sql`INSERT INTO "ProAppointment" (id, "structureId", "serviceId", "startAt", "endAt", status, "beneficiaryName", "citizenUserId", "updatedAt")
    VALUES (${id}, ${ST}, ${SVC}, NOW() + make_interval(days => ${days}), NOW() + make_interval(days => ${days}) + interval '30 minutes', 'confirmed', 'Particulier', ${citizen}, NOW())`);
  const dossier = async (id, citizen) => {
    await db.execute(sql`INSERT INTO "SharedDiagnostic" (id, "expiresAt", situation, results, "viewCount", "rightsSecretHash", "shareTokenHash", "subjectType", "ownerCitizenId") VALUES (${id}, NOW() + interval '30 days', '{}'::jsonb, '{}'::jsonb, 0, ${'h' + id}, ${'t' + id}, 'GUEST_SHARE', ${citizen})`);
    await db.execute(sql`INSERT INTO "SharedDossierGrant" (id, "sharedDiagnosticId", "structureId", "grantedByProUserId", "grantedVia") VALUES (${'g-' + id}, ${id}, ${ST}, ${P1.id}, 'invite')`);
  };

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    auth = await import('../../api/_utils/auth.js');
    H = { casework: (await import('../../api/_handlers/pro/casework.js')).default, cases: (await import('../../api/_handlers/pro/cases.js')).default, ws: (await import('../../api/_handlers/pro/workspace.js')).default };
    await db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, verification_status, "updatedAt", "createdAt")
      VALUES (${ST}, 'Org régression', ${ST}, 'association', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['tout_public'], ARRAY['social'], 'actif', 'VERIFIED', NOW(), NOW())`);
    for (const p of [ADMIN, P1]) await db.execute(sql`INSERT INTO "ProUser" (id, email, password_hash, role, status, "structureId", mfa_enabled, "notificationEmailEnabled", "updatedAt") VALUES (${p.id}, ${p.id + '@example.test'}, 'x', ${p.role}, 'active', ${ST}, true, false, NOW())`);
    for (const c of [CIT, CIT2]) await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES (${c.id}, ${c.email}, 'x', NOW(), NOW())`);
    await db.execute(sql`INSERT INTO "ProRdvService" (id, "structureId", name, "durationMinutes", "updatedAt") VALUES (${SVC}, ${ST}, 'Accueil', 30, NOW())`);
  }, 60000);
  afterAll(async () => { /* disposable ada_hfun_* database */ });

  it('AUD-206: a one-off intake on a pre-R11 case already IN_PROGRESS (no episode) leaves the case open; on a NEW anchor it closes it as before', async () => {
    const D = `r11hr-d1-${T}`; await dossier(D, CIT.id);
    const caseId = `r11hr-case1-${T}`;
    await db.execute(sql`INSERT INTO "ProCase" (id, "sharedDiagnosticId", "structureId", status, "assigneeProUserId", "updatedAt") VALUES (${caseId}, ${D}, ${ST}, 'IN_PROGRESS', ${P1.id}, NOW())`);
    await appt(`r11hr-a1-${T}`, CIT.id, -1);
    const out = await call(H.casework, P1, { method: 'POST', body: { action: 'intake', appointmentId: `r11hr-a1-${T}`, idempotencyKey: key(), nextStep: 'INFORMATION_ONLY', purposeCode: 'ADMIN_HELP' } });
    expect(out.statusCode, JSON.stringify(out.body)).toBe(201);
    expect(out.body.caseId).toBe(caseId);
    expect(out.body.episode).toMatchObject({ kind: 'ONE_OFF', status: 'CLOSED' });
    expect((await one(sql`SELECT status, outcome FROM "ProCase" WHERE id = ${caseId}`))).toMatchObject({ status: 'IN_PROGRESS', outcome: null });
    // a person never seen before: the new anchor case closes with the one-off help (documented behaviour unchanged)
    await appt(`r11hr-a2-${T}`, CIT2.id, -1);
    const fresh = await call(H.casework, P1, { method: 'POST', body: { action: 'intake', appointmentId: `r11hr-a2-${T}`, idempotencyKey: key(), nextStep: 'ONE_OFF_INTERVENTION', purposeCode: 'ADMIN_HELP' } });
    expect(fresh.statusCode, JSON.stringify(fresh.body)).toBe(201);
    expect((await one(sql`SELECT status FROM "ProCase" WHERE id = ${fresh.body.caseId}`)).status).toBe('CLOSED');
    // AUD-215 (wtHFIX): a one-off help is never « Accompagnement réalisé » on the case; the episode keeps ONE_OFF_DONE
    expect((await one(sql`SELECT outcome FROM "ProCase" WHERE id = ${fresh.body.caseId}`)).outcome).toBe('OTHER');
    expect(fresh.body.episode).toMatchObject({ closureReasonCode: 'ONE_OFF_DONE' });
  });

  it('AUD-210 (wtHFIX): an orientation indicated at intake writes no SERVICE_DELIVERED (no Referral row) and never « Accompagnement réalisé »', async () => {
    const CIT3 = { id: `r11hr-c3-${T}`, email: `r11hr-c3-${T}@example.test` };
    await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES (${CIT3.id}, ${CIT3.email}, 'x', NOW(), NOW())`);
    await appt(`r11hr-a3-${T}`, CIT3.id, -1);
    const out = await call(H.casework, P1, { method: 'POST', body: { action: 'intake', appointmentId: `r11hr-a3-${T}`, idempotencyKey: key(), nextStep: 'REFERRAL', purposeCode: 'HOUSING' } });
    expect(out.statusCode, JSON.stringify(out.body)).toBe(201);
    const ep = out.body.episode.id;
    expect((await one(sql`SELECT count(*)::int n FROM "OutcomeObservation" WHERE "episodeId" = ${ep} AND dimension = 'SERVICE_DELIVERED'`)).n).toBe(0);
    expect((await one(sql`SELECT count(*)::int n FROM "Referral" r JOIN "ProCase" c ON c."sharedDiagnosticId" = r."sharedDiagnosticId" WHERE c.id = ${out.body.caseId}`)).n).toBe(0);
    expect((await one(sql`SELECT outcome FROM "ProCase" WHERE id = ${out.body.caseId}`)).outcome).not.toBe('SUPPORT_COMPLETED');
  });

  it('AUD-205: « Accompagnement réalisé » through the legacy close ends the live episodes with OTHER — never GOALS_MET', async () => {
    const caseId = `r11hr-case1-${T}`;
    const ep = await call(H.casework, P1, { method: 'POST', body: { action: 'episode_open', caseId, kind: 'TRIAGE', idempotencyKey: key() } });
    expect(ep.statusCode, JSON.stringify(ep.body)).toBe(201);
    const close = await call(H.cases, P1, { method: 'POST', body: { action: 'close', id: caseId, outcome: 'SUPPORT_COMPLETED' } });
    expect(close.statusCode, JSON.stringify(close.body)).toBe(200);
    expect((await one(sql`SELECT status, "closureReasonCode" AS r FROM "ProCaseEpisode" WHERE id = ${ep.body.episode.id}`))).toEqual({ status: 'CLOSED', r: 'OTHER' });
    expect(Number((await one(sql`SELECT count(*)::int AS n FROM "OutcomeObservation" WHERE "caseId" = ${caseId} AND "valueCode" = 'GOALS_MET'`)).n)).toBe(0);
    expect((await one(sql`SELECT outcome FROM "ProCase" WHERE id = ${caseId}`)).outcome, 'the legacy case outcome the professional chose stays').toBe('SUPPORT_COMPLETED');
  });

  it('AUD-207: caseload views and workspace views live side by side in one column — neither save erases the other', async () => {
    const wsView = { id: 'v1', name: 'Dossiers ouverts', screen: 'cases', params: { status: 'OPEN' } };
    const put = await call(H.ws, ADMIN, { method: 'PUT', url: '/api/pro/workspace', body: { savedViews: [wsView] } });
    expect(put.statusCode, JSON.stringify(put.body)).toBe(200);
    const cv = { id: 'caseload-view-1', view: 'mine', sort: 'activity', kind: null };
    const saved = await call(H.casework, ADMIN, { method: 'POST', body: { action: 'save_views', savedViews: [cv] } });
    expect(saved.statusCode, JSON.stringify(saved.body)).toBe(200);
    const ws1 = await call(H.ws, ADMIN, { url: '/api/pro/workspace' });
    expect(ws1.body.preferences.savedViews, 'the caseload save kept the workspace view').toEqual([wsView]);
    // a workspace layout save (the screen always sends its views) keeps the caseload view
    expect((await call(H.ws, ADMIN, { method: 'PUT', url: '/api/pro/workspace', body: { layout: { widgets: [] }, savedViews: [wsView] } })).statusCode).toBe(200);
    const prefs = await call(H.casework, ADMIN, { query: { view: 'prefs' } });
    expect(prefs.body.savedViews.map((v) => v.id)).toEqual(['caseload-view-1']);
    const raw = (await one(sql`SELECT "savedViews" AS v FROM "ProWorkspacePreference" WHERE "proUserId" = ${ADMIN.id}`)).v;
    expect(raw).toHaveLength(2);
  });
});
