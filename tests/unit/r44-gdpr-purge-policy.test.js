/**
 * R44 — policy-driven GDPR purge (R43 dossier § 3.3, E1–E16). Unit level (no database): the versioned policy is PROPOSED — NOT APPROVED and cannot run;
 * the execution gate (E16, per step); dry run by default (no write of any kind); only approved steps execute; report-only steps never execute; missing
 * tables are skipped and said (0042); a failed step blocks the steps that depend on it; the SQL of each step uses the canonical anchors and discriminants.
 */
import fs from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { getTableName } from 'drizzle-orm';

vi.mock('@sentry/node', () => ({ captureException: vi.fn(), default: { captureException: vi.fn() } }));
vi.mock('../../src/db/index.js', () => ({ db: {} }));
vi.mock('../../api/_services/retention.js', () => ({ retentionReport: async () => ({ items: [] }) }));

import {
  RETENTION_POLICY, POLICY_STATUS_PROPOSED, isPolicyApproved, executionGate, approvedStepsFromEnv, policyDays, R3_DECIDED_STEP_IDS, R3_DECISION, CR01_DECIDED_STEP_IDS, CR01_DECISION, D0212_DECIDED_STEP_IDS, D0212_DECISION, D0212_PILOTAGE_DECIDED_STEP_IDS, D0212_PILOTAGE_DECISION, R11_ORG_DECIDED_STEP_IDS, R11_ORG_DECISION,
} from '../../api/_services/retention-policy.js';
import { RETENTION, PURGE_STEPS, runGdprPurge, anonymisationSet } from '../../api/_handlers/cron/gdpr-purge.js';
import { approvedTestPolicy, approvalEnv, executableStepIds, TEST_POLICY_VERSION, proposedTestPolicy } from '../helpers/gdpr-purge-approval.js';

const ALL_TABLES = ['EntityVersion', 'UpdateLog', 'AuditLog', 'ConversationLog', 'SharedDiagnostic', 'AuthToken', 'EmailChangeRequest', 'AiMetric', 'ConsentLog', 'UserConsent',
  'Invitation', 'ProOutlookToken', 'ProAuditLog', 'ProAppointment', 'AppointmentNotice', 'RdvConversation', 'RdvMessageAttachment', 'ProNotification', 'PushSubscription',
  'LegalHold', 'SupportRequest', 'DSRRequest', 'CitizenUser', 'ProUser', 'ProCase', 'Referral', 'SharedDossierThread', 'ParcoursItem', 'ParcoursEvent',
  'CitizenDelegation', 'DelegationAccessEvent', 'GuardianRelationship', 'ContentReport', 'PartnershipRequest', 'InstitutionAccount', 'PartnerAgreement', 'OwnershipRecoveryCase',
  'CitizenFavorite', 'CitizenHistoryEntry'];   // R13 closure: C10 / C11 tables (PKG-2, on 0042). R45: SharedDossierThread (E11 follow-up) exists on 0042; G14: Mon Parcours (0016); G14-R3: delegations and guardian links (on 0042)
// G14-R3 follow-up: the communications forms (0000) and the institution tables (0026) exist on 0042; B11-A: OwnershipRecoveryCase (0026) too
// G14: the expansion steps need the 0053–0059 tables, absent from this 0042-like mock: they are skipped (skipped_steps) and tested on a real DB
// (the release-3 decided steps of 24/11/2026 read tables that exist on 0042 — or LegalProtectionMandate, LP_IDS below — so they are not counted here)
const EXPANSION_IDS = new Set(Object.keys(RETENTION_POLICY.decidedSteps || {}).filter((id) => !R3_DECIDED_STEP_IDS.includes(id) && !CR01_DECIDED_STEP_IDS.includes(id)));
// G14-R3G: the representative-of-a-protected-adult steps need "LegalProtectionMandate" (migration 0064): absent from this 0042-like mock, skipped
// CR-01 (01/12/2026): the waiting-list and allocation-record steps need the R11 tables (0066), absent from this mock too
const LP_IDS = new Set(['legalProtectionStaleDeclarationsDeleted', 'legalProtectionRejectedDeleted', 'legalProtectionEndedDeleted', 'waitlistEntriesEndedDeleted', 'appointmentAllocationRecordsDeleted',
  'receptionCountersPruned']);   // CR-01 B5e-1: reads "Structure" (exists on 0042, absent from this mock — tested on a real DB)
const dialect = new PgDialect();
const render = (w) => dialect.sqlToQuery(w).sql;
const log = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

/** a recording drizzle-like database: every write and every count is recorded with its table and WHERE */
function recDb({ tables = ALL_TABLES, guest = false, failTable = null, lockOk = true } = {}) {
  const calls = [];
  const finish = (entry, result) => {
    calls.push(entry);
    if (failTable && entry.table === failTable && entry.op !== 'select') return Object.assign(Promise.reject(new Error('boom')), { returning: async () => { throw new Error('boom'); } });
    const p = Promise.resolve(result);
    return Object.assign(p, { returning: async () => [], for: async () => [] });
  };
  const db = {
    calls,
    delete: (t) => ({ where: (w) => finish({ op: 'delete', table: getTableName(t), where: w }, { rowCount: 2 }) }),
    update: (t) => ({ set: (set) => ({ where: (w) => finish({ op: 'update', table: getTableName(t), set, where: w }, { rowCount: 1 }) }) }),
    select: () => { const e = { op: 'select' }; const c = { from: (t) => { e.table = getTableName(t); return c; }, innerJoin: () => c, where: (w) => { e.where = w; return finish(e, [{ n: 3 }]); } }; return c; },
    insert: (t) => ({ values: async (v) => { calls.push({ op: 'insert', table: getTableName(t), values: v }); return { rowCount: 1 }; } }),
    execute: async () => ({ rows: [{ ok: lockOk }, ...tables.map((table_name) => ({ table_name })), ...(guest ? ['guestEmail', 'guestEmailHash', 'guestPhone', 'guestMailConsentAt', 'guestHoldExpiresAt',
      'guestCodeHash', 'guestCodeAttempts', 'guestConfirmedAt', 'guestManageTokenHash', 'guestManageExpiresAt', 'guestReminderConsentAt'].map((column_name) => ({ column_name })) : [])] }),
  };
  db.transaction = async (fn) => fn(db);
  return db;
}
const writes = (db) => db.calls.filter((c) => c.op !== 'select');
const NOW = new Date('2026-11-04T12:00:00Z');

/** group 1 (expired technical records), approved by the owner on 27/11/2026 after the Production dry run */
const G1_STEPS = ['deletedTokensCount', 'deletedEmailChangeCount', 'deletedOutlookTokensCount', 'deletedAiMetricsCount', 'deletedLogsCount', 'pushSubscriptionsFailingDeleted', 'jobListingsExpiredMarked'];
// R12.3 (owner 08/12/2026, L-03 / L-04, D-2026-12-08-01/02/05): approved after the Production dry run was read (0 rows) and the backup verified
const R123_STEPS = ['testimonialsPendingExpired', 'testimonialSkeletonsDeleted', 'testimonialReportsDeleted', 'storiesPendingExpired', 'storySkeletonsDeleted', 'storyReportsDeleted', 'parcoursClosedStepsDeleted'];

describe('R44 retention policy object', () => {
  it('V2 phase 1 (owner, 09/11/2026) + G14 (owner 22/11/2026, question 32): APPROVED with A7 = 365 named in the version, only step 6c approved, frozen; the proposal stays unapproved', () => {
    // G14: a new version (expansion durations), approved together with step 6c in one move; the earlier version is named in « supersedes »
    // G14 (23/11/2026): one more decided duration (MODERATION_CASE_CLOSED_DAYS) → g14-expansion-2 (g14-expansion-1 was never deployed)
    // R3 (owner 24/11/2026): the eleven release-3 durations decided → g14-r3-2026-11-24-a7-365d (GDPR_PURGE_POLICY_VERSION re-pinned before the R3 deploy)
    // CR-01 (owner 01/12/2026): four durations decided → cr01-2026-12-01-a7-365d (never deployed)
    // P8-SEL (owner 02/12/2026, D-2026-12-02-01): two selection durations decided → d0212-2026-12-02-a7-365d (GDPR_PURGE_POLICY_VERSION re-pinned in the release that ships it)
    expect(RETENTION_POLICY).toMatchObject({ status: 'APPROVED', version: 'd0212-2026-12-02-a7-365d', approvedPolicyVersion: 'd0212-2026-12-02-a7-365d',
      supersedes: 'cr01-2026-12-01-a7-365d', approvedChoices: { A7: 365 } });
    // G14: 25 steps DECIDED (durations) — none of them APPROVED for execution (no dry run read, no backup verified yet); X03 steps wait for their AIPD
    // + 2 steps decided on 23/11/2026 (moderation decisions / appeals and sanctions, 1 year after the case is closed) + G14-PS social referrals (proposal)
    // + 11 release-3 steps decided by the owner on 24/11/2026 (none approved: each needs its dry run read and a verified backup)
    expect(Object.keys(RETENTION_POLICY.decidedSteps).length).toBe(52);   // + 1 A18 step (09/12/2026: audienceCountersDeleted, 13 months)   // + 4 CR-01 C2 / C8 steps (R11 opening review) + 1 Pilotage step (02/12/2026 § 1: frozen ABS exports, 3 years) + 4 CR-01 steps (01/12/2026) + 3 P8-SEL steps (02/12/2026: inactive, archived, linked 2 years after last contact)
    for (const [id, d] of Object.entries(RETENTION_POLICY.decidedSteps)) {
      // G14-PS: the social referral step, decided by the owner on 23/11/2026 (12 months after closure); no duration is pending any more
      if (id === 'socialReferralsClosedDeleted') { expect(d).toMatchObject({ decidedOn: '2026-11-23', decision: expect.stringMatching(/^décision du responsable 23\/11\/2026/) }); expect(d.condition).toBeUndefined(); expect(RETENTION_POLICY.durations.SOCIAL_REFERRAL_CLOSED_DAYS).toMatchObject({ days: 365, decidedOn: '2026-11-23' }); expect(RETENTION_POLICY.durations.SOCIAL_REFERRAL_CLOSED_DAYS.pendingApproval).toBeUndefined(); continue; }
      if (R3_DECIDED_STEP_IDS.includes(id)) { expect(d, id).toEqual({ decidedOn: '2026-11-24', decision: R3_DECISION }); continue; }   // Release 3 owner approval 24/11/2026
      if (CR01_DECIDED_STEP_IDS.includes(id)) { expect(d, id).toEqual({ decidedOn: '2026-12-01', decision: CR01_DECISION }); continue; }   // CR-01 owner approval 01/12/2026
      if (R11_ORG_DECIDED_STEP_IDS.includes(id)) { expect(d, id).toEqual({ decidedOn: '2026-12-01', decision: R11_ORG_DECISION }); continue; }   // CR-01 C2 / C8 (01/12/2026), keys added by the R11 opening review
      if (D0212_DECIDED_STEP_IDS.includes(id)) { expect(d, id).toEqual({ decidedOn: '2026-12-02', decision: D0212_DECISION }); continue; }   // P8-SEL owner decision 02/12/2026 (D-2026-12-02-01)
      if (D0212_PILOTAGE_DECIDED_STEP_IDS.includes(id)) { expect(d, id).toEqual({ decidedOn: '2026-12-02', decision: D0212_PILOTAGE_DECISION }); continue; }   // Pilotage, same decision § 1 (frozen ABS exports, 3 years)
      if (id === 'audienceCountersDeleted') { expect(d, id).toEqual({ decidedOn: '2026-12-09', decision: expect.stringMatching(/^décision du responsable 09\/12\/2026, A18/) }); continue; }   // A18 owner decision 09/12/2026 (13 months)
      if (id.startsWith('moderation')) { expect(d.decidedOn, id).toBe('2026-11-23'); expect(d.decision, id).toMatch(/^décision du responsable 23\/11\/2026/); expect(d.condition, id).toBeUndefined(); continue; }
      expect(d.decidedOn, id).toBe('2026-11-22');
      expect(d.decision, id).toMatch(/^décision du responsable 22\/11\/2026, formulaire G14, question \d+$/);
      expect(Boolean(d.condition), id).toBe(id.startsWith('entraide'));
    }
    expect(isPolicyApproved(RETENTION_POLICY)).toBe(true);
    // C3 step 6c (V2 6B): ONLY unverifiedAccountsDeleted is approved; every other purge step still needs its own approval record
    expect(Object.keys(RETENTION_POLICY.approvedSteps || {})).toEqual(['unverifiedAccountsDeleted', ...G1_STEPS, ...R123_STEPS]);
    const PROPOSED = proposedTestPolicy();
    expect(PROPOSED.status).toBe(POLICY_STATUS_PROPOSED);
    expect('approvedPolicyVersion' in PROPOSED).toBe(false);
    expect(isPolicyApproved(PROPOSED)).toBe(false);
    expect(Object.isFrozen(RETENTION_POLICY) && Object.isFrozen(RETENTION_POLICY.durations) && Object.isFrozen(RETENTION_POLICY.durations.AUDIT_LOG_DAYS)).toBe(true);
    expect(RETENTION_POLICY.source).toMatch(/R43_DOSSIER_RGPD_ACTIVATION_FR\.md § 3\.1/);
  });
  it('approval needs status APPROVED AND approvedPolicyVersion equal to the version', () => {
    const P = proposedTestPolicy();
    expect(isPolicyApproved({ ...P, status: 'APPROVED' })).toBe(false);
    expect(isPolicyApproved({ ...P, approvedPolicyVersion: P.version })).toBe(false);
    expect(isPolicyApproved({ ...RETENTION_POLICY, approvedPolicyVersion: 'r44-other' })).toBe(false);
    expect(isPolicyApproved({ ...RETENTION_POLICY, status: 'PROPOSED — NOT APPROVED' })).toBe(false);
    expect(isPolicyApproved(approvedTestPolicy())).toBe(true);
  });
  it('carries the R43 § 3.1 proposals (values) and stays equal to the RETENTION constants of the registry', () => {
    const d = (k) => policyDays(RETENTION_POLICY, k);
    // R45: A7 (APPOINTMENT_CONFIRMED_DAYS) is an owner choice with no default (D4 v2): 365 or 730 — the owner chose 365 (phase 1, 09/11/2026)
    expect(() => policyDays(proposedTestPolicy(), 'APPOINTMENT_CONFIRMED_DAYS')).toThrow(/owner choice A7/);
    expect(d('APPOINTMENT_CONFIRMED_DAYS')).toBe(365);
    expect(policyDays(approvedTestPolicy(), 'APPOINTMENT_CONFIRMED_DAYS')).toBe(730);
    expect([d('APPOINTMENT_UNCONFIRMED_DAYS'), d('APPOINTMENT_CANCELLED_DAYS'), d('APPOINTMENT_MESSAGE_DAYS')]).toEqual([90, 90, 30]);
    expect([d('PRO_NOTIFICATION_DAYS'), d('PUSH_FAILING_DAYS'), d('RDV_CONVERSATION_DAYS'), d('LEGAL_HOLD_RELEASED_DAYS'), d('SUPPORT_REQUEST_DAYS'), d('DSR_REQUEST_DAYS')]).toEqual([180, 30, 730, 365, 365, 1095]);
    expect([d('CONSENT_SUPERSEDED_DAYS'), d('CONSENT_AFTER_ERASURE_DAYS'), d('INACTIVE_ACCOUNT_DAYS'), d('BACKUP_KEEP_DAYS'), d('BACKUP_KEEP_WEEKLY')]).toEqual([1095, 365, 730, 35, 0]);
    expect(d('AUDIT_LOG_DAYS')).toBe(RETENTION.AUDIT_LOG_DAYS);
    expect(d('PRO_AUDIT_LOG_DAYS')).toBe(RETENTION.PRO_AUDIT_LOG_DAYS);
    expect(d('CONVERSATION_LOG_DAYS')).toBe(RETENTION.CONVERSATION_LOG_DAYS);
    expect(d('AI_METRIC_DAYS')).toBe(RETENTION.AI_METRIC_DAYS);
    expect(d('ENTITY_VERSION_DAYS')).toBe(RETENTION.ENTITY_VERSION_DAYS);
    expect(d('CONSENT_SUPERSEDED_DAYS')).toBe(RETENTION.CONSENT_LOG_DAYS);
    expect(d('INVITATION_GRACE_DAYS')).toBe(RETENTION.INVITATION_GRACE_DAYS);
    expect(d('OUTLOOK_TOKEN_GRACE_DAYS')).toBe(RETENTION.OUTLOOK_TOKEN_GRACE_DAYS);
    expect(RETENTION_POLICY.durations.APPOINTMENT_CONFIRMED_DAYS.options).toContain(RETENTION.APPOINTMENT_ANON_DAYS);   // R45: the registry shows an option, not a choice
    expect(d('GUEST_HOLD_DAYS')).toBe(RETENTION.GUEST_HOLD_DAYS);
    expect(() => policyDays(RETENTION_POLICY, 'NOPE')).toThrow();
  });
  it('E13: no « legal obligation » label is left on the purge durations', () => {
    const src = fs.readFileSync('api/_handlers/cron/gdpr-purge.js', 'utf8');
    expect(src).not.toMatch(/Legal obligation \(Art|\(legal obligation\)|— legal obligation\)/);
    expect(src).toMatch(/CNIL recommendation 2021-122/);
    expect(fs.readFileSync('docs/rgpd.md', 'utf8')).not.toMatch(/Obligation légale \(Art 6\.1\.c\) \| 365/);
  });
});

describe('R44 / E16 execution gate', () => {
  const ok = approvalEnv(['deletedTokensCount']);
  it('refuses in order: disabled, dry run requested, policy not approved, version not pinned, no approved step', () => {
    expect(executionGate(approvedTestPolicy(), {}).reason).toBe('GDPR_PURGE_DISABLED');
    expect(executionGate(approvedTestPolicy(), { ...ok, GDPR_PURGE_ENABLED: '1' }).reason).toBe('GDPR_PURGE_DISABLED');
    expect(executionGate(approvedTestPolicy(), ok, { dryRunRequested: true }).reason).toBe('DRY_RUN_REQUESTED');
    expect(executionGate(proposedTestPolicy(), ok).reason).toBe('POLICY_NOT_APPROVED');
    expect(executionGate(RETENTION_POLICY, ok).reason).toBe('POLICY_VERSION_NOT_PINNED');   // the approved production policy: the deployment must pin ITS version
    expect(executionGate(approvedTestPolicy(), { ...ok, GDPR_PURGE_POLICY_VERSION: 'r44-proposal-0' }).reason).toBe('POLICY_VERSION_NOT_PINNED');
    expect(executionGate(approvedTestPolicy(), { ...ok, GDPR_PURGE_APPROVED_STEPS: '' }).reason).toBe('NO_APPROVED_STEPS');
    expect(executionGate(approvedTestPolicy(), { ...ok, GDPR_PURGE_APPROVED_STEPS: '*' }).reason).toBe('NO_APPROVED_STEPS');   // no wildcard
    expect(executionGate(approvedTestPolicy(), ok)).toMatchObject({ execute: true, reason: null });
  });
  it('the approved-steps list is explicit (comma or space separated)', () => {
    expect([...approvedStepsFromEnv({ GDPR_PURGE_APPROVED_STEPS: ' a, b  c,,' })]).toEqual(['a', 'b', 'c']);
  });
  it('step ids are unique; report steps are E7 / D4-V2 (suppression review) / E9b; every step names its duration in the policy (or an expiry)', () => {
    const ids = PURGE_STEPS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(PURGE_STEPS.filter((s) => s.kind === 'report').map((s) => [s.id, s.ecode])).toEqual([['favoritesInactivityNoticesDue', 'C10'],   // R13 closure: accounts that would be told (proposal, pending)
      ['inactiveAccountsReport', 'E7'], ['mailSuppressionsReview', 'D4-V2'], ['disabledProUsersReport', 'E9b'],
      ['suspendedInstitutionAccountsReport', 'R3-INST'], ['endedPartnerAgreementsReport', 'R3-INST'],   // G14-R3 follow-up: proposals « à approuver », counted only
      ['testimonialsReconfirmationReport', 'X02'], ['storiesReconfirmationReport', 'X01'], ['entraideSuspensionsReview', 'X03']]);   // G14 (q18, q27): reports, never deletions
    // G14: every expansion step is a decided step, and every decided step exists
    expect(PURGE_STEPS.filter((s) => EXPANSION_IDS.has(s.id)).length).toBe(EXPANSION_IDS.size);
    for (const s of PURGE_STEPS) if (s.durationKey) expect(() => policyDays(approvedTestPolicy(), s.durationKey), s.id).not.toThrow();   // R45: A7 resolved in the approved copy
  });
});

describe('R44 runGdprPurge — dry run by default, execution only of approved steps', () => {
  it('the production policy, enabled, pinned and EVERY step listed: ONLY the 6c and group-1 steps (approved in the policy) execute; every other step is refused', async () => {
    const db = recDb();
    const { status, body } = await runGdprPurge({ database: db, env: { GDPR_PURGE_ENABLED: 'true', GDPR_PURGE_APPROVED_STEPS: executableStepIds(PURGE_STEPS).join(','),
      GDPR_PURGE_POLICY_VERSION: RETENTION_POLICY.version }, now: NOW, logger: log });
    expect(status).toBe(200);
    // C3 6c: the never-confirmed accounts (and their consent rows) are the only deletions; plus the run's evidence row (AuditLog GDPR_PURGE_RUN, counts only)
    expect(writes(db).map((w) => [w.op, w.table])).toEqual([['delete', 'UpdateLog'], ['delete', 'AuthToken'], ['delete', 'EmailChangeRequest'], ['delete', 'ConsentLog'], ['delete', 'CitizenUser'],
      ['delete', 'AiMetric'], ['delete', 'ProOutlookToken'], ['delete', 'PushSubscription'], ['delete', 'ParcoursItem'], ['insert', 'AuditLog']]);   // + group 1 (27/11/2026); + R12.3 Mon Parcours closed steps (the R12.3 testimonial / story tables are absent here: skipped_schema); X13 needs an expansion table absent here
    expect(body.steps.find((l) => l.id === 'unverifiedAccountsDeleted')).toMatchObject({ decision: 'executed', table: 'CitizenUser', days: 7 });
    // every other executable step is refused for lack of its own approval record (the guest step is skipped first: a 0042 database has no guest columns)
    expect(body.steps.filter((l) => l.decision === 'not_approved_in_policy').map((l) => l.id).sort())
      .toEqual(executableStepIds(PURGE_STEPS).filter((id) => id !== 'clearedGuestHoldsCount' && id !== 'unverifiedAccountsDeleted' && !G1_STEPS.includes(id) && !R123_STEPS.includes(id) && !EXPANSION_IDS.has(id) && !LP_IDS.has(id)).sort());
    expect(body.steps.filter((l) => LP_IDS.has(l.id)).every((l) => l.decision === 'skipped_schema')).toBe(true);
    // G14: on this 0042-like database the expansion tables do not exist — skipped, never executed
    expect(body.steps.filter((l) => EXPANSION_IDS.has(l.id)).every((l) => l.decision === 'skipped_schema')).toBe(true);
    expect(body.steps.find((l) => l.id === 'clearedGuestHoldsCount').decision).toBe('skipped_schema');
  });
  it('the production policy, enabled and pinned, but GDPR_PURGE_APPROVED_STEPS without the 6c step: nothing deleted (the operator list is still required)', async () => {
    const db = recDb();
    await runGdprPurge({ database: db, env: { GDPR_PURGE_ENABLED: 'true', GDPR_PURGE_APPROVED_STEPS: 'deletedTokensCount', GDPR_PURGE_POLICY_VERSION: RETENTION_POLICY.version }, now: NOW, logger: log });
    expect(writes(db).filter((w) => w.op === 'delete' && (w.table === 'CitizenUser' || w.table === 'ConsentLog'))).toEqual([]);
  });
  it('the proposal (unapproved) with GDPR_PURGE_ENABLED=true: a dry run, nothing written (no delete, update, insert), every step counted', async () => {
    const db = recDb();
    const P = proposedTestPolicy();
    const { status, body } = await runGdprPurge({ database: db, policy: P, env: { GDPR_PURGE_ENABLED: 'true', GDPR_PURGE_APPROVED_STEPS: executableStepIds(PURGE_STEPS).join(','),
      GDPR_PURGE_POLICY_VERSION: P.version }, now: NOW, logger: log });
    expect(status).toBe(200);
    expect(body).toMatchObject({ skipped: true, reason: 'POLICY_NOT_APPROVED', mode: 'dry-run', policy: { status: 'PROPOSED — NOT APPROVED', approved: false, approvedPolicyVersion: null } });
    expect(writes(db)).toEqual([]);
    expect(body.steps.length).toBe(PURGE_STEPS.length);
    expect(body.steps.filter((l) => l.decision === 'dry-run' || l.decision === 'report_only').every((l) => l.count === 3)).toBe(true);
    // R45: the A7 steps (owner choice open) are counted once per option, never executed
    expect(body.steps.filter((l) => l.decision === 'owner_choice_required').map((l) => [l.id, l.countsByOption])).toEqual([
      ['anonymisedAppointmentsCount', { 365: 3, 730: 3 }], ['appointmentsStructureRecordAnonymised', { 365: 3, 730: 3 }]]);
    expect(body.steps.find((l) => l.id === 'clearedGuestHoldsCount').decision).toBe('skipped_schema');   // a 0042 database: no guest columns
    expect(body.status).toBeUndefined();
  });
  it('approved policy, ONE approved step: only that step writes; the others are counted and listed as not approved; one evidence row', async () => {
    const db = recDb();
    const { status, body } = await runGdprPurge({ database: db, policy: approvedTestPolicy(), env: approvalEnv(['deletedTokensCount']), now: NOW, logger: log });
    expect(status).toBe(200);
    expect(body.mode).toBe('execute');
    expect(body.tokens_deleted).toBe(2);
    const w = writes(db);
    expect(w.map((c) => `${c.op}:${c.table}`)).toEqual(['delete:AuthToken', 'insert:AuditLog']);
    const evidence = w[1].values;
    expect(evidence).toMatchObject({ action: 'GDPR_PURGE_RUN', entity: 'RetentionPolicy', entity_id: TEST_POLICY_VERSION });
    expect(evidence.details.executed).toEqual({ deletedTokensCount: 2 });
    expect(JSON.stringify(evidence)).not.toMatch(/@|beneficiary|notes/);
    expect(body.not_approved_steps).toContain('anonymisedAppointmentsCount');
    expect(body.not_approved_steps).not.toContain('inactiveAccountsReport');
    expect(body.audit_evidence).toBe('written');
  });
  it('a report-only step never executes, even when listed', async () => {
    const db = recDb();
    const { body } = await runGdprPurge({ database: db, policy: approvedTestPolicy(), env: approvalEnv(['inactiveAccountsReport', 'disabledProUsersReport']), now: NOW, logger: log });
    expect(writes(db).map((c) => c.op)).toEqual(['insert']);   // the evidence row only
    expect(body.steps.find((l) => l.id === 'inactiveAccountsReport')).toMatchObject({ decision: 'report_only', count: 3 });
  });
  it('a dry run requested by the caller writes nothing even when everything is approved', async () => {
    const db = recDb();
    const { body } = await runGdprPurge({ database: db, policy: approvedTestPolicy(), env: approvalEnv(executableStepIds(PURGE_STEPS)), now: NOW, dryRunRequested: true, logger: log });
    expect([body.reason, writes(db).length]).toEqual(['DRY_RUN_REQUESTED', 0]);
  });
  it('a run while another holds the lock: 409 ALREADY_RUNNING, nothing written', async () => {
    const db = recDb({ lockOk: false });
    const { status, body } = await runGdprPurge({ database: db, policy: approvedTestPolicy(), env: approvalEnv(executableStepIds(PURGE_STEPS)), now: NOW, logger: log });
    expect([status, body.reason, writes(db).length]).toEqual([409, 'ALREADY_RUNNING', 0]);
  });
  it('0042 / missing tables: steps needing them are skipped and said; the others run', async () => {
    const db = recDb({ tables: ALL_TABLES.filter((t) => t !== 'PushSubscription' && t !== 'ProNotification') });
    const { status, body } = await runGdprPurge({ database: db, policy: approvedTestPolicy(), env: approvalEnv(executableStepIds(PURGE_STEPS)), now: NOW, logger: log });
    expect(status).toBe(200);
    expect(body.skipped_steps).toEqual(PURGE_STEPS.filter((x) => ['clearedGuestHoldsCount', 'proNotificationsDeleted', 'pushSubscriptionsFailingDeleted'].includes(x.id) || EXPANSION_IDS.has(x.id) || LP_IDS.has(x.id)).map((x) => x.id));
    expect(writes(db).some((c) => c.table === 'PushSubscription' || c.table === 'ProNotification')).toBe(false);
  });
  it('schema detection failure is fail-closed: every step skipped, the run reported as partial', async () => {
    const db = recDb(); db.execute = async () => { throw new Error('no catalog'); };
    db.transaction = async (fn) => fn({ ...db, execute: async () => ({ rows: [{ ok: true }] }) });
    const { status, body } = await runGdprPurge({ database: db, policy: approvedTestPolicy(), env: approvalEnv(executableStepIds(PURGE_STEPS)), now: NOW, logger: log });
    expect(status).toBe(500);
    expect(body.skipped_steps.length).toBe(PURGE_STEPS.length);
    expect(writes(db).map((c) => c.op)).toEqual(['insert']);
  });
  it('a failed anonymisation blocks the steps that depend on it (notices, conversations); the step is rolled back alone and retried next run', async () => {
    const db = recDb({ failTable: 'ProAppointment' });
    const { status, body } = await runGdprPurge({ database: db, policy: approvedTestPolicy(), env: approvalEnv(executableStepIds(PURGE_STEPS)), now: NOW, logger: log });
    expect(status).toBe(500);
    expect(body.failed_steps).toEqual(expect.arrayContaining(['anonymisedAppointmentsCount', 'appointmentsUnconfirmedAnonymised', 'appointmentsCancelledAnonymised']));
    expect(body.blocked_steps).toEqual(['appointmentNoticesDeleted', 'rdvConversationsDeleted']);
    expect(body.tokens_deleted).toBe(2);   // independent steps still ran
    expect(body.steps.find((l) => l.id === 'appointmentNoticesDeleted').decision).toBe('blocked_by_failed_dependency');
  });
});

describe('R44 step SQL — anchors and discriminants of the canonical E-items', () => {
  const ctx = { now: NOW, policy: approvedTestPolicy(), guestSchema: { guestBooking: false, guestReminderConsent: false },
    cutoff: (k) => new Date(NOW.getTime() - policyDays(approvedTestPolicy(), k) * 86_400_000) };   // R45: A7 resolved (test value 730)
  const whereOf = async (id, c = ctx) => {
    const db = recDb(); const step = PURGE_STEPS.find((s) => s.id === id); await step.count(db, c);
    return render(db.calls.find((x) => x.op === 'select').where);
  };
  it('E1: confirmed appointments count from startAt (not createdAt); E2: the anonymisation unlinks the account', async () => {
    const w = await whereOf('anonymisedAppointmentsCount');
    expect(w).toMatch(/"ProAppointment"\."startAt" < \$/);
    expect(w).not.toMatch(/"createdAt"/);
    expect(w).toMatch(/NOT IN \('refused', 'expired', 'requested', 'cancelled'\)/);
    const set = anonymisationSet(ctx);
    expect(set).toMatchObject({ beneficiaryName: '[anonymisé]', beneficiaryPhone: null, citizenEmailSnapshot: null, notes: null, citizenUserId: null });
    expect(render(set.status)).toMatch(/WHEN "ProAppointment"\."status" = 'requested'/);   // E4
    expect(anonymisationSet({ ...ctx, guestSchema: { guestBooking: true, guestReminderConsent: true } })).toMatchObject({ guestEmail: null, guestReminderConsentAt: null });
  });
  it('E3 / E4: unconfirmed requests (refused, expired, requested after start) and cancellations have their own steps', async () => {
    const u = await whereOf('appointmentsUnconfirmedAnonymised');
    expect(u).toMatch(/"ProAppointment"\."status" in \(\$\d+, \$\d+\)/);
    expect(u).toMatch(/"ProAppointment"\."status" = \$\d+ and "ProAppointment"\."startAt" < \$/);
    expect(await whereOf('appointmentsCancelledAnonymised')).toMatch(/COALESCE\("ProAppointment"\."cancelledAt", "ProAppointment"\."startAt"\) < \$/);
  });
  it('E5: the message step uses the safe discriminant citizenUserId IS NOT NULL and only nulls notes', async () => {
    const w = await whereOf('appointmentMessagesErased');
    expect(w).toMatch(/"ProAppointment"\."citizenUserId" is not null/);
    expect(w).toMatch(/LEAST\("ProAppointment"\."startAt", "ProAppointment"\."cancelledAt"\)/);
    const db = recDb(); await PURGE_STEPS.find((s) => s.id === 'appointmentMessagesErased').run(db, ctx);
    expect(db.calls[0].set).toEqual({ notes: null });
  });
  it('every person-linked appointment step honours legal holds, restriction (art. 18) and an open access request', async () => {
    for (const id of ['appointmentMessagesErased', 'appointmentsUnconfirmedAnonymised', 'appointmentsCancelledAnonymised', 'anonymisedAppointmentsCount', 'appointmentsStructureRecordAnonymised']) {
      const w = await whereOf(id);
      expect(w, id).toMatch(/"LegalHold" h WHERE h\.status = 'ACTIVE'/);
      expect(w, id).toMatch(/"requestType" = \$\d+ AND r\.status = 'ACTIVE'/);   // RESTRICT
      expect(w, id).toMatch(/"requestType" <> 'DELETE'/);   // open non-erasure request
    }
  });
  it('E11: the 90-day shared-copy deletion skips copies followed by an organization; the redaction step handles those', async () => {
    expect(await whereOf('deletedDiagnosticsCount')).toMatch(/NOT \(EXISTS \(SELECT 1 FROM "ProCase" pc/);
    const r = await whereOf('diagnosticsRedactedWithFollowUp');
    expect(r).not.toMatch(/NOT \(EXISTS \(SELECT 1 FROM "ProCase" pc/);
    expect(r).toMatch(/\(EXISTS \(SELECT 1 FROM "ProCase" pc[\s\S]*NOT \("SharedDiagnostic"\."results" \? '_redacted'\)/);
  });
  it('E10: consents of an erased person go 12 months after the erasure, only when the account is gone', async () => {
    const w = await whereOf('consentLogsAfterErasureDeleted');
    expect(w).toMatch(/r\."requestType" = 'DELETE' AND r\.status = 'COMPLETED'/);
    expect(w).toMatch(/NOT EXISTS \(SELECT 1 FROM "CitizenUser" u/);
  });
  it('E8 / E9: notices and conversations follow the anonymisation; failing push subscriptions after 30 days', async () => {
    expect(await whereOf('appointmentNoticesDeleted')).toMatch(/a\."beneficiaryName" = \$\d+\s+AND a\."citizenUserId" IS NULL/);
    expect(await whereOf('rdvConversationsDeleted')).toMatch(/COALESCE\("RdvConversation"\."lastMessageAt", "RdvConversation"\."createdAt"\) < \$/);
    expect(await whereOf('pushSubscriptionsFailingDeleted')).toMatch(/"PushSubscription"\."status" = \$\d+/);
  });
});

describe('R44 source pins', () => {
  it('no production module builds the purge handler with another policy', () => {
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(`${d}/${e.name}`)) : [`${d}/${e.name}`]));
    const users = ['api', 'src', 'scripts'].flatMap(walk).filter((f) => /\.(m?js|jsx|ts)$/.test(f) && !/\.test\./.test(f) && fs.readFileSync(f, 'utf8').includes('createGdprPurgeHandler'));
    expect(users).toEqual(['api/_handlers/cron/gdpr-purge.js']);
    expect(fs.readFileSync('api/_handlers/cron/gdpr-purge.js', 'utf8')).toMatch(/export default createGdprPurgeHandler\(\);/);
  });
});

describe('C3 6c — the scheduled dry run logs its counts (the only durable trace of a run that writes nothing)', () => {
  it('one info line with the reason and a number (or per-option numbers) per step id — no row, value or identifier', async () => {
    const lines = [];
    const spy = { ...log, info: (obj, msg) => lines.push({ obj, msg }) };
    const db = recDb();
    const { status, body } = await runGdprPurge({ database: db, env: {}, now: NOW, logger: spy });
    expect([status, body.reason]).toEqual([200, 'GDPR_PURGE_DISABLED']);
    const l = lines.find((x) => typeof x.msg === 'string' && x.msg.includes('dry run — counts only'));
    expect(l).toBeTruthy();
    expect(l.obj.reason).toBe('GDPR_PURGE_DISABLED');
    expect(Object.keys(l.obj.counts).sort()).toEqual(body.steps.map((s) => s.id).sort());
    expect(l.obj.counts.unverifiedAccountsDeleted).toBe(3);
    for (const v of Object.values(l.obj.counts)) {
      expect(v === null || typeof v === 'number' || (typeof v === 'object' && Object.values(v).every((n) => typeof n === 'number'))).toBe(true);
    }
    expect(writes(db)).toEqual([]);
  });
});
