/**
 * R12 (03/12/2026) on REAL PostgreSQL (synthetic data only; skipped without DATABASE_URL): the re-acceptance of the structure conditions in force
 * (api/_services/structure-terms.js). A structure whose administrator accepted v9 at sign-up is refused the role-3 writes once v12 is in force; another
 * structure's acceptance, a member's row of another purpose and a withdrawn acceptance never count; the administrator's re-acceptance writes the
 * ConsentLog proof (CONTRACT_ACCEPTANCE, channel structure-reaccept) and the ProAuditLog row in one transaction and opens the gate; a v12 legal-basis
 * declaration counts as the same acceptance. Nothing is read or required while no version from v12 on is in force.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { inArray, sql } from 'drizzle-orm';

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now().toString(36);
const id = (/** @type {string} */ k) => `r12st-${k}-${TS}`;
const V9 = 'conditions-structures@v9-2026-11-23';
const V12 = 'conditions-structures@v12-2026-12-03';

describe.skipIf(!hasDatabase)('R12 — structure conditions re-acceptance (real DB)', () => {
  /** @type {any} */ let db; /** @type {any} */ let schema; /** @type {any} */ let ST; /** @type {any} */ let AV;
  const admin = { structureId: id('s1'), userId: id('adm'), role: 'structure_admin', mfa: true };
  const consent = (/** @type {string} */ user, /** @type {string} */ ref, extra = {}) => db.insert(schema.ConsentLog).values({ subject_type: 'PRO_USER', subject_id: user,
    purpose: 'TERMS_ACCEPTANCE_CONDITIONS_STRUCTURES', decision: true, policy_version: ref, policy_hash: `${ref}:x`, collection_channel: 'register', guardian_involved: false,
    proof_level: 'CONTRACT_ACCEPTANCE', ...extra });

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    schema = await import('../../src/db/schema.js');
    ST = await import('../../api/_services/structure-terms.js');
    ({ ANNEX_2E_VERSION: AV } = await import('../../src/config/legalBasis.js'));
    for (const s of ['s1', 's2', 's3']) await db.insert(schema.Structure).values({ id: id(s), nom: `Structure synthétique ${s}`, services: [], publics_accueillis: [], categories_aidees: [], statut: 'actif' });
    await db.insert(schema.ProUser).values([
      { id: id('adm'), email: `${id('adm')}@example.test`, password_hash: 'synthetic-not-a-hash', role: 'STRUCTURE_ADMIN', structureId: id('s1'), status: 'active' },
      { id: id('pro'), email: `${id('pro')}@example.test`, password_hash: 'synthetic-not-a-hash', role: 'PRO', structureId: id('s1'), status: 'active' },
      { id: id('adm2'), email: `${id('adm2')}@example.test`, password_hash: 'synthetic-not-a-hash', role: 'STRUCTURE_ADMIN', structureId: id('s2'), status: 'active' },
      { id: id('adm3'), email: `${id('adm3')}@example.test`, password_hash: 'synthetic-not-a-hash', role: 'STRUCTURE_ADMIN', structureId: id('s3'), status: 'active' },
    ]);
    await consent(id('adm'), V9);                                                        // s1: accepted v9 at sign-up
    await consent(id('adm2'), V12);                                                      // s2: already on v12 — never counts for s1
    await consent(id('pro'), V12, { purpose: 'TERMS_ACCEPTANCE_CGU_PROFESSIONNEL' });   // another document
    await consent(id('adm'), V12, { withdrawn_at: new Date() });                        // a withdrawn row
  }, 60000);

  afterEach(() => { vi.unstubAllEnvs(); });
  afterAll(async () => {
    if (!db) return;
    const users = [id('adm'), id('pro'), id('adm2'), id('adm3')];
    await db.execute(sql`DELETE FROM "ConsentLog" WHERE subject_id IN (${sql.join(users.map((u) => sql`${u}`), sql`, `)})`);
    await db.execute(sql`DELETE FROM "ProAuditLog" WHERE "structureId" IN (${id('s1')}, ${id('s2')}, ${id('s3')})`);
    try { await db.execute(sql`DELETE FROM "StructureLegalBasis" WHERE "structureId" IN (${id('s1')}, ${id('s2')}, ${id('s3')})`); } catch { /* before 0071 */ }
    await db.delete(schema.ProUser).where(inArray(schema.ProUser.id, users));
    await db.delete(schema.Structure).where(inArray(schema.Structure.id, [id('s1'), id('s2'), id('s3')]));
  });

  it('nothing from v12 on in force → satisfied for every structure, without a read', async () => {
    vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', V9);
    expect(await ST.structureTermsStatus(id('s3'))).toEqual({ required: null, accepted: null, satisfied: true });
    expect(await ST.requireStructureTerms({ structureId: id('s1') })).toEqual({ ok: true });
  });

  it('v12 in force: s1 (v9; another structure, another document and a withdrawn row do not count) is refused; s2 is not', async () => {
    vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', `${V9},${V12}`);
    expect(await ST.structureTermsStatus(id('s1'))).toEqual({ required: 'v12-2026-12-03', accepted: 'v9-2026-11-23', satisfied: false });
    expect(await ST.requireStructureTerms({ structureId: id('s1') })).toMatchObject({ ok: false, status: 403, code: 'STRUCTURE_TERMS_NOT_ACCEPTED' });
    expect(await ST.requireStructureTerms({ structureId: id('s2') })).toEqual({ ok: true });
  });

  it('the administrator re-accepts: ConsentLog + ProAuditLog, then the gate opens; a second acceptance records nothing', async () => {
    vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', V12);
    const out = await ST.acceptStructureTerms(admin, { action: 'accept', version: 'v12-2026-12-03' });
    expect(out).toMatchObject({ ok: true, status: 201, accepted: 'v12-2026-12-03' });
    const proofs = (await db.execute(sql`SELECT policy_version, collection_channel, proof_level, decision FROM "ConsentLog"
      WHERE subject_id = ${id('adm')} AND collection_channel = 'structure-reaccept'`)).rows;
    expect(proofs).toEqual([{ policy_version: V12, collection_channel: 'structure-reaccept', proof_level: 'CONTRACT_ACCEPTANCE', decision: true }]);
    const journal = (await db.execute(sql`SELECT action, "proUserId", "entityType", "entityId", metadata FROM "ProAuditLog" WHERE "structureId" = ${id('s1')}`)).rows;
    expect(journal).toEqual([{ action: 'STRUCTURE_TERMS_ACCEPTED', proUserId: id('adm'), entityType: 'Structure', entityId: id('s1'),
      metadata: { document: 'conditions-structures', version: 'v12-2026-12-03', previousVersion: 'v9-2026-11-23', channel: 'structure-reaccept' } }]);
    expect(await ST.requireStructureTerms({ structureId: id('s1') })).toEqual({ ok: true });
    expect(await ST.acceptStructureTerms(admin, { action: 'accept', version: 'v12-2026-12-03' })).toMatchObject({ status: 200, alreadyAccepted: true });
    expect((await db.execute(sql`SELECT count(*)::int AS n FROM "ConsentLog" WHERE subject_id = ${id('adm')} AND collection_channel = 'structure-reaccept'`)).rows[0].n).toBe(1);
  });

  it('a member of the structure cannot accept for it', async () => {
    vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', V12);
    expect(await ST.acceptStructureTerms({ ...admin, userId: id('pro'), role: 'pro' }, { action: 'accept', version: 'v12-2026-12-03' })).toMatchObject({ ok: false, code: 'STRUCTURE_ADMIN_ONLY' });
    // the session's role claim is not trusted alone: the database role decides
    expect(await ST.acceptStructureTerms({ ...admin, userId: id('pro') }, { action: 'accept', version: 'v12-2026-12-03' })).toMatchObject({ ok: false, code: 'STRUCTURE_ADMIN_ONLY' });
  });

  it('a v12 legal-basis declaration (D0303) is the same acceptance for the structure', async () => {
    vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', V12);
    expect((await ST.structureTermsStatus(id('s3'))).satisfied).toBe(false);
    await db.execute(sql`INSERT INTO "StructureLegalBasis" (id, "structureId", capability, "legalBasis", "declaredByProUserId", "textVersion", "conditionsVersion", "annexVersion", "acceptedByProUserId")
      VALUES (${id('lb')}, ${id('s3')}, 'pro.outcome_measurement', 'e', ${id('adm3')}, 'v-test', ${V12}, ${AV}, ${id('adm3')})`);
    expect(await ST.structureTermsStatus(id('s3'))).toMatchObject({ accepted: 'v12-2026-12-03', satisfied: true });
  });
});
