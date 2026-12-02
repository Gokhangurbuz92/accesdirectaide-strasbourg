/**
 * 02/12/2026 — defence in depth for « Sélections d'orientation » (pro.orientation_selections). Linking a selection to a followed case and sharing it
 * into that case read the case (ProCase, SharedDossierGrant) and write a note the PERSON sees (pro-cases.addNote): that is case work, which belongs to
 * pro.case_management. Opening the selections alone must not open those two actions: while case management is closed they are refused (503) before
 * any database access; the rest of the selections (catalogue search, own lists, unlinking) keeps working.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const svc = vi.hoisted(() => ({
  linkCase: vi.fn(async () => ({ ok: true, status: 200, linked: true })), shareToCase: vi.fn(async () => ({ ok: true, status: 200, shared: true })),
  listBaskets: vi.fn(async () => ({ ok: true, status: 200, baskets: [] })),
}));
const dbExecute = vi.hoisted(() => vi.fn(async () => ({ rows: [{ nom: 'Structure test' }] })));
vi.mock('../../api/_services/orientation-basket.js', () => ({
  addItem: vi.fn(), createBasket: vi.fn(), getBasket: vi.fn(), removeItem: vi.fn(), searchCatalogue: vi.fn(), updateBasket: vi.fn(), updateItem: vi.fn(),
  linkCase: svc.linkCase, shareToCase: svc.shareToCase, listBaskets: svc.listBaskets,
}));
vi.mock('../../src/db/index.js', () => ({ db: { execute: dbExecute } }));
vi.mock('../../api/_utils/auth.js', () => ({ requireProStructureContext: () => ({ userId: 'u1', structureId: 's1', role: 'admin' }) }));
vi.mock('../../api/_utils/with-pro-rdv-handler.js', () => ({ withProRdvHandler: (_n, h) => h }));
vi.mock('../../api/_utils/site-origin.js', () => ({ getCanonicalOrigin: () => 'https://example.test' }));

const { default: handler } = await import('../../api/_handlers/pro/orientation-baskets.js');
const mkRes = () => ({ statusCode: 200, headers: {}, body: undefined, headersSent: false,
  setHeader(k, v) { this.headers[k] = v; }, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; this.headersSent = true; return this; } });
const call = async (body, method = 'POST') => { const res = mkRes(); await handler({ method, url: '/api/pro/selections', headers: {}, query: {}, body }, res); return res; };

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { vi.unstubAllEnvs(); });

describe('selections open, case management closed (production)', () => {
  beforeEach(() => { vi.stubEnv('VERCEL_ENV', 'production'); vi.stubEnv('ADA_CAPABILITIES_OPEN', 'pro.orientation_selections'); });

  it('link_case to a case is refused before any case lookup', async () => {
    const res = await call({ action: 'link_case', id: 'b1', caseId: 'c1' });
    expect(res.statusCode).toBe(503);
    expect(res.body).toMatchObject({ code: 'CAPABILITY_NOT_OPEN', capability: 'pro.case_management' });
    expect(svc.linkCase).not.toHaveBeenCalled();
  });
  it('share into a case is refused before any database access', async () => {
    const res = await call({ action: 'share', id: 'b1' });
    expect(res.statusCode).toBe(503);
    expect(res.body).toMatchObject({ code: 'CAPABILITY_NOT_OPEN', capability: 'pro.case_management' });
    expect(svc.shareToCase).not.toHaveBeenCalled();
    expect(dbExecute).not.toHaveBeenCalled();
  });
  it('unlinking (caseId null) and the selections themselves keep working', async () => {
    expect((await call({ action: 'link_case', id: 'b1', caseId: null })).statusCode).toBe(200);
    expect(svc.linkCase).toHaveBeenCalledWith('b1', expect.anything(), null);
    expect((await call(undefined, 'GET')).statusCode).toBe(200);
  });
});

describe('LAB (no production switch): both actions reach the service', () => {
  it('link_case and share are handled', async () => {
    expect((await call({ action: 'link_case', id: 'b1', caseId: 'c1' })).statusCode).toBe(200);
    expect((await call({ action: 'share', id: 'b1' })).statusCode).toBe(200);
    expect(svc.linkCase).toHaveBeenCalled(); expect(svc.shareToCase).toHaveBeenCalled();
  });
});
