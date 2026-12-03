// @ts-nocheck
/**
 * PKG-11 / E08 — closure of an organization's ADA Pro space and erasure of the organization's own data. Before: the organization export ended with « Suppression de
 * la structure : procédure humaine auprès d’ADA » and nothing existed to carry it out; a physical delete of the organization would have cascaded into the OTHER
 * organizations' referrals and the members' audit trail (Referral / ProAuditLog foreign keys).
 *
 * The request (the organization's administrator, or an ADA administrator — e.g. the end of the agreement) is a DSRRequest of its own type (ORGANIZATION_CLOSURE,
 * never mixed with a person's erasure). TWO PEOPLE decide, as for a person's erasure: a first MFA administrator PROPOSES (APPROVE, or REJECT with the reason); a
 * SECOND, different MFA administrator CONFIRMS (bound to the proposal they read) or sends it back. An active legal hold on the organization blocks the execution.
 *
 * Execution (one transaction; rows are never physically removed when someone else holds them):
 *   - the people keep control of their dossiers: every access and pending invitation the organization holds is revoked, its AI drafts are forgotten;
 *   - organization-held data is erased: internal case notes, in-app notifications, pending invitations of new members, the members' public profiles;
 *     the members' accounts are disabled and anonymized (e-mail, password, MFA secret) and every session is revoked — the rows stay because the audit
 *     trail and the other side's records point to them;
 *   - open cases are closed; referrals it received end and those it sent that nobody accepted yet are cancelled (an accepted one stays: the other organization keeps
 *     supporting the person); the other organization and the person keep their history; future appointments are cancelled
 *     and the person is told (the notice ledger records the outcome), online booking is unpublished and the services deactivated, pending profile proposals withdrawn;
 *     X05: its open job listings are withdrawn;
 *   - A02: after the commit the other organization of each ended referral and each person whose dossier access or referral ended are told (tellClosure);
 *     A03: the members' Outlook links (tokens, Outlook address) are deleted;
 *   - RC-09 (R12): the structure's frozen Pilotage ABS files (PilotageAbsSnapshot) are deleted (summary.pilotageSnapshotsErased);
 *   - kept on purpose: citizen-visible notes and case outcomes (part of the person's follow-up, erasable through the person's own request), the messages exchanged
 *     with people, the consent ledger, the audit trails, and the public directory record (public-source information; online booking is switched off).
 *
 * R12 T4 — end of the processor agreement (GDPR art. 28(3)(g); contractual annex « La Structure dispose de 30 jours pour exporter … ensuite l'Exploitant
 * supprime »):
 *   - RESTITUTION WINDOW: the erasure is confirmed at the earliest CLOSURE_RESTITUTION_DAYS after the request was opened (anchor: DSRRequest."createdAt", no
 *     new column). Earlier, the confirmation is refused: 409 CLOSURE_RESTITUTION_WINDOW with `earliestErasureAt`. The ONLY exception: the structure's own
 *     administrator who asked for the closure states in the request « export effectué, effacement immédiat demandé » (waiveRestitutionWindow: true),
 *     journalised (ORGANIZATION_CLOSURE_RESTITUTION_WAIVED). A closure ADA opened can never waive it (403 CLOSURE_WAIVER_NOT_ALLOWED). Legal holds keep
 *     blocking the execution as before.
 *   - NOTICE: when a closure is opened (either way) every active administrator of the structure receives an e-mail (mail kind organization_closure_notice:
 *     closure opened, earliest erasure date, how to export, how to object) — no data of any person accompanied; the outcome is journalised
 *     (ORGANIZATION_CLOSURE_NOTICE, counts only). The structure page shows the same information (closureState).
 *   - ERASURE: the role-3 data ADA processes on the structure's behalf is DELETED with the space (eraseRole3Data below; before, unit memberships and
 *     functions were only ended and the units deactivated, and the reception counters, collective-action data and v2 allocation records stayed).
 */
import { releaseSenderCase } from './referrals.js';
import { withdrawForClosedOrganization } from './job-board.js';
import { endReferentsForClosedOrganization } from './dossier-referent.js';
import { endSelectionsForClosedOrganization, shredUnreachableLinkedBaskets } from './orientation-basket-lifecycle.js';   // R12 P8-SEL
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { AuditLog } from '../../src/db/schema.js';
import { snapshotRow } from './content-versions.js';
import { formatParis, noticeCitizen } from './appointment-notices.js';
import { READ_REQUIRED, readSince } from './review-reads.js';
import { selfConfirmation, soleConfirmableFrom } from './sole-admin.js';
import { mailLedgerStatus, sendMail as defaultSendMail } from '../_utils/mailer.js';
import { ACCESS_ENDED_BY, recordAccessEnded } from '../lib/consent-ledger.js';
import { logger } from '../lib/logger.js';
import { canNotify } from './citizen-account.js';
import { buildAppUrl } from '../_utils/user-auth.js';
import { caseworkSchemaInstalled } from '../_utils/schema-features.js';
import { narrativeState } from './casework-narrative.js';
import { mailText } from '../_utils/mail-catalogue.js';
import { templates } from '../lib/email-service.js';

export const REQUEST_TYPE = 'ORGANIZATION_CLOSURE';
/** R12 T4 (GDPR art. 28(3)(g), contractual annex): the structure has this many days, from the opening of the closure request, to take its data back */
export const CLOSURE_RESTITUTION_DAYS = 30;
/** R12 T4: the statement the requesting administrator makes to waive the window (journalised with the request) */
export const RESTITUTION_WAIVER_STATEMENT = 'export effectué, effacement immédiat demandé';
export const NOTICE_MAIL_CATEGORY = 'organization-closure-notice';
const OPEN = ['IN_REVIEW', 'BLOCKED'];
const LIVE_REFERRALS = ['DRAFT', 'PENDING_CITIZEN', 'SENT', 'ACKNOWLEDGED', 'NEEDS_INFO', 'ACCEPTED', 'IN_PROGRESS'];
const bad = (code, message, status = 400, extra = {}) => ({ ok: false, status, code, message, ...extra });
const audit = (db, action, actor, requestId, details = {}) => db.insert(AuditLog).values({ action, entity: 'DSR_REQUEST', entity_id: requestId, actor_id: actor, details: { requestId, ...details }, ip_hash: 'ADMIN_MFA' });
const list = (arr) => sql.join(arr.map((x) => sql`${x}`), sql`, `);
/** the end of the restitution window of a request (constant, never user input) */
const WINDOW = sql.raw(`interval '${CLOSURE_RESTITUTION_DAYS} days'`);
const iso = (v) => (v ? new Date(v).toISOString() : null);
/** the window is waived only by the structure's own administrator who asked for the closure — never on a closure ADA opened */
export const restitutionWaived = (o) => Boolean(o?.request?.waiver && o?.request?.proUserId && !o?.request?.admin);
const WAIVER_REFUSED = () => bad('CLOSURE_WAIVER_NOT_ALLOWED', `Seul·e l’administrateur·rice de la structure qui a demandé la fermeture peut renoncer au délai de restitution de ${CLOSURE_RESTITUTION_DAYS} jours ; une fermeture ouverte par AccesDirectAide le respecte toujours.`, 403);
/** what the organization (and the e-mail) is told about a request: the dates, who opened it, whether the window was waived */
const requestView = (r) => ({ id: r.id, status: r.status, createdAt: r.createdAt, origin: r.o?.request?.admin ? 'ADA' : 'ORGANIZATION',
  restitutionDays: CLOSURE_RESTITUTION_DAYS, earliestErasureAt: iso(r.earliest), restitutionWaived: restitutionWaived(r.o) });

async function openRequestFor(db, structureId) {
  return (await db.execute(sql`SELECT id, status, "createdAt", "createdAt" + ${WINDOW} AS earliest, "reviewOutcome" AS o FROM "DSRRequest" WHERE "requestType" = ${REQUEST_TYPE} AND "subjectId" = ${structureId}
    AND status IN (${list(OPEN)}) ORDER BY "createdAt" DESC LIMIT 1`)).rows[0] || null;
}

/**
 * The organization's administrator asks (reason required); or an ADA administrator opens it (`by: { admin }`). Idempotent: one open request per organization.
 * R12 T4: `waiveRestitutionWindow: true` — only from the structure's administrator who asks (at the request, or later on their own open request) — states
 * « export effectué, effacement immédiat demandé »; on a new request every active administrator of the structure is told (noticeClosureOpened).
 */
export async function requestClosure(structureId, input, by, db = defaultDb, deps = {}) {
  const waive = input?.waiveRestitutionWindow === true;
  if (waive && by?.admin) return WAIVER_REFUSED();
  const reason = String(input?.reason || '').trim().slice(0, 2000);
  const [s] = (await db.execute(sql`SELECT id, nom FROM "Structure" WHERE id = ${String(structureId || '')}`)).rows;
  if (!s) return bad('not_found', 'Structure introuvable.', 404);
  const existing = await openRequestFor(db, s.id);
  if (existing) return waive ? waiveOpenRequest(db, s.id, existing, by) : { ok: true, status: 200, request: requestView(existing) };
  if (reason.length < 10) return bad('reason_required', 'Indiquez la raison de la fermeture (au moins 10 caractères).');
  const id = crypto.randomUUID();
  const at = new Date().toISOString();
  const origin = by?.admin ? { admin: String(by.admin) } : { proUserId: String(by?.proUserId || '') };
  const waiver = waive ? { waiver: { at, statement: RESTITUTION_WAIVER_STATEMENT } } : {};
  const [row] = (await db.execute(sql`INSERT INTO "DSRRequest" (id, "subjectType", "subjectId", "requestType", status, "executionMode", "affectedDomains", "reasonCode", "createdAt", "reviewOutcome")
    VALUES (${id}, 'ORGANIZATION', ${s.id}, ${REQUEST_TYPE}, 'IN_REVIEW', 'TWO_PERSON_REVIEW', ${JSON.stringify(['pro_accounts', 'dossier_access', 'cases', 'referrals', 'appointments', 'notifications'])}::jsonb,
      ${by?.admin ? 'ADA_REQUEST' : 'ORGANIZATION_REQUEST'}, NOW(), ${JSON.stringify({ request: { ...origin, at, reason, ...waiver } })}::jsonb)
    RETURNING id, status, "createdAt", "createdAt" + ${WINDOW} AS earliest, "reviewOutcome" AS o`)).rows;
  await db.insert(AuditLog).values({ action: 'ORGANIZATION_CLOSURE_REQUESTED', entity: 'STRUCTURE', entity_id: s.id, actor_id: by?.admin || by?.proUserId || null, details: { requestId: id, origin: by?.admin ? 'ADA' : 'ORGANIZATION', restitutionWaived: waive }, ip_hash: by?.admin ? 'ADMIN_MFA' : 'PRO' });
  if (waive) await db.insert(AuditLog).values({ action: 'ORGANIZATION_CLOSURE_RESTITUTION_WAIVED', entity: 'STRUCTURE', entity_id: s.id, actor_id: String(by?.proUserId || '') || null, details: { requestId: id, statement: RESTITUTION_WAIVER_STATEMENT }, ip_hash: 'PRO' });
  const request = requestView(row);
  const notice = await noticeClosureOpened(db, s, request, deps).catch(() => null);
  return { ok: true, status: 201, request, ...(notice ? { notice } : {}) };
}

/** R12 T4: the administrator who asked for the closure waives the window afterwards (export done). Never on a closure ADA opened; journalised. */
async function waiveOpenRequest(db, sid, existing, by) {
  const req = existing.o?.request || {};
  if (req.admin || !req.proUserId || String(req.proUserId) !== String(by?.proUserId || '')) return WAIVER_REFUSED();
  if (req.waiver) return { ok: true, status: 200, request: requestView(existing) };
  const next = { ...(existing.o || {}), request: { ...req, waiver: { at: new Date().toISOString(), statement: RESTITUTION_WAIVER_STATEMENT } } };
  const [row] = (await db.execute(sql`UPDATE "DSRRequest" SET "reviewOutcome" = ${JSON.stringify(next)}::jsonb WHERE id = ${existing.id} AND status IN (${list(OPEN)})
    AND "reviewOutcome" IS NOT DISTINCT FROM ${existing.o == null ? null : JSON.stringify(existing.o)}::jsonb
    RETURNING id, status, "createdAt", "createdAt" + ${WINDOW} AS earliest, "reviewOutcome" AS o`)).rows;
  if (!row) return bad('conflict', 'La demande a changé entre-temps.', 409);
  await db.insert(AuditLog).values({ action: 'ORGANIZATION_CLOSURE_RESTITUTION_WAIVED', entity: 'STRUCTURE', entity_id: sid, actor_id: String(by.proUserId), details: { requestId: existing.id, statement: RESTITUTION_WAIVER_STATEMENT }, ip_hash: 'PRO' });
  return { ok: true, status: 200, request: requestView(row) };
}

const parisDay = (v) => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'Europe/Paris' }).format(new Date(v));

/** the French body of the closure notice (canonical text; the catalogue gives the subject and, in another language, a heading and an opening line) */
export function closureNoticeText({ structureName, request }) {
  const who = structureName ? `la structure « ${structureName} »` : 'votre structure';
  const by = request.origin === 'ADA' ? 'par AccesDirectAide (par exemple à la fin de la convention)' : 'par un·e administrateur·rice de la structure';
  return [
    'Bonjour,',
    '',
    `Une demande de fermeture de l’espace de ${who} sur AccèsDirectAide a été ouverte le ${parisDay(request.createdAt)}, ${by}.`,
    '',
    `Effacement des données de la structure : pas avant le ${parisDay(request.earliestErasureAt)}. La structure dispose de ${CLOSURE_RESTITUTION_DAYS} jours pour récupérer ses données (RGPD, art. 28, paragraphe 3, point g) ; ensuite, après examen par AccesDirectAide, les données que la structure a confiées à AccesDirectAide sont effacées.`,
    ...(request.restitutionWaived ? ['L’administrateur·rice qui a demandé la fermeture a indiqué que l’export est effectué et a demandé l’effacement immédiat : l’effacement peut donc intervenir avant cette date.'] : []),
    '',
    'Pour récupérer les données avant l’effacement :',
    '- « Ma structure » → « Exporter les données de la structure » : fiche, équipe, organisation interne (unités, rattachements, fonctions), compteurs d’accueil, actions collectives, attribution des rendez-vous, exports Pilotage figés, préférences des espaces de travail, sélections d’orientation, journal de la structure ;',
    '- « Sélections » : chaque récapitulatif peut être imprimé ou enregistré en PDF.',
    'Les dossiers des personnes accompagnées ne font pas partie de l’export : ils appartiennent aux personnes, qui les gardent.',
    '',
    `Vous pouvez vous opposer à cette fermeture ou poser une question avant cette date : ${buildAppUrl('/contact')}`,
    '',
    `Ma structure : ${buildAppUrl('/pro/structure')}`,
  ].join('\n');
}

/**
 * R12 T4 — when a closure is opened (by the structure or by ADA), every ACTIVE administrator of the structure is told by e-mail (the address of their
 * professional account). The text names the structure (its own administrators) and gives dates and steps only: never the reason of the closure, never a
 * person accompanied. Best effort (the request is already recorded); the outcome is journalised as counts (ORGANIZATION_CLOSURE_NOTICE), never an address.
 */
async function noticeClosureOpened(db, s, request, deps = {}) {
  const sendMail = deps.sendMail || defaultSendMail;
  const admins = (await db.execute(sql`SELECT id, email FROM "ProUser" WHERE "structureId" = ${s.id} AND status = 'active' AND upper(role) = 'STRUCTURE_ADMIN'
    AND email NOT LIKE 'closed-%@closed.invalid' ORDER BY id`)).rows;
  const text = closureNoticeText({ structureName: s.nom, request });
  const mail = templates.accountNotice('organization_closure_notice', 'fr', mailText('organization_closure_notice', 'fr').subject, text, buildAppUrl('/pro/structure'));
  const outcomes = {};
  for (const a of admins) {
    let outcome = 'FAILED';
    try { outcome = mailLedgerStatus(await sendMail({ to: a.email, subject: mail.subject, text: mail.text, ...(mail.html ? { html: mail.html } : {}), category: NOTICE_MAIL_CATEGORY })); }
    catch { outcome = 'FAILED'; }
    outcomes[outcome] = (outcomes[outcome] || 0) + 1;
  }
  const notified = (outcomes.PROVIDER_ACCEPTED || 0) + (outcomes.TEST_RECORDED || 0);
  await db.insert(AuditLog).values({ action: 'ORGANIZATION_CLOSURE_NOTICE', entity: 'STRUCTURE', entity_id: s.id, actor_id: null, details: { requestId: request.id, administrators: admins.length, notified, outcomes }, ip_hash: 'SYSTEM' }).catch(() => {});
  return { administrators: admins.length, notified };
}

/** What the organization sees of its own request (R12 T4: + who opened it, the earliest erasure date, the waiver, and whether this viewer may waive). */
export async function closureState(structureId, db = defaultDb, viewerProUserId = null) {
  const [r] = (await db.execute(sql`SELECT id, status, "createdAt", "createdAt" + ${WINDOW} AS earliest, "completedAt", "reviewOutcome" AS o FROM "DSRRequest" WHERE "requestType" = ${REQUEST_TYPE} AND "subjectId" = ${String(structureId || '')}
    ORDER BY "createdAt" DESC LIMIT 1`)).rows;
  if (!r) return { ok: true, request: null };
  const open = OPEN.includes(r.status);
  const canWaive = open && !restitutionWaived(r.o) && !r.o?.request?.admin && Boolean(viewerProUserId) && String(r.o?.request?.proUserId || '') === String(viewerProUserId);
  return { ok: true, request: { ...requestView(r), completedAt: r.completedAt, canWaive, ...(r.status === 'REJECTED' && r.o?.reason ? { reason: r.o.reason } : {}) } };
}

export async function listOpenClosures(db = defaultDb, deps = {}) {
  const rows = (await db.execute(sql`SELECT r.id, r.status, r."createdAt", r."createdAt" + ${WINDOW} AS earliest, r."reviewOutcome" AS o, s.nom, s.id AS sid FROM "DSRRequest" r JOIN "Structure" s ON s.id = r."subjectId"
    WHERE r."requestType" = ${REQUEST_TYPE} AND r.status IN (${list(OPEN)}) ORDER BY r."createdAt" LIMIT 100`)).rows;
  const soleFrom = soleConfirmableFrom(db, deps.soleAdministratorCheck);   // G13: only while the proposer is the sole enabled MFA administrator
  const sole = await Promise.all(rows.map((r) => soleFrom(r.o?.proposal)));
  return { ok: true, requests: rows.map((r, i) => ({ id: r.id, status: r.status, createdAt: r.createdAt, structureId: r.sid, structureNom: r.nom,
    origin: r.o?.request?.admin ? 'ADA' : 'ORGANIZATION', requestReason: r.o?.request?.reason || null,
    earliestErasureAt: iso(r.earliest), restitutionWaived: restitutionWaived(r.o),
    stage: r.status === 'BLOCKED' ? 'BLOCKED_BY_LEGAL_HOLD' : r.o?.proposal ? 'AWAITING_SECOND_REVIEWER' : 'AWAITING_PROPOSAL',
    proposed: r.o?.proposal?.decision || null, proposedBy: r.o?.proposal?.proposedBy || null, proposedAt: r.o?.proposal?.proposedAt || null, reason: r.o?.proposal?.reason || null,
    soleAdministratorConfirmableFrom: sole[i] })) };
}

async function counts(db, sid) {
  const one = async (q) => Number((await db.execute(q)).rows[0]?.n || 0);
  return {
    members: await one(sql`SELECT count(*)::int AS n FROM "ProUser" WHERE "structureId" = ${sid} AND email NOT LIKE 'closed-%@closed.invalid'`),
    activeDossierAccesses: await one(sql`SELECT count(*)::int AS n FROM "SharedDossierGrant" WHERE "structureId" = ${sid} AND "revokedAt" IS NULL`),
    openCases: await one(sql`SELECT count(*)::int AS n FROM "ProCase" WHERE "structureId" = ${sid} AND status <> 'CLOSED'`),
    internalNotes: await one(sql`SELECT count(*)::int AS n FROM "ProCaseNote" WHERE "structureId" = ${sid} AND visibility = 'INTERNAL'`),
    liveReferrals: await one(sql`SELECT count(*)::int AS n FROM "Referral" WHERE (("fromStructureId" = ${sid} AND status NOT IN ('ACCEPTED', 'IN_PROGRESS')) OR "toStructureId" = ${sid}) AND status IN (${list(LIVE_REFERRALS)})`),
    futureAppointments: await one(sql`SELECT count(*)::int AS n FROM "ProAppointment" WHERE "structureId" = ${sid} AND status IN ('booked', 'requested', 'confirmed', 'clarification_requested', 'alternative_proposed', 'reassignment_proposed', 'offered') AND "startAt" > NOW()`),
    activeLegalHolds: await one(sql`SELECT count(*)::int AS n FROM "LegalHold" WHERE status = 'ACTIVE' AND "dataCategory" = 'Structure' AND "recordId" = ${sid}`),
  };
}

/** What the closure would touch (counts only, never a person's content) — MFA reviewer; the reading is audited. */
export async function readClosure(id, reviewer, db = defaultDb) {
  const [r] = (await db.execute(sql`SELECT id, "subjectId", status, "createdAt" + ${WINDOW} AS earliest, "reviewOutcome" AS o FROM "DSRRequest" WHERE id = ${String(id || '')} AND "requestType" = ${REQUEST_TYPE}`)).rows;
  if (!r) return bad('not_found', 'Demande introuvable.', 404);
  const summary = await counts(db, String(r.subjectId));
  await audit(db, 'ORGANIZATION_CLOSURE_REVIEW_READ', reviewer, r.id);
  return { ok: true, request: { id: r.id, status: r.status, structureId: r.subjectId, earliestErasureAt: iso(r.earliest), restitutionWaived: restitutionWaived(r.o) }, summary };
}

export async function proposeClosure(id, input, reviewer, db = defaultDb) {
  const decision = String(input?.decision || '').toUpperCase();
  const reason = String(input?.reason || '').trim().slice(0, 2000);
  if (!['APPROVE', 'REJECT'].includes(decision)) return bad('invalid_decision', 'Décision invalide.');
  if (decision === 'REJECT' && reason.length < 10) return bad('reason_required', 'Indiquez pourquoi la fermeture ne peut pas être exécutée (cette raison sera communiquée à la structure).');
  const [r] = (await db.execute(sql`SELECT id, "reviewOutcome" AS o FROM "DSRRequest" WHERE id = ${String(id || '')} AND "requestType" = ${REQUEST_TYPE} AND status = 'IN_REVIEW'`)).rows;
  if (!r || r.o?.proposal) return bad('not_found', 'Demande introuvable, déjà traitée ou déjà proposée.', 404);
  const next = { ...(r.o || {}), proposal: { decision, proposedBy: reviewer, proposedAt: new Date().toISOString(), ...(reason ? { reason } : {}) } };
  delete next.sentBack;
  const rows = (await db.execute(sql`UPDATE "DSRRequest" SET "reviewOutcome" = ${JSON.stringify(next)}::jsonb WHERE id = ${r.id} AND status = 'IN_REVIEW'
    AND "reviewOutcome" IS NOT DISTINCT FROM ${r.o == null ? null : JSON.stringify(r.o)}::jsonb RETURNING id`)).rows;
  if (!rows.length) return bad('conflict', 'La demande a changé entre-temps.', 409);
  await audit(db, 'ORGANIZATION_CLOSURE_PROPOSED', reviewer, r.id, { decision });
  return { ok: true, request: { id: r.id, status: 'IN_REVIEW', proposed: decision, awaiting: 'confirmation by a second reviewer' } };
}

/** The organization's own data is erased or closed; nothing the people or the other organizations hold is removed. Returns counts. */
async function execute(tx, sid, requestId, reviewer) {
  const n = async (q) => (await tx.execute(q)).rowCount ?? 0;
  const summary = {};
  await snapshotRow(tx, 'structure', sid, `before organization closure ${requestId}`, reviewer);   // A07: the public record as it was
  summary.invitesRevoked = await n(sql`UPDATE "SharedDossierInvite" SET "revokedAt" = NOW() WHERE "structureId" = ${sid} AND "usedAt" IS NULL AND "revokedAt" IS NULL`);
  const grants = (await tx.execute(sql`UPDATE "SharedDossierGrant" SET "revokedAt" = NOW() WHERE "structureId" = ${sid} AND "revokedAt" IS NULL RETURNING "sharedDiagnosticId" AS d`)).rows;
  summary.dossierAccessesRevoked = grants.length;
  // A03: the members' Outlook link (refresh token, access token, Outlook address) ends with the space. Nothing in the code revokes a token at Microsoft: the
  // stored copy is deleted here, so ADA can no longer read any calendar; the member removes the application's consent from their Microsoft account themselves.
  summary.outlookLinksErased = await n(sql`DELETE FROM "ProOutlookToken" WHERE "userId" IN (SELECT id FROM "ProUser" WHERE "structureId" = ${sid})`);
  summary.referentsEnded = (await endReferentsForClosedOrganization(tx, sid)).length;   // M2 / G5: no contact person of a closed organization stays shown
  summary.selectionsErased = await endSelectionsForClosedOrganization(tx, sid);   // R12 P8-SEL: the organisation's orientation selections end with it
  // RC-09 (R12): the structure's frozen Pilotage ABS files (PilotageAbsSnapshot, migration 0071) are its own data under the art. 28 agreement: erased with
  // its space. Their foreign key cascades only on a Structure DELETE, which a closure never does (the public record stays). No-op before 0071.
  summary.pilotageSnapshotsErased = 0;
  if ((await tx.execute(sql`SELECT to_regclass('"PilotageAbsSnapshot"') IS NOT NULL AS ok`)).rows[0]?.ok === true) {
    summary.pilotageSnapshotsErased = await n(sql`DELETE FROM "PilotageAbsSnapshot" WHERE "structureId" = ${sid}`);
  }
  summary.aiDraftsForgotten = await n(sql`DELETE FROM "AiOutputReview" WHERE kind = 'DOSSIER_SYNTHESIS' AND "scopeStructureId" = ${sid}`);
  summary.internalNotesErased = await n(sql`DELETE FROM "ProCaseNote" WHERE "structureId" = ${sid} AND visibility = 'INTERNAL'`);
  const open = (await tx.execute(sql`UPDATE "ProCase" SET status = 'CLOSED', outcome = COALESCE(outcome, 'OTHER'), "closedAt" = NOW() WHERE "structureId" = ${sid} AND status <> 'CLOSED'
    RETURNING id, "structureId"`)).rows;
  for (const c of open) await tx.execute(sql`INSERT INTO "ProCaseEvent" (id, "caseId", "structureId", "actorProUserId", kind, "fromValue", "toValue", "createdAt")
    VALUES (${crypto.randomUUID()}, ${c.id}, ${c.structureId}, NULL, 'CLOSED', 'ORGANIZATION_CLOSED', 'CLOSED', NOW())`);
  summary.casesClosed = open.length;
  // R11 phase B (ADR R11-0066 « Organisation closure »): the case-work children of the organisation's cases — skipped while 0066 is not installed
  let bodyKeys = [];
  if (await caseworkSchemaInstalled(tx)) { const cw = await closeCasework(tx, sid); bodyKeys = cw.bodyKeys || []; Object.assign(summary, cw); }
  // referrals: one SENT by the closing organization and already ACCEPTED by the other one stays (that organization keeps supporting the person); one not yet accepted
  // is cancelled and the access it created is revoked; one RECEIVED by the closing organization ends (the sender sees it)
  const refs = (await tx.execute(sql`SELECT id, status, "fromStructureId" AS f, "toStructureId" AS t, "sharedDiagnosticId" AS d, "grantId" AS g, "fromCaseId" AS c FROM "Referral" WHERE ("fromStructureId" = ${sid} OR "toStructureId" = ${sid})
    AND status IN (${list(LIVE_REFERRALS)}) FOR UPDATE`)).rows;
  let ended = 0; const endedReferrals = [];
  /** @type {{ shareId: string, structureId: string }[]} */ const endedAccesses = grants.map((g) => ({ shareId: g.d, structureId: sid }));
  for (const r of refs) {
    const sent = r.f === sid;
    if (sent && ['ACCEPTED', 'IN_PROGRESS'].includes(r.status)) continue;
    const to = sent || ['DRAFT', 'PENDING_CITIZEN'].includes(r.status) ? 'CANCELLED' : 'CLOSED';
    await tx.execute(sql`UPDATE "Referral" SET status = ${to}, "closedAt" = NOW(), "updatedAt" = NOW() WHERE id = ${r.id}`);
    await tx.execute(sql`INSERT INTO "ReferralEvent" (id, "referralId", "actorType", "actorId", "fromStatus", "toStatus", "createdAt") VALUES (${crypto.randomUUID()}, ${r.id}, 'SYSTEM', 'ORGANIZATION_CLOSED', ${r.status}, ${to}, NOW())`);
    if (sent && r.g) {
      const g = (await tx.execute(sql`UPDATE "SharedDossierGrant" SET "revokedAt" = NOW() WHERE id = ${r.g} AND "grantedVia" = 'referral' AND "revokedAt" IS NULL RETURNING "sharedDiagnosticId" AS d, "structureId" AS s`)).rows;
      for (const x of g) { endedAccesses.push({ shareId: x.d, structureId: x.s }); await shredUnreachableLinkedBaskets(tx, { dossierId: x.d, structureId: x.s }); }   // R12 P8-SEL
    }
    // A07: a referral the closing organization RECEIVED ends without support — the sender's case leaves REFERRED when it has no other referral held by a
    // receiver (the closing organization's own cases are closed above)
    if (!sent) await releaseSenderCase(tx, r.c);
    ended += 1;
    endedReferrals.push({ id: r.id, sharedDiagnosticId: r.d, was: r.status, sent, otherStructureId: sent ? r.t : r.f });
  }
  summary.referralsEnded = ended;
  // FA-D5 / F2: the purposes (PURP-05/06/07) those accesses carried end in the consent ledger — channel organisation_closed, never the person's withdrawal
  summary.consentLedgerRows = await recordAccessEnded(tx, endedAccesses, ACCESS_ENDED_BY.ORGANISATION_CLOSED, logger);
  const appts = (await tx.execute(sql`UPDATE "ProAppointment" SET status = 'cancelled', "cancelledAt" = NOW(), "cancelledBy" = 'ORGANIZATION_CLOSED', "updatedAt" = NOW()
    WHERE "structureId" = ${sid} AND status IN ('booked', 'requested', 'confirmed', 'clarification_requested', 'alternative_proposed', 'reassignment_proposed', 'offered') AND "startAt" > NOW() RETURNING id, "citizenUserId", "startAt"`)).rows;   // R47: the account bookings (confirmed, requested) too, not only the legacy « booked »
  summary.appointmentsCancelled = appts.length;
  // R11 phase D (ADR R11-0066 « organisation closure »): the live waiting-list entries end, and the request actions carrying an INTERNAL note are erased
  // (the table is append-only: a DELETE of the row, as for the internal case notes; the person's appointments themselves are cancelled above)
  if ((await tx.execute(sql`SELECT to_regclass('"ServiceWaitlistEntry"') IS NOT NULL AS ok`)).rows[0]?.ok === true) {
    summary.waitlistEntriesClosed = await n(sql`UPDATE "ServiceWaitlistEntry" SET status = 'CANCELLED', "offeredAppointmentId" = NULL, "offeredAt" = NULL, "offerExpiresAt" = NULL,
      "closedAt" = NOW(), "closeReasonCode" = 'ORGANIZATION_CLOSED', "updatedAt" = NOW() WHERE "structureId" = ${sid} AND status IN ('OPEN', 'OFFERED')`);
    summary.requestInternalNotesErased = await n(sql`DELETE FROM "AppointmentRequestAction" WHERE "structureId" = ${sid} AND "internalNoteSealed" IS NOT NULL`);
  }
  // R11-P then R12 T4 (art. 28(3)(g)): the internal organisation and the other role-3 data are DELETED, no longer only ended (eraseRole3Data)
  Object.assign(summary, await eraseRole3Data(tx, sid));
  summary.servicesDeactivated = await n(sql`UPDATE "ProRdvService" SET "isActive" = false, "updatedAt" = NOW() WHERE "structureId" = ${sid} AND "isActive" = true`);
  await tx.execute(sql`UPDATE "StructureRdvSettings" SET "isPublished" = false, "contactEmail" = NULL, "contactPhone" = NULL, "updatedAt" = NOW() WHERE "structureId" = ${sid}`);
  summary.proposalsWithdrawn = await n(sql`UPDATE "StructureProposal" SET status = 'WITHDRAWN' WHERE "structureId" = ${sid} AND status = 'PENDING'`);
  // X05 (expansion): the organization's job listings that are still open are withdrawn (out of the public board at once); skipped without migration 0056
  summary.jobListingsWithdrawn = await withdrawForClosedOrganization(tx, sid);
  summary.memberInvitationsErased = await n(sql`DELETE FROM "Invitation" WHERE "structureId" = ${sid} AND used_at IS NULL`);
  // G8: a redeemed invitation still held the member's address after the members were « anonymised »: it is anonymised the same way (the row stays for
  // the journals that cite its id; the token is only a hash)
  await tx.execute(sql`UPDATE "Invitation" SET email = 'closed-' || id || '@closed.invalid' WHERE "structureId" = ${sid} AND email NOT LIKE 'closed-%@closed.invalid'`);
  summary.notificationsErased = await n(sql`DELETE FROM "ProNotification" WHERE "structureId" = ${sid}`);
  await tx.execute(sql`UPDATE "ProProfile" SET "displayName" = NULL, "jobTitle" = NULL, "descriptionPublic" = NULL, "photoUrl" = NULL, "isPubliclyVisible" = false, "updatedAt" = NOW()
    WHERE "proUserId" IN (SELECT id FROM "ProUser" WHERE "structureId" = ${sid})`);
  // the account rows stay (audit trail, the other side's records); what identifies or authenticates a person is erased, and every session ends now
  summary.membersAnonymized = await n(sql`UPDATE "ProUser" SET email = 'closed-' || id || '@closed.invalid', password_hash = ${'!closed:' + crypto.randomBytes(24).toString('hex')},
    status = 'disabled', mfa_enabled = false, mfa_secret = NULL, "notificationEmailEnabled" = false, "notificationPrefs" = '{}'::jsonb, "sessionsValidAfter" = NOW(), "updatedAt" = NOW()
    WHERE "structureId" = ${sid} AND email NOT LIKE 'closed-%@closed.invalid'`);
  await tx.execute(sql`UPDATE "Structure" SET is_pro_enabled = false, "updatedAt" = NOW(), "updatedBy" = ${reviewer} WHERE id = ${sid}`);
  return { summary, appointments: appts, referrals: endedReferrals, dossiers: grants.map((g) => g.d), bodyKeys };
}

/**
 * R12 T4 (GDPR art. 28(3)(g)) — the role-3 data ADA processes on the structure's behalf, DELETED in the closure transaction (each step a no-op on a database
 * without the migration that created its table). The structure could take all of it back with its export (structure-proposals.js exportOrganization).
 *   deleted: unit memberships (OrgUnitMember) and functions (ProUserFunction) — with their history, not only ended; the members' workspace preferences
 *     (ProWorkspacePreference); the v2 allocation records (AppointmentAllocation), the resource reservations (AppointmentResource) and the shared resources
 *     (StructureResource); the org units (OrgUnit); in Structure.settings_json, the reception counters (receptionCounts), the collective-action records
 *     (collectiveActions: programme, responsible members, attendance counts), the booking rules and members' capacities (rdvBooking) and the members'
 *     own hours (rdvMemberHours); the collective sessions never published (AcademyItem draft / review: no registration can exist).
 *   kept, with the reason:
 *   - an OrgUnit a ProTask still names as its TEAM assignee (FK without cascade, CHECK « TEAM ⇒ unit »): the task row is part of the person's case history
 *     (the closure keeps the case and erases the task's detail); the unit is EMPTIED instead — neutral name, no SIRET / FINESS, no parent, inactive —
 *     and counted (orgUnitsKeptReferenced);
 *   - a PUBLISHED collective session (public content approved by ADA under its own editorial role) and the persons' registrations to it (EventRegistration:
 *     the person's own account, ADA's controller role — the person sees the session and cancels her registration herself): a future session is
 *     CANCELLED (the registered persons see EVENT_CANCELLED, as with the structure's own cancel); a past one stays as published history; its link to the
 *     structure (the collectiveActions record) is erased with the rest;
 *   - the request actions of the persons' appointments other than internal notes (AppointmentRequestAction: what the person was told about her own request;
 *     the internal notes are erased above), the appointments themselves, the audit trails (their own retention), and the structure's legal-basis
 *     declaration and accepted conditions (evidence of the controller's documented instructions, art. 28(3)(a), no person's data).
 */
async function eraseRole3Data(tx, sid) {
  const n = async (q) => (await tx.execute(q)).rowCount ?? 0;
  const has = async (table) => (await tx.execute(sql`SELECT to_regclass(${'"' + table + '"'}) IS NOT NULL AS ok`)).rows[0]?.ok === true;
  const out = { orgMembershipsErased: 0, orgFunctionsErased: 0, workspacePreferencesErased: 0, allocationRecordsErased: 0, appointmentResourcesErased: 0,
    structureResourcesErased: 0, orgUnitsErased: 0, orgUnitsKeptReferenced: 0 };
  if (await has('OrgUnit')) {
    out.orgMembershipsErased = await n(sql`DELETE FROM "OrgUnitMember" WHERE "structureId" = ${sid}`);
    out.orgFunctionsErased = await n(sql`DELETE FROM "ProUserFunction" WHERE "structureId" = ${sid}`);
    out.workspacePreferencesErased = await n(sql`DELETE FROM "ProWorkspacePreference" WHERE "structureId" = ${sid}`);
    out.allocationRecordsErased = await n(sql`DELETE FROM "AppointmentAllocation" WHERE "structureId" = ${sid}`);
    out.appointmentResourcesErased = await n(sql`DELETE FROM "AppointmentResource" WHERE "structureId" = ${sid}`);
    out.structureResourcesErased = await n(sql`DELETE FROM "StructureResource" WHERE "structureId" = ${sid}`);
    await tx.execute(sql`UPDATE "OrgUnit" SET "parentId" = NULL WHERE "structureId" = ${sid} AND "parentId" IS NOT NULL`);
    out.orgUnitsErased = await n(sql`DELETE FROM "OrgUnit" u WHERE u."structureId" = ${sid}
      AND NOT EXISTS (SELECT 1 FROM "ProTask" t WHERE t."assigneeOrgUnitId" = u.id AND t."structureId" = u."structureId")`);
    out.orgUnitsKeptReferenced = await n(sql`UPDATE "OrgUnit" SET name = 'Unité supprimée (structure fermée)', siret = NULL, "finessEt" = NULL, "isActive" = false, "updatedAt" = NOW()
      WHERE "structureId" = ${sid}`);
  }
  const [st] = (await tx.execute(sql`SELECT coalesce(settings_json, '{}'::jsonb) AS s FROM "Structure" WHERE id = ${sid} FOR UPDATE`)).rows;
  const settings = st?.s && typeof st.s === 'object' ? st.s : {};
  const keys = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v) : []);
  out.receptionCounterDaysErased = keys(settings.receptionCounts).length;
  const sessions = keys(settings.collectiveActions);
  out.collectiveActionRecordsErased = sessions.length;
  out.bookingSettingsErased = ('rdvBooking' in settings ? 1 : 0) + ('rdvMemberHours' in settings ? 1 : 0);
  out.collectiveDraftsErased = 0; out.collectiveSessionsCancelled = 0;
  if (sessions.length && (await has('AcademyItem'))) {
    out.collectiveDraftsErased = await n(sql`DELETE FROM "AcademyItem" WHERE kind = 'EVENT' AND id IN (${list(sessions)}) AND status IN ('draft', 'review')`);
    out.collectiveSessionsCancelled = await n(sql`UPDATE "AcademyItem" SET status = 'cancelled', "statusNote" = 'La structure organisatrice a fermé son espace sur AccèsDirectAide.',
      "cancelledAt" = NOW(), "updatedBy" = 'system:organization-closure', "updatedAt" = NOW() WHERE kind = 'EVENT' AND id IN (${list(sessions)}) AND status = 'published' AND "startsAt" > NOW()`);
  }
  await tx.execute(sql`UPDATE "Structure" SET settings_json = coalesce(settings_json, '{}'::jsonb) - 'receptionCounts' - 'collectiveActions' - 'rdvBooking' - 'rdvMemberHours' WHERE id = ${sid}`);
  return out;
}

/**
 * R11 phase B — the organisation's case work at closure, in the closure transaction:
 *   - INTERNAL interventions (ProCaseContact, append-only → the row is DELETED, never updated) are erased, except a row a person-visible correction points at
 *     (kept, counted: it is the original the person was shown a correction of);
 *   - the detail of the organisation's tasks (sealed) is erased, except tasks assigned to the person; open tasks are cancelled;
 *   - live episodes are closed (ORGANISATION_CLOSED, with the CLOSURE_REASON observation — the per-goal outcomes stay UNKNOWN, never a success);
 *   - the members' saved views are erased. Goals (the plan shared with the person) and the person's own comments stay with the person's case.
 */
async function closeCasework(tx, sid) {
  const n = async (q) => (await tx.execute(q)).rowCount ?? 0;
  const out = {};
  out.internalContactsErased = await n(sql`DELETE FROM "ProCaseContact" x WHERE x."structureId" = ${sid} AND x.visibility = 'INTERNAL'
    AND NOT EXISTS (SELECT 1 FROM "ProCaseContact" y WHERE y."correctionOfContactId" = x.id AND y.visibility = 'CITIZEN')`);
  out.internalContactsKeptReferenced = Number((await tx.execute(sql`SELECT count(*)::int AS n FROM "ProCaseContact" WHERE "structureId" = ${sid} AND visibility = 'INTERNAL'`)).rows[0]?.n || 0);
  out.taskDetailsErased = await n(sql`UPDATE "ProTask" SET "detailSealed" = NULL, "updatedAt" = NOW() WHERE "structureId" = ${sid} AND "detailSealed" IS NOT NULL AND "assigneeKind" <> 'CITIZEN'`);
  out.tasksCancelled = await n(sql`UPDATE "ProTask" SET status = 'CANCELLED', "updatedAt" = NOW() WHERE "structureId" = ${sid} AND status IN ('OPEN', 'IN_PROGRESS', 'WAITING')`);
  const eps = (await tx.execute(sql`UPDATE "ProCaseEpisode" SET status = 'CLOSED', "closedAt" = NOW(), "closureReasonCode" = 'ORGANISATION_CLOSED', "updatedAt" = NOW()
    WHERE "structureId" = ${sid} AND status IN ('PROPOSED', 'ACTIVE', 'PAUSED') RETURNING id, "caseId"`)).rows;
  for (const e of eps) {
    await tx.execute(sql`INSERT INTO "OutcomeObservation" (id, "structureId", "caseId", "episodeId", dimension, "valueCode", source, "definitionVersion", "observedAt")
      VALUES (${crypto.randomUUID()}, ${sid}, ${e.caseId}, ${e.id}, 'CLOSURE_REASON', 'ORGANISATION_CLOSED', 'SYSTEM', 'r11b.1', NOW())`);
    await tx.execute(sql`INSERT INTO "ProCaseEvent" (id, "caseId", "structureId", "actorProUserId", kind, "fromValue", "toValue", "createdAt") VALUES (${crypto.randomUUID()}, ${e.caseId}, ${sid}, NULL, 'EPISODE_CLOSED', 'ORGANIZATION_CLOSED', 'ORGANISATION_CLOSED', NOW())`);
  }
  out.episodesClosed = eps.length;
  out.savedViewsErased = await n(sql`DELETE FROM "ProWorkspacePreference" WHERE "structureId" = ${sid}`);
  // R11 phase C: the acknowledgement requests still waiting for an answer end (ACCESS_ENDED, with their evidence event); documents already shared stay
  // readable by the person while the case exists (her copy); the INTERNAL document bodies at the HDS service are erased with the INTERNAL texts (system call)
  const acks = (await tx.execute(sql`UPDATE "AcknowledgementRequest" SET status = 'CANCELLED', "decidedAt" = NOW(), "declineReasonCode" = 'ACCESS_ENDED', "updatedAt" = NOW()
    WHERE "structureId" = ${sid} AND status = 'PENDING' AND "signerOrder" < 20 RETURNING id`)).rows;
  for (const a of acks) await tx.execute(sql`INSERT INTO "AcknowledgementEvent" (id, "structureId", "requestId", kind, "actorKind") VALUES (${crypto.randomUUID()}, ${sid}, ${a.id}, 'CANCELLED', 'SYSTEM')`);
  out.acknowledgementRequestsCancelled = acks.length;
  // R11-H (AUD-021): the LAB INTERNAL drafts (never finalised, audience INTERNAL) are the organisation's working texts: their rows go here, their sealed
  // bodies leave the ProtectedStore after the commit (bodyKeys, never in the summary). Finalised documents and drafts meant for the person stay.
  const drafts = (await tx.execute(sql`DELETE FROM "ProCaseDocumentVersion" v WHERE v."structureId" = ${sid} AND v."finalisedAt" IS NULL AND v.status IN ('DRAFT', 'IN_REVIEW')
    AND COALESCE((SELECT m ->> 'audience' FROM jsonb_array_elements(v."prefillProvenance") m WHERE m ->> 'kind' = 'meta' LIMIT 1), 'INTERNAL') = 'INTERNAL'
    RETURNING v."bodyStorageKey" AS k, v."documentId" AS d`)).rows;
  out.internalDraftsErased = drafts.length;
  const docs = [...new Set(drafts.map((x) => String(x.d)))];
  if (docs.length) await tx.execute(sql`DELETE FROM "ProCaseDocument" d WHERE d."structureId" = ${sid} AND d.id IN (${sql.join(docs.map((x) => sql`${x}`), sql`, `)})
    AND NOT EXISTS (SELECT 1 FROM "ProCaseDocumentVersion" v WHERE v."documentId" = d.id)`);
  Object.defineProperty(out, 'bodyKeys', { value: drafts.map((x) => x.k).filter((k) => k && !String(k).startsWith('hdsdoc/')), enumerable: false });
  return out;
}

/**
 * A02 — after the commit, the people and the other organizations learn what the closure ended (before: only the cancelled appointments were told; a referral
 * silently became CANCELLED / CLOSED and an access disappeared). Best effort, like every other notice: the closure itself is already committed.
 *   - the OTHER organization of each ended referral it already knew of (a proposal the person had not authorized yet was never shown to the receiver): in-app
 *     notice through the one catalogue (`referral_cancelled`), identifiers only;
 *   - the PERSON: ONE e-mail per person (never one per dossier), sent only with their service e-mails on (canNotify) to their verified account address. It names
 *     the organization (public directory information) and never gives the reason of the closure. The outcome is written per referral (REFERRAL_CITIZEN_NOTICE,
 *     kind ORGANIZATION_CLOSED — the ledger the referral chain already uses) and per dossier whose access ended (DOSSIER_ACCESS_CITIZEN_NOTICE): no address, no text.
 */
async function tellClosure(db, sid, result, deps = {}) {
  const sendMail = deps.sendMail || defaultSendMail;
  const out = { organizationsNotified: 0, peopleNotified: 0, people: 0 };
  let name = '';
  try { name = String((await db.execute(sql`SELECT nom FROM "Structure" WHERE id = ${sid}`)).rows[0]?.nom || ''); } catch { /* the notice stays generic */ }
  for (const r of result.referrals || []) {
    if (r.sent && ['DRAFT', 'PENDING_CITIZEN'].includes(r.was)) continue;
    try {
      const notify = deps.notifyPro || (await import('./pro-notifications.js')).notify;
      const sum = await notify({ structureId: r.otherStructureId, to: 'members', type: 'referral_cancelled', title: 'Orientation close : la structure a fermé son espace',
        message: r.sent ? 'La structure d’origine a fermé son espace sur AccèsDirectAide : l’orientation est annulée et l’accès au dossier est retiré.'
          : 'La structure destinataire a fermé son espace sur AccèsDirectAide : l’orientation est close. Une nouvelle orientation reste possible avec l’accord de la personne.',
        metadata: { referralId: r.id, kind: 'ORGANIZATION_CLOSED' } }, { db });
      if (sum?.inApp) out.organizationsNotified += 1;
    } catch { /* best effort */ }
  }
  // the person: every dossier whose access ended, every referral the person knew of (a DRAFT was never shown to anyone)
  const told = (result.referrals || []).filter((r) => r.was !== 'DRAFT');
  const dossierIds = [...new Set([...(result.dossiers || []), ...told.map((r) => r.sharedDiagnosticId)].map(String))];
  if (!dossierIds.length) return out;
  let owners = [];
  try {
    owners = (await db.execute(sql`SELECT d.id AS d, u.id AS uid, u.email FROM "SharedDiagnostic" d LEFT JOIN "CitizenUser" u ON u.id = d."ownerCitizenId" AND u."emailVerifiedAt" IS NOT NULL
      WHERE d.id IN (${list(dossierIds)})`)).rows;
  } catch { return out; }
  const byPerson = new Map(); const outcomeOf = new Map();
  for (const o of owners) { if (!o.uid) { outcomeOf.set(String(o.d), 'NO_RECIPIENT'); continue; } const e = byPerson.get(o.uid) || { email: o.email, dossiers: [] }; e.dossiers.push(String(o.d)); byPerson.set(o.uid, e); }
  for (const [uid, p] of byPerson) {
    out.people += 1;
    let outcome = 'FAILED';
    try {
      const refs = told.filter((r) => p.dossiers.includes(String(r.sharedDiagnosticId))).length;
      if (!(await canNotify(uid, 'email', 'service', db).catch(() => false))) outcome = 'NO_CONSENT';
      else {
        const who = name ? `La structure « ${name} »` : 'Une structure';
        outcome = mailLedgerStatus(await sendMail({ to: p.email, category: 'organization-closure', subject: 'Une structure n’a plus accès à votre dossier',
          text: `${who} a fermé son espace sur AccèsDirectAide.\n\nElle n’a plus accès à votre dossier.${refs ? `\n${refs > 1 ? `${refs} orientations qui la concernaient sont closes` : 'Une orientation qui la concernait est close'} : aucune suite ne sera donnée par cette structure.` : ''}`
            + `\n\nVotre dossier reste à vous : rien n’est supprimé et vous n’avez rien à faire. Vous pouvez le partager avec une autre structure quand vous le souhaitez.\nLe détail est dans Mon Espace : ${buildAppUrl('/compte')}` }));
      }
    } catch { outcome = 'FAILED'; }
    if (['PROVIDER_ACCEPTED', 'TEST_RECORDED'].includes(outcome)) out.peopleNotified += 1;
    for (const d of p.dossiers) outcomeOf.set(d, outcome);
  }
  for (const r of told) await db.insert(AuditLog).values({ action: 'REFERRAL_CITIZEN_NOTICE', actor: 'system', entity: 'Referral', entity_id: r.id, details: { kind: 'ORGANIZATION_CLOSED', outcome: outcomeOf.get(String(r.sharedDiagnosticId)) || 'NO_RECIPIENT' } }).catch(() => {});
  for (const d of [...new Set((result.dossiers || []).map(String))]) await db.insert(AuditLog).values({ action: 'DOSSIER_ACCESS_CITIZEN_NOTICE', actor: 'system', entity: 'SharedDiagnostic', entity_id: d, details: { kind: 'ORGANIZATION_CLOSED', outcome: outcomeOf.get(d) || 'NO_RECIPIENT' } }).catch(() => {});
  return out;
}

/** The second reviewer: confirm (APPROVE runs the closure now) or send back. The proposer confirms their own proposal only as the SOLE administrator (G12). */
export async function confirmClosure(id, input, reviewer, db = defaultDb, deps = {}) {
  const action = String(input?.action || '').toLowerCase();
  if (!['confirm', 'send_back'].includes(action)) return bad('invalid_action', 'Action invalide.');
  const note = String(input?.note || '').trim().slice(0, 2000);
  if (note.length < 5) return bad('note_required', 'Indiquez votre appréciation (rôle et motif).');
  const [r] = (await db.execute(sql`SELECT id, status, "subjectId" AS sid, "reviewOutcome" AS o FROM "DSRRequest" WHERE id = ${String(id || '')} AND "requestType" = ${REQUEST_TYPE} AND status = 'IN_REVIEW'`)).rows;
  const p = r?.o?.proposal;
  if (!p) return bad('not_found', 'Aucune proposition à confirmer.', 404);
  // G12: the proposer confirms their own proposal only as the SOLE MFA administrator, after 24 h and a reading made after that delay (sole-admin.js)
  const self = await selfConfirmation(db, { reviewer, proposedBy: p.proposedBy, proposedAt: p.proposedAt, applying: action === 'confirm', check: deps.soleAdministratorCheck });
  if (!self.ok) return self;
  const soleAdministrator = self.soleAdministrator;
  if (String(input?.proposedAt || '') !== String(p.proposedAt || '')) return bad('version_changed', 'La proposition a changé depuis votre lecture : rechargez et relisez-la.', 409);
  if (action === 'confirm' && !(await readSince(db, 'ORGANIZATION_CLOSURE_REVIEW_READ', r.id, reviewer, self.readFrom))) return READ_REQUIRED;   // owner LAB audit: confirm what was read
  const now = new Date().toISOString();
  const same = sql`"reviewOutcome" = ${JSON.stringify(r.o)}::jsonb`;
  if (action === 'send_back') {
    const next = { request: r.o.request, sentBack: { by: reviewer, at: now, note, previous: p.decision } };
    const done = (await db.execute(sql`UPDATE "DSRRequest" SET "reviewOutcome" = ${JSON.stringify(next)}::jsonb WHERE id = ${r.id} AND status = 'IN_REVIEW' AND ${same} RETURNING id`)).rows;
    if (!done.length) return bad('conflict', 'La demande a changé entre-temps.', 409);
    await audit(db, 'ORGANIZATION_CLOSURE_SENT_BACK', reviewer, r.id);
    return { ok: true, request: { id: r.id, status: 'IN_REVIEW' } };
  }
  const outcome = { request: r.o.request, decision: p.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED', decidedAt: now, proposedBy: p.proposedBy, confirmedBy: reviewer, confirmationNote: note, ...(p.reason ? { reason: p.reason } : {}), ...(soleAdministrator ? { soleAdministrator } : {}) };
  if (p.decision === 'REJECT') {
    const done = (await db.execute(sql`UPDATE "DSRRequest" SET status = 'REJECTED', "reviewOutcome" = ${JSON.stringify(outcome)}::jsonb, "completedAt" = NOW() WHERE id = ${r.id} AND status = 'IN_REVIEW' AND ${same} RETURNING id`)).rows;
    if (!done.length) return bad('conflict', 'La demande a changé entre-temps.', 409);
    await audit(db, 'ORGANIZATION_CLOSURE_REJECTED', reviewer, r.id);
    return { ok: true, request: { id: r.id, status: 'REJECTED' } };
  }
  return runApproved(db, r, outcome, same, reviewer, deps);
}

async function runApproved(db, r, outcome, same, reviewer, deps) {
  const sid = String(r.sid);
  // R12 T4 (art. 28(3)(g)): nothing is erased before the restitution window has run (the structure's own requesting administrator may have waived it)
  const [w] = (await db.execute(sql`SELECT "createdAt" + ${WINDOW} AS earliest, ("createdAt" + ${WINDOW}) <= NOW() AS over FROM "DSRRequest" WHERE id = ${r.id}`)).rows;
  if (w?.over !== true && !restitutionWaived(r.o)) {
    const earliestErasureAt = iso(w?.earliest);
    return bad('CLOSURE_RESTITUTION_WINDOW', `La structure dispose de ${CLOSURE_RESTITUTION_DAYS} jours, depuis l’ouverture de la demande, pour récupérer ses données (RGPD, art. 28, paragraphe 3, point g) : l’effacement ne peut pas être confirmé avant le ${earliestErasureAt ? parisDay(earliestErasureAt) : 'terme de ce délai'}.`, 409, { earliestErasureAt });
  }
  // R11 phase B: deployed, the INTERNAL case-work texts of the organisation live at the HDS service — erased there FIRST (identifiers in, a count out);
  // if the service does not answer nothing is executed and the request stays as it is (fail closed: a closure never leaves internal texts behind)
  if (narrativeState(deps.env || process.env).mode === 'hds') {
    try { await (deps.eraseCasework || (await import('../lib/hds-internal.js')).eraseCasework)({ structureId: sid, scope: 'INTERNAL' }); }
    catch { return bad('HDS_UNAVAILABLE', 'Le service certifié ne répond pas : la fermeture n’a pas été exécutée, réessayez plus tard.', 503); }
  }
  const result = await db.transaction(async (tx) => {
    const holds = Number((await tx.execute(sql`SELECT count(*)::int AS n FROM "LegalHold" WHERE status = 'ACTIVE' AND "dataCategory" = 'Structure' AND "recordId" = ${sid}`)).rows[0]?.n || 0);
    if (holds) {
      const done = (await tx.execute(sql`UPDATE "DSRRequest" SET status = 'BLOCKED', "reasonCode" = 'LEGAL_HOLD_ACTIVE', "reviewOutcome" = ${JSON.stringify(outcome)}::jsonb
        WHERE id = ${r.id} AND status IN ('IN_REVIEW', 'BLOCKED') AND ${same} RETURNING id`)).rows;
      return done.length ? { blocked: true } : { conflict: true };
    }
    const done = (await tx.execute(sql`UPDATE "DSRRequest" SET status = 'EXECUTING', "reviewOutcome" = ${JSON.stringify(outcome)}::jsonb WHERE id = ${r.id} AND status IN ('IN_REVIEW', 'BLOCKED') AND ${same} RETURNING id`)).rows;
    if (!done.length) return { conflict: true };
    const out = await execute(tx, sid, r.id, reviewer);
    await tx.execute(sql`UPDATE "DSRRequest" SET status = 'COMPLETED', "completedAt" = NOW(), "reviewOutcome" = ${JSON.stringify({ ...outcome, executed: out.summary })}::jsonb WHERE id = ${r.id}`);
    await tx.insert(AuditLog).values({ action: 'ORGANIZATION_CLOSED', entity: 'STRUCTURE', entity_id: sid, actor_id: reviewer, details: { requestId: r.id, ...out.summary }, ip_hash: 'ADMIN_MFA' });
    return out;
  });
  if (result.conflict) return bad('conflict', 'La demande a changé entre-temps.', 409);
  if (result.blocked) { await audit(db, 'ORGANIZATION_CLOSURE_BLOCKED', reviewer, r.id); return { ok: true, request: { id: r.id, status: 'BLOCKED' }, blockedBy: 'LEGAL_HOLD_ACTIVE' }; }
  // R11-H (AUD-021): after the commit, the sealed bodies of the erased INTERNAL drafts leave the ProtectedStore (best effort: a failure leaves an
  // unreferenced sealed object, never a readable row)
  if (result.bodyKeys?.length) {
    const { deleteBody } = await import('./case-document-body.js');
    for (const k of result.bodyKeys) await deleteBody(k, { store: deps.protectedStore }).catch(() => {});
  }
  // after the commit: each person whose appointment was cancelled is told (the ledger records the outcome; no text, no address)
  const notify = deps.noticeCitizen || noticeCitizen;
  for (const a of result.appointments) {
    await notify(a, 'CANCELLED_BY_STRUCTURE', { subject: 'Rendez-vous annulé', text: `Votre rendez-vous du ${formatParis(a.startAt)} est annulé : la structure a fermé son espace sur AccèsDirectAide. Vos dossiers restent à vous ; vous pouvez prendre rendez-vous avec une autre structure.` }, { db }).catch(() => {});
  }
  const notices = await tellClosure(db, sid, result, deps).catch(() => null);
  return { ok: true, request: { id: r.id, status: 'COMPLETED' }, summary: result.summary, ...(notices ? { notices } : {}) };
}

/** After a legal hold is released, a BLOCKED closure is executed again (one MFA administrator: two people already decided). */
export async function retryBlockedClosure(id, reviewer, db = defaultDb, deps = {}) {
  const [r] = (await db.execute(sql`SELECT id, status, "subjectId" AS sid, "reviewOutcome" AS o FROM "DSRRequest" WHERE id = ${String(id || '')} AND "requestType" = ${REQUEST_TYPE} AND status = 'BLOCKED'`)).rows;
  if (!r || r.o?.decision !== 'APPROVED') return bad('not_found', 'Aucune fermeture bloquée à reprendre.', 404);
  await audit(db, 'ORGANIZATION_CLOSURE_RETRIED', reviewer, r.id);
  return runApproved(db, r, r.o, sql`"reviewOutcome" = ${JSON.stringify(r.o)}::jsonb`, reviewer, deps);
}
export const closeCaseworkForTest = closeCasework;   // tests/integration/r11b-casework-db.test.js (the closure itself needs two reviewers)
