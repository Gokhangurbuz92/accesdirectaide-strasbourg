/**
 * R12 (owner decision 02/12/2026, D-2026-12-02-01 §1 and §2 Decision 1 / 2 C) — the legal basis is determined PER ORGANISATION and recorded before real
 * use; never blanket, never approved by ADA. On a recording fake database (each statement rendered by drizzle's PgDialect):
 *   - the gate (api/_services/legal-basis.js): no declaration → 403 LEGAL_BASIS_NOT_RECORDED (also when the table does not exist: fail closed); a
 *     PROTECTED selection without the art. 9(2) condition → 403 LEGAL_BASIS_ART9_NOT_RECORDED;
 *   - the declaration: structure administrators only; art. 6(1) e / c / f / b; f needs the LIA reference; an art. 9 condition needs its reference; the
 *     declaration text version must be confirmed; references are document references, never contact data; nothing is written before validation;
 *   - Pilotage and Sélections handlers refuse real use (no service call) until it exists; Sélections in PROTECTED mode also need art. 9 (delete stays);
 *   - the declaration route is journalised (AuditLog LEGAL_BASIS_DECLARED: codes, never the references) and gated on pro.structure_admin only.
 * Real-database behaviour: tests/integration/r12-legal-basis-db.test.js.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';

const st = vi.hoisted(() => ({ decl: /** @type {any} */ (null), mode: /** @type {string | null} */ (null), throwOnBasis: false, calls: /** @type {Array<{ text: string, params: unknown[] }>} */ ([]) }));
const dialect = new PgDialect();
const fakeDb = vi.hoisted(() => ({ execute: /** @type {any} */ (null) }));
vi.mock('../../src/db/index.js', () => ({ db: fakeDb }));
const audit = vi.hoisted(() => vi.fn(async () => {}));
const ctxRef = vi.hoisted(() => ({ ctx: { userId: 'u1', structureId: 's1', role: 'structure_admin' } }));
vi.mock('../../api/_utils/auth.js', () => ({ requireProStructureContext: () => ctxRef.ctx, logProAudit: audit }));
vi.mock('../../api/_utils/with-pro-rdv-handler.js', () => ({ withProRdvHandler: (/** @type {string} */ _n, /** @type {any} */ h) => h }));
vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: async () => ({ allowed: true }), getRateLimitStatus: () => 429 }));
vi.mock('../../api/_utils/site-origin.js', () => ({ getCanonicalOrigin: () => 'https://example.test' }));
const metrics = vi.hoisted(() => ({ caseload: vi.fn(async () => ({ ok: true, rows: [] })), structurePilotage: vi.fn(async () => ({ ok: true, rows: [] })), exportAbs: vi.fn(async () => ({ ok: false, status: 400, code: 'X' })) }));
vi.mock('../../api/_services/outcome-metrics.js', () => metrics);
const sel = vi.hoisted(() => ({
  listBaskets: vi.fn(async () => ({ ok: true, status: 200, baskets: [{ id: 'p', mode: 'PROTECTED', label: 'Mme D., MDPH' }, { id: 'i', mode: 'INDIVIDUAL', label: 'Logement' }] })),
  getBasket: vi.fn(async () => ({ ok: true, status: 200, basket: {} })), createBasket: vi.fn(async () => ({ ok: true, status: 201, basket: {} })),
  deleteBasket: vi.fn(async () => ({ ok: true, status: 200, deleted: true })), addItem: vi.fn(async () => ({ ok: true, status: 200, basket: {} })),
  searchCatalogue: vi.fn(async () => ({ ok: true, status: 200, results: [] })),
}));
vi.mock('../../api/_services/orientation-basket.js', () => ({ ...sel, confirmNeed: vi.fn(), linkCase: vi.fn(), removeItem: vi.fn(), shareToCase: vi.fn(), updateBasket: vi.fn(), updateItem: vi.fn() }));

const LB = await import('../../api/_services/legal-basis.js');
const { LEGAL_DRAFTS_STRUCTURES_V13 } = await import('../../src/config/legal-drafts.js');
const { LEGAL_BASIS_TEXT_VERSION, DECLARABLE_CAPABILITIES, STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION: CV, ANNEX_2E_VERSION: AV } = await import('../../src/config/legalBasis.js');
const pilotage = (await import('../../api/_handlers/pro/pilotage.js')).default;
const selections = (await import('../../api/_handlers/pro/orientation-baskets.js')).default;
const declare = (await import('../../api/_handlers/pro/legal-basis.js')).default;
const { ROUTE_CAPABILITIES } = await import('../../api/_utils/capabilities.js');
const { routes } = await import('../../api/routes.js');

const DECL = (over = {}) => ({ id: 'd1', structureId: 's1', capability: 'pro.orientation_selections', legalBasis: 'e', liaReference: null, art9Condition: null, art9Reference: null,
  declaredByProUserId: 'u0', declaredAt: '2026-12-02T10:00:00.000Z', textVersion: LEGAL_BASIS_TEXT_VERSION,
  conditionsVersion: CV, annexVersion: AV, acceptedByProUserId: 'u0', acceptedAt: '2026-12-03T10:00:00.000Z', ...over });
const mkRes = () => ({ statusCode: 200, headers: /** @type {Record<string, string>} */ ({}), body: /** @type {any} */ (undefined), headersSent: false,
  setHeader(/** @type {string} */ k, /** @type {string} */ v) { this.headers[k] = v; }, status(/** @type {number} */ c) { this.statusCode = c; return this; },
  json(/** @type {any} */ b) { this.body = b; this.headersSent = true; return this; }, send(/** @type {any} */ b) { this.body = b; return this; } });
const call = async (/** @type {any} */ h, /** @type {any} */ body, method = 'POST', query = {}) => { const res = mkRes(); await h({ method, url: '/api/pro/x', headers: {}, query, body }, res); return res; };
const ADMIN = { userId: 'u1', structureId: 's1', role: 'structure_admin' };
const MEMBER = { userId: 'u2', structureId: 's1', role: 'pro' };
const valid = (over = {}) => ({ capability: 'pro.orientation_selections', legalBasis: 'e', confirmTextVersion: LEGAL_BASIS_TEXT_VERSION, conditionsVersion: CV, annexVersion: AV, ...over });

afterEach(() => { vi.unstubAllEnvs(); });
beforeEach(() => {
  // RC-05: the terms a declaration accepts are in force only with the approved legal set putting conditions-structures v12 in force (set explicitly)
  vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', LEGAL_DRAFTS_STRUCTURES_V13);
  vi.clearAllMocks(); st.decl = null; st.mode = null; st.throwOnBasis = false; st.calls = []; ctxRef.ctx = ADMIN;
  fakeDb.execute = vi.fn(async (/** @type {any} */ q) => {
    const r = dialect.sqlToQuery(q); st.calls.push({ text: r.sql, params: r.params });
    if (/^SELECT 1 AS ok WHERE/.test(r.sql)) return { rows: [{ ok: 1 }] };
    if (/"StructureLegalBasis"/.test(r.sql)) {
      if (st.throwOnBasis) throw new Error('relation "StructureLegalBasis" does not exist');
      if (/^INSERT/.test(r.sql)) return { rows: [{ ...DECL(), capability: r.params[2], legalBasis: r.params[3], liaReference: r.params[4], art9Condition: r.params[5], art9Reference: r.params[6], declaredByProUserId: r.params[7], conditionsVersion: r.params[9], annexVersion: r.params[10], acceptedByProUserId: r.params[11] }] };
      return { rows: st.decl ? [st.decl] : [] };
    }
    if (/^SELECT mode FROM "ProOrientationBasket"/.test(r.sql)) return { rows: st.mode ? [{ mode: st.mode }] : [] };
    return { rows: [] };
  });
});

describe('the gate', () => {
  it('no declaration → 403 LEGAL_BASIS_NOT_RECORDED; a missing table is « not recorded » (fail closed)', async () => {
    expect(await LB.requireLegalBasis(ADMIN, 'pro.outcome_measurement')).toMatchObject({ ok: false, status: 403, code: LB.LEGAL_BASIS_NOT_RECORDED, capability: 'pro.outcome_measurement' });
    st.throwOnBasis = true;
    expect(await LB.requireLegalBasis(ADMIN, 'pro.outcome_measurement')).toMatchObject({ code: LB.LEGAL_BASIS_NOT_RECORDED });
  });
  it('the declaration is per structure AND per capability (the query names both)', async () => {
    st.decl = DECL();
    expect(await LB.requireLegalBasis(ADMIN, 'pro.orientation_selections')).toMatchObject({ ok: true });
    expect(st.calls.at(-1)?.params).toEqual(['s1', 'pro.orientation_selections']);
  });
  it('PROTECTED mode needs the art. 9(2) condition', async () => {
    st.decl = DECL();
    expect(await LB.requireLegalBasis(ADMIN, 'pro.orientation_selections', { protectedMode: true })).toMatchObject({ status: 403, code: LB.LEGAL_BASIS_ART9_NOT_RECORDED });
    st.decl = DECL({ art9Condition: 'h', art9Reference: 'CASF L311-3 ; secret professionnel art. L411-3' });
    expect(await LB.requireLegalBasis(ADMIN, 'pro.orientation_selections', { protectedMode: true })).toMatchObject({ ok: true });
  });
});

describe('D0303: the structure accepts the current conditions and annex 2E with its declaration (audit 3b)', () => {
  it('the gate refuses a declaration without the current accepted versions (403 LEGAL_BASIS_TERMS_NOT_ACCEPTED), before the art. 9 check', async () => {
    for (const over of [{ conditionsVersion: null, annexVersion: null }, { conditionsVersion: 'conditions-structures@v11-2026-12-02' }, { annexVersion: 'annexe-2E-art28-v1-2026-12-02' }]) {
      st.decl = DECL(over);
      expect(await LB.requireLegalBasis(ADMIN, 'pro.outcome_measurement'), JSON.stringify(over)).toMatchObject({ ok: false, status: 403, code: 'LEGAL_BASIS_TERMS_NOT_ACCEPTED', capability: 'pro.outcome_measurement' });
      expect(await LB.requireLegalBasis(ADMIN, 'pro.orientation_selections', { protectedMode: true })).toMatchObject({ code: 'LEGAL_BASIS_TERMS_NOT_ACCEPTED' });
    }
    st.decl = DECL();
    expect(await LB.requireLegalBasis(ADMIN, 'pro.outcome_measurement')).toMatchObject({ ok: true });
  });
  it('recording requires both current versions, explicitly; nothing is read or written otherwise', async () => {
    for (const over of [{ conditionsVersion: undefined }, { annexVersion: undefined }, { conditionsVersion: 'conditions-structures@v11-2026-12-02' }, { annexVersion: 'annexe-2E-art28-v1-2026-12-02' }, { conditionsVersion: true, annexVersion: true }]) {
      expect(await LB.recordDeclaration(ADMIN, valid(over)), JSON.stringify(over)).toMatchObject({ ok: false, status: 400, code: 'STRUCTURE_TERMS_NOT_ACCEPTED' });
    }
    expect(st.calls).toEqual([]);
  });
  it('stores the accepted versions with the accepting administrator and the date (upsert replaces them)', async () => {
    const out = await LB.recordDeclaration(ADMIN, valid());
    expect(out).toMatchObject({ ok: true, declaration: { conditionsVersion: CV, annexVersion: AV } });
    const ins = st.calls.find((c) => c.text.startsWith('INSERT INTO "StructureLegalBasis"'));
    expect(ins?.text).toMatch(/"conditionsVersion", "annexVersion", "acceptedByProUserId", "acceptedAt"/);
    expect(ins?.text).toMatch(/"conditionsVersion" = EXCLUDED."conditionsVersion", "annexVersion" = EXCLUDED."annexVersion", "acceptedByProUserId" = EXCLUDED."acceptedByProUserId", "acceptedAt" = EXCLUDED."acceptedAt"/);
    expect(ins?.params.slice(9, 12)).toEqual([CV, AV, 'u1']);
  });
  it('the journal records the accepted versions; Pilotage and Sélections refuse while the acceptance is missing', async () => {
    const res = await call(declare, valid());
    expect(res.statusCode).toBe(201);
    expect(/** @type {any[]} */ (audit.mock.calls[0])[3]).toMatchObject({ conditionsVersion: CV, annexVersion: AV });
    st.decl = DECL({ conditionsVersion: 'conditions-structures@v11-2026-12-02' });
    const p = await call(pilotage, undefined, 'GET', { view: 'caseload' });
    expect(p.statusCode).toBe(403); expect(p.body).toMatchObject({ error: 'LEGAL_BASIS_TERMS_NOT_ACCEPTED' });
    const s2 = await call(selections, undefined, 'GET');
    expect(s2.statusCode).toBe(403); expect(s2.body).toMatchObject({ error: 'LEGAL_BASIS_TERMS_NOT_ACCEPTED' });
    expect(metrics.caseload).not.toHaveBeenCalled(); expect(sel.listBaskets).not.toHaveBeenCalled();
  });
});

describe('recording a declaration (the controller decides; ADA never approves)', () => {
  it('structure administrators only; nothing read or written otherwise', async () => {
    ctxRef.ctx = MEMBER;
    expect(await LB.recordDeclaration(MEMBER, valid())).toMatchObject({ status: 403, code: 'LEGAL_BASIS_ADMINS_ONLY' });
    expect(st.calls).toEqual([]);
  });
  it('refuses an unknown capability or basis, a missing LIA for f, an art. 9 condition without reference, contact data in a reference, an unconfirmed text', async () => {
    expect(await LB.recordDeclaration(ADMIN, valid({ capability: 'pro.case_management' }))).toMatchObject({ code: 'INVALID_CAPABILITY' });
    expect(await LB.recordDeclaration(ADMIN, valid({ legalBasis: 'a' }))).toMatchObject({ code: 'INVALID_LEGAL_BASIS' });   // consent is not an option for ordinary work
    expect(await LB.recordDeclaration(ADMIN, valid({ legalBasis: 'f' }))).toMatchObject({ code: 'LIA_REQUIRED', field: 'liaReference' });
    expect(await LB.recordDeclaration(ADMIN, valid({ art9Condition: 'h' }))).toMatchObject({ code: 'ART9_REFERENCE_REQUIRED', field: 'art9Reference' });
    expect(await LB.recordDeclaration(ADMIN, valid({ art9Condition: 'z', art9Reference: 'Réf. 1' }))).toMatchObject({ code: 'INVALID_ART9_CONDITION' });
    expect(await LB.recordDeclaration(ADMIN, valid({ legalBasis: 'f', liaReference: 'voir dpo@example.org' }))).toMatchObject({ code: 'REFERENCE_IDENTIFYING' });
    expect(await LB.recordDeclaration(ADMIN, valid({ confirmTextVersion: 'v0' }))).toMatchObject({ code: 'DECLARATION_NOT_CONFIRMED' });
    expect(st.calls).toEqual([]);
  });
  it('records (upsert per structure and capability) with the declaring administrator, the date and the text version', async () => {
    const out = await LB.recordDeclaration(ADMIN, valid({ legalBasis: 'f', liaReference: 'LIA-2026-04 (registre interne)', art9Condition: 'h', art9Reference: 'Secret professionnel, art. L411-3 CASF' }));
    expect(out).toMatchObject({ ok: true, status: 201, declaration: { capability: 'pro.orientation_selections', legalBasis: 'f', liaReference: 'LIA-2026-04 (registre interne)', art9Condition: 'h', textVersion: LEGAL_BASIS_TEXT_VERSION, declaredByMe: true } });
    const ins = st.calls.find((c) => c.text.startsWith('INSERT INTO "StructureLegalBasis"'));
    expect(ins?.text).toMatch(/ON CONFLICT \("structureId", capability\) DO UPDATE/);
    expect(ins?.params).toEqual(expect.arrayContaining(['s1', 'pro.orientation_selections', 'f', 'u1', LEGAL_BASIS_TEXT_VERSION]));
  });
  it('the declarable capabilities are exactly Pilotage and Sélections', () => {
    expect([...DECLARABLE_CAPABILITIES].sort()).toEqual(['pro.orientation_selections', 'pro.outcome_measurement']);
  });
});

describe('Pilotage refuses real use until the structure declared its basis', () => {
  it('every view and the export: 403 LEGAL_BASIS_NOT_RECORDED, no figure read', async () => {
    for (const query of [{ view: 'caseload' }, { view: 'structure' }, { format: 'abs' }]) {
      const res = await call(pilotage, undefined, 'GET', query);
      expect(res.statusCode, JSON.stringify(query)).toBe(403);
      expect(res.body).toMatchObject({ error: 'LEGAL_BASIS_NOT_RECORDED', capability: 'pro.outcome_measurement' });
    }
    expect(metrics.caseload).not.toHaveBeenCalled(); expect(metrics.structurePilotage).not.toHaveBeenCalled(); expect(metrics.exportAbs).not.toHaveBeenCalled();
  });
  it('with a declaration for pro.outcome_measurement the views are served', async () => {
    st.decl = DECL({ capability: 'pro.outcome_measurement' });
    expect((await call(pilotage, undefined, 'GET', { view: 'caseload' })).statusCode).toBe(200);
    expect(metrics.caseload).toHaveBeenCalled();
  });
});

describe('Sélections refuse real use until the basis is declared; PROTECTED also needs art. 9', () => {
  it('no declaration: the list, a search and a creation are refused before any service call', async () => {
    for (const [body, method] of [[undefined, 'GET'], [{ action: 'search', q: 'loyer' }, 'POST'], [{ action: 'create', mode: 'INDIVIDUAL', label: 'Logement' }, 'POST']]) {
      const res = await call(selections, body, method);
      expect(res.statusCode).toBe(403);
      expect(res.body).toMatchObject({ error: 'LEGAL_BASIS_NOT_RECORDED', capability: 'pro.orientation_selections' });
    }
    expect(sel.listBaskets).not.toHaveBeenCalled(); expect(sel.searchCatalogue).not.toHaveBeenCalled(); expect(sel.createBasket).not.toHaveBeenCalled();
  });
  it('no declaration: deleting one’s own selection is never held back (erasure, art. 17 / minimisation); every other write stays refused', async () => {
    st.mode = 'PROTECTED';
    const del = await call(selections, { action: 'delete', id: 'p' });
    expect(del.statusCode).toBe(200); expect(del.body).toMatchObject({ deleted: true });
    expect(sel.deleteBasket).toHaveBeenCalledWith('p', ADMIN);
    st.mode = 'INDIVIDUAL';
    for (const body of [{ action: 'add', id: 'i', kind: 'aide', refId: 'a1' }, { action: 'update', id: 'i', label: 'Logement' }, { action: 'link_case', id: 'i', caseId: 'c1' }, { action: 'share', id: 'i' }, { action: 'confirm_need', id: 'i' }]) {
      const res = await call(selections, body);
      // link / share may be refused even earlier by the case capability (closed by default); either way never by the service
      expect(res.statusCode, body.action).toBeGreaterThanOrEqual(400);
      if (!['link_case', 'share'].includes(body.action)) expect(res.body).toMatchObject({ error: 'LEGAL_BASIS_NOT_RECORDED' });
    }
    expect(sel.addItem).not.toHaveBeenCalled();
  });
  it('declared without art. 9: ordinary use works; creating, opening or changing a PROTECTED selection is refused; deleting one stays possible; the list hides its label', async () => {
    st.decl = DECL();
    expect((await call(selections, { action: 'create', mode: 'INDIVIDUAL', label: 'Logement' })).statusCode).toBe(201);
    const c = await call(selections, { action: 'create', mode: 'PROTECTED', label: 'Situation' });
    expect(c.statusCode).toBe(403); expect(c.body).toMatchObject({ error: 'LEGAL_BASIS_ART9_NOT_RECORDED' });
    expect(sel.createBasket).toHaveBeenCalledTimes(1);
    st.mode = 'PROTECTED';
    expect((await call(selections, undefined, 'GET', { id: 'p' })).body).toMatchObject({ error: 'LEGAL_BASIS_ART9_NOT_RECORDED' });
    expect((await call(selections, { action: 'add', id: 'p', kind: 'aide', refId: 'a1' })).statusCode).toBe(403);
    expect(sel.getBasket).not.toHaveBeenCalled(); expect(sel.addItem).not.toHaveBeenCalled();
    expect((await call(selections, { action: 'delete', id: 'p' })).statusCode).toBe(200);
    const list = await call(selections, undefined, 'GET');
    expect(list.body.baskets).toEqual([{ id: 'p', mode: 'PROTECTED', label: 'Sélection protégée', locked: 'LEGAL_BASIS_ART9_NOT_RECORDED' }, { id: 'i', mode: 'INDIVIDUAL', label: 'Logement' }]);
  });
  it('declared with an art. 9(2) condition: PROTECTED selections reach the service (which keeps its own protected-path gate)', async () => {
    st.decl = DECL({ art9Condition: 'h', art9Reference: 'Secret professionnel, art. L411-3 CASF' }); st.mode = 'PROTECTED';
    expect((await call(selections, { action: 'create', mode: 'PROTECTED', label: 'Situation' })).statusCode).toBe(201);
    expect((await call(selections, undefined, 'GET', { id: 'p' })).statusCode).toBe(200);
    expect((await call(selections, undefined, 'GET')).body.baskets[0].label).toBe('Mme D., MDPH');
  });
});

describe('the declaration route', () => {
  it('POST by an administrator is journalised with codes only (never the references’ text); GET lists the structure’s declarations', async () => {
    const res = await call(declare, valid({ legalBasis: 'f', liaReference: 'LIA-2026-04', art9Condition: 'h', art9Reference: 'Secret professionnel L411-3' }));
    expect(res.statusCode).toBe(201);
    expect(audit).toHaveBeenCalledTimes(1);
    const [action, actor, structure, details] = /** @type {any[]} */ (audit.mock.calls[0]);
    expect([action, actor, structure]).toEqual(['LEGAL_BASIS_DECLARED', 'u1', 's1']);
    expect(details).toMatchObject({ capability: 'pro.orientation_selections', legalBasis: 'f', liaRecorded: true, art9Condition: 'h', textVersion: LEGAL_BASIS_TEXT_VERSION, previousLegalBasis: null });
    expect(JSON.stringify(details)).not.toMatch(/LIA-2026-04|L411-3/);
    st.decl = DECL();
    const g = await call(declare, undefined, 'GET');
    expect(g.statusCode).toBe(200);
    expect(g.body).toMatchObject({ canDeclare: true, textVersion: LEGAL_BASIS_TEXT_VERSION, declarations: [{ capability: 'pro.orientation_selections', legalBasis: 'e', declaredByProUserId: 'u0' }] });
  });
  it('a member reads the state (to know what is missing) but cannot declare; the author id is shown to administrators only; refusal is not journalised', async () => {
    ctxRef.ctx = MEMBER; st.decl = DECL();
    const g = await call(declare, undefined, 'GET');
    expect(g.body.canDeclare).toBe(false); expect(g.body.declarations[0].declaredByProUserId).toBeUndefined();
    expect((await call(declare, valid())).statusCode).toBe(403);
    expect(audit).not.toHaveBeenCalled();
  });
  it('is routed and gated on pro.structure_admin only (reachable at onboarding, before Pilotage or Sélections open)', () => {
    expect(routes.some((r) => r.path === 'pro/legal-basis')).toBe(true);
    expect(ROUTE_CAPABILITIES['pro/legal-basis']).toEqual(['pro.structure_admin']);
  });
});
