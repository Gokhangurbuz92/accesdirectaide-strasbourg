/**
 * R12 P8-SEL (owner decision 02/12/2026, D-2026-12-02-01, « Sélections » § 2) — the rules of the three selection modes, the sensitive-data refusal, the
 * access re-check, the retention anchors, the duplicate / HDS share guards and the end-of-purpose deletions, on a recording fake database (each statement
 * rendered by drizzle's PgDialect). Real-database behaviour: tests/integration/r31-orientation-funding-pilot-db.test.js and r42-orientation-basket-link-db.test.js.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { PgDialect } from 'drizzle-orm/pg-core';

const hoisted = vi.hoisted(() => ({ hds: false, addNote: vi.fn() }));
vi.mock('../../api/_services/casework-narrative.js', async (orig) => {
  const real = await orig();
  return { ...real, narrativeState: (env) => (hoisted.hds ? { mode: 'hds', ok: true, reason: null, origin: 'https://hds.test' } : real.narrativeState(env)) };
});
vi.mock('../../api/_services/pro-cases.js', async (orig) => ({ ...(await orig()), addNote: hoisted.addNote }));
vi.mock('../../src/db/index.js', () => ({ db: { execute: vi.fn(async () => ({ rows: [] })) } }));

const svc = await import('../../api/_services/orientation-basket.js');
const life = await import('../../api/_services/orientation-basket-lifecycle.js');
const { RETENTION_POLICY, D0212_DECIDED_STEP_IDS, executionGate, stepWillExecute } = await import('../../api/_services/retention-policy.js');
const { PURGE_STEPS } = await import('../../api/_handlers/cron/gdpr-purge.js');
const { sensitiveNeedsOfCategories, SENSITIVE_NEED_CODES } = await import('../../src/config/orientationNeeds.js');

const dialect = new PgDialect();
const ctx = { userId: 'u1', structureId: 's1', role: 'member' };
const LAB = {};
const CLOSED = { VERCEL_ENV: 'production', ADA_CAPABILITIES_OPEN: 'pro.orientation_selections' };
const STAMP = '2026-12-01 10:00:00.000';
const aide = { kind: 'aide', id: 'a1', slug: 'a1', title: 'Aide au loyer', summary: null, categories: ['logement'], place: null, sourceUrl: 'https://www.service-public.gouv.fr/x', verifiedAt: '2026-10-30' };

/** a recording fake db: `row` is the basket load() returns, `catalogue` the public records, `on(sqlText)` may override any answer */
function fakeDb({ row = null, catalogue = [aide], on = () => undefined } = {}) {
  const calls = [];
  const db = {
    calls,
    execute: vi.fn(async (q) => {
      const { sql: text, params } = dialect.sqlToQuery(q);
      calls.push({ text, params });
      const over = on(text, params);
      if (over !== undefined) return over;
      if (text.startsWith('SELECT 1 AS ok WHERE')) return { rows: [{ ok: 1 }] };
      if (text.includes('FROM "ProOrientationBasket" b WHERE b.id')) return { rows: row ? [row] : [] };
      if (text.includes('count(*)::int AS n')) return { rows: [{ n: 0 }] };
      if (/FROM "(Aide|Demarche|Structure)"/.test(text)) return { rows: catalogue.filter((c) => text.includes(`FROM "${{ aide: 'Aide', demarche: 'Demarche', structure: 'Structure' }[c.kind]}"`)) };
      if (text.startsWith('UPDATE "ProOrientationBasket"') && text.includes('RETURNING id')) return { rows: [{ id: row?.id }] };
      if (text.startsWith('UPDATE "ProOrientationBasket"') && text.includes('RETURNING "sharedAt"')) return { rows: [{ at: '2026-12-02 09:00:00.000' }] };
      return { rows: [], rowCount: 0 };
    }),
  };
  return db;
}
const basket = (over = {}) => ({ id: 'b1', structureId: 's1', ownerProUserId: 'u1', mode: 'INDIVIDUAL', needCodes: ['LOGEMENT'], items: [], privateEncrypted: null,
  caseId: null, status: 'ACTIVE', sharedAt: null, createdAt: STAMP, updatedAt: STAMP, stamp: STAMP, lastUsedAt: STAMP, archivedAt: null, ...over });

beforeEach(() => { hoisted.hds = false; hoisted.addNote.mockReset(); });
afterEach(() => { vi.unstubAllEnvs(); });

describe('modes: chosen at creation, validated, never changed', () => {
  it('an unknown or missing mode is refused before any database access', async () => {
    const db = fakeDb();
    expect(await svc.createBasket(ctx, { label: 'Logement', needCodes: [] }, db, LAB)).toMatchObject({ ok: false, code: 'INVALID_MODE' });
    expect(await svc.createBasket(ctx, { mode: 'OTHER', label: 'Logement' }, db, LAB)).toMatchObject({ ok: false, code: 'INVALID_MODE' });
    expect(db.calls).toHaveLength(0);
  });
  it('creation stores the mode, renews lastUsedAt and leaves a codes-only audit row', async () => {
    const db = fakeDb({ row: basket({ mode: 'RESOURCE' }) });
    const out = await svc.createBasket(ctx, { mode: 'RESOURCE', label: 'Accès aux droits — ressources', needCodes: ['SANTE', 'DROITS'] }, db, LAB);
    expect(out).toMatchObject({ ok: true, status: 201 });
    const ins = db.calls.find((c) => c.text.startsWith('INSERT INTO "ProOrientationBasket"'));
    expect(ins.text).toContain('"lastUsedAt"');
    expect(ins.params).toContain('RESOURCE');
    const audit = db.calls.find((c) => c.text.startsWith('INSERT INTO "ProAuditLog"'));
    expect(audit.params).toContain('SELECTION_CREATED');
    expect(JSON.stringify(audit.params)).not.toContain('Accès aux droits');
  });
  it('a mode change is refused (MODE_IMMUTABLE) and nothing is written', async () => {
    const db = fakeDb({ row: basket() });
    expect(await svc.updateBasket('b1', ctx, { mode: 'PROTECTED' }, db, LAB)).toMatchObject({ ok: false, code: 'MODE_IMMUTABLE', status: 409 });
    expect(db.calls.some((c) => c.text.startsWith('UPDATE'))).toBe(false);
  });
  it('a label carrying contact data or a dossier-like number is refused outside PROTECTED', async () => {
    for (const label of ['Dossier 1234567', 'jean.dupont@example.org', 'Rappeler 06 12 34 56 78']) {
      expect(await svc.createBasket(ctx, { mode: 'INDIVIDUAL', label, needCodes: [] }, fakeDb(), LAB)).toMatchObject({ code: 'LABEL_IDENTIFYING' });
    }
  });
  it('free text is refused outside PROTECTED; a structured reason code is accepted', async () => {
    const db = fakeDb({ row: basket() });
    expect(await svc.addItem('b1', ctx, { kind: 'aide', refId: 'a1', reason: 'Elle est malade' }, db, LAB)).toMatchObject({ code: 'FREE_TEXT_REQUIRES_PROTECTED' });
    expect(await svc.addItem('b1', ctx, { kind: 'aide', refId: 'a1', reasonCode: 'BOGUS' }, db, LAB)).toMatchObject({ code: 'INVALID_REASON' });
    const ok = await svc.addItem('b1', ctx, { kind: 'aide', refId: 'a1', reasonCode: 'MATCHES_NEED' }, db, LAB);
    expect(ok).toMatchObject({ ok: true });
    const upd = db.calls.find((c) => c.text.startsWith('UPDATE "ProOrientationBasket"'));
    expect(upd.params.find((x) => typeof x === 'string' && x.startsWith('['))).toContain('"reasonCode":"MATCHES_NEED"');
  });
});

describe('INDIVIDUAL: sensitive codes, records and combinations need a protected selection', () => {
  it('the sensitive need codes are exactly SANTE, HANDICAP, AUTONOMIE, SEJOUR', () => {
    expect([...SENSITIVE_NEED_CODES].sort()).toEqual(['AUTONOMIE', 'HANDICAP', 'SANTE', 'SEJOUR']);
  });
  it('a sensitive need code is refused at creation and at update, with what was found', async () => {
    const c = await svc.createBasket(ctx, { mode: 'INDIVIDUAL', label: 'Préparation', needCodes: ['LOGEMENT', 'HANDICAP'] }, fakeDb(), LAB);
    expect(c).toMatchObject({ ok: false, status: 422, code: svc.SENSITIVE_REQUIRES_PROTECTED, found: expect.arrayContaining(['HANDICAP']) });
    const u = await svc.updateBasket('b1', ctx, { needCodes: ['SANTE'] }, fakeDb({ row: basket() }), LAB);
    expect(u).toMatchObject({ code: svc.SENSITIVE_REQUIRES_PROTECTED });
  });
  it('a health label is refused in INDIVIDUAL', async () => {
    expect(await svc.createBasket(ctx, { mode: 'INDIVIDUAL', label: 'Suivi diabète', needCodes: [] }, fakeDb(), LAB)).toMatchObject({ code: svc.SENSITIVE_REQUIRES_PROTECTED });
  });
  it('a record whose category is sensitive is refused', async () => {
    const db = fakeDb({ row: basket(), catalogue: [{ ...aide, title: 'Aide MDPH', categories: ['handicap'] }] });
    expect(await svc.addItem('b1', ctx, { kind: 'aide', refId: 'a1' }, db, LAB)).toMatchObject({ code: svc.SENSITIVE_REQUIRES_PROTECTED });
    expect(db.calls.some((c) => c.text.startsWith('UPDATE'))).toBe(false);
  });
  it('a COMBINATION of harmless records implies a sensitive situation', () => {
    expect(sensitiveNeedsOfCategories(['accessibilite'])).toEqual([]);
    expect(sensitiveNeedsOfCategories(['transport'])).toEqual([]);
    expect(svc.sensitivityOf({ items: [{ categories: ['accessibilite'] }, { categories: ['transport'] }] })).toContain('HANDICAP');
    expect(svc.sensitivityOf({ needCodes: ['LOGEMENT'], items: [{ categories: ['logement'] }] })).toEqual([]);
  });
  it('the combination check runs on add: a second record completing a sensitive pair is refused', async () => {
    const db = fakeDb({ row: basket({ needCodes: [], items: [{ key: 'k1', kind: 'aide', refId: 'a1', followUp: 'A_PROPOSER' }] }),
      catalogue: [{ ...aide, categories: ['accessibilite'] }, { ...aide, kind: 'demarche', id: 'd1', title: 'Carte de transport', categories: ['transport'] }] });
    expect(await svc.addItem('b1', ctx, { kind: 'demarche', refId: 'd1' }, db, LAB)).toMatchObject({ code: svc.SENSITIVE_REQUIRES_PROTECTED, found: expect.arrayContaining(['HANDICAP']) });
  });
  it('RESOURCE accepts every domain (health included) but never a case', async () => {
    const db = fakeDb({ row: basket({ mode: 'RESOURCE' }), catalogue: [{ ...aide, categories: ['sante'] }] });
    expect(await svc.addItem('b1', ctx, { kind: 'aide', refId: 'a1' }, db, LAB)).toMatchObject({ ok: true });
    expect(await svc.linkCase('b1', ctx, 'c1', fakeDb({ row: basket({ mode: 'RESOURCE' }) }), LAB)).toMatchObject({ code: 'RESOURCE_NO_CASE' });
    expect(await svc.linkCase('b1', ctx, 'c1', fakeDb({ row: basket() }), LAB)).toMatchObject({ code: 'LINK_REQUIRES_PROTECTED' });
  });
});

describe('PROTECTED: only while the protected case work is available', () => {
  it('refused at creation while case management is closed, before any database access', async () => {
    const db = fakeDb();
    const out = await svc.createBasket(ctx, { mode: 'PROTECTED', label: 'Situation X', needCodes: ['SANTE'] }, db, CLOSED);
    expect(out).toMatchObject({ ok: false, status: 503, code: svc.PROTECTED_PATH_UNAVAILABLE, capability: 'pro.case_management' });
    expect(db.calls).toHaveLength(0);
  });
  it('an existing protected selection is not opened while the path is closed', async () => {
    expect(await svc.getBasket('b1', ctx, fakeDb({ row: basket({ mode: 'PROTECTED' }) }), CLOSED)).toMatchObject({ code: svc.PROTECTED_PATH_UNAVAILABLE });
  });
  it('in LAB the label and free-text reasons are sealed with the protected-record purpose (case-note), never in clear', async () => {
    const db = fakeDb({ row: basket({ mode: 'PROTECTED' }) });
    expect(await svc.createBasket(ctx, { mode: 'PROTECTED', label: 'Mme D., MDPH', needCodes: ['HANDICAP'] }, db, LAB)).toMatchObject({ ok: true });
    const ins = db.calls.find((c) => c.text.startsWith('INSERT INTO "ProOrientationBasket"'));
    expect(JSON.stringify(ins.params)).not.toContain('Mme D.');
    const { purposeOfSealed } = await import('../../api/lib/data-keys.js');
    expect(purposeOfSealed(ins.params.find((p) => typeof p === 'string' && p.length > 40))).toBe('case-note');
  });
  it('in HDS narrative mode a label or free text is refused; the selection itself stores no narrative', async () => {
    hoisted.hds = true;
    expect(await svc.createBasket(ctx, { mode: 'PROTECTED', label: 'Mme D.', needCodes: [] }, fakeDb(), LAB)).toMatchObject({ code: 'NARRATIVE_AT_HDS' });
    expect(await svc.createBasket(ctx, { mode: 'PROTECTED', label: '', needCodes: ['SANTE'] }, fakeDb({ row: basket({ mode: 'PROTECTED' }) }), LAB)).toMatchObject({ ok: true });
  });
});

describe('access re-check, reads and retention anchors', () => {
  it('load() re-checks the linked case with the case-record predicate (grant, lapse, art. 18, membership, assignment)', async () => {
    const db = fakeDb({ row: null });
    expect(await svc.getBasket('b1', ctx, db, LAB)).toMatchObject({ ok: false, status: 404 });
    const load = db.calls.find((c) => c.text.includes('FROM "ProOrientationBasket" b WHERE b.id'));
    expect(load.text).toContain('b."caseId" IS NULL OR EXISTS (SELECT 1 FROM "ProCase" lc');
    expect(load.text).toContain('"SharedDossierGrant" g');
    expect(load.text).toContain('"revokedAt" IS NULL');
  });
  it('a read (GET) never touches lastUsedAt nor writes anything', async () => {
    const db = fakeDb({ row: basket({ items: [{ key: 'k1', kind: 'aide', refId: 'a1', followUp: 'A_PROPOSER' }] }) });
    expect(await svc.getBasket('b1', ctx, db, LAB)).toMatchObject({ ok: true });
    expect(db.calls.every((c) => c.text.startsWith('SELECT'))).toBe(true);
    expect(db.calls.some((c) => c.text.includes('lastUsedAt" = now()'))).toBe(false);
  });
  it('a substantive write renews lastUsedAt by compare-and-set; archiving sets archivedAt, reopening clears it', async () => {
    const db = fakeDb({ row: basket() });
    await svc.updateBasket('b1', ctx, { status: 'ARCHIVED' }, db, LAB);
    const upd = db.calls.find((c) => c.text.startsWith('UPDATE "ProOrientationBasket"'));
    expect(upd.text).toContain('"archivedAt" = now()');
    expect(upd.text).toContain('"lastUsedAt" = now()');
    expect(upd.text).toContain('"updatedAt"::text = $');
    const db2 = fakeDb({ row: basket({ status: 'ARCHIVED', archivedAt: STAMP }) });
    await svc.updateBasket('b1', ctx, { status: 'ACTIVE' }, db2, LAB);
    const upd2 = db2.calls.find((c) => c.text.startsWith('UPDATE "ProOrientationBasket"'));
    expect(upd2.text).toMatch(/"archivedAt" = \$\d+/);
    expect(upd2.params).toContain(null);
  });
  it('confirm_need renews lastUsedAt only and is audited; delete removes the row', async () => {
    const db = fakeDb({ row: basket() });
    expect(await svc.confirmNeed('b1', ctx, db, LAB)).toMatchObject({ ok: true });
    expect(db.calls.some((c) => c.text === 'UPDATE "ProOrientationBasket" SET "lastUsedAt" = now() WHERE id = $1')).toBe(true);
    expect(db.calls.find((c) => c.text.startsWith('INSERT INTO "ProAuditLog"')).params).toContain('SELECTION_NEED_CONFIRMED');
    const db2 = fakeDb({ row: basket() });
    expect(await svc.deleteBasket('b1', ctx, db2)).toMatchObject({ ok: true, deleted: true });
    expect(db2.calls.some((c) => c.text.startsWith('DELETE FROM "ProOrientationBasket" WHERE id'))).toBe(true);
  });
  it('the retention keys and the two purge steps exist, decided but not approved, and a run is a dry run by default', () => {
    expect(RETENTION_POLICY.durations.ORIENTATION_BASKET_ACTIVE_DAYS).toMatchObject({ days: 365, ecode: 'P8-SEL' });
    expect(RETENTION_POLICY.durations.ORIENTATION_BASKET_ARCHIVED_DAYS).toMatchObject({ days: 90, ecode: 'P8-SEL' });
    for (const id of D0212_DECIDED_STEP_IDS) {
      expect(RETENTION_POLICY.decidedSteps[id]).toMatchObject({ decidedOn: '2026-12-02' });
      expect(RETENTION_POLICY.approvedSteps[id]).toBeUndefined();
      const step = PURGE_STEPS.find((s) => s.id === id);
      expect(step).toMatchObject({ kind: 'delete', table: 'ProOrientationBasket' });
      expect(step.tables).toEqual(expect.arrayContaining(['ProOrientationBasket', 'LegalHold']));
      // even enabled, pinned and listed by the operator, the step does not execute without its approvedSteps record
      expect(stepWillExecute(RETENTION_POLICY, { GDPR_PURGE_ENABLED: 'true', GDPR_PURGE_POLICY_VERSION: RETENTION_POLICY.version, GDPR_PURGE_APPROVED_STEPS: id }, step)).toBe(false);
    }
    expect(executionGate(RETENTION_POLICY, {}).execute).toBe(false);
  });
});

describe('linked selections: two years after the last contact with the accompanied person (default policy, dry run)', () => {
  const step = PURGE_STEPS.find((x) => x.id === 'orientationBasketsLinkedLastContactDeleted');
  const NOW = new Date('2026-12-02T00:00:00Z');
  const pctx = { now: NOW, cutoff: (/** @type {string} */ k) => new Date(NOW.getTime() - RETENTION_POLICY.durations[k].days * 86_400_000) };
  const recorder = () => { const calls = /** @type {Array<{ text: string, params: unknown[] }>} */ ([]); return { calls, async execute(/** @type {any} */ q) { const r = dialect.sqlToQuery(q); calls.push({ text: r.sql, params: r.params }); return { rows: [{ n: 2 }], rowCount: 2 }; } }; };
  it('the retention key is 730 days (P8-SEL, decided 02/12/2026), the step is decided, not approved, and never executes without its approvedSteps record', () => {
    expect(RETENTION_POLICY.durations.ORIENTATION_BASKET_LINKED_DAYS).toMatchObject({ days: 730, ecode: 'P8-SEL', decidedOn: '2026-12-02' });
    expect(RETENTION_POLICY.durations.ORIENTATION_BASKET_LINKED_DAYS.anchor).toMatch(/ProCaseContact\.occurredAt with attendance HELD/);
    expect(D0212_DECIDED_STEP_IDS).toContain('orientationBasketsLinkedLastContactDeleted');
    expect(RETENTION_POLICY.approvedSteps.orientationBasketsLinkedLastContactDeleted).toBeUndefined();
    expect(step).toMatchObject({ kind: 'delete', table: 'ProOrientationBasket', durationKey: 'ORIENTATION_BASKET_LINKED_DAYS', summaryKey: 'orientation_baskets_linked_last_contact_deleted', ecode: 'P8-SEL' });
    expect(stepWillExecute(RETENTION_POLICY, { GDPR_PURGE_ENABLED: 'true', GDPR_PURGE_POLICY_VERSION: RETENTION_POLICY.version, GDPR_PURGE_APPROVED_STEPS: step.id }, step)).toBe(false);
  });
  it('targets only LINKED selections, anchored on the last HELD contact (else closing, else opening — never updatedAt), keeps held records, deletes only the selection', async () => {
    const db = recorder();
    expect(await step.count(db, pctx)).toBe(2);
    const { text, params } = db.calls[0];
    expect(text).toMatch(/^SELECT count\(\*\)::int AS n FROM "ProOrientationBasket" ob WHERE ob."caseId" IS NOT NULL/);
    expect(text).toContain('GREATEST((SELECT max(cc."occurredAt") FROM "ProCaseContact" cc WHERE cc."caseId" = pc.id AND cc.attendance = \'HELD\'), pc."closedAt", pc."openedAt") < ($1::timestamp + make_interval(days => $2::int - LEAST(');   // R12 SEL2: a structure's shorter duration
    expect(text).not.toMatch(/pc\."updatedAt"/);
    expect(text).toContain('h."recordId" IN (ob.id, ob."structureId", ob."ownerProUserId", ob."caseId")');
    expect(params[0]).toEqual(new Date('2024-12-02T00:00:00Z'));   // 730 days before NOW
    const db2 = recorder();
    await step.run(db2, pctx);
    expect(db2.calls[0].text).toMatch(/^DELETE FROM "ProOrientationBasket" ob WHERE ob."caseId" IS NOT NULL/);
    expect(db2.calls[0].text).not.toMatch(/DELETE FROM "ProCase"/);
  });
});

describe('share into the case: once, and never at the HDS service', () => {
  const linked = (over = {}) => basket({ mode: 'PROTECTED', caseId: 'c1', items: [{ key: 'k1', kind: 'aide', refId: 'a1', followUp: 'A_PROPOSER' }], ...over });
  it('an unchanged selection already transmitted is refused (ALREADY_SHARED), no note, no write', async () => {
    const db = fakeDb({ row: linked({ sharedAt: STAMP, updatedAt: STAMP }) });
    expect(await svc.shareToCase('b1', ctx, {}, db, LAB)).toMatchObject({ ok: false, status: 409, code: svc.ALREADY_SHARED });
    expect(hoisted.addNote).not.toHaveBeenCalled();
    expect(db.calls.some((c) => c.text.startsWith('UPDATE'))).toBe(false);
  });
  it('a concurrent click that loses the claim writes no second note', async () => {
    const db = fakeDb({ row: linked(), on: (t) => (t.includes('RETURNING "sharedAt"') ? { rows: [] } : undefined) });
    expect(await svc.shareToCase('b1', ctx, {}, db, LAB)).toMatchObject({ code: svc.ALREADY_SHARED });
    expect(hoisted.addNote).not.toHaveBeenCalled();
  });
  it('a refused note releases the claim', async () => {
    hoisted.addNote.mockResolvedValue({ ok: false, status: 409, code: 'CASE_CLOSED' });
    const db = fakeDb({ row: linked() });
    expect(await svc.shareToCase('b1', ctx, {}, db, LAB)).toMatchObject({ code: 'CASE_CLOSED' });
    expect(db.calls.some((c) => c.text.startsWith('UPDATE "ProOrientationBasket" SET "sharedAt" = $1'))).toBe(true);
  });
  it('the first transmission posts one citizen note and is audited', async () => {
    hoisted.addNote.mockResolvedValue({ ok: true, note: { id: 'n1' } });
    const db = fakeDb({ row: linked() });
    expect(await svc.shareToCase('b1', ctx, {}, db, LAB)).toMatchObject({ ok: true, shared: true, noteId: 'n1' });
    expect(hoisted.addNote).toHaveBeenCalledTimes(1);
    expect(hoisted.addNote.mock.calls[0][1]).toMatchObject({ visibility: 'CITIZEN' });
    expect(db.calls.find((c) => c.text.startsWith('INSERT INTO "ProAuditLog"')).params).toContain('SELECTION_SHARED');
  });
  it('in HDS narrative mode the share is refused cleanly (SHARE_AT_HDS) before anything is claimed', async () => {
    hoisted.hds = true;
    const db = fakeDb({ row: linked() });
    expect(await svc.shareToCase('b1', ctx, {}, db, LAB)).toMatchObject({ ok: false, status: 422, code: svc.SHARE_AT_HDS });
    expect(hoisted.addNote).not.toHaveBeenCalled();
    expect(db.calls.some((c) => c.text.startsWith('UPDATE'))).toBe(false);
  });
  it('a non-protected selection is never shared', async () => {
    expect(await svc.shareToCase('b1', ctx, {}, fakeDb({ row: basket({ caseId: 'c1' }) }), LAB)).toMatchObject({ code: 'NO_CASE' });
  });
});

describe('end of purpose: access withdrawal, departure, closure', () => {
  it('shred deletes the linked baskets of cases with no live grant and no anchor, narrowed by dossier / organisation', async () => {
    const db = fakeDb({ on: () => ({ rows: [], rowCount: 2 }) });
    expect(await life.shredUnreachableLinkedBaskets(db, { dossierId: 'd1', structureId: 's1' })).toBe(2);
    const { text, params } = db.calls[0];
    expect(text).toMatch(/^DELETE FROM "ProOrientationBasket" b USING "ProCase" c WHERE c.id = b."caseId"/);
    expect(text).toContain('NOT EXISTS (SELECT 1 FROM "SharedDossierGrant" g');
    expect(text).toContain('g."revokedAt" IS NULL');
    expect(text).toContain('NOT EXISTS (SELECT 1 FROM "SharedDiagnostic" ad');
    expect(params).toEqual(expect.arrayContaining(['d1', 's1']));
  });
  it('departure deletes the member’s unlinked non-RESOURCE selections; closure deletes the organisation’s', async () => {
    const db = fakeDb({ on: () => ({ rows: [], rowCount: 1 }) });
    await life.endSelectionsForDeparture(db, 'u9', 's1');
    expect(db.calls[0].text).toContain('b."caseId" IS NULL');
    expect(db.calls[0].text).toContain("COALESCE(to_jsonb(b)->>'mode', 'INDIVIDUAL') <> 'RESOURCE'");
    expect(db.calls[0].params).toEqual(['u9', 's1']);
    await life.endSelectionsForClosedOrganization(db, 's1');
    expect(db.calls[1]).toEqual({ text: 'DELETE FROM "ProOrientationBasket" WHERE "structureId" = $1', params: ['s1'] });
  });
  it('every withdrawal path calls the shred or the end-of-purpose deletion', () => {
    const src = (f) => readFileSync(f, 'utf8');
    expect(src('api/_handlers/public/dossier-grants.js')).toMatch(/shredUnreachableLinkedBaskets/);
    expect(src('api/_services/referrals.js')).toMatch(/shredUnreachableLinkedBaskets/);
    expect(src('api/_services/org-closure.js')).toMatch(/endSelectionsForClosedOrganization/);
    expect(src('api/_handlers/pro/team.js')).toMatch(/endSelectionsForDeparture/);
    expect(src('api/_services/pro-account-admin.js')).toMatch(/endSelectionsForDeparture/);
  });
  it('the expiry reminder targets unlinked active selections once per cycle, with the basket id only', async () => {
    const send = vi.fn(async () => {});
    const db = fakeDb({ on: (t) => (t.includes('JOIN "ProUser" u') ? { rows: [{ id: 'b1', structureId: 's1', ownerProUserId: 'u1' }] } : undefined) });
    expect(await svc.sendExpiryReminders(db, { now: new Date('2026-12-02T00:00:00Z'), send })).toEqual({ due: 1, sent: 1 });
    expect(db.calls[0].text).toContain('b."caseId" IS NULL');
    expect(db.calls[0].text).toContain('n."createdAt" >= b."lastUsedAt"');
    expect(send.mock.calls[0][0]).toMatchObject({ type: 'selection_expiring', to: ['u1'], metadata: { basketId: 'b1' } });
  });
});
