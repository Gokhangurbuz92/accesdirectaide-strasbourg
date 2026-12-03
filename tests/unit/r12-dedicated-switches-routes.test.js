/**
 * R12 AIPD review (03/12/2026) — the three dedicated switches at the routes (services: tests/unit/r12-dedicated-switches.test.js):
 *   pro/selections  link_case / share (context C) need pro.selections_protected AND pro.case_management, refused 503 before the service and any database access;
 *   pro/pilotage    format=abs needs pro.outcome_measurement_export: refused 503 before the export budget, the export, the freeze and the journal; the
 *                   internal views stay served with pro.outcome_measurement alone;
 *   pro/legal-basis a declaration (acceptance of conditions-structures v12 / annex 2E v2) is refused 503 TERMS_NOT_IN_FORCE, not journalised, while no
 *                   legal-basis-dependent capability is open; GET keeps working.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fakeDb = vi.hoisted(() => ({ execute: vi.fn(async () => ({ rows: [{ ok: 1 }] })) }));
vi.mock('../../src/db/index.js', () => ({ db: fakeDb }));
const audit = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../api/_utils/auth.js', () => ({ requireProStructureContext: () => ({ userId: 'u1', structureId: 's1', role: 'structure_admin' }), logProAudit: audit }));
vi.mock('../../api/_utils/with-pro-rdv-handler.js', () => ({ withProRdvHandler: (/** @type {string} */ _n, /** @type {any} */ h) => h }));
vi.mock('../../api/_utils/site-origin.js', () => ({ getCanonicalOrigin: () => 'https://example.test' }));
const rl = vi.hoisted(() => ({ checkRateLimit: vi.fn(async () => ({ allowed: true })), getRateLimitStatus: vi.fn(() => 429) }));
vi.mock('../../api/_utils/rateLimit.js', () => rl);
const metrics = vi.hoisted(() => ({
  exportAbs: vi.fn(async () => ({ ok: true, status: 200, csv: 'x', period: { label: '2026-T3' } })),
  caseload: vi.fn(async () => ({ ok: true, rows: [] })), structurePilotage: vi.fn(async () => ({ ok: true, rows: [] })),
}));
vi.mock('../../api/_services/outcome-metrics.js', () => metrics);
const sel = vi.hoisted(() => ({ linkCase: vi.fn(async () => ({ ok: true, status: 200 })), shareToCase: vi.fn(async () => ({ ok: true, status: 200 })) }));
vi.mock('../../api/_services/orientation-basket.js', () => ({
  ...sel, addItem: vi.fn(), createBasket: vi.fn(), getBasket: vi.fn(), removeItem: vi.fn(), searchCatalogue: vi.fn(), updateBasket: vi.fn(), updateItem: vi.fn(),
  confirmNeed: vi.fn(), deleteBasket: vi.fn(async () => ({ ok: true, status: 200, deleted: true })), listBaskets: vi.fn(async () => ({ ok: true, status: 200, baskets: [] })),
}));
const lb = vi.hoisted(() => ({ requireLegalBasis: vi.fn(async () => ({ ok: true, declaration: { art9Condition: 'h' } })) }));
vi.mock('../../api/_services/legal-basis.js', async (orig) => ({ ...(await orig()), requireLegalBasis: lb.requireLegalBasis }));

const selections = (await import('../../api/_handlers/pro/orientation-baskets.js')).default;
const pilotage = (await import('../../api/_handlers/pro/pilotage.js')).default;
const declare = (await import('../../api/_handlers/pro/legal-basis.js')).default;
const { LEGAL_BASIS_TEXT_VERSION, STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION: CV, ANNEX_2E_VERSION: AV } = await import('../../src/config/legalBasis.js');

const TOKEN = `HDS1:lab-synthetic:R12-SWITCHES-NOT-A-CERT:2099-12-31:${'0'.repeat(64)}`;
const open = (/** @type {string[]} */ ...names) => { vi.stubEnv('ADA_CAPABILITY_ENFORCEMENT', '1'); vi.stubEnv('ADA_HDS_CERTIFIED_HOSTING', TOKEN); vi.stubEnv('ADA_CAPABILITIES_OPEN', names.join(',')); };
const mkRes = () => ({ statusCode: 200, headers: /** @type {Record<string, string>} */ ({}), body: /** @type {any} */ (undefined), headersSent: false,
  setHeader(/** @type {string} */ k, /** @type {string} */ v) { this.headers[k] = v; }, status(/** @type {number} */ c) { this.statusCode = c; return this; },
  json(/** @type {any} */ b) { this.body = b; this.headersSent = true; return this; }, send(/** @type {any} */ b) { this.body = b; return this; } });
const call = async (/** @type {any} */ h, /** @type {any} */ body, method = 'POST', query = {}) => { const res = mkRes(); await h({ method, url: '/api/pro/x', headers: {}, query, body }, res); return res; };

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { vi.unstubAllEnvs(); });

describe('pro/selections: link_case and share (context C)', () => {
  it.each([
    [['pro.orientation_selections', 'pro.case_management'], 'pro.selections_protected'],
    [['pro.orientation_selections', 'pro.selections_protected'], 'pro.case_management'],
  ])('%j → 503 CAPABILITY_NOT_OPEN (%s) before the service and any database access', async (names, cap) => {
    open(...names);
    for (const body of [{ action: 'link_case', id: 'b1', caseId: 'c1' }, { action: 'share', id: 'b1' }]) {
      const res = await call(selections, body);
      expect(res.statusCode, body.action).toBe(503);
      expect(res.body, body.action).toMatchObject({ code: 'CAPABILITY_NOT_OPEN', capability: cap });
    }
    expect(sel.linkCase).not.toHaveBeenCalled(); expect(sel.shareToCase).not.toHaveBeenCalled(); expect(fakeDb.execute).not.toHaveBeenCalled();
  });
  it('both open → the service decides; unlinking and deleting never need them', async () => {
    open('pro.orientation_selections', 'pro.case_management', 'pro.selections_protected');
    expect((await call(selections, { action: 'link_case', id: 'b1', caseId: 'c1' })).statusCode).toBe(200);
    expect(sel.linkCase).toHaveBeenCalled();
    vi.unstubAllEnvs(); open('pro.orientation_selections');
    expect((await call(selections, { action: 'link_case', id: 'b1', caseId: null })).statusCode).toBe(200);
    expect((await call(selections, { action: 'delete', id: 'b1' })).statusCode).toBe(200);
  });
});

describe('pro/pilotage: format=abs', () => {
  it('pro.outcome_measurement alone → the views are served, the export is refused before the budget, the export and the journal', async () => {
    open('pro.outcome_measurement');
    expect((await call(pilotage, undefined, 'GET', { view: 'structure' })).statusCode).toBe(200);
    const res = await call(pilotage, undefined, 'GET', { format: 'abs' });
    expect(res.statusCode).toBe(503);
    expect(res.body).toMatchObject({ code: 'CAPABILITY_NOT_OPEN', capability: 'pro.outcome_measurement_export' });
    expect(metrics.exportAbs).not.toHaveBeenCalled(); expect(rl.checkRateLimit).not.toHaveBeenCalled();
  });
  it('the export switch alone opens nothing (the route needs pro.outcome_measurement)', async () => {
    open('pro.outcome_measurement_export');
    expect((await call(pilotage, undefined, 'GET', { format: 'abs' })).body).toMatchObject({ code: 'CAPABILITY_NOT_OPEN', capability: 'pro.outcome_measurement' });
    expect(metrics.exportAbs).not.toHaveBeenCalled();
  });
  it('both open → the export runs', async () => {
    open('pro.outcome_measurement', 'pro.outcome_measurement_export');
    expect((await call(pilotage, undefined, 'GET', { format: 'abs' })).statusCode).toBe(200);
    expect(metrics.exportAbs).toHaveBeenCalledTimes(1);
  });
});

describe('pro/legal-basis: no acceptance of terms not in force', () => {
  const body = { capability: 'pro.outcome_measurement', legalBasis: 'e', confirmTextVersion: LEGAL_BASIS_TEXT_VERSION, conditionsVersion: CV, annexVersion: AV };
  it('Production with only structure administration → POST 503 TERMS_NOT_IN_FORCE, nothing written or journalised; GET answers', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    const res = await call(declare, body);
    expect(res.statusCode).toBe(503);
    expect(res.body).toMatchObject({ error: 'TERMS_NOT_IN_FORCE' });
    expect(fakeDb.execute).not.toHaveBeenCalled(); expect(audit).not.toHaveBeenCalled();
    const get = await call(declare, undefined, 'GET');
    expect(get.statusCode).toBe(200);
    expect(get.body).toMatchObject({ termsInForce: false });
  });
});
