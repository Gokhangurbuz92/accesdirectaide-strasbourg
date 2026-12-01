// @ts-check
/**
 * R11 phase C — the bodies of the individual case documents (migration 0004_hds_r11_case_documents.sql). The main application keeps the workflow and the
 * SHA-256; the canonical bytes live here (api/_services/case-document-body.js « hds » mode). Bindings (the ticket's obj claim, set by the main API after its
 * own rules):
 *   pro      obj = procase:<caseId>:<structureId>:<personId>            reads every body of the case; writes a DRAFT body (never a frozen one)
 *   citizen  obj = procasecitdoc:<caseId>:<structureId>:<personId>:<versionId>   reads THAT version only, and only once it is frozen and CITIZEN-audience
 *   system   cap hds.casedoc                                             freezes a body at finalisation and returns its hash; verifies a hash
 * Each body is sealed with its own data key (AAD = case + version), so a copied value does not open elsewhere.
 */
import crypto from 'node:crypto';
import { sha256 } from './envelope.js';
import { caseBinding } from './casework.js';
import { actorRef, fail, serverLayer, serverOpen, tx } from './service.js';

/** @typedef {import('./service.js').Ctx} Ctx */
/** @typedef {{ sub: string, typ: string, caps: string[], str?: string, role?: string, obj?: string }} Principal */

export const DOC_OBJ = /^procasecitdoc:([A-Za-z0-9_-]{1,64}):([A-Za-z0-9_-]{1,64}):([A-Za-z0-9_.:-]{1,128}?):([A-Za-z0-9_-]{8,64})$/;
export const VERSION_ID = /^[A-Za-z0-9_-]{8,64}$/;
export const BODY_MAX = 400_000;
const aad = (/** @type {string} */ caseId, /** @type {string} */ versionId) => `casedoc:${caseId}:${versionId}`;

/** the binding of a ticket for documents: a professional's case binding, or the person's binding to ONE version @param {Principal} p */
export function docBinding(p) {
  if (p.typ === 'pro') { const b = caseBinding(p); return b ? { ...b, versionId: null } : null; }
  if (p.typ === 'citizen') {
    const m = DOC_OBJ.exec(String(p.obj || ''));
    if (!m) return null;
    const [, caseId, structureId, personId, versionId] = m;
    if (p.sub !== personId) return null;
    return { caseId, structureId, personId, versionId, citizen: true };
  }
  return null;
}

/** GET /v1/casework/documents/:versionId — the body (bytes as UTF-8 text), its hash and whether it is frozen @param {Ctx} ctx @param {Principal} p @param {string} versionId */
export async function documentGet(ctx, p, versionId) {
  const b = docBinding(p);
  if (!b || !VERSION_ID.test(versionId) || (b.citizen && b.versionId !== versionId)) return fail(403, 'TICKET_SCOPE', 'Document non autorisé.');
  const r = (await ctx.pool.query('SELECT * FROM hds.case_document_body WHERE version_id = $1 AND case_id = $2 AND structure_id = $3 AND owner_id = $4', [versionId, b.caseId, b.structureId, b.personId])).rows[0];
  if (!r) return fail(404, 'not_found', 'Document introuvable.');
  if (b.citizen && (!r.frozen_at || r.audience !== 'CITIZEN')) return fail(404, 'not_found', 'Document introuvable.');
  const bytes = serverOpen(ctx, r, aad(b.caseId, versionId))(r.body_sealed, 'body');
  if (sha256(bytes) !== r.sha256) return fail(409, 'INTEGRITY_FAILURE', 'Le contenu ne correspond plus à son empreinte.');
  return { status: 200, body: { versionId, body: bytes.toString('utf8'), sha256: r.sha256, byteLength: r.byte_length, frozen: Boolean(r.frozen_at), audience: r.audience } };
}

/**
 * PUT /v1/casework/documents/:versionId { body, audience } — store or replace a DRAFT body (professional of the case only; a frozen body is refused)
 * @param {Ctx} ctx @param {Principal} p @param {string} versionId @param {any} input
 */
export async function documentPut(ctx, p, versionId, input) {
  const b = docBinding(p);
  if (!b || b.citizen || !VERSION_ID.test(versionId)) return fail(403, 'TICKET_SCOPE', 'Document non autorisé.');
  const text = typeof input?.body === 'string' ? input.body : '';
  const bytes = Buffer.from(text, 'utf8');
  if (!bytes.length || bytes.length > BODY_MAX) return fail(400, 'INVALID_BODY', `Le document fait 1 à ${BODY_MAX} octets.`);
  try { const j = JSON.parse(text); if (!j || j.schema !== 'ada.case-document/1') throw new Error('schema'); } catch { return fail(400, 'INVALID_BODY', 'Format de document inconnu.'); }
  const audience = ['INTERNAL', 'CITIZEN', 'PARTNER'].includes(input?.audience) ? input.audience : 'INTERNAL';
  return tx(ctx.pool, async (c) => {
    const prior = (await c.query('SELECT structure_id, case_id, owner_id, frozen_at FROM hds.case_document_body WHERE version_id = $1 FOR UPDATE', [versionId])).rows[0];
    if (prior && (prior.structure_id !== b.structureId || prior.case_id !== b.caseId || prior.owner_id !== b.personId)) return fail(404, 'not_found', 'Document introuvable.');
    if (prior?.frozen_at) return fail(409, 'DOCUMENT_FROZEN', 'Ce document est finalisé : il ne change plus. Une modification est une nouvelle version.');
    const L = serverLayer(ctx, aad(b.caseId, versionId));
    const sealed = L.seal(bytes, 'body'); const digest = sha256(bytes);
    if (prior) await c.query('UPDATE hds.case_document_body SET body_sealed = $2, sha256 = $3, byte_length = $4, kek_id = $5, dek_wrapped = $6, author_ref = $7, audience = $8, updated_at = now() WHERE version_id = $1',
      [versionId, sealed, digest, bytes.length, L.kekId, L.wrapped, actorRef(p.sub), audience]);
    else await c.query(`INSERT INTO hds.case_document_body (version_id, structure_id, case_id, owner_id, audience, body_sealed, sha256, byte_length, kek_id, dek_wrapped, author_ref)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`, [versionId, b.structureId, b.caseId, b.personId, audience, sealed, digest, bytes.length, L.kekId, L.wrapped, actorRef(p.sub)]);
    return { status: prior ? 200 : 201, body: { versionId, sha256: digest, byteLength: bytes.length } };
  });
}

/** POST /v1/internal/casedoc-freeze (system, hds.casedoc) { structureId, caseId, versionId } → { sha256, byteLength } — idempotent @param {Ctx} ctx @param {any} input */
export async function internalFreeze(ctx, input) {
  const q = ids(input);
  if (!q) return fail(400, 'INVALID_INPUT', 'invalid');
  return tx(ctx.pool, async (c) => {
    const r = (await c.query('SELECT sha256, byte_length, frozen_at FROM hds.case_document_body WHERE version_id = $1 AND case_id = $2 AND structure_id = $3 FOR UPDATE', [q.versionId, q.caseId, q.structureId])).rows[0];
    if (!r) return fail(404, 'not_found', 'not found');
    if (!r.frozen_at) await c.query('UPDATE hds.case_document_body SET frozen_at = now() WHERE version_id = $1', [q.versionId]);
    return { status: 200, body: { sha256: r.sha256, byteLength: r.byte_length } };
  });
}

/** POST /v1/internal/casedoc-verify (system, hds.casedoc) — the SHA-256 of the bytes held NOW (recomputed after opening) @param {Ctx} ctx @param {any} input */
export async function internalVerify(ctx, input) {
  const q = ids(input);
  if (!q) return fail(400, 'INVALID_INPUT', 'invalid');
  const r = (await ctx.pool.query('SELECT * FROM hds.case_document_body WHERE version_id = $1 AND case_id = $2 AND structure_id = $3', [q.versionId, q.caseId, q.structureId])).rows[0];
  if (!r) return fail(404, 'not_found', 'not found');
  let actual = null;
  try { actual = sha256(serverOpen(ctx, r, aad(q.caseId, q.versionId))(r.body_sealed, 'body')); } catch { actual = null; }
  return { status: 200, body: { sha256: actual, recorded: r.sha256, frozen: Boolean(r.frozen_at) } };
}

function ids(input) {
  const structureId = String(input?.structureId || ''); const caseId = String(input?.caseId || ''); const versionId = String(input?.versionId || '');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(structureId) || !/^[A-Za-z0-9_-]{1,64}$/.test(caseId) || !VERSION_ID.test(versionId)) return null;
  return { structureId, caseId, versionId };
}

/** erasure of the bodies of an organisation (closure: INTERNAL audience) or of a case (all) — called with the narratives @param {import('pg').PoolClient | import('pg').Pool} c @param {{ structureId: string, caseId?: string | null, scope: string }} q */
export async function eraseDocuments(c, q) {
  const r = await c.query(`DELETE FROM hds.case_document_body WHERE structure_id = $1 ${q.caseId ? 'AND case_id = $2' : ''} ${q.scope === 'INTERNAL' ? "AND audience = 'INTERNAL'" : ''}`,
    q.caseId ? [q.structureId, q.caseId] : [q.structureId]);
  return r.rowCount || 0;
}
/** erasure of a person (art. 17) @param {import('pg').PoolClient} c @param {string} subjectId */
export async function eraseDocumentsOf(c, subjectId) {
  return (await c.query('DELETE FROM hds.case_document_body WHERE owner_id = $1', [subjectId])).rowCount || 0;
}
/** export (art. 15): the FROZEN documents written for the person (CITIZEN audience), as UTF-8 text @param {Ctx} ctx @param {string} subjectId */
export async function exportDocumentsOf(ctx, subjectId) {
  const r = await ctx.pool.query("SELECT * FROM hds.case_document_body WHERE owner_id = $1 AND audience = 'CITIZEN' AND frozen_at IS NOT NULL ORDER BY created_at LIMIT 500", [subjectId]);
  return r.rows.map((x) => ({ caseId: x.case_id, structureId: x.structure_id, versionId: x.version_id, sha256: x.sha256, frozenAt: x.frozen_at,
    body: serverOpen(ctx, x, aad(x.case_id, x.version_id))(x.body_sealed, 'body').toString('utf8') }));
}

export const _internal = { aad, randomId: () => crypto.randomUUID() };
