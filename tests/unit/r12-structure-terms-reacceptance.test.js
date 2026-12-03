/**
 * R12 (03/12/2026) — structures that accepted an earlier « conditions applicables aux structures » must accept the version in force (v12: role-3 clauses,
 * art. 28(3)) before the role-3 WRITE paths work again (api/_services/structure-terms.js):
 *   the helper   accepted → ok; older version → 403 STRUCTURE_TERMS_NOT_ACCEPTED; no version from v12 on in force → ok without any database read; a database
 *                error → refused (503), never opened;
 *   the action   STRUCTURE_ADMIN, active, session with the second factor, the exact version in force; ConsentLog (same recordProTermsAcceptance) + ProAuditLog;
 *   the gates    pro/reception (count, link), pro/collective (create, update, submit), pro/org (template, unit, membership, functions, pool) and the v2
 *                allocation opt-in of pro/rdv/settings; reads, corrections, deletions, cancellations, ends of membership keep working.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';

const dialect = new PgDialect();
const state = vi.hoisted(() => ({ consents: /** @type {string[]} */ ([]), declared: /** @type {string[]} */ ([]), admin: /** @type {any[]} */ ([{ role: 'STRUCTURE_ADMIN' }]),
  failConsent: false, failDeclared: false, inserted: /** @type {any[]} */ ([]), audits: /** @type {string[]} */ ([]), executed: /** @type {string[]} */ ([]) }));
const fakeDb = vi.hoisted(() => ({}));
vi.mock('../../src/db/index.js', () => ({ db: fakeDb }));
const auth = vi.hoisted(() => ({ ctx: { userId: 'u1', structureId: 's1', role: 'structure_admin' }, logProAudit: vi.fn(async () => {}) }));
vi.mock('../../api/_utils/auth.js', () => ({
  requireProStructureContext: () => ({ ...auth.ctx }), logProAudit: auth.logProAudit, requireProAuth: (/** @type {any} */ h) => h,
  AUTH_ROLE: { ADMIN: 'admin', SUPERADMIN: 'superadmin', STRUCTURE_ADMIN: 'structure_admin', PRO: 'pro', USER: 'user' }, proMfaRequired: () => false,
}));
vi.mock('../../api/_utils/with-pro-rdv-handler.js', () => ({ withProRdvHandler: (/** @type {string} */ _n, /** @type {any} */ h) => h }));
vi.mock('../../api/_utils/pro-rate-limit.js', () => ({ withProRateLimit: (/** @type {string} */ _n, /** @type {any} */ h) => h }));
vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn(async () => ({ allowed: true })), getRateLimitStatus: vi.fn(() => 429) }));
vi.mock('../../api/_utils/capabilities.js', async (orig) => ({ ...(await orig()), withCapability: (/** @type {any} */ _c, /** @type {any} */ h) => h, capabilityOpen: () => true }));
vi.mock('../../api/_utils/schema-features.js', () => ({ requestGuestSchema: async () => ({ guestBooking: false }), settingsTable: () => ({}), flagsOf: () => ({}), caseworkSchemaInstalled: async () => true }));
const reception = vi.hoisted(() => ({ recordAnonymous: vi.fn(async () => ({ ok: true, status: 201 })), correctCount: vi.fn(async () => ({ ok: true, status: 200 })),
  linkVisit: vi.fn(async () => ({ ok: true, status: 201 })), receptionOverview: vi.fn(async () => ({ ok: true, status: 200 })) }));
vi.mock('../../api/_services/reception.js', () => reception);
const svc = vi.hoisted(() => Object.fromEntries(['list', 'get', 'waitlist', 'report', 'create', 'update', 'submit', 'remove', 'cancel', 'attendance', 'settleWaitlist']
  .map((k) => [k, vi.fn(async () => ({ ok: true, status: 200 }))])));
vi.mock('../../api/_services/collective-actions.js', () => ({ collectiveActions: () => svc }));
const org = vi.hoisted(() => ({ isStructureAdmin: () => true, ...Object.fromEntries(['templateApply', 'upsertUnit', 'assignMember', 'endMembership', 'setFunctions', 'confirmFunctions', 'revokeMember', 'applyPool', 'organisationView']
  .map((k) => [k, vi.fn(async () => ({ status: 200, body: { ok: true } }))])) }));
vi.mock('../../api/_services/pro-org.js', () => org);
const booking = vi.hoisted(() => ({ write: vi.fn(async (/** @type {string} */ _s, /** @type {any} */ c) => c) }));
vi.mock('../../api/_services/rdv-booking-config.js', async (orig) => {
  const real = await orig();
  return { ...real, readBookingConfig: async () => real.defaultBookingConfig(), writeBookingConfig: booking.write };
});
vi.mock('../../api/_utils/pro-rdv-readiness.js', () => ({ getProRdvReadiness: async () => ({ ok: true }) }));

const text = (/** @type {any} */ q) => dialect.sqlToQuery(q).sql;
async function execute(/** @type {any} */ q) {
  const s = text(q); state.executed.push(s);
  if (s.includes('FROM "ConsentLog"')) { if (state.failConsent) throw new Error('db down'); return { rows: state.consents.map((ref) => ({ ref })) }; }
  if (s.includes('FROM "StructureLegalBasis"')) { if (state.failDeclared) throw new Error('relation does not exist'); return { rows: state.declared.map((ref) => ({ ref })) }; }
  if (s.includes('FROM "ProUser" u WHERE u.id')) return { rows: state.admin };
  if (s.includes('INSERT INTO "ProAuditLog"')) { state.audits.push((s.match(/'(STRUCTURE_TERMS_ACCEPTED)'/) || [])[1] || 'other'); return { rows: [] }; }
  return { rows: [] };
}
Object.assign(fakeDb, {
  execute: vi.fn(execute),
  transaction: vi.fn(async (/** @type {any} */ fn) => fn({ execute, insert: () => ({ values: async (/** @type {any[]} */ rows) => { state.inserted.push(...rows); } }) })),
  query: { StructureRdvSettings: { findFirst: async () => ({ id: 'set1', structureId: 's1', isPublished: false, bookingMode: 'IN_PERSON', contactEmail: null, contactPhone: null }) } },
});

const ST = await import('../../api/_services/structure-terms.js');
const termsRoute = (await import('../../api/_handlers/pro/structure-terms.js')).default;
const receptionRoute = (await import('../../api/_handlers/pro/reception.js')).default;
const collectiveRoute = (await import('../../api/_handlers/pro/collective.js')).default;
const orgRoute = (await import('../../api/_handlers/pro/org.js')).default;
const settingsRoute = (await import('../../api/_handlers/pro/rdv-settings.js')).default;
const meRoute = (await import('../../api/_handlers/pro/me.js')).default;

const V9 = 'conditions-structures@v9-2026-11-23';
const V11 = 'conditions-structures@v11-2026-12-02';
const V12 = 'conditions-structures@v12-2026-12-03';
const inForce = (/** @type {string} */ token) => vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', token);
const mkRes = () => ({ statusCode: 200, headers: /** @type {Record<string, string>} */ ({}), body: /** @type {any} */ (undefined), headersSent: false,
  setHeader(/** @type {string} */ k, /** @type {string} */ v) { this.headers[k] = v; }, status(/** @type {number} */ c) { this.statusCode = c; return this; },
  json(/** @type {any} */ b) { this.body = b; this.headersSent = true; return this; }, send(/** @type {any} */ b) { this.body = b; return this; } });
const call = async (/** @type {any} */ h, /** @type {any} */ body, method = 'POST', query = {}, user = { mfa: true }) => {
  const res = mkRes(); await h({ method, url: '/api/pro/x', headers: {}, query, body, user }, res); return res;
};

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, { consents: [], declared: [], admin: [{ role: 'STRUCTURE_ADMIN' }], failConsent: false, failDeclared: false, inserted: [], audits: [], executed: [] });
  auth.ctx = { userId: 'u1', structureId: 's1', role: 'structure_admin' };
});
afterEach(() => { vi.unstubAllEnvs(); });

describe('the version in force and the helper', () => {
  it('no approved conditions-structures, or one older than v12 in force → nothing required, no database read', async () => {
    for (const token of ['', V9, `${V11},notice-confidentialite@v20-2026-12-03`]) {
      inForce(token);
      expect(ST.requiredStructureTermsVersion(), token).toBeNull();
      expect(await ST.structureTermsStatus('s1')).toEqual({ required: null, accepted: null, satisfied: true });
      expect(await ST.requireStructureTerms({ structureId: 's1' })).toEqual({ ok: true });
    }
    expect(fakeDb.execute).not.toHaveBeenCalled();
  });
  it('v12 in force: the version accepted at sign-up (v9) is not enough → 403 STRUCTURE_TERMS_NOT_ACCEPTED with the message for members', async () => {
    inForce(`${V9},${V12}`);
    expect(ST.requiredStructureTermsVersion()).toBe('v12-2026-12-03');
    state.consents = [V9];
    expect(await ST.structureTermsStatus('s1')).toEqual({ required: 'v12-2026-12-03', accepted: 'v9-2026-11-23', satisfied: false });
    const out = await ST.requireStructureTerms({ structureId: 's1' });
    expect(out).toMatchObject({ ok: false, status: 403, code: 'STRUCTURE_TERMS_NOT_ACCEPTED', required: 'v12-2026-12-03' });
    expect(out.message).toMatch(/administrateur·rice/);
    // the read is scoped to the structure's members and to non-withdrawn acceptances of these conditions
    expect(state.executed[0]).toMatch(/purpose = \$1.*subject_type = 'PRO_USER'.*decision IS TRUE.*withdrawn_at IS NULL.*"structureId" = \$2/s);
  });
  it('no acceptance at all → refused; v12 (or newer) accepted → ok', async () => {
    inForce(V12);
    expect((await ST.requireStructureTerms({ structureId: 's1' })).code).toBe('STRUCTURE_TERMS_NOT_ACCEPTED');
    state.consents = [V9, V12];
    expect(await ST.requireStructureTerms({ structureId: 's1' })).toEqual({ ok: true });
  });
  it('a legal-basis declaration that accepted v12 for the structure counts; its table missing only means « not accepted »', async () => {
    inForce(V12); state.consents = [V9]; state.declared = [V12];
    expect(await ST.structureTermsStatus('s1')).toMatchObject({ accepted: 'v12-2026-12-03', satisfied: true });
    state.failDeclared = true;
    expect((await ST.requireStructureTerms({ structureId: 's1' })).code).toBe('STRUCTURE_TERMS_NOT_ACCEPTED');
  });
  it('fail closed: a database error refuses (503 STRUCTURE_TERMS_UNVERIFIABLE), never opens', async () => {
    inForce(V12); state.failConsent = true; state.consents = [V12];
    expect(await ST.requireStructureTerms({ structureId: 's1' })).toMatchObject({ ok: false, status: 503, code: 'STRUCTURE_TERMS_UNVERIFIABLE' });
  });
  it('an unknown or other-document reference is never an acceptance', () => {
    expect(ST.acceptedVersionOf('cgu-professionnel@v12-2026-12-03')).toBeNull();
    expect(ST.acceptedVersionOf('conditions-structures@v99-2099-01-01')).toBeNull();
    expect(ST.acceptedVersionOf(V12)).toBe('v12-2026-12-03');
  });
});

describe('pro/structure-terms: the re-acceptance', () => {
  const accept = (body = { action: 'accept', version: 'v12-2026-12-03' }, user = { mfa: true }) => call(termsRoute, body, 'POST', {}, user);
  it('GET: any member reads the status (no read while nothing new is in force)', async () => {
    auth.ctx.role = 'pro';
    let res = await call(termsRoute, undefined, 'GET', {}, { mfa: false });
    expect(res.body).toMatchObject({ required: null, satisfied: true, canAccept: false, path: '/conditions-structures' });
    inForce(V12); state.consents = [V9];
    res = await call(termsRoute, undefined, 'GET', {}, { mfa: false });
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ required: 'v12-2026-12-03', accepted: 'v9-2026-11-23', satisfied: false, canAccept: false, mfa: false });
  });
  it('an administrator with the second factor accepts the version in force: ConsentLog (CONTRACT_ACCEPTANCE, conditions-structures only) + ProAuditLog', async () => {
    inForce(V12); state.consents = [V9];
    const res = await accept();
    expect(res.statusCode).toBe(201);
    expect(res.body).toMatchObject({ required: 'v12-2026-12-03', accepted: 'v12-2026-12-03', satisfied: true, alreadyAccepted: false });
    expect(state.inserted).toEqual([expect.objectContaining({ subject_type: 'PRO_USER', subject_id: 'u1', purpose: 'TERMS_ACCEPTANCE_CONDITIONS_STRUCTURES', decision: true,
      policy_version: V12, collection_channel: 'structure-reaccept', proof_level: 'CONTRACT_ACCEPTANCE' })]);
    expect(state.audits).toEqual(['STRUCTURE_TERMS_ACCEPTED']);
    expect(fakeDb.transaction).toHaveBeenCalledTimes(1);
  });
  it('refusals: a member (403), no second factor (403 PRO_MFA_REQUIRED), nothing in force (409), another version (409), an inactive administrator (403)', async () => {
    inForce(V12);
    auth.ctx.role = 'pro';
    expect((await accept()).body.code).toBe('STRUCTURE_ADMIN_ONLY');
    auth.ctx.role = 'structure_admin';
    expect((await accept(undefined, { mfa: false })).body.code).toBe('PRO_MFA_REQUIRED');
    expect((await accept({ action: 'accept', version: 'v11-2026-12-02' })).body).toMatchObject({ code: 'STRUCTURE_TERMS_VERSION_MISMATCH', required: 'v12-2026-12-03' });
    state.admin = [];
    expect((await accept()).statusCode).toBe(403);
    vi.unstubAllEnvs(); state.admin = [{ role: 'STRUCTURE_ADMIN' }];
    expect((await accept()).body.code).toBe('STRUCTURE_TERMS_NOTHING_TO_ACCEPT');
    expect(state.inserted).toEqual([]); expect(state.audits).toEqual([]);
    expect((await call(termsRoute, { action: 'other' })).statusCode).toBe(400);
  });
  it('already accepted → 200, nothing recorded twice; a database failure → 503, nothing claimed', async () => {
    inForce(V12); state.consents = [V12];
    expect((await accept()).body).toMatchObject({ alreadyAccepted: true, satisfied: true });
    expect(state.inserted).toEqual([]);
    state.failConsent = true;
    const res = await accept();
    expect(res.statusCode).toBe(503);
    expect(state.inserted).toEqual([]);
  });
});

describe('the gated write paths', () => {
  /** @param {any} route @param {any[]} gated @param {any[]} free @param {Record<string, string>} [read] */
  async function check(route, gated, free, read = { view: 'list' }) {
    // nothing newer in force → everything works as before
    for (const b of gated) expect((await call(route, b)).statusCode, `free ${JSON.stringify(b)}`).toBeLessThan(400);
    inForce(V12); state.consents = [V9];
    for (const b of gated) {
      const res = await call(route, b);
      expect(res.statusCode, JSON.stringify(b)).toBe(403);
      expect(res.body, JSON.stringify(b)).toMatchObject({ code: 'STRUCTURE_TERMS_NOT_ACCEPTED' });
      expect(res.body.message).toMatch(/administrateur·rice/);
    }
    for (const b of free) expect((await call(route, b)).statusCode, `still allowed ${JSON.stringify(b)}`).toBeLessThan(400);
    expect((await call(route, undefined, 'GET', read)).statusCode).toBeLessThan(400);
    state.consents = [V9, V12];
    for (const b of gated) expect((await call(route, b)).statusCode, `accepted ${JSON.stringify(b)}`).toBeLessThan(400);
    state.failConsent = true;
    for (const b of gated) expect((await call(route, b)).statusCode, `db error ${JSON.stringify(b)}`).toBe(503);
  }
  it('pro/reception: counting (count, link) is gated; correcting a count down is not', async () => {
    await check(receptionRoute, [{ action: 'count', channel: 'WALK_IN', purpose: 'INFO' }, { action: 'link', code: 'ABCD1234' }], [{ action: 'correct', reason: 'x' }]);
    inForce(V12); state.consents = [V9]; state.failConsent = false; reception.recordAnonymous.mockClear();
    await call(receptionRoute, { action: 'count' });
    expect(reception.recordAnonymous).not.toHaveBeenCalled();
  });
  it('pro/collective: create, update, submit are gated; delete, cancel, attendance, the waiting list are not', async () => {
    await check(collectiveRoute, [{ action: 'create' }, { action: 'update', id: 'i1' }, { action: 'submit', id: 'i1' }],
      [{ action: 'delete', id: 'i1' }, { action: 'cancel', id: 'i1', note: 'n' }, { action: 'attendance', id: 'i1' }, { action: 'settle_waitlist', id: 'i1' }]);
  });
  it('pro/org: templates, units, memberships, functions and pools are gated; ending a membership and revoking a member are not', async () => {
    await check(orgRoute, ['template.apply', 'unit', 'membership', 'functions', 'functions.confirm', 'pool'].map((op) => ({ op })),
      [{ op: 'membership.end', membershipId: 'm1' }, { op: 'member.revoke', proUserId: 'u2' }], { view: 'overview' });
    expect((await call(orgRoute, undefined, 'GET', { view: 'overview' })).statusCode).toBe(200);
  });
  it('pro/rdv/settings: opting into the v2 allocation is gated; other settings are not', async () => {
    const put = (/** @type {any} */ body) => call(settingsRoute, body, 'PUT');
    expect((await put({ allocation: { engine: 'V2' } })).statusCode).toBe(200);
    inForce(V12); state.consents = [V9];
    const res = await put({ allocation: { engine: 'V2' } });
    expect(res.statusCode).toBe(403);
    expect(res.body.code).toBe('STRUCTURE_TERMS_NOT_ACCEPTED');
    expect((await put({ confirmation: 'APPROVAL' })).statusCode).toBe(200);
    state.consents = [V12];
    expect((await put({ allocation: { engine: 'V2' } })).statusCode).toBe(200);
  });
});

describe('pro/me carries the status for the console banner', () => {
  it('null-free status; unknown (null) on a read error, never a failed /me', async () => {
    Object.assign(fakeDb.query, { ProUser: { findFirst: async () => ({ id: 'u1', email: 'a@example.test', role: 'STRUCTURE_ADMIN', status: 'active', structureId: 's1', structure: { id: 's1' } }) } });
    let res = await call(meRoute, undefined, 'GET');
    expect(res.body.structureTerms).toMatchObject({ required: null, satisfied: true, canAccept: true, mfa: true });
    inForce(V12); state.consents = [V9];
    res = await call(meRoute, undefined, 'GET');
    expect(res.body.structureTerms).toMatchObject({ required: 'v12-2026-12-03', accepted: 'v9-2026-11-23', satisfied: false });
    state.failConsent = true;
    res = await call(meRoute, undefined, 'GET');
    expect(res.statusCode).toBe(200);
    expect(res.body.structureTerms).toBeNull();
  });
});
