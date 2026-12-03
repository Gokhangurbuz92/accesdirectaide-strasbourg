/**
 * R12 P8-SEL (owner decision 02/12/2026, Decision 3) on REAL PostgreSQL (synthetic data only; skipped without DATABASE_URL): the dry-run purge step
 * orientationBasketsLinkedLastContactDeleted counts a selection LINKED to a case whose last contact with the accompanied person is older than
 * ORIENTATION_BASKET_LINKED_DAYS (730), anchored on the last HELD ProCaseContact, else the closing, else the opening — never ProCase.updatedAt. A legal hold
 * on the case keeps it; an independent selection is never counted by this step. Needs migrations 0066 (ProCaseContact) and 0071 (mode).
 * R12 SEL2: a structure that declared its own shorter documented duration (Structure.settings_json.selectionLinkedRetention.days, 30–730) has it applied;
 * a stored value above the default is clamped to 730 (never longer).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, inArray, sql } from 'drizzle-orm';

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now().toString(36);
const id = (k) => `r12lk-${k}-${TS}`;
const DAY = 86_400_000;

describe.skipIf(!hasDatabase)('R12 P8-SEL — linked selections, two years after the last contact (real DB, dry-run step)', () => {
  let db, schema, step, policyDays, RETENTION_POLICY;
  const NOW = new Date();
  const pctx = () => ({ now: NOW, cutoff: (k) => new Date(NOW.getTime() - policyDays(RETENTION_POLICY, k) * DAY) });
  const ago = (days) => new Date(NOW.getTime() - days * DAY);

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    schema = await import('../../src/db/schema.js');
    ({ RETENTION_POLICY, policyDays } = await import('../../api/_services/retention-policy.js'));
    step = (await import('../../api/_handlers/cron/gdpr-purge.js')).PURGE_STEPS.find((s) => s.id === 'orientationBasketsLinkedLastContactDeleted');
    await db.insert(schema.Structure).values({ id: id('s1'), nom: 'Structure synthétique', services: [], publics_accueillis: [], categories_aidees: [], statut: 'actif' });
    await db.insert(schema.ProUser).values({ id: id('pro'), email: `${id('pro')}@example.test`, password_hash: 'synthetic-not-a-hash', role: 'PRO', structureId: id('s1'), status: 'active' });
    await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "updatedAt") VALUES (${id('cit')}, ${`${id('cit')}@example.test`}, 'x', NOW())`);
    // cases: old (opened 3 years ago, last HELD contact 800 days ago), recent (opened 3 years ago, HELD contact 30 days ago, a NO_SHOW one is not a contact),
    // closed (no contact, closed 100 days ago), held (like old, under an ACTIVE legal hold), touched (old contact but updatedAt today: still counted)
    for (const k of ['old', 'recent', 'closed', 'held', 'touched']) {
      await db.insert(schema.SharedDiagnostic).values({ id: id(`d-${k}`), ownerCitizenId: id('cit'), expiresAt: new Date(Date.now() + 30 * DAY), situation: { synthetic: true }, results: {}, viewCount: 0 });
      await db.insert(schema.ProCase).values({ id: id(`c-${k}`), sharedDiagnosticId: id(`d-${k}`), structureId: id('s1'), status: k === 'closed' ? 'CLOSED' : 'IN_PROGRESS',
        assigneeProUserId: id('pro'), openedAt: ago(1100), closedAt: k === 'closed' ? ago(100) : null });
      await db.execute(sql`INSERT INTO "ProOrientationBasket" (id, "structureId", "ownerProUserId", "needCodes", items, "privateEncrypted", mode, "caseId", "lastUsedAt", "createdAt", "updatedAt")
        VALUES (${id(`b-${k}`)}, ${id('s1')}, ${id('pro')}, ARRAY['LOGEMENT']::text[], '[]'::jsonb, 'synthetic-sealed-not-opened', 'PROTECTED', ${id(`c-${k}`)}, ${ago(900)}, ${ago(1000)}, ${ago(900)})`);
    }
    const contact = (k, days, attendance = 'HELD') => db.execute(sql`INSERT INTO "ProCaseContact" (id, "structureId", "caseId", channel, "purposeCode", attendance, "occurredAt")
      VALUES (${id(`cc-${k}-${days}-${attendance}`)}, ${id('s1')}, ${id(`c-${k}`)}, 'PHONE', 'FOLLOW_UP', ${attendance}, ${ago(days)})`);
    await contact('old', 800); await contact('held', 800); await contact('touched', 800);
    await contact('recent', 30); await contact('old', 10, 'NO_SHOW');
    await db.execute(sql`UPDATE "ProCase" SET "updatedAt" = NOW() WHERE id = ${id('c-touched')}`);
    await db.execute(sql`INSERT INTO "LegalHold" (id, "dataCategory", "recordId", "reasonCode", "createdBy", status) VALUES (${id('hold')}, 'ProCase', ${id('c-held')}, 'LITIGATION', 'test', 'ACTIVE')`);
    // R12 SEL2: s2 declared 365 days (cases: last HELD contact 400 days ago → counted, 200 days ago → kept); s3 holds a tampered 5000 (clamped to 730:
    // 800 days → counted, 400 days → kept)
    for (const [sk, days] of [['s2', 365], ['s3', 5000]]) {
      await db.insert(schema.Structure).values({ id: id(sk), nom: `Structure synthétique ${sk}`, services: [], publics_accueillis: [], categories_aidees: [], statut: 'actif',
        settings_json: { selectionLinkedRetention: { days, reference: 'Projet de service synthétique' } } });
      for (const [k, last] of sk === 's2' ? [['a', 400], ['b', 200]] : [['a', 800], ['b', 400]]) {
        const ck = `${sk}${k}`;
        await db.insert(schema.SharedDiagnostic).values({ id: id(`d-${ck}`), ownerCitizenId: id('cit'), expiresAt: new Date(Date.now() + 30 * DAY), situation: { synthetic: true }, results: {}, viewCount: 0 });
        await db.insert(schema.ProCase).values({ id: id(`c-${ck}`), sharedDiagnosticId: id(`d-${ck}`), structureId: id(sk), status: 'IN_PROGRESS', assigneeProUserId: id('pro'), openedAt: ago(1100) });
        await db.execute(sql`INSERT INTO "ProCaseContact" (id, "structureId", "caseId", channel, "purposeCode", attendance, "occurredAt")
          VALUES (${id(`cc-${ck}`)}, ${id(sk)}, ${id(`c-${ck}`)}, 'PHONE', 'FOLLOW_UP', 'HELD', ${ago(last)})`);
        await db.execute(sql`INSERT INTO "ProOrientationBasket" (id, "structureId", "ownerProUserId", "needCodes", items, "privateEncrypted", mode, "caseId", "lastUsedAt", "createdAt", "updatedAt")
          VALUES (${id(`b-${ck}`)}, ${id(sk)}, ${id('pro')}, ARRAY['LOGEMENT']::text[], '[]'::jsonb, 'synthetic-sealed-not-opened', 'PROTECTED', ${id(`c-${ck}`)}, ${ago(900)}, ${ago(1000)}, ${ago(900)})`);
      }
    }
    // ("privateEncrypted" is NOT NULL since 0042: an opaque synthetic value — the step counts rows and never opens it)
    // an independent (unlinked) selection, unused for 900 days: another step's business, never this one's
    await db.execute(sql`INSERT INTO "ProOrientationBasket" (id, "structureId", "ownerProUserId", "needCodes", items, "privateEncrypted", mode, "lastUsedAt", "createdAt", "updatedAt")
      VALUES (${id('b-free')}, ${id('s1')}, ${id('pro')}, ARRAY['LOGEMENT']::text[], '[]'::jsonb, 'synthetic-sealed-not-opened', 'INDIVIDUAL', ${ago(900)}, ${ago(1000)}, ${ago(900)})`);
  }, 60000);

  afterAll(async () => {
    if (!db) return;
    await db.execute(sql`DELETE FROM "LegalHold" WHERE id = ${id('hold')}`);
    const S = ['s1', 's2', 's3'].map(id);
    await db.delete(schema.ProOrientationBasket).where(inArray(schema.ProOrientationBasket.structureId, S));
    await db.execute(sql`DELETE FROM "ProCaseContact" WHERE "structureId" IN (${sql.join(S.map((x) => sql`${x}`), sql`, `)})`);
    await db.delete(schema.ProCase).where(inArray(schema.ProCase.structureId, S));
    await db.delete(schema.SharedDiagnostic).where(inArray(schema.SharedDiagnostic.id, ['old', 'recent', 'closed', 'held', 'touched', 's2a', 's2b', 's3a', 's3b'].map((k) => id(`d-${k}`))));
    await db.execute(sql`DELETE FROM "CitizenUser" WHERE id = ${id('cit')}`);
    await db.delete(schema.ProUser).where(eq(schema.ProUser.structureId, id('s1')));
    await db.delete(schema.Structure).where(inArray(schema.Structure.id, S));
  });

  it('counts exactly the linked selections whose last HELD contact is older than two years (updatedAt never renews; a no-show is not a contact; a hold keeps)', async () => {
    const total = await step.count(db, pctx());
    // the step counts the whole database: compare with the same count after this test's rows are excluded (old + touched are the only new matches)
    const others = Number((await db.execute(sql`SELECT count(*)::int AS n FROM "ProOrientationBasket" ob WHERE ob."structureId" NOT IN (${id('s1')}, ${id('s2')}, ${id('s3')}) AND ob."caseId" IS NOT NULL AND EXISTS (
      SELECT 1 FROM "ProCase" pc WHERE pc.id = ob."caseId" AND GREATEST((SELECT max(cc."occurredAt") FROM "ProCaseContact" cc WHERE cc."caseId" = pc.id AND cc.attendance = 'HELD'), pc."closedAt", pc."openedAt") < ${pctx().cutoff('ORIENTATION_BASKET_LINKED_DAYS')})
      AND NOT EXISTS (SELECT 1 FROM "LegalHold" h WHERE h.status = 'ACTIVE' AND h."recordId" IN (ob.id, ob."structureId", ob."ownerProUserId", ob."caseId"))`)).rows[0].n);
    // s1: b-old, b-touched — not b-recent (contact 30 days ago), b-closed (closed 100 days ago), b-held (legal hold), b-free (unlinked);
    // s2 (declared 365 days): b-s2a (400 days) — not b-s2b (200 days); s3 (stored 5000, clamped to 730): b-s3a (800 days) — not b-s3b (400 days)
    expect(total - others).toBe(4);
  });

  it('R12 SEL2: removing the declared duration of s2 brings back the default (its 400-day selection is no longer counted); 100 days counts both', async () => {
    const before = await step.count(db, pctx());
    await db.execute(sql`UPDATE "Structure" SET settings_json = settings_json - 'selectionLinkedRetention' WHERE id = ${id('s2')}`);
    expect(await step.count(db, pctx())).toBe(before - 1);
    await db.execute(sql`UPDATE "Structure" SET settings_json = jsonb_set(settings_json, '{selectionLinkedRetention}', '{"days": 100}'::jsonb) WHERE id = ${id('s2')}`);
    expect(await step.count(db, pctx())).toBe(before + 1);
    await db.execute(sql`UPDATE "Structure" SET settings_json = jsonb_set(settings_json, '{selectionLinkedRetention}', '{"days": 365}'::jsonb) WHERE id = ${id('s2')}`);
  });

  it('a dry run deletes nothing; the step is decided, not approved', async () => {
    expect(RETENTION_POLICY.approvedSteps[step.id]).toBeUndefined();
    expect((await db.execute(sql`SELECT count(*)::int AS n FROM "ProOrientationBasket" WHERE "structureId" = ${id('s1')}`)).rows[0].n).toBe(6);
    expect((await db.execute(sql`SELECT count(*)::int AS n FROM "ProOrientationBasket" WHERE "structureId" IN (${id('s2')}, ${id('s3')})`)).rows[0].n).toBe(4);
  });
});
