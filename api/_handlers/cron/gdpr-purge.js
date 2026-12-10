// @ts-nocheck
import defaultLogger from '../../_utils/logger.js';
import { db as defaultDb } from '../../../src/db/index.js';
import {
    EntityVersion, UpdateLog, AuditLog, ConversationLog, SharedDiagnostic,
    AuthToken, AiMetric, ConsentLog, UserConsent, Invitation, EmailChangeRequest,
    ProOutlookToken, ProAuditLog, ProAppointment,
    AppointmentNotice, ProNotification, PushSubscription, RdvConversation, RdvMessageAttachment,
    LegalHold, SupportRequest, DSRRequest, CitizenUser, ProUser, ParcoursItem, CitizenDelegation, GuardianRelationship, CitizenHistoryEntry,
    ContentReport, PartnershipRequest, InstitutionAccount, PartnerAgreement, OwnershipRecoveryCase
} from '../../../src/db/schema.js';
import { lt, and, or, ne, isNotNull, isNull, eq, sql, inArray } from 'drizzle-orm';
import { LegalProtectionMandate } from '../../_services/legal-protection-table.js';
import { legalProtectionInstalled } from '../../_services/legal-protection.js';
import { getCronAuth } from '../../_utils/cronAuth.js';
import { startCronRun, finishCronRun } from '../../_utils/cron-run.js';
import { purgeDossierFiles, storageKeysOf } from '../../_services/dossier-files.js';
import { mailContactEraser } from '../../_services/mail-contact-erasure.js';
import { recordMailContactFailure } from '../../_services/mail-contact-failures.js';
import { retryMailContactErasures } from '../../_services/dsr-erasure-review.js';
import * as Sentry from '@sentry/node';
import { restrictedDossierSql, restrictedSubjectSql } from '../../_services/processing-restriction.js';
import { appointmentGuestSchema } from '../../_utils/schema-features.js';
import { GUEST_DECOY_NAME } from '../../_utils/rdv-guest-decoy.js';
import { expansionSteps } from '../../_services/gdpr-purge-expansion-steps.js';
import { countNoticeDue, countRemovable, deleteRemovable, sendFavoritesNotices } from '../../_services/favorites-retention.js';   // R13 closure: C10
import { r11OrgSteps } from '../../_services/gdpr-purge-r11-steps.js';   // R11 opening review: CR-01 C2 / C8 (organisation history, collective sessions)
import { RETENTION_POLICY, executionGate, ownerChoiceOf, policyDays, policySummary, stepApprovalProblem } from '../../_services/retention-policy.js';
import { LINKED_RETENTION_KEY, LINKED_RETENTION_MIN_DAYS } from '../../../src/config/legalBasis.js';

/**
 * Per-table RGPD retention constants (read by scripts/gdpr-suite.mjs for REGISTRE_RGPD.json, and by tests).
 * R44: the purge itself takes its durations from the VERSIONED policy (api/_services/retention-policy.js, APPROVED at V2 phase 1 — each step still needs its own record); these values are
 * the same numbers (a unit test keeps them equal). R44 / E13: no value here is a legal obligation — none was identified (R43 dossier § 3).
 */
export const RETENTION = {
    AUDIT_LOG_DAYS: 365,            // CNIL recommendation 2021-122 (logging: 6 months to 1 year) — not a legal obligation (E13)
    PRO_AUDIT_LOG_DAYS: 365,        // Same as AuditLog (CNIL recommendation 2021-122)
    CONVERSATION_LOG_DAYS: 90,      // Operational
    AI_METRIC_DAYS: 90,             // Technical hygiene
    ENTITY_VERSION_DAYS: 90,        // Historical snapshots
    CONSENT_LOG_DAYS: 1095,         // 3 years — proof that consent can be demonstrated (art. 7(1) fixes no duration): proposal
    INVITATION_GRACE_DAYS: 30,      // After expiry
    OUTLOOK_TOKEN_GRACE_DAYS: 30,   // After expiry
    APPOINTMENT_ANON_DAYS: 730,     // R45: the UPPER option of owner choice A7 (365 or 730 days after startAt), shown by the register until the controller chooses; the purge never reads it (policy: no default)
    GUEST_HOLD_DAYS: 1,             // R38: an unconfirmed account-free hold, 1 day after its expiry
};

/**
 * GDPR Purge Cron — R44: policy-driven, step by step, dry run by default.
 *
 * Every step below has an id, the policy duration it applies, the date it counts from, its gap code (R43 dossier § 3.3) and its kind (delete, anonymise,
 * redact, or report — a report step never changes anything). A run is a DRY RUN (it counts the rows each step would touch, changes nothing, writes nothing)
 * unless executionGate() allows execution (GDPR_PURGE_ENABLED, the policy APPROVED for this exact version, the version pinned by the deployment); even then
 * only the steps listed in GDPR_PURGE_APPROVED_STEPS execute (E16), each in its own transaction (a failing step is rolled back, reported, retried next run).
 * Safeguards on every step that can touch a person's or an organization's data: an ACTIVE LegalHold on any id the row carries; a processing restriction
 * (art. 18) or an open access / review request (DSR) of the person; records of the structure the platform must not erase alone (shared-controller flag, E11).
 * Missing tables or columns (Production is at migration 0042) skip the step, said in skipped_steps. One run at a time (advisory lock). An executing run
 * leaves one AuditLog row (GDPR_PURGE_RUN: counts only) as evidence.
 *
 * Schedule: daily at 03:00 UTC (vercel.json "0 3 * * *")
 */

/**
 * R40 / G7 — an ACTIVE legal hold protects a record from every automated deletion, not only the shared dossiers. A hold names a record id
 * (privacy-console HOLD_CATEGORIES: SharedDiagnostic, CitizenUser, ProCase, Structure); a row is kept when ANY of the ids it carries (its own id, the person,
 * the organization, the audited entity…) is under an active hold, whatever the hold's category (ids are UUIDs: matching across categories can only keep
 * more, never delete more). Tables with no link to a holdable record (UpdateLog, AiMetric, ConversationLog — a session id only) and expired one-time
 * credentials (AuthToken, EmailChangeRequest, ProOutlookToken: keeping an expired secret proves nothing) are not filtered.
 * @param {...any} ids SQL expressions (columns) of the row
 */
/** an e-mail suppression row (« mail.suppressed ») not followed by a lift of the same HMAC — the suppression still applies @param {any} t */
export const activeSuppressionSql = (t) => sql`(${t.action} = 'mail.suppressed' AND NOT EXISTS (SELECT 1 FROM "AuditLog" l WHERE l.action = 'mail.suppression_lifted'
    AND l.entity_id = ${t.entity_id} AND l.timestamp > ${t.timestamp}))`;
export const heldSql = (...ids) => sql`EXISTS (SELECT 1 FROM "LegalHold" h WHERE h.status = 'ACTIVE' AND h."recordId" IN (${sql.join(ids, sql`, `)}))`;

/** R44 — DSR interplay: an access / review request of the person still open keeps their data until it is answered (an erasure request does not: it goes the same way). */
export const OPEN_DSR_STATUSES = Object.freeze(['RECEIVED', 'IDENTITY_OR_AUTHORITY_CHECK', 'IN_REVIEW']);
export const openNonErasureDsrSql = (subjectExpr) => sql`EXISTS (SELECT 1 FROM "DSRRequest" r WHERE r."subjectId" = ${subjectExpr} AND r."requestType" <> 'DELETE'
    AND r.status IN (${sql.join(OPEN_DSR_STATUSES.map((s) => sql`${s}`), sql`, `)}))`;
/** the person (a citizen id expression, possibly NULL) is protected: restricted processing (art. 18) or an open access / review request */
export const personProtectedSql = (subjectExpr) => sql`(${restrictedSubjectSql(subjectExpr)} OR ${openNonErasureDsrSql(subjectExpr)})`;

/**
 * R44 / E11 — a shared copy followed by an organization (a ProCase or a Referral references it: both CASCADE on its deletion). R45 / ENG-LR-9: also a
 * SharedDossierThread — the exchange a structure's professional opened on the copy (its SharedDossierMessage rows CASCADE with it): deleting the copy erased
 * the structure's correspondence without any basis; such a copy is now redacted (5b), never deleted with its thread.
 */
export const hasFollowUpSql = (dossierExpr) => sql`(EXISTS (SELECT 1 FROM "ProCase" pc WHERE pc."sharedDiagnosticId" = ${dossierExpr})
    OR EXISTS (SELECT 1 FROM "Referral" rf WHERE rf."sharedDiagnosticId" = ${dossierExpr})
    OR EXISTS (SELECT 1 FROM "SharedDossierThread" st WHERE st."sharedDiagnosticId" = ${dossierExpr}))`;

/**
 * R40 / G7 — EntityVersion and rollback. A version is the exact row snapshotted BEFORE a content change (content-versions.js snapshotRow); a rollback
 * (A07, and the content-transfer rollback of docs/runbooks.md § 7) restores from it. Rule (conservative; the 90-day duration is unchanged): a version older
 * than 90 days is deleted only when it is SUPERSEDED — a newer version of the same record exists — and the record is not under a legal hold. The most
 * recent version of every record is kept however old, so the last change of any record can always be undone.
 * @param {Date} before
 */
export const supersededVersionsWhere = (before) => and(
    lt(EntityVersion.createdAt, before),
    sql`EXISTS (SELECT 1 FROM "EntityVersion" newer WHERE newer.entity_type = ${EntityVersion.entity_type} AND newer.entity_id = ${EntityVersion.entity_id}
        AND (newer."createdAt", newer.id) > (${EntityVersion.createdAt}, ${EntityVersion.id}))`,
    sql`NOT ${heldSql(EntityVersion.entity_id)}`
);
/** @param {any} database @param {Date} before */
export async function purgeSupersededVersions(database, before) {
    const res = await database.delete(EntityVersion).where(supersededVersionsWhere(before));
    return Number(res?.rowCount ?? res?.length ?? 0);
}

/**
 * PKG-11 / C22 — consent rows older than `before` are deleted only when SUPERSEDED: a newer decision exists for the same subject and purpose. The latest decision
 * of a subject for a purpose proves what applies now and is never deleted by this rule, however old (R44 / E10: see consentLogsAfterErasureDeleted).
 * @param {Date} before
 */
export const supersededConsentsWhere = (before) => and(
    lt(ConsentLog.created_at, before),
    sql`EXISTS (SELECT 1 FROM "ConsentLog" newer WHERE newer.subject_type = ${ConsentLog.subject_type} AND newer.subject_id = ${ConsentLog.subject_id}
        AND newer.purpose IS NOT DISTINCT FROM ${ConsentLog.purpose} AND newer.created_at > ${ConsentLog.created_at})`,
    sql`NOT ${heldSql(ConsentLog.subject_id)}`   // R40 / G7
);
/** Returns the number of rows deleted. @param {any} database @param {Date} before */
export async function purgeSupersededConsents(database, before) {
    const res = await database.delete(ConsentLog).where(supersededConsentsWhere(before));
    return Number(res?.rowCount ?? res?.length ?? 0);
}

/**
 * FA-D5 / F3 — the dossier-sharing decisions (subject SHARED_DOSSIER_GRANT « dossier:organisation », purposes PURP-05 / PURP-06 / PURP-07). The latest decision
 * is never « superseded », so the rule above never removed it, and nothing else did: it outlived the dossier forever. Now: every row of a (dossier, organisation)
 * goes once the DOSSIER NO LONGER EXISTS (erased by its owner, or past its maximum life) AND that subject's latest decision is older than the cutoff. No new
 * duration: the cutoff is the existing CONSENT_AFTER_ERASURE_DAYS (« preuves … après l'effacement », the same proof purpose); whether it is the right one for
 * dossiers is for the owner to confirm (the step runs only once approved in the policy, like every other). A legal hold on the dossier or the subject keeps it.
 * @param {Date} before
 */
export const sharedDossierConsentsGoneWhere = (before) => and(
    eq(ConsentLog.subject_type, 'SHARED_DOSSIER_GRANT'),
    sql`NOT EXISTS (SELECT 1 FROM "SharedDiagnostic" d WHERE d.id = split_part(${ConsentLog.subject_id}, ':', 1))`,
    sql`NOT EXISTS (SELECT 1 FROM "ConsentLog" newer WHERE newer.subject_type = ${ConsentLog.subject_type} AND newer.subject_id = ${ConsentLog.subject_id}
        AND newer.created_at >= ${before})`,
    sql`NOT ${heldSql(sql`split_part(${ConsentLog.subject_id}, ':', 1)`, ConsentLog.subject_id)}`
);
/** Returns the number of rows deleted. @param {any} database @param {Date} before */
export async function purgeSharedDossierConsentsAfterDossierGone(database, before) {
    const res = await database.delete(ConsentLog).where(sharedDossierConsentsGoneWhere(before));
    return Number(res?.rowCount ?? res?.length ?? 0);
}

/** Rows affected by a drizzle delete/update: node-postgres returns a result object (rowCount), not an array. */
const affected = (/** @type {any} */ r) => Number(r?.rowCount ?? r?.length ?? 0);
const countWhere = async (db, table, where) => Number((await db.select({ n: sql`count(*)::int` }).from(table).where(where))?.[0]?.n ?? 0);
const ANON = '[anonymisé]';

// ─── appointment predicates (R44 / E1–E5) ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** a booking made by a person on the platform (an account, or an account-free guest on a 0043+ LAB database) — as opposed to a record a structure keeps */
const citizenSide = (ctx) => (ctx.guestSchema.guestBooking
    ? sql`(${ProAppointment.citizenUserId} IS NOT NULL OR ${ProAppointment.guestEmailHash} IS NOT NULL)`
    : sql`${ProAppointment.citizenUserId} IS NOT NULL`);
/** some personal data is still on the row (R38: « <> » is never true for NULL; R44 / E2: a row anonymised before R44 still linked to the account counts) */
const notAnonymised = (ctx) => sql`(${ProAppointment.beneficiaryName} IS DISTINCT FROM ${ANON} OR ${ProAppointment.citizenUserId} IS NOT NULL
    OR ${ProAppointment.beneficiaryPhone} IS NOT NULL OR ${ProAppointment.citizenEmailSnapshot} IS NOT NULL OR ${ProAppointment.notes} IS NOT NULL
    ${ctx.guestSchema.guestBooking ? sql`OR ${ProAppointment.guestEmail} IS NOT NULL OR ${ProAppointment.guestPhone} IS NOT NULL OR ${ProAppointment.guestEmailHash} IS NOT NULL` : sql``})`;
/** legal hold (the appointment, the person, the organization), restriction / open request of the person; a decoy hold is never an appointment (13b deletes it) */
const appointmentSafe = () => and(
    sql`NOT ${heldSql(ProAppointment.id, ProAppointment.citizenUserId, ProAppointment.structureId)}`,
    sql`NOT ${personProtectedSql(ProAppointment.citizenUserId)}`,
    sql`${ProAppointment.beneficiaryName} IS DISTINCT FROM ${GUEST_DECOY_NAME}`
);
const UNCONFIRMED = ['refused', 'expired'];
/** E4: a Mode B request still `requested` after its start is an expired request (R42-BOOK § 2) */
const unconfirmedSql = (now) => or(inArray(ProAppointment.status, UNCONFIRMED), and(eq(ProAppointment.status, 'requested'), lt(ProAppointment.startAt, now)));
const otherStatusSql = () => sql`${ProAppointment.status} NOT IN ('refused', 'expired', 'requested', 'cancelled')`;
/** E5: the message counts from the appointment, or from its cancellation when that came first */
const messageAnchor = sql`CASE WHEN ${ProAppointment.cancelledAt} IS NOT NULL THEN LEAST(${ProAppointment.startAt}, ${ProAppointment.cancelledAt}) ELSE ${ProAppointment.startAt} END`;
/** the appointment of this id is anonymised (R44: its notices and its conversation follow) */
const appointmentAnonymisedSql = (idExpr) => sql`EXISTS (SELECT 1 FROM "ProAppointment" a WHERE a.id = ${idExpr} AND a."beneficiaryName" = ${ANON}
    AND a."citizenUserId" IS NULL AND a."beneficiaryPhone" IS NULL AND a."citizenEmailSnapshot" IS NULL AND a.notes IS NULL)`;

/**
 * @typedef {{ now: Date, policy: any, guestSchema: { guestBooking: boolean, guestReminderConsent: boolean }, cutoff: (key: string) => Date }} PurgeContext
 * @typedef {{ id: string, summaryKey: string, ecode: string | null, kind: 'delete' | 'anonymise' | 'redact' | 'report', table: string, durationKey: string,
 *   tables: string[], requiresGuest?: boolean, extraKeys?: string[], dependsOn?: string[], sharedController?: string, count: (db: any, ctx: PurgeContext) => Promise<number>,
 *   run?: (db: any, ctx: PurgeContext) => Promise<number | { count: number, extra?: Record<string, number>, afterCommit?: () => Promise<string | null> }> }} PurgeStep
 */

// 13. Anonymise ProAppointments — the set every anonymising appointment step applies (13 / 13a / 13c / 13d / 13e builds below).
/** @param {PurgeContext} ctx */
export function anonymisationSet(ctx) {
    return {
        beneficiaryName: ANON,
        beneficiaryPhone: null,
        citizenEmailSnapshot: null,
        notes: null,
        citizenUserId: null,   // R44 / E2: the link to the account goes too (otherwise the appointment stays attached to the person: pseudonymisation only)
        // R44 / E4: a request still `requested` after its start is written as the expired request it is
        status: sql`CASE WHEN ${ProAppointment.status} = 'requested' AND ${ProAppointment.startAt} < ${ctx.now} THEN 'expired' ELSE ${ProAppointment.status} END`,
        ...(ctx.guestSchema.guestBooking ? {
            guestEmail: null,
            guestEmailHash: null,
            guestPhone: null,
            guestCodeHash: null,
            guestManageTokenHash: null,
        } : {}),
        ...(ctx.guestSchema.guestReminderConsent ? {
            guestReminderConsentAt: null,   // R39: the optional J-1 reminder consent goes with the rest of the booking's guest data
        } : {}),
    };
}

/** @returns {PurgeStep[]} */
function appointmentSteps() {
    /** @param {(ctx: PurgeContext) => any} where */
    const anonymise = (where) => ({
        count: (db, ctx) => countWhere(db, ProAppointment, where(ctx)),
        run: async (db, ctx) => affected(await db.update(ProAppointment).set(anonymisationSet(ctx)).where(where(ctx))),
    });
    return [
        // 13e. R44 / E5 — the optional message of a citizen booking: 30 days after the appointment (or its earlier cancellation). The safe discriminant is the
        //      account link (citizenUserId IS NOT NULL): `notes` also holds the notes of an appointment a professional created (Q-BOOK-2), never touched here.
        { id: 'appointmentMessagesErased', summaryKey: 'appointment_messages_erased', ecode: 'E5', kind: 'anonymise', table: 'ProAppointment', durationKey: 'APPOINTMENT_MESSAGE_DAYS',
            tables: ['ProAppointment', 'LegalHold', 'DSRRequest'],
            count: (db, ctx) => countWhere(db, ProAppointment, messageWhere(ctx)),
            run: async (db, ctx) => affected(await db.update(ProAppointment).set({ notes: null }).where(messageWhere(ctx))) },
        // 13a. R44 / E3 + E4 — unconfirmed requests (refused, expired, or still `requested` after their start): 3 months after the slot
        { id: 'appointmentsUnconfirmedAnonymised', summaryKey: 'unconfirmed_appointments_anonymised', ecode: 'E3', kind: 'anonymise', table: 'ProAppointment', durationKey: 'APPOINTMENT_UNCONFIRMED_DAYS',
            tables: ['ProAppointment', 'LegalHold', 'DSRRequest'],
            ...anonymise((ctx) => and(citizenSide(ctx), unconfirmedSql(ctx.now), lt(ProAppointment.startAt, ctx.cutoff('APPOINTMENT_UNCONFIRMED_DAYS')), notAnonymised(ctx), appointmentSafe())) },
        // 13c. R44 / E3 — cancelled bookings: 3 months after the cancellation
        { id: 'appointmentsCancelledAnonymised', summaryKey: 'cancelled_appointments_anonymised', ecode: 'E3', kind: 'anonymise', table: 'ProAppointment', durationKey: 'APPOINTMENT_CANCELLED_DAYS',
            tables: ['ProAppointment', 'LegalHold', 'DSRRequest'],
            ...anonymise((ctx) => and(citizenSide(ctx), eq(ProAppointment.status, 'cancelled'),
                sql`COALESCE(${ProAppointment.cancelledAt}, ${ProAppointment.startAt}) < ${ctx.cutoff('APPOINTMENT_CANCELLED_DAYS')}`, notAnonymised(ctx), appointmentSafe())) },
        // 13. R44 / E1 + E2 — confirmed, booked, attended or missed bookings (and any other status): 2 years after the appointment DATE (was: after createdAt)
        { id: 'anonymisedAppointmentsCount', summaryKey: 'appointments_anonymised', ecode: 'E1', kind: 'anonymise', table: 'ProAppointment', durationKey: 'APPOINTMENT_CONFIRMED_DAYS',
            tables: ['ProAppointment', 'LegalHold', 'DSRRequest'],
            ...anonymise((ctx) => and(citizenSide(ctx), otherStatusSql(), lt(ProAppointment.startAt, ctx.cutoff('APPOINTMENT_CONFIRMED_DAYS')), notAnonymised(ctx), appointmentSafe())) },
        // 13d. R44 — an appointment a STRUCTURE recorded without a platform account (citizenUserId NULL, no guest): it is the structure's record; same 2 years
        //      after its date, but a separate step so the controller and the structure can approve (or refuse) it on its own (shared-controller flag)
        { id: 'appointmentsStructureRecordAnonymised', summaryKey: 'structure_appointments_anonymised', ecode: 'E1', kind: 'anonymise', table: 'ProAppointment', durationKey: 'APPOINTMENT_CONFIRMED_DAYS',
            tables: ['ProAppointment', 'LegalHold', 'DSRRequest'], sharedController: 'appointment recorded by the structure (no platform account)',
            ...anonymise((ctx) => and(sql`NOT ${citizenSide(ctx)}`, lt(ProAppointment.startAt, ctx.cutoff('APPOINTMENT_CONFIRMED_DAYS')), notAnonymised(ctx), appointmentSafe())) },
    ];
}

/** @param {PurgeContext} ctx */
function messageWhere(ctx) {
    return and(isNotNull(ProAppointment.notes), isNotNull(ProAppointment.citizenUserId), sql`${messageAnchor} < ${ctx.cutoff('APPOINTMENT_MESSAGE_DAYS')}`, appointmentSafe());
}

/** @param {any} table @param {(ctx: PurgeContext) => any} where */
/** 6c: never confirmed, older than the cutoff, not held, not restricted, no open request @param {Date} before */
export const unverifiedAccountsWhere = (before) => and(isNull(CitizenUser.emailVerifiedAt), lt(CitizenUser.createdAt, before),
    sql`NOT ${heldSql(CitizenUser.id)}`, sql`NOT ${personProtectedSql(CitizenUser.id)}`);

/**
 * G14 — a Mon Parcours step the person CLOSED (one of the closed states, abandoned / outcome unknown included: they are stored as CLOSED) more than
 * PARCOURS_CLOSED_STEP_DAYS ago. The closing date is the latest change of state recorded in its history (ParcoursEvent STATUS), else the row's updatedAt.
 * Its history (ParcoursEvent) and reminder ledger (ParcoursReminder) go with it (ON DELETE CASCADE). The person sees an in-app notice 30 days before
 * (api/_services/citizen-inbox.js PARCOURS_CLOSED_STEP_EXPIRING) and can export at any time. A legal hold on the step or the person, a restriction or an
 * open access request keep it. The duration is a PROPOSAL « à approuver » (retention-policy.js pendingApproval): the step cannot execute until a reviewed
 * commit removes that mark AND the step gets its own approval record. @param {Date} before
 */
export const PARCOURS_CLOSED_STATES = Object.freeze(['DECISION_POSITIVE', 'DECISION_NEGATIVE', 'CLOSED']);
export const parcoursClosedAtSql = sql`COALESCE((SELECT max(e."createdAt") FROM "ParcoursEvent" e WHERE e."itemId" = ${ParcoursItem.id} AND e.kind = 'STATUS'), ${ParcoursItem.updatedAt})`;
export const parcoursClosedStepsWhere = (before) => and(inArray(ParcoursItem.status, [...PARCOURS_CLOSED_STATES]), sql`${parcoursClosedAtSql} < ${before}`,
    sql`NOT ${heldSql(ParcoursItem.id, ParcoursItem.userId)}`, sql`NOT ${personProtectedSql(ParcoursItem.userId)}`);

/**
 * G14-R3 — trusted persons (C23) and guardian links (C05). Durations DECIDED by the owner on 24/11/2026 (retention-policy.js R3_DECISION): decided is not
 * approved — each step executes only once it gets its own approval record (dry run read, backup verified) and is listed. A legal hold on the row or on either person, a processing
 * restriction or an open access request of either person keeps the row.
 *   delegationInvitationsExpiredDeleted  an invitation never answered (INVITED), DELEGATION_INVITATION_EXPIRED_DAYS after inviteExpiresAt — it holds the
 *                                        invited person's e-mail address, who never joined
 *   delegationsEndedDeleted              a delegation ended (REVOKED, DECLINED) or expired (live state, expiresAt passed), DELEGATION_ENDED_DAYS after
 *                                        COALESCE(endedAt, expiresAt); its view log (DelegationAccessEvent) goes with it (ON DELETE CASCADE)
 *   guardianLinksRevokedDeleted          a REVOKED minor ↔ guardian link, GUARDIAN_LINK_REVOKED_DAYS after its last change (updatedAt)
 * @param {Date} before
 */
export const delegationInvitationsExpiredWhere = (before) => and(eq(CitizenDelegation.status, 'INVITED'), isNotNull(CitizenDelegation.inviteExpiresAt),
    lt(CitizenDelegation.inviteExpiresAt, before), sql`NOT ${heldSql(CitizenDelegation.id, CitizenDelegation.principalUserId)}`, sql`NOT ${personProtectedSql(CitizenDelegation.principalUserId)}`);
/** @param {Date} before */
export const delegationsEndedWhere = (before) => and(or(
        and(inArray(CitizenDelegation.status, ['REVOKED', 'DECLINED']), sql`COALESCE(${CitizenDelegation.endedAt}, ${CitizenDelegation.expiresAt}) < ${before}`),
        and(inArray(CitizenDelegation.status, ['ACTIVE', 'PROOF_REQUIRED']), lt(CitizenDelegation.expiresAt, before))),
    sql`NOT ${heldSql(CitizenDelegation.id, CitizenDelegation.principalUserId, sql`COALESCE(${CitizenDelegation.delegateUserId}, '')`)}`,
    sql`NOT ${personProtectedSql(CitizenDelegation.principalUserId)}`,
    sql`(${CitizenDelegation.delegateUserId} IS NULL OR NOT ${personProtectedSql(CitizenDelegation.delegateUserId)})`);
/** @param {Date} before */
export const guardianLinksRevokedWhere = (before) => and(eq(GuardianRelationship.status, 'REVOKED'), lt(GuardianRelationship.updatedAt, before),
    sql`NOT ${heldSql(GuardianRelationship.id, GuardianRelationship.minorId, GuardianRelationship.guardianId)}`,
    sql`NOT ${personProtectedSql(GuardianRelationship.minorId)}`, sql`NOT ${personProtectedSql(GuardianRelationship.guardianId)}`);

/**
 * G14-R3G — the representative of a protected adult (C23 family). Durations DECIDED 24/11/2026 (each step still needs its own approval). A legal hold on the row or on either person, a
 * processing restriction or an open access request of either person keeps the row. The table comes with migration 0064 (journal idx 64): on a database
 * without it, these steps count and delete nothing.
 *   legalProtectionStaleDeclarationsDeleted  DECLARED (never verified), LEGAL_PROTECTION_DECLARED_STALE_DAYS after createdAt
 *   legalProtectionRejectedDeleted           REJECTED, LEGAL_PROTECTION_REJECTED_DAYS after endedAt
 *   legalProtectionEndedDeleted              ENDED, or VERIFIED / SUSPENDED past validUntil, LEGAL_PROTECTION_ENDED_DAYS after COALESCE(endedAt, validUntil)
 * @param {Date} before
 */
const LPM = LegalProtectionMandate;
const lpKeep = () => and(sql`NOT ${heldSql(LPM.id, LPM.protectedUserId, LPM.representativeUserId)}`, sql`NOT ${personProtectedSql(LPM.protectedUserId)}`, sql`NOT ${personProtectedSql(LPM.representativeUserId)}`);
/** @param {Date} before */
export const legalProtectionStaleWhere = (before) => and(eq(LPM.status, 'DECLARED'), lt(LPM.createdAt, before), lpKeep());
/** @param {Date} before */
export const legalProtectionRejectedWhere = (before) => and(eq(LPM.status, 'REJECTED'), lt(LPM.endedAt, before), lpKeep());
/** @param {Date} before */
export const legalProtectionEndedWhere = (before) => and(or(
        and(eq(LPM.status, 'ENDED'), lt(LPM.endedAt, before)),
        and(inArray(LPM.status, ['VERIFIED', 'SUSPENDED']), sql`${LPM.validUntil}::timestamp < ${before}`)), lpKeep());
const lpDeleteStep = (where) => ({
    count: async (db, ctx) => ((await legalProtectionInstalled(db)) ? countWhere(db, LPM, where(ctx)) : 0),
    run: async (db, ctx) => ((await legalProtectionInstalled(db)) ? affected(await db.delete(LPM).where(where(ctx))) : 0),
});

/**
 * G14-R3 follow-up — communications forms, institution accounts, partner conventions. Durations DECIDED by the owner on 24/11/2026 (retention-policy.js
 * R3_DECISION): the two delete steps execute only once each gets its own approval record (dry run read, backup verified); the two others only count (report).
 *   contentReportsClosedDeleted         a ContentReport FIXED or REJECTED, CONTENT_REPORT_CLOSED_DAYS after its last change
 *   partnershipRequestsClosedDeleted    a PartnershipRequest no longer « pending », PARTNERSHIP_REQUEST_CLOSED_DAYS after its last change
 *   suspendedInstitutionAccountsReport  REPORT: an InstitutionAccount SUSPENDED whose last sign-in (else creation) is older than INSTITUTION_ACCOUNT_SUSPENDED_DAYS
 *   endedPartnerAgreementsReport        REPORT: a PartnerAgreement ENDED more than PARTNER_AGREEMENT_ENDED_DAYS ago
 * @param {Date} before
 */
// R8 (audit 26/11/2026): like every other delete step, a report or the reported content under an ACTIVE LegalHold is kept
export const contentReportsClosedWhere = (before) => and(inArray(ContentReport.status, ['FIXED', 'REJECTED']), lt(ContentReport.updatedAt, before), sql`NOT ${heldSql(ContentReport.id, ContentReport.contentId)}`);
/** @param {Date} before */
export const partnershipRequestsClosedWhere = (before) => and(ne(PartnershipRequest.status, 'pending'), lt(PartnershipRequest.updatedAt, before), sql`NOT ${heldSql(PartnershipRequest.id)}`);
/** @param {Date} before */
export const suspendedInstitutionAccountsWhere = (before) => and(eq(InstitutionAccount.status, 'SUSPENDED'), sql`COALESCE(${InstitutionAccount.lastLogin}, ${InstitutionAccount.createdAt}) < ${before}`);
/** @param {Date} before */
export const endedPartnerAgreementsWhere = (before) => and(eq(PartnerAgreement.status, 'ENDED'), isNotNull(PartnerAgreement.endedAt), lt(PartnerAgreement.endedAt, before));

/** CR-01 B5a: a closed waiting-list entry past WAITLIST_ENTRY_ENDED_DAYS, not held, its person not protected (alias w) @param {PurgeContext} ctx */
const waitlistEndedSql = (ctx) => sql`w.status IN ('ACCEPTED', 'DECLINED', 'EXPIRED', 'CANCELLED') AND w."closedAt" IS NOT NULL
    AND w."closedAt" < ${ctx.cutoff('WAITLIST_ENTRY_ENDED_DAYS')} AND NOT ${heldSql(sql`w.id`, sql`w."citizenUserId"`)} AND NOT ${personProtectedSql(sql`w."citizenUserId"`)}`;
/** P8-SEL: an ACTIVE independent selection unused for ORIENTATION_BASKET_ACTIVE_DAYS, not held (selection, organisation, author) (alias ob) @param {PurgeContext} ctx */
const basketInactiveSql = (ctx) => sql`ob.status = 'ACTIVE' AND ob."caseId" IS NULL AND ob."lastUsedAt" IS NOT NULL AND ob."lastUsedAt" < ${ctx.cutoff('ORIENTATION_BASKET_ACTIVE_DAYS')}
    AND NOT ${heldSql(sql`ob.id`, sql`ob."structureId"`, sql`ob."ownerProUserId"`)}`;
/** P8-SEL: an ARCHIVED independent selection archived for ORIENTATION_BASKET_ARCHIVED_DAYS, not held (alias ob) @param {PurgeContext} ctx */
const basketArchivedSql = (ctx) => sql`ob.status = 'ARCHIVED' AND ob."caseId" IS NULL AND ob."archivedAt" IS NOT NULL AND ob."archivedAt" < ${ctx.cutoff('ORIENTATION_BASKET_ARCHIVED_DAYS')}
    AND NOT ${heldSql(sql`ob.id`, sql`ob."structureId"`, sql`ob."ownerProUserId"`)}`;
/**
 * P8-SEL: a selection LINKED to a case whose last contact with the accompanied person is older than ORIENTATION_BASKET_LINKED_DAYS (two years, the default
 * policy of the owner decision). Last contact = the latest contact that actually took place (ProCaseContact HELD), else the case's closing, else its opening —
 * never ProCase.updatedAt (bumped by any internal edit). Not held: the selection, its organisation, its author or the case. Only the selection is deleted;
 * the case is untouched. (alias ob)
 * @param {PurgeContext} ctx
 */
/**
 * R12 SEL2 — the linked-selection cutoff of ONE structure: its declared, documented duration (Structure.settings_json[LINKED_RETENTION_KEY].days, recorded
 * with its Sélections legal basis, api/_services/legal-basis.js) clamped to [LINKED_RETENTION_MIN_DAYS, the policy default], else the policy default
 * ORIENTATION_BASKET_LINKED_DAYS (730). Never longer than the default: a malformed or larger stored value cannot extend it.
 * @param {PurgeContext} ctx
 */
const linkedCutoffSql = (ctx) => {
  const cutoff = ctx.cutoff('ORIENTATION_BASKET_LINKED_DAYS');
  const max = Math.round((ctx.now.getTime() - cutoff.getTime()) / 86_400_000);
  const path = sql.raw(`st.settings_json -> '${LINKED_RETENTION_KEY}'`);
  const declared = sql`(SELECT CASE WHEN jsonb_typeof(${path} -> 'days') = 'number' THEN round((${path} ->> 'days')::numeric)::int END FROM "Structure" st WHERE st.id = ob."structureId")`;
  return sql`(${cutoff}::timestamp + make_interval(days => ${max}::int - LEAST(${max}::int, GREATEST(${LINKED_RETENTION_MIN_DAYS}::int, COALESCE(${declared}, ${max}::int)))))`;
};
const basketLinkedSql = (ctx) => sql`ob."caseId" IS NOT NULL AND EXISTS (SELECT 1 FROM "ProCase" pc WHERE pc.id = ob."caseId"
    AND GREATEST((SELECT max(cc."occurredAt") FROM "ProCaseContact" cc WHERE cc."caseId" = pc.id AND cc.attendance = 'HELD'), pc."closedAt", pc."openedAt") < ${linkedCutoffSql(ctx)})
    AND NOT ${heldSql(sql`ob.id`, sql`ob."structureId"`, sql`ob."ownerProUserId"`, sql`ob."caseId"`)}`;
/** R11-2-M: an ABS export frozen more than PILOTAGE_ABS_SNAPSHOT_DAYS ago, not held (alias ps) @param {PurgeContext} ctx */
const absSnapshotSql = (ctx) => sql`ps."frozenAt" < ${ctx.cutoff('PILOTAGE_ABS_SNAPSHOT_DAYS')} AND NOT ${heldSql(sql`ps.id`, sql`ps."structureId"`)}`;
/**
 * CR-01 B5b: a row (alias) whose appointment is anonymised — no personal data left on it (the negation of notAnonymised) — and not held (appointment, person,
 * organisation). The appointment is read through a sub-select on "ProAppointment" (the drizzle column references of notAnonymised name that table).
 * @param {PurgeContext} ctx @param {any} alias
 */
const allocationParentGoneSql = (ctx, alias) => sql`EXISTS (SELECT 1 FROM "ProAppointment" WHERE ${ProAppointment.id} = ${alias}."appointmentId"
    AND ${ProAppointment.structureId} = ${alias}."structureId" AND NOT ${notAnonymised(ctx)} AND ${appointmentSafe()})`;

const isoDayParis = (/** @type {Date} */ d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
/**
 * CR-01 B5e-1: the first Paris day still KEPT by the reception counters — today (Paris) minus RECEPTION_COUNTER_DAYS calendar days. A counter day strictly before it
 * is dropped: the same rule as the write path (reception.js bumpCounts: daysBetween(day, today) > RETENTION_DAYS). Calendar days, so a DST change never moves it.
 * @param {PurgeContext} ctx @returns {string}
 */
export function receptionCutoffDay(ctx) {
    const days = Math.round((ctx.now.getTime() - ctx.cutoff('RECEPTION_COUNTER_DAYS').getTime()) / 86_400_000);
    return new Date(Date.parse(`${isoDayParis(ctx.now)}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
}
/**
 * CR-01 B5e-1: per structure, the number of counter DAYS older than the retention (Structure.settings_json.receptionCounts, keys « YYYY-MM-DD »); a structure
 * under an active legal hold keeps its counters. Anonymous aggregates (no person): no restriction / access-request safeguard applies. Alias s; columns id, n.
 * @param {PurgeContext} ctx
 */
const receptionOldDaysSql = (ctx) => sql`SELECT s.id, count(*)::int AS n FROM "Structure" s
    CROSS JOIN LATERAL jsonb_object_keys(CASE WHEN jsonb_typeof(s.settings_json->'receptionCounts') = 'object' THEN s.settings_json->'receptionCounts' ELSE '{}'::jsonb END) AS k(day)
    WHERE k.day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND k.day < ${receptionCutoffDay(ctx)} AND NOT ${heldSql(sql`s.id`)} GROUP BY s.id`;

/** the safeguards handed to services that build their own SQL */
const purgeSql = { heldSql: (...ids) => heldSql(...ids), personProtectedSql: (s) => personProtectedSql(s) };

const deleteStep = (table, where) => ({
    count: (db, ctx) => countWhere(db, table, where(ctx)),
    run: async (db, ctx) => affected(await db.delete(table).where(where(ctx))),
});

// The steps, in dependency order (an appointment is anonymised before its notices and its conversation go; consents of an erased person go before the
// erasure request that proves the erasure).
/** @type {PurgeStep[]} */
export const PURGE_STEPS = [
    // 1. Old Entity Versions (90 days) — R40 / G7: superseded versions only — the latest version of each record stays (rollback), none of a held record
    { id: 'deletedVersionsCount', summaryKey: 'versions_deleted', ecode: null, kind: 'delete', table: 'EntityVersion', durationKey: 'ENTITY_VERSION_DAYS', tables: ['EntityVersion', 'LegalHold'],
        count: (db, ctx) => countWhere(db, EntityVersion, supersededVersionsWhere(ctx.cutoff('ENTITY_VERSION_DAYS'))),
        run: (db, ctx) => purgeSupersededVersions(db, ctx.cutoff('ENTITY_VERSION_DAYS')) },

    // 2. Old Update Logs (90 days — operational)
    { id: 'deletedLogsCount', summaryKey: 'update_logs_deleted', ecode: null, kind: 'delete', table: 'UpdateLog', durationKey: 'UPDATE_LOG_DAYS', tables: ['UpdateLog'],
        ...deleteStep(UpdateLog, (ctx) => lt(UpdateLog.ran_at, ctx.cutoff('UPDATE_LOG_DAYS'))) },

    // 3. AuditLog (365 days — CNIL recommendation 2021-122, not a legal obligation: R44 / E13). owner LAB audit: an emergency access (break-glass) still
    //    awaiting its review by another administrator is kept until reviewed — the « to review » list is computed from these rows
    { id: 'deletedAuditCount', summaryKey: 'audit_logs_deleted', ecode: 'E13', kind: 'delete', table: 'AuditLog', durationKey: 'AUDIT_LOG_DAYS', tables: ['AuditLog', 'LegalHold'],
        ...deleteStep(AuditLog, (ctx) => and(lt(AuditLog.timestamp, ctx.cutoff('AUDIT_LOG_DAYS')),
            sql`NOT (${AuditLog.action} = 'BREAK_GLASS_OPENED' AND NOT EXISTS (SELECT 1 FROM "AuditLog" r WHERE r.action = 'BREAK_GLASS_REVIEWED' AND r.entity_id = ${AuditLog.entity_id}))`,
            // D4 V2 (owner direction 08/11/2026): an ACTIVE e-mail suppression (HMAC of the address, never the address) is not deleted blindly at 12 months — it is
            // listed for review (step mailSuppressionsReview); once lifted by an administrator it follows the ordinary 12 months
            sql`NOT ${activeSuppressionSql(AuditLog)}`,
            sql`NOT ${heldSql(AuditLog.entity_id, AuditLog.actor_id, AuditLog.target)}`)) },   // R40 / G7: the trail of a held record is evidence

    // 4. Old Conversation Logs (90 days — the assistant, closed)
    { id: 'deletedConversationsCount', summaryKey: 'conversation_logs_deleted', ecode: null, kind: 'delete', table: 'ConversationLog', durationKey: 'CONVERSATION_LOG_DAYS', tables: ['ConversationLog'],
        ...deleteStep(ConversationLog, (ctx) => lt(ConversationLog.createdAt, ctx.cutoff('CONVERSATION_LOG_DAYS'))) },

    // 5. Old/Expired Shared Diagnostics (expired OR > 90 days). R44 / E11: a copy followed by an organization (ProCase / Referral, which CASCADE) is NOT
    //    deleted here — deleting it erased the organization's follow-up; step 5b redacts its content instead (separate approval)
    { id: 'deletedDiagnosticsCount', summaryKey: 'diagnostics_deleted', ecode: 'E11', kind: 'delete', table: 'SharedDiagnostic', durationKey: 'SHARED_DIAGNOSTIC_MAX_DAYS',
        tables: ['SharedDiagnostic', 'LegalHold', 'ProCase', 'Referral', 'SharedDossierThread', 'DSRRequest'],
        count: (db, ctx) => countWhere(db, SharedDiagnostic, sharedDiagnosticWhere(ctx, false)),
        run: async (db, ctx) => {
            const diagRes = await db.delete(SharedDiagnostic).where(sharedDiagnosticWhere(ctx, false))
                .returning({ id: SharedDiagnostic.id, results: SharedDiagnostic.results });
            const keys = (Array.isArray(diagRes) ? diagRes : []).flatMap((row) => storageKeysOf(row?.results));
            // DTA S8: the encrypted documents of a purged dossier are deleted from object storage too, after the commit (best effort; failures logged by key)
            return { count: affected(diagRes), afterCommit: async () => ((await purgeDossierFiles(keys)).failed.length > 0 ? 'dossierFilesPurge' : null) };
        } },

    // 5b. R44 / E11 — the same copies when an organization follows them: the row stays (the organization's ProCase / ProCaseNote / Referral keep their
    //     reference and are not cascaded), its content is emptied and its encrypted files deleted. Flagged: the follow-up itself is the structure's record.
    { id: 'diagnosticsRedactedWithFollowUp', summaryKey: 'diagnostics_redacted_with_follow_up', ecode: 'E11', kind: 'redact', table: 'SharedDiagnostic', durationKey: 'SHARED_DIAGNOSTIC_MAX_DAYS',
        tables: ['SharedDiagnostic', 'LegalHold', 'ProCase', 'Referral', 'SharedDossierThread', 'DSRRequest'], sharedController: 'ProCase / ProCaseNote / Referral / SharedDossierThread are kept (structure records)',
        count: (db, ctx) => countWhere(db, SharedDiagnostic, sharedDiagnosticWhere(ctx, true)),
        run: async (db, ctx) => {
            const rows = await db.select({ id: SharedDiagnostic.id, results: SharedDiagnostic.results }).from(SharedDiagnostic).where(sharedDiagnosticWhere(ctx, true)).for('update');
            if (rows.length === 0) return 0;
            await db.update(SharedDiagnostic).set({ situation: {}, results: { _redacted: 'r44-e11', redactedAt: ctx.now.toISOString() } })
                .where(inArray(SharedDiagnostic.id, rows.map((r) => r.id)));
            const keys = rows.flatMap((row) => storageKeysOf(row?.results));
            return { count: rows.length, afterCommit: async () => ((await purgeDossierFiles(keys)).failed.length > 0 ? 'dossierFilesPurge' : null) };
        } },

    // 6. Expired Auth Tokens
    { id: 'deletedTokensCount', summaryKey: 'tokens_deleted', ecode: null, kind: 'delete', table: 'AuthToken', durationKey: null, tables: ['AuthToken'],
        ...deleteStep(AuthToken, (ctx) => lt(AuthToken.expiresAt, ctx.now)) },

    // 6b. launch-readiness item 66: expired e-mail change requests (an encrypted pending address, single-use link)
    { id: 'deletedEmailChangeCount', summaryKey: 'email_change_requests_deleted', ecode: null, kind: 'delete', table: 'EmailChangeRequest', durationKey: null, tables: ['EmailChangeRequest'],
        ...deleteStep(EmailChangeRequest, (ctx) => lt(EmailChangeRequest.expiresAt, ctx.now)) },

    // 6c. V2 (security review D6) — accounts whose address was NEVER confirmed, 7 days after creation: anyone can type any address at sign-up, so such a row
    //     may be a third party's address; no contract was formed (the account never opened). Their sign-up ledger rows (adult statement, terms acceptance)
    //     go in the same transaction — the 12-month CGU evidence applies to accounts that existed. Legal hold, restriction or an open request keep them.
    { id: 'unverifiedAccountsDeleted', summaryKey: 'unverified_accounts_deleted', ecode: 'D4-V2', kind: 'delete', table: 'CitizenUser', durationKey: 'UNVERIFIED_ACCOUNT_DAYS',
        tables: ['CitizenUser', 'ConsentLog', 'DSRRequest', 'LegalHold'],
        count: (db, ctx) => countWhere(db, CitizenUser, unverifiedAccountsWhere(ctx.cutoff('UNVERIFIED_ACCOUNT_DAYS'))),
        // Legal v6 / owner decision C6: the verification e-mail made the provider save each of these addresses as a « contact ». It is deleted there FIRST,
        // outside the transaction and while the address is still in the account row (api/_services/mail-contact-erasure.js). The 8-day promise of the notice
        // does not wait for Mailjet: the accounts are deleted whatever it answers, and a failure is recorded address-free, « intervention humaine requise »
        // (api/_services/mail-contact-failures.js) and names the step mailContactErasure. Deleting the contact of an account confirmed in the meantime is
        // harmless: the provider records the address again at the next e-mail.
        before: async (db, ctx) => {
            const found = await db.select({ email: CitizenUser.email }).from(CitizenUser).where(unverifiedAccountsWhere(ctx.cutoff('UNVERIFIED_ACCOUNT_DAYS')));
            /** @type {{ step: string, status: number | null }[]} */ const failures = [];
            await mailContactEraser.eraseMany(found.map((/** @type {{ email: string }} */ r) => r.email), { reason: 'unverified_account_purge',
                onResult: (r) => { if (r.outcome === 'failed') failures.push({ step: r.step || 'internal', status: r.status ?? null }); } });
            return { failures, record: (/** @type {{ step: string, status: number | null }[]} */ f) => recordMailContactFailure(db, { reason: 'unverified_account_purge', step: f[0].step, status: f[0].status, count: f.length }) };
        },
        run: async (db, ctx, prep) => {
            const found = await db.select({ id: CitizenUser.id }).from(CitizenUser).where(unverifiedAccountsWhere(ctx.cutoff('UNVERIFIED_ACCOUNT_DAYS')));
            const ids = found.map((/** @type {{ id: string }} */ r) => r.id);
            if (!ids.length && !prep?.failures?.length) return 0;
            if (ids.length) await db.delete(ConsentLog).where(and(eq(ConsentLog.subject_type, 'CITIZEN_USER'), inArray(ConsentLog.subject_id, ids)));
            const gone = ids.length ? await db.delete(CitizenUser).where(and(inArray(CitizenUser.id, ids), isNull(CitizenUser.emailVerifiedAt))).returning({ id: CitizenUser.id }) : [];
            const failures = prep?.failures || [];
            return { count: gone.length, extra: failures.length ? { mail_contact_failures: failures.length } : {},
                afterCommit: async () => (failures.length === 0 ? null : (await prep.record(failures)) ? 'mailContactErasure' : 'mailContactErasureUnrecorded') };
        } },

    // 7. Old AI Metrics (90 days — non-personal, storage hygiene)
    { id: 'deletedAiMetricsCount', summaryKey: 'ai_metrics_deleted', ecode: null, kind: 'delete', table: 'AiMetric', durationKey: 'AI_METRIC_DAYS', tables: ['AiMetric'],
        ...deleteStep(AiMetric, (ctx) => lt(AiMetric.createdAt, ctx.cutoff('AI_METRIC_DAYS'))) },

    // 8. Consent Logs (1095 days / 3 years — proof, proposal). PKG-11 / C22: only SUPERSEDED rows — the latest decision of a subject for a purpose stays
    { id: 'deletedConsentLogsCount', summaryKey: 'consent_logs_deleted', ecode: 'E10', kind: 'delete', table: 'ConsentLog', durationKey: 'CONSENT_SUPERSEDED_DAYS', tables: ['ConsentLog', 'LegalHold'],
        count: (db, ctx) => countWhere(db, ConsentLog, supersededConsentsWhere(ctx.cutoff('CONSENT_SUPERSEDED_DAYS'))),
        run: (db, ctx) => purgeSupersededConsents(db, ctx.cutoff('CONSENT_SUPERSEDED_DAYS')) },

    // 8b. R44 / E10 — every consent row (the latest decision included) of a person whose account was ERASED (DSR DELETE completed, account gone) 12 months ago
    { id: 'consentLogsAfterErasureDeleted', summaryKey: 'consent_logs_after_erasure_deleted', ecode: 'E10', kind: 'delete', table: 'ConsentLog', durationKey: 'CONSENT_AFTER_ERASURE_DAYS',
        tables: ['ConsentLog', 'DSRRequest', 'CitizenUser', 'LegalHold'],
        ...deleteStep(ConsentLog, (ctx) => and(
            sql`EXISTS (SELECT 1 FROM "DSRRequest" r WHERE r."requestType" = 'DELETE' AND r.status = 'COMPLETED' AND r."subjectId" = ${ConsentLog.subject_id}
                AND r."completedAt" < ${ctx.cutoff('CONSENT_AFTER_ERASURE_DAYS')})`,
            sql`NOT EXISTS (SELECT 1 FROM "CitizenUser" u WHERE u.id = ${ConsentLog.subject_id})`,
            sql`NOT ${heldSql(ConsentLog.subject_id)}`)) },

    // 8c. FA-D5 / F3 — the dossier-sharing decisions of a dossier that no longer exists (see sharedDossierConsentsGoneWhere): same duration as 8b, no new value
    { id: 'sharedDossierConsentsAfterDossierGone', summaryKey: 'shared_dossier_consents_after_dossier_gone', ecode: 'E10', kind: 'delete', table: 'ConsentLog',
        durationKey: 'CONSENT_AFTER_ERASURE_DAYS', tables: ['ConsentLog', 'SharedDiagnostic', 'LegalHold'],
        ...deleteStep(ConsentLog, (ctx) => sharedDossierConsentsGoneWhere(ctx.cutoff('CONSENT_AFTER_ERASURE_DAYS'))) },

    // 9. Expired User Consents
    { id: 'deletedUserConsentsCount', summaryKey: 'user_consents_deleted', ecode: null, kind: 'delete', table: 'UserConsent', durationKey: null, tables: ['UserConsent', 'LegalHold'],
        ...deleteStep(UserConsent, (ctx) => and(lt(UserConsent.expiresAt, ctx.now), sql`NOT ${heldSql(UserConsent.citizenId, UserConsent.structureId)}`)) },   // R40 / G7

    // 10. Expired Invitations (30-day grace after expiry)
    { id: 'deletedInvitationsCount', summaryKey: 'invitations_deleted', ecode: null, kind: 'delete', table: 'Invitation', durationKey: 'INVITATION_GRACE_DAYS', tables: ['Invitation', 'LegalHold'],
        ...deleteStep(Invitation, (ctx) => and(lt(Invitation.expires_at, ctx.cutoff('INVITATION_GRACE_DAYS')), sql`NOT ${heldSql(Invitation.structureId)}`)) },   // R40 / G7

    // 11. Expired ProOutlookTokens (30-day grace after expiry)
    { id: 'deletedOutlookTokensCount', summaryKey: 'outlook_tokens_deleted', ecode: null, kind: 'delete', table: 'ProOutlookToken', durationKey: 'OUTLOOK_TOKEN_GRACE_DAYS', tables: ['ProOutlookToken'],
        ...deleteStep(ProOutlookToken, (ctx) => lt(ProOutlookToken.expiresAt, ctx.cutoff('OUTLOOK_TOKEN_GRACE_DAYS'))) },

    // 12. Old Pro Audit Logs (365 days — CNIL recommendation 2021-122, not a legal obligation: R44 / E13)
    { id: 'deletedProAuditCount', summaryKey: 'pro_audit_logs_deleted', ecode: 'E13', kind: 'delete', table: 'ProAuditLog', durationKey: 'PRO_AUDIT_LOG_DAYS', tables: ['ProAuditLog', 'LegalHold'],
        ...deleteStep(ProAuditLog, (ctx) => and(lt(ProAuditLog.createdAt, ctx.cutoff('PRO_AUDIT_LOG_DAYS')),
            sql`NOT ${heldSql(ProAuditLog.entityId, ProAuditLog.proUserId, ProAuditLog.structureId)}`)) },   // R40 / G7

    // 13 / 13a / 13c / 13d / 13e. ProAppointments — R44 replaces the single « 730 days after createdAt, any status, account link kept » rule (E1–E5) by status-specific
    //     steps counted from the appointment DATE. Real anonymisation (E2): name, phone, e-mail, message AND the link to the account (citizenUserId) go;
    //     structure, service, date and status stay for statistics. R38 / R39: an account-free booking's sealed e-mail / phone, hashes and reminder consent go too.
    //     The set below is the one every anonymising step applies (guest columns only where they exist: migration 0043; 0044 for the reminder consent).
    ...appointmentSteps(),

    // 13b. R38: an account-free hold never confirmed is not a booking — one day after its 20-minute expiry its identity is cleared (the row stays,
    // cancelled, so the structure's history keeps its reference). R40 / G10: before migration 0043 no account-free hold can exist (skipped_steps).
    // R44 / E12: kept while LAB databases carry 0043 / 0044; removed with those columns.
    { id: 'clearedGuestHoldsCount', summaryKey: 'guest_holds_cleared', ecode: 'E12', kind: 'anonymise', table: 'ProAppointment', durationKey: 'GUEST_HOLD_DAYS',
        tables: ['ProAppointment', 'LegalHold'], requiresGuest: true, extraKeys: ['guest_decoy_holds_deleted'],
        count: async (db, ctx) => (await countWhere(db, ProAppointment, guestDecoyWhere(ctx))) + (await countWhere(db, ProAppointment, guestHoldWhere(ctx))),
        run: async (db, ctx) => {
            // R41-B: a decoy hold (the « already booked » answer: no personal data, never confirmable) is deleted at the same moment a real hold is cleared —
            // after that, confirm answers both exactly like an id that never existed; nothing of it is kept (no history, no statistic)
            const decoys = affected(await db.delete(ProAppointment).where(guestDecoyWhere(ctx)));
            const holds = affected(await db.update(ProAppointment)
                .set({ status: 'cancelled', cancelledAt: ctx.now, cancelledBy: 'GUEST_HOLD_EXPIRED', beneficiaryName: ANON, beneficiaryPhone: null, notes: null,
                    guestEmail: null, guestEmailHash: null, guestPhone: null, guestCodeHash: null, guestManageTokenHash: null,
                    ...(ctx.guestSchema.guestReminderConsent ? { guestReminderConsentAt: null } : {}) })
                .where(guestHoldWhere(ctx)));
            return { count: holds, extra: { guest_decoy_holds_deleted: decoys } };
        } },

    // 14. R44 / E8 — the notice ledger of an anonymised appointment (kind, recipient role, channel, status: no address, no text) goes with it
    { id: 'appointmentNoticesDeleted', summaryKey: 'appointment_notices_deleted', ecode: 'E8', kind: 'delete', table: 'AppointmentNotice', durationKey: 'APPOINTMENT_UNCONFIRMED_DAYS',
        tables: ['AppointmentNotice', 'ProAppointment', 'LegalHold'], dependsOn: ['anonymisedAppointmentsCount', 'appointmentsUnconfirmedAnonymised', 'appointmentsCancelledAnonymised'],
        ...deleteStep(AppointmentNotice, () => and(appointmentAnonymisedSql(AppointmentNotice.appointmentId), sql`NOT ${heldSql(AppointmentNotice.appointmentId)}`)) },

    // 15. R44 / E9 — appointment conversations: 2 years after the last message, or as soon as the appointment is anonymised. Messages, attachments and
    //     notification logs cascade; the attachments' encrypted files are deleted after the commit (same path as the DSR erasure).
    { id: 'rdvConversationsDeleted', summaryKey: 'rdv_conversations_deleted', ecode: 'E9', kind: 'delete', table: 'RdvConversation', durationKey: 'RDV_CONVERSATION_DAYS',
        tables: ['RdvConversation', 'RdvMessageAttachment', 'ProAppointment', 'LegalHold', 'DSRRequest'], dependsOn: ['anonymisedAppointmentsCount', 'appointmentsUnconfirmedAnonymised', 'appointmentsCancelledAnonymised'],
        // R45 / ENG-LR-9: the conversation also holds the STRUCTURE's messages (senderType PRO), attachments and notification logs, all CASCADE: flagged, so
        // its execution needs the written basis agreed with the structure (approvedSteps[id].sharedControllerBasis), like the other structure-record steps
        sharedController: 'RdvConversationMessage (structure messages included), RdvMessageAttachment, RdvNotificationLog cascade',
        count: (db, ctx) => countWhere(db, RdvConversation, conversationWhere(ctx)),
        run: async (db, ctx) => {
            // the conversations are locked first: an attachment added meanwhile waits for this transaction and then fails its foreign key (no orphan file)
            const ids = (await db.select({ id: RdvConversation.id }).from(RdvConversation).where(conversationWhere(ctx)).for('update')).map((r) => r.id);
            if (ids.length === 0) return 0;
            const keys = (await db.select({ k: RdvMessageAttachment.storageKey }).from(RdvMessageAttachment).where(inArray(RdvMessageAttachment.conversationId, ids))).map((r) => r.k);
            const n = affected(await db.delete(RdvConversation).where(inArray(RdvConversation.id, ids)));
            return { count: n, afterCommit: async () => ((await purgeDossierFiles(keys)).failed.length > 0 ? 'rdvAttachmentFilesPurge' : null) };
        } },

    // 16. R44 / E8 — in-app professional notifications, 6 months
    { id: 'proNotificationsDeleted', summaryKey: 'pro_notifications_deleted', ecode: 'E8', kind: 'delete', table: 'ProNotification', durationKey: 'PRO_NOTIFICATION_DAYS', tables: ['ProNotification', 'LegalHold'],
        ...deleteStep(ProNotification, (ctx) => and(lt(ProNotification.createdAt, ctx.cutoff('PRO_NOTIFICATION_DAYS')), sql`NOT ${heldSql(ProNotification.userId, ProNotification.structureId)}`)) },

    // 17. R44 / E8 — a device subscription FAILING for 30 days (no success since its last failure); 404 / 410 are already deleted by web-push.js
    { id: 'pushSubscriptionsFailingDeleted', summaryKey: 'push_subscriptions_failing_deleted', ecode: 'E8', kind: 'delete', table: 'PushSubscription', durationKey: 'PUSH_FAILING_DAYS', tables: ['PushSubscription', 'LegalHold'],
        ...deleteStep(PushSubscription, (ctx) => and(eq(PushSubscription.status, 'FAILING'), isNotNull(PushSubscription.lastFailureAt), lt(PushSubscription.lastFailureAt, ctx.cutoff('PUSH_FAILING_DAYS')),
            or(isNull(PushSubscription.lastSuccessAt), sql`${PushSubscription.lastSuccessAt} < ${PushSubscription.lastFailureAt}`), sql`NOT ${heldSql(PushSubscription.userId)}`)) },

    // 18. R44 / E9b — a RELEASED legal hold, 12 months after its release (an ACTIVE one is never touched)
    { id: 'legalHoldsReleasedDeleted', summaryKey: 'legal_holds_released_deleted', ecode: 'E9b', kind: 'delete', table: 'LegalHold', durationKey: 'LEGAL_HOLD_RELEASED_DAYS', tables: ['LegalHold'],
        ...deleteStep(LegalHold, (ctx) => and(eq(LegalHold.status, 'RELEASED'), isNotNull(LegalHold.releasedAt), lt(LegalHold.releasedAt, ctx.cutoff('LEGAL_HOLD_RELEASED_DAYS')))) },

    // 18b. B11-A — a decided assisted-recovery case (approved, rejected, objected), 12 months after the decision (the privacy notice's « 12 mois après la
    //      décision »). Proposed duration (pendingApproval): dry-run count only until the owner decides it and approves the step. Kept under a legal hold
    //      on the case or the person, and while the person is protected (restriction, open access request); an open case is never touched.
    { id: 'ownershipRecoveryCasesDeleted', summaryKey: 'ownership_recovery_cases_deleted', ecode: 'B11', kind: 'delete', table: 'OwnershipRecoveryCase', durationKey: 'OWNERSHIP_RECOVERY_DECIDED_DAYS',
        tables: ['OwnershipRecoveryCase', 'LegalHold', 'DSRRequest'],
        ...deleteStep(OwnershipRecoveryCase, (ctx) => and(inArray(OwnershipRecoveryCase.status, ['APPROVED', 'REJECTED']), isNotNull(OwnershipRecoveryCase.decidedAt),
            lt(OwnershipRecoveryCase.decidedAt, ctx.cutoff('OWNERSHIP_RECOVERY_DECIDED_DAYS')),
            sql`NOT ${heldSql(OwnershipRecoveryCase.id, OwnershipRecoveryCase.citizenUserId)}`, sql`NOT ${personProtectedSql(OwnershipRecoveryCase.citizenUserId)}`)) },

    // 18c. CR-01 B5a (décision du responsable 01/12/2026) — a closed waiting-list entry (accepted, declined, expired, cancelled), 90 days after closedAt. An OPEN or
    //      OFFERED entry is live (an open one expires 60 days after creation, rdv-waitlist.js). Kept under a legal hold on the entry or the person and while the
    //      person is protected. Decided, not approved: dry run until its approvedSteps record.
    { id: 'waitlistEntriesEndedDeleted', summaryKey: 'waitlist_entries_ended_deleted', ecode: 'R11-D', kind: 'delete', table: 'ServiceWaitlistEntry', durationKey: 'WAITLIST_ENTRY_ENDED_DAYS',
        tables: ['ServiceWaitlistEntry', 'LegalHold', 'DSRRequest'],
        count: async (db, ctx) => Number(((await db.execute(sql`SELECT count(*)::int AS n FROM "ServiceWaitlistEntry" w WHERE ${waitlistEndedSql(ctx)}`))?.rows || [])[0]?.n ?? 0),
        run: async (db, ctx) => affected(await db.execute(sql`DELETE FROM "ServiceWaitlistEntry" w WHERE ${waitlistEndedSql(ctx)}`)) },

    // 18d. CR-01 B5b (décision du responsable 01/12/2026) — the allocation records and request actions of an appointment FOLLOW the appointment (E1 365 / E3 90
    //      days): deleted once the appointment is anonymised (steps 13–13d), never while it still carries personal data, never under a hold on the appointment,
    //      the person or the organisation. The append-only trigger refuses UPDATE only; this approved purge deletes. Decided, not approved: dry run until approved.
    { id: 'appointmentAllocationRecordsDeleted', summaryKey: 'appointment_allocation_records_deleted', ecode: 'R11-D', kind: 'delete', table: 'AppointmentAllocation',
        durationKey: 'APPOINTMENT_ALLOCATION_RECORD_DAYS', tables: ['AppointmentAllocation', 'AppointmentRequestAction', 'ProAppointment', 'LegalHold', 'DSRRequest'],
        dependsOn: ['anonymisedAppointmentsCount'],
        count: async (db, ctx) => Number(((await db.execute(sql`SELECT (SELECT count(*) FROM "AppointmentAllocation" l WHERE ${allocationParentGoneSql(ctx, sql`l`)})
            + (SELECT count(*) FROM "AppointmentRequestAction" l WHERE ${allocationParentGoneSql(ctx, sql`l`)}) AS n`))?.rows || [])[0]?.n ?? 0),
        run: async (db, ctx) => {
            const a = affected(await db.execute(sql`DELETE FROM "AppointmentRequestAction" l WHERE ${allocationParentGoneSql(ctx, sql`l`)}`));
            return a + affected(await db.execute(sql`DELETE FROM "AppointmentAllocation" l WHERE ${allocationParentGoneSql(ctx, sql`l`)}`));
        } },

    // 18e. CR-01 B5e-1 (décision du responsable 01/12/2026, « Cron ile uygulanır, sadece yazmada temizleme yeterli değil ») — the anonymous reception counters
    //      (pro.reception) keep 400 days: a counter day older than that is removed from Structure.settings_json.receptionCounts every day, not only when a
    //      counter of the same structure is written. Counts = counter days removed (no row, no person). Kept under a legal hold on the structure.
    //      Decided, not approved: dry run until its approvedSteps record.
    { id: 'receptionCountersPruned', summaryKey: 'reception_counter_days_pruned', ecode: 'C7', kind: 'redact', table: 'Structure', durationKey: 'RECEPTION_COUNTER_DAYS',
        tables: ['Structure', 'LegalHold'],
        count: async (db, ctx) => Number(((await db.execute(sql`SELECT COALESCE(sum(o.n), 0)::int AS n FROM (${receptionOldDaysSql(ctx)}) o`))?.rows || [])[0]?.n ?? 0),
        run: async (db, ctx) => {
            const cut = receptionCutoffDay(ctx);
            const res = await db.execute(sql`WITH o AS (${receptionOldDaysSql(ctx)}),
                u AS (UPDATE "Structure" s SET settings_json = jsonb_set(s.settings_json, '{receptionCounts}', (SELECT COALESCE(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
                    FROM jsonb_each(s.settings_json->'receptionCounts') e WHERE NOT (e.key ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND e.key < ${cut})))
                  FROM o WHERE s.id = o.id AND jsonb_typeof(s.settings_json->'receptionCounts') = 'object' RETURNING o.n)
                SELECT COALESCE(sum(n), 0)::int AS n FROM u`);
            return Number(res?.rows?.[0]?.n ?? 0);
        } },

    // 18f–18g. P8-SEL (décision du responsable 02/12/2026, D-2026-12-02-01) — an independent orientation selection (not linked to a case): 365 days after its
    //      last substantive use while ACTIVE, 90 days after its archiving once ARCHIVED. A linked selection follows its case (0071 ON DELETE CASCADE; access
    //      withdrawal shreds it). Kept under a legal hold on the selection, its organisation or its author. Decided, not approved: dry run until its
    //      approvedSteps record. On a database without 0071 the count fails (no lastUsedAt / archivedAt) and is reported in count_errors.
    { id: 'orientationBasketsInactiveDeleted', summaryKey: 'orientation_baskets_inactive_deleted', ecode: 'P8-SEL', kind: 'delete', table: 'ProOrientationBasket',
        durationKey: 'ORIENTATION_BASKET_ACTIVE_DAYS', tables: ['ProOrientationBasket', 'LegalHold'],
        count: async (db, ctx) => Number(((await db.execute(sql`SELECT count(*)::int AS n FROM "ProOrientationBasket" ob WHERE ${basketInactiveSql(ctx)}`))?.rows || [])[0]?.n ?? 0),
        run: async (db, ctx) => affected(await db.execute(sql`DELETE FROM "ProOrientationBasket" ob WHERE ${basketInactiveSql(ctx)}`)) },
    { id: 'orientationBasketsArchivedDeleted', summaryKey: 'orientation_baskets_archived_deleted', ecode: 'P8-SEL', kind: 'delete', table: 'ProOrientationBasket',
        durationKey: 'ORIENTATION_BASKET_ARCHIVED_DAYS', tables: ['ProOrientationBasket', 'LegalHold'],
        count: async (db, ctx) => Number(((await db.execute(sql`SELECT count(*)::int AS n FROM "ProOrientationBasket" ob WHERE ${basketArchivedSql(ctx)}`))?.rows || [])[0]?.n ?? 0),
        run: async (db, ctx) => affected(await db.execute(sql`DELETE FROM "ProOrientationBasket" ob WHERE ${basketArchivedSql(ctx)}`)) },
    // 18h. P8-SEL — a selection LINKED to a case, two years after the last contact with the accompanied person (default policy of the owner decision), or
    //      after the organisation's own shorter documented duration when it declared one (R12 SEL2, linkedCutoffSql: 30 to 730 days). Decided, not approved: dry run until its approvedSteps record. On a database
    //      without the casework tables (ProCaseContact) the count fails and is reported in count_errors.
    { id: 'orientationBasketsLinkedLastContactDeleted', summaryKey: 'orientation_baskets_linked_last_contact_deleted', ecode: 'P8-SEL', kind: 'delete', table: 'ProOrientationBasket',
        durationKey: 'ORIENTATION_BASKET_LINKED_DAYS', tables: ['ProOrientationBasket', 'ProCase', 'ProCaseContact', 'LegalHold'],
        count: async (db, ctx) => Number(((await db.execute(sql`SELECT count(*)::int AS n FROM "ProOrientationBasket" ob WHERE ${basketLinkedSql(ctx)}`))?.rows || [])[0]?.n ?? 0),
        run: async (db, ctx) => affected(await db.execute(sql`DELETE FROM "ProOrientationBasket" ob WHERE ${basketLinkedSql(ctx)}`)) },
    // 18i. R11-2-M (décision du responsable 02/12/2026, D-2026-12-02-01 § 1) — an ABS export frozen on its first delivery (anonymous published lines, no
    //      person key), three years after it was frozen. Kept under a legal hold on the structure or the snapshot. Decided, not approved: dry run until
    //      its approvedSteps record. On a database without 0071 the count fails and is reported in count_errors.
    { id: 'pilotageAbsSnapshotsDeleted', summaryKey: 'pilotage_abs_snapshots_deleted', ecode: 'R11-2-M', kind: 'delete', table: 'PilotageAbsSnapshot',
        durationKey: 'PILOTAGE_ABS_SNAPSHOT_DAYS', tables: ['PilotageAbsSnapshot', 'LegalHold'],
        count: async (db, ctx) => Number(((await db.execute(sql`SELECT count(*)::int AS n FROM "PilotageAbsSnapshot" ps WHERE ${absSnapshotSql(ctx)}`))?.rows || [])[0]?.n ?? 0),
        run: async (db, ctx) => affected(await db.execute(sql`DELETE FROM "PilotageAbsSnapshot" ps WHERE ${absSnapshotSql(ctx)}`)) },

    // 18m. A18 (décision du responsable 09/12/2026) — the first-party audience counters (anonymous page counts per UTC day, route template, language;
    //      drizzle/0073), 13 months after their day. No person, no hold to check. Decided, not approved: dry run until its approvedSteps record. On a
    //      database without 0073 the count fails (no table) and is reported in count_errors.
    { id: 'audienceCountersDeleted', summaryKey: 'audience_counters_deleted', ecode: 'A18', kind: 'delete', table: 'AudienceDailyCounter', durationKey: 'AUDIENCE_COUNTER_DAYS',
        tables: ['AudienceDailyCounter'],
        count: async (db, ctx) => Number(((await db.execute(sql`SELECT count(*)::int AS n FROM "AudienceDailyCounter" WHERE day < ${ctx.cutoff('AUDIENCE_COUNTER_DAYS').toISOString().slice(0, 10)}::date`))?.rows || [])[0]?.n ?? 0),
        run: async (db, ctx) => affected(await db.execute(sql`DELETE FROM "AudienceDailyCounter" WHERE day < ${ctx.cutoff('AUDIENCE_COUNTER_DAYS').toISOString().slice(0, 10)}::date`)) },

    // 18i–18l. R11 opening review — CR-01 C2 / C8 (décision du responsable 01/12/2026): ended memberships / functions (365 days), collective-session meta
    //      minimised (365 days) then removed (3 years). Shared-controller, decided, not approved: dry run until each approvedSteps record.
    ...r11OrgSteps({ heldSql: (...ids) => heldSql(...ids) }),

    // 19. R44 / E9b — a closed support request, 12 months after closure
    { id: 'supportRequestsDeleted', summaryKey: 'support_requests_deleted', ecode: 'E9b', kind: 'delete', table: 'SupportRequest', durationKey: 'SUPPORT_REQUEST_DAYS', tables: ['SupportRequest', 'LegalHold'],
        ...deleteStep(SupportRequest, (ctx) => and(isNotNull(SupportRequest.closedAt), lt(SupportRequest.closedAt, ctx.cutoff('SUPPORT_REQUEST_DAYS')), sql`NOT ${heldSql(SupportRequest.id)}`)) },

    // 20. R44 / E9b — a finished rights request, 3 years after completion (proof of the answer). An erasure request is kept while consent rows of the
    //     erased person remain (step 8b needs it as the proof of the erasure), and it is the list replayed after a restore (E15, docs/runbooks.md § 4)
    { id: 'dsrRequestsDeleted', summaryKey: 'dsr_requests_deleted', ecode: 'E9b', kind: 'delete', table: 'DSRRequest', durationKey: 'DSR_REQUEST_DAYS', tables: ['DSRRequest', 'ConsentLog', 'LegalHold'],
        dependsOn: ['consentLogsAfterErasureDeleted'],
        ...deleteStep(DSRRequest, (ctx) => and(isNotNull(DSRRequest.completedAt), lt(DSRRequest.completedAt, ctx.cutoff('DSR_REQUEST_DAYS')), ne(DSRRequest.status, 'ACTIVE'),
            sql`NOT (${DSRRequest.requestType} = 'DELETE' AND EXISTS (SELECT 1 FROM "ConsentLog" c WHERE c.subject_id = ${DSRRequest.subjectId}))`,
            sql`NOT ${heldSql(DSRRequest.id, DSRRequest.subjectId)}`)) },

    // 20b. G14 — Mon Parcours steps closed for PARCOURS_CLOSED_STEP_DAYS (PROPOSED « à approuver »: not executable while pendingApproval is set)
    { id: 'parcoursClosedStepsDeleted', summaryKey: 'parcours_closed_steps_deleted', ecode: 'G14', kind: 'delete', table: 'ParcoursItem', durationKey: 'PARCOURS_CLOSED_STEP_DAYS',
        tables: ['ParcoursItem', 'ParcoursEvent', 'LegalHold', 'DSRRequest'],
        ...deleteStep(ParcoursItem, (ctx) => parcoursClosedStepsWhere(ctx.cutoff('PARCOURS_CLOSED_STEP_DAYS'))) },

    // 20b'. R13 closure — C10 / C11 (owner PROPOSAL 10/12/2026, pendingApproval: dry-run counts only, never executable until the owner validates and
    //      approves the step). Favourites: removed after 12 months without a sign-in, only once an advance e-mail notice was accepted by the provider at
    //      least 30 days before (the notices are sent by the `before` hook of the EXECUTING step only — api/_services/favorites-retention.js); the report
    //      step counts the accounts that would be told. History: an entry 12 months after its own date. Hold, restriction or open request: kept.
    { id: 'favoritesInactivityNoticesDue', summaryKey: 'favorites_inactivity_notices_due', ecode: 'C10', kind: 'report', table: 'CitizenFavorite', durationKey: 'FAVORITE_NOTICE_LEAD_DAYS',
        tables: ['CitizenUser', 'CitizenFavorite', 'AuditLog', 'LegalHold', 'DSRRequest'],
        count: (db, ctx) => countNoticeDue(db, ctx, purgeSql) },
    { id: 'favoritesInactiveDeleted', summaryKey: 'favorites_inactive_deleted', ecode: 'C10', kind: 'delete', table: 'CitizenFavorite', durationKey: 'FAVORITE_INACTIVE_DAYS',
        tables: ['CitizenFavorite', 'CitizenUser', 'AuditLog', 'LegalHold', 'DSRRequest'],
        extraKeys: ['favorites_inactivity_notices_sent', 'favorites_inactivity_notices_failed'],
        before: async (db, ctx) => sendFavoritesNotices(db, ctx, purgeSql),
        count: (db, ctx) => countRemovable(db, ctx, purgeSql),
        run: async (db, ctx, notices) => ({ count: await deleteRemovable(db, ctx, purgeSql), extra: { favorites_inactivity_notices_sent: Number(notices?.accepted ?? 0), favorites_inactivity_notices_failed: Number(notices?.failed ?? 0) } }) },
    { id: 'historyEntriesExpiredDeleted', summaryKey: 'history_entries_expired_deleted', ecode: 'C11', kind: 'delete', table: 'CitizenHistoryEntry', durationKey: 'HISTORY_ENTRY_DAYS',
        tables: ['CitizenHistoryEntry', 'LegalHold', 'DSRRequest'],
        ...deleteStep(CitizenHistoryEntry, (ctx) => and(lt(CitizenHistoryEntry.createdAt, ctx.cutoff('HISTORY_ENTRY_DAYS')),
            sql`NOT ${heldSql(CitizenHistoryEntry.userId)}`, sql`NOT ${personProtectedSql(CitizenHistoryEntry.userId)}`)) },

    // 20c–20e. G14-R3 — trusted persons and guardian links (durations decided 24/11/2026; each step executes only once approved)
    { id: 'delegationInvitationsExpiredDeleted', summaryKey: 'delegation_invitations_expired_deleted', ecode: 'C23', kind: 'delete', table: 'CitizenDelegation',
        durationKey: 'DELEGATION_INVITATION_EXPIRED_DAYS', tables: ['CitizenDelegation', 'LegalHold', 'DSRRequest'],
        ...deleteStep(CitizenDelegation, (ctx) => delegationInvitationsExpiredWhere(ctx.cutoff('DELEGATION_INVITATION_EXPIRED_DAYS'))) },
    { id: 'delegationsEndedDeleted', summaryKey: 'delegations_ended_deleted', ecode: 'C23', kind: 'delete', table: 'CitizenDelegation', durationKey: 'DELEGATION_ENDED_DAYS',
        tables: ['CitizenDelegation', 'DelegationAccessEvent', 'LegalHold', 'DSRRequest'],
        ...deleteStep(CitizenDelegation, (ctx) => delegationsEndedWhere(ctx.cutoff('DELEGATION_ENDED_DAYS'))) },
    { id: 'guardianLinksRevokedDeleted', summaryKey: 'guardian_links_revoked_deleted', ecode: 'C05', kind: 'delete', table: 'GuardianRelationship', durationKey: 'GUARDIAN_LINK_REVOKED_DAYS',
        tables: ['GuardianRelationship', 'LegalHold', 'DSRRequest'],
        ...deleteStep(GuardianRelationship, (ctx) => guardianLinksRevokedWhere(ctx.cutoff('GUARDIAN_LINK_REVOKED_DAYS'))) },

    // 20f–20h. G14-R3G — representative of a protected adult (durations decided 24/11/2026; each step executes only once approved; table of migration 0064)
    { id: 'legalProtectionStaleDeclarationsDeleted', summaryKey: 'legal_protection_stale_declarations_deleted', ecode: 'C23', kind: 'delete', table: 'LegalProtectionMandate',
        durationKey: 'LEGAL_PROTECTION_DECLARED_STALE_DAYS', tables: ['LegalProtectionMandate', 'LegalHold', 'DSRRequest'],
        ...lpDeleteStep((ctx) => legalProtectionStaleWhere(ctx.cutoff('LEGAL_PROTECTION_DECLARED_STALE_DAYS'))) },
    { id: 'legalProtectionRejectedDeleted', summaryKey: 'legal_protection_rejected_deleted', ecode: 'C23', kind: 'delete', table: 'LegalProtectionMandate',
        durationKey: 'LEGAL_PROTECTION_REJECTED_DAYS', tables: ['LegalProtectionMandate', 'LegalHold', 'DSRRequest'],
        ...lpDeleteStep((ctx) => legalProtectionRejectedWhere(ctx.cutoff('LEGAL_PROTECTION_REJECTED_DAYS'))) },
    { id: 'legalProtectionEndedDeleted', summaryKey: 'legal_protection_ended_deleted', ecode: 'C23', kind: 'delete', table: 'LegalProtectionMandate',
        durationKey: 'LEGAL_PROTECTION_ENDED_DAYS', tables: ['LegalProtectionMandate', 'LegalHold', 'DSRRequest'],
        ...lpDeleteStep((ctx) => legalProtectionEndedWhere(ctx.cutoff('LEGAL_PROTECTION_ENDED_DAYS'))) },

    // 21. R44 / E7 — REPORT ONLY: accounts without citizen activity for 24 months (last sign-in; an account never signed into counts from its creation —
    //     D4 V2, 08/11/2026: it used to be left out). Deleting is a later, separate decision (D4 V2 procedure: notice first, erasure engine — never this job).
    { id: 'inactiveAccountsReport', summaryKey: 'inactive_accounts_eligible', ecode: 'E7', kind: 'report', table: 'CitizenUser', durationKey: 'INACTIVE_ACCOUNT_DAYS', tables: ['CitizenUser'],
        count: (db, ctx) => countWhere(db, CitizenUser, sql`COALESCE(${CitizenUser.lastSeenAt}, ${CitizenUser.createdAt}) < ${ctx.cutoff('INACTIVE_ACCOUNT_DAYS')}`) },

    // 21b. D4 V2 (owner direction 08/11/2026) — REPORT ONLY: active e-mail suppressions (HMAC) older than 12 months, to REVIEW: an administrator lifts the ones
    //      no longer justified (they then follow the ordinary 12 months) or records why a block stays (deliverability, provider requirement, an individual case)
    { id: 'mailSuppressionsReview', summaryKey: 'mail_suppressions_to_review', ecode: 'D4-V2', kind: 'report', table: 'AuditLog', durationKey: 'MAIL_SUPPRESSION_REVIEW_DAYS', tables: ['AuditLog'],
        count: (db, ctx) => countWhere(db, AuditLog, and(activeSuppressionSql(AuditLog), lt(AuditLog.timestamp, ctx.cutoff('MAIL_SUPPRESSION_REVIEW_DAYS')))) },

    // 22. R44 / E9b — REPORT ONLY: disabled professional accounts. 0042 records no disabling date (updatedAt moves on any change), and a professional
    //     account is referenced by the structure's records (cases, notes, appointments): deletion is a shared decision with the structure.
    { id: 'disabledProUsersReport', summaryKey: 'disabled_pro_users_eligible', ecode: 'E9b', kind: 'report', table: 'ProUser', durationKey: 'PRO_USER_DISABLED_DAYS', tables: ['ProUser'],
        sharedController: 'professional accounts are referenced by structure records',
        count: (db, ctx) => countWhere(db, ProUser, and(eq(ProUser.status, 'disabled'), lt(ProUser.updatedAt, ctx.cutoff('PRO_USER_DISABLED_DAYS')))) },

    // 22b. G14-R3 follow-up — durations decided 24/11/2026 (each step executes only once approved): content reports and partnership requests once handled;
    //      suspended institution accounts and ended conventions are only COUNTED (no suspension date recorded; an account references its convention).
    { id: 'contentReportsClosedDeleted', summaryKey: 'content_reports_closed_deleted', ecode: 'R3-COM', kind: 'delete', table: 'ContentReport', durationKey: 'CONTENT_REPORT_CLOSED_DAYS', tables: ['ContentReport', 'LegalHold'],
        ...deleteStep(ContentReport, (ctx) => contentReportsClosedWhere(ctx.cutoff('CONTENT_REPORT_CLOSED_DAYS'))) },
    { id: 'partnershipRequestsClosedDeleted', summaryKey: 'partnership_requests_closed_deleted', ecode: 'R3-COM', kind: 'delete', table: 'PartnershipRequest', durationKey: 'PARTNERSHIP_REQUEST_CLOSED_DAYS', tables: ['PartnershipRequest', 'LegalHold'],
        ...deleteStep(PartnershipRequest, (ctx) => partnershipRequestsClosedWhere(ctx.cutoff('PARTNERSHIP_REQUEST_CLOSED_DAYS'))) },
    { id: 'suspendedInstitutionAccountsReport', summaryKey: 'suspended_institution_accounts_eligible', ecode: 'R3-INST', kind: 'report', table: 'InstitutionAccount', durationKey: 'INSTITUTION_ACCOUNT_SUSPENDED_DAYS', tables: ['InstitutionAccount'],
        count: (db, ctx) => countWhere(db, InstitutionAccount, suspendedInstitutionAccountsWhere(ctx.cutoff('INSTITUTION_ACCOUNT_SUSPENDED_DAYS'))) },
    { id: 'endedPartnerAgreementsReport', summaryKey: 'ended_partner_agreements_eligible', ecode: 'R3-INST', kind: 'report', table: 'PartnerAgreement', durationKey: 'PARTNER_AGREEMENT_ENDED_DAYS', tables: ['PartnerAgreement'],
        count: (db, ctx) => countWhere(db, PartnerAgreement, endedPartnerAgreementsWhere(ctx.cutoff('PARTNER_AGREEMENT_ENDED_DAYS'))) },

    // 23–47. G14 — the expansion content (X04, X02, X01, X05, X03) and the account-free DSA notices: durations decided by the controller 22/11/2026
    //     (formulaire G14); each step still needs its own approval record (dry run read, backup verified). See api/_services/gdpr-purge-expansion-steps.js.
    ...expansionSteps({ heldSql: (...ids) => heldSql(...ids), personProtectedSql: (s) => personProtectedSql(s) }),
];

/** @param {PurgeContext} ctx @param {boolean} followed */
function sharedDiagnosticWhere(ctx, followed) {
    return and(
        or(
            and(isNotNull(SharedDiagnostic.expiresAt), lt(SharedDiagnostic.expiresAt, ctx.now)),
            lt(SharedDiagnostic.createdAt, ctx.cutoff('SHARED_DIAGNOSTIC_MAX_DAYS'))
        ),
        // PKG-5 / A12: a dossier under an ACTIVE legal hold is never purged automatically
        sql`NOT EXISTS (SELECT 1 FROM "LegalHold" h WHERE h.status = 'ACTIVE' AND h."dataCategory" = 'SharedDiagnostic' AND h."recordId" = ${SharedDiagnostic.id})`,
        // R40 / G7: nor a dossier whose person is held, nor one followed in a held professional case
        sql`NOT ${heldSql(SharedDiagnostic.id, SharedDiagnostic.ownerCitizenId, SharedDiagnostic.privacySubjectId)}`,
        sql`NOT EXISTS (SELECT 1 FROM "LegalHold" h JOIN "ProCase" pc ON pc.id = h."recordId" WHERE h.status = 'ACTIVE' AND pc."sharedDiagnosticId" = ${SharedDiagnostic.id})`,
        // PKG-11 / C21: a dossier whose owner restricted processing (art. 18) is kept, not deleted automatically (storage only)
        sql`NOT ${restrictedDossierSql(SharedDiagnostic.id)}`,
        // R44: nor while the owner's access / review request is open
        sql`NOT ${openNonErasureDsrSql(SharedDiagnostic.ownerCitizenId)}`,
        // R44 / E11: followed by an organization => redacted (5b), never deleted with its follow-up
        followed ? and(hasFollowUpSql(SharedDiagnostic.id), sql`NOT (${SharedDiagnostic.results} ? '_redacted')`) : sql`NOT ${hasFollowUpSql(SharedDiagnostic.id)}`
    );
}

/** @param {PurgeContext} ctx */
function conversationWhere(ctx) {
    return and(
        or(sql`COALESCE(${RdvConversation.lastMessageAt}, ${RdvConversation.createdAt}) < ${ctx.cutoff('RDV_CONVERSATION_DAYS')}`, appointmentAnonymisedSql(RdvConversation.appointmentId)),
        sql`NOT ${heldSql(RdvConversation.id, RdvConversation.citizenUserId, RdvConversation.structureId, RdvConversation.appointmentId)}`,
        sql`NOT ${personProtectedSql(RdvConversation.citizenUserId)}`
    );
}

/** @param {PurgeContext} ctx */
const guestDecoyWhere = (ctx) => and(eq(ProAppointment.beneficiaryName, GUEST_DECOY_NAME), isNotNull(ProAppointment.guestHoldExpiresAt),
    lt(ProAppointment.guestHoldExpiresAt, ctx.cutoff('GUEST_HOLD_DAYS')), sql`NOT ${heldSql(ProAppointment.id, ProAppointment.structureId)}`);
/** @param {PurgeContext} ctx */
const guestHoldWhere = (ctx) => and(isNotNull(ProAppointment.guestHoldExpiresAt), lt(ProAppointment.guestHoldExpiresAt, ctx.cutoff('GUEST_HOLD_DAYS')),
    or(isNotNull(ProAppointment.guestEmail), ne(ProAppointment.beneficiaryName, ANON)), ne(ProAppointment.beneficiaryName, GUEST_DECOY_NAME),
    sql`NOT ${heldSql(ProAppointment.id, ProAppointment.structureId)}`);   // R40 / G7

/** The tables this database has (one read per run; Production is at 0042). @param {any} database */
async function existingTables(database) {
    const res = await database.execute(sql`SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema()`);
    return new Set((res?.rows || res || []).map((r) => String(r.table_name)));
}

/**
 * One purge run. Dry run unless executionGate() allows execution; then only the approved steps execute. Returns the HTTP status and body.
 * @param {{ database?: any, policy?: any, env?: Record<string, string | undefined>, now?: Date, dryRunRequested?: boolean, logger?: any, steps?: PurgeStep[] }} [opts]
 */
export async function runGdprPurge(opts = {}) {
    const database = opts.database ?? defaultDb;
    const policy = opts.policy ?? RETENTION_POLICY;
    const env = opts.env ?? process.env;
    const log = opts.logger ?? defaultLogger;
    const steps = opts.steps ?? PURGE_STEPS;
    const now = opts.now ?? new Date();
    const gate = executionGate(policy, env, { dryRunRequested: opts.dryRunRequested === true });

    const failedSteps = [];
    const recordFailure = (/** @type {string} */ step, /** @type {any} */ err) => {
        failedSteps.push(step);
        log.error({ err, step }, '[gdpr-purge] retention step failed');
        Sentry.captureException(err);
    };

    const body = async (/** @type {boolean} */ execute) => {
        const startedAt = new Date();
        // R40 / G10: optional columns (guest booking, 0043 / 0044) and R44: the tables themselves — read once per run; missing => the step is skipped and said
        const skippedSteps = []; const notApproved = []; const blocked = []; const countErrors = []; const stepApprovalMissing = []; const ownerChoiceOpen = [];
        // a dry run only reads: a failed read is said in count_errors (a warning), never as a failed retention step
        const detectionFailed = (/** @type {any} */ err) => (execute ? recordFailure('schemaDetection', err)
            : (countErrors.push('schemaDetection'), log.warn({ err }, '[gdpr-purge] schema detection failed (dry run)')));
        let guestSchema = { guestBooking: false, guestReminderConsent: false };
        try { guestSchema = await appointmentGuestSchema(database); } catch (stepErr) { detectionFailed(stepErr); }
        /** @type {Set<string>} */ let tables = new Set();
        try { tables = await existingTables(database); } catch (stepErr) { detectionFailed(stepErr); }   // fail-closed: no table known => every step skipped
        const ctx = { now, policy, guestSchema, cutoff: (/** @type {string} */ key) => new Date(now.getTime() - policyDays(policy, key) * 86_400_000),
            ...(typeof opts.sendMail === 'function' ? { sendMail: opts.sendMail } : {}) };   // R13 closure: tests inject the mailer of the C10 notices

        /** @type {Record<string, number>} */ const counters = {};
        const report = [];
        for (const step of steps) {
            counters[step.summaryKey] = 0;
            for (const k of step.extraKeys || []) counters[k] = 0;
            // R45: a step whose duration is an owner choice not yet made (A7) has no single cutoff — the dry run counts it once per option
            const choice = ownerChoiceOf(policy, step.durationKey);
            let choiceOpen = false;
            if (choice) { try { policyDays(policy, step.durationKey); } catch { choiceOpen = true; } }
            const line = { id: step.id, ecode: step.ecode, kind: step.kind, table: step.table, durationKey: step.durationKey,
                days: step.durationKey && !choiceOpen ? policyDays(policy, step.durationKey) : null, anchor: step.durationKey ? policy.durations[step.durationKey].anchor : 'expiry',
                ...(choice ? { ownerChoice: { id: choice.id, options: choice.options, made: !choiceOpen } } : {}),
                ...(step.sharedController ? { sharedController: step.sharedController } : {}),
                // R45: a dry run counts this step BEFORE the steps it depends on run — an execution also removes the rows of what they anonymise in the same run
                ...(step.dependsOn && !execute ? { countedBeforeDependencies: step.dependsOn } : {}), decision: 'dry-run', count: null };
            report.push(line);
            if (step.tables.some((t) => !tables.has(t)) || (step.requiresGuest && !guestSchema.guestBooking)) {
                skippedSteps.push(step.id); line.decision = 'skipped_schema'; continue;
            }
            if (choiceOpen) {
                ownerChoiceOpen.push(step.id); line.decision = 'owner_choice_required'; line.countsByOption = {};
                for (const option of choice.options) {
                    const octx = { ...ctx, cutoff: (/** @type {string} */ key) => new Date(now.getTime() - policyDays(policy, key, key === step.durationKey ? { option } : {}) * 86_400_000) };
                    try { line.countsByOption[String(option)] = await step.count(database, octx); } catch (countErr) { countErrors.push(step.id); log.warn({ err: countErr, step: step.id }, '[gdpr-purge] dry-run count failed'); }
                }
                continue;
            }
            // R45 / ENG-LR-9: listed by the operator AND approved by the controller in the policy (per step: dry run read, backup verified, written agreement)
            const listed = gate.approvedSteps.has(step.id);
            const approvalProblem = execute && listed && step.kind !== 'report' ? stepApprovalProblem(policy, step) : null;
            if (approvalProblem) { stepApprovalMissing.push({ id: step.id, reason: approvalProblem }); line.decision = 'not_approved_in_policy'; line.approvalProblem = approvalProblem; }
            const runIt = execute && step.kind !== 'report' && typeof step.run === 'function' && listed && !approvalProblem;
            if (runIt && (step.dependsOn || []).some((d) => failedSteps.includes(d))) { blocked.push(step.id); line.decision = 'blocked_by_failed_dependency'; continue; }
            if (runIt) {
                try {
                    const prep = typeof step.before === 'function' ? await step.before(database, ctx) : undefined;   // legal v6: provider calls outside the transaction
                    const out = await database.transaction(async (tx) => step.run(tx, ctx, prep));
                    const n = typeof out === 'number' ? out : Number(out?.count ?? 0);
                    counters[step.summaryKey] = n; line.count = n; line.decision = 'executed';
                    for (const [k, v] of Object.entries(out?.extra || {})) counters[k] = v;
                    if (out?.afterCommit) { const extraFailure = await out.afterCommit().catch(() => 'filesPurge'); if (extraFailure) failedSteps.push(extraFailure); }
                } catch (stepErr) { recordFailure(step.id, stepErr); line.decision = 'failed'; }
                continue;
            }
            if (execute && step.kind !== 'report') notApproved.push(step.id);
            if (step.kind === 'report') line.decision = 'report_only';
            if (approvalProblem) line.decision = 'not_approved_in_policy';
            try { line.count = await step.count(database, ctx); } catch (countErr) { countErrors.push(step.id); log.warn({ err: countErr, step: step.id }, '[gdpr-purge] dry-run count failed'); }
        }

        const out = {
            mode: execute ? 'execute' : 'dry-run',
            policy: policySummary(policy),
            ...(execute ? counters : {}),
            ...(execute ? { status: failedSteps.length === 0 ? 'success' : 'partial_failure' } : {}),
            ...(failedSteps.length ? { failed_steps: failedSteps } : {}),
            ...(skippedSteps.length ? { skipped_steps: skippedSteps } : {}),
            ...(notApproved.length ? { not_approved_steps: notApproved } : {}),
            ...(stepApprovalMissing.length ? { step_approval_missing: stepApprovalMissing } : {}),
            ...(ownerChoiceOpen.length ? { owner_choice_required_steps: ownerChoiceOpen } : {}),
            ...(blocked.length ? { blocked_steps: blocked } : {}),
            ...(countErrors.length ? { count_errors: countErrors } : {}),
            steps: report,
        };
        if (execute) {
            // Legal v6 / C6: approved account erasures parked because Mailjet did not confirm the contact deletion are tried again (dsr-erasure-review.js);
            // one whose window has closed is erased and recorded for a person. Counts only.
            const retryParked = opts.retryParkedErasures ?? retryMailContactErasures;
            const parked = tables.has('DSRRequest') ? await retryParked(database).catch(() => ({ tried: 0, erased: 0, stillPending: 0, failed: 1, humanIntervention: 0 }))
                : { tried: 0, erased: 0, stillPending: 0, failed: 0, humanIntervention: 0 };
            if (parked.tried || parked.failed) out.mail_contact_erasures_retried = parked;
            if (parked.failed > 0) { failedSteps.push('mailContactErasureRetry'); out.status = 'partial_failure'; out.failed_steps = failedSteps; }
            // LEGACY (v5 only): the contact ids an earlier version left on the KV retry list are tried once and the list is deleted — nothing is ever
            // written back to Upstash (owner decision C6). What Mailjet did not confirm is recorded address-free for a person; a list that could not be
            // drained (no credentials) is reported.
            const legacy = await mailContactEraser.drainPending().catch(() => ({ tried: 0, deleted: 0, failed: 0, remaining: 0 }));
            if (legacy.failed > 0) await recordMailContactFailure(database, { reason: 'account_erasure', step: 'delete', count: legacy.failed });
            if (legacy.failed > 0 || legacy.remaining > 0) { failedSteps.push('mailContactRetry'); out.status = 'partial_failure'; out.failed_steps = failedSteps; }
            // R44: evidence of the run (counts and step ids only — never a value, an address or an identifier of a person)
            try {
                await database.insert(AuditLog).values({ action: 'GDPR_PURGE_RUN', actor: 'cron/gdpr-purge', entity: 'RetentionPolicy', entity_id: policy.version,
                    details: { policyVersion: policy.version, startedAt: startedAt.toISOString(), finishedAt: new Date().toISOString(), status: out.status,
                        executed: Object.fromEntries(report.filter((l) => l.decision === 'executed').map((l) => [l.id, l.count])),
                        failed: failedSteps, skipped: skippedSteps, notApproved, blocked, stepApprovalMissing: stepApprovalMissing.map((x) => x.id), ownerChoices: policy.approvedChoices ?? null } });
                out.audit_evidence = 'written';
            } catch (auditErr) { recordFailure('auditEvidence', auditErr); out.audit_evidence = 'failed'; out.status = 'partial_failure'; out.failed_steps = failedSteps; }
        }
        // launch-readiness item 62: what no job deletes yet, counted (never deleted here)
        const retention = await import('../../_services/retention.js').then((m) => m.retentionReport(database)).catch(() => null);
        out.retention_report = retention ? retention.items.map(({ key, durationDays, total, overdue }) => ({ key, durationDays, total, overdue })) : null;
        return out;
    };

    if (!gate.execute) {
        // R33 + R44: nothing is changed or written; the counts say what an approved run would do
        const out = await body(false);
        // C3 6c: the scheduled dry run is the controller's report — its counts (numbers per step id only, never a value or an identifier) go to the logs,
        // the only durable trace of a run that writes nothing (Vercel discards the cron response body)
        log.info({ reason: gate.reason, policyVersion: policy.version,
            counts: Object.fromEntries((out.steps || []).map((l) => [l.id, l.countsByOption ?? l.count ?? null])), countErrors: out.count_errors || [] },
            '[gdpr-purge] dry run — counts only, nothing changed');
        const message = gate.reason === 'GDPR_PURGE_DISABLED'
            ? 'Purge disabled until GDPR_PURGE_ENABLED=true (retention periods must be approved first). Nothing deleted.'
            : gate.reason === 'OWNER_CHOICE_MISSING'
                ? 'Dry run: an owner choice of the retention policy (A7) is not made, or not named in the approved version. Nothing deleted.'
                : 'Dry run: the retention policy is not approved for execution (or this run asked for a dry run). Nothing deleted.';
        return { status: 200, body: { skipped: true, reason: gate.reason, message, ...out } };
    }

    // R40 / G7: one purge at a time (two overlapping runs would double-count and race on the blob deletions). The lock is held by this transaction for the whole
    // run; each step runs in its own transaction on `database` (committed or rolled back on its own: per-step recovery), like referral-timeouts.
    return database.transaction(async (lockTx) => {
        const [lock] = (await lockTx.execute(sql`SELECT pg_try_advisory_xact_lock(hashtext('ada:gdpr-purge')) AS ok`)).rows;
        if (!lock?.ok) return { status: 409, body: { skipped: true, reason: 'ALREADY_RUNNING', message: 'Another purge is running. Nothing deleted.' } };
        log.info(`🧹 Starting GDPR Purge (policy ${policy.version})...`);
        const out = await body(true);
        log.info({ status: out.status, failed_steps: out.failed_steps, skipped_steps: out.skipped_steps }, '[gdpr-purge] purge complete');
        return { status: failedSteps.length === 0 ? 200 : 500, body: out };
    });
}

/**
 * RA-03 (pure): the CronRun outcome of a purge answer. 409 = another purge holds the lock (skipped); a dry run that could count every step is a success, one
 * whose counts failed is partial; an executing run follows its own status. @param {number} status @param {Record<string, any>} body @param {number} startedAtMs
 */
export function purgeRunRecord(status, body, startedAtMs) {
    const ids = (/** @type {any} */ v) => (Array.isArray(v) ? v.map((x) => String(x?.id ?? x)).slice(0, 60) : []);
    if (status === 409) return { status: 'skipped', skipReason: String(body?.reason || 'ALREADY_RUNNING'), startedAtMs };
    const dryRun = body?.skipped === true;
    const metrics = { mode: dryRun ? 'dry-run' : 'execute', reason: dryRun ? String(body?.reason || '') : undefined, outcome: body?.status,
        failedSteps: ids(body?.failed_steps), skippedSteps: ids(body?.skipped_steps), countErrors: ids(body?.count_errors),
        counts: Object.fromEntries((Array.isArray(body?.steps) ? body.steps : []).filter((l) => typeof l?.count === 'number').map((l) => [String(l.id), l.count])) };
    const failed = metrics.failedSteps.length > 0 || status >= 500;
    return { status: failed ? (dryRun || body?.status === 'partial_failure' ? 'partial' : 'failed') : metrics.countErrors.length ? 'partial' : 'success', startedAtMs, metrics,
        ...(failed ? { error: `failed steps: ${metrics.failedSteps.join(', ') || 'unknown'}` } : {}) };
}

/**
 * The HTTP handler for a given policy. Production uses the default export (the frozen PROPOSED policy of api/_services/retention-policy.js); tests build a
 * handler with a test copy marked approved — no production module calls this factory with another policy (unit-tested source pin).
 * @param {{ policy?: any }} [deps]
 */
export function createGdprPurgeHandler(deps = {}) {
    /**
     * @param {import('../../_utils/http-types').ApiRequest} req
     * @param {import('../../_utils/http-types').ApiResponse} res
     */
    return async function gdprPurgeHandler(req, res) {
        if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

        const secret = req.query?.secret ?? req.query?.key;
        const authReq = { headers: req.headers, query: { secret }, url: req.url };
        const auth = getCronAuth(authReq);
        if (!auth.ok) {
            if (auth.reason === 'missing_secret') {
                return res.status(500).json({ error: 'CRON_SECRET is not configured' });
            }
            return res.status(401).json({ error: 'Unauthorized' });
        }
        const dryRunRequested = ['1', 'true', 'yes'].includes(String(req.query?.dryRun ?? req.query?.dry_run ?? '').toLowerCase());
        // RA-03: a run record around the purge (runGdprPurge is unchanged; a dry run still changes no data of a person) — the mode, the gate reason, step ids
        // and counts per step only, exactly what the dry run already logs; never a value or an identifier
        const startedAtMs = Date.now();
        const cronRunId = await startCronRun(defaultDb, 'gdpr-purge', { trigger: dryRunRequested ? 'cron-dry-run-requested' : 'cron' });
        try {
            const { status, body } = await runGdprPurge({ policy: deps.policy ?? RETENTION_POLICY, dryRunRequested });
            await finishCronRun(defaultDb, cronRunId, purgeRunRecord(status, body, startedAtMs));
            return res.status(status).json(body);
        } catch (e) {
            defaultLogger.error({ err: e }, '[gdpr-purge] purge failed');
            await finishCronRun(defaultDb, cronRunId, { status: 'failed', startedAtMs, error: e?.name || 'Error' });
            Sentry.captureException(e);
            return res.status(500).json({ error: 'GDPR_PURGE_FAILED' });   // R38: the raw error stays in the logs and Sentry, not in the response
        }
    };
}

export default createGdprPurgeHandler();
