// @ts-nocheck
/**
 * PKG-5 / A19 — support / help requests. The public form stores the request (no e-mail provider needed); the text and the optional contact are sealed
 * (data-keys purpose 'support-request') and only an MFA administrator session reads them. A support request is never linked to a dossier, a case or a document:
 * agents answer from what the person wrote, and privacy requests (category PRIVACY) are handed to the privacy console. Every status change is audited.
 *
 * R11 (migration 0067, D4 § 22–25, D3 § 3.7) — the TICKET lifecycle, only where the capability « support.tickets » is open (outside the AIPD until owner
 * item OD-10 approves its privacy line: closed in Production, the LAB runs it) AND the database has 0067. Otherwise the 0026 queue is served unchanged.
 *   - categories COMPLAINT, CORRECTION, SECURITY, TECHNICAL (beside the six public ones); priority LOW / NORMAL / HIGH / URGENT (human, never a delay
 *     promise); a queue role (SUPPORT, PRIVACY, SECURITY, ACCESSIBILITY, CONTENT — never a permission); states AWAITING_REQUESTER and ESCALATED;
 *     reopening (dated); an internal follow-up hint (no SLA, never shown to the requester);
 *   - the reference given to the requester (« S-XXXXXXXXXX »; earlier requests: the first 8 characters of their id);
 *   - independent routing (D3 § 3.7): a COMPLAINT about the person's current professional is handled by the platform only — no structure is told, nothing is
 *     forwarded (support never reaches a structure; the flag makes it explicit in the queue and binds any future forwarding);
 *   - a thread (SupportMessage, append-only): INTERNAL notes and REPLY records (what was answered through the contact the person left; there is no
 *     requester view — no new public exposure). Sealed (context « support-message:<requestId> »); reading it is journaled (ids only).
 *
 * R12.2 (migration 0072, D4-§24-01) — duplicate detection, in ticket mode only and where 0072 is applied. A request sent from a signed-in account (a verified
 * citizen session or an active professional session; never an assisted session) carries a keyed HMAC of that account (requesterKey — pseudonymous, never
 * returned). When the same account already has an OPEN request (not answered or closed) of the same category, made in the last DUPLICATE_WINDOW_DAYS, whose
 * text is similar (deterministic word overlap, no AI), nothing is created: the requester is shown that request's reference and date. If they confirm it
 * is a different request, it is created with "duplicateOf" pointing to the earlier one; support staff see the link and how many other open requests the
 * same account has. Anonymous requests are never compared.
 */
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { AuditLog } from '../../src/db/schema.js';
import { sealText, openText } from '../lib/data-keys.js';
import { capabilityOpen } from '../_utils/capabilities.js';
import { supportDuplicateSchemaInstalled, supportTicketSchemaInstalled } from '../_utils/schema-features.js';
import { env as appEnv } from '../_utils/env.js';

/** the six categories of the public form (0026) */
export const CATEGORIES = ['ACCOUNT', 'BOOKING', 'CONTENT', 'PRIVACY', 'ACCESSIBILITY', 'OTHER'];
/** R11 / 0067: categories of the ticket lifecycle (the public form keeps its six until OD-10 and their translations) */
export const TICKET_CATEGORIES = [...CATEGORIES, 'COMPLAINT', 'CORRECTION', 'SECURITY', 'TECHNICAL'];
const STATUSES = ['OPEN', 'IN_PROGRESS', 'ANSWERED', 'CLOSED'];
export const TICKET_STATUSES = ['OPEN', 'IN_PROGRESS', 'AWAITING_REQUESTER', 'ESCALATED', 'ANSWERED', 'CLOSED'];
export const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
export const ASSIGNEE_ROLES = ['SUPPORT', 'PRIVACY', 'SECURITY', 'ACCESSIBILITY', 'CONTENT'];
export const SUPPORT_TICKETS_CAPABILITY = 'support.tickets';
const VISIBILITIES = ['INTERNAL', 'REPLY'];
const TICKET_FIELDS = ['priority', 'assigneeRole', 'category', 'independentRouting', 'followUpAt'];
const bad = (status, code, message) => ({ ok: false, status, code, message });
const notOpen = () => bad(503, 'CAPABILITY_NOT_OPEN', 'Le suivi détaillé des demandes n’est pas encore ouvert ici : seule la file simple est disponible.');

/** is the ticket lifecycle served here (capability open AND migration 0067 applied) @param {any} db @param {Record<string, string | undefined>} [env] */
export async function ticketMode(db = defaultDb, env = process.env) {
  if (!capabilityOpen(SUPPORT_TICKETS_CAPABILITY, env)) return false;
  return supportTicketSchemaInstalled(db);
}

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** « S-XXXXXXXXXX »: 50 random bits, Crockford base 32 (read over the phone without ambiguity) */
export function newReference() {
  const b = crypto.randomBytes(10);
  return `S-${Array.from(b, (x) => ALPHABET[x & 31]).join('')}`;
}
/** the queue a new ticket goes to (a role, never a permission) @param {string} cat */
export function defaultRole(cat) {
  return { PRIVACY: 'PRIVACY', SECURITY: 'SECURITY', ACCESSIBILITY: 'ACCESSIBILITY', CONTENT: 'CONTENT', CORRECTION: 'CONTENT' }[cat] || 'SUPPORT';
}

/** R12.2: how far back an open request of the same account is compared, and the states that count as still open */
export const DUPLICATE_WINDOW_DAYS = 30;
const OPEN_STATES = ['OPEN', 'IN_PROGRESS', 'AWAITING_REQUESTER', 'ESCALATED'];
const keySecret = () => appEnv.auth?.secret || appEnv.secrets?.jwtSecret || '';
/** the pseudonymous key of a signed-in requester (null when anonymous or no secret) @param {{ kind?: string, id?: string } | null | undefined} requester */
export function requesterKeyOf(requester, secret = keySecret()) {
  const kind = String(requester?.kind || ''); const id = String(requester?.id || '').trim();
  if (!['citizen', 'pro'].includes(kind) || !id || !secret) return null;
  return crypto.createHmac('sha256', String(secret)).update(`ada-support-requester|v1|${kind}:${id}`).digest('hex');
}
/** common short French (and English) words that say nothing about the subject */
const STOP_WORDS = new Set(['les', 'des', 'une', 'pour', 'avec', 'dans', 'sur', 'pas', 'mon', 'mes', 'est', 'sont', 'que', 'qui', 'par', 'plus', 'vous', 'nous',
  'votre', 'vos', 'notre', 'mais', 'ont', 'ete', 'fait', 'faire', 'tres', 'bien', 'aux', 'ces', 'son', 'ses', 'leur', 'cette', 'cet', 'elle', 'ils', 'avoir',
  'etre', 'suis', 'ai', 'bonjour', 'merci', 'the', 'and', 'for', 'you', 'not', 'this', 'that', 'with']);
const wordsOf = (text) => new Set(String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/)
  .filter((w) => w.length >= 3 && !STOP_WORDS.has(w)));
/**
 * Deterministic similarity of two messages (no AI), over their meaningful words (3+ letters, accents, case and common words ignored): the Jaccard index,
 * or — when one text repeats the other with more detail — the overlap with the shorter one (counted from 4 words and 80 % up). @returns {number} 0..1
 */
export function messageSimilarity(a, b) {
  const A = wordsOf(a); const B = wordsOf(b);
  if (!A.size || !B.size) return 0;
  let common = 0; for (const w of A) if (B.has(w)) common += 1;
  const jaccard = common / (A.size + B.size - common);
  const shorter = Math.min(A.size, B.size);
  const overlap = shorter >= 4 ? common / shorter : 0;
  return Math.max(jaccard, overlap >= 0.8 ? overlap : 0);
}
/** at or above this, a request repeats an earlier open one (a false match costs one click: « it is a different request ») */
export const SIMILARITY_THRESHOLD = 0.5;

/** the earlier open request of the same account that this text probably repeats, or null @returns {Promise<{ id: string, reference: string, createdAt: any } | null>} */
export async function findLikelyDuplicate(db, { key, category, text }) {
  if (!key) return null;
  const rows = (await db.execute(sql`SELECT id, COALESCE(reference, left(id, 8)) AS reference, "createdAt", "messageEncrypted" AS m FROM "SupportRequest"
    WHERE "requesterKey" = ${key} AND category = ${category} AND status IN (${sql.join(OPEN_STATES.map((x) => sql`${x}`), sql`, `)})
      AND "createdAt" > NOW() - make_interval(days => ${DUPLICATE_WINDOW_DAYS}) ORDER BY "createdAt" DESC LIMIT 10`)).rows;
  for (const r of rows) {
    let previous = '';
    try { previous = openText(r.m, { purpose: 'support-request', context: `support:${r.id}` }); } catch { continue; }
    if (messageSimilarity(previous, text) >= SIMILARITY_THRESHOLD) return { id: r.id, reference: r.reference, createdAt: r.createdAt };
  }
  return null;
}

/**
 * @param {{ category?: unknown, message?: unknown, contact?: unknown, concernsCurrentProfessional?: unknown, confirmNew?: unknown }} input @param {any} [db]
 * @param {Record<string, string | undefined>} [env] @param {{ requester?: { kind: 'citizen' | 'pro', id: string } | null }} [opts] the signed-in account (set by the
 *   handler from the session, never from the body)
 */
export async function createRequest({ category, message, contact, concernsCurrentProfessional, confirmNew }, db = defaultDb, env = process.env, { requester = null } = {}) {
  const cat = String(category || '').toUpperCase(); const text = String(message || '').trim(); const who = String(contact || '').trim();
  const tickets = await ticketMode(db, env);
  if (!(tickets ? TICKET_CATEGORIES : CATEGORIES).includes(cat)) return bad(400, 'INVALID_CATEGORY', 'Choisissez un type de demande.');
  if (text.length < 10 || text.length > 4000) return bad(400, 'INVALID_MESSAGE', 'Décrivez votre demande (10 à 4000 caractères).');
  if (who.length > 200) return bad(400, 'INVALID_CONTACT', 'Coordonnées trop longues.');
  const id = crypto.randomUUID();
  const sealedMessage = sealText(text, { purpose: 'support-request', context: `support:${id}` });
  const sealedContact = who ? sealText(who, { purpose: 'support-request', context: `support-contact:${id}` }) : null;
  if (!tickets) {
    await db.execute(sql`INSERT INTO "SupportRequest" (id, category, "messageEncrypted", "contactEncrypted", status, "createdAt", "updatedAt")
      VALUES (${id}, ${cat}, ${sealedMessage}, ${sealedContact}, 'OPEN', NOW(), NOW())`);
    return { ok: true, id, reference: id.slice(0, 8), privacy: cat === 'PRIVACY' };
  }
  const reference = newReference();
  const independent = cat === 'COMPLAINT' && concernsCurrentProfessional === true;
  // R12.2 (0072): a signed-in requester's earlier open request on the same subject is shown instead of creating a second one (unless they confirm)
  const key = (await supportDuplicateSchemaInstalled(db)) ? requesterKeyOf(requester) : null;
  const duplicate = key ? await findLikelyDuplicate(db, { key, category: cat, text }) : null;
  if (duplicate && confirmNew !== true) return { ok: true, duplicate: true, existing: { reference: duplicate.reference, createdAt: duplicate.createdAt } };
  if (key) {
    await db.execute(sql`INSERT INTO "SupportRequest" (id, category, "messageEncrypted", "contactEncrypted", status, priority, reference, "assigneeRole", "independentRouting", "requesterKey", "duplicateOf", "createdAt", "updatedAt")
      VALUES (${id}, ${cat}, ${sealedMessage}, ${sealedContact}, 'OPEN', ${cat === 'SECURITY' ? 'HIGH' : 'NORMAL'}, ${reference}, ${defaultRole(cat)}, ${independent}, ${key}, ${duplicate?.id ?? null}, NOW(), NOW())`);
  } else {
    await db.execute(sql`INSERT INTO "SupportRequest" (id, category, "messageEncrypted", "contactEncrypted", status, priority, reference, "assigneeRole", "independentRouting", "createdAt", "updatedAt")
      VALUES (${id}, ${cat}, ${sealedMessage}, ${sealedContact}, 'OPEN', ${cat === 'SECURITY' ? 'HIGH' : 'NORMAL'}, ${reference}, ${defaultRole(cat)}, ${independent}, NOW(), NOW())`);
  }
  return { ok: true, id, reference, privacy: cat === 'PRIVACY', independentRouting: independent, ...(duplicate ? { duplicateOf: duplicate.reference } : {}) };
}

/**
 * R12.1 (D4-§24-01, deterministic support automation — no AI) — the public help pages an agent may point the requester to, by category (paths of
 * src/components/help/helpRoutes.js HELP_ROUTES: pinned by tests/unit/r121-d4-support-ops-governance.test.js). A fixed table: it suggests, it never
 * answers, sends or closes anything.
 */
export const SUPPORT_HELP_PATHS = Object.freeze({
  ACCOUNT: Object.freeze(['/questions-frequentes', '/auth/forgot', '/compte/parametres']),
  BOOKING: Object.freeze(['/guide', '/compte/rendez-vous']),
  CONTENT: Object.freeze(['/sourcesmethode', '/questions-frequentes']),
  PRIVACY: Object.freeze(['/politique-confidentialite', '/securite-et-rgpd']),
  ACCESSIBILITY: Object.freeze(['/accessibilite']),
  OTHER: Object.freeze(['/questions-frequentes', '/guide']),
  COMPLAINT: Object.freeze(['/mentions-legales']),
  CORRECTION: Object.freeze(['/sourcesmethode']),
  SECURITY: Object.freeze(['/securite-et-rgpd']),
  TECHNICAL: Object.freeze(['/questions-frequentes']),
});
const helpPathsOf = (cat) => [...(SUPPORT_HELP_PATHS[cat] || [])];

const routedTo = (r) =>(r.category === 'PRIVACY' ? 'PRIVACY_CONSOLE' : r.independentRouting === true ? 'PLATFORM_ONLY' : null);

export async function listRequests({ status, actor = null, role = null } = {}, db = defaultDb, env = process.env) {
  const tickets = await ticketMode(db, env);
  const known = tickets ? TICKET_STATUSES : STATUSES;
  const st = known.includes(String(status || '').toUpperCase()) ? String(status).toUpperCase() : null;
  const rl = tickets && ASSIGNEE_ROLES.includes(String(role || '').toUpperCase()) ? String(role).toUpperCase() : null;
  // R12.2 (0072): the duplicate link and the number of other open requests of the same account (never the key itself)
  const dup = tickets && (await supportDuplicateSchemaInstalled(db));
  const rows = tickets
    ? (await db.execute(sql`SELECT id, category, "messageEncrypted" AS m, "contactEncrypted" AS c, status, "assignedTo", "resolutionNote", "createdAt", "closedAt",
        priority, COALESCE(reference, left(id, 8)) AS reference, "assigneeRole", "independentRouting", "followUpAt", "reopenedAt",
        (SELECT count(*)::int FROM "SupportMessage" sm WHERE sm."requestId" = r.id) AS "messageCount"
        ${dup ? sql`, (SELECT COALESCE(d.reference, left(d.id, 8)) FROM "SupportRequest" d WHERE d.id = r."duplicateOf") AS "duplicateOfReference",
        CASE WHEN r."requesterKey" IS NULL THEN 0 ELSE (SELECT count(*)::int FROM "SupportRequest" o WHERE o."requesterKey" = r."requesterKey" AND o.id <> r.id
          AND o.status IN (${sql.join(OPEN_STATES.map((x) => sql`${x}`), sql`, `)})) END AS "sameRequesterOpen"` : sql``}
      FROM "SupportRequest" r WHERE ${st ? sql`status = ${st}` : sql`status <> 'CLOSED'`} AND ${rl ? sql`"assigneeRole" = ${rl}` : sql`TRUE`}
      ORDER BY array_position(ARRAY['URGENT', 'HIGH', 'NORMAL', 'LOW'], priority), "createdAt" LIMIT 200`)).rows
    : (await db.execute(sql`SELECT id, category, "messageEncrypted" AS m, "contactEncrypted" AS c, status, "assignedTo", "resolutionNote", "createdAt", "closedAt" FROM "SupportRequest"
    WHERE ${st ? sql`status = ${st}` : sql`status <> 'CLOSED'`} ORDER BY "createdAt" LIMIT 200`)).rows;
  // R12 (A19): opening the sealed messages is journaled — who read which requests (ids only, never their content); no journal row, no decrypted list
  if (rows.length) await db.insert(AuditLog).values({ action: 'SUPPORT_REQUESTS_READ', actor, actor_id: actor, entity: 'SupportRequest', entity_id: null, details: { ids: rows.map((r) => r.id), status: st || 'OPEN' } });
  return { ok: true, tickets, requests: rows.map((r) => ({ id: r.id, category: r.category, status: r.status, assignedTo: r.assignedTo, resolutionNote: r.resolutionNote, createdAt: r.createdAt, closedAt: r.closedAt,
    message: openText(r.m, { purpose: 'support-request', context: `support:${r.id}` }), contact: r.c ? openText(r.c, { purpose: 'support-request', context: `support-contact:${r.id}` }) : null,
    routedTo: routedTo(r), helpPaths: helpPathsOf(r.category),
    ...(tickets ? { reference: r.reference, priority: r.priority, assigneeRole: r.assigneeRole, independentRouting: r.independentRouting === true, followUpAt: r.followUpAt, reopenedAt: r.reopenedAt, messageCount: Number(r.messageCount || 0) } : {}),
    ...(dup ? { duplicateOfReference: r.duplicateOfReference || null, sameRequesterOpen: Number(r.sameRequesterOpen || 0) } : {}) })) };
}

/** the thread of one request (ticket mode; journaled: ids only) */
export async function getThread(id, actor, db = defaultDb, env = process.env) {
  if (!(await ticketMode(db, env))) return notOpen();
  const rid = String(id || '');
  const [req] = (await db.execute(sql`SELECT id FROM "SupportRequest" WHERE id = ${rid}`)).rows;
  if (!req) return bad(404, 'not_found', 'Demande introuvable.');
  const rows = (await db.execute(sql`SELECT id, "authorKind", "authorRef", visibility, "bodySealed", "createdAt" FROM "SupportMessage" WHERE "requestId" = ${rid} ORDER BY "createdAt", id`)).rows;
  await db.insert(AuditLog).values({ action: 'SUPPORT_THREAD_READ', actor, actor_id: actor, entity: 'SupportRequest', entity_id: rid, details: { messages: rows.length } });
  return { ok: true, messages: rows.map((m) => ({ id: m.id, authorKind: m.authorKind, author: m.authorRef, visibility: m.visibility, createdAt: m.createdAt,
    body: openText(m.bodySealed, { purpose: 'support-request', context: `support-message:${rid}` }) })) };
}

/** append one message to the thread (ticket mode): INTERNAL note or REPLY record; sealed; audited without its text */
export async function addMessage(id, { visibility, body }, actor, db = defaultDb, env = process.env) {
  if (!(await ticketMode(db, env))) return notOpen();
  const vis = String(visibility || '').toUpperCase(); const text = String(body || '').trim(); const rid = String(id || '');
  if (!VISIBILITIES.includes(vis)) return bad(400, 'INVALID_VISIBILITY', 'Choisissez « note interne » ou « réponse envoyée ».');
  if (text.length < 1 || text.length > 4000) return bad(400, 'INVALID_MESSAGE', 'Le message doit faire de 1 à 4000 caractères.');
  if (!actor) return bad(401, 'NO_ACTOR', 'Administrateur inconnu.');
  const [req] = (await db.execute(sql`SELECT id, status FROM "SupportRequest" WHERE id = ${rid}`)).rows;
  if (!req) return bad(404, 'not_found', 'Demande introuvable.');
  if (req.status === 'CLOSED') return bad(409, 'REQUEST_CLOSED', 'Demande close : rouvrez-la avant d’ajouter un message.');
  const mid = crypto.randomUUID();
  // AUD-401: "createdAt" is timestamp(3) and the thread is read ORDER BY "createdAt", id — two messages appended within the same millisecond came back in
  // the order of their random ids. Each message now takes a "createdAt" strictly after the latest one of its thread, so the thread keeps the order written.
  await db.execute(sql`INSERT INTO "SupportMessage" (id, "requestId", "authorKind", "authorRef", visibility, "bodySealed", "createdAt")
    VALUES (${mid}, ${rid}, 'ADMIN', ${actor}, ${vis}, ${sealText(text, { purpose: 'support-request', context: `support-message:${rid}` })},
      GREATEST(clock_timestamp()::timestamp(3), (SELECT max(m."createdAt") + interval '1 millisecond' FROM "SupportMessage" m WHERE m."requestId" = ${rid})))`);
  await db.execute(sql`UPDATE "SupportRequest" SET "updatedAt" = NOW() WHERE id = ${rid}`);
  await db.insert(AuditLog).values({ action: 'SUPPORT_MESSAGE_ADDED', actor, actor_id: actor, entity: 'SupportRequest', entity_id: rid, details: { visibility: vis, messageId: mid } });
  return { ok: true, message: { id: mid, visibility: vis } };
}

export async function updateRequest(id, body, actor, db = defaultDb, env = process.env) {
  const { status, resolutionNote, assignToMe } = body || {};
  const tickets = await ticketMode(db, env);
  const wantsTicketFields = TICKET_FIELDS.some((f) => body?.[f] !== undefined);
  if (wantsTicketFields && !tickets) return notOpen();
  const st = String(status || '').toUpperCase();
  if (st && !(tickets ? TICKET_STATUSES : STATUSES).includes(st)) return bad(400, 'INVALID_STATUS', 'Statut invalide.');
  const note = resolutionNote === undefined ? undefined : String(resolutionNote).trim().slice(0, 2000);
  if (st === 'CLOSED' && !note) return bad(400, 'NOTE_REQUIRED', 'Indiquez comment la demande a été traitée.');
  const rid = String(id || '');
  if (!tickets) {
    // R11: a request taken out of CLOSED loses its closing date (the E9b purge counts from closedAt: a reopened request must not be deleted as closed)
    const rows = (await db.execute(sql`UPDATE "SupportRequest" SET status = COALESCE(${st || null}, status), "resolutionNote" = COALESCE(${note ?? null}, "resolutionNote"),
      "assignedTo" = CASE WHEN ${assignToMe === true} THEN ${actor} ELSE "assignedTo" END,
      "closedAt" = CASE WHEN ${st === 'CLOSED'} THEN NOW() WHEN ${Boolean(st) && st !== 'CLOSED'} THEN NULL ELSE "closedAt" END, "updatedAt" = NOW()
      WHERE id = ${rid} RETURNING id, status`)).rows;
    if (!rows.length) return bad(404, 'not_found', 'Demande introuvable.');
    return afterUpdate(rows[0], { status: rows[0].status, assigned: assignToMe === true }, actor, db);
  }
  // ticket fields (validated; undefined = unchanged)
  const pr = body.priority === undefined ? null : String(body.priority).toUpperCase();
  if (pr !== null && !PRIORITIES.includes(pr)) return bad(400, 'INVALID_PRIORITY', 'Priorité invalide.');
  const role = body.assigneeRole === undefined ? undefined : body.assigneeRole === null ? null : String(body.assigneeRole).toUpperCase();
  if (role && !ASSIGNEE_ROLES.includes(role)) return bad(400, 'INVALID_ROLE', 'File invalide.');
  const cat = body.category === undefined ? null : String(body.category).toUpperCase();
  if (cat !== null && !TICKET_CATEGORIES.includes(cat)) return bad(400, 'INVALID_CATEGORY', 'Type de demande invalide.');
  const follow = body.followUpAt === undefined ? undefined : body.followUpAt === null || body.followUpAt === '' ? null : new Date(String(body.followUpAt));
  if (follow instanceof Date && Number.isNaN(follow.getTime())) return bad(400, 'INVALID_DATE', 'Date de rappel invalide.');
  const [cur] = (await db.execute(sql`SELECT id, category, status FROM "SupportRequest" WHERE id = ${rid}`)).rows;
  if (!cur) return bad(404, 'not_found', 'Demande introuvable.');
  const finalCat = cat || cur.category;
  // independent routing belongs to a complaint only; reclassifying a complaint away clears it
  if (body.independentRouting === true && finalCat !== 'COMPLAINT') return bad(400, 'INDEPENDENT_ROUTING_COMPLAINT_ONLY', 'Le traitement indépendant concerne une réclamation.');
  const indep = body.independentRouting === undefined ? (finalCat === 'COMPLAINT' ? undefined : false) : body.independentRouting === true;
  const reopening = st && st !== 'CLOSED' && ['ANSWERED', 'CLOSED'].includes(cur.status) && ['OPEN', 'IN_PROGRESS'].includes(st);
  const rows = (await db.execute(sql`UPDATE "SupportRequest" SET status = COALESCE(${st || null}, status), "resolutionNote" = COALESCE(${note ?? null}, "resolutionNote"),
    "assignedTo" = CASE WHEN ${assignToMe === true} THEN ${actor} ELSE "assignedTo" END,
    "closedAt" = CASE WHEN ${st === 'CLOSED'} THEN NOW() WHEN ${Boolean(st) && st !== 'CLOSED'} THEN NULL ELSE "closedAt" END,
    "reopenedAt" = CASE WHEN ${Boolean(reopening)} THEN NOW() ELSE "reopenedAt" END,
    priority = COALESCE(${pr}, priority), category = COALESCE(${cat}, category),
    "assigneeRole" = CASE WHEN ${role !== undefined} THEN ${role ?? null} ELSE "assigneeRole" END,
    "independentRouting" = CASE WHEN ${indep !== undefined} THEN ${indep === true} ELSE "independentRouting" END,
    "followUpAt" = CASE WHEN ${follow !== undefined} THEN ${follow ?? null}::timestamp ELSE "followUpAt" END,
    "updatedAt" = NOW()
    WHERE id = ${rid} RETURNING id, status, priority, category, "assigneeRole", "independentRouting"`)).rows;
  if (!rows.length) return bad(404, 'not_found', 'Demande introuvable.');
  const r = rows[0];
  return afterUpdate(r, { status: r.status, assigned: assignToMe === true, priority: r.priority, category: r.category, role: r.assigneeRole, independentRouting: r.independentRouting === true, reopened: Boolean(reopening) }, actor, db);
}

async function afterUpdate(row, details, actor, db) {
  await db.insert(AuditLog).values({ action: 'SUPPORT_REQUEST_UPDATED', actor, actor_id: actor, entity: 'SupportRequest', entity_id: row.id, details });
  // A-20: the queue entry of an objection (RGPD art. 21) answered or closed → its row in the rights-request register is completed
  if (['ANSWERED', 'CLOSED'].includes(row.status)) {
    const { completeObjectionOfSupportRequest } = await import('./processing-objection.js');
    await completeObjectionOfSupportRequest(db, row.id);
  }
  return { ok: true, request: { id: row.id, status: row.status } };
}
