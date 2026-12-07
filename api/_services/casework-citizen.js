// @ts-nocheck
/**
 * R11 phase B — the person's side: « Mes accompagnements » in Mon Espace (directive 01 §3 « Citizen sees the proposed accompaniment… », §4 « Show the
 * citizen what they may view and control »; directive 03 M06, M14; D1-§3-07 … D1-§3-09, D1-§4-30, D1-§12-02).
 *
 * For each organisation case on a dossier the person owns (a shared dossier or the organisation's case anchor):
 *   - the organisation, the contact (the « référent » the person agreed to, if any; never a staff e-mail), the episodes (a TRIAGE case reads « demande
 *     reçue », never « accompagnement »), what the proposal shares and why (codes → wording in the interface);
 *   - proposals to ACCEPT or REFUSE (a refusal closes the proposal only: no eligibility decision, no loss of any other service), WITHDRAW from an
 *     accompaniment at any time (same guarantee);
 *   - the goals of the plan with their status (the wording in the LAB; at the HDS service when deployed, read by the browser with the person's ticket),
 *     the person's agreement / disagreement and comment (a new goal version, the history is kept);
 *   - the tasks assigned to the person (mark as done), the outcomes they can confirm or contradict (OutcomeObservation, source CITIZEN — a distinct row,
 *     never overwriting the professional's);
 *   - a request for another professional (M14): a confidential task for the organisation's administrators only; nothing closes, nobody is told who asked.
 * Never: internal notes, internal contacts, staff identities, the triage queue, another organisation's case.
 */
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { CASE_ANCHOR_SUBJECT } from '../_utils/share-access.js';
import { CONSENTED_KINDS, GOAL_ACHIEVEMENT, KEY, bad, caseEvent, observe, one, recordClosureOutcomes, rows, syncCaseStatus } from './casework.js';
import { narrativeColumn, narrativeState, openNarrative } from './casework-narrative.js';
import { isRestricted } from './processing-restriction.js';
import { CHANGE_TASK_PREFIX, changeTaskType, readChanges } from '../../src/lib/changeSharing.js';

const notFound = () => bad('not_found', 'Accompagnement introuvable.', 404);
export const CITIZEN_RECEIPT = Object.freeze(['RECEIVED', 'PARTLY_RECEIVED', 'NOT_RECEIVED', 'PREFER_NOT_TO_SAY']);

/** the person's cases: dossiers they own, organisation still a structure; never a restricted account's (it reads its own data anyway) */
async function casesOf(userId, db) {
  return rows(db, sql`SELECT c.id, c."structureId", c.status, c."openedAt", c."closedAt", c."sharedDiagnosticId" AS "dossierId", d."subjectType" AS "dossierKind", s.nom AS organization
    FROM "ProCase" c JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId" JOIN "Structure" s ON s.id = c."structureId"
    WHERE d."ownerCitizenId" = ${userId} ORDER BY c."openedAt" DESC LIMIT 50`);
}
async function ownCase(userId, caseId, db) {
  return one(db, sql`SELECT c.*, d."subjectType" AS "dossierKind" FROM "ProCase" c JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId" WHERE c.id = ${String(caseId || '')} AND d."ownerCitizenId" = ${userId}`);
}
async function ownEpisode(userId, episodeId, db) {
  return one(db, sql`SELECT e.*, c."structureId" AS "caseStructureId", c."assigneeProUserId" FROM "ProCaseEpisode" e JOIN "ProCase" c ON c.id = e."caseId" JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId"
    WHERE e.id = ${String(episodeId || '')} AND d."ownerCitizenId" = ${userId}`);
}

export async function citizenAccompaniments(userId, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env;
  const out = [];
  for (const c of await casesOf(userId, db)) {
    const eps = await rows(db, sql`SELECT id, sequence, kind, status, "previousEpisodeId", "citizenDecision", "citizenDecisionAt", "openedAt", "closedAt", "closureReasonCode" FROM "ProCaseEpisode" WHERE "caseId" = ${c.id} ORDER BY sequence`);
    const shared = await rows(db, sql`SELECT "toValue" FROM "ProCaseEvent" WHERE "caseId" = ${c.id} AND kind = 'EPISODE_STATUS' AND "fromValue" = 'SHARED_ITEMS' ORDER BY "createdAt" DESC LIMIT 1`);
    const referent = await one(db, sql`SELECT r."displayName" FROM "DossierReferent" r WHERE r."sharedDiagnosticId" = ${c.dossierId} AND r."structureId" = ${c.structureId} AND r.status = 'ACCEPTED_BY_CITIZEN' LIMIT 1`).catch(() => null);
    const goals = await rows(db, sql`SELECT DISTINCT ON ("goalKey") "goalKey", version, status, "citizenAgreement", "labelSealed", "citizenCommentSealed", "dueAt" FROM "ProCaseGoal" WHERE "caseId" = ${c.id} ORDER BY "goalKey", version DESC`);
    const tasks = await rows(db, sql`SELECT id, "taskTypeCode", status, "dueAt", "completedAt", "detailSealed" FROM "ProTask" WHERE "caseId" = ${c.id} AND "assigneeKind" = 'CITIZEN' ORDER BY (status IN ('DONE', 'CANCELLED')), "dueAt" NULLS LAST LIMIT 50`);
    const contacts = await rows(db, sql`SELECT id, channel, attendance, "occurredAt", "summarySealed" FROM "ProCaseContact" WHERE "caseId" = ${c.id} AND visibility = 'CITIZEN' ORDER BY "occurredAt" DESC LIMIT 50`);
    const confirmations = await rows(db, sql`SELECT id, "episodeId", "goalKey", dimension, "valueCode", "observedAt", "correctionOfId" FROM "OutcomeObservation" WHERE "caseId" = ${c.id} AND source = 'CITIZEN' ORDER BY "observedAt" DESC LIMIT 50`);
    const changeRequested = Boolean(await one(db, sql`SELECT 1 AS ok FROM "ProTask" WHERE "caseId" = ${c.id} AND "taskTypeCode" = 'CHANGE_OF_PROFESSIONAL_REQUESTED' AND status IN ('OPEN', 'IN_PROGRESS', 'WAITING')`));
    const live = eps.filter((e) => ['PROPOSED', 'ACTIVE', 'PAUSED'].includes(e.status));
    out.push({
      caseId: c.id, organization: c.organization, status: c.status, openedAt: c.openedAt, closedAt: c.closedAt, viaSharedDossier: c.dossierKind !== CASE_ANCHOR_SUBJECT,
      triage: !eps.some((e) => e.kind !== 'TRIAGE'), contact: referent ? { displayName: referent.displayName } : null, hasProfessional: Boolean(c.status !== 'CLOSED'),
      sharedItems: shared[0]?.toValue ? String(shared[0].toValue).split('+') : [],
      episodes: eps.map((e) => ({ id: e.id, kind: e.kind, status: e.status, decision: e.citizenDecision, decisionAt: e.citizenDecisionAt, openedAt: e.openedAt, closedAt: e.closedAt, closureReasonCode: e.closureReasonCode,
        previousEpisodeId: e.previousEpisodeId, canAnswer: e.status === 'PROPOSED' && CONSENTED_KINDS.includes(e.kind), canWithdraw: ['ACTIVE', 'PAUSED'].includes(e.status) && CONSENTED_KINDS.includes(e.kind) })),
      goals: goals.map((g) => ({ goalKey: g.goalKey, version: g.version, status: g.status, agreement: g.citizenAgreement, dueAt: g.dueAt, label: openNarrative(c.id, g.labelSealed, env).text,
        comment: openNarrative(c.id, g.citizenCommentSealed, env).text, ref: `goal:${g.goalKey}:${g.version}` })),
      tasks: tasks.map((t) => ({ id: t.id, type: t.taskTypeCode, status: t.status, dueAt: t.dueAt, completedAt: t.completedAt, detail: openNarrative(c.id, t.detailSealed, env).text, ref: `task:${t.id}` })),
      contacts: contacts.map((x) => ({ id: x.id, channel: x.channel, attendance: x.attendance, at: x.occurredAt, summary: openNarrative(c.id, x.summarySealed, env).text, ref: `contact:${x.id}` })),
      confirmations, changeRequested, live: live.length > 0,
    });
  }
  return { ok: true, status: 200, accompaniments: out, narrative: narrativeState(env).mode };
}

/** accept or refuse a proposal. A refusal ends the proposal and nothing else. */
export async function citizenDecide(userId, episodeId, accept, deps = {}) {
  const db = deps.db || defaultDb;
  if (await isRestricted(userId, db)) return bad('RESTRICTED', 'Le traitement de vos données est limité à votre demande : levez la limitation pour répondre.', 409);
  return db.transaction(async (tx) => {
    const e = await ownEpisode(userId, episodeId, tx);
    if (!e || !CONSENTED_KINDS.includes(e.kind)) return notFound();
    const c = { id: e.caseId, structureId: e.caseStructureId };
    const r = accept
      ? await rows(tx, sql`UPDATE "ProCaseEpisode" SET status = 'ACTIVE', "citizenDecision" = 'ACCEPTED', "citizenDecisionAt" = NOW(), "updatedAt" = NOW() WHERE id = ${e.id} AND status = 'PROPOSED' RETURNING id`)
      : await rows(tx, sql`UPDATE "ProCaseEpisode" SET status = 'CLOSED', "citizenDecision" = 'DECLINED', "citizenDecisionAt" = NOW(), "closedAt" = NOW(), "closureReasonCode" = 'CITIZEN_DECLINED', "updatedAt" = NOW() WHERE id = ${e.id} AND status = 'PROPOSED' RETURNING id`);
    if (!r.length) return bad('ALREADY_ANSWERED', 'Cette proposition a déjà reçu une réponse ou n’est plus en cours.', 409);
    await caseEvent(tx, c, null, 'EPISODE_STATUS', 'PROPOSED', accept ? 'ACCEPTED' : 'DECLINED');
    if (!accept) await observe(tx, c, { episodeId: e.id, dimension: 'CLOSURE_REASON', valueCode: 'CITIZEN_DECLINED', source: 'CITIZEN' });
    await syncCaseStatus(tx, c, null);
    await tellTeam(tx, c, e.assigneeProUserId, accept ? 'case_proposal_accepted' : 'case_proposal_declined');
    return { ok: true, status: 200, episode: { id: e.id, status: accept ? 'ACTIVE' : 'CLOSED', decision: accept ? 'ACCEPTED' : 'DECLINED' } };
  });
}

/** withdraw from an accompaniment (the person ends it; the organisation keeps its record, closure is not deletion) */
export async function citizenWithdraw(userId, episodeId, deps = {}) {
  const db = deps.db || defaultDb;
  return db.transaction(async (tx) => {
    const e = await ownEpisode(userId, episodeId, tx);
    if (!e || !CONSENTED_KINDS.includes(e.kind)) return notFound();
    const c = { id: e.caseId, structureId: e.caseStructureId };
    const r = await rows(tx, sql`UPDATE "ProCaseEpisode" SET status = 'CLOSED', "closedAt" = NOW(), "closureReasonCode" = 'CITIZEN_WITHDREW', "updatedAt" = NOW() WHERE id = ${e.id} AND status IN ('ACTIVE', 'PAUSED') RETURNING id`);
    if (!r.length) return bad('NOT_ACTIVE', 'Cet accompagnement n’est pas en cours.', 409);
    await caseEvent(tx, c, null, 'EPISODE_CLOSED', e.kind, 'CITIZEN_WITHDREW');
    await recordClosureOutcomes(tx, c, e, 'CITIZEN_WITHDREW', new Map(), null, 'CITIZEN');
    await syncCaseStatus(tx, c, null);
    await tellTeam(tx, c, e.assigneeProUserId, 'case_citizen_withdrew');
    return { ok: true, status: 200 };
  });
}

/** the person agrees / disagrees with a goal and may comment: a new goal version (history kept) */
export async function citizenGoalAnswer(userId, caseId, input, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env;
  const agreement = ['AGREED', 'DISAGREED'].includes(input?.agreement) ? input.agreement : null;
  if (!agreement) return bad('INVALID_AGREEMENT', 'Dites si vous êtes d’accord avec cet objectif.');
  if (String(input?.comment || '').length > 1000) return bad('INVALID_COMMENT', 'Le commentaire fait 1000 caractères au plus.');
  const pre = narrativeColumn('precheck', input?.comment, env);
  if (!pre.ok) return pre;
  return db.transaction(async (tx) => {
    const c = await ownCase(userId, caseId, tx);
    if (!c) return notFound();
    const goalKey = String(input?.goalKey || '');
    if (!KEY.test(goalKey)) return notFound();
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`casework:case:${c.id}`}, 0))`);
    const prev = await one(tx, sql`SELECT * FROM "ProCaseGoal" WHERE "caseId" = ${c.id} AND "goalKey" = ${goalKey} ORDER BY version DESC LIMIT 1`);
    if (!prev) return notFound();
    const comment = narrativeColumn(c.id, input?.comment, env);
    await tx.execute(sql`INSERT INTO "ProCaseGoal" (id, "structureId", "caseId", "episodeId", "goalKey", version, "domainCode", "labelSealed", status, "statusReasonCode", "citizenAgreement", "citizenCommentSealed", "dueAt", "authorProUserId")
      VALUES (${crypto.randomUUID()}, ${c.structureId}, ${c.id}, ${prev.episodeId}, ${goalKey}, ${prev.version + 1}, ${prev.domainCode}, ${prev.labelSealed}, ${prev.status}, ${prev.statusReasonCode}, ${agreement}, ${comment.value}, ${prev.dueAt}, NULL)`);
    await caseEvent(tx, c, null, 'GOAL_VERSIONED', 'CITIZEN', agreement);
    return { ok: true, status: 201, goal: { goalKey, version: prev.version + 1, agreement }, narrativeRef: `goalc:${goalKey}:${prev.version + 1}`, narrative: narrativeState(env).mode };
  });
}

/** the person marks a task assigned to them as done (or not done any more) */
export async function citizenTask(userId, taskId, done, deps = {}) {
  const db = deps.db || defaultDb;
  const t = await one(db, sql`SELECT t.id, t."caseId", t."structureId", t.status FROM "ProTask" t JOIN "ProCase" c ON c.id = t."caseId" JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId"
    WHERE t.id = ${String(taskId || '')} AND t."assigneeKind" = 'CITIZEN' AND d."ownerCitizenId" = ${userId}`);
  if (!t) return notFound();
  if (['CANCELLED'].includes(t.status)) return bad('TASK_CANCELLED', 'Cette tâche a été annulée par la structure.', 409);
  await db.execute(sql`UPDATE "ProTask" SET status = ${done ? 'DONE' : 'OPEN'}, "completedAt" = ${done ? new Date() : null}, "updatedAt" = NOW() WHERE id = ${t.id}`);
  await caseEvent(db, { id: t.caseId, structureId: t.structureId }, null, 'TASK', t.status, done ? 'DONE' : 'OPEN');
  return { ok: true, status: 200 };
}

/** the person confirms (or contradicts) an outcome: a CITIZEN observation beside the professional's, never replacing it */
export async function citizenConfirm(userId, caseId, input, deps = {}) {
  const db = deps.db || defaultDb;
  const dimension = input?.dimension === 'GOAL_ACHIEVEMENT' ? 'GOAL_ACHIEVEMENT' : input?.dimension === 'CITIZEN_FEEDBACK' ? 'CITIZEN_FEEDBACK' : 'CITIZEN_REPORTED_RECEIPT';
  const value = String(input?.valueCode || '');
  const allowed = dimension === 'GOAL_ACHIEVEMENT' ? [...GOAL_ACHIEVEMENT, 'PREFER_NOT_TO_SAY'] : dimension === 'CITIZEN_FEEDBACK' ? ['HELPFUL', 'PARTLY_HELPFUL', 'NOT_HELPFUL', 'PREFER_NOT_TO_SAY'] : CITIZEN_RECEIPT;
  if (!allowed.includes(value)) return bad('INVALID_VALUE', 'Réponse inconnue.');
  const c = await ownCase(userId, caseId, db);
  if (!c) return notFound();
  const goalKey = dimension === 'GOAL_ACHIEVEMENT' ? String(input?.goalKey || '') : null;
  if (goalKey && !(await one(db, sql`SELECT 1 AS ok FROM "ProCaseGoal" WHERE "caseId" = ${c.id} AND "goalKey" = ${goalKey}`))) return notFound();
  if (dimension === 'GOAL_ACHIEVEMENT' && !goalKey) return bad('INVALID_GOAL', 'Objectif inconnu.');
  // R11-M (D1-§9-08): an answer is attached to an episode — the one named, else the case's latest episode (the measurement counts per episode)
  const episodeId = input?.episodeId && (await one(db, sql`SELECT 1 AS ok FROM "ProCaseEpisode" WHERE id = ${String(input.episodeId)} AND "caseId" = ${c.id}`)) ? String(input.episodeId)
    : (await one(db, sql`SELECT id FROM "ProCaseEpisode" WHERE "caseId" = ${c.id} ORDER BY sequence DESC LIMIT 1`))?.id || null;
  // R11-M (D1-§9-06): the person changes their own earlier answer — a correction row pointing at it (append-only; the earlier answer stays in the history)
  let correctionOfId = null;
  if (input?.correctionOf !== undefined) {
    const prev = await one(db, sql`SELECT id, dimension FROM "OutcomeObservation" WHERE id = ${String(input.correctionOf || '')} AND "caseId" = ${c.id} AND source = 'CITIZEN'`);
    if (!prev || prev.dimension !== dimension) return notFound();
    correctionOfId = prev.id;
  }
  await observe(db, c, { episodeId, goalKey, dimension, valueCode: value, source: 'CITIZEN', correctionOfId, correctionReasonCode: correctionOfId ? 'CITIZEN_CHANGED_ANSWER' : null });
  return { ok: true, status: 201 };
}

/** M14 — ask for another professional: a confidential task for the administrators only (once while one is open); no closure, no effect on the help */
export async function citizenRequestOtherProfessional(userId, caseId, deps = {}) {
  const db = deps.db || defaultDb;
  const c = await ownCase(userId, caseId, db);
  if (!c) return notFound();
  if (c.status === 'CLOSED') return bad('CASE_CLOSED', 'Ce suivi est terminé.', 409);
  const r = await rows(db, sql`INSERT INTO "ProTask" (id, "structureId", "caseId", "taskTypeCode", "assigneeKind", status, priority, "dueAt", "idempotencyKey", "updatedAt")
    SELECT ${crypto.randomUUID()}, ${c.structureId}, ${c.id}, 'CHANGE_OF_PROFESSIONAL_REQUESTED', 'PROFESSIONAL', 'OPEN', 'HIGH', ${new Date(Date.now() + 7 * 864e5)}, ${`m14-${c.id}-${Date.now()}`.slice(0, 64)}, NOW()
    WHERE NOT EXISTS (SELECT 1 FROM "ProTask" WHERE "caseId" = ${c.id} AND "taskTypeCode" = 'CHANGE_OF_PROFESSIONAL_REQUESTED' AND status IN ('OPEN', 'IN_PROGRESS', 'WAITING')) RETURNING id`);
  if (r.length) {
    try {
      const admins = await rows(db, sql`SELECT id FROM "ProUser" WHERE "structureId" = ${c.structureId} AND status = 'active' AND upper(role) = 'STRUCTURE_ADMIN' LIMIT 50`);
      if (admins.length) { const { notify } = await import('./pro-notifications.js'); await notify({ structureId: c.structureId, to: admins.map((a) => a.id), type: 'case_change_requested', title: 'Une demande vous attend', message: 'Une demande concernant un suivi attend un·e responsable dans « Tâches & suivi ».' }); }
    } catch { /* best effort */ }
  }
  return { ok: true, status: r.length ? 201 : 200, alreadyRequested: !r.length };
}

async function tellTeam(db, c, assigneeId, type) {
  try {
    const to = assigneeId ? [assigneeId] : (await rows(db, sql`SELECT id FROM "ProUser" WHERE "structureId" = ${c.structureId} AND status = 'active' AND upper(role) = 'STRUCTURE_ADMIN' LIMIT 50`)).map((a) => a.id);
    if (!to.length) return;
    const { notify } = await import('./pro-notifications.js');
    const title = type === 'case_proposal_accepted' ? 'Une proposition d’accompagnement a été acceptée' : type === 'case_proposal_declined' ? 'Une proposition d’accompagnement n’a pas été acceptée' : 'Une personne a mis fin à son accompagnement';
    await notify({ structureId: c.structureId, to, type, title, message: `${title}.`, metadata: { caseId: c.id } });
  } catch { /* best effort */ }
}

/* ------------------------------------------------------------------------------------- R12.1 D1-§11B-13 — citizen-selected change sharing (LAB prototype) */

/**
 * The person tells the organisation of ONE of her cases that something changed (closed codes only; src/lib/changeSharing.js). One task per code for the
 * case's professional (or the team when none is assigned); one open task per code at a time (a second send while the first is open changes nothing).
 * Capability citizen.change_sharing is checked by the handler. Nothing is shared with any other organisation.
 */
export async function citizenShareChange(userId, caseId, input, deps = {}) {
  const db = deps.db || defaultDb;
  const r = readChanges(input);
  if (!r.ok) return bad(r.code, r.code === 'PREVIEW_NOT_CONFIRMED' ? 'Relisez ce que la structure verra et confirmez avant d’envoyer.' : `Choisissez de 1 à 3 changements dans la liste.`, 422);
  const c = await ownCase(userId, caseId, db);
  if (!c) return notFound();
  if (c.status === 'CLOSED') return bad('CASE_CLOSED', 'Ce suivi est terminé : rien n’est transmis.', 409);
  const created = [];
  for (const code of r.changes) {
    const type = changeTaskType(code);
    const out = await rows(db, sql`INSERT INTO "ProTask" (id, "structureId", "caseId", "taskTypeCode", "assigneeKind", "assigneeProUserId", status, priority, "idempotencyKey", "updatedAt")
      SELECT ${crypto.randomUUID()}, ${c.structureId}, ${c.id}, ${type}, 'PROFESSIONAL', ${c.assigneeProUserId || null}, 'OPEN', 'NORMAL', ${`chg-${c.id}-${code}-${Date.now()}`.slice(0, 64)}, NOW()
      WHERE NOT EXISTS (SELECT 1 FROM "ProTask" WHERE "caseId" = ${c.id} AND "taskTypeCode" = ${type} AND status IN ('OPEN', 'IN_PROGRESS', 'WAITING')) RETURNING id`);
    if (out.length) created.push(code);
  }
  if (created.length) {
    try {
      const to = c.assigneeProUserId ? [c.assigneeProUserId] : (await rows(db, sql`SELECT id FROM "ProUser" WHERE "structureId" = ${c.structureId} AND status = 'active' AND upper(role) = 'STRUCTURE_ADMIN' LIMIT 50`)).map((a) => a.id);
      if (to.length) { const { notify } = await import('./pro-notifications.js'); await notify({ structureId: c.structureId, to, type: 'case_change_shared', title: 'Une personne signale un changement', message: 'Une personne que vous suivez signale un changement dans « Tâches & suivi ».', metadata: { caseId: c.id } }); }
    } catch { /* best effort */ }
  }
  return { ok: true, status: created.length ? 201 : 200, shared: created, alreadyOpen: r.changes.filter((x) => !created.includes(x)) };
}

/** the changes the person shared and that are still open, per case (she may withdraw them) */
export async function citizenSharedChanges(userId, deps = {}) {
  const db = deps.db || defaultDb;
  const r = await rows(db, sql`SELECT t.id, t."caseId", t."taskTypeCode", t.status, t."createdAt" FROM "ProTask" t JOIN "ProCase" c ON c.id = t."caseId" JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId"
    WHERE d."ownerCitizenId" = ${userId} AND t."taskTypeCode" LIKE ${`${CHANGE_TASK_PREFIX}%`} AND t.status IN ('OPEN', 'IN_PROGRESS', 'WAITING') ORDER BY t."createdAt" DESC LIMIT 50`);
  const out = {};
  for (const x of r) (out[x.caseId] ||= []).push({ id: x.id, code: String(x.taskTypeCode).slice(CHANGE_TASK_PREFIX.length), status: x.status, at: x.createdAt });
  return out;
}

/** withdraw a shared change while the organisation has not handled it (OPEN only); a change already being handled stays (it may have been read) */
export async function citizenWithdrawChange(userId, taskId, deps = {}) {
  const db = deps.db || defaultDb;
  const r = await rows(db, sql`UPDATE "ProTask" t SET status = 'CANCELLED', "updatedAt" = NOW() FROM "ProCase" c, "SharedDiagnostic" d
    WHERE t.id = ${String(taskId || '')} AND c.id = t."caseId" AND d.id = c."sharedDiagnosticId" AND d."ownerCitizenId" = ${userId}
      AND t."taskTypeCode" LIKE ${`${CHANGE_TASK_PREFIX}%`} AND t.status = 'OPEN' RETURNING t.id`);
  if (!r.length) return bad('NOT_WITHDRAWABLE', 'Ce changement est déjà pris en compte par la structure (ou introuvable) : il ne peut plus être retiré.', 409);
  return { ok: true, status: 200, withdrawn: r[0].id };
}
