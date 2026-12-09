// @ts-nocheck
/**
 * R11 phase B — OWNER:PRO-01 « rendez-vous → accompagnement » (directive 01 §3; D1-§3-01 … D1-§3-14).
 *
 * From an appointment of the organisation with an AUTHENTICATED person (ProAppointment.citizenUserId), the professional records the meeting (date, channel,
 * attendance, purpose, optional duration, a factual summary → protected narrative store, an optional follow-up date and person in charge) and picks ONE
 * explicit next step (NEXT_STEPS of casework.js). What is created:
 *   - the case: the organisation's existing case on a dossier the person shared (one candidate → used; several → the professional chooses explicitly;
 *     never merged by name or e-mail), else the organisation's CASE ANCHOR for this person (share-access CASE_ANCHOR_SUBJECT: content-free, owned by the
 *     person's account, one per person × organisation — another organisation never sees it). A booking alone creates nothing.
 *   - one episode: INFORMATION_ONLY / ONE_OFF_INTERVENTION / REFERRAL / NO_FOLLOW_UP / CITIZEN_DECLINES → a ONE_OFF episode closed at once (one-off help
 *     never becomes an accompaniment); FOLLOW_UP_PROPOSED / ONGOING_ACCEPTED → a PROPOSAL the person accepts or refuses in Mon Espace (refusing has no
 *     effect on any other service); PENDING_EVALUATION → a TRIAGE episode.
 *   - the appointment link (ProCaseAppointmentLink INTAKE), the meeting as a ProCaseContact, an optional follow-up task.
 * Idempotent: a retry (same idempotency key) or a second intake on the same appointment returns the first one; a person-level advisory lock serialises
 * two professionals recording at once, so a person never gets two anchors or two live episodes of a kind.
 * An appointment without an account (account-free booking, structure-created without a person) cannot be the start of a case: refused, nothing written.
 */
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { CASE_ANCHOR_SUBJECT, activeMemberSql, caseAccessSql, referralGrantLapsedSql } from '../_utils/share-access.js';
import { restrictedDossierSql } from './processing-restriction.js';
import { CONSENTED_KINDS, KEY, NEXT_STEPS, bad, caseEvent, dateOf, insertEpisode, observe, one, publicEpisode, rows, syncCaseStatus } from './casework.js';
import { narrativeColumn, narrativeState } from './casework-narrative.js';
import { MEMBER_LABEL_SQL } from '../_utils/member-label.js';

export const CHANNELS = Object.freeze(['IN_PERSON', 'PHONE', 'VIDEO', 'EMAIL', 'MESSAGE', 'HOME_VISIT', 'LETTER', 'OTHER']);
export const ATTENDANCE = Object.freeze(['HELD', 'NO_SHOW', 'CANCELLED_BY_PERSON', 'CANCELLED_BY_STRUCTURE']);
/** what the meeting was about (closed list; the wording is in the interface) */
export const PURPOSES = Object.freeze(['FIRST_MEETING', 'RIGHTS_ACCESS', 'ADMIN_HELP', 'HOUSING', 'EMPLOYMENT', 'BUDGET', 'HEALTH_ACCESS', 'FAMILY', 'MOBILITY', 'DIGITAL', 'OTHER']);
/** what an accompaniment proposal says is shared with the organisation, and why (codes; the person reads the wording) */
export const SHARED_ITEMS = Object.freeze(['MEETING_RECORDS', 'PLAN_AND_GOALS', 'TASKS', 'APPOINTMENTS', 'DOCUMENTS_YOU_CHOOSE']);
const ANCHOR_DAYS = 400;

/** the appointment of the organisation (or null) */
async function appointmentOf(appointmentId, ctx, db) {
  // nosemgrep: regex_dos -- constant linear-time regex (no nested unbounded quantifier) on bounded or trusted input
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(appointmentId || ''))) return null;
  return one(db, sql`SELECT id, "structureId", "serviceId", "startAt", status, "citizenUserId", "createdByProUserId" FROM "ProAppointment" WHERE id = ${String(appointmentId)} AND "structureId" = ${ctx.structureId}`);
}

/** the organisation's cases for this person that a new intake could join: shared dossiers (active grant) and the anchor — ids and states only */
async function candidatesOf(citizenId, ctx, db) {
  return rows(db, sql`SELECT c.id, c.status, c."openedAt", c."assigneeProUserId" AS "assigneeId", (d."subjectType" = ${CASE_ANCHOR_SUBJECT}) AS anchor,
      ${caseAccessSql(sql`c."sharedDiagnosticId"`, ctx)} AS "canOpen"
    FROM "ProCase" c JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId"
    WHERE c."structureId" = ${ctx.structureId} AND d."ownerCitizenId" = ${citizenId} AND NOT ${restrictedDossierSql(sql`c."sharedDiagnosticId"`)}
      AND (d."subjectType" = ${CASE_ANCHOR_SUBJECT} OR EXISTS (SELECT 1 FROM "SharedDossierGrant" g WHERE g."sharedDiagnosticId" = d.id AND g."structureId" = c."structureId" AND g."revokedAt" IS NULL AND NOT ${referralGrantLapsedSql('g')}))
    ORDER BY anchor, c."openedAt"`);
}

/** GET: what the intake panel of an appointment needs (no dossier content, no narrative) */
export async function intakeState(appointmentId, ctx, db = defaultDb) {
  if (!(await one(db, sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`))) return bad('forbidden', 'Accès refusé.', 403);
  const a = await appointmentOf(appointmentId, ctx, db);
  if (!a) return bad('not_found', 'Rendez-vous introuvable.', 404);
  const link = await one(db, sql`SELECT l."caseId", l."episodeId", e.kind, e.status, e."nextStepCode", e."citizenDecision" FROM "ProCaseAppointmentLink" l LEFT JOIN "ProCaseEpisode" e ON e.id = l."episodeId"
    WHERE l."appointmentId" = ${a.id} AND l."structureId" = ${ctx.structureId} AND l."linkKind" = 'INTAKE' ORDER BY l."createdAt" LIMIT 1`);
  const candidates = a.citizenUserId ? (await candidatesOf(a.citizenUserId, ctx, db)).map((r) => ({ id: r.canOpen ? r.id : null, anchor: r.anchor, status: r.status, openedAt: r.openedAt, followedByColleague: !r.canOpen })) : [];
  // 02/12/2026: the « person in charge » choices are labelled by display name or « Membre xxxx », never by login e-mail
  const members = (await rows(db, sql`SELECT u.id, ${MEMBER_LABEL_SQL} AS label FROM "ProUser" u LEFT JOIN "ProProfile" p ON p."proUserId" = u.id
    WHERE u."structureId" = ${ctx.structureId} AND u.status = 'active' AND upper(u.role) IN ('PRO', 'STRUCTURE_ADMIN') ORDER BY label, u.id LIMIT 200`));
  return { ok: true, status: 200, appointment: { id: a.id, startAt: a.startAt, status: a.status, hasAccount: Boolean(a.citizenUserId) },
    intake: link ? { caseId: link.caseId, episode: link.kind ? { id: link.episodeId, kind: link.kind, status: link.status, nextStepCode: link.nextStepCode, citizenDecision: link.citizenDecision } : null } : null,
    candidates, members, narrative: narrativeState().mode,
    vocab: { nextSteps: Object.keys(NEXT_STEPS), channels: CHANNELS, attendance: ATTENDANCE, purposes: PURPOSES, sharedItems: SHARED_ITEMS } };
}

/**
 * POST: record the meeting and the next step.
 * input { idempotencyKey, caseId?, occurredAt?, channel, attendance?, purposeCode, durationMinutes?, summary?, nextStep, followUpAt?, personInChargeId?, sharedItems? }
 */
export async function recordIntake(appointmentId, input, ctx, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env;
  const key = String(input?.idempotencyKey || '');
  if (!KEY.test(key)) return bad('INVALID_KEY', 'Clé de requête invalide (rechargez la page).');
  const nextStep = String(input?.nextStep || '');
  const step = NEXT_STEPS[nextStep];
  if (!step) return bad('INVALID_NEXT_STEP', 'Choisissez la suite donnée à l’entretien.');
  const channel = String(input?.channel || 'IN_PERSON');
  if (!CHANNELS.includes(channel)) return bad('INVALID_CHANNEL', 'Canal inconnu.');
  const attendance = String(input?.attendance || 'HELD');
  if (!ATTENDANCE.includes(attendance)) return bad('INVALID_ATTENDANCE', 'Présence inconnue.');
  if (attendance !== 'HELD' && !['NO_FOLLOW_UP', 'PENDING_EVALUATION'].includes(nextStep)) return bad('NEXT_STEP_NEEDS_MEETING', 'Sans entretien tenu, la suite possible est « pas de suite » ou « évaluation en attente ».');
  const purpose = String(input?.purposeCode || 'FIRST_MEETING');
  if (!PURPOSES.includes(purpose)) return bad('INVALID_PURPOSE', 'Objet de l’entretien inconnu.');
  const occurredAt = input?.occurredAt ? dateOf(input.occurredAt, { past: 400, future: 1 }) : new Date();
  if (!occurredAt) return bad('INVALID_DATE', 'Date de l’entretien invalide.');
  const followUpAt = dateOf(input?.followUpAt, { past: 1, future: 730 });
  if (followUpAt === undefined) return bad('INVALID_FOLLOW_UP', 'Date de suivi invalide.');
  const duration = input?.durationMinutes === undefined || input?.durationMinutes === null || input?.durationMinutes === '' ? null : Number(input.durationMinutes);
  if (duration !== null && !(Number.isInteger(duration) && duration >= 0 && duration <= 1440)) return bad('INVALID_DURATION', 'Durée invalide (en minutes).');
  const sharedItems = [...new Set((Array.isArray(input?.sharedItems) ? input.sharedItems : []).map(String))].filter((x) => SHARED_ITEMS.includes(x));
  // the narrative is checked BEFORE anything is written (LAB: sealed in the row; deployed: refused here, the browser sends it to the HDS service)
  const pre = narrativeColumn('precheck', input?.summary, env);
  if (!pre.ok) return pre;
  const inCharge = input?.personInChargeId ? String(input.personInChargeId) : null;
  if (inCharge && !(await one(db, sql`SELECT 1 AS ok FROM "ProUser" WHERE id = ${inCharge} AND "structureId" = ${ctx.structureId} AND status = 'active' AND upper(role) IN ('PRO', 'STRUCTURE_ADMIN')`))) {
    return bad('INVALID_ASSIGNEE', 'La personne choisie n’est pas un membre actif de la structure.');
  }
  return db.transaction(async (tx) => {
    if (!(await one(tx, sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`))) return bad('forbidden', 'Accès refusé.', 403);
    const a = await appointmentOf(appointmentId, ctx, tx);
    if (!a) return bad('not_found', 'Rendez-vous introuvable.', 404);
    if (!a.citizenUserId) return bad('NO_CITIZEN_ACCOUNT', 'Ce rendez-vous n’est rattaché à aucun compte : il ne peut pas ouvrir un dossier de suivi (la personne n’a rien à accepter ni à consulter).', 409);
    // one person at a time inside the organisation: two intakes at once never create two anchors or two live episodes of a kind
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`casework:intake:${ctx.structureId}:${a.citizenUserId}`}, 0))`);
    const prior = await one(tx, sql`SELECT l."caseId", l."episodeId" FROM "ProCaseAppointmentLink" l WHERE l."appointmentId" = ${a.id} AND l."linkKind" = 'INTAKE' AND l."structureId" = ${ctx.structureId}`);
    if (prior) {
      const e = prior.episodeId ? await one(tx, sql`SELECT * FROM "ProCaseEpisode" WHERE id = ${prior.episodeId}`) : null;
      return { ok: true, status: 200, replay: true, caseId: prior.caseId, episode: e ? publicEpisode(e) : null };
    }
    // the case: an explicit choice, the single existing case, or the organisation's anchor for this person
    const cands = await candidatesOf(a.citizenUserId, ctx, tx);
    let c = null;
    if (input?.caseId) {
      const pick = cands.find((x) => x.id === String(input.caseId));
      if (!pick) return bad('INVALID_CASE', 'Ce dossier n’est pas un dossier de cette personne dans votre structure.', 400);
      c = pick;
    } else if (cands.length > 1) {
      return bad('CASE_CHOICE_REQUIRED', 'Cette personne a plusieurs dossiers dans votre structure : choisissez celui auquel rattacher l’entretien.', 409);
    } else c = cands[0] || null;
    if (c && !c.canOpen) return bad('CASE_FOLLOWED_BY_COLLEAGUE', 'Le dossier de cette personne est suivi par un·e collègue : demandez-lui, ou à un·e responsable, d’enregistrer l’entretien.', 409);
    if (!c) {
      const dossierId = crypto.randomUUID(); const caseId = crypto.randomUUID();
      await tx.execute(sql`INSERT INTO "SharedDiagnostic" (id, "expiresAt", situation, results, "viewCount", "subjectType", "ownerCitizenId", "privacySubjectId")
        VALUES (${dossierId}, ${new Date(Date.now() + ANCHOR_DAYS * 864e5)}, ${JSON.stringify({})}::jsonb, ${JSON.stringify({})}::jsonb, 0, ${CASE_ANCHOR_SUBJECT}, ${a.citizenUserId}, ${a.citizenUserId})`);
      await tx.execute(sql`INSERT INTO "ProCase" (id, "sharedDiagnosticId", "structureId", status, "updatedAt") VALUES (${caseId}, ${dossierId}, ${ctx.structureId}, 'NEW', NOW())`);
      c = { id: caseId, structureId: ctx.structureId, status: 'NEW', assigneeId: null };
      await caseEvent(tx, c, ctx, 'OPENED', null, 'NEW');
    }
    const caseRow = { id: c.id, structureId: ctx.structureId };
    const summary = /** @type {{ ok: true, value: string | null }} */ (narrativeColumn(c.id, input?.summary, env));
    const closeWith = step.closeWith || null;
    const consented = CONSENTED_KINDS.includes(step.kind);
    const out = await insertEpisode(tx, caseRow, ctx, { kind: step.kind, status: closeWith ? 'CLOSED' : consented ? 'PROPOSED' : 'ACTIVE', nextStepCode: nextStep,
      sourceAppointmentId: a.id, idempotencyKey: key, closeWith });
    const ep = out.episode;
    await tx.execute(sql`INSERT INTO "ProCaseAppointmentLink" (id, "structureId", "caseId", "appointmentId", "episodeId", "linkKind", "linkedByProUserId", "updatedAt")
      VALUES (${crypto.randomUUID()}, ${ctx.structureId}, ${c.id}, ${a.id}, ${ep.id}, 'INTAKE', ${ctx.userId}, NOW()) ON CONFLICT ("caseId", "appointmentId") DO NOTHING`);
    await caseEvent(tx, caseRow, ctx, 'APPOINTMENT_LINKED', null, 'INTAKE');
    const contactId = crypto.randomUUID();
    await tx.execute(sql`INSERT INTO "ProCaseContact" (id, "structureId", "caseId", "episodeId", "appointmentId", channel, "purposeCode", attendance, "occurredAt", "durationMinutes", visibility, "summarySealed", "authorProUserId")
      VALUES (${contactId}, ${ctx.structureId}, ${c.id}, ${ep.id}, ${a.id}, ${channel}, ${purpose}, ${attendance}, ${occurredAt}, ${duration}, 'INTERNAL', ${summary.value}, ${ctx.userId})`);
    await caseEvent(tx, caseRow, ctx, 'CONTACT_RECORDED', channel, attendance);
    if (closeWith && out.created) {
      await observe(tx, caseRow, { episodeId: ep.id, dimension: 'CLOSURE_REASON', valueCode: closeWith, source: 'PROFESSIONAL', by: ctx.userId });
      if (step.service && step.service !== 'UNKNOWN') await observe(tx, caseRow, { episodeId: ep.id, dimension: 'SERVICE_DELIVERED', valueCode: step.service, source: 'PROFESSIONAL', by: ctx.userId });
    }
    // the person in charge: an active member; it becomes the assignee only of a case nobody holds (a held case is reassigned by a manager, explicitly)
    let assignee = c.assigneeId || null;
    if (inCharge) {
      if (!assignee) {
        const moved = await rows(tx, sql`UPDATE "ProCase" SET "assigneeProUserId" = ${inCharge}, "updatedAt" = NOW() WHERE id = ${c.id} AND "assigneeProUserId" IS NULL RETURNING id`);
        if (moved.length) { assignee = inCharge; await caseEvent(tx, caseRow, ctx, 'ASSIGNED', null, inCharge); }
      }
    }
    let taskId = null;
    if (followUpAt) {
      taskId = crypto.randomUUID();
      const t = await rows(tx, sql`INSERT INTO "ProTask" (id, "structureId", "caseId", "episodeId", "appointmentId", "taskTypeCode", "assigneeKind", "assigneeProUserId", status, priority, "dueAt", "createdByProUserId", "idempotencyKey", "updatedAt")
        VALUES (${taskId}, ${ctx.structureId}, ${c.id}, ${ep.id}, ${a.id}, 'FOLLOW_UP', 'PROFESSIONAL', ${inCharge || assignee || ctx.userId}, 'OPEN', 'NORMAL', ${followUpAt}, ${ctx.userId}, ${`${key}:fu`}, NOW())
        ON CONFLICT DO NOTHING RETURNING id`);
      if (t.length) await caseEvent(tx, caseRow, ctx, 'TASK', null, 'FOLLOW_UP'); else taskId = null;
    }
    if (consented && sharedItems.length && out.created) await caseEvent(tx, caseRow, ctx, 'EPISODE_STATUS', 'SHARED_ITEMS', sharedItems.join('+').slice(0, 120));
    await syncCaseStatus(tx, caseRow, ctx);
    return { ok: true, status: 201, caseId: c.id, episode: publicEpisode(ep), contactId, taskId, narrativeRef: `contact:${contactId}`, narrative: narrativeState(env).mode };
  });
}
