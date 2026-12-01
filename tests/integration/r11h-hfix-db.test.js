/**
 * R11-H (wtHFIX) — AUD-021 remainder on a REAL PostgreSQL (synthetic data and synthetic keys only; skipped without DATABASE_URL):
 *   - key rotation covers the LAB case-document bodies (ProtectedStore): a DRAFT body is re-wrapped to the primary key (new object, old one deleted);
 *     a FINALISED body (frozen by the 0066 trigger) is counted in frozenDocumentBodies and — R12 0070 — re-keyed the same way through the narrowly-scoped
 *     re-wrap (ada.key_rotation), so it opens with the new key alone; a normal UPDATE of its body key is still refused;
 *   - organisation closure erases the LAB INTERNAL drafts (rows, then their bodies after the commit); a finalised document and a draft meant for the
 *     person stay.
 * Run: ADA_TEST_DB=ada_hfix_db_test node …/runint2.mjs tests/integration/r11h-hfix-db.test.js
 */
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';

const hasDatabase = !!process.env.DATABASE_URL;
const T = Date.now().toString(36);
const ID = (k) => `r11hx-${k}-${T}`;
const A = crypto.randomBytes(32).toString('hex'); const B = crypto.randomBytes(32).toString('hex');

/** an in-memory ProtectedStore (same shape: upload / download / delete) */
function memStore() {
  const m = new Map(); let n = 0;
  return { m, upload: async (buf) => { const k = `memstore/${String(++n).padStart(6, "0")}`; m.set(k, Buffer.from(buf)); return k; }, download: async (k) => { if (!m.has(k)) throw new Error('missing'); return m.get(k); }, delete: async (k) => { m.delete(k); } };
}

describe.skipIf(!hasDatabase)('R11-H AUD-021 remainder (real DB)', () => {
  let db; let body; let rot; const store = memStore();
  const ORIG = process.env.ADA_ENCRYPTION_KEY; const ORIG_PREV = process.env.ADA_ENCRYPTION_KEY_PREVIOUS;
  const ring = (primary, previous = []) => { process.env.ADA_ENCRYPTION_KEY = primary; process.env.ADA_ENCRYPTION_KEY_PREVIOUS = previous.join(','); };
  const one = async (q) => (await db.execute(q)).rows[0];
  const version = async (id, docId, { audience, finalised }) => {
    const stored = await body.putBody(ID('case'), id, Buffer.from(JSON.stringify({ answers: { x: 'synthetic' } })), { store });
    await db.execute(sql`INSERT INTO "ProCaseDocumentVersion" (id, "structureId", "documentId", "versionNumber", status, "templateKey", "templateVersion", "prefillProvenance", "bodyStorageKey", "contentSha256", "byteLength", "mimeType", "finalisedAt", "updatedAt")
      VALUES (${id}, ${ID('st')}, ${docId}, 1, ${finalised ? 'FINALISED' : 'DRAFT'}, 'trame.test', '1', ${JSON.stringify([{ kind: 'meta', audience, language: 'fr' }])}::jsonb, ${stored.key}, ${stored.sha256}, ${stored.byteLength}, 'application/json', ${finalised ? new Date() : null}, NOW())`);
    return stored.key;
  };
  const doc = (id) => db.execute(sql`INSERT INTO "ProCaseDocument" (id, "structureId", "caseId", "documentTypeCode", "updatedAt") VALUES (${id}, ${ID('st')}, ${ID('case')}, 'INTERNAL_NOTE', NOW())`);

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    body = await import('../../api/_services/case-document-body.js');
    rot = await import('../../api/_services/key-rotation.js');
    await db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, verification_status, "updatedAt", "createdAt")
      VALUES (${ID('st')}, 'Org fictive', ${ID('st')}, 'association', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['tout_public'], ARRAY['social'], 'actif', 'VERIFIED', NOW(), NOW())`);
    await db.execute(sql`INSERT INTO "SharedDiagnostic" (id, "expiresAt", situation, results, "viewCount", "subjectType") VALUES (${ID('d')}, NOW() + interval '30 days', '{}'::jsonb, '{}'::jsonb, 0, 'CASE_ANCHOR')`);
    await db.execute(sql`INSERT INTO "ProCase" (id, "sharedDiagnosticId", "structureId", status, "updatedAt") VALUES (${ID('case')}, ${ID('d')}, ${ID('st')}, 'IN_PROGRESS', NOW())`);
    ring(A);
    for (const d of ['docA', 'docB', 'docC']) await doc(ID(d));
  }, 60000);
  afterAll(() => { process.env.ADA_ENCRYPTION_KEY = ORIG; if (ORIG_PREV === undefined) delete process.env.ADA_ENCRYPTION_KEY_PREVIOUS; else process.env.ADA_ENCRYPTION_KEY_PREVIOUS = ORIG_PREV; });

  it('key rotation: a draft body is re-wrapped to the primary key; a finalised one is counted (frozen) and re-keyed under 0070', async () => {
    const draftKey = await version(ID('v-draft'), ID('docA'), { audience: 'INTERNAL' });
    const finalKey = await version(ID('v-final'), ID('docB'), { audience: 'INTERNAL', finalised: true });
    ring(B, [A]);
    const dry = await rot.rewrapAll({ protectedStore: store });
    expect(dry.byKind['ProCaseDocumentVersion.body']).toMatchObject({ needing: 2 });
    expect(dry.frozenDocumentBodies).toBe(1);
    const run = await rot.rewrapAll({ apply: true, protectedStore: store });
    expect(run.byKind['ProCaseDocumentVersion.body']).toMatchObject({ updated: 2, failed: 0 });
    const now = (await one(sql`SELECT "bodyStorageKey" k FROM "ProCaseDocumentVersion" WHERE id = ${ID('v-draft')}`)).k;
    expect(now).not.toBe(draftKey); expect(store.m.has(draftKey)).toBe(false);
    ring(B);   // the old key is gone: the re-wrapped draft still opens
    expect(JSON.parse(Buffer.from(await body.getBody(ID('case'), ID('v-draft'), now, { store })).toString('utf8'))).toEqual({ answers: { x: 'synthetic' } });
    ring(B, [A]);
    const status = await rot.rotationStatus({ protectedStore: store });
    expect(status.frozenDocumentBodies).toBe(0);
    expect(status.byKind['ProCaseDocumentVersion.body']).toBeUndefined();
    // R12 0070: the finalised body moved to a new object (old one deleted) and opens with the new key alone; hash and the rest of the row unchanged
    const fin = await one(sql`SELECT "bodyStorageKey" k, "contentSha256" h FROM "ProCaseDocumentVersion" WHERE id = ${ID('v-final')}`);
    expect(fin.k).not.toBe(finalKey); expect(store.m.has(finalKey)).toBe(false);
    ring(B);
    const clear = Buffer.from(await body.getBody(ID('case'), ID('v-final'), fin.k, { store }));
    expect(body.sha256Hex(clear)).toBe(fin.h);
    ring(B, [A]);
    // still frozen otherwise: a normal UPDATE of the body key is refused (no ada.key_rotation)
    const refused = await db.execute(sql`UPDATE "ProCaseDocumentVersion" SET "bodyStorageKey" = ${finalKey} WHERE id = ${ID('v-final')}`).then(() => '', (e) => e?.cause?.code || e?.code || String(e));
    expect(refused).toBe('23000');
  });

  it('closure: LAB INTERNAL drafts are erased (rows and bodies); a finalised document and a draft for the person stay', async () => {
    const internalKey = (await one(sql`SELECT "bodyStorageKey" k FROM "ProCaseDocumentVersion" WHERE id = ${ID('v-draft')}`)).k;
    const citizenKey = await version(ID('v-cit'), ID('docC'), { audience: 'CITIZEN' });
    const { closeCaseworkForTest } = await import('../../api/_services/org-closure.js');
    const out = await db.transaction((tx) => closeCaseworkForTest(tx, ID('st')));
    expect(out.internalDraftsErased).toBe(1);
    expect(out.bodyKeys).toEqual([internalKey]);
    expect(JSON.stringify(out)).not.toContain(internalKey);   // keys never enter the summary / audit details
    expect(await one(sql`SELECT count(*)::int n FROM "ProCaseDocumentVersion" WHERE id = ${ID('v-draft')}`)).toEqual({ n: 0 });
    expect(await one(sql`SELECT count(*)::int n FROM "ProCaseDocument" WHERE id = ${ID('docA')}`)).toEqual({ n: 0 });
    expect(await one(sql`SELECT count(*)::int n FROM "ProCaseDocumentVersion" WHERE id IN (${ID('v-final')}, ${ID('v-cit')})`)).toEqual({ n: 2 });
    for (const k of out.bodyKeys) await body.deleteBody(k, { store });   // what runApproved does after the commit
    expect(store.m.has(internalKey)).toBe(false); expect(store.m.has(citizenKey)).toBe(true);
    const src = (await import('node:fs')).readFileSync(new URL('../../api/_services/org-closure.js', import.meta.url), 'utf8');
    expect(src).toMatch(/for \(const k of result\.bodyKeys\) await deleteBody\(k/);
  });
});
