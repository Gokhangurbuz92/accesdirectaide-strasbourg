/**
 * R12 AIPD review (03/12/2026) — three owner conditions each get their OWN fail-closed switch, so that opening one capability never opens another implicitly:
 *   1. context C (PROTECTED selections) needs pro.selections_protected AND pro.case_management, for every path (create, read, list label, link, transmit);
 *   2. the ABS export of Pilotage (and its PilotageAbsSnapshot freeze + journal) needs pro.outcome_measurement_export AND pro.outcome_measurement;
 *   3. a structure records a legal-basis declaration (= its acceptance of conditions-structures v12 / annex 2E v2) only while a capability that depends on
 *      the legal basis (pro.orientation_selections or pro.outcome_measurement) is open — they open only in the release that publishes v12 (TERMS_NOT_IN_FORCE).
 * Services on recording fake databases (each statement rendered by drizzle's PgDialect); enforcement forced (ADA_CAPABILITY_ENFORCEMENT=1), not deployed,
 * with a synthetic HDS attestation so that pro.case_management itself can open. Route-level checks: tests/unit/r12-dedicated-switches-routes.test.js.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';

vi.mock('../../src/db/index.js', () => ({ db: new Proxy({}, { get() { throw new Error('default database touched'); } }) }));

const caps = await import('../../api/_utils/capabilities.js');
const svc = await import('../../api/_services/orientation-basket.js');
const M = await import('../../api/_services/outcome-metrics.js');
const LB = await import('../../api/_services/legal-basis.js');
const { LEGAL_BASIS_TEXT_VERSION, STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION: CV, ANNEX_2E_VERSION: AV } = await import('../../src/config/legalBasis.js');

const dialect = new PgDialect();
const TOKEN = `HDS1:lab-synthetic:R12-SWITCHES-NOT-A-CERT:2099-12-31:${'0'.repeat(64)}`;
/** enforcement on (not deployed), the HDS attestation present, exactly these names listed */
const env = (/** @type {string[]} */ ...names) => ({ ADA_CAPABILITY_ENFORCEMENT: '1', ADA_HDS_CERTIFIED_HOSTING: TOKEN, ADA_CAPABILITIES_OPEN: names.join(',') });
const { LEGAL_DRAFTS_STRUCTURES_V12 } = await import('../../src/config/legal-drafts.js');
/** RC-05: the approved legal set that puts conditions-structures v12 (the version a declaration accepts) in force */
const V12_APPROVED = { VITE_LEGAL_DOCS_APPROVED_VERSION: LEGAL_DRAFTS_STRUCTURES_V12 };
const STAMP = '2026-12-01 10:00:00.000';

/** a recording fake db: `row` is what a basket load() returns; everything else answers empty */
function fakeDb({ row = /** @type {any} */ (null), on = /** @type {(t: string, p: unknown[]) => any} */ (() => undefined) } = {}) {
  const calls = /** @type {Array<{ text: string, params: unknown[] }>} */ ([]);
  return {
    calls,
    execute: vi.fn(async (/** @type {any} */ q) => {
      const { sql: text, params } = dialect.sqlToQuery(q);
      calls.push({ text, params });
      const over = on(text, params);
      if (over !== undefined) return over;
      if (text.startsWith('SELECT 1 AS ok WHERE')) return { rows: [{ ok: 1 }] };
      if (text.includes('FROM "ProOrientationBasket" b WHERE b.id')) return { rows: row ? [row] : [] };
      if (text.includes('FROM "ProOrientationBasket" b WHERE')) return { rows: row ? [row] : [] };
      if (text.includes('count(*)::int AS n')) return { rows: [{ n: 0 }] };
      return { rows: [], rowCount: 0 };
    }),
    insert: vi.fn(() => { calls.push({ text: 'INSERT AuditLog', params: [] }); return { values: async () => undefined }; }),
  };
}
const basket = (over = {}) => ({ id: 'b1', structureId: 's1', ownerProUserId: 'u1', mode: 'PROTECTED', needCodes: ['SANTE'], items: [], privateEncrypted: null,
  caseId: null, status: 'ACTIVE', sharedAt: null, createdAt: STAMP, updatedAt: STAMP, stamp: STAMP, lastUsedAt: STAMP, archivedAt: null, ...over });
const ctx = { userId: 'u1', structureId: 's1', role: 'member' };

afterEach(() => { vi.unstubAllEnvs(); });

describe('registry: two new dedicated switches, closed by default, opened by nothing else', () => {
  const NEW = ['pro.selections_protected', 'pro.outcome_measurement_export'];
  it('both exist, are outside the AIPD and are never opened by listing every other capability (production)', () => {
    const others = Object.keys(caps.CAPABILITIES).filter((c) => !NEW.includes(c));
    for (const c of NEW) {
      expect(caps.CAPABILITIES[c], c).toMatchObject({ aipd: 'out', surface: 'pro' });
      expect(caps.capabilityState(c, { VERCEL_ENV: 'production' }).open, c).toBe(false);
      expect(caps.capabilityState(c, { VERCEL_ENV: 'production', ADA_CAPABILITIES_OPEN: others.join(','), ADA_HDS_CERTIFIED_HOSTING: TOKEN }).reason, c).toBe('NOT_LISTED_IN_ADA_CAPABILITIES_OPEN');
    }
    // context C is HDS scope: the switch also needs the attestation
    expect(caps.CAPABILITIES['pro.selections_protected'].requiresHds).toBe(true);
    expect(caps.capabilityState('pro.selections_protected', { ADA_CAPABILITY_ENFORCEMENT: '1', ADA_CAPABILITIES_OPEN: 'pro.selections_protected' }).reason).toBe('HDS_HOSTING_NOT_ATTESTED');
    expect(caps.CAPABILITIES['pro.outcome_measurement_export'].requiresHds).toBe(false);
  });
  it('no route opens them implicitly: they are checked inside the services (the route maps stay unchanged)', () => {
    expect(caps.capabilitiesOfRoute('pro/selections')).toEqual(['pro.orientation_selections']);
    expect(caps.capabilitiesOfRoute('pro/pilotage')).toEqual(['pro.structure_admin', 'pro.outcome_measurement']);
  });
});

describe('gap 1 — context C needs pro.selections_protected AND pro.case_management', () => {
  const SEL = 'pro.orientation_selections';
  const CLOSED_CASES = [
    ['nothing but the selections', env(SEL), 'pro.case_management'],
    ['case management alone (the dedicated switch closed)', env(SEL, 'pro.case_management'), 'pro.selections_protected'],
    ['the dedicated switch alone (case management closed)', env(SEL, 'pro.selections_protected'), 'pro.case_management'],
  ];
  it.each(CLOSED_CASES)('%s → protectedPath refused (503 PROTECTED_PATH_UNAVAILABLE, names %s)', (_n, e, cap) => {
    expect(svc.protectedPath(e)).toMatchObject({ ok: false, refusal: { status: 503, code: svc.PROTECTED_PATH_UNAVAILABLE, capability: cap } });
  });
  it.each(CLOSED_CASES)('%s → create, read, link and transmit are refused; create before any database access', async (_n, e, cap) => {
    const db0 = fakeDb();
    expect(await svc.createBasket(ctx, { mode: 'PROTECTED', label: 'Situation X', needCodes: ['SANTE'] }, db0, e)).toMatchObject({ ok: false, status: 503, code: svc.PROTECTED_PATH_UNAVAILABLE, capability: cap });
    expect(db0.calls).toHaveLength(0);
    expect(await svc.getBasket('b1', ctx, fakeDb({ row: basket() }), e)).toMatchObject({ code: svc.PROTECTED_PATH_UNAVAILABLE, capability: cap });
    const dbL = fakeDb({ row: basket() });
    expect(await svc.linkCase('b1', ctx, 'c1', dbL, e)).toMatchObject({ code: svc.PROTECTED_PATH_UNAVAILABLE, capability: cap });
    expect(dbL.calls.some((c) => c.text.startsWith('SELECT 1 AS ok FROM "ProCase" c'))).toBe(false);
    const dbS = fakeDb({ row: basket({ caseId: 'c1' }) });
    expect(await svc.shareToCase('b1', ctx, {}, dbS, e)).toMatchObject({ code: svc.PROTECTED_PATH_UNAVAILABLE, capability: cap });
    expect(dbS.calls.some((c) => c.text.startsWith('UPDATE'))).toBe(false);
    expect(await svc.addItem('b1', ctx, { kind: 'aide', refId: 'a1' }, fakeDb({ row: basket() }), e)).toMatchObject({ code: svc.PROTECTED_PATH_UNAVAILABLE });
    expect(await svc.updateBasket('b1', ctx, { label: 'x' }, fakeDb({ row: basket() }), e)).toMatchObject({ code: svc.PROTECTED_PATH_UNAVAILABLE });
  });
  it.each(CLOSED_CASES)('%s → the list never opens a protected working label; deleting stays possible', async (_n, e) => {
    // seal a real protected label (LAB), then list it with the path closed
    const lab = fakeDb({ row: basket() });
    expect(await svc.createBasket(ctx, { mode: 'PROTECTED', label: 'Mme D., MDPH', needCodes: ['HANDICAP'] }, lab, {})).toMatchObject({ ok: true });
    const ins = /** @type {any} */ (lab.calls.find((c) => c.text.startsWith('INSERT INTO "ProOrientationBasket"')));
    const sealed = ins.params.find((/** @type {unknown} */ p) => typeof p === 'string' && p.length > 40);
    const row = basket({ id: ins.params[0], privateEncrypted: sealed });   // the seal's context is « basket:<id> »
    const open = await svc.listBaskets(ctx, {}, fakeDb({ row }), {});
    expect(open.baskets[0].label).toBe('Mme D., MDPH');
    const closed = await svc.listBaskets(ctx, {}, fakeDb({ row }), e);
    expect(closed.baskets[0]).toMatchObject({ mode: 'PROTECTED', label: 'Sélection protégée', locked: svc.PROTECTED_PATH_UNAVAILABLE });
    expect(JSON.stringify(closed)).not.toContain('Mme D.');
    expect(await svc.deleteBasket(row.id, ctx, fakeDb({ row, on: (t) => (t.startsWith('DELETE') ? { rows: [{ id: 'b1' }], rowCount: 1 } : undefined) }))).toMatchObject({ ok: true });
  });
  it('both open → the protected path is available (sealed-row, not deployed) and a protected selection is created', async () => {
    const e = env(SEL, 'pro.case_management', 'pro.selections_protected');
    expect(svc.protectedPath(e)).toEqual({ ok: true, narrative: 'sealed-row' });
    expect(await svc.createBasket(ctx, { mode: 'PROTECTED', label: 'Situation X', needCodes: ['SANTE'] }, fakeDb({ row: basket() }), e)).toMatchObject({ ok: true });
  });
  it('the ordinary modes (A / B) never need either switch', async () => {
    expect(await svc.createBasket(ctx, { mode: 'RESOURCE', label: 'Logement', needCodes: ['LOGEMENT'] }, fakeDb({ row: basket({ mode: 'RESOURCE' }) }), env(SEL))).toMatchObject({ ok: true });
    expect(await svc.createBasket(ctx, { mode: 'INDIVIDUAL', label: 'Premier entretien', needCodes: ['LOGEMENT'] }, fakeDb({ row: basket({ mode: 'INDIVIDUAL' }) }), env(SEL))).toMatchObject({ ok: true });
  });
});

describe('gap 2 — the ABS export needs pro.outcome_measurement_export AND pro.outcome_measurement', () => {
  const ADMIN = { userId: 'u1', structureId: 's1', role: 'STRUCTURE_ADMIN' };
  const NOW = new Date('2026-12-15T10:00:00Z');
  it.each([
    ['the internal views only (pro.outcome_measurement)', env('pro.outcome_measurement'), 'pro.outcome_measurement_export'],
    ['the export switch alone', env('pro.outcome_measurement_export'), 'pro.outcome_measurement'],
    ['nothing', env(), 'pro.outcome_measurement'],
  ])('%s → 503 CAPABILITY_NOT_OPEN: no snapshot read, no freeze, no journal', async (_n, e, cap) => {
    const db = fakeDb();
    expect(await M.exportAbs(ADMIN, {}, '198.51.100.7', { db, env: e, now: NOW })).toMatchObject({ ok: false, status: 503, code: caps.CAPABILITY_NOT_OPEN, capability: cap });
    expect(await M.absCsv(ADMIN, {}, { db, env: e, now: NOW })).toMatchObject({ ok: false, status: 503, code: caps.CAPABILITY_NOT_OPEN, capability: cap });
    expect(db.calls).toHaveLength(0);
    expect(db.insert).not.toHaveBeenCalled();
  });
  it('both open → the export proceeds to its own checks (membership, freeze, journal)', async () => {
    const db = fakeDb({ on: (t) => (t.startsWith('SELECT 1 AS ok WHERE') ? { rows: [] } : undefined) });
    expect(await M.exportAbs(ADMIN, {}, null, { db, env: env('pro.outcome_measurement', 'pro.outcome_measurement_export'), now: NOW })).toMatchObject({ status: 403, code: 'PILOTAGE_MANAGERS_ONLY' });
    expect(db.calls.length).toBeGreaterThan(0);
  });
  it('the dashboard offers the export only while the export switch is open', () => {
    expect(M.absExportOffered({ unit: false, env: env('pro.outcome_measurement') })).toBe(false);
    expect(M.absExportOffered({ unit: false, env: env('pro.outcome_measurement', 'pro.outcome_measurement_export') })).toBe(true);
    expect(M.absExportOffered({ unit: true, env: env('pro.outcome_measurement', 'pro.outcome_measurement_export') })).toBe(false);
    expect(M.absExportOffered({ unit: false, env: {} })).toBe(true);   // LAB
  });
});

describe('gap 3 — no acceptance of terms that are not in force', () => {
  const ADMIN = { userId: 'u1', structureId: 's1', role: 'structure_admin' };
  const valid = (over = {}) => ({ capability: 'pro.orientation_selections', legalBasis: 'e', confirmTextVersion: LEGAL_BASIS_TEXT_VERSION, conditionsVersion: CV, annexVersion: AV, ...over });
  const basisDb = () => fakeDb({ on: (t, p) => (t.startsWith('INSERT INTO "StructureLegalBasis"')
    ? { rows: [{ capability: p[2], legalBasis: p[3], declaredByProUserId: p[7], declaredAt: STAMP, textVersion: LEGAL_BASIS_TEXT_VERSION, conditionsVersion: CV, annexVersion: AV }] } : undefined) });
  it.each([
    ['production, structure administration only (as today)', { VERCEL_ENV: 'production' }],
    ['enforced, nothing listed', env()],
    ['enforced, only the dedicated sub-switches and case management', env('pro.selections_protected', 'pro.outcome_measurement_export', 'pro.case_management')],
  ])('%s → 503 TERMS_NOT_IN_FORCE before any database access, for either capability', async (_n, e) => {
    for (const capability of ['pro.orientation_selections', 'pro.outcome_measurement']) {
      const db = basisDb();
      expect(await LB.recordDeclaration(ADMIN, valid({ capability }), db, e)).toMatchObject({ ok: false, status: 503, code: LB.TERMS_NOT_IN_FORCE });
      expect(db.calls).toHaveLength(0);
    }
  });
  it.each([
    ['Sélections open', { ...env('pro.orientation_selections'), ...V12_APPROVED }],
    ['Pilotage open', { ...env('pro.outcome_measurement'), ...V12_APPROVED }],
    ['LAB', V12_APPROVED],
  ])('%s, v12 approved → the declaration and its acceptance are recorded', async (_n, e) => {
    const db = basisDb();
    expect(await LB.recordDeclaration(ADMIN, valid(), db, e)).toMatchObject({ ok: true, status: 201 });
    expect(db.calls.some((c) => c.text.startsWith('INSERT INTO "StructureLegalBasis"'))).toBe(true);
  });
  it('reads keep working while the terms are not in force, and say so', async () => {
    const out = await LB.listDeclarations(ADMIN, fakeDb(), { VERCEL_ENV: 'production' });
    expect(out).toMatchObject({ ok: true, status: 200, termsInForce: false });
    expect((await LB.listDeclarations(ADMIN, fakeDb(), { ...env('pro.outcome_measurement'), ...V12_APPROVED })).termsInForce).toBe(true);
    // RC-05: an open capability without the approved v12 is not « in force »
    expect((await LB.listDeclarations(ADMIN, fakeDb(), env('pro.outcome_measurement'))).termsInForce).toBe(false);
  });
  it('a non-administrator is still refused first (403), whatever the switches', async () => {
    expect(await LB.recordDeclaration({ ...ADMIN, role: 'pro' }, valid(), basisDb(), { VERCEL_ENV: 'production' })).toMatchObject({ status: 403, code: 'LEGAL_BASIS_ADMINS_ONLY' });
  });
});
