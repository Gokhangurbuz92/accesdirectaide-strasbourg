/**
 * R12 (owner decision 02/12/2026, D-2026-12-02-01) on REAL PostgreSQL (synthetic data only; skipped without DATABASE_URL; needs migration 0071): the
 * controller's legal-basis declaration "StructureLegalBasis" — the CHECKs (capability, art. 6(1) point, LIA when f, art. 9 condition with its reference),
 * one row per structure and capability (an update replaces it), the gate requireLegalBasis per structure (another structure's declaration never counts),
 * the art. 9 requirement of PROTECTED selections, and the cascade with the structure. D0303 (03/12/2026): the acceptance of the current conditions-structures
 * and annex 2E is required to record, stored (versions, accepting administrator, date; NOT NULL), and a stale acceptance closes the gate.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq, inArray, sql } from 'drizzle-orm';

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now().toString(36);
const id = (k) => `r12lb-${k}-${TS}`;

describe.skipIf(!hasDatabase)('R12 — StructureLegalBasis (real DB)', () => {
  let db, schema, LB, TEXT_VERSION, CV, AV;
  const admin = { structureId: id('s1'), userId: id('adm'), role: 'structure_admin' };
  const member = { structureId: id('s1'), userId: id('pro'), role: 'pro' };
  const other = { structureId: id('s2'), userId: id('adm2'), role: 'structure_admin' };
  const raw = (cols) => db.execute(sql`INSERT INTO "StructureLegalBasis" (id, "structureId", capability, "legalBasis", "liaReference", "art9Condition", "art9Reference", "declaredByProUserId", "textVersion", "conditionsVersion", "annexVersion", "acceptedByProUserId")
    VALUES (${id(`raw-${Math.random().toString(36).slice(2)}`)}, ${id('s2')}, ${cols.capability ?? 'pro.outcome_measurement'}, ${cols.legalBasis ?? 'e'}, ${cols.liaReference ?? null}, ${cols.art9Condition ?? null},
      ${cols.art9Reference ?? null}, ${id('adm2')}, 'v-test', ${cols.conditionsVersion === undefined ? CV : cols.conditionsVersion}, ${cols.annexVersion === undefined ? AV : cols.annexVersion}, ${id('adm2')})`);
  const code = async (p) => { try { await p; return ''; } catch (e) { return e?.cause?.code || e?.code || 'ERR'; } };

  beforeAll(async () => {
    // RC-05: the terms a declaration accepts are in force only when the approved legal set puts conditions-structures v12 in force (set explicitly)
    vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', (await import('../../src/config/legal-drafts.js')).LEGAL_DRAFTS_STRUCTURES_V13);
    ({ db } = await import('../../src/db/index.js'));
    schema = await import('../../src/db/schema.js');
    LB = await import('../../api/_services/legal-basis.js');
    ({ LEGAL_BASIS_TEXT_VERSION: TEXT_VERSION, STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION: CV, ANNEX_2E_VERSION: AV } = await import('../../src/config/legalBasis.js'));
    for (const s of ['s1', 's2']) await db.insert(schema.Structure).values({ id: id(s), nom: `Structure synthétique ${s}`, services: [], publics_accueillis: [], categories_aidees: [], statut: 'actif' });
    await db.insert(schema.ProUser).values([
      { id: id('adm'), email: `${id('adm')}@example.test`, password_hash: 'synthetic-not-a-hash', role: 'STRUCTURE_ADMIN', structureId: id('s1'), status: 'active' },
      { id: id('pro'), email: `${id('pro')}@example.test`, password_hash: 'synthetic-not-a-hash', role: 'PRO', structureId: id('s1'), status: 'active' },
      { id: id('adm2'), email: `${id('adm2')}@example.test`, password_hash: 'synthetic-not-a-hash', role: 'STRUCTURE_ADMIN', structureId: id('s2'), status: 'active' },
    ]);
  }, 60000);

  afterAll(async () => {
    vi.unstubAllEnvs();
    if (!db) return;
    await db.execute(sql`DELETE FROM "StructureLegalBasis" WHERE "structureId" IN (${id('s1')}, ${id('s2')})`);
    await db.delete(schema.ProUser).where(inArray(schema.ProUser.structureId, [id('s1'), id('s2')]));
    await db.delete(schema.Structure).where(inArray(schema.Structure.id, [id('s1'), id('s2')]));
  });

  it('the CHECKs refuse an unknown capability or basis, f without LIA, an art. 9 condition without reference (and the reverse), an unknown condition', async () => {
    expect(await code(raw({ capability: 'pro.case_management' }))).toBe('23514');
    expect(await code(raw({ legalBasis: 'a' }))).toBe('23514');
    expect(await code(raw({ legalBasis: 'f' }))).toBe('23514');
    expect(await code(raw({ legalBasis: 'f', liaReference: '  ' }))).toBe('23514');
    expect(await code(raw({ capability: 'pro.orientation_selections', art9Condition: 'h' }))).toBe('23514');
    expect(await code(raw({ capability: 'pro.orientation_selections', art9Reference: 'Réf. 1' }))).toBe('23514');
    expect(await code(raw({ capability: 'pro.orientation_selections', art9Condition: 'z', art9Reference: 'Réf. 1' }))).toBe('23514');
    expect(await code(raw({ legalBasis: 'f', liaReference: 'LIA-1' }))).toBe('');
    expect(await code(raw({ legalBasis: 'c' }))).toBe('23505');   // one row per structure and capability
    expect(await code(raw({ capability: 'pro.orientation_selections', conditionsVersion: null }))).toBe('23502');   // D0303: the acceptance is NOT NULL
    expect(await code(raw({ capability: 'pro.orientation_selections', annexVersion: null }))).toBe('23502');
  });

  it('no declaration → the gate refuses; a member cannot declare; another structure’s declaration never counts', async () => {
    expect(await LB.requireLegalBasis(admin, 'pro.outcome_measurement')).toMatchObject({ ok: false, code: 'LEGAL_BASIS_NOT_RECORDED' });
    expect(await LB.recordDeclaration(member, { capability: 'pro.outcome_measurement', legalBasis: 'e', confirmTextVersion: TEXT_VERSION, conditionsVersion: CV, annexVersion: AV })).toMatchObject({ status: 403 });
    expect(await LB.requireLegalBasis(other, 'pro.outcome_measurement')).toMatchObject({ ok: true });   // s2 declared it above (raw insert)
    expect(await LB.requireLegalBasis(admin, 'pro.outcome_measurement')).toMatchObject({ ok: false });
  });

  it('RC-05: with v12 approved (older than the accepted v13) the declaration is refused TERMS_NOT_IN_FORCE and nothing is written', async () => {
    vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', (await import('../../src/config/legal-drafts.js')).LEGAL_DRAFTS_STRUCTURES_V12);
    try {
      expect(await LB.recordDeclaration(admin, { capability: 'pro.orientation_selections', legalBasis: 'e', confirmTextVersion: TEXT_VERSION, conditionsVersion: CV, annexVersion: AV }))
        .toMatchObject({ ok: false, status: 503, code: 'TERMS_NOT_IN_FORCE' });
      expect((await db.execute(sql`SELECT count(*)::int AS n FROM "StructureLegalBasis" WHERE "structureId" = ${id('s1')}`)).rows[0].n).toBe(0);
    } finally { vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', (await import('../../src/config/legal-drafts.js')).LEGAL_DRAFTS_STRUCTURES_V13); }
  });

  it('an administrator records, then updates in place (one row); the art. 9 condition opens PROTECTED; the author, date and text version are stored', async () => {
    expect(await LB.recordDeclaration(admin, { capability: 'pro.orientation_selections', legalBasis: 'e', confirmTextVersion: TEXT_VERSION })).toMatchObject({ status: 400, code: 'STRUCTURE_TERMS_NOT_ACCEPTED' });
    expect((await db.execute(sql`SELECT count(*)::int AS n FROM "StructureLegalBasis" WHERE "structureId" = ${id('s1')}`)).rows[0].n).toBe(0);
    const first = await LB.recordDeclaration(admin, { capability: 'pro.orientation_selections', legalBasis: 'e', confirmTextVersion: TEXT_VERSION, conditionsVersion: CV, annexVersion: AV });
    expect(first).toMatchObject({ ok: true, status: 201, previous: null });
    expect(await LB.requireLegalBasis(member, 'pro.orientation_selections')).toMatchObject({ ok: true });
    expect(await LB.requireLegalBasis(member, 'pro.orientation_selections', { protectedMode: true })).toMatchObject({ ok: false, code: 'LEGAL_BASIS_ART9_NOT_RECORDED' });
    const second = await LB.recordDeclaration(admin, { capability: 'pro.orientation_selections', legalBasis: 'f', liaReference: 'LIA-2026-04', art9Condition: 'h', art9Reference: 'Secret professionnel L411-3', confirmTextVersion: TEXT_VERSION, conditionsVersion: CV, annexVersion: AV });
    expect(second).toMatchObject({ ok: true, status: 200, previous: { legalBasis: 'e', art9Condition: null } });
    expect(await LB.requireLegalBasis(member, 'pro.orientation_selections', { protectedMode: true })).toMatchObject({ ok: true });
    const rows = (await db.execute(sql`SELECT * FROM "StructureLegalBasis" WHERE "structureId" = ${id('s1')}`)).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ capability: 'pro.orientation_selections', legalBasis: 'f', art9Condition: 'h', declaredByProUserId: id('adm'), textVersion: TEXT_VERSION,
      conditionsVersion: CV, annexVersion: AV, acceptedByProUserId: id('adm') });
    expect(rows[0].declaredAt).toBeTruthy(); expect(rows[0].acceptedAt).toBeTruthy();
    const list = await LB.listDeclarations(member);
    expect(list).toMatchObject({ ok: true, canDeclare: false, declarations: [{ capability: 'pro.orientation_selections', legalBasis: 'f' }] });
    expect(list.declarations[0].declaredByProUserId).toBeUndefined();
  });

  it('D0303: an acceptance of older versions closes the gate until an administrator records the declaration again with the current ones', async () => {
    await db.execute(sql`UPDATE "StructureLegalBasis" SET "annexVersion" = 'annexe-2E-art28-v1-2026-12-02' WHERE "structureId" = ${id('s1')}`);
    expect(await LB.requireLegalBasis(member, 'pro.orientation_selections')).toMatchObject({ ok: false, status: 403, code: 'LEGAL_BASIS_TERMS_NOT_ACCEPTED' });
    expect((await LB.listDeclarations(member)).declarations[0]).toMatchObject({ acceptanceCurrent: false, annexVersion: 'annexe-2E-art28-v1-2026-12-02' });
    const again = await LB.recordDeclaration(admin, { capability: 'pro.orientation_selections', legalBasis: 'f', liaReference: 'LIA-2026-04', art9Condition: 'h', art9Reference: 'Secret professionnel L411-3', confirmTextVersion: TEXT_VERSION, conditionsVersion: CV, annexVersion: AV });
    expect(again).toMatchObject({ ok: true, status: 200, declaration: { acceptanceCurrent: true } });
    expect(await LB.requireLegalBasis(member, 'pro.orientation_selections', { protectedMode: true })).toMatchObject({ ok: true });
  });

  it('the declarations go with their structure (ON DELETE CASCADE)', async () => {
    await db.delete(schema.ProUser).where(eq(schema.ProUser.structureId, id('s2')));
    await db.delete(schema.Structure).where(eq(schema.Structure.id, id('s2')));
    expect((await db.execute(sql`SELECT count(*)::int AS n FROM "StructureLegalBasis" WHERE "structureId" = ${id('s2')}`)).rows[0].n).toBe(0);
  });
});
