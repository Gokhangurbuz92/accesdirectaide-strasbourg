/**
 * R11 phase D (addendum 02 §4, register D2-§4-01…09, D3 M09 / M14) — the full handling of an appointment REQUEST by the structure, for a structure on the
 * V2 allocation engine (rdv-allocation.js allocationV2Active). It EXTENDS api/_services/rdv-requests.js (R42/R44 ACCEPT / REFUSE, kept unchanged for
 * every other structure); one action = one AppointmentRequestAction row (append-only, idempotency key unique per appointment) written in the SAME
 * transaction as the appointment's compare-and-set.
 *
 *   ACCEPT                 requested | clarification_requested → confirmed
 *   REFUSE                 requested | clarification_requested → refused        structured reason + standard citizen explanation MANDATORY (server);
 *                                                                                OTHER / « standard not enough » → sealed additional explanation
 *   REQUEST_CLARIFICATION  requested → clarification_requested                  standard question (+ sealed text for OTHER); the slot stays held
 *   PROPOSE_SLOT           requested | clarification_requested → alternative_proposed   the new slot is RESERVED under the booking locks (never promised
 *                                                                                unreserved); the person accepts (confirmed) or declines (cancelled)
 *   REASSIGN_INTERNAL      requested | clarification_requested | confirmed | booked → same status (professional only) or reassignment_proposed
 *                          (service or modality changes: the person must confirm). Target re-checked under the locks: eligibility (service scope,
 *                          functions, modality, replacement), agenda, absences, hours, capacity; resources re-reserved for a new service.
 *   PROPOSE_TRANSFER       requested | clarification_requested → transfer_proposed   prepares a SOCIAL REFERRAL (api/_services/social-referrals.js,
 *                          PENDING_CITIZEN, attached to the person's account): NOTHING is transmitted to the receiving organisation until the person
 *                          consents there; never shown as an appointment; the slot is released.
 * Clarification, reassignment, slot and transfer proposals are never refusals (D2-§4-05). The internal note is sealed apart from what the person reads;
 * no free text in a log, an AuditLog detail, a notice subject or body, or an analytics event (D2-§4-04). Notices: neutral subjects (mail catalogue
 * kinds), a notice failure never undoes an action (it is reported).
 */
import { mailText } from '../_utils/mail-catalogue.js';
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import logger from '../_utils/logger.js';
import { AUTH_ROLE } from '../_utils/auth.js';
import { canManageSchedule } from '../_utils/schedule-permissions.js';
import { caseworkSchemaInstalled } from '../_utils/schema-features.js';
import { CLARIFICATION_CATALOGUE, INTERNAL_NOTE_MAX, NEXT_STEP_TEXT, REQUEST_ACTION_KINDS, cleanFreeText, refusalExplanationFr, validateClarification, validateRefusal } from '../../src/lib/rdvRequestCatalogue.js';
import { CODES } from '../lib/rdv-allocation-rules.js';
import { proProtectedRecords, ProtectedRecordsRefusedError, protectedRecordsRefusal } from './pro-protected-records.js';
import { allocationV2Active, isAllocationCoordinator, latestAllocation, recordAllocation, reserveUnderLock, insertReservations } from './rdv-allocation.js';
import { readBookingConfig } from './rdv-booking-config.js';
import { formatParis, noticeCitizen } from './appointment-notices.js';

/** @type {(r: any) => any[]} */
const rowsOf = (r) => (Array.isArray(r?.rows) ? r.rows : Array.isArray(r) ? r : []);
const bad = (/** @type {number} */ status, /** @type {string} */ code, /** @type {string} */ message, extra = {}) => ({ status, body: { error: code, code, message, ...extra } });

export const FROM = Object.freeze({
  ACCEPT: ['requested', 'clarification_requested'],
  REFUSE: ['requested', 'clarification_requested'],
  REQUEST_CLARIFICATION: ['requested'],
  PROPOSE_SLOT: ['requested', 'clarification_requested'],
  PROPOSE_TRANSFER: ['requested', 'clarification_requested'],
  REASSIGN_INTERNAL: ['requested', 'clarification_requested', 'confirmed', 'booked'],
});
/** the person's possible responses per pending state → next status */
export const CITIZEN_RESPONSES = Object.freeze({
  alternative_proposed: { ACCEPT: 'confirmed', DECLINE: 'cancelled' },
  reassignment_proposed: { ACCEPT: 'confirmed', DECLINE: 'cancelled' },
  clarification_requested: { ACCEPT: 'requested', DECLINE: 'cancelled' },
});
const PENDING_FOR_EXPIRY = ['requested', 'clarification_requested', 'alternative_proposed', 'reassignment_proposed', 'offered'];

/** @typedef {{ structureId: string, userId: string, role: string, mfa?: boolean }} ProCtx */
/** @typedef {{ status: number, body: Record<string, any> }} Outcome */

/**
 * Seals a short text through the protected-records driver (production-locked like case notes). Throws ProtectedRecordsRefusedError when refused.
 * @param {string} appointmentId @param {string | null} text @param {any} records
 */
const sealOrNull = (appointmentId, text, records) => (text ? records.sealRequestText(appointmentId, text) : null);

/**
 * @param {ProCtx} proCtx
 * @param {{ id: string, kind: unknown, idempotencyKey: unknown, expectedStartAt?: unknown, internalNote?: unknown, reasonCode?: unknown, citizenExplanationCode?: unknown,
 *   citizenExtra?: unknown, standardInsufficient?: unknown, questionCode?: unknown, targetProUserId?: unknown, serviceId?: unknown, mode?: unknown, startAt?: unknown,
 *   toStructureId?: unknown, transferReasonCodes?: unknown, ip?: string | null }} input
 * @param {{ database?: typeof defaultDb, now?: Date, records?: any, notice?: typeof noticeCitizen, socialReferrals?: any }} [deps]
 * @returns {Promise<Outcome>}
 */
export async function requestAction(proCtx, input, deps = {}) {
  const database = deps.database ?? defaultDb;
  const now = deps.now ?? new Date();
  const records = deps.records ?? proProtectedRecords;
  const kind = typeof input.kind === 'string' ? input.kind : '';
  if (!REQUEST_ACTION_KINDS.includes(kind)) return bad(400, 'INVALID_ACTION', 'Action inconnue.');
  const key = typeof input.idempotencyKey === 'string' ? input.idempotencyKey.trim() : '';
  if (key.length < 8 || key.length > 128) return bad(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Clé d’idempotence manquante.');
  if (!(await caseworkSchemaInstalled(database))) return bad(503, 'REQUEST_ACTIONS_UNAVAILABLE', 'Cette fonction n’est pas disponible sur ce service.');
  const [row] = rowsOf(await database.execute(sql`SELECT id, "structureId", status, "startAt", "endAt", "serviceId", mode, "citizenUserId", "createdByProUserId" AS pro, notes
    FROM "ProAppointment" WHERE id = ${String(input.id || '')}`));
  if (!row || row.structureId !== proCtx.structureId) return bad(404, 'NOT_FOUND', 'Rendez-vous introuvable.');
  const config = await readBookingConfig(proCtx.structureId, database);
  if (!(await allocationV2Active(config, database))) return bad(409, 'ALLOCATION_V2_NOT_ENABLED', 'Ces actions demandent l’allocation v2 de la structure.');
  const coordinator = await isAllocationCoordinator(proCtx, database);
  const privileged = coordinator || proCtx.role === AUTH_ROLE.STRUCTURE_ADMIN || proCtx.role === AUTH_ROLE.SUPERADMIN || (await canManageSchedule(proCtx, database));
  const allowed = privileged || !row.pro || row.pro === proCtx.userId;
  if (!allowed) return bad(403, 'REQUEST_DECISION_FORBIDDEN', 'Seuls la personne concernée, l’administrateur ou un membre chargé du planning peuvent agir sur cette demande.');
  // AUD-115: an UNASSIGNED request is handed to a colleague or to another organisation only by a coordinator, an administrator or a schedule manager
  if (!row.pro && !privileged && ['REASSIGN_INTERNAL', 'PROPOSE_TRANSFER'].includes(kind)) return bad(403, 'REQUEST_DECISION_FORBIDDEN', 'Une demande non attribuée est réattribuée ou orientée par un coordinateur, l’administrateur ou un membre chargé du planning.');
  // idempotent replay (after the permission check, AUD-115): the same key on the same appointment answers what was recorded, and does nothing again
  const [done] = rowsOf(await database.execute(sql`SELECT kind, "toStatus", "referralId" FROM "AppointmentRequestAction" WHERE "appointmentId" = ${row.id} AND "idempotencyKey" = ${key}`));
  if (done) return done.kind === kind ? { status: 200, body: { ok: true, replay: true, id: row.id, status: done.toStatus } } : bad(409, 'IDEMPOTENCY_KEY_REUSED', 'Cette clé a déjà servi pour une autre action.');
  if (PENDING_FOR_EXPIRY.includes(row.status) && new Date(row.startAt).getTime() <= now.getTime()) {
    await expirePending({ structureId: proCtx.structureId }, { database, now });
    return bad(409, 'REQUEST_EXPIRED', 'L’heure de cette demande est passée : elle a expiré sans être confirmée.');
  }
  if (!FROM[/** @type {keyof typeof FROM} */ (kind)].includes(row.status)) return bad(409, 'REQUEST_NOT_PENDING', 'Cette demande n’est plus dans un état qui permet cette action : rechargez l’agenda.');
  const seen = typeof input.expectedStartAt === 'string' && input.expectedStartAt ? new Date(input.expectedStartAt) : null;
  if (seen && (Number.isNaN(seen.getTime()) || seen.getTime() !== new Date(row.startAt).getTime())) return bad(409, 'APPOINTMENT_CHANGED', 'Cette demande vient d’être modifiée : rechargez l’agenda.');
  const note = cleanFreeText(input.internalNote, { min: 1, max: INTERNAL_NOTE_MAX });
  if (!note.ok) return bad(400, note.code, 'Note interne invalide (texte simple, 1000 caractères au plus).');

  try {
    const sealedNote = sealOrNull(row.id, note.value, records);
    const base = { structureId: proCtx.structureId, appointmentId: row.id, kind, actorProUserId: proCtx.userId, internalNoteSealed: sealedNote, idempotencyKey: key, fromStatus: row.status };
    if (kind === 'ACCEPT') return await simpleTransition(database, row, base, 'confirmed', {}, deps, now);
    if (kind === 'REFUSE') {
      const v = validateRefusal(input);
      if (!v.ok) return bad(400, v.code, 'Un motif structuré et une explication pour la personne sont obligatoires (et un texte complémentaire pour « Autre »).');
      return await simpleTransition(database, row, { ...base, reasonCode: v.reasonCode, citizenExplanationCode: v.citizenExplanationCode, citizenExtraSealed: sealOrNull(row.id, v.citizenExtra, records) }, 'refused', {}, deps, now);
    }
    if (kind === 'REQUEST_CLARIFICATION') {
      const v = validateClarification(input);
      if (!v.ok) return bad(400, v.code, 'Choisissez la question à poser (et précisez-la pour « Autre »).');
      return await simpleTransition(database, row, { ...base, reasonCode: v.questionCode, citizenExtraSealed: sealOrNull(row.id, v.citizenExtra, records), requiresCitizenConfirmation: true }, 'clarification_requested', {}, deps, now);
    }
    if (kind === 'PROPOSE_SLOT') return await proposeSlot(database, row, base, input, config, deps, now);
    if (kind === 'REASSIGN_INTERNAL') return await reassign(database, row, base, input, config, proCtx, coordinator, deps, now);
    return await proposeTransfer(database, row, base, input, proCtx, deps, now);
  } catch (/** @type {any} */ error) {
    if (error instanceof ProtectedRecordsRefusedError) { const r = protectedRecordsRefusal(); return { status: r.status, body: { error: r.code, code: r.code, message: r.message } }; }
    if ((error?.cause?.code || error?.code) === '23505') return bad(409, 'IDEMPOTENCY_KEY_REUSED', 'Cette action a déjà été enregistrée.');
    throw error;
  }
}

/** one AppointmentRequestAction row (inside the caller's transaction) @param {any} tx @param {Record<string, any>} a */
async function insertAction(tx, a) {
  await tx.execute(sql`INSERT INTO "AppointmentRequestAction" (id, "structureId", "appointmentId", kind, "actorProUserId", "reasonCode", "citizenExplanationCode", "citizenExtraSealed",
    "internalNoteSealed", "targetProUserId", "proposedStartAt", "proposedEndAt", "referralKind", "referralId", "requiresCitizenConfirmation", "fromStatus", "toStatus", "idempotencyKey")
    VALUES (${crypto.randomUUID()}, ${a.structureId}, ${a.appointmentId}, ${a.kind}, ${a.actorProUserId}, ${a.reasonCode || null}, ${a.citizenExplanationCode || null}, ${a.citizenExtraSealed || null},
      ${a.internalNoteSealed || null}, ${a.targetProUserId || null}, ${a.proposedStartAt || null}, ${a.proposedEndAt || null}, ${a.referralKind || null}, ${a.referralId || null},
      ${a.requiresCitizenConfirmation === true}, ${a.fromStatus}, ${a.toStatus}, ${a.idempotencyKey})`);
}

/** journal line with codes only (no free text, no personal data) @param {any} tx @param {string} action @param {string} actorId @param {Record<string, unknown>} details */
async function audit(tx, action, actorId, details, entity = 'ProUser') {
  await tx.execute(sql`INSERT INTO "AuditLog" (id, action, actor, actor_id, entity, details) VALUES (${crypto.randomUUID()}, ${action}, ${actorId}, ${actorId}, ${entity}, ${JSON.stringify(details)}::jsonb)`);
}

/**
 * compare-and-set of the status + the action row, in one transaction; then the person's notice (after commit)
 * @param {any} database @param {any} row @param {Record<string, any>} action @param {string} toStatus @param {Record<string, any>} set @param {any} deps @param {Date} now
 */
async function simpleTransition(database, row, action, toStatus, set, deps, now) {
  const written = await database.transaction(async (/** @type {any} */ tx) => {
    const [upd] = rowsOf(await tx.execute(sql`UPDATE "ProAppointment" SET status = ${toStatus}, "updatedAt" = now()
      ${set.releaseSlot ? sql`, "cancelledAt" = ${now}, "cancelledBy" = 'structure'` : sql``}
      WHERE id = ${row.id} AND "structureId" = ${action.structureId} AND status = ${row.status} RETURNING id`));
    if (!upd) return false;
    await insertAction(tx, { ...action, toStatus });
    await audit(tx, `RDV_REQUEST_${action.kind}`, action.actorProUserId, { appointmentId: row.id, structureId: action.structureId, fromStatus: row.status, toStatus,
      ...(action.reasonCode ? { reasonCode: action.reasonCode } : {}), ...(action.citizenExplanationCode ? { explanationCode: action.citizenExplanationCode } : {}) });
    return true;
  });
  if (!written) return bad(409, 'APPOINTMENT_CHANGED', 'Cette demande vient d’être modifiée : rechargez l’agenda.');
  const notification = await tellPerson(row, action.kind, action, deps, database);
  return { status: 200, body: { ok: true, id: row.id, status: toStatus, notification: { citizenEmail: notification } } };
}

/** R11-H (AUD-218): the neutral mail kind of each request action's notice (api/_utils/mail-catalogue.js) — only a refusal is a « réponse à votre demande » */
export const MAIL_KIND_OF_ACTION = Object.freeze({ ACCEPT: 'appointment_confirmation', REFUSE: 'appointment_refusal', REQUEST_CLARIFICATION: 'appointment_question',
  PROPOSE_SLOT: 'appointment_proposal', REASSIGN_INTERNAL: 'appointment_proposal', PROPOSE_TRANSFER: 'appointment_transfer' });

/**
 * The person's notice: neutral subject (mail catalogue), the standard French sentence where there is one, never the sealed text, never the note.
 * A failure is reported, never thrown (the action stands).
 * @param {any} row @param {string} kind @param {Record<string, any>} action @param {any} deps @param {any} database
 */
async function tellPerson(row, kind, action, deps, database) {
  if (!row.citizenUserId) return 'NO_RECIPIENT';
  const notice = deps.notice ?? noticeCitizen;
  const when = formatParis(action.proposedStartAt || row.startAt);
  const link = 'Le détail et la suite sont dans Mes rendez-vous.';
  const texts = {
    ACCEPT: `Votre demande de rendez-vous du ${when} (Europe/Paris) est acceptée : le rendez-vous est confirmé.\n\n${link}`,
    REFUSE: `Votre demande de rendez-vous du ${when} (Europe/Paris) n’est pas acceptée. Le créneau est libéré.\n\n${refusalExplanationFr(action.citizenExplanationCode)}\n\n${link}`,
    REQUEST_CLARIFICATION: `La structure a une question sur votre demande de rendez-vous du ${when} (Europe/Paris). Le créneau reste réservé pour vous.\n\n${CLARIFICATION_CATALOGUE[/** @type {keyof typeof CLARIFICATION_CATALOGUE} */ (action.reasonCode)] || ''}\n\n${link}`,
    PROPOSE_SLOT: `La structure vous propose un autre horaire pour votre demande : le ${when} (Europe/Paris). Il est réservé pour vous : acceptez-le ou refusez-le.\n\n${link}`,
    REASSIGN_INTERNAL: `${NEXT_STEP_TEXT.REASSIGNMENT_PROPOSED}\n\n${link}`,
    PROPOSE_TRANSFER: `${NEXT_STEP_TEXT.TRANSFER_PROPOSED}\n\nVous pouvez accepter ou refuser cette orientation dans Mon Espace (Mes orientations sociales).`,
  };
  const noticeKind = kind === 'ACCEPT' ? 'REQUEST_ACCEPTED' : kind === 'REFUSE' ? 'REQUEST_REFUSED' : 'REQUEST_UPDATE';
  const mailKind = MAIL_KIND_OF_ACTION[/** @type {keyof typeof MAIL_KIND_OF_ACTION} */ (kind)] || 'appointment_refusal';
  try {
    return String(await notice({ id: row.id, structureId: row.structureId, citizenUserId: row.citizenUserId }, noticeKind, {
      subject: mailText(mailKind, 'fr').subject, text: texts[/** @type {keyof typeof texts} */ (kind)] || link, mailKind,
    }, { db: database }));
  } catch (/** @type {any} */ error) {
    logger.warn({ err: { name: error instanceof Error ? error.name : 'Error' }, kind }, '[rdv-request-actions] citizen notice failed');
    return 'FAILED';
  }
}

/**
 * runs `task(tx)` under the booking locks of the Paris days given (fixed order, as moveSlot), in one transaction, with the appointment row locked
 * @param {string} structureId @param {Date[]} days @param {(tx: any) => Promise<any>} task
 */
async function underBookingLocks(structureId, days, task, database = defaultDb) {
  const { bookingLockKeyOf, withBookingCollisionLock } = await import('../_handlers/rdv.js');
  const keys = [...new Set(days.map((d) => bookingLockKeyOf(structureId, d)))].sort();
  /** @type {(i: number, t: () => Promise<any>) => Promise<any>} */
  const withLocks = (i, t) => (i >= keys.length ? t() : withBookingCollisionLock(keys[i], () => withLocks(i + 1, t)));
  return withLocks(0, () => database.transaction(async (/** @type {any} */ tx) => {
    for (const k of keys) await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${k}, 0))`);
    return task(tx);
  }));
}

/** a refusal thrown inside a locked transaction to roll it back */
class Refused extends Error { /** @param {any} outcome */ constructor(/** @type {any} */ outcome) { super('REFUSED'); this.outcome = outcome; } }

/**
 * PROPOSE_SLOT: the assigned professional (or, for an unassigned request, the v2 choice) must be free at the new slot; the slot is reserved now.
 * @param {any} database @param {any} row @param {Record<string, any>} base @param {any} input @param {any} config @param {any} deps @param {Date} now
 */
async function proposeSlot(database, row, base, input, config, deps, now) {
  const startAt = typeof input.startAt === 'string' ? new Date(input.startAt) : null;
  if (!startAt || Number.isNaN(startAt.getTime()) || startAt.getTime() <= now.getTime() + 5 * 60_000) return bad(400, 'INVALID_SLOT', 'Choisissez un horaire à venir.');
  if (startAt.getTime() === new Date(row.startAt).getTime()) return bad(400, 'SAME_SLOT', 'C’est déjà l’horaire de la demande.');
  const [service] = rowsOf(await database.execute(sql`SELECT id, "durationMinutes", "bufferBeforeMinutes", "bufferAfterMinutes" FROM "ProRdvService" WHERE id = ${row.serviceId} AND "structureId" = ${row.structureId}`));
  if (!service) return bad(404, 'NOT_FOUND', 'Service introuvable.');
  const svc = { id: String(service.id), durationMinutes: Number(service.durationMinutes), bufferBeforeMinutes: Number(service.bufferBeforeMinutes || 0), bufferAfterMinutes: Number(service.bufferAfterMinutes || 0) };
  const endAt = new Date(startAt.getTime() + svc.durationMinutes * 60_000);
  const team = await import('./rdv-team.js');
  const { movedResourcesFree } = await import('../_handlers/rdv.js');
  try {
    const out = await underBookingLocks(row.structureId, [new Date(row.startAt), startAt], async (tx) => {
      const [cur] = rowsOf(await tx.execute(sql`SELECT status, "createdByProUserId" AS pro FROM "ProAppointment" WHERE id = ${row.id} FOR UPDATE`));
      if (!cur || cur.status !== row.status) throw new Refused(bad(409, 'APPOINTMENT_CHANGED', 'Cette demande vient d’être modifiée : rechargez l’agenda.'));
      const [closed] = rowsOf(await tx.execute(sql`SELECT 1 AS c FROM "ProTimeOff" WHERE "structureId" = ${row.structureId} AND "proUserId" IS NULL AND "startAt" < ${endAt} AND "endAt" > ${startAt} LIMIT 1`));
      if (closed) throw new Refused(bad(409, 'SLOT_TAKEN', 'Ce créneau n’est pas libre.'));
      const assigned = cur.pro ? [{ id: String(cur.pro), email: '', displayName: null, jobTitle: null, selectable: false }] : null;
      const decision = await team.pickUnderLockV2(tx, { structureId: row.structureId, service: svc, mode: row.mode || 'IN_PERSON', startAt, endAt,
        candidates: assigned || (await team.candidatesFor(row.structureId, svc.id, config, tx, { mode: row.mode || 'IN_PERSON', at: startAt })), choiceKind: assigned ? 'ONE' : 'ANY',
        citizenUserId: row.citizenUserId, exceptId: row.id });
      if (!decision.chosenId) throw new Refused(bad(409, 'SLOT_TAKEN', 'Personne n’est disponible à cet horaire.', { codes: decision.considered.find((c) => c.m === cur.pro)?.codes || [] }));
      if (!(await movedResourcesFree(tx, row.structureId, row.id, startAt, endAt))) throw new Refused(bad(409, 'RESOURCE_UNAVAILABLE', 'Une ressource nécessaire (salle, interprète…) n’est pas libre à cet horaire.'));
      await tx.execute(sql`UPDATE "ProAppointment" SET "startAt" = ${startAt}, "endAt" = ${endAt}, status = 'alternative_proposed', "createdByProUserId" = ${decision.chosenId},
        reminder_sent_at = NULL, reminder_locked_at = NULL, "updatedAt" = now() WHERE id = ${row.id}`);
      const { assertNoOverlapUnderLock } = await import('./rdv-allocation.js');
      await assertNoOverlapUnderLock(tx, { appointmentId: row.id, structureId: row.structureId, proUserId: decision.chosenId, startAt, endAt });
      if (!cur.pro) {
        const prev = await latestAllocation(tx, row.id);
        await recordAllocation(tx, { structureId: row.structureId, appointmentId: row.id, mode: 'MANUAL', considered: decision.considered, eligibleCount: decision.eligibleCount,
          chosenProUserId: decision.chosenId, reasonCodes: [CODES.MANUAL_ASSIGNMENT, ...decision.reasonCodes], continuity: decision.continuity, capacityBasis: decision.capacityBasis,
          decidedByProUserId: base.actorProUserId, supersedesAllocationId: prev?.id || null });
      }
      await insertAction(tx, { ...base, proposedStartAt: startAt, proposedEndAt: endAt, requiresCitizenConfirmation: true, toStatus: 'alternative_proposed' });
      await audit(tx, 'RDV_REQUEST_PROPOSE_SLOT', base.actorProUserId, { appointmentId: row.id, structureId: row.structureId, fromStatus: row.status, toStatus: 'alternative_proposed' });
      return true;
    }, database);
    void out;
  } catch (/** @type {any} */ error) {
    if (error instanceof Refused) return error.outcome;
    if (error?.code === 'OVERLAP_UNDER_LOCK') return bad(409, 'SLOT_TAKEN', 'Ce créneau n’est pas libre.');
    throw error;
  }
  const notification = await tellPerson(row, 'PROPOSE_SLOT', { ...base, proposedStartAt: startAt }, deps, database);
  return { status: 200, body: { ok: true, id: row.id, status: 'alternative_proposed', startAt: startAt.toISOString(), notification: { citizenEmail: notification } } };
}

/**
 * REASSIGN_INTERNAL: to another member of the structure (coordinator, or the assigned professional handing over), with an optional other service /
 * modality of the same structure. Everything re-checked under the locks; a material change (service, modality) needs the person's confirmation.
 * @param {any} database @param {any} row @param {Record<string, any>} base @param {any} input @param {any} config @param {ProCtx} proCtx @param {boolean} coordinator @param {any} deps @param {Date} now
 */
async function reassign(database, row, base, input, config, proCtx, coordinator, deps, now) {
  void now;
  const target = typeof input.targetProUserId === 'string' ? input.targetProUserId : '';
  if (!target) return bad(400, 'TARGET_REQUIRED', 'Choisissez la personne de l’équipe.');
  if (!coordinator && row.pro && row.pro !== proCtx.userId) return bad(403, 'REASSIGN_FORBIDDEN', 'Seul un coordinateur ou la personne assignée peut réattribuer cette demande.');
  const serviceId = typeof input.serviceId === 'string' && input.serviceId ? input.serviceId : String(row.serviceId);
  const mode = typeof input.mode === 'string' && input.mode ? input.mode : String(row.mode || 'IN_PERSON');
  if (!['IN_PERSON', 'VIDEO'].includes(mode)) return bad(400, 'INVALID_MODE', 'Modalité inconnue.');
  const [service] = rowsOf(await database.execute(sql`SELECT id, "durationMinutes", "bufferBeforeMinutes", "bufferAfterMinutes", modes FROM "ProRdvService"
    WHERE id = ${serviceId} AND "structureId" = ${row.structureId} AND "isActive" = true`));
  if (!service) return bad(404, 'NOT_FOUND', 'Service introuvable pour cette structure.');
  if (mode !== (row.mode || 'IN_PERSON') && !(Array.isArray(service.modes) ? service.modes : ['IN_PERSON']).includes(mode)) return bad(409, 'MODE_UNAVAILABLE', 'Cette modalité n’est pas proposée pour ce service.');
  const svc = { id: String(service.id), durationMinutes: Number(service.durationMinutes), bufferBeforeMinutes: Number(service.bufferBeforeMinutes || 0), bufferAfterMinutes: Number(service.bufferAfterMinutes || 0) };
  const serviceChanged = svc.id !== String(row.serviceId);
  const material = serviceChanged || mode !== (row.mode || 'IN_PERSON');
  if (!material && target === row.pro) return bad(400, 'SAME_ASSIGNMENT', 'Cette demande est déjà attribuée à cette personne.');
  const startAt = new Date(row.startAt);
  const endAt = new Date(startAt.getTime() + svc.durationMinutes * 60_000);
  const toStatus = material ? 'reassignment_proposed' : row.status;
  const team = await import('./rdv-team.js');
  try {
    await underBookingLocks(row.structureId, [startAt], async (tx) => {
      const [cur] = rowsOf(await tx.execute(sql`SELECT status, "createdByProUserId" AS pro FROM "ProAppointment" WHERE id = ${row.id} FOR UPDATE`));
      if (!cur || cur.status !== row.status || (cur.pro || null) !== (row.pro || null)) throw new Refused(bad(409, 'APPOINTMENT_CHANGED', 'Cette demande vient d’être modifiée : rechargez l’agenda.'));
      const decision = await team.pickUnderLockV2(tx, { structureId: row.structureId, service: svc, mode, startAt, endAt,
        candidates: [{ id: target, email: '', displayName: null, jobTitle: null, selectable: false }], choiceKind: 'ONE', citizenUserId: null, exceptId: row.id });
      if (decision.chosenId !== target) {
        throw new Refused(bad(409, 'TARGET_NOT_AVAILABLE', 'Cette personne ne peut pas recevoir cette demande (service, fonctions, horaires, absence, agenda ou capacité).',
          { codes: decision.considered.find((c) => c.m === target)?.codes || ['NOT_A_MEMBER'] }));
      }
      if (serviceChanged) {
        const needs = decision.config.services[svc.id]?.resources || [];
        await tx.execute(sql`DELETE FROM "AppointmentResource" WHERE "appointmentId" = ${row.id} AND "structureId" = ${row.structureId}`);
        const picked = await reserveUnderLock(tx, { structureId: row.structureId, startAt, endAt, needs, exceptAppointmentId: row.id });
        if (!picked) throw new Refused(bad(409, 'RESOURCE_UNAVAILABLE', 'Une ressource nécessaire au nouveau service n’est pas libre à cet horaire.'));
        await insertReservations(tx, row.structureId, row.id, picked);
      }
      await tx.execute(sql`UPDATE "ProAppointment" SET "createdByProUserId" = ${target}, "serviceId" = ${svc.id}, mode = ${mode}, "endAt" = ${endAt}, status = ${toStatus}, "updatedAt" = now()
        WHERE id = ${row.id}`);
      const { assertNoOverlapUnderLock } = await import('./rdv-allocation.js');
      await assertNoOverlapUnderLock(tx, { appointmentId: row.id, structureId: row.structureId, proUserId: target, startAt, endAt });
      const prev = await latestAllocation(tx, row.id);
      await recordAllocation(tx, { structureId: row.structureId, appointmentId: row.id, mode: cur.pro ? 'REASSIGNED' : 'MANUAL', considered: decision.considered, eligibleCount: decision.eligibleCount,
        chosenProUserId: target, reasonCodes: [CODES.MANUAL_ASSIGNMENT], continuity: false, capacityBasis: decision.capacityBasis, decidedByProUserId: base.actorProUserId,
        supersedesAllocationId: prev?.id || null });
      await insertAction(tx, { ...base, targetProUserId: target, requiresCitizenConfirmation: material, toStatus });
      await audit(tx, 'RDV_REQUEST_REASSIGN_INTERNAL', base.actorProUserId, { appointmentId: row.id, structureId: row.structureId, fromStatus: row.status, toStatus, material });
    }, database);
  } catch (/** @type {any} */ error) {
    if (error instanceof Refused) return error.outcome;
    if (error?.code === 'OVERLAP_UNDER_LOCK') return bad(409, 'TARGET_NOT_AVAILABLE', 'Cette personne n’est pas libre à cet horaire.');
    throw error;
  }
  const notification = material ? await tellPerson(row, 'REASSIGN_INTERNAL', base, deps, database) : 'NOT_NEEDED';
  return { status: 200, body: { ok: true, id: row.id, status: toStatus, requiresCitizenConfirmation: material, notification: { citizenEmail: notification } } };
}

/**
 * PROPOSE_TRANSFER: a social referral is PREPARED (PENDING_CITIZEN, attached to the person's account so they see it in Mon Espace), nothing is sent;
 * the request is closed as « transfer_proposed » (the slot is released). If the request changed meanwhile, the prepared referral is cancelled.
 * @param {any} database @param {any} row @param {Record<string, any>} base @param {any} input @param {ProCtx} proCtx @param {any} deps @param {Date} now
 */
async function proposeTransfer(database, row, base, input, proCtx, deps, now) {
  const { capabilityOpen } = await import('../_utils/capabilities.js');
  if (!capabilityOpen('pro.referrals_social')) return bad(503, 'TRANSFER_UNAVAILABLE', 'L’orientation vers une autre structure n’est pas encore ouverte sur ce service.');
  if (!row.citizenUserId) return bad(409, 'TRANSFER_NEEDS_ACCOUNT', 'Une orientation se prépare pour une demande faite depuis un compte.');
  const reasons = Array.isArray(input.transferReasonCodes) ? input.transferReasonCodes.filter((/** @type {unknown} */ x) => typeof x === 'string') : [];
  const { SOCIAL_REASON_CODES, MAX_REASONS } = await import('../lib/social-referral-policy.js');
  const reasonCodes = [...new Set(reasons)].filter((c) => SOCIAL_REASON_CODES.includes(c)).slice(0, MAX_REASONS);
  if (!reasonCodes.length) return bad(400, 'TRANSFER_REASON_REQUIRED', 'Choisissez au moins un motif d’orientation.');
  const social = deps.socialReferrals ?? (await import('./social-referrals.js')).socialReferralsPro({ db: database });
  const proposed = await social.propose(proCtx, { toStructureId: input.toStructureId, reasonCodes, idempotencyKey: `rdv:${row.id}:${base.idempotencyKey}`.slice(0, 120) });
  if (!proposed.ok) return { status: proposed.status, body: { error: proposed.code, code: proposed.code, message: proposed.message } };
  const referralId = String(proposed.referral.id);
  const written = await database.transaction(async (/** @type {any} */ tx) => {
    const [upd] = rowsOf(await tx.execute(sql`UPDATE "ProAppointment" SET status = 'transfer_proposed', "cancelledAt" = ${now}, "cancelledBy" = 'structure', "updatedAt" = now()
      WHERE id = ${row.id} AND "structureId" = ${row.structureId} AND status = ${row.status} RETURNING id`));
    if (!upd) return false;
    // the proposal is attached to the person's own account (the sender already knows them through this request); the receiver sees nothing before consent
    await tx.execute(sql`UPDATE "SocialReferral" SET "citizenId" = ${row.citizenUserId}, "updatedAt" = now() WHERE id = ${referralId} AND "fromStructureId" = ${row.structureId} AND status = 'PENDING_CITIZEN' AND ("citizenId" IS NULL OR "citizenId" = ${row.citizenUserId})`);
    await insertAction(tx, { ...base, referralKind: 'SOCIAL_REFERRAL', referralId, requiresCitizenConfirmation: true, toStatus: 'transfer_proposed' });
    await audit(tx, 'RDV_REQUEST_PROPOSE_TRANSFER', base.actorProUserId, { appointmentId: row.id, structureId: row.structureId, fromStatus: row.status, toStatus: 'transfer_proposed', reasonCount: reasonCodes.length });
    return true;
  });
  if (!written) {
    await social.cancel(proCtx, referralId).catch(() => null);
    return bad(409, 'APPOINTMENT_CHANGED', 'Cette demande vient d’être modifiée : rechargez l’agenda.');
  }
  const notification = await tellPerson(row, 'PROPOSE_TRANSFER', base, deps, database);
  return { status: 200, body: { ok: true, id: row.id, status: 'transfer_proposed', referral: { id: referralId, status: 'PENDING_CITIZEN', code: proposed.code }, notification: { citizenEmail: notification } } };
}

/**
 * The person's answer to a proposal (Mes rendez-vous): ACCEPT or DECLINE, only on their own appointment and only in a state that waits for them.
 * Compare-and-set; journaled with codes; the structure is told in-app (dedup by appointment, pro-notifications).
 * @param {string} citizenUserId @param {string} appointmentId @param {unknown} response @param {{ database?: typeof defaultDb, now?: Date }} [deps]
 * @returns {Promise<Outcome>}
 */
export async function citizenRespond(citizenUserId, appointmentId, response, deps = {}) {
  const database = deps.database ?? defaultDb;
  const now = deps.now ?? new Date();
  if (response !== 'ACCEPT' && response !== 'DECLINE') return bad(400, 'INVALID_RESPONSE', 'Réponse inconnue.');
  const [row] = rowsOf(await database.execute(sql`SELECT id, "structureId", status, "startAt", "citizenUserId" FROM "ProAppointment" WHERE id = ${appointmentId}`));
  if (!row || row.citizenUserId !== citizenUserId) return bad(404, 'NOT_FOUND', 'Rendez-vous introuvable.');
  const next = CITIZEN_RESPONSES[/** @type {keyof typeof CITIZEN_RESPONSES} */ (row.status)]?.[response];
  if (!next) return bad(409, 'NOTHING_TO_ANSWER', 'Ce rendez-vous n’attend pas de réponse de votre part.');
  if (new Date(row.startAt).getTime() <= now.getTime()) { await expirePending({ citizenUserId }, { database, now }); return bad(409, 'REQUEST_EXPIRED', 'L’heure de cette proposition est passée.'); }
  const written = await database.transaction(async (/** @type {any} */ tx) => {
    const [upd] = rowsOf(await tx.execute(sql`UPDATE "ProAppointment" SET status = ${next}, "updatedAt" = now()
      ${next === 'cancelled' ? sql`, "cancelledAt" = ${now}, "cancelledBy" = 'citizen'` : sql``}
      WHERE id = ${row.id} AND "citizenUserId" = ${citizenUserId} AND status = ${row.status} RETURNING id`));
    if (!upd) return false;
    await audit(tx, `RDV_CITIZEN_${response === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED'}_PROPOSAL`, citizenUserId, { appointmentId: row.id, structureId: row.structureId, fromStatus: row.status, toStatus: next }, 'CitizenUser');
    return true;
  });
  if (!written) return bad(409, 'APPOINTMENT_CHANGED', 'Ce rendez-vous vient de changer : rechargez la page.');
  try {
    const { noticeStructure } = await import('./appointment-notices.js');
    const appointment = { id: row.id, structureId: row.structureId };
    await noticeStructure(appointment, 'REQUEST_UPDATE', { title: 'Réponse de la personne à une proposition', text: response === 'ACCEPT' ? 'La personne a accepté la proposition faite sur une demande de rendez-vous.' : 'La personne a refusé la proposition faite sur une demande de rendez-vous.' }, { db: database });
  } catch { /* the answer stands; the agenda shows it */ }
  return { status: 200, body: { ok: true, id: row.id, status: next } };
}

/**
 * Lazy expiry of every pending v2 state past its start (like R43 expireStaleRequests, which keeps handling `requested`): written `expired`
 * (a waiting-list offer's entry is expired by api/_services/rdv-waitlist.js). Never throws; returns the number of rows.
 * @param {{ structureId?: string, citizenUserId?: string }} scope @param {{ database?: typeof defaultDb, now?: Date }} [deps]
 */
export async function expirePending(scope, deps = {}) {
  const database = deps.database ?? defaultDb;
  const now = deps.now ?? new Date();
  const where = scope.structureId ? sql`"structureId" = ${scope.structureId}` : scope.citizenUserId ? sql`"citizenUserId" = ${scope.citizenUserId}` : null;
  if (!where) return 0;
  try {
    const rows = rowsOf(await database.execute(sql`UPDATE "ProAppointment" SET status = 'expired', "updatedAt" = now()
      WHERE ${where} AND "citizenUserId" IS NOT NULL AND status = ANY(${`{${PENDING_FOR_EXPIRY.join(',')}}`}::text[]) AND "startAt" <= ${now} RETURNING id`));
    return rows.length;
  } catch (/** @type {any} */ error) {
    logger.warn({ err: { name: error instanceof Error ? error.name : 'Error' } }, '[rdv-request-actions] expiry write failed');
    return 0;
  }
}

/**
 * What the PERSON reads about their requests (Mes rendez-vous): per appointment, the latest action's kind, the standard code, the additional
 * explanation they are meant to read (opened; never the internal note), the proposed time, the transfer's state, the next step and whether they may
 * answer. Tenant-checked (the action's structure is the appointment's). Absent schema / unreadable seal → no detail (never an error).
 * @param {Array<{ id: string, structureId: string, status?: string | null, citizenUserId?: string | null }>} rows @param {{ database?: typeof defaultDb, records?: any }} [deps]
 * @returns {Promise<Map<string, Record<string, any>>>}
 */
export async function requestInfoFor(rows, deps = {}) {
  const database = deps.database ?? defaultDb;
  const records = deps.records ?? proProtectedRecords;
  const out = new Map();
  if (!rows.length || !(await caseworkSchemaInstalled(database))) return out;
  try {
    const ids = rows.map((r) => r.id);
    const actions = rowsOf(await database.execute(sql`SELECT DISTINCT ON (a."appointmentId") a."appointmentId", a."structureId", a.kind, a."reasonCode", a."citizenExplanationCode",
      a."citizenExtraSealed", a."proposedStartAt", a."referralKind", a."referralId", a."requiresCitizenConfirmation", a."toStatus", a."createdAt",
      sr.status AS "referralStatus", st.nom AS "referralTo"
      FROM "AppointmentRequestAction" a LEFT JOIN "SocialReferral" sr ON a."referralKind" = 'SOCIAL_REFERRAL' AND sr.id = a."referralId" LEFT JOIN "Structure" st ON st.id = sr."toStructureId"
      WHERE a."appointmentId" = ANY(${`{${ids.join(',')}}`}::text[]) AND a.kind <> 'ACCEPT'
      ORDER BY a."appointmentId", a."createdAt" DESC, a.id DESC`).catch(() => database.execute(sql`SELECT DISTINCT ON (a."appointmentId") a."appointmentId", a."structureId", a.kind, a."reasonCode",
      a."citizenExplanationCode", a."citizenExtraSealed", a."proposedStartAt", a."referralKind", a."referralId", a."requiresCitizenConfirmation", a."toStatus", a."createdAt"
      FROM "AppointmentRequestAction" a WHERE a."appointmentId" = ANY(${`{${ids.join(',')}}`}::text[]) AND a.kind <> 'ACCEPT' ORDER BY a."appointmentId", a."createdAt" DESC, a.id DESC`)));
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const a of actions) {
      const appt = byId.get(String(a.appointmentId));
      if (!appt || appt.structureId !== a.structureId) continue;
      let extra = null;
      if (a.citizenExtraSealed) { try { extra = records.openRequestText(String(a.appointmentId), a.citizenExtraSealed); } catch { extra = null; } }
      const status = String(appt.status || '');
      out.set(String(a.appointmentId), {
        kind: a.kind,
        reasonCode: a.kind === 'REFUSE' ? a.reasonCode : null,
        explanationCode: a.kind === 'REFUSE' ? a.citizenExplanationCode : null,
        questionCode: a.kind === 'REQUEST_CLARIFICATION' ? a.reasonCode : null,
        extra,
        proposedStartAt: a.proposedStartAt ? new Date(a.proposedStartAt).toISOString() : null,
        transfer: a.referralKind ? { kind: a.referralKind, status: a.referralStatus || null, to: a.referralTo || null } : null,
        canRespond: Boolean(CITIZEN_RESPONSES[/** @type {keyof typeof CITIZEN_RESPONSES} */ (status)]),
        isRefusal: a.kind === 'REFUSE',
      });
    }
  } catch (/** @type {any} */ error) {
    logger.warn({ err: { name: error instanceof Error ? error.name : 'Error' } }, '[rdv-request-actions] request details unavailable');
  }
  return out;
}

/**
 * The structure's view of one request's actions (agenda): kinds, codes, dates, the person's additional text, and the internal note for the actor,
 * the assigned professional and coordinators only. 404 for another structure.
 * @param {ProCtx} proCtx @param {string} appointmentId @param {{ database?: typeof defaultDb, records?: any }} [deps]
 */
export async function requestHistory(proCtx, appointmentId, deps = {}) {
  const database = deps.database ?? defaultDb;
  const records = deps.records ?? proProtectedRecords;
  if (!(await caseworkSchemaInstalled(database))) return bad(503, 'REQUEST_ACTIONS_UNAVAILABLE', 'Cette fonction n’est pas disponible sur ce service.');
  const [appt] = rowsOf(await database.execute(sql`SELECT id, "structureId", "createdByProUserId" AS pro FROM "ProAppointment" WHERE id = ${appointmentId}`));
  if (!appt || appt.structureId !== proCtx.structureId) return bad(404, 'NOT_FOUND', 'Rendez-vous introuvable.');
  const coordinator = await isAllocationCoordinator(proCtx, database);
  const actions = rowsOf(await database.execute(sql`SELECT id, kind, "actorProUserId", "reasonCode", "citizenExplanationCode", "citizenExtraSealed", "internalNoteSealed", "targetProUserId",
    "proposedStartAt", "referralKind", "referralId", "requiresCitizenConfirmation", "fromStatus", "toStatus", "createdAt" FROM "AppointmentRequestAction"
    WHERE "appointmentId" = ${appointmentId} AND "structureId" = ${proCtx.structureId} ORDER BY "createdAt", id`));
  const open = (/** @type {string | null} */ v) => { if (!v) return null; try { return records.openRequestText(appointmentId, v); } catch (/** @type {any} */ e) { if (e instanceof ProtectedRecordsRefusedError) return null; return null; } };
  return { status: 200, body: { appointmentId, actions: actions.map((a) => ({
    id: a.id, kind: a.kind, at: a.createdAt, byYou: a.actorProUserId === proCtx.userId, reasonCode: a.reasonCode, explanationCode: a.citizenExplanationCode,
    citizenExtra: open(a.citizenExtraSealed), internalNote: coordinator || a.actorProUserId === proCtx.userId || appt.pro === proCtx.userId ? open(a.internalNoteSealed) : null,
    proposedStartAt: a.proposedStartAt, referral: a.referralKind ? { kind: a.referralKind, id: a.referralId } : null, requiresCitizenConfirmation: a.requiresCitizenConfirmation,
    fromStatus: a.fromStatus, toStatus: a.toStatus, isRefusal: a.kind === 'REFUSE' })) } };
}
