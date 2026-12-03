/**
 * R12 SEL2 (AIPD P8-SEL § 8 / § 14 point 6) — a structure's own documented, SHORTER retention for selections LINKED to a case. No new table, no column:
 * recorded with the structure's legal-basis declaration for pro.orientation_selections (administrators only, journalised), stored under the key
 * `selectionLinkedRetention` of Structure.settings_json. Rule of the purge step orientationBasketsLinkedLastContactDeleted: the structure's declared
 * duration when there is one (an integer of 30 to 730 days; a stored value out of range is clamped to that range), else ORIENTATION_BASKET_LINKED_DAYS
 * (730, the decided default); never longer than the default. Real-database behaviour: tests/integration/r12-linked-selection-retention-db.test.js.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';

vi.mock('../../src/db/index.js', () => ({ db: { execute: vi.fn(async () => ({ rows: [] })) } }));

const LB = await import('../../api/_services/legal-basis.js');
const { LEGAL_BASIS_TEXT_VERSION, LINKED_RETENTION_MIN_DAYS, LINKED_RETENTION_MAX_DAYS, LINKED_RETENTION_KEY, STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION, ANNEX_2E_VERSION } = await import('../../src/config/legalBasis.js');
const { PURGE_STEPS } = await import('../../api/_handlers/cron/gdpr-purge.js');
const { RETENTION_POLICY, policyDays } = await import('../../api/_services/retention-policy.js');

const dialect = new PgDialect();
const ADMIN = { userId: 'u1', structureId: 's1', role: 'structure_admin' };
let calls = []; let settings = {};
const db = { execute: vi.fn(async (q) => {
  const r = dialect.sqlToQuery(q); calls.push({ text: r.sql, params: r.params });
  if (/^SELECT 1 AS ok WHERE/.test(r.sql)) return { rows: [{ ok: 1 }] };
  if (/^INSERT INTO "StructureLegalBasis"/.test(r.sql)) return { rows: [{ capability: r.params[2], legalBasis: r.params[3], declaredByProUserId: 'u1', declaredAt: '2026-12-03', textVersion: LEGAL_BASIS_TEXT_VERSION }] };
  if (/FROM "StructureLegalBasis"/.test(r.sql)) return { rows: [] };
  if (/settings_json -> /.test(r.sql)) return { rows: [{ v: settings[LINKED_RETENTION_KEY] ?? null }] };
  return { rows: [] };
}) };
/** RC-05: the approved legal set puts conditions-structures v12 in force (the LAB, no capability enforcement) */
const IN_FORCE = { VITE_LEGAL_DOCS_APPROVED_VERSION: (await import('../../src/config/legal-drafts.js')).LEGAL_DRAFTS_STRUCTURES_V13 };
const declare = (over = {}) => LB.recordDeclaration(ADMIN, { capability: 'pro.orientation_selections', legalBasis: 'e', confirmTextVersion: LEGAL_BASIS_TEXT_VERSION,
  conditionsVersion: STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION, annexVersion: ANNEX_2E_VERSION, ...over }, db, IN_FORCE);   // D0303: the structure's acceptance goes with every declaration
beforeEach(() => { calls = []; settings = {}; });

describe('the declaration of a shorter linked-selection retention', () => {
  it('the bounds are 30 days and the decided default (730 = ORIENTATION_BASKET_LINKED_DAYS)', () => {
    expect(LINKED_RETENTION_MIN_DAYS).toBe(30);
    expect(LINKED_RETENTION_MAX_DAYS).toBe(policyDays(RETENTION_POLICY, 'ORIENTATION_BASKET_LINKED_DAYS'));
  });
  it('a valid duration with its policy reference is stored in Structure.settings_json (days, reference, who, when) and returned', async () => {
    const out = await declare({ linkedRetentionDays: 365, linkedRetentionReference: 'Projet de service 2026, § 4.2' });
    expect(out).toMatchObject({ ok: true, declaration: { linkedRetention: { days: 365, reference: 'Projet de service 2026, § 4.2' } } });
    const upd = calls.find((c) => /^UPDATE "Structure" SET settings_json = jsonb_set/.test(c.text));
    expect(upd.text).toContain(LINKED_RETENTION_KEY);
    expect(JSON.parse(upd.params.find((p) => typeof p === 'string' && p.startsWith('{')))).toMatchObject({ days: 365, reference: 'Projet de service 2026, § 4.2', declaredByProUserId: 'u1' });
  });
  it.each([[731, 'INVALID_LINKED_RETENTION'], [29, 'INVALID_LINKED_RETENTION'], ['abc', 'INVALID_LINKED_RETENTION'], [365.5, 'INVALID_LINKED_RETENTION']])('%s days is refused (%s), nothing written', async (days, code) => {
    expect(await declare({ linkedRetentionDays: days, linkedRetentionReference: 'Projet de service' })).toMatchObject({ ok: false, code });
    expect(calls.some((c) => /^(INSERT|UPDATE)/.test(c.text))).toBe(false);
  });
  it('a duration without the reference of the structure’s documented policy is refused', async () => {
    expect(await declare({ linkedRetentionDays: 365 })).toMatchObject({ ok: false, code: 'LINKED_RETENTION_REFERENCE_REQUIRED', field: 'linkedRetentionReference' });
  });
  it('only for Sélections: Pilotage refuses the field', async () => {
    expect(await declare({ capability: 'pro.outcome_measurement', linkedRetentionDays: 365, linkedRetentionReference: 'Projet' })).toMatchObject({ ok: false, code: 'LINKED_RETENTION_NOT_APPLICABLE' });
  });
  it('a declaration without a duration removes a previous one: the default (730 days) applies again', async () => {
    const out = await declare();
    expect(out.ok).toBe(true);
    expect(out.declaration.linkedRetention).toBeNull();
    expect(calls.some((c) => /^UPDATE "Structure" SET settings_json = coalesce\(settings_json, '\{\}'::jsonb\) - /.test(c.text))).toBe(true);
  });
  it('the list shows the declared duration with the Sélections declaration', async () => {
    settings = { [LINKED_RETENTION_KEY]: { days: 180, reference: 'Règlement intérieur', declaredAt: '2026-12-03' } };
    const out = await LB.listDeclarations(ADMIN, db);
    expect(out.linkedRetention).toMatchObject({ days: 180, reference: 'Règlement intérieur' });
  });
});

describe('the purge step applies the structure’s duration, never longer than the default', () => {
  const step = PURGE_STEPS.find((s) => s.id === 'orientationBasketsLinkedLastContactDeleted');
  it('reads Structure.settings_json, clamps to [30, 730] and falls back to the default', async () => {
    const seen = [];
    const fake = { execute: vi.fn(async (q) => { seen.push(dialect.sqlToQuery(q)); return { rows: [{ n: 0 }] }; }) };
    const NOW = new Date('2026-12-03T00:00:00Z');
    await step.count(fake, { now: NOW, cutoff: (k) => new Date(NOW.getTime() - policyDays(RETENTION_POLICY, k) * 86_400_000) });
    const { sql: text, params } = seen[0];
    expect(text).toContain(`settings_json -> '${LINKED_RETENTION_KEY}'`);
    expect(text).toMatch(/LEAST\(/); expect(text).toMatch(/GREATEST\(/);
    expect(params).toEqual(expect.arrayContaining([730, 30]));
  });
});
