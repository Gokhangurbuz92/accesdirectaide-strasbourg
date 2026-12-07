/**
 * R12.1 (D4-§58-08, D4-§47-07, D4-§47-10) on REAL PostgreSQL — the versioned agreement reference in the organisation lifecycle seen by ADA administrators
 * (api/_services/org-lifecycle.js listOrganizations → `agreement`, computed by api/_services/structure-terms.js agreementOverview):
 *   - a structure LISTED in the directory (actif, verified, public) with no acceptance of the « conditions applicables aux structures » has
 *     `agreement.accepted === null`: listing is never contractual participation;
 *   - the accepted version is the newest NOT withdrawn acceptance of the structure's own members (another structure's, another document's or a
 *     withdrawn row never count — the same rule as the activation gate requireStructureTerms);
 *   - the signatory is verified: `signatoryActive` says whether a member who accepted is still an ACTIVE structure administrator; after the
 *     administrator is disabled (offboarding) the acceptance stays on record but the card says the signatory left;
 *   - `satisfied` follows the activation gate: false while the version in force (v12 on) is not accepted.
 * Synthetic data only; skipped without DATABASE_URL.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { inArray, sql } from 'drizzle-orm';

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now().toString(36);
const id = (/** @type {string} */ k) => `r121ag-${k}-${TS}`;
const V9 = 'conditions-structures@v9-2026-11-23';
const V12 = 'conditions-structures@v12-2026-12-03';
const Q = `R121AG ${TS}`;

describe.skipIf(!hasDatabase)('R12.1 — agreement references in the organisation lifecycle (real DB)', () => {
  /** @type {any} */ let db; /** @type {any} */ let schema; /** @type {any} */ let LC; /** @type {any} */ let ST;
  const consent = (/** @type {string} */ user, /** @type {string} */ ref, extra = {}) => db.insert(schema.ConsentLog).values({ subject_type: 'PRO_USER', subject_id: user,
    purpose: 'TERMS_ACCEPTANCE_CONDITIONS_STRUCTURES', decision: true, policy_version: ref, policy_hash: `${ref}:x`, collection_channel: 'register', guardian_involved: false,
    proof_level: 'CONTRACT_ACCEPTANCE', ...extra });
  const card = async (/** @type {string} */ k) => (await LC.listOrganizations({ q: Q }, db)).organizations.find((/** @type {any} */ o) => o.id === id(k));

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    schema = await import('../../src/db/schema.js');
    LC = await import('../../api/_services/org-lifecycle.js');
    ST = await import('../../api/_services/structure-terms.js');
    for (const s of ['listed', 'v9', 'v12', 'other']) {
      await db.insert(schema.Structure).values({ id: id(s), nom: `${Q} ${s}`, services: [], publics_accueillis: [], categories_aidees: [], statut: 'actif', verification_status: 'VERIFIED' });
    }
    await db.insert(schema.ProUser).values([
      { id: id('a9'), email: `${id('a9')}@example.test`, password_hash: 'synthetic-not-a-hash', role: 'STRUCTURE_ADMIN', structureId: id('v9'), status: 'active' },
      { id: id('a12'), email: `${id('a12')}@example.test`, password_hash: 'synthetic-not-a-hash', role: 'STRUCTURE_ADMIN', structureId: id('v12'), status: 'active' },
      { id: id('p12'), email: `${id('p12')}@example.test`, password_hash: 'synthetic-not-a-hash', role: 'PRO', structureId: id('v12'), status: 'active' },
      { id: id('ao'), email: `${id('ao')}@example.test`, password_hash: 'synthetic-not-a-hash', role: 'STRUCTURE_ADMIN', structureId: id('other'), status: 'active' },
    ]);
    await consent(id('a9'), V9);
    await consent(id('a9'), V12, { withdrawn_at: new Date() });                          // withdrawn: never counts
    await consent(id('a12'), V12);
    await consent(id('p12'), V12, { purpose: 'TERMS_ACCEPTANCE_CGU_PROFESSIONNEL' });    // another document
    await consent(id('ao'), V12);                                                        // another structure: never counts for « listed »
  }, 60000);

  afterEach(() => { vi.unstubAllEnvs(); });
  afterAll(async () => {
    if (!db) return;
    const users = [id('a9'), id('a12'), id('p12'), id('ao')];
    await db.execute(sql`DELETE FROM "ConsentLog" WHERE subject_id IN (${sql.join(users.map((u) => sql`${u}`), sql`, `)})`);
    await db.delete(schema.ProUser).where(inArray(schema.ProUser.id, users));
    await db.delete(schema.Structure).where(inArray(schema.Structure.id, ['listed', 'v9', 'v12', 'other'].map(id)));
  });

  it('a listed, verified, active structure without any acceptance is not a contractual participant', async () => {
    vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', `${V9},${V12}`);
    const o = await card('listed');
    expect(o.statut).toBe('actif');
    expect(o.agreement).toEqual({ document: 'conditions-structures', required: 'v12-2026-12-03', accepted: null, satisfied: false, signatoryActive: false });
    expect(o.canReceiveNew).toBe(false);   // no active member either
  });

  it('the accepted version is the structure’s own newest non-withdrawn acceptance; satisfied follows the activation gate', async () => {
    vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', `${V9},${V12}`);
    expect((await card('v9')).agreement).toEqual({ document: 'conditions-structures', required: 'v12-2026-12-03', accepted: 'v9-2026-11-23', satisfied: false, signatoryActive: true });
    expect((await card('v12')).agreement).toEqual({ document: 'conditions-structures', required: 'v12-2026-12-03', accepted: 'v12-2026-12-03', satisfied: true, signatoryActive: true });
    // the card agrees with the gate the role-3 writes use
    expect(await ST.requireStructureTerms({ structureId: id('v9') })).toMatchObject({ ok: false, code: 'STRUCTURE_TERMS_NOT_ACCEPTED' });
    expect(await ST.requireStructureTerms({ structureId: id('v12') })).toEqual({ ok: true });
  });

  it('no version from v12 on in force: nothing is required, the accepted version is still shown', async () => {
    vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', V9);
    expect((await card('v9')).agreement).toEqual({ document: 'conditions-structures', required: null, accepted: 'v9-2026-11-23', satisfied: true, signatoryActive: true });
    expect((await card('listed')).agreement).toMatchObject({ required: null, accepted: null, signatoryActive: false });
  });

  it('offboarding: once the administrator who accepted is disabled, the acceptance stays on record and the signatory is shown as gone', async () => {
    vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', `${V9},${V12}`);
    await db.execute(sql`UPDATE "ProUser" SET status = 'disabled' WHERE id = ${id('a12')}`);
    expect((await card('v12')).agreement).toEqual({ document: 'conditions-structures', required: 'v12-2026-12-03', accepted: 'v12-2026-12-03', satisfied: true, signatoryActive: false });
  });
});
