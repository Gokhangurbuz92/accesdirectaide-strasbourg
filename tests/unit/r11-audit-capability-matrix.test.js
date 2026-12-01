/**
 * R11 security audit (AUD-102) — table-driven: EVERY routed path whose capability list contains an out-of-AIPD capability (routes.js × ROUTE_CAPABILITIES,
 * computed, not hand-listed) is refused 503 CAPABILITY_NOT_OPEN in Production and Preview for every role and every method, before its handler runs (the
 * database is a proxy that fails the test if touched). The R11 routes are named explicitly so that a later edit of the map cannot silently drop one, and
 * the R11 capabilities that are checked inside services (not at the router) are closed in Production by default.
 * Synthetic data only.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const touched = vi.hoisted(() => ({ n: 0 }));
vi.mock('../../src/db/index.js', () => ({ db: new Proxy({}, { get() { touched.n += 1; throw new Error('database touched'); } }) }));

const { CAPABILITIES, ROUTE_CAPABILITIES, CAPABILITY_NOT_OPEN, capabilitiesOfRoute, capabilityOpen } = await import('../../api/_utils/capabilities.js');
const { routes } = await import('../../api/routes.js');

const OUT = new Set(Object.entries(CAPABILITIES).filter(([, c]) => c.aipd === 'out').map(([n]) => n));
const R11_CAPS = ['rdv.allocation_v2', 'pro.workspace_v2', 'support.tickets', 'citizen.action_plan', 'pro.outcome_measurement', 'citizen.relations', 'pro.reception',
  'pro.collective_actions', 'pro.resource_centre'];
// the R11 routes and the out-of-AIPD capability each one must carry at the router
const R11_ROUTES = {
  'pro/rdv/allocation': 'rdv.allocation_v2', 'rdv/waitlist': 'rdv.allocation_v2', 'pro/workspace': 'pro.workspace_v2', 'pro/org': 'pro.workspace_v2',
  'pro/pilotage': 'pro.outcome_measurement', 'pro/casework': 'pro.case_management', 'pro/case-documents': 'pro.case_management',
  'citizen/accompaniments': 'pro.case_management', 'citizen/case-documents': 'pro.case_management', 'pro/case-review': 'pro.case_management',
  'citizen/relations': 'citizen.relations', 'pro/relations': 'citizen.relations', 'pro/reception': 'pro.reception', 'citizen/reception-code': 'pro.reception',
  'pro/collective': 'pro.collective_actions', 'pro/resources': 'pro.resource_centre',
};

const routeFor = (/** @type {string} */ p) => routes.find((x) => (x.match === 'exact' ? x.path === p : p === x.path.replace(/\/$/, '') || p.startsWith(x.path.endsWith('/') ? x.path : `${x.path}/`)));
/** every map key that names an out-of-AIPD capability AND is served by a route (the visio / attachments keys stand for id-bearing paths) */
const SAMPLE = { 'rdv/appointments/visio': 'rdv/appointments/a1/visio', 'messages/attachments': 'messages/conversations/c1/attachments/a1', 'pro/messages/attachments': 'pro/messages/conversations/c1/attachments/a1' };
const MATRIX = Object.entries(ROUTE_CAPABILITIES).filter(([, cs]) => cs.some((c) => OUT.has(c))).map(([k]) => SAMPLE[k] || k).filter((p) => routeFor(p));

const mkRes = () => ({ statusCode: 200, headers: /** @type {Record<string, string>} */ ({}), body: /** @type {any} */ (undefined), headersSent: false,
  status(/** @type {number} */ c) { this.statusCode = c; return this; }, json(/** @type {any} */ d) { this.body = d; this.headersSent = true; return this; },
  setHeader(/** @type {string} */ k, /** @type {string} */ v) { this.headers[k] = v; return this; }, end() { this.headersSent = true; return this; }, on() { return this; } });

let HEADERS = /** @type {Record<string, Record<string, string>>} */ ({});
beforeAll(async () => {
  vi.stubEnv('JWT_SECRET', 'j'.repeat(40)); vi.stubEnv('AUTH_SECRET', 's'.repeat(40));
  const userAuth = await import('../../api/_utils/user-auth.js');
  const auth = await import('../../api/_utils/auth.js');
  HEADERS = {
    anonymous: {},
    citizen: { cookie: `ada_user_session=${userAuth.signUserSessionToken({ userId: 'citizen-aud', email: 'aud.citizen@example.test' })}` },
    'structure admin': { authorization: `Bearer ${auth.signProToken({ id: 'pro-aud', email: 'aud.pro@example.test', structureId: 'structure-aud', role: 'STRUCTURE_ADMIN' }, { mfa: true })}` },
    administrator: { cookie: `ada_admin_session=${auth.signAdminSessionToken({ role: 'ADMIN', email: 'aud.admin@example.test', mfa_verified: true })}` },
  };
  vi.unstubAllEnvs();
});
afterEach(() => { vi.unstubAllEnvs(); });

async function call(/** @type {string} */ method, /** @type {string} */ p, /** @type {Record<string, string>} */ headers, /** @type {Record<string, string>} */ env) {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  vi.stubEnv('JWT_SECRET', 'j'.repeat(40)); vi.stubEnv('AUTH_SECRET', 's'.repeat(40));
  const before = touched.n; const res = mkRes();
  const mod = await /** @type {any} */ (routeFor(p)).handler();
  try { await mod.default({ method, url: `/api/${p}`, query: {}, body: { action: 'x', id: 'x' }, headers: { host: 'localhost', ...headers }, socket: { remoteAddress: '203.0.113.46' } }, res); } catch (e) { res.body = { threw: String(/** @type {Error} */ (e).message) }; }
  vi.unstubAllEnvs();
  return { status: res.statusCode, body: res.body, dbTouched: touched.n > before };
}

describe('R11 audit: routes.js × capabilities, fail-closed in Production', () => {
  it('every R11 route is routed and carries its out-of-AIPD capability at the router', () => {
    for (const [p, cap] of Object.entries(R11_ROUTES)) {
      expect(routeFor(p), p).toBeTruthy();
      expect(capabilitiesOfRoute(p), p).toContain(cap);
      expect(MATRIX, p).toContain(p);
    }
  });
  it('the R11 capabilities are out of the AIPD, not HDS-free by accident, and closed in Production / Preview by default', () => {
    for (const c of R11_CAPS) {
      expect(CAPABILITIES[c]?.aipd, c).toBe('out');
      for (const env of [{ VERCEL_ENV: 'production' }, { VERCEL_ENV: 'preview' }, { VERCEL_ENV: 'production', ADA_CAPABILITIES_OPEN: 'pro.case_management' }]) expect(capabilityOpen(c, env), `${c} ${JSON.stringify(env)}`).toBe(false);
    }
    // HDS: listing pro.case_management without a valid attestation does not open the case routes
    expect(capabilityOpen('pro.case_management', { VERCEL_ENV: 'production', ADA_CAPABILITIES_OPEN: 'pro.case_management' })).toBe(false);
  });
  it.each(['production', 'preview'])('%s: every out-of-AIPD route × method × role → 503 CAPABILITY_NOT_OPEN, no data, database untouched', async (venv) => {
    expect(MATRIX.length).toBeGreaterThan(40);
    for (const p of MATRIX) for (const m of ['GET', 'POST', 'PATCH', 'DELETE']) for (const [role, h] of Object.entries(HEADERS)) {
      const r = await call(m, p, h, { VERCEL_ENV: venv });
      expect(r.status, `${venv} ${role} ${m} ${p}`).toBe(503);
      expect(r.body?.code, `${venv} ${role} ${m} ${p}`).toBe(CAPABILITY_NOT_OPEN);
      expect(Object.keys(r.body).sort(), p).toEqual(['capability', 'code', 'error', 'message']);
      expect(r.dbTouched, `${venv} ${role} ${m} ${p}: database touched`).toBe(false);
    }
  }, 120000);
});
