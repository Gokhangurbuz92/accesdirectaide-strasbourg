/**
 * R12 T3 (03/12/2026) — retention reconciliation: what notice v20 § 4 (« Durées de conservation ») SAYS against what the code DOES.
 *
 * For every retention statement of notice-confidentialite v20 (src/config/legal-drafts.js, keys listed by draftTextKeys as in d0303-legal-texts.test.js)
 * the table CLAIMS below names: the exact French phrase, the RETENTION_POLICY key(s) of api/_services/retention-policy.js (or the code constant) and the
 * purge step(s) of api/_handlers/cron/gdpr-purge.js (+ gdpr-purge-expansion-steps.js, gdpr-purge-r11-steps.js) that enforce it. Checked:
 *   1. the phrase is in the text and the duration it states (parsed from the French words) equals the policy duration (policyDays) or the code constant;
 *   2. each step exists, and uses that key (or is the cascade parent named in the policy anchor);
 *   3. activation status: a step is EXECUTED only when it has its own record in RETENTION_POLICY.approvedSteps (the controller's approval; the operator's
 *      GDPR_PURGE_APPROVED_STEPS list is environment, never read here). A claim whose steps are not all approved must carry the caveat (« pas encore
 *      activée », « pas encore automatisée », « pas encore en service ») in its line; a claim whose steps are all approved must not carry it in its own
 *      sentence. Report-only steps (kind « report ») delete nothing: they are not subject to rule 3;
 *   4. coverage: every policy key used by an R12 capability (pro.orientation_selections, pro.outcome_measurement(+_export), rdv.allocation_v2,
 *      pro.workspace_v2, support.tickets, citizen.action_plan, citizen.relations, pro.reception, pro.collective_actions, pro.resource_centre) has a
 *      notice line; every R11/R12 decided step is reconciled; every § 4 item is either reconciled or listed as having no policy key, with the reason.
 *
 * The approved texts (notice v20, signed by its exact SHA) are NOT changed by this test. Mismatches found are listed in KNOWN_MISMATCHES — an exact set:
 * a NEW mismatch fails, and a FIXED one fails too (remove it from the list). Each one is a TODO for the next notice version or for an owner approval of
 * the step; the proposed French wording is in CONTROL/master/completion/DIRECTIVES_2026-12-01/R12_RETENTION_ART28_RECONCILIATION_2026-12-03.md.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as L from '../../src/config/legal-drafts.js';
import { LINKED_RETENTION_MIN_DAYS, LINKED_RETENTION_MAX_DAYS } from '../../src/config/legalBasis.js';
import { WAITLIST_ENTRY_DAYS } from '../../api/_services/rdv-waitlist.js';

const { RETENTION_POLICY, policyDays, CR01_DECIDED_STEP_IDS, D0212_DECIDED_STEP_IDS, D0212_PILOTAGE_DECIDED_STEP_IDS, R11_ORG_DECIDED_STEP_IDS } = await import('../../api/_services/retention-policy.js');
const { PURGE_STEPS } = await import('../../api/_handlers/cron/gdpr-purge.js');
const { CAPABILITIES } = await import('../../api/_utils/capabilities.js');

const N20 = L.LEGAL_DRAFT_DOCUMENTS_V20_NOTICE[0];
const N = Object.fromEntries(L.draftTextKeys(N20));
const RETENTION_KEYS = Object.keys(N).filter((k) => k.startsWith('retention.') && k !== 'retention.title');
const APPROVED = new Set(Object.keys(L.LEGAL_DRAFTS_V21_RUNNING_DELETIONS).filter((id) => RETENTION_POLICY.approvedSteps?.[id] || (() => { throw new Error(`v21 step no longer approved: ${id}`); })()));   // v20/v21 vs the steps running while in force (R12.3: v22 vs the current policy, r123-legal-v22.test.js; preflight retention.notice_matches_running_deletions)
const STEP = Object.fromEntries(PURGE_STEPS.map((s) => [s.id, s]));
const src = (/** @type {string} */ f) => readFileSync(f, 'utf8');
const RECEPTION = src('api/_services/reception.js');
const receptionConst = (/** @type {string} */ name) => Number((RECEPTION.match(new RegExp(`export const ${name} = (\\d+);`)) || [])[1]);

/** the caveat wordings already used by the approved texts */
const CAVEAT = /(n['’]est|ne sont) pas encore (activée?s?|activés?|automatisée?s?|en service|entièrement activée)/;

/** French duration → days (12 months = 1 year = 365 days, as the policy counts them) */
const WORDS = { un: 1, une: 1, deux: 2, trois: 3, six: 6, douze: 12, 'vingt-quatre': 24, 'quatre-vingt-dix': 90, quinze: 15 };
function daysOf(/** @type {string} */ phrase) {
  if (/le lendemain/.test(phrase)) return 1;
  // the LAST duration of the phrase (« déclaration « 18 ans ou plus », 12 mois » states 12 months)
  const m = [...phrase.matchAll(/(\d+|un|une|deux|trois|six|douze|vingt-quatre|quatre-vingt-dix|quinze) (jours?|mois|ans?|minutes)(?![\wà-ü])/g)].pop();
  if (!m) throw new Error(`no duration in « ${phrase} »`);
  const n = /^\d+$/.test(m[1]) ? Number(m[1]) : WORDS[/** @type {keyof typeof WORDS} */ (m[1])];
  if (m[2].startsWith('jour')) return n;
  if (m[2] === 'mois') return n % 12 === 0 ? (n / 12) * 365 : n * 30;
  if (m[2] === 'minutes') return n / 1440;
  return n * 365;
}

/**
 * @typedef {{ phrase: string, key?: string, code?: number, steps: string[], stepKeys?: string[], viaCascade?: boolean, note?: string }} Claim
 * key: RETENTION_POLICY.durations key; code: a code constant enforced at write/read time (no purge step); steps: the purge steps that enforce it.
 * stepKeys: the other policy keys of the listed steps (same figure, sibling table: stories / testimonials; the parent appointment of an allocation).
 * viaCascade: the step deletes the parent row and this record goes with it (ON DELETE CASCADE / same transaction), so its durationKey is the parent's.
 * @type {Record<string, { caps: string[], claims: Claim[] }>}
 */
const CLAIMS = {
  // ── R12 capabilities ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  'retention.selections_v20': { caps: ['pro.orientation_selections'], claims: [
    { phrase: 'supprimées après douze mois sans utilisation substantielle', key: 'ORIENTATION_BASKET_ACTIVE_DAYS', steps: ['orientationBasketsInactiveDeleted'] },
    { phrase: 'quatre-vingt-dix jours après leur archivage', key: 'ORIENTATION_BASKET_ARCHIVED_DAYS', steps: ['orientationBasketsArchivedDeleted'] },
    { phrase: '2 ans après le dernier contact dans l’accompagnement', key: 'ORIENTATION_BASKET_LINKED_DAYS', steps: ['orientationBasketsLinkedLastContactDeleted'] },
    { phrase: 'documentée par la structure (30 jours', code: LINKED_RETENTION_MIN_DAYS, steps: ['orientationBasketsLinkedLastContactDeleted'], note: 'LINKED_RETENTION_MIN_DAYS 30 / MAX 730' },
    { phrase: 'Les journaux d’audit concernés sont conservés douze mois', key: 'PRO_AUDIT_LOG_DAYS', steps: ['deletedProAuditCount'] },
  ] },
  'retention.pilotage_v20': { caps: ['pro.outcome_measurement', 'pro.outcome_measurement_export'], claims: [
    { phrase: 'Les journaux d’export sont conservés pendant douze mois', key: 'AUDIT_LOG_DAYS', steps: ['deletedAuditCount'], note: 'PILOTAGE_ABS_EXPORTED is an AuditLog row' },
    { phrase: 'conservés pendant trois ans', key: 'PILOTAGE_ABS_SNAPSHOT_DAYS', steps: ['pilotageAbsSnapshotsDeleted'] },
  ] },
  'retention.allocation_v20': { caps: ['rdv.allocation_v2'], claims: [
    { phrase: 'soit 365 jours pour les rendez-vous confirmés', key: 'APPOINTMENT_ALLOCATION_RECORD_DAYS', steps: ['appointmentAllocationRecordsDeleted', 'anonymisedAppointmentsCount'], stepKeys: ['APPOINTMENT_CONFIRMED_DAYS'] },
    { phrase: '90 jours pour les demandes closes sans rendez-vous', key: 'APPOINTMENT_UNCONFIRMED_DAYS', steps: ['appointmentAllocationRecordsDeleted', 'appointmentsUnconfirmedAnonymised', 'appointmentsCancelledAnonymised'], stepKeys: ['APPOINTMENT_ALLOCATION_RECORD_DAYS', 'APPOINTMENT_CANCELLED_DAYS'] },
  ] },
  'retention.waitlist_v20': { caps: ['rdv.allocation_v2'], claims: [
    { phrase: 'effacée 90 jours après sa clôture', key: 'WAITLIST_ENTRY_ENDED_DAYS', steps: ['waitlistEntriesEndedDeleted'] },
    { phrase: 'expire au plus tard après 60 jours', code: WAITLIST_ENTRY_DAYS, steps: [], note: 'rdv-waitlist.js WAITLIST_ENTRY_DAYS (expiry, not a deletion)' },
  ] },
  'retention.organisation_v20': { caps: ['pro.workspace_v2'], claims: [
    { phrase: 'conservé 12 mois après leur fin', key: 'ORG_HISTORY_ENDED_DAYS', steps: ['orgUnitMembershipsEndedDeleted', 'proUserFunctionsEndedDeleted'] },
  ] },
  'retention.support_v20': { caps: ['support.tickets'], claims: [
    { phrase: '12 mois après la clôture de la demande', key: 'SUPPORT_REQUEST_DAYS', steps: ['supportRequestsDeleted'] },
  ] },
  'retention.tickets_v20': { caps: ['support.tickets'], claims: [
    { phrase: '12 mois après la clôture définitive', key: 'SUPPORT_TICKET_THREAD_DAYS', steps: ['supportRequestsDeleted'], viaCascade: true, note: 'SupportMessage ON DELETE CASCADE' },
  ] },
  'retention.action_plan_v20': { caps: ['citizen.action_plan'], claims: [
    { phrase: '24 mois après la clôture d\'une étape', key: 'PARCOURS_CLOSED_STEP_DAYS', steps: ['parcoursClosedStepsDeleted'], note: 'planStep lives in ParcoursItem' },
  ] },
  'retention.parcours_v20': { caps: ['citizen.action_plan'], claims: [
    { phrase: 'effacée, avec son historique, 24 mois après sa clôture', key: 'PARCOURS_CLOSED_STEP_DAYS', steps: ['parcoursClosedStepsDeleted'] },
  ] },
  'retention.reception_v20': { caps: ['pro.reception', 'pro.collective_actions'], claims: [
    { phrase: 'compteurs de fréquentation 400 jours', key: 'RECEPTION_COUNTER_DAYS', steps: ['receptionCountersPruned'] },
    { phrase: 'code à usage unique 15 minutes', code: receptionConst('CODE_MINUTES') / 1440, steps: ['deletedTokensCount'], note: 'reception.js CODE_MINUTES; expired AuthToken rows' },
    { phrase: 'au plus tard le lendemain de la fin', key: 'EVENT_NEED_AFTER_END_DAYS', steps: ['eventNeedsClearedAfterEnd'] },
    { phrase: 'inscription 30 jours', key: 'EVENT_REGISTRATION_AFTER_END_DAYS', steps: ['eventRegistrationsDeleted'] },
    { phrase: 'page et éléments de gestion nécessaires 12 mois', key: 'COLLECTIVE_ACTION_META_DAYS', steps: ['collectiveActionMetaMinimised', 'academyEventsEndedDeleted'], stepKeys: ['ACADEMY_EVENT_ENDED_DAYS'] },
    { phrase: 'conservation de référence de trois ans', key: 'COLLECTIVE_AGGREGATE_DAYS', steps: ['collectiveActionAggregatesDeleted'] },
  ] },
  'retention.event_waitlist_v20': { caps: ['pro.collective_actions'], claims: [
    { phrase: 'supprimée avec les inscriptions, 30 jours après la fin de l\'événement', key: 'EVENT_REGISTRATION_AFTER_END_DAYS', steps: ['eventRegistrationsDeleted'] },
  ] },
  'retention.events_v14': { caps: ['pro.collective_actions'], claims: [
    { phrase: 'au plus tard le lendemain de la fin de l\'événement', key: 'EVENT_NEED_AFTER_END_DAYS', steps: ['eventNeedsClearedAfterEnd'] },
    { phrase: 'l\'inscription est supprimée 30 jours après la fin', key: 'EVENT_REGISTRATION_AFTER_END_DAYS', steps: ['eventRegistrationsDeleted'] },
    { phrase: 'la page d\'un événement terminé est supprimée après 12 mois', key: 'ACADEMY_EVENT_ENDED_DAYS', steps: ['academyEventsEndedDeleted'] },
  ] },
  // citizen.relations: the overview reads these lines' records; its own choices are consent-ledger rows (i7 / i8) and its view journal is AuditLog (i10)
  'retention.delegations_v14': { caps: ['citizen.relations'], claims: [
    { phrase: 'supprimée, avec l\'adresse invitée, 30 jours après son expiration', key: 'DELEGATION_INVITATION_EXPIRED_DAYS', steps: ['delegationInvitationsExpiredDeleted'] },
    { phrase: 'supprimée, avec le journal des consultations, 12 mois après sa fin', key: 'DELEGATION_ENDED_DAYS', steps: ['delegationsEndedDeleted'] },
  ] },
  'retention.guardians_v14': { caps: ['citizen.relations'], claims: [
    { phrase: 'supprimé 30 jours après son retrait', key: 'GUARDIAN_LINK_REVOKED_DAYS', steps: ['guardianLinksRevokedDeleted'] },
  ] },
  'retention.legal_protection_v14': { caps: ['citizen.relations'], claims: [
    { phrase: 'supprimée 90 jours après avoir été faite', key: 'LEGAL_PROTECTION_DECLARED_STALE_DAYS', steps: ['legalProtectionStaleDeclarationsDeleted'] },
    { phrase: 'refusée, 90 jours après le refus', key: 'LEGAL_PROTECTION_REJECTED_DAYS', steps: ['legalProtectionRejectedDeleted'] },
    { phrase: 'expiré, 12 mois après sa fin', key: 'LEGAL_PROTECTION_ENDED_DAYS', steps: ['legalProtectionEndedDeleted'] },
    { phrase: 'a consulté, demandé ou fait est gardé 1 an', key: 'AUDIT_LOG_DAYS', steps: ['deletedAuditCount'] },
  ] },
  'retention.i7': { caps: ['citizen.relations'], claims: [
    { phrase: 'déclaration « 18 ans ou plus », 12 mois', key: 'CONSENT_AFTER_ERASURE_DAYS', steps: ['consentLogsAfterErasureDeleted'] },
    { phrase: 'demandes d\'exercice des droits, 3 ans après leur clôture', key: 'DSR_REQUEST_DAYS', steps: ['dsrRequestsDeleted'] },
  ] },
  'retention.i8': { caps: ['citizen.relations'], claims: [
    { phrase: '3 ans après leur enregistrement', key: 'CONSENT_SUPERSEDED_DAYS', steps: ['deletedConsentLogsCount'] },
  ] },
  'retention.i10': { caps: ['citizen.relations', 'pro.reception', 'pro.outcome_measurement_export'], claims: [
    { phrase: 'Journaux d\'administration et de sécurité (sans votre adresse électronique) : 12 mois', key: 'AUDIT_LOG_DAYS', steps: ['deletedAuditCount'] },
  ] },
  // ── other § 4 lines with a policy key (pre-R12) ──────────────────────────────────────────────────────────────────────────────────────────────
  'retention.proAccount_v9': { caps: [], claims: [
    { phrase: 'Un compte désactivé est gardé 12 mois au plus', key: 'PRO_USER_DISABLED_DAYS', steps: ['disabledProUsersReport'] },
  ] },
  'retention.proLinks_v9': { caps: [], claims: [
    { phrase: 'une invitation expirée est supprimée 30 jours après son expiration', key: 'INVITATION_GRACE_DAYS', steps: ['deletedInvitationsCount'] },
  ] },
  'retention.proLogs_v9': { caps: ['pro.workspace_v2'], claims: [
    { phrase: 'les notifications affichées dans ADA Pro sont gardées 180 jours', key: 'PRO_NOTIFICATION_DAYS', steps: ['proNotificationsDeleted'] },
    { phrase: 'ci-dessous (12 mois)', key: 'PRO_AUDIT_LOG_DAYS', steps: ['deletedProAuditCount'] },
  ] },
  'retention.i2': { caps: [], claims: [
    { phrase: 'pendant 24 mois pourra être effacé', key: 'INACTIVE_ACCOUNT_DAYS', steps: ['inactiveAccountsReport'] },
    { phrase: 'dès que le compte a 7 jours', key: 'UNVERIFIED_ACCOUNT_DAYS', steps: ['unverifiedAccountsDeleted'] },
  ] },
  'retention.i3': { caps: [], claims: [
    { phrase: 'leur suppression automatique après expiration n\'est pas encore activée', steps: ['deletedTokensCount', 'deletedEmailChangeCount'], note: 'expiry-based: no duration key' },
  ] },
  'retention.i6': { caps: [], claims: [
    { phrase: 'numéro du message chez le prestataire) est gardée 12 mois', key: 'AUDIT_LOG_DAYS', steps: ['deletedAuditCount'], note: 'mail-events.js: an AuditLog row' },
    { phrase: 'ce blocage est revu après 12 mois', key: 'MAIL_SUPPRESSION_REVIEW_DAYS', steps: ['mailSuppressionsReview'] },
  ] },
  'retention.i11': { caps: [], claims: [
    { phrase: 'la trace de la levée est gardée 12 mois', key: 'LEGAL_HOLD_RELEASED_DAYS', steps: ['legalHoldsReleasedDeleted'] },
  ] },
  'retention.history_v18': { caps: [], claims: [
    { phrase: 'copies de sauvegarde chiffrées, 35 jours au plus', key: 'BACKUP_KEEP_DAYS', steps: [], note: 'R2 bucket lifecycle rule (scripts/cloud-backup.mjs), not a purge step' },
  ] },
  'retention.content_v14': { caps: [], claims: [
    { phrase: 'relu dans les 60 jours', key: 'TESTIMONIAL_PENDING_DAYS', steps: ['testimonialsPendingExpired', 'storiesPendingExpired'], stepKeys: ['STORY_PENDING_DAYS'] },
    { phrase: 'confirmer après 3 ans', key: 'TESTIMONIAL_REVIEW_DAYS', steps: ['testimonialsReconfirmationReport', 'storiesReconfirmationReport'], stepKeys: ['STORY_REVIEW_DAYS'] },
    { phrase: 'sans texte, est supprimée après 12 mois', key: 'TESTIMONIAL_SKELETON_DAYS', steps: ['testimonialSkeletonsDeleted', 'storySkeletonsDeleted'], stepKeys: ['STORY_SKELETON_DAYS'] },
    { phrase: 'au plus tard après 90 jours', key: 'UGC_REPORT_DAYS', steps: ['testimonialReportsDeleted', 'storyReportsDeleted'] },
    { phrase: 'supprimé après 24 mois sans activité', key: 'COMMUNITY_MEMBER_INACTIVE_DAYS', steps: ['communityMembersInactiveDeleted'] },
  ] },
  'retention.notices_v14': { caps: [], claims: [
    { phrase: 'supprimés 12 mois après la décision', key: 'CONTENT_NOTICE_AFTER_DECISION_DAYS', steps: ['contentNoticesDeleted'] },
  ] },
  'retention.decisions_v12': { caps: [], claims: [
    { phrase: 'effacées 1 an après la clôture du dossier', key: 'MODERATION_CASE_CLOSED_DAYS', steps: ['moderationDecisionsDeleted', 'moderationSanctionsDeleted'] },
  ] },
  'retention.assistant_g14c': { caps: [], claims: [
    { phrase: 'des compteurs techniques anonymes sont gardés 90 jours', key: 'AI_METRIC_DAYS', steps: ['deletedAiMetricsCount'] },
  ] },
  'retention.assisted_g14c': { caps: [], claims: [
    { phrase: 'est gardé 1 an', key: 'AUDIT_LOG_DAYS', steps: ['deletedAuditCount'], note: 'assisted-mode.js: AuditLog rows' },
  ] },
  'retention.appointments_v13': { caps: ['rdv.allocation_v2'], claims: [
    { phrase: 'anonymisé 1 an après sa date', key: 'APPOINTMENT_CONFIRMED_DAYS', steps: ['anonymisedAppointmentsCount', 'appointmentsStructureRecordAnonymised'] },
    { phrase: 'anonymisée 90 jours après la date prévue', key: 'APPOINTMENT_UNCONFIRMED_DAYS', steps: ['appointmentsUnconfirmedAnonymised'] },
    { phrase: 'un rendez-vous annulé 90 jours après son annulation', key: 'APPOINTMENT_CANCELLED_DAYS', steps: ['appointmentsCancelledAnonymised'] },
    { phrase: 'effacé 30 jours après la date du rendez-vous', key: 'APPOINTMENT_MESSAGE_DAYS', steps: ['appointmentMessagesErased'] },
  ] },
  'retention.outlook_v13': { caps: [], claims: [
    { phrase: 'supprimé 30 jours après son expiration', key: 'OUTLOOK_TOKEN_GRACE_DAYS', steps: ['deletedOutlookTokensCount'] },
  ] },
  'retention.socialReferrals_g14c': { caps: [], claims: [
    { phrase: '12 mois après la clôture de l\'orientation', key: 'SOCIAL_REFERRAL_CLOSED_DAYS', steps: ['socialReferralsClosedDeleted'] },
  ] },
  'retention.push_g14c': { caps: [], claims: [
    { phrase: 'un abonnement qui ne fonctionne plus est supprimé 30 jours après', key: 'PUSH_FAILING_DAYS', steps: ['pushSubscriptionsFailingDeleted'] },
  ] },
  'retention.messaging_v14': { caps: [], claims: [
    { phrase: 'supprimée 2 ans après son dernier message', key: 'RDV_CONVERSATION_DAYS', steps: ['rdvConversationsDeleted'] },
    { phrase: 'supprimé 12 mois après son traitement', key: 'CONTENT_REPORT_CLOSED_DAYS', steps: ['contentReportsClosedDeleted'] },
  ] },
  'retention.jobs_v15': { caps: [], claims: [
    { phrase: 'effacé 30 jours après la fin de l\'offre', key: 'JOB_APPLY_TARGET_AFTER_END_DAYS', steps: ['jobListingApplyTargetsErased'] },
    { phrase: 'une offre terminée est supprimée après 12 mois', key: 'JOB_LISTING_ENDED_DAYS', steps: ['jobListingsEndedDeleted'] },
    { phrase: 'une offre refusée après 6 mois', key: 'JOB_LISTING_DRAFT_DAYS', steps: ['jobListingDraftsDeleted'] },
  ] },
  'retention.recovery_v18': { caps: [], claims: [
    { phrase: 'conservées 12 mois après la décision', key: 'OWNERSHIP_RECOVERY_DECIDED_DAYS', steps: ['ownershipRecoveryCasesDeleted'] },
  ] },
  'retention.recovery_open_v18': { caps: [], claims: [
    { phrase: 'demande décidée, 12 mois à compter de la décision', key: 'OWNERSHIP_RECOVERY_DECIDED_DAYS', steps: ['ownershipRecoveryCasesDeleted'] },
  ] },
};

/** § 4 items with no RETENTION_POLICY key: kept while used, provider-side, code-side or decided by the structure — the reason is recorded */
const NO_POLICY_KEY = {
  'retention.i1': 'account kept while used; erasure on request (DSR)',
  'retention.i4': 'session lifetime (auth code), not stored data',
  'retention.i5': 'rate-limit windows at Upstash (minutes)',
  'retention.i12': 'provider-side retention (Vercel, Mailjet)',
  'retention.observatory_g14c': 'day counts cleared at quarter close by the observatory job; published tables are anonymous',
  'retention.telegram_v16': 'kept until the person stops it; erased with the account',
  'retention.household_v14': 'kept while the person keeps it; erased with the account',
  'retention.vault_v20': 'until deleted by the person / account erasure; HDS host backups per its policy',
  'retention.dossiers_v17': 'end date set by the person + 30 days (dossier expiry code), no policy key',
  'retention.attachments_v15': 'with the conversation / account',
  'retention.p8_v17': 'with the case; 30-day proposal expiry (referral code)',
  'retention.not_open_v17': 'announces future durations',
  'retention.casework_v18': 'the structure sets the duration (annex 2C)',
  'retention.sentry_v18': 'provider-side (Sentry plan: 30 days)',
  'retention.proofs_v12': 'refers to the consent rule (retention.i8)',
  'retention.p1': 'general statement (« pas encore entièrement activée »)',
};

/** R12 capabilities and the policy keys their code uses (steps, constants, journals) */
const R12_CAPABILITY_KEYS = {
  'pro.orientation_selections': ['ORIENTATION_BASKET_ACTIVE_DAYS', 'ORIENTATION_BASKET_ARCHIVED_DAYS', 'ORIENTATION_BASKET_LINKED_DAYS', 'PRO_AUDIT_LOG_DAYS'],
  'pro.outcome_measurement': ['AUDIT_LOG_DAYS'],
  'pro.outcome_measurement_export': ['PILOTAGE_ABS_SNAPSHOT_DAYS', 'AUDIT_LOG_DAYS'],
  'rdv.allocation_v2': ['APPOINTMENT_ALLOCATION_RECORD_DAYS', 'APPOINTMENT_UNCONFIRMED_DAYS', 'APPOINTMENT_CANCELLED_DAYS', 'APPOINTMENT_CONFIRMED_DAYS', 'WAITLIST_ENTRY_ENDED_DAYS'],
  'pro.workspace_v2': ['ORG_HISTORY_ENDED_DAYS', 'PRO_AUDIT_LOG_DAYS'],
  'support.tickets': ['SUPPORT_REQUEST_DAYS', 'SUPPORT_TICKET_THREAD_DAYS'],
  'citizen.action_plan': ['PARCOURS_CLOSED_STEP_DAYS'],
  'citizen.relations': ['CONSENT_SUPERSEDED_DAYS', 'CONSENT_AFTER_ERASURE_DAYS', 'AUDIT_LOG_DAYS', 'DELEGATION_INVITATION_EXPIRED_DAYS', 'DELEGATION_ENDED_DAYS',
    'GUARDIAN_LINK_REVOKED_DAYS', 'LEGAL_PROTECTION_DECLARED_STALE_DAYS', 'LEGAL_PROTECTION_REJECTED_DAYS', 'LEGAL_PROTECTION_ENDED_DAYS'],
  'pro.reception': ['RECEPTION_COUNTER_DAYS', 'AUDIT_LOG_DAYS'],
  'pro.collective_actions': ['COLLECTIVE_ACTION_META_DAYS', 'COLLECTIVE_AGGREGATE_DAYS', 'EVENT_NEED_AFTER_END_DAYS', 'EVENT_REGISTRATION_AFTER_END_DAYS', 'ACADEMY_EVENT_ENDED_DAYS'],
  'pro.resource_centre': [],   // no personal data (capabilities.js note; register: no fiche)
};

/**
 * TODO(next notice version, or owner approval of the step) — the mismatches between notice v20 § 4 and the code at ea425dff. Approved texts are not
 * edited by engineering; each line here has a proposed French correction in R12_RETENTION_ART28_RECONCILIATION_2026-12-03.md § d.
 *   CAVEAT_MISSING:<key>:<step>   the step is not approved (dry run) but the line states the deletion as done, without a caveat (only the general
 *                                 retention.p1 « pas encore entièrement activée » covers it)
 *   CAVEAT_WRONG:<key>:<step>     the step IS approved (and listed in Production since 27/11/2026, R8) but the line says it is not activated
 */
const KNOWN_MISMATCHES = [
  'CAVEAT_MISSING:retention.appointments_v13:anonymisedAppointmentsCount',
  'CAVEAT_MISSING:retention.appointments_v13:appointmentMessagesErased',
  'CAVEAT_MISSING:retention.appointments_v13:appointmentsCancelledAnonymised',
  'CAVEAT_MISSING:retention.appointments_v13:appointmentsStructureRecordAnonymised',
  'CAVEAT_MISSING:retention.appointments_v13:appointmentsUnconfirmedAnonymised',
  'CAVEAT_MISSING:retention.assisted_g14c:deletedAuditCount',
  'CAVEAT_MISSING:retention.content_v14:communityMembersInactiveDeleted',
  'CAVEAT_MISSING:retention.content_v14:storiesPendingExpired',
  'CAVEAT_MISSING:retention.content_v14:storyReportsDeleted',
  'CAVEAT_MISSING:retention.content_v14:storySkeletonsDeleted',
  'CAVEAT_MISSING:retention.content_v14:testimonialReportsDeleted',
  'CAVEAT_MISSING:retention.content_v14:testimonialSkeletonsDeleted',
  'CAVEAT_MISSING:retention.content_v14:testimonialsPendingExpired',
  'CAVEAT_MISSING:retention.decisions_v12:moderationDecisionsDeleted',
  'CAVEAT_MISSING:retention.decisions_v12:moderationSanctionsDeleted',
  'CAVEAT_MISSING:retention.delegations_v14:delegationInvitationsExpiredDeleted',
  'CAVEAT_MISSING:retention.delegations_v14:delegationsEndedDeleted',
  'CAVEAT_MISSING:retention.events_v14:academyEventsEndedDeleted',
  'CAVEAT_MISSING:retention.events_v14:eventNeedsClearedAfterEnd',
  'CAVEAT_MISSING:retention.events_v14:eventRegistrationsDeleted',
  'CAVEAT_MISSING:retention.guardians_v14:guardianLinksRevokedDeleted',
  'CAVEAT_MISSING:retention.i10:deletedAuditCount',
  'CAVEAT_MISSING:retention.i11:legalHoldsReleasedDeleted',
  'CAVEAT_MISSING:retention.i6:deletedAuditCount',
  'CAVEAT_MISSING:retention.i7:consentLogsAfterErasureDeleted',
  'CAVEAT_MISSING:retention.i7:dsrRequestsDeleted',
  'CAVEAT_MISSING:retention.i8:deletedConsentLogsCount',
  'CAVEAT_MISSING:retention.jobs_v15:jobListingApplyTargetsErased',
  'CAVEAT_MISSING:retention.jobs_v15:jobListingDraftsDeleted',
  'CAVEAT_MISSING:retention.jobs_v15:jobListingsEndedDeleted',
  'CAVEAT_MISSING:retention.legal_protection_v14:deletedAuditCount',
  'CAVEAT_MISSING:retention.legal_protection_v14:legalProtectionEndedDeleted',
  'CAVEAT_MISSING:retention.legal_protection_v14:legalProtectionRejectedDeleted',
  'CAVEAT_MISSING:retention.legal_protection_v14:legalProtectionStaleDeclarationsDeleted',
  'CAVEAT_MISSING:retention.messaging_v14:contentReportsClosedDeleted',
  'CAVEAT_MISSING:retention.messaging_v14:rdvConversationsDeleted',
  'CAVEAT_MISSING:retention.notices_v14:contentNoticesDeleted',
  'CAVEAT_MISSING:retention.recovery_open_v18:ownershipRecoveryCasesDeleted',
  'CAVEAT_MISSING:retention.recovery_v18:ownershipRecoveryCasesDeleted',
  'CAVEAT_MISSING:retention.socialReferrals_g14c:socialReferralsClosedDeleted',
  'CAVEAT_WRONG:retention.i3:deletedEmailChangeCount',
  'CAVEAT_WRONG:retention.i3:deletedTokensCount',
];
/** lines of the R12 capabilities: no mismatch is tolerated there (hard rule, no known-mismatch escape) except the pre-R12 lines they reuse */
const R12_LINES = ['retention.selections_v20', 'retention.pilotage_v20', 'retention.allocation_v20', 'retention.waitlist_v20', 'retention.organisation_v20',
  'retention.support_v20', 'retention.tickets_v20', 'retention.action_plan_v20', 'retention.parcours_v20', 'retention.reception_v20', 'retention.event_waitlist_v20'];

/** the sentence of `line` that contains `phrase` */
const sentenceOf = (/** @type {string} */ line, /** @type {string} */ phrase) => {
  const i = line.indexOf(phrase); const start = line.lastIndexOf('. ', i) + 1; const end = line.indexOf('. ', i + phrase.length);
  return line.slice(start, end < 0 ? line.length : end + 1);
};

/**
 * every rule-3 finding (activation status vs caveat), as KNOWN_MISMATCHES strings. `lines` = the notice's keys → text; `claims` = the claim table;
 * `generalCaveat` (notice v21 only) = the general sentence of retention.p1_v21 that lists the running deletions exactly and says every other duration
 * of § 4 is « pas encore activée » — it covers a non-approved step on any line (rule 3 is then checked once, in that sentence, against approvedSteps)
 * @param {Record<string, string>} [lines] @param {Record<string, { caps: string[], claims: Claim[] }>} [claims] @param {boolean} [generalCaveat]
 */
function activationFindings(lines = N, claims = CLAIMS, generalCaveat = false) {
  /** @type {string[]} */ const out = [];
  for (const [key, { claims: list }] of Object.entries(claims)) {
    const line = lines[key];
    for (const c of list) {
      for (const id of c.steps) {
        const s = STEP[id]; if (!s || s.kind === 'report') continue;
        const approved = APPROVED.has(id);
        if (!approved && !CAVEAT.test(line) && !generalCaveat) out.push(`CAVEAT_MISSING:${key}:${id}`);
        if (approved && CAVEAT.test(sentenceOf(line, c.phrase))) out.push(`CAVEAT_WRONG:${key}:${id}`);
      }
    }
  }
  return [...new Set(out)].sort();
}

describe('R12 retention reconciliation — notice v20 § 4 against the policy and the purge steps', () => {
  it('every § 4 item is reconciled or recorded as having no policy key (nothing silently unmapped)', () => {
    const mapped = new Set([...Object.keys(CLAIMS), ...Object.keys(NO_POLICY_KEY)]);
    expect(RETENTION_KEYS.filter((k) => !mapped.has(k))).toEqual([]);
    expect([...mapped].filter((k) => !RETENTION_KEYS.includes(k))).toEqual([]);   // no stale key in the table
  });

  it('each claimed phrase is in its line and states the policy duration (or the code constant)', () => {
    for (const [key, { claims }] of Object.entries(CLAIMS)) {
      for (const c of claims) {
        expect(N[key], `${key}: « ${c.phrase} »`).toContain(c.phrase);
        if (c.key) {
          const d = policyDays(RETENTION_POLICY, c.key);
          expect(daysOf(c.phrase), `${key} ${c.key}`).toBe(d);
        } else if (c.code !== undefined) {
          expect(daysOf(c.phrase), `${key} ${c.note}`).toBe(c.code);
        }
      }
    }
    // the selections range « 30 jours à 2 ans » is the code's declared range
    expect(N['retention.selections_v20']).toContain('(30 jours à 2 ans)');
    expect(daysOf('2 ans')).toBe(LINKED_RETENTION_MAX_DAYS);
    expect(policyDays(RETENTION_POLICY, 'ORIENTATION_BASKET_LINKED_DAYS')).toBe(LINKED_RETENTION_MAX_DAYS);
    // reception: the write-time pruning uses the policy duration
    expect(receptionConst('RETENTION_DAYS')).toBe(policyDays(RETENTION_POLICY, 'RECEPTION_COUNTER_DAYS'));
    // allocation « 365 jours » for confirmed appointments is the owner choice A7
    expect(policyDays(RETENTION_POLICY, 'APPOINTMENT_CONFIRMED_DAYS')).toBe(365);
    expect(policyDays(RETENTION_POLICY, 'APPOINTMENT_CANCELLED_DAYS')).toBe(90);
  });

  it('each claimed step exists and enforces that key (or is the cascade parent / the parent anonymisation)', () => {
    for (const [key, { claims }] of Object.entries(CLAIMS)) {
      for (const c of claims) {
        for (const id of c.steps) {
          const s = STEP[id];
          expect(s, `${key}: step ${id}`).toBeTruthy();
          if (c.key && !c.viaCascade) expect([c.key, ...(c.stepKeys || [])], `${key}: ${id} uses ${s.durationKey}, claim ${c.key}`).toContain(s.durationKey);
          if (s.durationKey && s.durationKey !== c.key) expect(policyDays(RETENTION_POLICY, s.durationKey) <= Math.max(policyDays(RETENTION_POLICY, c.key || s.durationKey), 365), `${key}: ${id}`).toBe(true);
        }
      }
    }
    // the R12 / R11 cases where the step's key differs from the line's figure are pinned explicitly
    expect(STEP.appointmentAllocationRecordsDeleted.durationKey).toBe('APPOINTMENT_ALLOCATION_RECORD_DAYS');
    expect(STEP.appointmentAllocationRecordsDeleted.dependsOn).toContain('anonymisedAppointmentsCount');
    expect(STEP.academyEventsEndedDeleted.durationKey).toBe('ACADEMY_EVENT_ENDED_DAYS');
    expect(policyDays(RETENTION_POLICY, 'ACADEMY_EVENT_ENDED_DAYS')).toBe(policyDays(RETENTION_POLICY, 'COLLECTIVE_ACTION_META_DAYS'));
    expect(STEP.supportRequestsDeleted.durationKey).toBe('SUPPORT_REQUEST_DAYS');
    expect(policyDays(RETENTION_POLICY, 'SUPPORT_TICKET_THREAD_DAYS')).toBe(policyDays(RETENTION_POLICY, 'SUPPORT_REQUEST_DAYS'));
    // the journals named by the R12 lines are those tables
    expect(src('api/_services/outcome-metrics.js')).toMatch(/db\.insert\(AuditLog\)\.values\(\{ action: 'PILOTAGE_ABS_EXPORTED'/);
    expect(src('api/_services/orientation-basket.js')).toContain('INSERT INTO "ProAuditLog"');
    expect(src('api/_services/reception.js')).toContain('INSERT INTO "AuditLog"');
    expect(src('api/_services/pro-workspace.js')).toContain("logProAudit('PRO_WORKSPACE_EXPORTED'");
  });

  it('R12 lines: a step not approved ⇒ the line says « pas encore activée »; an approved step ⇒ no caveat in its sentence (hard, no escape)', () => {
    const findings = activationFindings().filter((f) => R12_LINES.includes(f.split(':')[1]));
    expect(findings).toEqual([]);
    // and none of the R12 steps is approved today (all dry run): each R12 line therefore carries the caveat
    const r12Steps = [...CR01_DECIDED_STEP_IDS, ...D0212_DECIDED_STEP_IDS, ...D0212_PILOTAGE_DECIDED_STEP_IDS, ...R11_ORG_DECIDED_STEP_IDS, 'supportRequestsDeleted', 'parcoursClosedStepsDeleted'];
    expect(r12Steps.filter((id) => APPROVED.has(id))).toEqual([]);
    for (const k of R12_LINES) expect(N[k], k).toMatch(CAVEAT);
  });

  it('all § 4 lines: the activation mismatches are exactly the known list (TODO: next notice version — see the reconciliation table § d)', () => {
    // TODO(R12-T3): KNOWN_MISMATCHES is an expected-failure register, not a waiver. A new mismatch fails here; a corrected text or an approved step
    // makes its entry stale and fails here too (remove it). The approved v20 texts are not edited by engineering.
    expect(activationFindings()).toEqual([...KNOWN_MISMATCHES].sort());
    // the only general caveat the approved notice carries for these lines
    expect(N['retention.p1']).toContain('La suppression automatique à ces échéances n\'est pas encore entièrement activée');
  });

  it('coverage: every policy key used by an R12 capability has a notice line; every R11 / R12 decided step is reconciled', () => {
    for (const cap of Object.keys(R12_CAPABILITY_KEYS)) expect(CAPABILITIES[cap], cap).toBeTruthy();
    const claimedKeys = new Set(Object.values(CLAIMS).flatMap(({ claims }) => claims.map((c) => c.key).filter(Boolean)));
    for (const [cap, keys] of Object.entries(R12_CAPABILITY_KEYS)) for (const k of keys) {
      expect(RETENTION_POLICY.durations[k], `${cap} ${k}`).toBeTruthy();
      expect(claimedKeys.has(k), `${cap}: ${k} has no notice line`).toBe(true);
    }
    // a line is tagged with each capability that relies on it
    for (const [cap, keys] of Object.entries(R12_CAPABILITY_KEYS)) for (const k of keys) {
      const lines = Object.entries(CLAIMS).filter(([, v]) => v.claims.some((c) => c.key === k)).map(([l, v]) => ({ l, caps: v.caps }));
      expect(lines.some((x) => x.caps.includes(cap)), `${cap} ${k}: ${lines.map((x) => x.l).join(', ')}`).toBe(true);
    }
    const claimedSteps = new Set(Object.values(CLAIMS).flatMap(({ claims }) => claims.flatMap((c) => c.steps)));
    for (const id of [...CR01_DECIDED_STEP_IDS, ...D0212_DECIDED_STEP_IDS, ...D0212_PILOTAGE_DECIDED_STEP_IDS, ...R11_ORG_DECIDED_STEP_IDS]) expect(claimedSteps.has(id), id).toBe(true);
    // pro.resource_centre processes no personal data: no key, no line needed
    expect(CAPABILITIES['pro.resource_centre'].hdsNote).toMatch(/no personal data/);
  });

  it('organisation_v20 « vues personnelles supprimées […] lorsque son compte est effacé »: the account erasure deletes them (the row is kept, no cascade)', () => {
    expect(N['retention.organisation_v20']).toContain('Les vues personnelles sont supprimées lorsque l\'utilisateur les réinitialise ou lorsque son compte est effacé.');
    const admin = src('api/_services/pro-account-admin.js');
    // the erasure anonymises the ProUser row (UPDATE, never DELETE): ProWorkspacePreference_member_fkey ON DELETE CASCADE cannot fire
    expect(admin).toMatch(/UPDATE "ProUser" SET email = \$\{ERASED_EMAIL\(id\)\}/);
    expect(admin).not.toMatch(/DELETE FROM "ProUser"/);
    expect(admin).toContain('DELETE FROM "ProWorkspacePreference" WHERE "proUserId" = ${id} AND "structureId" = ${sid}');
    // the operator's disabling ends the organisation rights as the team screen does (memberships / functions get validTo; history per ORG_HISTORY_ENDED_DAYS)
    expect(admin).toContain('const orgLinks = await endOrgLinksForMember(tx, sid, id);');
    expect(src('api/_handlers/pro/team.js')).toContain('orgLinksEnded = await endOrgLinksForMember(');
    // the organisation closure deletes every saved view of the structure
    expect(src('api/_services/org-closure.js')).toContain('DELETE FROM "ProWorkspacePreference" WHERE "structureId" = ${sid}');
  });
});

/*
 * R12 T5 (03/12/2026) — notice v21-2026-12-03 (src/config/legal-drafts.js, PROPOSED) corrects the 42 mismatches above: retention.p1_v21 lists the
 * deletions actually running (exactly RETENTION_POLICY.approvedSteps, LEGAL_DRAFTS_V21_RUNNING_DELETIONS) and says « pour toutes les autres durées de
 * cette section, la suppression automatique n'est pas encore activée » (N1); retention.i3_v21 states the daily deletion of expired links (N2). The v20
 * checks above stay as they are (the signed text and its known list); v21 is checked strictly: no known-mismatch list at all.
 */
const N21 = Object.fromEntries(L.draftTextKeys(L.LEGAL_DRAFT_DOCUMENTS_V21_NOTICE[0]));
/** the § 4 lines v21 replaces, under their new keys (the others keep their v20 key) */
const V21_KEY = { 'retention.p1': 'retention.p1_v21', 'retention.i3': 'retention.i3_v21', 'retention.pilotage_v20': 'retention.pilotage_v21' };
const v21Key = (/** @type {string} */ k) => /** @type {Record<string, string>} */ (V21_KEY)[k] || k;
/** the claim table for v21: same claims under the v21 keys; i3 now states the deletion (the steps are approved) */
const CLAIMS_V21 = Object.fromEntries(Object.entries(CLAIMS).map(([k, v]) => [v21Key(k), k !== 'retention.i3' ? v : { caps: v.caps, claims: [
  { phrase: 'ils sont supprimés automatiquement, une fois par jour, après leur expiration', steps: ['deletedTokensCount', 'deletedEmailChangeCount'], note: 'expiry-based: no duration key' },
] }]));
const GENERAL_V21 = 'Pour toutes les autres durées de cette section, la suppression automatique n\'est pas encore activée.';

describe('R12 T5 — notice v21 § 4 against the policy and the purge steps (strict: no known mismatch)', () => {
  it('v20 had 42 known mismatches; every § 4 item of v21 is reconciled or recorded as having no policy key', () => {
    expect(KNOWN_MISMATCHES.length).toBe(42);
    const keys = Object.keys(N21).filter((k) => k.startsWith('retention.') && k !== 'retention.title');
    const mapped = new Set([...Object.keys(CLAIMS_V21), ...Object.keys(NO_POLICY_KEY).map(v21Key)]);
    expect(keys.filter((k) => !mapped.has(k))).toEqual([]);
    expect([...mapped].filter((k) => !keys.includes(k))).toEqual([]);
    // only the three corrected lines differ from v20 in § 4
    expect(keys.filter((k) => N21[k] !== N[k]).sort()).toEqual(Object.values(V21_KEY).sort());
  });

  it('each claimed phrase is in its v21 line and states the policy duration (or the code constant)', () => {
    for (const [key, { claims }] of Object.entries(CLAIMS_V21)) {
      for (const c of claims) {
        expect(N21[key], `${key}: « ${c.phrase} »`).toContain(c.phrase);
        if (c.key) expect(daysOf(c.phrase), `${key} ${c.key}`).toBe(policyDays(RETENTION_POLICY, c.key));
        else if (c.code !== undefined) expect(daysOf(c.phrase), `${key} ${c.note}`).toBe(c.code);
      }
    }
  });

  it('N1: retention.p1_v21 names exactly the approved steps, each once, and carries the general caveat for every other duration', () => {
    const p1 = N21['retention.p1_v21'];
    expect(Object.keys(L.LEGAL_DRAFTS_V21_RUNNING_DELETIONS).sort()).toEqual([...APPROVED].sort());
    for (const [id, phrase] of Object.entries(L.LEGAL_DRAFTS_V21_RUNNING_DELETIONS)) { expect(STEP[id], id).toBeTruthy(); expect(p1.split(phrase).length - 1, id).toBe(1); }
    expect(p1).toContain(GENERAL_V21);
    expect(p1).toMatch(CAVEAT);
    // a step not approved is never named among the running deletions
    for (const id of Object.keys(STEP).filter((x) => !APPROVED.has(x))) expect(Object.keys(L.LEGAL_DRAFTS_V21_RUNNING_DELETIONS), id).not.toContain(id);
  });

  it('all § 4 lines of v21: no activation mismatch (strict); every R12 line still carries its own caveat', () => {
    const general = N21['retention.p1_v21'].includes(GENERAL_V21) && Object.keys(L.LEGAL_DRAFTS_V21_RUNNING_DELETIONS).sort().join() === [...APPROVED].sort().join();
    expect(general).toBe(true);
    expect(activationFindings(N21, CLAIMS_V21, general)).toEqual([]);
    // without the general sentence, the per-line rule alone would still find the 40 CAVEAT_MISSING lines of v20 — i.e. the fix IS p1_v21, and i3 is fixed on its line
    const perLine = activationFindings(N21, CLAIMS_V21, false);
    expect(perLine.filter((f) => f.startsWith('CAVEAT_WRONG'))).toEqual([]);
    expect(perLine).toEqual(KNOWN_MISMATCHES.filter((f) => f.startsWith('CAVEAT_MISSING')).sort());
    for (const k of R12_LINES.map(v21Key)) expect(N21[k], k).toMatch(CAVEAT);
  });
});
