/**
 * R11-E (owner programme 01/12/2026, directive 03 §3.2, §3.5, §3.6, §3.8, §4; CC:OPP-10/17) — « Mon plan d'action » and the privacy choices on REAL
 * PostgreSQL, THROUGH THE REAL API ENTRY (api/index.js), in the Mon Parcours opening profile (narrow accounts scope + ADA_BETA_ACCOUNTS_EXTRA=parcours):
 *   - closed by default: citizen.action_plan not listed → POST followup 503 CAPABILITY_NOT_OPEN, nothing written; GET says actionPlan:false and returns
 *     no follow-up; the re-check prompt cannot be switched on (409) — only off; « Messages discrets » (citizen.account) can;
 *   - opened (ADA_CAPABILITIES_OPEN=citizen.parcours,citizen.action_plan): the follow-up is stored server-side in "ParcoursItem"."planStep" (codes only),
 *     read back by GET, merged per key, cleared by null; free text / unknown keys / bad codes refused (400) with nothing written; « déposée » without
 *     the confirmation refused (409); a dependency on another person's step refused like an unknown id;
 *   - cross-account isolation: B can neither read, change nor depend on A's steps (uniform 404 / refusal), and A's follow-up never appears in B's list;
 *   - Mon Espace summary: to-dos, awaited, the opt-in prompt flag; the neutral-notice choice turns a reduced (ordinary) notice into the minimal one.
 * Synthetic data only. Skipped without DATABASE_URL.
 */
import { vi, afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';

vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1'), getRateLimitStatus: vi.fn().mockReturnValue(429), rateLimitMiddleware: vi.fn() }));
vi.mock('../../api/_utils/kv.js', () => ({ kv: { incr: async () => 1, expire: async () => 1, get: async () => null, set: async () => 'OK', del: async () => 0,
  lpush: async () => 1, ltrim: async () => 'OK', lrange: async () => [] } }));

const hasDatabase = !!process.env.DATABASE_URL;
const TS = `${Date.now()}${crypto.randomBytes(2).toString('hex')}`;
const A = { id: `r11e-a-${TS}`, email: `r11e-a-${TS}@example.test` };
const B = { id: `r11e-b-${TS}`, email: `r11e-b-${TS}@example.test` };
const CSRF = `r11ecsrf${TS}`;
const ENV_KEYS = ['ADA_PUBLIC_BETA_RESTRICTED', 'ADA_BETA_OPEN_SURFACES', 'ADA_BETA_ACCOUNTS_SCOPE', 'ADA_BETA_ACCOUNTS_EXTRA', 'ADA_CAPABILITIES_OPEN', 'ADA_HDS_CERTIFIED_HOSTING',
  'MAILER_PROVIDER', 'MAILER_FROM', 'ADA_PARCOURS_NOTES', 'ADA_PARCOURS_LEGACY_CONTRACT'];
const OPENING = { ADA_PUBLIC_BETA_RESTRICTED: '1', ADA_BETA_OPEN_SURFACES: 'admin,accounts', ADA_BETA_ACCOUNTS_SCOPE: undefined, ADA_BETA_ACCOUNTS_EXTRA: 'parcours',
  ADA_CAPABILITIES_OPEN: 'citizen.parcours', ADA_HDS_CERTIFIED_HOSTING: undefined, MAILER_PROVIDER: 'test', MAILER_FROM: 'qa@example.test', ADA_PARCOURS_NOTES: undefined,
  ADA_PARCOURS_LEGACY_CONTRACT: undefined };
const setEnv = (vars) => { for (const [k, v] of Object.entries(vars)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };

function mkRes() {
  const headers = {}; const fin = [];
  return { statusCode: 200, body: null, headersSent: false, headers, on(e, l) { if (e === 'finish') fin.push(l); return this; }, setHeader(k, v) { headers[String(k).toLowerCase()] = String(v); }, getHeader(k) { return headers[String(k).toLowerCase()]; },
    status(c) { this.statusCode = c; return this; }, writeHead(c) { this.statusCode = c; return this; }, json(p) { this.body = p; fin.forEach((l) => l()); return this; }, send(p) { this.body = p; fin.forEach((l) => l()); return this; }, end(p) { if (p !== undefined) this.body = p; fin.forEach((l) => l()); return this; } };
}

describe.skipIf(!hasDatabase)('R11-E — Mon plan d’action and privacy choices (real API entry, real PostgreSQL)', () => {
  let db, api, userAuth;
  const saved = {}; const J = {};
  const call = async (method, url, { as, body } = {}) => {
    const u = new URL(url, 'http://localhost:3000');
    const h = { host: 'localhost:3000', 'x-forwarded-proto': 'http' };
    if (as) Object.assign(h, { cookie: `${userAuth.buildUserSessionCookie(userAuth.signUserSessionToken({ userId: as.id, email: as.email })).split(';')[0]}; __csrf=${CSRF}`, 'x-csrf-token': CSRF });
    const req = { method, url, query: Object.fromEntries(u.searchParams), body: body ?? null, cookies: {}, socket: {}, headers: h };
    const res = mkRes(); await api(req, res);
    await (await import('../../api/_utils/after-response.js')).settleAfterResponse();
    return res;
  };
  const P = (as, body) => call('POST', '/api/citizen/parcours', { as, body });
  const ok = (r) => { expect(r.statusCode, JSON.stringify(r.body)).toBeLessThan(300); return r.body; };
  const planStepOf = async (id) => (await db.execute(sql`SELECT "planStep" FROM "ParcoursItem" WHERE id = ${id}`)).rows[0]?.planStep ?? null;
  // the owner's opening: the module added by name to the narrow scope AND the capability listed (AIPD line); either alone opens nothing
  const open = () => setEnv({ ADA_BETA_ACCOUNTS_EXTRA: 'parcours,action_plan', ADA_CAPABILITIES_OPEN: 'citizen.parcours,citizen.action_plan' });
  const closed = () => setEnv({ ADA_BETA_ACCOUNTS_EXTRA: 'parcours,action_plan', ADA_CAPABILITIES_OPEN: 'citizen.parcours' });

  beforeAll(async () => {
    for (const k of ENV_KEYS) saved[k] = process.env[k];
    setEnv(OPENING);
    ({ db } = await import('../../src/db/index.js'));
    api = (await import('../../api/index.js')).default; userAuth = await import('../../api/_utils/user-auth.js');
    for (const c of [A, B]) await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES (${c.id}, ${c.email}, 'x', NOW(), NOW())`);
    J.a1 = ok(await P(A, { action: 'add', stepType: 'RSA_DEMANDE' })).item.id;
    J.a2 = ok(await P(A, { action: 'add', stepType: 'LOGEMENT_SOCIAL_DEMANDE' })).item.id;
    J.b1 = ok(await P(B, { action: 'add', stepType: 'RSA_DEMANDE' })).item.id;
  }, 90000);

  afterAll(async () => {
    try {
      if (!db) return;
      for (const c of [A, B]) await db.execute(sql`DELETE FROM "CitizenUser" WHERE id = ${c.id}`).catch(() => {});
    } finally { setEnv(saved); }
  });

  it('closed by default: 503 before any write, GET says actionPlan:false; the re-check prompt cannot be switched on, discreet messages can', async () => {
    closed();
    const r = await P(A, { action: 'followup', id: J.a1, followup: { priority: 'HIGH' } });
    expect([r.statusCode, r.body.error]).toEqual([503, 'CAPABILITY_NOT_OPEN']);
    expect(await planStepOf(J.a1)).toBeNull();
    const list = ok(await call('GET', '/api/citizen/parcours', { as: A }));
    expect(list.actionPlan).toBe(false);
    expect(list.items.every((i) => i.followup === null)).toBe(true);
    const on = await call('PUT', '/api/citizen/preferences', { as: A, body: { privacy: 'situation_recheck', enabled: true } });
    expect([on.statusCode, on.body.error]).toEqual([409, 'CAPABILITY_NOT_OPEN']);
    ok(await call('PUT', '/api/citizen/preferences', { as: A, body: { privacy: 'situation_recheck', enabled: false } }));
    const neutral = ok(await call('PUT', '/api/citizen/preferences', { as: A, body: { privacy: 'neutral_notices', enabled: true } }));
    expect(neutral.privacy).toEqual({ neutralNotices: true, situationRecheck: false, situationRecheckOffered: false, nightNudges: false });
    // the notification options table is unchanged by these rows
    const prefs = ok(await call('GET', '/api/citizen/preferences', { as: A })).preferences;
    expect(Object.keys(prefs).some((k) => k.startsWith('privacy.'))).toBe(false);
  });

  it('opened: the coded follow-up is stored server-side, read back, merged per key and cleared by null', async () => {
    open();
    const saved1 = ok(await P(A, { action: 'followup', id: J.a1, followup: { priority: 'HIGH', whoActs: 'ME', documents: 'MISSING', obstacles: ['NO_INTERNET'], remindOn: '2026-12-05', expectedBy: '2027-01-10' } }));
    expect(saved1.item.followup).toEqual({ priority: 'HIGH', whoActs: 'ME', documents: 'MISSING', obstacles: ['NO_INTERNET'], remindOn: '2026-12-05', expectedBy: '2027-01-10' });
    expect(await planStepOf(J.a1)).toEqual({ v: 1, followup: saved1.item.followup });
    ok(await P(A, { action: 'followup', id: J.a1, followup: { whoActs: 'ORGANISATION', obstacles: null } }));
    const list = ok(await call('GET', '/api/citizen/parcours', { as: A }));
    expect(list.actionPlan).toBe(true);
    expect(list.items.find((i) => i.id === J.a1).followup).toEqual({ priority: 'HIGH', whoActs: 'ORGANISATION', documents: 'MISSING', remindOn: '2026-12-05', expectedBy: '2027-01-10' });
    // a dependency on another step of the same account
    ok(await P(A, { action: 'followup', id: J.a2, followup: {}, dependsOnItemId: J.a1 }));
    const l2 = ok(await call('GET', '/api/citizen/parcours', { as: A }));
    expect(l2.items.find((i) => i.id === J.a2)).toMatchObject({ dependsOn: { id: J.a1 }, waiting: true });
  });

  it('free text, unknown keys, bad codes and an unconfirmed « déposée » are refused, and nothing changes', async () => {
    open();
    const before = await planStepOf(J.a1);
    for (const [body, status, code] of [
      [{ action: 'followup', id: J.a1, followup: { priority: 'HIGH' }, note: 'texte' }, 400, 'FIELD_NOT_ALLOWED'],
      [{ action: 'followup', id: J.a1, followup: { comment: 'mon médecin' } }, 400, 'INVALID_FOLLOWUP'],
      [{ action: 'followup', id: J.a1, followup: { whoActs: 'Mme Martin' } }, 400, 'INVALID_FOLLOWUP'],
      [{ action: 'followup', id: J.a1, followup: { obstacles: ['ma dépression'] } }, 400, 'INVALID_FOLLOWUP'],
      [{ action: 'followup', id: J.a1, followup: { remindOn: '31/12/2026' } }, 400, 'INVALID_FOLLOWUP'],
      [{ action: 'followup', id: J.a1, followup: { submittedOn: '2026-11-30' } }, 409, 'SUBMISSION_CONFIRMATION_REQUIRED'],
      [{ action: 'followup', id: J.a1, followup: { submittedOn: '2026-11-30' }, confirmSubmitted: false }, 409, 'SUBMISSION_CONFIRMATION_REQUIRED'],
    ]) {
      const r = await P(A, body);
      expect([r.statusCode, r.body.error], JSON.stringify(body)).toEqual([status, code]);
      expect(await planStepOf(J.a1)).toEqual(before);
    }
    const sub = ok(await P(A, { action: 'followup', id: J.a1, followup: { submittedOn: '2026-11-30' }, confirmSubmitted: true }));
    expect(sub.item.followup.submittedOn).toBe('2026-11-30');
  });

  it('cross-account isolation: B cannot change, read or depend on A’s steps; A cannot depend on B’s', async () => {
    open();
    const r = await P(B, { action: 'followup', id: J.a1, followup: { priority: 'LOW' } });
    expect([r.statusCode, r.body.error]).toEqual([404, 'NOT_FOUND']);
    expect((await planStepOf(J.a1)).followup.priority).toBe('HIGH');
    const bl = ok(await call('GET', '/api/citizen/parcours', { as: B }));
    expect(bl.items.map((i) => i.id)).toEqual([J.b1]);
    expect(JSON.stringify(bl)).not.toContain(J.a1);
    const d1 = await P(B, { action: 'followup', id: J.b1, followup: {}, dependsOnItemId: J.a1 });
    const d2 = await P(A, { action: 'followup', id: J.a2, followup: {}, dependsOnItemId: J.b1 });
    const d3 = await P(A, { action: 'followup', id: J.a2, followup: {}, dependsOnItemId: `unknown-${TS}` });
    expect([d1.body.error, d2.body.error, d3.body.error]).toEqual(['INVALID_DEPENDENCY', 'INVALID_DEPENDENCY', 'INVALID_DEPENDENCY']);
    expect(await planStepOf(J.b1)).toBeNull();
    // B's privacy choices are B's own
    expect(ok(await call('GET', '/api/citizen/preferences?privacy=1', { as: B })).privacy.neutralNotices).toBe(false);
  });

  it('Mon Espace summary: to-dos and awaited from the person’s states; the re-check prompt flag only once opted in (action plan open)', async () => {
    open();
    ok(await P(A, { action: 'status', id: J.a1, status: 'SUBMITTED' }));
    let s = ok(await call('GET', '/api/citizen/espace', { as: A })).summary;
    expect(s.parcours.awaiting).toBe(1);
    expect(s.parcours.toDo.count).toBe(0);   // a2 waits on a1 (dependency): not a to-do yet
    expect(s.situationRecheck).toBe(false);
    ok(await call('PUT', '/api/citizen/preferences', { as: A, body: { privacy: 'situation_recheck', enabled: true } }));
    s = ok(await call('GET', '/api/citizen/espace', { as: A })).summary;
    expect(s.situationRecheck).toBe(true);
    closed();
    s = ok(await call('GET', '/api/citizen/espace', { as: A })).summary;
    expect('situationRecheck' in s).toBe(false);
  });

  it('« Messages discrets »: the stored choice turns a notice about a verified ordinary service into the minimal one', async () => {
    const { resolveNotificationPrivacy } = await import('../../api/lib/notification-privacy.js');
    const { wantsNeutralNotices } = await import('../../api/_services/citizen-privacy-prefs.js');
    expect(await wantsNeutralNotices(A.id)).toBe(true);
    expect(await wantsNeutralNotices(B.id)).toBe(false);
    const ordinary = () => 'ordinary';
    expect((await resolveNotificationPrivacy({ citizenUserId: A.id }, { resolveSensitivity: ordinary, wantsNeutral: wantsNeutralNotices })).level).toBe('minimal');
    expect((await resolveNotificationPrivacy({ citizenUserId: B.id }, { resolveSensitivity: ordinary, wantsNeutral: wantsNeutralNotices })).level).toBe('reduced');
    ok(await call('PUT', '/api/citizen/preferences', { as: A, body: { privacy: 'neutral_notices', enabled: false } }));
    expect(await wantsNeutralNotices(A.id)).toBe(false);
  });

  it('erasure: deleting the account removes the follow-up and the privacy rows (cascade)', async () => {
    await db.execute(sql`DELETE FROM "CitizenUser" WHERE id = ${B.id}`);
    const [{ n }] = (await db.execute(sql`SELECT (SELECT count(*)::int FROM "ParcoursItem" WHERE "userId" = ${B.id}) + (SELECT count(*)::int FROM "NotificationPreference" WHERE "userId" = ${B.id}) AS n`)).rows;
    expect(n).toBe(0);
  });
});
