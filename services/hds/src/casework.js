// @ts-check
/**
 * R11 phase B — the narrative store of the ADA Pro case work (migration 0003_hds_r11_casework.sql). The main application (Vercel / Neon) keeps the
 * workflow of a case — codes, dates, identifiers — and never receives these texts in a deployed environment (api/_services/casework-narrative.js).
 *
 * Access is bound to ONE case by the ticket's object claim, set by the main API only after its own case rule:
 *   pro      obj = procase:<caseId>:<structureId>:<personId>     the professional may open that case (grant or anchor, membership, assignment) →
 *                                                                 reads every record of the case, writes INTERNAL or CITIZEN records
 *   citizen  obj = procasecit:<caseId>:<structureId>:<personId>  the person owns the case's dossier → reads the CITIZEN records only, writes only
 *                                                                 her own comments on goals (ref goalc:…), always CITIZEN
 *   system   cap hds.erase                                        erases the INTERNAL records of an organisation (closure) or every record of a case
 * A ticket for another case, structure or person reads nothing (« not found »). Records are append-only: one text per row reference.
 * Each text is sealed with its own data key (AAD = case, ref, field), so a copied value does not open elsewhere.
 */
import crypto from 'node:crypto';
import { open, seal, sha256 } from './envelope.js';
import { actorRef, fail, serverLayer, serverOpen, tx } from './service.js';

/** @typedef {import('./service.js').Ctx} Ctx */
/** @typedef {{ sub: string, typ: string, caps: string[], str?: string, role?: string, obj?: string }} Principal */

export const CASE_OBJ = /^(procase|procasecit):([A-Za-z0-9_-]{1,64}):([A-Za-z0-9_-]{1,64}):([A-Za-z0-9_.:-]{1,128})$/;
export const NARRATIVE_REF = /^(contact|goal|goalc|task|note|closure|docc):[A-Za-z0-9-]{8,64}(:[1-9][0-9]{0,4})?$/;   // R11 phase C: docc = the person's comment on a shared document
export const NARRATIVE_MAX = 4000;
const aad = (/** @type {string} */ caseId, /** @type {string} */ ref) => `casework:${caseId}:${ref}`;

/** the case a ticket is bound to, checked against the ticket's own type, structure and subject @param {Principal} p */
export function caseBinding(p) {
  const m = CASE_OBJ.exec(String(p.obj || ''));
  if (!m) return null;
  const [, kind, caseId, structureId, personId] = m;
  if (p.typ === 'pro' && (kind !== 'procase' || p.str !== structureId)) return null;
  if (p.typ === 'citizen' && (kind !== 'procasecit' || p.sub !== personId)) return null;
  if (!['pro', 'citizen'].includes(p.typ)) return null;
  return { caseId, structureId, personId, citizen: p.typ === 'citizen' };
}

/** GET /v1/casework/narratives — the texts of the case the ticket names (a person: the CITIZEN ones) @param {Ctx} ctx @param {Principal} p */
export async function narrativeList(ctx, p) {
  const b = caseBinding(p);
  if (!b) return fail(403, 'TICKET_SCOPE', 'Dossier non autorisé.');
  const r = await ctx.pool.query(`SELECT id, ref, visibility, author_type, body_sealed, kek_id, dek_wrapped, created_at FROM hds.case_narrative
    WHERE case_id = $1 AND structure_id = $2 AND owner_id = $3 ${b.citizen ? "AND visibility = 'CITIZEN'" : ''} ORDER BY created_at LIMIT 1000`, [b.caseId, b.structureId, b.personId]);
  const items = r.rows.map((x) => {
    const body = serverOpen(ctx, x, aad(b.caseId, x.ref))(x.body_sealed, 'body').toString('utf8');
    return { ref: x.ref, visibility: x.visibility, author: x.author_type, at: x.created_at, body };
  });
  return { status: 200, body: { items } };
}

/**
 * POST /v1/casework/narratives { ref, visibility, body } — append one text to the case the ticket names (idempotent: the same text for the same ref is
 * accepted again; another text for an existing ref is refused — a correction is a new record). @param {Ctx} ctx @param {Principal} p @param {any} input
 */
export async function narrativePut(ctx, p, input) {
  const b = caseBinding(p);
  if (!b) return fail(403, 'TICKET_SCOPE', 'Dossier non autorisé.');
  const ref = String(input?.ref || '');
  if (!NARRATIVE_REF.test(ref)) return fail(400, 'INVALID_REF', 'Référence invalide.');
  const text = typeof input?.body === 'string' ? input.body.trim() : '';
  if (!text || text.length > NARRATIVE_MAX) return fail(400, 'INVALID_BODY', `Le texte fait 1 à ${NARRATIVE_MAX} caractères.`);
  if (b.citizen && !ref.startsWith('goalc:') && !ref.startsWith('docc:')) return fail(403, 'TICKET_SCOPE', 'La personne n’écrit ici que ses commentaires sur les objectifs et sur les documents qui lui sont transmis.');
  const visibility = b.citizen ? 'CITIZEN' : input?.visibility === 'CITIZEN' ? 'CITIZEN' : 'INTERNAL';
  const digest = sha256(Buffer.from(text, 'utf8'));
  return tx(ctx.pool, async (c) => {
    const prior = (await c.query('SELECT sha256, structure_id, owner_id FROM hds.case_narrative WHERE case_id = $1 AND ref = $2', [b.caseId, ref])).rows[0];
    if (prior) {
      if (prior.structure_id !== b.structureId || prior.owner_id !== b.personId) return fail(404, 'not_found', 'Dossier introuvable.');
      return prior.sha256 === digest ? { status: 200, body: { ref, replay: true } } : fail(409, 'NARRATIVE_EXISTS', 'Un texte existe déjà pour cet élément : ajoutez un complément plutôt que de le remplacer.');
    }
    const L = serverLayer(ctx, aad(b.caseId, ref));
    await c.query(`INSERT INTO hds.case_narrative (id, structure_id, case_id, owner_id, ref, visibility, author_type, author_ref, body_sealed, sha256, kek_id, dek_wrapped)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`, [crypto.randomUUID(), b.structureId, b.caseId, b.personId, ref, visibility, p.typ, actorRef(p.sub),
      L.seal(Buffer.from(text, 'utf8'), 'body'), digest, L.kekId, L.wrapped]);
    return { status: 201, body: { ref } };
  });
}

/**
 * POST /v1/internal/casework-erase (system, hds.erase) { structureId, caseId?, scope: 'INTERNAL' | 'ALL' } — organisation closure (INTERNAL texts of the
 * organisation) or the deletion of a case (every text of it). Identifiers in, counts out. @param {Ctx} ctx @param {any} input
 */
export async function internalCaseworkErase(ctx, input) {
  const structureId = String(input?.structureId || ''); const caseId = input?.caseId ? String(input.caseId) : null; const scope = input?.scope === 'ALL' ? 'ALL' : 'INTERNAL';
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(structureId) || (caseId && !/^[A-Za-z0-9_-]{1,64}$/.test(caseId))) return fail(400, 'INVALID_INPUT', 'invalid');
  const r = await ctx.pool.query(`DELETE FROM hds.case_narrative WHERE structure_id = $1 ${caseId ? 'AND case_id = $2' : ''} ${scope === 'INTERNAL' ? "AND visibility = 'INTERNAL'" : ''}`,
    caseId ? [structureId, caseId] : [structureId]);
  // R11 phase C: the document bodies follow the same rule (closure: INTERNAL-audience documents; a deleted case: all of them)
  const { eraseDocuments } = await import('./documents.js');
  const documents = await eraseDocuments(ctx.pool, { structureId, caseId, scope });
  return { status: 200, body: { narratives: r.rowCount || 0, documents } };
}

/** erasure of a person (art. 17, called by eraseSubject): every text of the cases about them @param {import('pg').PoolClient} c @param {string} subjectId */
export async function eraseCaseworkOf(c, subjectId) {
  return (await c.query('DELETE FROM hds.case_narrative WHERE owner_id = $1', [subjectId])).rowCount || 0;
}

/** export (art. 15) of a person: the texts written FOR them or BY them (CITIZEN), decrypted (they are not end-to-end encrypted) @param {Ctx} ctx @param {string} subjectId */
export async function exportCaseworkOf(ctx, subjectId) {
  const r = await ctx.pool.query(`SELECT case_id, structure_id, ref, author_type, body_sealed, kek_id, dek_wrapped, created_at FROM hds.case_narrative WHERE owner_id = $1 AND visibility = 'CITIZEN' ORDER BY created_at LIMIT 2000`, [subjectId]);
  return r.rows.map((x) => ({ caseId: x.case_id, structureId: x.structure_id, ref: x.ref, author: x.author_type, at: x.created_at,
    body: serverOpen(ctx, x, aad(x.case_id, x.ref))(x.body_sealed, 'body').toString('utf8') }));
}

// keep the primitives referenced (re-exported for the tests of the AAD binding)
export const _internal = { aad, seal, open };
