// @ts-nocheck
/**
 * R12 (03/12/2026, last legal gap of the candidate) — has the structure accepted the « conditions applicables aux structures » version IN FORCE?
 *
 * A structure administrator accepts the conditions once, for the structure, at sign-up (api/_utils/pro-terms.js recordProTermsAcceptance: ConsentLog purpose
 * TERMS_ACCEPTANCE_CONDITIONS_STRUCTURES, « conditions-structures@<version> »). conditions-structures v12 adds the role-3 clauses (GDPR art. 28(3): ADA as the
 * structure's processor for reception counting, collective actions, v2 appointment allocation and the internal organisation). A structure that accepted an
 * earlier version is not bound by them until an administrator accepts again: this module tells whether it must, records the new acceptance and gates the
 * WRITE paths of those four functions.
 *
 *   structureTermsStatus(structureId)   { required, accepted, satisfied }. `required` = the version the approved legal set puts in force
 *       (VITE_LEGAL_DOCS_APPROVED_VERSION, src/config/legal-drafts.js approvedVersionOf) when it is at least REACCEPTANCE_FROM (v12, the first version whose
 *       changes bind the structure to new obligations); otherwise null and `satisfied` without any database read — nothing changes for anyone until the
 *       release that publishes v12. The accepted version is the newest of: the structure's administrators' ConsentLog acceptances (not withdrawn), and the
 *       conditions version accepted with a legal-basis declaration ("StructureLegalBasis".conditionsVersion, D0303 — the same text accepted for the
 *       structure). A database error on the ConsentLog read THROWS (the caller refuses); the optional StructureLegalBasis read only ever adds an acceptance.
 *   requireStructureTerms(ctx)          the gate: { ok: true } or 403 STRUCTURE_TERMS_NOT_ACCEPTED (a member is told to ask an administrator), 503
 *       STRUCTURE_TERMS_UNVERIFIABLE on a database error — fail closed, never opened.
 *   acceptStructureTerms(ctx, body)     an ACTIVE structure administrator, in a session that passed the second factor (whatever PRO_MFA_REQUIRED says, as
 *       the other sensitive professional actions), accepts the version in force: { version } must name it (the version shown on screen). Recorded with the
 *       same recordProTermsAcceptance (conditions-structures only, channel « structure-reaccept ») and journalised in ProAuditLog
 *       (STRUCTURE_TERMS_ACCEPTED: versions only) in one transaction.
 * Reads, exports, deletes and the person-facing sides never depend on it.
 */
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { LEGAL_DRAFTS_STRUCTURES_V12, LEGAL_DRAFT_VERSIONS, approvedVersionOf } from '../../src/config/legal-drafts.js';
import { STRUCTURE_CONDITIONS_PATH } from '../../src/config/legalBasis.js';
import { PRO_TERMS_PURPOSES, recordProTermsAcceptance } from '../_utils/pro-terms.js';

export const STRUCTURE_TERMS_DOCUMENT = 'conditions-structures';
export const STRUCTURE_TERMS_PURPOSE = PRO_TERMS_PURPOSES[STRUCTURE_TERMS_DOCUMENT];
/** the first version that a structure which accepted an earlier one must accept again (role-3 clauses, art. 28(3)). From it on, the version required is
 *  always the NEWEST in force (requiredStructureTermsVersion): R12 T5 v13 (C5 sub-processor changes, C9 end of the connection) is accepted again by a
 *  structure that accepted v12 — pinned by tests/unit/r12-t5-legal-texts.test.js */
export const REACCEPTANCE_FROM = LEGAL_DRAFTS_STRUCTURES_V12;
export const STRUCTURE_TERMS_NOT_ACCEPTED = 'STRUCTURE_TERMS_NOT_ACCEPTED';
export const STRUCTURE_TERMS_UNVERIFIABLE = 'STRUCTURE_TERMS_UNVERIFIABLE';
export const STRUCTURE_TERMS_CHANNEL = 'structure-reaccept';

const NOT_ACCEPTED_MESSAGE = 'Votre structure n’a pas encore accepté la version en vigueur des conditions pour les structures, qui encadrent cette fonction '
  + '(AccesDirectAide y agit comme sous-traitant de la structure, article 28 du RGPD). Demandez à un·e administrateur·rice de la structure de les accepter '
  + 'dans ADA Pro. Rien n’a été enregistré ; la consultation, les exports et les suppressions restent possibles.';
const UNVERIFIABLE_MESSAGE = 'L’acceptance des conditions pour les structures n’a pas pu être vérifiée pour le moment : rien n’a été enregistré. Réessayez plus tard.';

const bad = (code, message, status) => ({ ok: false, status, code, message });
const rank = (v) => LEGAL_DRAFT_VERSIONS.indexOf(String(v || ''));
/** « conditions-structures@v12-2026-12-03 » → « v12-2026-12-03 » (null for another document or an unknown version) */
export const acceptedVersionOf = (ref) => {
  const [id, version] = String(ref || '').split('@');
  return id === STRUCTURE_TERMS_DOCUMENT && rank(version) >= 0 ? version : null;
};
const newest = (versions) => versions.filter(Boolean).reduce((best, v) => (best === null || rank(v) > rank(best) ? v : best), null);

/** the version an existing structure must have accepted, or null when no version from REACCEPTANCE_FROM on is in force @param {Record<string, string | undefined>} [env] */
export function requiredStructureTermsVersion(env = process.env) {
  const inForce = approvedVersionOf(STRUCTURE_TERMS_DOCUMENT, env.VITE_LEGAL_DOCS_APPROVED_VERSION);
  return inForce && rank(inForce) >= rank(REACCEPTANCE_FROM) ? inForce : null;
}

/** does an accepted version cover the required one? */
export const covers = (accepted, required) => required === null || (accepted !== null && rank(accepted) >= rank(required));

/** @returns {Promise<{ required: string | null, accepted: string | null, satisfied: boolean }>} throws on a ConsentLog read error */
export async function structureTermsStatus(structureId, db = defaultDb, env = process.env) {
  const required = requiredStructureTermsVersion(env);
  if (required === null) return { required: null, accepted: null, satisfied: true };
  const sid = String(structureId || '');
  const consents = (await db.execute(sql`SELECT c.policy_version AS ref FROM "ConsentLog" c
    WHERE c.purpose = ${STRUCTURE_TERMS_PURPOSE} AND c.subject_type = 'PRO_USER' AND c.decision IS TRUE AND c.withdrawn_at IS NULL
      AND c.subject_id IN (SELECT u.id FROM "ProUser" u WHERE u."structureId" = ${sid})`)).rows;
  let accepted = newest(consents.map((r) => acceptedVersionOf(r.ref)));
  if (!covers(accepted, required)) {
    // D0303: a legal-basis declaration accepts the same conditions for the structure; absent table (before 0071) or read error = no such acceptance
    try {
      const declared = (await db.execute(sql`SELECT "conditionsVersion" AS ref FROM "StructureLegalBasis" WHERE "structureId" = ${sid}`)).rows;
      accepted = newest([accepted, ...declared.map((r) => acceptedVersionOf(r.ref))]);
    } catch { /* only ever adds an acceptance: ignoring it keeps the gate closed */ }
  }
  return { required, accepted, satisfied: covers(accepted, required) };
}

/**
 * R12.1 (D4-§58-08) — the versioned agreement reference of each organisation for the ADA administrators' card (api/_services/org-lifecycle.js): the
 * newest accepted conditions-structures version under the SAME rules as structureTermsStatus (the structure's own members, not withdrawn, plus a legal-basis
 * declaration), read even when nothing is required (a listed organisation without any acceptance is NOT a contractual participant: accepted null), and
 * `signatoryActive` — a member who accepted is still an ACTIVE structure administrator (false after the signatory's departure: the acceptance stays on
 * record, the card says who must accept again). Two reads for the whole page; read-only.
 * @param {string[]} structureIds @returns {Promise<Map<string, { document: string, required: string | null, accepted: string | null, satisfied: boolean, signatoryActive: boolean }>>}
 */
export async function agreementOverview(structureIds, db = defaultDb, env = process.env) {
  const ids = [...new Set((structureIds || []).map(String))];
  const out = new Map();
  if (!ids.length) return out;
  const required = requiredStructureTermsVersion(env);
  const list = sql.join(ids.map((x) => sql`${x}`), sql`, `);
  const consents = (await db.execute(sql`SELECT u."structureId" AS sid, c.policy_version AS ref, (u.status = 'active' AND upper(u.role) = 'STRUCTURE_ADMIN') AS "activeAdmin"
    FROM "ConsentLog" c JOIN "ProUser" u ON u.id = c.subject_id
    WHERE c.purpose = ${STRUCTURE_TERMS_PURPOSE} AND c.subject_type = 'PRO_USER' AND c.decision IS TRUE AND c.withdrawn_at IS NULL AND u."structureId" IN (${list})`)).rows;
  let declared = [];
  try { declared = (await db.execute(sql`SELECT "structureId" AS sid, "conditionsVersion" AS ref FROM "StructureLegalBasis" WHERE "structureId" IN (${list})`)).rows; } catch { /* before 0071 */ }
  for (const sid of ids) {
    const mine = consents.filter((r) => r.sid === sid);
    const accepted = newest([...mine, ...declared.filter((r) => r.sid === sid)].map((r) => acceptedVersionOf(r.ref)));
    out.set(sid, { document: STRUCTURE_TERMS_DOCUMENT, required, accepted, satisfied: covers(accepted, required),
      signatoryActive: mine.some((r) => r.activeAdmin === true && acceptedVersionOf(r.ref) !== null) });
  }
  return out;
}

/**
 * the gate of a role-3 write @param {{ structureId: string }} ctx
 * @returns {Promise<{ ok: true } | { ok: false, status: number, code: string, message: string, required?: string | null }>}
 */
export async function requireStructureTerms(ctx, db = defaultDb, env = process.env) {
  if (requiredStructureTermsVersion(env) === null) return { ok: true };
  try {
    const s = await structureTermsStatus(ctx?.structureId, db, env);
    return s.satisfied ? { ok: true } : { ...bad(STRUCTURE_TERMS_NOT_ACCEPTED, NOT_ACCEPTED_MESSAGE, 403), required: s.required };
  } catch {
    return bad(STRUCTURE_TERMS_UNVERIFIABLE, UNVERIFIABLE_MESSAGE, 503);
  }
}

/** answers a refusal of requireStructureTerms in the usual { error, code, message } shape @param {any} res @param {any} out */
export const sendStructureTermsRefusal = (res, out) => res.status(out.status).json({ error: out.code, code: out.code, message: out.message, ...(out.required ? { required: out.required } : {}) });

const isAdminRole = (role) => ['structure_admin', 'STRUCTURE_ADMIN'].includes(String(role || ''));

/** GET: the status for the console (any member) @param {{ structureId: string, role: string, mfa?: boolean }} ctx */
export async function structureTermsView(ctx, db = defaultDb, env = process.env) {
  const s = await structureTermsStatus(ctx.structureId, db, env);
  return { ok: true, status: 200, ...s, path: STRUCTURE_CONDITIONS_PATH, canAccept: isAdminRole(ctx.role), mfa: ctx.mfa === true };
}

/**
 * POST { action: 'accept', version } — an active structure administrator with a second-factor session accepts the version in force for the structure.
 * @param {{ userId: string, structureId: string, role: string, mfa?: boolean }} ctx @param {any} body
 */
export async function acceptStructureTerms(ctx, body, db = defaultDb, env = process.env) {
  if (!isAdminRole(ctx.role)) return bad('STRUCTURE_ADMIN_ONLY', 'Seul·e un·e administrateur·rice de la structure, qui la représente, peut accepter les conditions pour les structures.', 403);
  if (ctx.mfa !== true) return bad('PRO_MFA_REQUIRED', 'Reconnectez-vous avec la double authentification pour accepter les conditions au nom de la structure.', 403);
  const required = requiredStructureTermsVersion(env);
  if (required === null) return bad('STRUCTURE_TERMS_NOTHING_TO_ACCEPT', 'Aucune nouvelle version des conditions pour les structures n’est à accepter.', 409);
  if (String(body?.version || '') !== required) return { ...bad('STRUCTURE_TERMS_VERSION_MISMATCH', 'La version affichée n’est plus celle en vigueur : rechargez la page et relisez les conditions.', 409), required };
  const [admin] = (await db.execute(sql`SELECT u.role FROM "ProUser" u WHERE u.id = ${ctx.userId} AND u."structureId" = ${ctx.structureId} AND u.status = 'active' LIMIT 1`)).rows;
  if (!admin || !isAdminRole(admin.role)) return bad('STRUCTURE_ADMIN_ONLY', 'Seul·e un·e administrateur·rice actif·ve de la structure peut accepter les conditions pour les structures.', 403);
  const before = await structureTermsStatus(ctx.structureId, db, env);
  if (before.satisfied) return { ok: true, status: 200, required, accepted: before.accepted, satisfied: true, alreadyAccepted: true };
  await db.transaction(async (tx) => {
    await recordProTermsAcceptance(tx, ctx.userId, 'STRUCTURE_ADMIN', STRUCTURE_TERMS_CHANNEL, { documents: [STRUCTURE_TERMS_DOCUMENT], versions: { [STRUCTURE_TERMS_DOCUMENT]: required } });
    // versions and channel only (the ProAuditLog journal holds codes and ids, never an address)
    const metadata = { document: STRUCTURE_TERMS_DOCUMENT, version: required, previousVersion: before.accepted, channel: STRUCTURE_TERMS_CHANNEL };
    await tx.execute(sql`INSERT INTO "ProAuditLog" (id, "proUserId", action, "entityType", "entityId", metadata, "structureId")
      VALUES (${crypto.randomUUID()}, ${ctx.userId}, 'STRUCTURE_TERMS_ACCEPTED', 'Structure', ${ctx.structureId}, ${JSON.stringify(metadata)}::jsonb, ${ctx.structureId})`);
  });
  return { ok: true, status: 201, required, accepted: required, satisfied: true, alreadyAccepted: false };
}
