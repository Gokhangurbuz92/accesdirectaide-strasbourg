// @ts-nocheck
/**
 * R11-X — directive 03 §7.5 (case review / synthesis meetings) and §7.6 (supervision requests). docs/adr/R11-crosscutting-mechanisms.md.
 * No schema change: everything is a ProTask (0066) plus coded ProCaseEvent rows, ProAuditLog rows and, for the approved summary, a case document of the
 * existing report editor (api/_services/case-documents.js).
 *
 *   SYNTHESIS_MEETING        the meeting: caseId (case meeting) or assigneeKind TEAM + OrgUnit (team meeting); assignee / author = the organiser; dueAt = when;
 *                            completionEvidenceRef = `purpose:<CODE>`; detailSealed = the PREPARATION PACK, sealed under its own context `meeting:<id>`.
 *   SYNTHESIS_PARTICIPATION  one per participant: caseId NULL (the participant never gets the case through it), dependsOnTaskId = the meeting.
 *   decisions' actions       ordinary ProTasks (FOLLOW_UP …) on the case, dependsOnTaskId = the meeting, assigned ONLY to someone who may open the case.
 *   SUPERVISION_REQUEST      caseId NULL, assignee = the supervisor, author = the requester; detailSealed = the excerpt + question + advice (`supervision:<id>`).
 *
 * Rules:
 *   - the pack / excerpt is a SNAPSHOT built on the server from items the AUTHOR may open now (openCaseRecord), chosen one by one; each item keeps its
 *     source ref and time. Never a ProCaseNote, never a document body or vault file (a final document appears as a reference only), never an INTERNAL
 *     contact summary unless that summary is explicitly selected. The client never sends item content: unknown or foreign refs refuse the whole request.
 *   - who reads the pack: the organiser and the participants (meeting); the requester and the supervisor (supervision). An administrator who is neither
 *     reads nothing of it (« l'autorité hiérarchique n'est pas un accès ») — the task row's codes are all the ordinary task list shows. Reading opens
 *     no case: caseRecordAccessSql / taskVisibleSql are unchanged.
 *   - a legitimate participant: an active PRO / STRUCTURE_ADMIN of the SAME structure who may open the case record now or is a current member of the
 *     meeting's unit — never a job title / occupational function alone (AUD-122, owner rule « a function never grants case access »). A supervisor: an active member of the same structure
 *     who is STRUCTURE_ADMIN or MANAGER / COORDINATOR of a unit now (organisational authority recorded by the structure) — never by a function alone (AUD-122).
 *   - storage: the packs exist only in the LAB narrative mode « sealed-row » (casework-narrative.js). Deployed (« hds » / « refused ») a pack, a decision
 *     text, a question or an advice is refused 503 PACK_STORE_UNAVAILABLE (a meeting-bound HDS ticket does not exist yet — open item); the codes-only
 *     workflow (date, purpose, participants, actions without text) still runs.
 *   - every pack read, decision, answer is logged: ProAuditLog (structure's journal, codes and ids only) and, for a case, a ProCaseEvent kind TASK.
 */
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { openText, sealText } from '../lib/data-keys.js';
import { activeMemberSql } from '../_utils/share-access.js';
import { caseworkSchemaInstalled } from '../_utils/schema-features.js';
import { ID, KEY, bad, caseEvent, dateOf, one, openCaseRecord, rows } from './casework.js';
import { narrativeColumn, narrativeState, openNarrative } from './casework-narrative.js';
import { MANAGER_TASK_TYPES, REVIEW_TASK_TYPES, TASK_TYPES } from './casework-tasks.js';

export const MEETING_PURPOSES = Object.freeze(['CASE_REVIEW', 'SYNTHESIS', 'PLAN_REVIEW', 'COORDINATION', 'DIFFICULTY_REVIEW']);
export const ITEM_KINDS = Object.freeze(['goal', 'task', 'contact', 'contact_summary', 'demarche', 'episode', 'document']);
/** what is never selectable, whatever the client sends */
export const NEVER_SHARED = Object.freeze(['note', 'vault', 'file', 'document_body', 'referral_message']);
export const SUMMARY_TRAMES = Object.freeze(['revue_periodique', 'note_coordination']);
export const ACTION_TYPES = Object.freeze(TASK_TYPES.filter((x) => !MANAGER_TASK_TYPES.includes(x) && !['DOCUMENT_REVIEW', 'DOCUMENT_CORRECTION_REQUEST', 'CITIZEN_ACTION'].includes(x)));
export const LIMITS = Object.freeze({ items: 40, participants: 15, decisions: 20, decisionChars: 400, questionChars: 1000, adviceChars: 2000, actions: 20 });
export const PACK_STORE_UNAVAILABLE = 'PACK_STORE_UNAVAILABLE';
const PACK_MESSAGE = 'Le dossier de préparation ne peut pas être conservé sur ce service (stockage protégé non disponible ici) : aucun texte n’a été enregistré. La réunion peut être organisée sans dossier de préparation.';
const packRefused = () => bad(PACK_STORE_UNAVAILABLE, PACK_MESSAGE, 503);
const notFoundMeeting = () => bad('not_found', 'Réunion introuvable.', 404);
const notFoundSupervision = () => bad('not_found', 'Demande introuvable.', 404);
/** the purpose rides in ProTask.completionEvidenceRef (CHECK '^[a-z_]{2,32}:[A-Za-z0-9-]{1,64}$': no underscore after the colon) */
export const purposeRef = (code) => `purpose:${String(code).replace(/_/g, '-')}`;
export const purposeOf = (ref) => String(ref || '').replace(/^purpose:/, '').replace(/-/g, '_');

/* ───────────────────────────────────────────────────────────── pure rules (unit-tested) */

/** an item reference « kind:id » of the closed list, or null */
export function parseItemRef(ref) {
  const m = /^([a-z_]{3,20}):([A-Za-z0-9_-]{1,64})$/.exec(String(ref || ''));
  if (!m || !ITEM_KINDS.includes(m[1])) return null;
  return { kind: m[1], id: m[2] };
}

/** the shareable fields of one item (allow-list per kind; anything else of the source row is dropped) */
export function minimiseItem(kind, row, text = null) {
  const at = (d) => (d ? new Date(d).toISOString() : null);
  switch (kind) {
    case 'goal': return { kind, goalKey: row.goalKey, version: row.version, domainCode: row.domainCode || null, label: text, status: row.status, dueAt: at(row.dueAt), source: { ref: `goal:${row.goalKey}:${row.version}`, at: at(row.createdAt) } };
    case 'task': return { kind, taskTypeCode: row.taskTypeCode, status: row.status, priority: row.priority, dueAt: at(row.dueAt), source: { ref: `task:${row.id}`, at: at(row.updatedAt) } };
    case 'contact': return { kind, occurredAt: at(row.occurredAt), channel: row.channel, purposeCode: row.purposeCode, attendance: row.attendance, durationMinutes: row.durationMinutes ?? null, source: { ref: `contact:${row.id}`, at: at(row.createdAt) } };
    case 'contact_summary': return { kind, occurredAt: at(row.occurredAt), channel: row.channel, purposeCode: row.purposeCode, visibility: row.visibility, summary: text, source: { ref: `contact:${row.id}`, at: at(row.createdAt) } };
    case 'demarche': return { kind, reference: row.sourceRef, dimension: row.dimension, valueCode: row.valueCode, observedAt: at(row.observedAt), source: { ref: `observation:${row.id}`, at: at(row.createdAt) } };
    case 'episode': return { kind, episodeKind: row.kind, status: row.status, openedAt: at(row.openedAt), closedAt: at(row.closedAt), closureReasonCode: row.closureReasonCode || null, source: { ref: `episode:${row.id}`, at: at(row.updatedAt) } };
    case 'document': return { kind, documentType: row.documentTypeCode, versionNumber: row.versionNumber, status: row.status, finalisedAt: at(row.finalisedAt), referenceOnly: true, source: { ref: `document_version:${row.id}`, at: at(row.finalisedAt) } };
    default: return null;
  }
}

/** may this member take part (same structure, active, role, and case access or current membership of the unit — never a function alone, AUD-122) */
export function participantEligible(m) {
  if (!m || !m.sameStructure || !m.active || !['PRO', 'STRUCTURE_ADMIN'].includes(String(m.role || '').toUpperCase())) return { ok: false, reason: 'NOT_A_MEMBER' };
  if (m.canOpenCase) return { ok: true, reason: 'CASE_ACCESS' };
  if (m.unitMember) return { ok: true, reason: 'TEAM_MEMBER' };
  // AUD-122 (owner rule « a job title / function never grants case access »): a confirmed occupational function alone no longer makes a participant
  return { ok: false, reason: 'NO_LEGITIMATE_ROLE' };
}

/** may this member supervise (« autorité » is a role in the organisation; it never opens the case) */
export function supervisorEligible(m) {
  if (!m || !m.sameStructure || !m.active || !['PRO', 'STRUCTURE_ADMIN'].includes(String(m.role || '').toUpperCase())) return { ok: false, reason: 'NOT_A_MEMBER' };
  if (String(m.role).toUpperCase() === 'STRUCTURE_ADMIN') return { ok: true, reason: 'ADMINISTRATOR' };
  if ((m.unitRoles || []).some((r) => r === 'MANAGER' || r === 'COORDINATOR')) return { ok: true, reason: 'UNIT_ROLE' };
  // AUD-122 (owner rule « a function never grants case access »): a confirmed encadrement.* / resp.gestion_equipe function alone no longer qualifies —
  // only the organisational authority the structure recorded (administrator, current unit MANAGER / COORDINATOR)
  return { ok: false, reason: 'NOT_A_SUPERVISOR' };
}

/** a short plain text (markup and control characters removed) */
export function plainText(v, max) {
  return [...String(v ?? '').normalize('NFC')].map((c) => (c.charCodeAt(0) < 32 && c !== '\n' ? ' ' : c)).join('').replace(/<[^>]*>/g, '').replace(/[‪-‮⁦-⁩]/g, '').trim().slice(0, max);
}

const packCtx = (kind, id) => ({ purpose: /** @type {const} */ ('case-note'), context: `${kind}:${id}` });
export const sealPack = (kind, id, pack) => sealText(JSON.stringify(pack), packCtx(kind, id));
export function openPack(kind, id, stored) {
  if (!stored || !String(stored).startsWith('v2:')) return null;
  try { return JSON.parse(openText(String(stored), packCtx(kind, id))); } catch { return null; }
}
const packStoreOk = (env) => narrativeState(env).mode === 'sealed-row';

/* ───────────────────────────────────────────────────────────── shared readers */

const memberCtx = (u) => ({ structureId: u.structureId, userId: u.id, role: String(u.role || '').toUpperCase() });

async function memberOf(db, structureId, id) {
  if (!ID.test(String(id || ''))) return null;
  return one(db, sql`SELECT u.id, u."structureId", upper(u.role) AS role, u.status, p."displayName" FROM "ProUser" u LEFT JOIN "ProProfile" p ON p."proUserId" = u.id WHERE u.id = ${String(id)}`)
    .then((u) => (u ? { ...u, sameStructure: u.structureId === structureId, active: u.status === 'active' } : null));
}
const labelOf = (u) => (u?.displayName && String(u.displayName).trim() ? String(u.displayName).trim().slice(0, 80) : `Membre ${String(u?.id || '').slice(-4)}`);

async function confirmedFunctions(db, structureId, userId) {
  return (await rows(db, sql`SELECT "functionCode" FROM "ProUserFunction" WHERE "structureId" = ${structureId} AND "proUserId" = ${userId} AND "confirmedAt" IS NOT NULL
    AND "validFrom" <= NOW() AND ("validTo" IS NULL OR "validTo" > NOW())`)).map((r) => r.functionCode);
}
async function unitRoles(db, structureId, userId) {
  return (await rows(db, sql`SELECT "roleInUnit", "orgUnitId" FROM "OrgUnitMember" WHERE "structureId" = ${structureId} AND "proUserId" = ${userId} AND "validFrom" <= NOW() AND ("validTo" IS NULL OR "validTo" > NOW())`));
}

/** the facts deciding participation, read from the database */
async function participantFacts(db, ctx, userId, { caseId, orgUnitId }) {
  const u = await memberOf(db, ctx.structureId, userId);
  if (!u) return null;
  const facts = { sameStructure: u.sameStructure, active: u.active, role: u.role, canOpenCase: false, unitMember: false, confirmedFunction: false, user: u };
  if (!u.sameStructure) return facts;
  if (caseId) facts.canOpenCase = Boolean(await openCaseRecord(caseId, memberCtx(u), db));
  const units = await unitRoles(db, ctx.structureId, u.id);
  if (orgUnitId) facts.unitMember = units.some((r) => r.orgUnitId === orgUnitId);
  facts.confirmedFunction = (await confirmedFunctions(db, ctx.structureId, u.id)).length > 0;
  facts.unitRoles = units.map((r) => r.roleInUnit);
  facts.functions = await confirmedFunctions(db, ctx.structureId, u.id);
  return facts;
}

async function audit(db, ctx, action, entityId, metadata = {}) {
  await db.execute(sql`INSERT INTO "ProAuditLog" (id, "proUserId", action, "entityType", "entityId", metadata, "structureId") VALUES (${crypto.randomUUID()}, ${ctx.userId}, ${action}, 'ProTask', ${entityId}, ${JSON.stringify(metadata)}::jsonb, ${ctx.structureId})`);
}

/** the items the author may open, as a minimised snapshot (refs chosen one by one); an unknown / foreign ref refuses everything */
export async function buildSnapshot(db, c, refs, env = process.env) {
  const list = [...new Set((Array.isArray(refs) ? refs : []).map(String))];
  if (list.length > LIMITS.items) return bad('TOO_MANY_ITEMS', `Au plus ${LIMITS.items} éléments.`, 422);
  const items = [];
  for (const raw of list) {
    const r = parseItemRef(raw);
    if (!r) return bad('INVALID_ITEM', 'Élément non partageable.', 422);
    let row = null; let text = null;
    if (r.kind === 'goal') {
      row = await one(db, sql`SELECT * FROM "ProCaseGoal" WHERE "caseId" = ${c.id} AND "goalKey" = ${r.id} ORDER BY version DESC LIMIT 1`);
      if (row) text = openNarrative(c.id, row.labelSealed, env).text;
    } else if (r.kind === 'task') {
      row = await one(db, sql`SELECT * FROM "ProTask" WHERE id = ${r.id} AND "caseId" = ${c.id} AND "structureId" = ${c.structureId}`);
      if (row && (MANAGER_TASK_TYPES.includes(row.taskTypeCode) || REVIEW_TASK_TYPES.includes(row.taskTypeCode))) row = null;
    } else if (r.kind === 'contact' || r.kind === 'contact_summary') {
      row = await one(db, sql`SELECT * FROM "ProCaseContact" WHERE id = ${r.id} AND "caseId" = ${c.id}`);
      if (row && r.kind === 'contact_summary') text = openNarrative(c.id, row.summarySealed, env).text;
    } else if (r.kind === 'demarche') {
      row = await one(db, sql`SELECT * FROM "OutcomeObservation" WHERE id = ${r.id} AND "caseId" = ${c.id} AND dimension IN ('APPLICATION', 'OFFICIAL_RESPONSE')`);
    } else if (r.kind === 'episode') {
      row = await one(db, sql`SELECT * FROM "ProCaseEpisode" WHERE id = ${r.id} AND "caseId" = ${c.id}`);
    } else if (r.kind === 'document') {
      row = await one(db, sql`SELECT v.*, d."documentTypeCode" FROM "ProCaseDocumentVersion" v JOIN "ProCaseDocument" d ON d.id = v."documentId" WHERE v.id = ${r.id} AND d."caseId" = ${c.id} AND v.status IN ('FINALISED', 'SHARED')`);
    }
    if (!row) return bad('INVALID_ITEM', 'Un élément choisi n’appartient pas à ce dossier ou ne peut pas être partagé.', 422);
    items.push({ ref: `${r.kind}:${r.id}`, ...minimiseItem(r.kind, row, text) });
  }
  return { ok: true, items };
}

/** what the author may choose from, with a preview of exactly what each item would share */
export async function selectableItems(caseId, ctx, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env;
  if (!(await caseworkSchemaInstalled(db))) return { ok: true, status: 200, available: false };
  const c = await openCaseRecord(caseId, ctx, db);
  if (!c) return bad('not_found', 'Dossier introuvable.', 404);
  const goals = await rows(db, sql`SELECT DISTINCT ON ("goalKey") "goalKey" FROM "ProCaseGoal" WHERE "caseId" = ${c.id} ORDER BY "goalKey", version DESC`);
  const tasks = await rows(db, sql`SELECT id, "taskTypeCode" FROM "ProTask" WHERE "caseId" = ${c.id} ORDER BY "createdAt" DESC LIMIT 50`);
  const contacts = await rows(db, sql`SELECT id, "summarySealed" IS NOT NULL AS "hasSummary" FROM "ProCaseContact" WHERE "caseId" = ${c.id} ORDER BY "occurredAt" DESC LIMIT 50`);
  const obs = await rows(db, sql`SELECT id FROM "OutcomeObservation" WHERE "caseId" = ${c.id} AND dimension IN ('APPLICATION', 'OFFICIAL_RESPONSE') ORDER BY "observedAt" DESC LIMIT 50`);
  const eps = await rows(db, sql`SELECT id FROM "ProCaseEpisode" WHERE "caseId" = ${c.id} ORDER BY sequence`);
  const docs = await rows(db, sql`SELECT v.id FROM "ProCaseDocumentVersion" v JOIN "ProCaseDocument" d ON d.id = v."documentId" WHERE d."caseId" = ${c.id} AND v.status IN ('FINALISED', 'SHARED') ORDER BY v."finalisedAt" DESC LIMIT 30`);
  const refs = [...goals.map((g) => `goal:${g.goalKey}`), ...tasks.filter((t) => !MANAGER_TASK_TYPES.includes(t.taskTypeCode) && !REVIEW_TASK_TYPES.includes(t.taskTypeCode)).map((t) => `task:${t.id}`),
    ...contacts.map((x) => `contact:${x.id}`), ...contacts.filter((x) => x.hasSummary).map((x) => `contact_summary:${x.id}`), ...obs.map((o) => `demarche:${o.id}`), ...eps.map((e) => `episode:${e.id}`), ...docs.map((d) => `document:${d.id}`)];
  // buildSnapshot caps at LIMITS.items; the preview is built in chunks so every item can be previewed
  const items = [];
  for (let i = 0; i < refs.length; i += LIMITS.items) {
    const part = await buildSnapshot(db, c, refs.slice(i, i + LIMITS.items), env);
    if (part.ok) items.push(...part.items);
  }
  return { ok: true, status: 200, available: true, caseId: c.id, items, packStore: packStoreOk(env) ? 'sealed-row' : narrativeState(env).mode, never: NEVER_SHARED };
}

/* ───────────────────────────────────────────────────────────── meetings */

async function meetingRow(db, ctx, id) {
  if (!ID.test(String(id || ''))) return null;
  return one(db, sql`SELECT * FROM "ProTask" WHERE id = ${String(id)} AND "structureId" = ${ctx.structureId} AND "taskTypeCode" = 'SYNTHESIS_MEETING'`);
}
async function participationsOf(db, meetingId) {
  return rows(db, sql`SELECT id, "assigneeProUserId", status FROM "ProTask" WHERE "dependsOnTaskId" = ${meetingId} AND "taskTypeCode" = 'SYNTHESIS_PARTICIPATION' ORDER BY "createdAt", id`);
}
/**
 * AUD-104: a case pack / excerpt is served only while its AUTHOR may still open the case NOW (same rule as when it was built): a revoked share grant, a
 * restriction of processing (art. 18), the author's departure or the case moving to a colleague withdraw it from every reader.
 * @param {any} db @param {string} structureId @param {string} authorId @param {string | null | undefined} caseId
 */
async function authorStillOpens(db, structureId, authorId, caseId) {
  if (!caseId) return true;
  const u = await memberOf(db, structureId, authorId);
  if (!u || !u.sameStructure || !u.active) return false;
  return Boolean(await openCaseRecord(String(caseId), memberCtx(u), db));
}

/** organiser | participant | null */
async function roleInMeeting(db, ctx, m) {
  if (!(await one(db, sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`))) return null;
  if (m.createdByProUserId === ctx.userId) return 'organiser';
  const p = await one(db, sql`SELECT 1 AS ok FROM "ProTask" WHERE "dependsOnTaskId" = ${m.id} AND "taskTypeCode" = 'SYNTHESIS_PARTICIPATION' AND "assigneeProUserId" = ${ctx.userId} AND status <> 'CANCELLED'`);
  return p ? 'participant' : null;
}

/** candidate participants (or supervisors) of the caller's structure, labels only (no e-mail) */
export async function candidates(ctx, input = {}, deps = {}) {
  const db = deps.db || defaultDb;
  if (!(await caseworkSchemaInstalled(db))) return { ok: true, status: 200, available: false };
  if (!(await one(db, sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`))) return bad('forbidden', 'Accès refusé.', 403);
  const caseId = input.caseId ? String(input.caseId) : null;
  if (caseId && !(await openCaseRecord(caseId, ctx, db))) return bad('not_found', 'Dossier introuvable.', 404);
  const orgUnitId = input.orgUnitId ? String(input.orgUnitId) : null;
  const members = await rows(db, sql`SELECT u.id FROM "ProUser" u WHERE u."structureId" = ${ctx.structureId} AND u.status = 'active' AND upper(u.role) IN ('PRO', 'STRUCTURE_ADMIN') AND u.id <> ${ctx.userId} ORDER BY u."createdAt", u.id LIMIT 200`);
  const out = [];
  for (const m of members) {
    const f = await participantFacts(db, ctx, m.id, { caseId, orgUnitId });
    const part = participantEligible(f); const sup = supervisorEligible(f);
    out.push({ id: m.id, label: labelOf(f.user), participant: part.ok, participantReason: part.reason, supervisor: sup.ok, supervisorReason: sup.reason, canOpenCase: f.canOpenCase });
  }
  const units = await rows(db, sql`SELECT id, name, kind FROM "OrgUnit" WHERE "structureId" = ${ctx.structureId} AND "isActive" ORDER BY name`);
  return { ok: true, status: 200, available: true, members: out, units };
}

/** create a meeting (idempotent on the structure × key) */
export async function createMeeting(ctx, input, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env;
  if (!(await caseworkSchemaInstalled(db))) return bad('CASEWORK_NOT_INSTALLED', 'Le suivi des dossiers n’est pas installé sur ce service.', 503);
  const purpose = String(input?.purposeCode || '');
  if (!MEETING_PURPOSES.includes(purpose)) return bad('INVALID_PURPOSE', 'Objet de réunion inconnu.');
  const at = dateOf(input?.at, { past: 30, future: 400 });
  if (!at) return bad('INVALID_DATE', 'Date de réunion invalide.');
  const key = input?.idempotencyKey ? String(input.idempotencyKey) : null;
  if (key && !KEY.test(key)) return bad('INVALID_KEY', 'Clé de requête invalide.');
  const caseId = input?.caseId ? String(input.caseId) : null;
  const orgUnitId = !caseId && input?.orgUnitId ? String(input.orgUnitId) : null;
  if (!caseId && !orgUnitId) return bad('SCOPE_REQUIRED', 'Une réunion porte sur un dossier ou sur une équipe.');
  const question = plainText(input?.question, LIMITS.questionChars);
  const refs = Array.isArray(input?.items) ? input.items : [];
  if (orgUnitId && refs.length) return bad('ITEMS_NEED_CASE', 'Les éléments d’un dossier se partagent dans une réunion de dossier.', 422);
  if ((refs.length || question) && !packStoreOk(env)) return packRefused();
  const ids = [...new Set((Array.isArray(input?.participantIds) ? input.participantIds : []).map(String))].filter((x) => x !== ctx.userId);
  if (!ids.length) return bad('PARTICIPANTS_REQUIRED', 'Choisissez au moins un ou une participant(e).');
  if (ids.length > LIMITS.participants) return bad('TOO_MANY_PARTICIPANTS', `Au plus ${LIMITS.participants} participants.`, 422);
  return db.transaction(async (tx) => {
    if (!(await one(tx, sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`))) return bad('forbidden', 'Accès refusé.', 403);
    if (key) {
      const replay = await one(tx, sql`SELECT id FROM "ProTask" WHERE "structureId" = ${ctx.structureId} AND "idempotencyKey" = ${key} AND "taskTypeCode" = 'SYNTHESIS_MEETING'`);
      if (replay) return { ok: true, status: 200, replay: true, meetingId: replay.id };
    }
    let c = null;
    if (caseId) { c = await openCaseRecord(caseId, ctx, tx); if (!c) return bad('not_found', 'Dossier introuvable.', 404); }
    if (orgUnitId && !(await one(tx, sql`SELECT 1 AS ok FROM "OrgUnit" WHERE id = ${orgUnitId} AND "structureId" = ${ctx.structureId} AND "isActive"`))) return bad('INVALID_TEAM', 'Équipe inconnue.');
    const refused = [];
    for (const pid of ids) {
      const f = await participantFacts(tx, ctx, pid, { caseId, orgUnitId });
      const e = participantEligible(f);
      if (!e.ok) refused.push({ id: pid, reason: f && !f.sameStructure ? 'NOT_A_MEMBER' : e.reason });
    }
    // nothing is written when one participant is not legitimate (another structure's member answers the same as an unknown id)
    if (refused.length) return { ok: false, status: 422, code: 'PARTICIPANT_NOT_ELIGIBLE', message: 'Une personne choisie ne peut pas participer à cette réunion.', refused: refused.map((r) => ({ id: r.id, reason: r.reason })) };
    const id = crypto.randomUUID();
    let detail = null;
    if (c && (refs.length || question)) {
      const snap = await buildSnapshot(tx, c, refs, env);
      if (!snap.ok) return snap;
      detail = sealPack('meeting', id, { v: 1, kind: 'meeting', caseId: c.id, purposeCode: purpose, question: question || null, items: snap.items, preparedAt: new Date().toISOString(), preparedBy: ctx.userId, decisions: [] });
    } else if (question) {
      detail = sealPack('meeting', id, { v: 1, kind: 'meeting', caseId: null, purposeCode: purpose, question, items: [], preparedAt: new Date().toISOString(), preparedBy: ctx.userId, decisions: [] });
    }
    const ins = await rows(tx, sql`INSERT INTO "ProTask" (id, "structureId", "caseId", "taskTypeCode", "detailSealed", "assigneeKind", "assigneeProUserId", "assigneeOrgUnitId", status, priority, "dueAt", "createdByProUserId", "completionEvidenceRef", "idempotencyKey", "updatedAt")
      VALUES (${id}, ${ctx.structureId}, ${c?.id || null}, 'SYNTHESIS_MEETING', ${detail}, ${orgUnitId ? 'TEAM' : 'PROFESSIONAL'}, ${orgUnitId ? null : ctx.userId}, ${orgUnitId}, 'OPEN', 'NORMAL', ${at}, ${ctx.userId}, ${purposeRef(purpose)}, ${key}, NOW())
      ON CONFLICT DO NOTHING RETURNING id`);
    if (!ins.length) { const again = await one(tx, sql`SELECT id FROM "ProTask" WHERE "structureId" = ${ctx.structureId} AND "idempotencyKey" = ${key}`); return { ok: true, status: 200, replay: true, meetingId: again?.id }; }
    for (const pid of ids) {
      await tx.execute(sql`INSERT INTO "ProTask" (id, "structureId", "taskTypeCode", "assigneeKind", "assigneeProUserId", status, priority, "dueAt", "dependsOnTaskId", "createdByProUserId", "updatedAt")
        VALUES (${crypto.randomUUID()}, ${ctx.structureId}, 'SYNTHESIS_PARTICIPATION', 'PROFESSIONAL', ${pid}, 'OPEN', 'NORMAL', ${at}, ${id}, ${ctx.userId}, NOW())`);
    }
    if (c) await caseEvent(tx, c, ctx, 'TASK', null, 'SYNTHESIS_MEETING');
    await audit(tx, ctx, 'CASE_REVIEW_MEETING_CREATED', id, { purpose, participants: ids.length, items: refs.length, caseMeeting: Boolean(c) });
    return { ok: true, status: 201, meetingId: id, pack: detail ? 'sealed-row' : 'none' };
  });
}

/** my meetings (organiser or participant) and supervision requests (requester or supervisor): codes, dates and labels only */
export async function overview(ctx, deps = {}) {
  const db = deps.db || defaultDb;
  if (!(await caseworkSchemaInstalled(db))) return { ok: true, status: 200, available: false };
  if (!(await one(db, sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`))) return bad('forbidden', 'Accès refusé.', 403);
  const meetings = await rows(db, sql`SELECT m.id, m."caseId", m."assigneeOrgUnitId" AS "orgUnitId", m.status, m."dueAt" AS at, m."completionEvidenceRef" AS purpose, m."createdByProUserId" AS organiser, m."detailSealed" IS NOT NULL AS "hasPack", m."updatedAt"
    FROM "ProTask" m WHERE m."structureId" = ${ctx.structureId} AND m."taskTypeCode" = 'SYNTHESIS_MEETING'
      AND (m."createdByProUserId" = ${ctx.userId} OR EXISTS (SELECT 1 FROM "ProTask" p WHERE p."dependsOnTaskId" = m.id AND p."taskTypeCode" = 'SYNTHESIS_PARTICIPATION' AND p."assigneeProUserId" = ${ctx.userId} AND p.status <> 'CANCELLED'))
    ORDER BY m."dueAt" DESC LIMIT 100`);
  const sup = await rows(db, sql`SELECT id, status, "assigneeProUserId" AS supervisor, "createdByProUserId" AS requester, "createdAt", "completedAt" FROM "ProTask"
    WHERE "structureId" = ${ctx.structureId} AND "taskTypeCode" = 'SUPERVISION_REQUEST' AND ("createdByProUserId" = ${ctx.userId} OR "assigneeProUserId" = ${ctx.userId}) ORDER BY "createdAt" DESC LIMIT 100`);
  const ids = [...new Set([...meetings.map((m) => m.organiser), ...sup.flatMap((s) => [s.supervisor, s.requester])].filter(Boolean))];
  const labels = {};
  for (const i of ids) labels[i] = labelOf(await memberOf(db, ctx.structureId, i));
  return { ok: true, status: 200, available: true, purposes: MEETING_PURPOSES, actionTypes: ACTION_TYPES, summaryTrames: SUMMARY_TRAMES, limits: LIMITS,
    meetings: meetings.map((m) => ({ ...m, purpose: purposeOf(m.purpose), organiserLabel: labels[m.organiser], mine: m.organiser === ctx.userId })),
    supervision: sup.map((s) => ({ ...s, supervisorLabel: labels[s.supervisor], requesterLabel: labels[s.requester], asSupervisor: s.supervisor === ctx.userId })) };
}

async function summaryState(db, meetingId) {
  const v = await one(db, sql`SELECT v.id, v."documentId" FROM "ProCaseDocumentVersion" v WHERE v."versionNumber" = 1 AND v."prefillProvenance" @> ${JSON.stringify([{ kind: 'meta', idempotencyKey: `mtg-${meetingId}` }])}::jsonb LIMIT 1`);
  if (!v) return null;
  const last = await one(db, sql`SELECT id, status, "reviewedByProUserId", "versionNumber" FROM "ProCaseDocumentVersion" WHERE "documentId" = ${v.documentId} ORDER BY "versionNumber" DESC LIMIT 1`);
  const state = last.status === 'IN_REVIEW' && last.reviewedByProUserId ? 'APPROVED' : last.status;
  return { documentId: v.documentId, versionId: last.id, versionNumber: last.versionNumber, state };
}

/** one meeting: metadata for organiser / participants; the pack for them only, each read logged */
export async function getMeeting(ctx, id, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env;
  const m = await meetingRow(db, ctx, id);
  if (!m) return notFoundMeeting();
  const role = await roleInMeeting(db, ctx, m);
  if (!role) return notFoundMeeting();
  const parts = await participationsOf(db, m.id);
  const participants = [];
  for (const p of parts) participants.push({ id: p.assigneeProUserId, label: labelOf(await memberOf(db, ctx.structureId, p.assigneeProUserId)), status: p.status });
  const actions = await rows(db, sql`SELECT id, "taskTypeCode", "assigneeProUserId", status, "dueAt" FROM "ProTask" WHERE "dependsOnTaskId" = ${m.id} AND "taskTypeCode" <> 'SYNTHESIS_PARTICIPATION' ORDER BY "createdAt"`);
  let pack = null; let packState = m.detailSealed ? 'present' : 'none';
  if (m.detailSealed) {
    if (!packStoreOk(env)) packState = 'unavailable';
    else if (!(await authorStillOpens(db, ctx.structureId, m.createdByProUserId, m.caseId))) packState = 'withdrawn';
    else {
      pack = openPack('meeting', m.id, m.detailSealed);
      if (!pack) packState = 'unreadable';
      else {
        await audit(db, ctx, 'CASE_REVIEW_PACK_VIEWED', m.id, { role, items: (pack.items || []).length });
        if (m.caseId) await db.execute(sql`INSERT INTO "ProCaseEvent" (id, "caseId", "structureId", "actorProUserId", kind, "fromValue", "toValue") VALUES (${crypto.randomUUID()}, ${m.caseId}, ${m.structureId}, ${ctx.userId}, 'TASK', 'MEETING_PACK_VIEWED', ${`meeting:${m.id}`})`);
      }
    }
  }
  return { ok: true, status: 200, role,
    meeting: { id: m.id, caseId: m.caseId, orgUnitId: m.assigneeOrgUnitId, status: m.status, at: m.dueAt, purpose: purposeOf(m.completionEvidenceRef), organiser: m.createdByProUserId, updatedAt: m.updatedAt },
    participants, actions, pack, packState, summary: m.caseId ? await summaryState(db, m.id) : null, summaryPossible: Boolean(m.caseId) };
}

/** re-prepare the pack before the meeting (organiser; a new snapshot replaces the previous one, decisions kept) */
export async function preparePack(ctx, id, input, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env;
  if (!packStoreOk(env)) return packRefused();
  return db.transaction(async (tx) => {
    const m = await meetingRow(tx, ctx, id);
    if (!m || m.createdByProUserId !== ctx.userId || !(await one(tx, sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`))) return notFoundMeeting();
    if (m.status !== 'OPEN') return bad('MEETING_CLOSED', 'Cette réunion est terminée.', 409);
    if (input?.expectedUpdatedAt && new Date(input.expectedUpdatedAt).getTime() !== new Date(m.updatedAt).getTime()) return bad('CONFLICT', 'La réunion a été modifiée entre-temps. Rechargez la page.', 409);
    if (!m.caseId && (input?.items || []).length) return bad('ITEMS_NEED_CASE', 'Les éléments d’un dossier se partagent dans une réunion de dossier.', 422);
    let items = [];
    if (m.caseId) {
      const c = await openCaseRecord(m.caseId, ctx, tx);
      if (!c) return notFoundMeeting();
      const snap = await buildSnapshot(tx, c, input?.items, env);
      if (!snap.ok) return snap;
      items = snap.items;
    }
    const prev = m.detailSealed ? openPack('meeting', m.id, m.detailSealed) : null;
    const pack = { v: 1, kind: 'meeting', caseId: m.caseId, purposeCode: purposeOf(m.completionEvidenceRef), question: plainText(input?.question, LIMITS.questionChars) || null, items,
      preparedAt: new Date().toISOString(), preparedBy: ctx.userId, decisions: prev?.decisions || [] };
    await tx.execute(sql`UPDATE "ProTask" SET "detailSealed" = ${sealPack('meeting', m.id, pack)}, "updatedAt" = NOW() WHERE id = ${m.id}`);
    await audit(tx, ctx, 'CASE_REVIEW_PACK_PREPARED', m.id, { items: items.length });
    return { ok: true, status: 200, items: items.length };
  });
}

/** close the meeting: decisions (sealed in the pack) and actions (ordinary tasks to people who may open the case); the meeting and participations DONE */
export async function closeMeeting(ctx, id, input, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env;
  const decisions = (Array.isArray(input?.decisions) ? input.decisions : []).map((d) => plainText(d, LIMITS.decisionChars)).filter(Boolean);
  if (decisions.length > LIMITS.decisions) return bad('TOO_MANY_DECISIONS', `Au plus ${LIMITS.decisions} décisions.`, 422);
  if (decisions.length && !packStoreOk(env)) return packRefused();
  const actions = Array.isArray(input?.actions) ? input.actions : [];
  if (actions.length > LIMITS.actions) return bad('TOO_MANY_ACTIONS', `Au plus ${LIMITS.actions} actions.`, 422);
  return db.transaction(async (tx) => {
    const m = await meetingRow(tx, ctx, id);
    if (!m || m.createdByProUserId !== ctx.userId || !(await one(tx, sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`))) return notFoundMeeting();
    if (m.status !== 'OPEN') return bad('MEETING_CLOSED', 'Cette réunion est déjà terminée.', 409);
    if (input?.expectedUpdatedAt && new Date(input.expectedUpdatedAt).getTime() !== new Date(m.updatedAt).getTime()) return bad('CONFLICT', 'La réunion a été modifiée entre-temps. Rechargez la page.', 409);
    let c = null;
    if (m.caseId) { c = await openCaseRecord(m.caseId, ctx, tx); if (!c) return notFoundMeeting(); }
    const created = [];
    for (const a of actions) {
      const type = String(a?.taskTypeCode || 'FOLLOW_UP');
      if (!ACTION_TYPES.includes(type)) return bad('INVALID_TYPE', 'Type d’action inconnu.');
      const due = dateOf(a?.dueAt, { past: 1, future: 1100 });
      if (due === undefined) return bad('INVALID_DATE', 'Échéance invalide.');
      const assignee = String(a?.assigneeProUserId || '');
      const u = await memberOf(tx, ctx.structureId, assignee);
      if (!u || !u.sameStructure || !u.active) return bad('INVALID_ASSIGNEE', 'La personne choisie n’est pas un membre actif de la structure.', 422);
      // an action never widens access: on a case meeting the assignee must already be able to open the case
      if (c && !(await openCaseRecord(c.id, memberCtx(u), tx))) return bad('ASSIGNEE_CANNOT_OPEN_CASE', 'Cette personne n’a pas accès au dossier : confiez l’action au ou à la référent(e), ou demandez d’abord une attribution du dossier.', 422);
      const detail = c ? narrativeColumn(c.id, plainText(a?.detail, 1000), env) : { ok: true, value: null };
      if (!detail.ok) return detail;
      if (!c && plainText(a?.detail, 1000)) return bad('DETAIL_NEEDS_CASE', 'Un détail ne s’ajoute qu’à une action rattachée à un dossier.');
      const tid = crypto.randomUUID();
      await tx.execute(sql`INSERT INTO "ProTask" (id, "structureId", "caseId", "taskTypeCode", "detailSealed", "assigneeKind", "assigneeProUserId", status, priority, "dueAt", "dependsOnTaskId", "createdByProUserId", "updatedAt")
        VALUES (${tid}, ${ctx.structureId}, ${c?.id || null}, ${type}, ${detail.value}, 'PROFESSIONAL', ${u.id}, 'OPEN', 'NORMAL', ${due}, ${m.id}, ${ctx.userId}, NOW())`);
      if (c) await caseEvent(tx, c, ctx, 'TASK', 'SYNTHESIS_MEETING', type);
      created.push(tid);
    }
    let detailSql = sql``;
    if (decisions.length) {
      const prev = (m.detailSealed && openPack('meeting', m.id, m.detailSealed)) || { v: 1, kind: 'meeting', caseId: m.caseId, purposeCode: purposeOf(m.completionEvidenceRef), question: null, items: [], decisions: [] };
      const at = new Date().toISOString();
      prev.decisions = [...(prev.decisions || []), ...decisions.map((text) => ({ text, at, by: ctx.userId }))];
      detailSql = sql`, "detailSealed" = ${sealPack('meeting', m.id, prev)}`;
    }
    await tx.execute(sql`UPDATE "ProTask" SET status = 'DONE', "completedAt" = NOW(), "completedByProUserId" = ${ctx.userId}, "updatedAt" = NOW() ${detailSql} WHERE id = ${m.id}`);
    await tx.execute(sql`UPDATE "ProTask" SET status = 'DONE', "completedAt" = NOW(), "completedByProUserId" = ${ctx.userId}, "updatedAt" = NOW() WHERE "dependsOnTaskId" = ${m.id} AND "taskTypeCode" = 'SYNTHESIS_PARTICIPATION' AND status IN ('OPEN', 'IN_PROGRESS', 'WAITING')`);
    if (c) await caseEvent(tx, c, ctx, 'TASK', 'SYNTHESIS_MEETING', 'MEETING_HELD');
    await audit(tx, ctx, 'CASE_REVIEW_MEETING_CLOSED', m.id, { decisions: decisions.length, actions: created.length });
    return { ok: true, status: 200, actions: created, decisions: decisions.length };
  });
}

/** cancel a meeting not yet held (organiser) */
export async function cancelMeeting(ctx, id, deps = {}) {
  const db = deps.db || defaultDb;
  return db.transaction(async (tx) => {
    const m = await meetingRow(tx, ctx, id);
    if (!m || m.createdByProUserId !== ctx.userId) return notFoundMeeting();
    if (m.status !== 'OPEN') return bad('MEETING_CLOSED', 'Cette réunion est déjà terminée.', 409);
    await tx.execute(sql`UPDATE "ProTask" SET status = 'CANCELLED', "updatedAt" = NOW() WHERE (id = ${m.id} OR ("dependsOnTaskId" = ${m.id} AND "taskTypeCode" = 'SYNTHESIS_PARTICIPATION')) AND status IN ('OPEN', 'IN_PROGRESS', 'WAITING')`);
    await audit(tx, ctx, 'CASE_REVIEW_MEETING_CANCELLED', m.id, {});
    return { ok: true, status: 200 };
  });
}

/** the approved summary: a case document of the existing report editor (INTERNAL), created once per meeting; review / finalise stay in the editor */
export async function startSummary(ctx, id, input, deps = {}) {
  const db = deps.db || defaultDb;
  const m = await meetingRow(db, ctx, id);
  if (!m || m.createdByProUserId !== ctx.userId) return notFoundMeeting();
  if (!m.caseId) return bad('SUMMARY_NEEDS_CASE', 'Une réunion d’équipe n’a pas de compte rendu dans un dossier : ses décisions restent dans la réunion.', 422);
  const templateKey = SUMMARY_TRAMES.includes(input?.templateKey) ? input.templateKey : SUMMARY_TRAMES[0];
  const { createDocument } = await import('./case-documents.js');
  const out = await createDocument(m.caseId, { templateKey, audience: 'INTERNAL', idempotencyKey: `mtg-${m.id}` }, ctx, deps);
  if (out.ok) await audit(db, ctx, 'CASE_REVIEW_SUMMARY_STARTED', m.id, { templateKey, versionId: out.versionId });
  return out;
}

/* ───────────────────────────────────────────────────────────── supervision (§7.6) */

async function supervisionRow(db, ctx, id) {
  if (!ID.test(String(id || ''))) return null;
  return one(db, sql`SELECT * FROM "ProTask" WHERE id = ${String(id)} AND "structureId" = ${ctx.structureId} AND "taskTypeCode" = 'SUPERVISION_REQUEST'`);
}

/** ask an authorised colleague for advice with a minimised excerpt (requester must open the case; the supervisor never gets the case) */
export async function requestSupervision(ctx, input, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env;
  if (!(await caseworkSchemaInstalled(db))) return bad('CASEWORK_NOT_INSTALLED', 'Le suivi des dossiers n’est pas installé sur ce service.', 503);
  if (!packStoreOk(env)) return packRefused();
  const question = plainText(input?.question, LIMITS.questionChars);
  if (question.length < 5) return bad('QUESTION_REQUIRED', 'Formulez la question posée (5 caractères au moins).');
  const key = input?.idempotencyKey ? String(input.idempotencyKey) : null;
  if (key && !KEY.test(key)) return bad('INVALID_KEY', 'Clé de requête invalide.');
  return db.transaction(async (tx) => {
    if (!(await one(tx, sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`))) return bad('forbidden', 'Accès refusé.', 403);
    if (key) {
      const replay = await one(tx, sql`SELECT id FROM "ProTask" WHERE "structureId" = ${ctx.structureId} AND "idempotencyKey" = ${key} AND "taskTypeCode" = 'SUPERVISION_REQUEST'`);
      if (replay) return { ok: true, status: 200, replay: true, requestId: replay.id };
    }
    const c = await openCaseRecord(String(input?.caseId || ''), ctx, tx);
    if (!c) return bad('not_found', 'Dossier introuvable.', 404);
    const sid = String(input?.supervisorId || '');
    if (sid === ctx.userId) return bad('SELF_SUPERVISION', 'Choisissez une autre personne.', 422);
    const f = await participantFacts(tx, ctx, sid, { caseId: null, orgUnitId: null });
    if (!f || !supervisorEligible(f).ok) return bad('SUPERVISOR_NOT_ELIGIBLE', 'Cette personne ne peut pas être sollicitée pour une supervision dans votre structure.', 422);
    const snap = await buildSnapshot(tx, c, input?.items, env);
    if (!snap.ok) return snap;
    const id = crypto.randomUUID();
    const pack = { v: 1, kind: 'supervision', caseId: c.id, question, items: snap.items, preparedAt: new Date().toISOString(), preparedBy: ctx.userId, advice: [] };
    await tx.execute(sql`INSERT INTO "ProTask" (id, "structureId", "taskTypeCode", "detailSealed", "assigneeKind", "assigneeProUserId", status, priority, "createdByProUserId", "idempotencyKey", "updatedAt")
      VALUES (${id}, ${ctx.structureId}, 'SUPERVISION_REQUEST', ${sealPack('supervision', id, pack)}, 'PROFESSIONAL', ${sid}, 'OPEN', 'NORMAL', ${ctx.userId}, ${key}, NOW())`);
    await caseEvent(tx, c, ctx, 'TASK', null, 'SUPERVISION_REQUEST');
    await audit(tx, ctx, 'SUPERVISION_REQUESTED', id, { items: snap.items.length });
    return { ok: true, status: 201, requestId: id };
  });
}

/** the excerpt: ONLY the requester and the supervisor (an administrator who is neither gets 404); each read logged */
export async function getSupervision(ctx, id, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env;
  const t = await supervisionRow(db, ctx, id);
  if (!t || ![t.createdByProUserId, t.assigneeProUserId].includes(ctx.userId) || !(await one(db, sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`))) return notFoundSupervision();
  if (!packStoreOk(env)) return packRefused();
  const pack = openPack('supervision', t.id, t.detailSealed);
  if (!pack) return packRefused();
  if (!(await authorStillOpens(db, ctx.structureId, t.createdByProUserId, pack.caseId))) return bad('EXCERPT_WITHDRAWN', 'Cet extrait n’est plus consultable : l’accès au dossier a pris fin.', 410);
  const role = t.assigneeProUserId === ctx.userId ? 'supervisor' : 'requester';
  await audit(db, ctx, 'SUPERVISION_EXCERPT_VIEWED', t.id, { role });
  await db.execute(sql`INSERT INTO "ProCaseEvent" (id, "caseId", "structureId", "actorProUserId", kind, "fromValue", "toValue") VALUES (${crypto.randomUUID()}, ${pack.caseId}, ${t.structureId}, ${ctx.userId}, 'TASK', 'SUPERVISION_VIEWED', ${`supervision:${t.id}`})`).catch(() => {});
  return { ok: true, status: 200, role, request: { id: t.id, status: t.status, createdAt: t.createdAt, completedAt: t.completedAt, updatedAt: t.updatedAt,
    requesterLabel: labelOf(await memberOf(db, ctx.structureId, t.createdByProUserId)), supervisorLabel: labelOf(await memberOf(db, ctx.structureId, t.assigneeProUserId)) }, pack };
}

/** the supervisor answers (advice sealed) and closes; or the requester withdraws */
export async function answerSupervision(ctx, id, input, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env;
  if (!packStoreOk(env)) return packRefused();
  return db.transaction(async (tx) => {
    const t = await supervisionRow(tx, ctx, id);
    if (!t || ![t.createdByProUserId, t.assigneeProUserId].includes(ctx.userId) || !(await one(tx, sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`))) return notFoundSupervision();
    if (!['OPEN', 'IN_PROGRESS', 'WAITING'].includes(t.status)) return bad('REQUEST_CLOSED', 'Cette demande est close.', 409);
    if (input?.withdraw === true) {
      if (t.createdByProUserId !== ctx.userId) return notFoundSupervision();
      await tx.execute(sql`UPDATE "ProTask" SET status = 'CANCELLED', "updatedAt" = NOW() WHERE id = ${t.id}`);
      await audit(tx, ctx, 'SUPERVISION_WITHDRAWN', t.id, {});
      return { ok: true, status: 200, withdrawn: true };
    }
    if (t.assigneeProUserId !== ctx.userId) return bad('forbidden', 'Seule la personne sollicitée répond.', 403);
    const advice = plainText(input?.advice, LIMITS.adviceChars);
    if (advice.length < 2) return bad('ADVICE_REQUIRED', 'Écrivez votre avis.');
    const pack = openPack('supervision', t.id, t.detailSealed);
    if (!pack) return packRefused();
    pack.advice = [...(pack.advice || []), { text: advice, at: new Date().toISOString(), by: ctx.userId }];
    const close = input?.close !== false;
    await tx.execute(sql`UPDATE "ProTask" SET "detailSealed" = ${sealPack('supervision', t.id, pack)}, status = ${close ? 'DONE' : 'IN_PROGRESS'}, "completedAt" = ${close ? new Date() : null},
      "completedByProUserId" = ${close ? ctx.userId : null}, "updatedAt" = NOW() WHERE id = ${t.id}`);
    await audit(tx, ctx, 'SUPERVISION_ANSWERED', t.id, { closed: close });
    return { ok: true, status: 200, closed: close };
  });
}

