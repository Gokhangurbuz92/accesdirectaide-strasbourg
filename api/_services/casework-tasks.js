// @ts-nocheck
/**
 * R11 phase B — « Tâches & suivi » (directive 01 §6 PRO-04; directive 03 §7.2, M06, M10; D1-§6-07 … D1-§6-12):
 *   - ONE task table (ProTask, 0066): assigned to a professional, a team (OrgUnit), the person of the case (tracking only: nothing is pushed to them
 *     except in their own Mon Espace view), or a partner organisation (tracking only: it grants nothing); due date, human priority, status, snooze,
 *     dependency, ISO recurrence, completion evidence reference, idempotency key; optimistic concurrency on `updatedAt`.
 *   - who sees a task: its assignee, the members of its team, its author, the organisation's administrators — AND, for a task on a case, only a member
 *     who may open that case (caseRecordAccessSql). Hand-over and change-of-professional tasks are for administrators only (M14 confidentiality).
 *   - stalled situations (M10): what, why, who is next, for how long; escalation to the organisation's administrators as a review task; silence is never
 *     a resolution or a refusal (nothing is closed by the passing of time).
 *   - the day desk counters (« Mon bureau du jour »): each one is the count of a real list a click opens; a closed or refused source is `null`
 *     (not evaluable), never a zero.
 *   - departure / suspension of a member (AUD-006): their cases are NOT transferred; each open case gets a CASE_HANDOVER task for the manager.
 */
import crypto from 'node:crypto';
import { stalledReferralItems } from './referral-lifecycle.js';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { activeMemberSql, caseRecordAccessSql } from '../_utils/share-access.js';
import { ID, KEY, bad, caseEvent, dateOf, isAdmin, notFound, one, openCaseRecord, rows } from './casework.js';
import { narrativeColumn, narrativeState, openNarrative } from './casework-narrative.js';
import { syncQueue } from './pro-case-queue.js';

export const TASK_TYPES = Object.freeze(['FOLLOW_UP', 'CALL_BACK', 'DOCUMENT_REQUEST', 'DEMARCHE_FOLLOW_UP', 'REVIEW', 'APPOINTMENT_TO_SCHEDULE', 'PARTNER_FOLLOW_UP',
  'CITIZEN_ACTION', 'CASE_HANDOVER', 'CASE_REVIEW_ESCALATION', 'CHANGE_OF_PROFESSIONAL_REQUESTED', 'OTHER',
  'DOCUMENT_REVIEW', 'DOCUMENT_CORRECTION_REQUEST']);   // R11 phase C: created by case-documents.js / case-document-sharing.js (review, the person's correction request)
/** R11-X §7.5 / §7.6: task types written and changed ONLY by case-review.js (meeting, participation, supervision). They are not in TASK_TYPES (createTask
 * refuses them) and updateTask refuses them: a participation or a supervision request must never be reassigned here (its assignee is who may read the pack). */
export const REVIEW_TASK_TYPES = Object.freeze(['SYNTHESIS_MEETING', 'SYNTHESIS_PARTICIPATION', 'SUPERVISION_REQUEST']);
/** tasks only administrators see and handle */
export const MANAGER_TASK_TYPES = Object.freeze(['CASE_HANDOVER', 'CASE_REVIEW_ESCALATION', 'CHANGE_OF_PROFESSIONAL_REQUESTED']);
export const TASK_STATUSES = Object.freeze(['OPEN', 'IN_PROGRESS', 'WAITING', 'DONE', 'CANCELLED']);
export const ASSIGNEE_KINDS = Object.freeze(['PROFESSIONAL', 'TEAM', 'CITIZEN', 'PARTNER']);
export const STALL = Object.freeze({ PROPOSAL_DAYS: 14, ACTIVE_SILENT_DAYS: 30, TASK_OVERDUE_DAYS: 7, WAITING_DAYS: 21 });
const OPEN = sql`t.status IN ('OPEN', 'IN_PROGRESS', 'WAITING')`;
const manager = (types) => sql.join(types.map((x) => sql`${x}`), sql`, `);

/** SQL: the caller may see task `t` */
export function taskVisibleSql(ctx) {
  const admin = isAdmin(ctx);
  const caseOk = sql`(t."caseId" IS NULL OR EXISTS (SELECT 1 FROM "ProCase" tc WHERE tc.id = t."caseId" AND ${caseRecordAccessSql(sql`tc."sharedDiagnosticId"`, ctx)}))`;
  if (admin) return sql`(t."structureId" = ${ctx.structureId} AND ${activeMemberSql(ctx)} AND ${caseOk})`;
  return sql`(t."structureId" = ${ctx.structureId} AND ${activeMemberSql(ctx)} AND t."taskTypeCode" NOT IN (${manager(MANAGER_TASK_TYPES)}) AND ${caseOk}
    AND (t."assigneeProUserId" = ${ctx.userId} OR t."createdByProUserId" = ${ctx.userId} OR t."caseId" IS NOT NULL
      OR (t."assigneeKind" = 'TEAM' AND EXISTS (SELECT 1 FROM "OrgUnitMember" m WHERE m."orgUnitId" = t."assigneeOrgUnitId" AND m."proUserId" = ${ctx.userId} AND (m."validTo" IS NULL OR m."validTo" > NOW())))))`;
}

const publicTask = (t, env) => ({ id: t.id, caseId: t.caseId, episodeId: t.episodeId, goalKey: t.goalKey, appointmentId: t.appointmentId, referralId: t.referralId, taskTypeCode: t.taskTypeCode,
  assigneeKind: t.assigneeKind, assigneeProUserId: t.assigneeProUserId, assigneeOrgUnitId: t.assigneeOrgUnitId, assigneeStructureId: t.assigneeStructureId, status: t.status, priority: t.priority,
  dueAt: t.dueAt, snoozedUntil: t.snoozedUntil, recurrence: t.recurrence, dependsOnTaskId: t.dependsOnTaskId, completedAt: t.completedAt, completionEvidenceRef: t.completionEvidenceRef,
  updatedAt: t.updatedAt, detail: t.caseId ? openNarrative(t.caseId, t.detailSealed, env).text : null, ref: `task:${t.id}` });

/** AUD-103: the replayed task is visible to the caller (same rule as every task read) @param {any} tx @param {{ id: string }} t @param {any} ctx */
async function replayVisible(tx, t, ctx) {
  return Boolean(await one(tx, sql`SELECT 1 AS ok FROM "ProTask" t WHERE t.id = ${t.id} AND ${taskVisibleSql(ctx)}`));
}
const keyConflict = () => bad('IDEMPOTENCY_KEY_CONFLICT', 'Cette clé de requête est déjà utilisée : réessayez avec une nouvelle clé.', 409);

/** create a task (idempotent on the structure × key) */
export async function createTask(input, ctx, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env;
  const type = String(input?.taskTypeCode || '');
  if (!TASK_TYPES.includes(type)) return bad('INVALID_TYPE', 'Type de tâche inconnu.');
  if (MANAGER_TASK_TYPES.includes(type) && !isAdmin(ctx)) return bad('forbidden', 'Réservé aux responsables de la structure.', 403);
  const kind = String(input?.assigneeKind || 'PROFESSIONAL');
  if (!ASSIGNEE_KINDS.includes(kind)) return bad('INVALID_ASSIGNEE', 'Destinataire inconnu.');
  const priority = ['LOW', 'NORMAL', 'HIGH'].includes(input?.priority) ? input.priority : 'NORMAL';
  const dueAt = dateOf(input?.dueAt, { past: 1, future: 1100 });
  if (dueAt === undefined) return bad('INVALID_DATE', 'Échéance invalide.');
  const recurrence = input?.recurrence ? String(input.recurrence) : null;
  if (recurrence && !/^P[1-9][0-9]{0,2}[DWM]$/.test(recurrence)) return bad('INVALID_RECURRENCE', 'Récurrence invalide.');
  if (recurrence && !dueAt) return bad('RECURRENCE_NEEDS_DATE', 'Une tâche récurrente a besoin d’une échéance.');
  const key = input?.idempotencyKey ? String(input.idempotencyKey) : null;
  if (key && !KEY.test(key)) return bad('INVALID_KEY', 'Clé de requête invalide.');
  const caseId = input?.caseId ? String(input.caseId) : null;
  if (kind === 'CITIZEN' && !caseId) return bad('CASE_REQUIRED', 'Une tâche pour la personne se rattache à son dossier.');
  const pre = narrativeColumn('precheck', input?.detail, env);
  if (!pre.ok) return pre;
  if (String(input?.detail || '').length > 1000) return bad('INVALID_DETAIL', 'Le détail fait 1000 caractères au plus.');
  return db.transaction(async (tx) => {
    if (!(await one(tx, sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`))) return bad('forbidden', 'Accès refusé.', 403);
    if (key) {
      // AUD-103: a replay returns the task only to a caller who may see it (the key namespace is shared with server-made keys such as handover-<caseId>)
      const replay = await one(tx, sql`SELECT t.* FROM "ProTask" t WHERE t."structureId" = ${ctx.structureId} AND t."idempotencyKey" = ${key}`);
      if (replay) return (await replayVisible(tx, replay, ctx)) ? { ok: true, status: 200, task: publicTask(replay, env), replay: true } : keyConflict();
    }
    let c = null;
    if (caseId) { c = await openCaseRecord(caseId, ctx, tx); if (!c) return notFound(); }
    const episodeId = input?.episodeId ? String(input.episodeId) : null;
    if (episodeId && !(c && await one(tx, sql`SELECT 1 AS ok FROM "ProCaseEpisode" WHERE id = ${episodeId} AND "caseId" = ${c.id}`))) return bad('INVALID_EPISODE', 'Accompagnement inconnu.');
    const goalKey = input?.goalKey ? String(input.goalKey) : null;
    if (goalKey && !(c && await one(tx, sql`SELECT 1 AS ok FROM "ProCaseGoal" WHERE "goalKey" = ${goalKey} AND "caseId" = ${c.id}`))) return bad('INVALID_GOAL', 'Objectif inconnu.');
    let assigneeProUserId = null; let assigneeOrgUnitId = null; let assigneeStructureId = null;
    if (kind === 'PROFESSIONAL' && input?.assigneeProUserId) {
      assigneeProUserId = String(input.assigneeProUserId);
      if (!(await one(tx, sql`SELECT 1 AS ok FROM "ProUser" WHERE id = ${assigneeProUserId} AND "structureId" = ${ctx.structureId} AND status = 'active' AND upper(role) IN ('PRO', 'STRUCTURE_ADMIN')`))) return bad('INVALID_ASSIGNEE', 'La personne choisie n’est pas un membre actif de la structure.');
    } else if (kind === 'PROFESSIONAL' && !MANAGER_TASK_TYPES.includes(type)) assigneeProUserId = ctx.userId;
    if (kind === 'TEAM') {
      assigneeOrgUnitId = String(input?.assigneeOrgUnitId || '');
      if (!(await one(tx, sql`SELECT 1 AS ok FROM "OrgUnit" WHERE id = ${assigneeOrgUnitId} AND "structureId" = ${ctx.structureId} AND "isActive"`))) return bad('INVALID_TEAM', 'Équipe inconnue.');
    }
    if (kind === 'PARTNER') {
      assigneeStructureId = String(input?.assigneeStructureId || '');
      if (!ID.test(assigneeStructureId) || !(await one(tx, sql`SELECT 1 AS ok FROM "Structure" WHERE id = ${assigneeStructureId}`))) return bad('INVALID_PARTNER', 'Structure partenaire inconnue.');
    }
    const depends = input?.dependsOnTaskId ? String(input.dependsOnTaskId) : null;
    if (depends && !(await one(tx, sql`SELECT 1 AS ok FROM "ProTask" WHERE id = ${depends} AND "structureId" = ${ctx.structureId}`))) return bad('INVALID_DEPENDENCY', 'Tâche préalable inconnue.');
    const appointmentId = input?.appointmentId ? String(input.appointmentId) : null;
    if (appointmentId && !(await one(tx, sql`SELECT 1 AS ok FROM "ProAppointment" WHERE id = ${appointmentId} AND "structureId" = ${ctx.structureId}`))) return bad('INVALID_APPOINTMENT', 'Rendez-vous inconnu.');
    const detail = c ? narrativeColumn(c.id, input?.detail, env) : { ok: true, value: null };
    if (!c && String(input?.detail || '').trim()) return bad('DETAIL_NEEDS_CASE', 'Un détail ne s’ajoute qu’à une tâche rattachée à un dossier.');
    const id = crypto.randomUUID();
    const r = await rows(tx, sql`INSERT INTO "ProTask" (id, "structureId", "caseId", "episodeId", "goalKey", "appointmentId", "taskTypeCode", "detailSealed", "assigneeKind", "assigneeProUserId", "assigneeOrgUnitId", "assigneeStructureId",
        status, priority, "dueAt", recurrence, "dependsOnTaskId", "createdByProUserId", "idempotencyKey", "updatedAt")
      VALUES (${id}, ${ctx.structureId}, ${c?.id || null}, ${episodeId}, ${goalKey}, ${appointmentId}, ${type}, ${detail.value}, ${kind}, ${assigneeProUserId}, ${assigneeOrgUnitId}, ${assigneeStructureId},
        'OPEN', ${priority}, ${dueAt}, ${recurrence}, ${depends}, ${ctx.userId}, ${key}, NOW()) ON CONFLICT DO NOTHING RETURNING *`);
    if (!r.length) {
      const again = await one(tx, sql`SELECT t.* FROM "ProTask" t WHERE t."structureId" = ${ctx.structureId} AND t."idempotencyKey" = ${key}`);
      return again && (await replayVisible(tx, again, ctx)) ? { ok: true, status: 200, task: publicTask(again, env), replay: true } : keyConflict();
    }
    if (c) await caseEvent(tx, c, ctx, 'TASK', null, type);
    if (assigneeProUserId && assigneeProUserId !== ctx.userId) await notifyMember(assigneeProUserId, ctx.structureId, 'case_task_assigned', { caseId: c?.id });
    return { ok: true, status: 201, task: publicTask(r[0], env), narrativeRef: `task:${id}`, narrative: narrativeState(env).mode };
  });
}

const addPeriod = (d, p) => { const n = Number(p.slice(1, -1)); const u = p.slice(-1); const x = new Date(d); if (u === 'D') x.setUTCDate(x.getUTCDate() + n); else if (u === 'W') x.setUTCDate(x.getUTCDate() + 7 * n); else x.setUTCMonth(x.getUTCMonth() + n); return x; };

/** change a task: status, snooze, due date, reassignment, completion evidence (optimistic: expectedUpdatedAt) */
export async function updateTask(id, input, ctx, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env;
  return db.transaction(async (tx) => {
    const t = await one(tx, sql`SELECT t.* FROM "ProTask" t WHERE t.id = ${String(id || '')} AND ${taskVisibleSql(ctx)}`);
    if (!t) return bad('not_found', 'Tâche introuvable.', 404);
    if (REVIEW_TASK_TYPES.includes(t.taskTypeCode)) return bad('MANAGED_BY_CASE_REVIEW', 'Cette tâche se gère depuis « Réunions et supervision ».', 409);   // R11-X
    if (input?.expectedUpdatedAt && new Date(input.expectedUpdatedAt).getTime() !== new Date(t.updatedAt).getTime()) return bad('CONFLICT', 'Cette tâche a été modifiée entre-temps. Rechargez la page.', 409);
    const set = {};
    if (input?.status !== undefined) {
      if (!TASK_STATUSES.includes(input.status)) return bad('INVALID_STATUS', 'Statut inconnu.');
      if (input.status === 'DONE' && t.dependsOnTaskId) {
        const dep = await one(tx, sql`SELECT status FROM "ProTask" WHERE id = ${t.dependsOnTaskId}`);
        if (dep && !['DONE', 'CANCELLED'].includes(dep.status)) return bad('DEPENDENCY_OPEN', 'La tâche préalable n’est pas terminée.', 409);
      }
      set.status = input.status;
    }
    if (input?.snoozedUntil !== undefined) { const d = dateOf(input.snoozedUntil, { past: 0, future: 365 }); if (d === undefined) return bad('INVALID_DATE', 'Date de report invalide.'); set.snoozedUntil = d; }
    if (input?.dueAt !== undefined) { const d = dateOf(input.dueAt, { past: 1, future: 1100 }); if (d === undefined) return bad('INVALID_DATE', 'Échéance invalide.'); set.dueAt = d; }
    if (input?.priority !== undefined) { if (!['LOW', 'NORMAL', 'HIGH'].includes(input.priority)) return bad('INVALID_PRIORITY', 'Priorité inconnue.'); set.priority = input.priority; }
    if (input?.completionEvidenceRef !== undefined) {
      const ref = input.completionEvidenceRef ? String(input.completionEvidenceRef) : null;
      if (ref && !/^[a-z_]{2,32}:[A-Za-z0-9-]{1,64}$/.test(ref)) return bad('INVALID_EVIDENCE', 'Référence de justificatif invalide.');
      set.completionEvidenceRef = ref;
    }
    if (input?.assigneeProUserId !== undefined) {
      const to = input.assigneeProUserId ? String(input.assigneeProUserId) : null;
      if (to && !(await one(tx, sql`SELECT 1 AS ok FROM "ProUser" WHERE id = ${to} AND "structureId" = ${ctx.structureId} AND status = 'active' AND upper(role) IN ('PRO', 'STRUCTURE_ADMIN')`))) return bad('INVALID_ASSIGNEE', 'La personne choisie n’est pas un membre actif de la structure.');
      if (t.assigneeKind !== 'PROFESSIONAL') return bad('INVALID_ASSIGNEE', 'Seule une tâche d’un·e professionnel·le se réattribue ainsi.');
      set.assigneeProUserId = to;
    }
    if (!Object.keys(set).length) return bad('NOTHING_TO_CHANGE', 'Rien à modifier.');
    const done = set.status === 'DONE'; const reopened = set.status && set.status !== 'DONE' && t.status === 'DONE';
    const r = await rows(tx, sql`UPDATE "ProTask" SET status = ${set.status ?? t.status}, "snoozedUntil" = ${set.snoozedUntil !== undefined ? set.snoozedUntil : t.snoozedUntil},
        "dueAt" = ${set.dueAt !== undefined ? set.dueAt : t.dueAt}, priority = ${set.priority ?? t.priority}, "completionEvidenceRef" = ${set.completionEvidenceRef !== undefined ? set.completionEvidenceRef : t.completionEvidenceRef},
        "assigneeProUserId" = ${set.assigneeProUserId !== undefined ? set.assigneeProUserId : t.assigneeProUserId},
        "completedAt" = ${done ? new Date() : reopened ? null : t.completedAt}, "completedByProUserId" = ${done ? ctx.userId : reopened ? null : t.completedByProUserId}, "updatedAt" = NOW()
      WHERE id = ${t.id} AND "updatedAt" = ${t.updatedAt} RETURNING *`);
    if (!r.length) return bad('CONFLICT', 'Cette tâche a été modifiée entre-temps. Rechargez la page.', 409);
    if (t.caseId && set.status) await caseEvent(tx, { id: t.caseId, structureId: t.structureId }, ctx, 'TASK', t.status, set.status);
    let next = null;
    if (done && t.recurrence && t.dueAt) {   // the next occurrence (idempotent: completing twice never creates two)
      const nid = crypto.randomUUID();
      const n = await rows(tx, sql`INSERT INTO "ProTask" (id, "structureId", "caseId", "episodeId", "goalKey", "appointmentId", "taskTypeCode", "detailSealed", "assigneeKind", "assigneeProUserId", "assigneeOrgUnitId", "assigneeStructureId",
          status, priority, "dueAt", recurrence, "createdByProUserId", "idempotencyKey", "updatedAt")
        VALUES (${nid}, ${t.structureId}, ${t.caseId}, ${t.episodeId}, ${t.goalKey}, NULL, ${t.taskTypeCode}, ${t.detailSealed}, ${t.assigneeKind}, ${t.assigneeProUserId}, ${t.assigneeOrgUnitId}, ${t.assigneeStructureId},
          'OPEN', ${t.priority}, ${addPeriod(t.dueAt, t.recurrence)}, ${t.recurrence}, ${ctx.userId}, ${`next-${t.id}`.slice(0, 64)}, NOW()) ON CONFLICT DO NOTHING RETURNING id`);
      next = n[0]?.id || null;
    }
    return { ok: true, status: 200, task: publicTask(r[0], env), nextTaskId: next };
  });
}

/** the task lists of « Tâches & suivi » (server-side filter, sort, pagination) */
export async function listTasks(ctx, q = {}, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env;
  if (!(await one(db, sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`))) return bad('forbidden', 'Accès refusé.', 403);
  const view = String(q.view || 'mine');
  const views = {
    mine: sql`t."assigneeProUserId" = ${ctx.userId} AND ${OPEN}`,
    team: isAdmin(ctx) ? sql`${OPEN}` : sql`t."assigneeKind" = 'TEAM' AND ${OPEN}`,
    overdue: sql`${OPEN} AND t."dueAt" < NOW() AND (t."snoozedUntil" IS NULL OR t."snoozedUntil" < NOW())`,
    due_soon: sql`${OPEN} AND t."dueAt" >= NOW() AND t."dueAt" < NOW() + interval '7 days'`,
    waiting: sql`t.status = 'WAITING'`,
    citizen: sql`t."assigneeKind" = 'CITIZEN' AND ${OPEN}`,
    partner: sql`t."assigneeKind" = 'PARTNER' AND ${OPEN}`,
    manager: isAdmin(ctx) ? sql`t."taskTypeCode" IN (${manager(MANAGER_TASK_TYPES)}) AND ${OPEN}` : null,
    done: sql`t.status IN ('DONE', 'CANCELLED')`,
  };
  if (!(view in views)) return bad('INVALID_VIEW', 'Vue inconnue.');
  if (views[view] === null) return bad('forbidden', 'Cette vue est réservée aux responsables de la structure.', 403);
  const size = Math.min(50, Math.max(5, Number(q.pageSize) || 25)); const page = Math.max(1, Number(q.page) || 1);
  const order = q.sort === 'updated' ? sql`t."updatedAt" DESC` : q.sort === 'priority' ? sql`(t.priority = 'HIGH') DESC, t."dueAt" NULLS LAST` : sql`t."dueAt" NULLS LAST, t."createdAt"`;
  const where = sql`${taskVisibleSql(ctx)} AND ${views[view]}`;
  const [{ n }] = await rows(db, sql`SELECT count(*)::int AS n FROM "ProTask" t WHERE ${where}`);
  const list = await rows(db, sql`SELECT t.* FROM "ProTask" t WHERE ${where} ORDER BY ${order} LIMIT ${size} OFFSET ${(page - 1) * size}`);
  return { ok: true, status: 200, view, page, pageSize: size, total: n, tasks: list.map((t) => publicTask(t, env)) };
}

/**
 * M10 — stalled situations of the cases the caller may open: a proposal unanswered, an active accompaniment without any contact or dated next step,
 * a task overdue, a task waiting for a long time. Each item says what, why, who is next and for how long. Nothing is closed by this.
 */
export async function stalledSituations(ctx, db = defaultDb, { limit = 100 } = {}) {
  if (!(await one(db, sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`))) return bad('forbidden', 'Accès refusé.', 403);
  const access = caseRecordAccessSql(sql`c."sharedDiagnosticId"`, ctx);
  const scope = isAdmin(ctx) ? sql`TRUE` : sql`c."assigneeProUserId" = ${ctx.userId}`;
  const proposals = await rows(db, sql`SELECT c.id AS "caseId", e.id AS "episodeId", e.kind, e."openedAt" AS since FROM "ProCaseEpisode" e JOIN "ProCase" c ON c.id = e."caseId"
    WHERE c."structureId" = ${ctx.structureId} AND ${scope} AND ${access} AND e.status = 'PROPOSED' AND e."openedAt" < NOW() - make_interval(days => ${STALL.PROPOSAL_DAYS}) LIMIT ${limit}`);
  const silent = await rows(db, sql`SELECT c.id AS "caseId", e.id AS "episodeId", e.kind, c."assigneeProUserId" AS "assigneeId",
      GREATEST(e."updatedAt", COALESCE((SELECT max(x."occurredAt") FROM "ProCaseContact" x WHERE x."caseId" = c.id), e."openedAt")) AS since
    FROM "ProCaseEpisode" e JOIN "ProCase" c ON c.id = e."caseId"
    WHERE c."structureId" = ${ctx.structureId} AND ${scope} AND ${access} AND e.status = 'ACTIVE'
      AND GREATEST(e."updatedAt", COALESCE((SELECT max(x."occurredAt") FROM "ProCaseContact" x WHERE x."caseId" = c.id), e."openedAt")) < NOW() - make_interval(days => ${STALL.ACTIVE_SILENT_DAYS})
      AND NOT EXISTS (SELECT 1 FROM "ProTask" t WHERE t."caseId" = c.id AND t.status IN ('OPEN', 'IN_PROGRESS', 'WAITING') AND t."dueAt" > NOW()) LIMIT ${limit}`);
  const tasks = await rows(db, sql`SELECT t.id AS "taskId", t."caseId", t."taskTypeCode", t."assigneeKind", t."assigneeProUserId" AS "assigneeId", t.status, COALESCE(t."dueAt", t."updatedAt") AS since
    FROM "ProTask" t WHERE ${taskVisibleSql(ctx)} AND ${isAdmin(ctx) ? sql`TRUE` : sql`(t."assigneeProUserId" = ${ctx.userId} OR t."assigneeKind" IN ('CITIZEN', 'PARTNER'))`}
      AND ((${OPEN} AND t.status <> 'WAITING' AND t."dueAt" < NOW() - make_interval(days => ${STALL.TASK_OVERDUE_DAYS}) AND (t."snoozedUntil" IS NULL OR t."snoozedUntil" < NOW()))
        OR (t.status = 'WAITING' AND t."updatedAt" < NOW() - make_interval(days => ${STALL.WAITING_DAYS}))) LIMIT ${limit}`);
  const days = (d) => Math.floor((Date.now() - new Date(d).getTime()) / 864e5);
  // R11-M (M10 + D1-§11B-09): the stalled referrals of both families (late answer, accepted without a step, ended without a follow-up), with the
  // responsible member (never a departed one) and the backup (administrators / unit managers); codes and ids only (api/_services/referral-lifecycle.js)
  const referrals = await stalledReferralItems(ctx, db, { limit }).catch(() => []);
  const items = [
    ...referrals,
    ...proposals.map((p) => ({ what: 'PROPOSAL', why: 'NO_ANSWER_FROM_PERSON', next: 'PERSON', caseId: p.caseId, episodeId: p.episodeId, kind: p.kind, days: days(p.since) })),
    ...silent.map((p) => ({ what: 'ACCOMPANIMENT', why: 'NO_CONTACT_NO_NEXT_STEP', next: p.assigneeId ? 'PROFESSIONAL' : 'UNASSIGNED', assigneeId: p.assigneeId, caseId: p.caseId, episodeId: p.episodeId, kind: p.kind, days: days(p.since) })),
    ...tasks.map((t) => ({ what: 'TASK', why: t.status === 'WAITING' ? 'WAITING_TOO_LONG' : 'TASK_OVERDUE', next: t.assigneeKind === 'PROFESSIONAL' ? (t.assigneeId ? 'PROFESSIONAL' : 'UNASSIGNED') : t.assigneeKind,
      assigneeId: t.assigneeId, caseId: t.caseId, taskId: t.taskId, kind: t.taskTypeCode, days: days(t.since) })),
  ].sort((a, b) => b.days - a.days);
  return { ok: true, status: 200, items, thresholds: STALL };
}

/** escalate a stalled situation to the organisation's administrators: one review task per case and week (deduplicated) */
export async function escalate(caseId, ctx, db = defaultDb) {
  const c = await openCaseRecord(caseId, ctx, db);
  if (!c) return notFound();
  const week = new Date(); week.setUTCHours(0, 0, 0, 0); week.setUTCDate(week.getUTCDate() - ((week.getUTCDay() + 6) % 7));
  const key = `esc-${c.id}-${week.toISOString().slice(0, 10)}`.slice(0, 64);
  const r = await rows(db, sql`INSERT INTO "ProTask" (id, "structureId", "caseId", "taskTypeCode", "assigneeKind", status, priority, "dueAt", "createdByProUserId", "idempotencyKey", "updatedAt")
    VALUES (${crypto.randomUUID()}, ${c.structureId}, ${c.id}, 'CASE_REVIEW_ESCALATION', 'PROFESSIONAL', 'OPEN', 'HIGH', ${new Date(Date.now() + 3 * 864e5)}, ${ctx.userId}, ${key}, NOW()) ON CONFLICT DO NOTHING RETURNING id`);
  if (r.length) { await caseEvent(db, c, ctx, 'TASK', null, 'CASE_REVIEW_ESCALATION'); await notifyAdmins(db, c.structureId, 'case_review_requested', { caseId: c.id }); }
  return { ok: true, status: r.length ? 201 : 200, deduplicated: !r.length };
}

/** « Mon bureau du jour »: counters of real lists (null = not evaluable here, never a fake zero) */
export async function desk(ctx, deps = {}) {
  const db = deps.db || defaultDb; const agendaOpen = deps.agendaOpen !== false;
  if (!(await one(db, sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`))) return bad('forbidden', 'Accès refusé.', 403);
  await syncQueue(ctx, db);   // AUD-410: the « à attribuer » counter includes a dossier just shared with the organisation
  const access = caseRecordAccessSql(sql`c."sharedDiagnosticId"`, ctx);
  const n = async (q) => Number((await one(db, q))?.n ?? 0);
  const startDay = new Date(); startDay.setHours(0, 0, 0, 0); const endDay = new Date(startDay.getTime() + 864e5);
  const mineAppt = isAdmin(ctx) ? sql`TRUE` : sql`(a."createdByProUserId" = ${ctx.userId} OR a."createdByProUserId" IS NULL)`;
  const counters = {
    todayAppointments: agendaOpen ? await n(sql`SELECT count(*)::int AS n FROM "ProAppointment" a WHERE a."structureId" = ${ctx.structureId} AND ${mineAppt} AND a."startAt" >= ${startDay} AND a."startAt" < ${endDay} AND a.status IN ('booked', 'confirmed')`) : null,
    newRequests: agendaOpen ? await n(sql`SELECT count(*)::int AS n FROM "ProAppointment" a WHERE a."structureId" = ${ctx.structureId} AND a.status = 'requested' AND a."startAt" > NOW()`) : null,
    activeCases: await n(sql`SELECT count(*)::int AS n FROM "ProCase" c WHERE c."structureId" = ${ctx.structureId} AND c."assigneeProUserId" = ${ctx.userId} AND c.status <> 'CLOSED' AND ${access}`),
    toAssign: await n(sql`SELECT count(*)::int AS n FROM "ProCase" c WHERE c."structureId" = ${ctx.structureId} AND c.status <> 'CLOSED' AND ${access}
      AND (c."assigneeProUserId" IS NULL OR NOT EXISTS (SELECT 1 FROM "ProUser" u WHERE u.id = c."assigneeProUserId" AND u.status = 'active'))`),
    awaitingPerson: await n(sql`SELECT count(*)::int AS n FROM "ProCaseEpisode" e JOIN "ProCase" c ON c.id = e."caseId" WHERE c."structureId" = ${ctx.structureId} AND e.status = 'PROPOSED' AND ${access}
      AND ${isAdmin(ctx) ? sql`TRUE` : sql`c."assigneeProUserId" = ${ctx.userId}`}`),
    tasksOpen: await n(sql`SELECT count(*)::int AS n FROM "ProTask" t WHERE ${taskVisibleSql(ctx)} AND t."assigneeProUserId" = ${ctx.userId} AND ${OPEN}`),
    tasksOverdue: await n(sql`SELECT count(*)::int AS n FROM "ProTask" t WHERE ${taskVisibleSql(ctx)} AND t."assigneeProUserId" = ${ctx.userId} AND ${OPEN} AND t."dueAt" < NOW() AND (t."snoozedUntil" IS NULL OR t."snoozedUntil" < NOW())`),
    deadlines: await n(sql`SELECT count(*)::int AS n FROM "ProTask" t WHERE ${taskVisibleSql(ctx)} AND ${OPEN} AND t."dueAt" >= NOW() AND t."dueAt" < NOW() + interval '7 days'
      AND (t."assigneeProUserId" = ${ctx.userId} OR ${isAdmin(ctx) ? sql`TRUE` : sql`FALSE`})`),
    managerTasks: isAdmin(ctx) ? await n(sql`SELECT count(*)::int AS n FROM "ProTask" t WHERE ${taskVisibleSql(ctx)} AND t."taskTypeCode" IN (${manager(MANAGER_TASK_TYPES)}) AND ${OPEN}`) : null,
  };
  const stalled = await stalledSituations(ctx, db, { limit: 200 });
  counters.stalled = stalled.ok ? stalled.items.length : null;
  return { ok: true, status: 200, counters, admin: isAdmin(ctx) };
}

/**
 * AUD-006 — departure or suspension of a member: their open cases are NOT transferred (confidential files are never moved because someone left). Each
 * open case they held gets ONE hand-over task for the manager doing the departure (idempotent), the cases stay visible to administrators in « À attribuer »
 * (assignee inactive), and the member's own open tasks go back to the organisation's queue. Returns the number of hand-over tasks.
 */
export async function handoverTasksForDeparture(leavingUserId, ctx, db = defaultDb) {
  const cases = await rows(db, sql`SELECT id, "structureId" FROM "ProCase" WHERE "structureId" = ${ctx.structureId} AND "assigneeProUserId" = ${leavingUserId} AND status <> 'CLOSED'`);
  let created = 0;
  for (const c of cases) {
    const r = await rows(db, sql`INSERT INTO "ProTask" (id, "structureId", "caseId", "taskTypeCode", "assigneeKind", "assigneeProUserId", status, priority, "dueAt", "createdByProUserId", "idempotencyKey", "updatedAt")
      VALUES (${crypto.randomUUID()}, ${c.structureId}, ${c.id}, 'CASE_HANDOVER', 'PROFESSIONAL', ${ctx.userId}, 'OPEN', 'HIGH', ${new Date(Date.now() + 5 * 864e5)}, ${ctx.userId}, ${`handover-${c.id}`.slice(0, 64)}, NOW())
      ON CONFLICT DO NOTHING RETURNING id`);
    if (r.length) { created += 1; await caseEvent(db, c, ctx, 'TASK', leavingUserId, 'CASE_HANDOVER'); }
  }
  await db.execute(sql`UPDATE "ProTask" SET "assigneeProUserId" = NULL, "updatedAt" = NOW() WHERE "structureId" = ${ctx.structureId} AND "assigneeProUserId" = ${leavingUserId} AND status IN ('OPEN', 'IN_PROGRESS', 'WAITING')`);
  return created;
}

/** due-task reminders: one in-app notice per task and day at most (deduplicated by the unread coalescing of pro-notifications) */
export async function sendDueTaskReminders(db = defaultDb, { now = new Date(), limit = 500, send } = {}) {
  const due = await rows(db, sql`SELECT t.id, t."structureId", t."assigneeProUserId", t."caseId" FROM "ProTask" t JOIN "ProUser" u ON u.id = t."assigneeProUserId" AND u.status = 'active'
    WHERE t.status IN ('OPEN', 'IN_PROGRESS') AND t."dueAt" IS NOT NULL AND t."dueAt" < ${new Date(now.getTime() + 864e5)} AND (t."snoozedUntil" IS NULL OR t."snoozedUntil" < ${now}) LIMIT ${limit}`);
  let sent = 0;
  for (const t of due) { if (await notifyMember(t.assigneeProUserId, t.structureId, 'case_task_due', { caseId: t.caseId || undefined }, { coalesceUnread: true, send })) sent += 1; }
  return { due: due.length, sent };
}

async function notifyMember(userId, structureId, type, metadata, { coalesceUnread = false, send } = {}) {
  try {
    const fn = send || (await import('./pro-notifications.js')).notify;
    const title = type === 'case_task_due' ? 'Une tâche arrive à échéance' : 'Une tâche vous a été confiée';
    await fn({ structureId, to: [userId], type, title, message: `${title} dans votre espace.`, metadata: metadata?.caseId ? { caseId: metadata.caseId } : undefined, coalesceUnread });
    return true;
  } catch { return false; }
}
async function notifyAdmins(db, structureId, type, metadata) {
  try {
    const admins = await rows(db, sql`SELECT id FROM "ProUser" WHERE "structureId" = ${structureId} AND status = 'active' AND upper(role) = 'STRUCTURE_ADMIN' LIMIT 50`);
    if (!admins.length) return;
    const { notify } = await import('./pro-notifications.js');
    await notify({ structureId, to: admins.map((a) => a.id), type, title: 'Un dossier demande une revue', message: 'Un dossier vous a été signalé pour une revue.', metadata });
  } catch { /* best effort */ }
}
