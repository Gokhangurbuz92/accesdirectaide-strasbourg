/**
 * RC-05 (R12 review, 03/12/2026) — « the terms are in force » needs MORE than an open capability: the approved legal set
 * (VITE_LEGAL_DOCS_APPROVED_VERSION) must really put in force the conditions-structures version that a legal-basis declaration accepts
 * (STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION, v12). Opening Sélections or Pilotage with v11 (or nothing) approved must NOT let a structure accept v12 / annex 2E:
 * TERMS_NOT_IN_FORCE, fail closed, before any database access. The GET view says the same (termsInForce).
 */
import { describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';

vi.mock('../../src/db/index.js', () => ({ db: new Proxy({}, { get() { throw new Error('default database touched'); } }) }));

const LB = await import('../../api/_services/legal-basis.js');
const { LEGAL_BASIS_TEXT_VERSION, STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION: CV, ANNEX_2E_VERSION: AV } = await import('../../src/config/legalBasis.js');
const { LEGAL_DRAFTS_STRUCTURES_V11: V11, LEGAL_DRAFTS_STRUCTURES_V12: V12, LEGAL_DRAFTS_STRUCTURES_V13: V13, LEGAL_DRAFTS_V9: V9 } = await import('../../src/config/legal-drafts.js');

const dialect = new PgDialect();
const TOKEN = `HDS1:lab-synthetic:R12-RC05-NOT-A-CERT:2099-12-31:${'0'.repeat(64)}`;
/** enforcement on (not deployed), these capabilities listed, this approved legal set */
const env = (/** @type {string | undefined} */ approved, ...names) => ({ ADA_CAPABILITY_ENFORCEMENT: '1', ADA_HDS_CERTIFIED_HOSTING: TOKEN, ADA_CAPABILITIES_OPEN: names.join(','),
  ...(approved === undefined ? {} : { VITE_LEGAL_DOCS_APPROVED_VERSION: approved }) });
const ADMIN = { userId: 'u1', structureId: 's1', role: 'structure_admin' };
const valid = (over = {}) => ({ capability: 'pro.orientation_selections', legalBasis: 'e', confirmTextVersion: LEGAL_BASIS_TEXT_VERSION, conditionsVersion: CV, annexVersion: AV, ...over });
function db() {
  const calls = /** @type {string[]} */ ([]);
  return { calls, execute: vi.fn(async (/** @type {any} */ q) => {
    const { sql: text, params } = dialect.sqlToQuery(q); calls.push(text);
    if (text.startsWith('SELECT 1 AS ok WHERE')) return { rows: [{ ok: 1 }] };
    if (text.startsWith('INSERT INTO "StructureLegalBasis"')) return { rows: [{ capability: params[2], legalBasis: params[3], declaredByProUserId: params[7], textVersion: LEGAL_BASIS_TEXT_VERSION, conditionsVersion: CV, annexVersion: AV }] };
    return { rows: [] };
  }) };
}

describe('RC-05 termsInForce needs the approved conditions-structures version', () => {
  it.each([
    ['nothing approved', undefined],
    ['empty approved set', ''],
    ['an older set only (v9)', V9],
    ['conditions-structures v11 only', V11],
    ['conditions-structures v12 only (R12 T5: a declaration now accepts v13)', V12],
    ['an unknown token', 'v99-2099-01-01'],
  ])('%s, Sélections AND Pilotage open → not in force; POST 503 TERMS_NOT_IN_FORCE without any database access', async (_n, approved) => {
    const e = env(approved, 'pro.orientation_selections', 'pro.outcome_measurement');
    expect(LB.termsInForce(e)).toBe(false);
    for (const capability of ['pro.orientation_selections', 'pro.outcome_measurement']) {
      const d = db();
      expect(await LB.recordDeclaration(ADMIN, valid({ capability }), d, e)).toMatchObject({ ok: false, status: 503, code: LB.TERMS_NOT_IN_FORCE });
      expect(d.calls).toHaveLength(0);
    }
    expect((await LB.listDeclarations(ADMIN, db(), e)).termsInForce).toBe(false);
  });
  it.each([
    ['v13', V13],   // R12 T5: STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION = v13
    ['v12 then v13', `${V12},${V13}`],
    ['the document token', `conditions-structures@${V13}`],
  ])('%s approved + a terms-dependent capability open → in force; the declaration is recorded', async (_n, approved) => {
    for (const cap of ['pro.orientation_selections', 'pro.outcome_measurement']) {
      const e = env(approved, cap);
      expect(LB.termsInForce(e)).toBe(true);
      expect(await LB.recordDeclaration(ADMIN, valid(), db(), e)).toMatchObject({ ok: true, status: 201 });
      expect((await LB.listDeclarations(ADMIN, db(), e)).termsInForce).toBe(true);
    }
  });
  it('v13 approved but neither capability open → still not in force (both conditions are required)', () => {
    expect(LB.termsInForce(env(V13))).toBe(false);
    expect(LB.termsInForce(env(V13, 'pro.selections_protected', 'pro.outcome_measurement_export'))).toBe(false);
    expect(LB.termsInForce({ VERCEL_ENV: 'production', VITE_LEGAL_DOCS_APPROVED_VERSION: V13 })).toBe(false);
  });
  it('the LAB (no enforcement) also needs the approved set: no blanket « in force »', () => {
    expect(LB.termsInForce({})).toBe(false);
    expect(LB.termsInForce({ VITE_LEGAL_DOCS_APPROVED_VERSION: V13 })).toBe(true);
  });
});
