/**
 * R12 anonymisation validation, attack 6 (repeated exports) and 3c (units vs structure) at the route (api/_handlers/pro/pilotage.js): the ABS export is
 * charged to the export budget PRO_EXPORT (20 per 10 minutes, per user) BEFORE anything is computed or journalised; an exhausted budget refuses with no
 * export; no query parameter can ask for a unit, a case, a member or another period grain (FIELD_NOT_ALLOWED). See
 * tests/unit/r12-pilotage-anonymisation-attacks.test.js for the statistical attacks.
 */
import fs from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const st = vi.hoisted(() => ({ allowed: true, order: /** @type {string[]} */ ([]) }));
vi.mock('../../src/db/index.js', () => ({ db: {} }));
vi.mock('../../api/_utils/auth.js', () => ({ requireProStructureContext: () => ({ userId: 'u1', structureId: 's1', role: 'structure_admin' }) }));
vi.mock('../../api/_utils/with-pro-rdv-handler.js', () => ({ withProRdvHandler: (/** @type {string} */ _n, /** @type {any} */ h) => h }));
vi.mock('../../api/_services/legal-basis.js', () => ({ requireLegalBasis: async () => ({ ok: true }) }));
const rl = vi.hoisted(() => ({ checkRateLimit: vi.fn(async (/** @type {string} */ scope, /** @type {string} */ key) => { st.order.push(`limit:${scope}:${key}`); return st.allowed ? { allowed: true } : { allowed: false, error: { error: 'Too Many Requests' } }; }),
  getRateLimitStatus: vi.fn(() => 429) }));
vi.mock('../../api/_utils/rateLimit.js', () => rl);
const metrics = vi.hoisted(() => ({
  exportAbs: vi.fn(async () => { st.order.push('export'); return { ok: true, status: 200, csv: 'x', period: { label: '2026-T3' } }; }),
  caseload: vi.fn(async () => ({ ok: true, rows: [] })), structurePilotage: vi.fn(async () => ({ ok: true, rows: [] })),
}));
vi.mock('../../api/_services/outcome-metrics.js', () => metrics);

const pilotage = (await import('../../api/_handlers/pro/pilotage.js')).default;
const mkRes = () => ({ statusCode: 200, headers: /** @type {Record<string, string>} */ ({}), body: /** @type {any} */ (undefined),
  setHeader(/** @type {string} */ k, /** @type {string} */ v) { this.headers[k] = v; }, status(/** @type {number} */ c) { this.statusCode = c; return this; },
  json(/** @type {any} */ b) { this.body = b; return this; }, send(/** @type {any} */ b) { this.body = b; return this; } });
const get = async (/** @type {Record<string, string>} */ query) => { const res = mkRes(); await pilotage({ method: 'GET', url: '/api/pro/pilotage', headers: {}, query }, res); return res; };

beforeEach(() => { vi.clearAllMocks(); st.allowed = true; st.order = []; });

describe('attack 6 — repeated exports are budgeted per user before anything is computed', () => {
  it('the export is charged to PRO_EXPORT for this user first; the views are not', async () => {
    const res = await get({ format: 'abs', period: 'quarter' });
    expect(res.statusCode).toBe(200);
    expect(st.order).toEqual(['limit:PRO_EXPORT:pro:u1', 'export']);
    await get({ view: 'structure', period: 'quarter' });
    expect(rl.checkRateLimit).toHaveBeenCalledTimes(1);
  });
  it('an exhausted budget refuses with 429 PRO_RATE_LIMITED and nothing is exported or journalised', async () => {
    st.allowed = false;
    const res = await get({ format: 'abs' });
    expect(res.statusCode).toBe(429);
    expect(res.body).toMatchObject({ code: 'PRO_RATE_LIMITED', scope: 'PRO_EXPORT' });
    expect(metrics.exportAbs).not.toHaveBeenCalled();
  });
  it('the budget is 20 exports per 10 minutes (api/_utils/rateLimit.js CONFIG, not exported: read from the source)', () => {
    expect(fs.readFileSync('api/_utils/rateLimit.js', 'utf8')).toMatch(/^\s*PRO_EXPORT: \{ limit: 20, window: 600 \},/m);
  });
});

describe('attack 3c — no export of a unit, a member, a case or another grain can be asked for', () => {
  it('any other query parameter is refused before the budget and the export (FIELD_NOT_ALLOWED)', async () => {
    for (const extra of ['unit', 'unitId', 'scope', 'memberId', 'caseId', 'from', 'to', 'structureId']) {
      const res = await get({ format: 'abs', [extra]: 'x' });
      expect(res.statusCode, extra).toBe(400);
      expect(res.body).toMatchObject({ error: 'FIELD_NOT_ALLOWED', fields: [extra] });
    }
    expect(metrics.exportAbs).not.toHaveBeenCalled(); expect(rl.checkRateLimit).not.toHaveBeenCalled();
  });
});
