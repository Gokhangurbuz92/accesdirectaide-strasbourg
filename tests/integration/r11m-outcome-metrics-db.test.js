/**
 * R11-M on REAL PostgreSQL — directive 01 §13 acceptance scenario 7 (metrics fixtures) and directive 03 §13 / §17, with EXACT expected counts:
 * repeated records, several needs and episodes, a transferred referral (one chain, two referrals), accepted ≠ completed ≠ received, partial outcome,
 * professional / person disagreement, no response, actual closure reasons, Europe/Paris period boundaries (23:30 / 00:30 on the last / first day),
 * unknown values, respondents vs eligible, small-cell suppression (k = 5) and its complement, ABS CSV (formula-safe, no personal data, complete periods
 * only, repeated exports identical), territory aggregates (published cell from 4 organisations, masked otherwise, no time slicing), tenant isolation
 * and the managers-only rule. The fixtures are written directly (append-only tables accept INSERT); every row is synthetic and deleted afterwards.
 * Owner decision 02/12/2026 §1: k = 5 DISTINCT people (an appointment without an account is one unidentified person), protected JSON breakdowns,
 * the running month protected like an export, ABS of the last complete quarter only (2026-T4 at 15 Jan 2027), administrators only, unit scope.
 * Fixed clock: now = 2026-12-01T10:00:00Z → « last complete month » = November 2026 in Paris = [2026-10-31T23:00Z, 2026-11-30T23:00Z).
 */
import crypto from 'node:crypto';
import { vi, afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';

vi.mock('../../api/_utils/pro-rdv-rate-limit.js', () => ({ enforceProRdvRateLimit: vi.fn().mockResolvedValue({ allowed: true }) }));
vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1'), getRateLimitStatus: vi.fn().mockReturnValue(429) }));
vi.mock('@sentry/node', () => ({ captureException: vi.fn(), default: { captureException: vi.fn() } }));

const hasDatabase = !!process.env.DATABASE_URL;
const T = Date.now().toString(36);
const NOW = new Date('2026-12-01T10:00:00Z');
const S = { M: `r11mM-M-${T}`, N1: `r11mM-N1-${T}`, N2: `r11mM-N2-${T}`, N3: `r11mM-N3-${T}`, X: `r11mM-X-${T}` };
const U = { mAdm: `r11mM-ma-${T}`, mPro: `r11mM-mp-${T}`, mGone: `r11mM-mg-${T}`, n1: `r11mM-n1-${T}`, n2: `r11mM-n2-${T}`, n3: `r11mM-n3-${T}`, xAdm: `r11mM-xa-${T}` };
const C = Array.from({ length: 8 }, (_, i) => `r11mM-c${i}-${T}`);   // c0 = a case without an account owner
const NAME = `Dominique Fixture ${T}`;
const id = () => crypto.randomUUID();
const ts = (s) => new Date(s);
const mk = () => ({ statusCode: 200, body: null, headers: {}, status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; }, send(d) { this.body = d; return this; }, setHeader(k, v) { this.headers[k] = v; }, end() { return this; } });

describe.skipIf(!hasDatabase)('R11-M — outcome measurement (real DB, exact fixtures)', () => {
  let db; let OM; let auth; let H; let pil;
  const caseOf = {}; const dossierOf = {}; const ep = {};
  const m = (p, mid) => p.rows.find((r) => r.id === mid);
  const ctxM = { userId: U.mAdm, structureId: S.M, role: 'structure_admin' };

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    OM = await import('../../api/_services/outcome-metrics.js'); auth = await import('../../api/_utils/auth.js');
    H = { pilotage: (await import('../../api/_handlers/pro/pilotage.js')).default, legalBasis: (await import('../../api/_handlers/pro/legal-basis.js')).default };
    const { GUEST_DECOY_NAME } = await import('../../api/_utils/rdv-guest-decoy.js');
    const x = (q) => db.execute(q);
    for (const s of Object.values(S)) await x(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, verification_status, "updatedAt", "createdAt")
      VALUES (${s}, ${'Fixture ' + s}, ${s}, 'Association', '1 rue Fixture', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['tout_public'], ARRAY['social'], 'actif', 'VERIFIED', NOW(), NOW())`);
    const pu = (uid, st, role, status = 'active') => x(sql`INSERT INTO "ProUser" (id, email, password_hash, role, status, "structureId", "notificationEmailEnabled", "updatedAt") VALUES (${uid}, ${uid + '@example.test'}, 'x', ${role}, ${status}, ${st}, false, NOW())`);
    await pu(U.mAdm, S.M, 'STRUCTURE_ADMIN'); await pu(U.mPro, S.M, 'PRO'); await pu(U.mGone, S.M, 'PRO', 'disabled');
    await pu(U.n1, S.N1, 'PRO'); await pu(U.n2, S.N2, 'PRO'); await pu(U.n3, S.N3, 'PRO'); await pu(U.xAdm, S.X, 'STRUCTURE_ADMIN');
    // eight dossiers and cases in M (c0 has no account owner)
    for (let i = 0; i < 8; i += 1) {
      const owner = i === 0 ? null : C[i];
      if (owner) await x(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES (${owner}, ${owner + '@example.test'}, 'x', NOW(), NOW())`);
      dossierOf[i] = `r11mM-d${i}-${T}`; caseOf[i] = `r11mM-k${i}-${T}`;
      await x(sql`INSERT INTO "SharedDiagnostic" (id, "expiresAt", situation, results, "viewCount", "subjectType", "ownerCitizenId") VALUES (${dossierOf[i]}, NOW() + interval '60 days', '{}'::jsonb, '{}'::jsonb, 0, 'CASE_ANCHOR', ${owner})`);
    }
    const status = { 0: 'CLOSED', 1: 'IN_PROGRESS', 2: 'IN_PROGRESS', 3: 'CLOSED', 4: 'IN_PROGRESS', 5: 'CLOSED', 6: 'CLOSED', 7: 'CLOSED' };
    const assignee = { 1: U.mPro, 2: U.mGone };
    for (let i = 0; i < 8; i += 1) await x(sql`INSERT INTO "ProCase" (id, "sharedDiagnosticId", "structureId", status, "assigneeProUserId", "closedAt", "updatedAt") VALUES (${caseOf[i]}, ${dossierOf[i]}, ${S.M}, ${status[i]}, ${assignee[i] || null}, ${status[i] === 'CLOSED' ? ts('2026-11-25T10:00:00Z') : null}, NOW())`);
    const epi = async (name, i, seq, kind, st, { opened = '2026-09-01T10:00:00Z', closed = null, reason = null, prev = null, accepted = false } = {}) => {
      ep[name] = `r11mM-${name}-${T}`;
      await x(sql`INSERT INTO "ProCaseEpisode" (id, "structureId", "caseId", sequence, kind, status, "previousEpisodeId", "citizenDecision", "citizenDecisionAt", "openedAt", "closedAt", "closureReasonCode", "updatedAt")
        VALUES (${ep[name]}, ${S.M}, ${caseOf[i]}, ${seq}, ${kind}, ${st}, ${prev}, ${accepted ? 'ACCEPTED' : 'NOT_ASKED'}, ${accepted ? ts(opened) : null}, ${ts(opened)}, ${closed ? ts(closed) : null}, ${reason}, NOW())`);
    };
    await epi('E1', 1, 1, 'ONGOING', 'CLOSED', { closed: '2026-11-30T22:30:00Z', reason: 'GOALS_MET' });          // Paris 30 Nov 23:30 → November
    await epi('E11', 1, 2, 'FOLLOW_UP', 'PAUSED', { opened: '2026-12-01T08:00:00Z', accepted: true });
    await epi('E2', 2, 1, 'FOLLOW_UP', 'CLOSED', { closed: '2026-11-30T23:30:00Z', reason: 'GOALS_MET' });        // Paris 1 Dec 00:30 → NOT November
    await epi('E10', 2, 2, 'ONGOING', 'ACTIVE', { opened: '2026-10-01T08:00:00Z', accepted: true });
    await epi('E3', 3, 1, 'FOLLOW_UP', 'CLOSED', { closed: '2026-10-31T22:30:00Z', reason: 'NO_RESPONSE' });       // Paris 31 Oct 23:30 → October
    await epi('E4', 3, 2, 'FOLLOW_UP', 'CLOSED', { opened: '2026-11-01T10:00:00Z', closed: '2026-11-01T11:00:00Z', reason: 'NO_RESPONSE', prev: ep.E3 });   // reopened, November
    await epi('E5', 4, 1, 'ONGOING', 'CLOSED', { closed: '2026-11-10T10:00:00Z', reason: 'CITIZEN_WITHDREW' });
    await epi('E12', 4, 2, 'FOLLOW_UP', 'PROPOSED', { opened: '2026-11-25T10:00:00Z' });
    await epi('E6', 5, 1, 'FOLLOW_UP', 'CLOSED', { closed: '2026-11-12T10:00:00Z', reason: 'GOALS_PARTLY_MET' });
    await epi('E7', 6, 1, 'ONE_OFF', 'CLOSED', { closed: '2026-11-15T10:00:00Z', reason: 'ONE_OFF_DONE' });
    await epi('E8', 7, 1, 'FOLLOW_UP', 'CLOSED', { closed: '2026-11-20T10:00:00Z', reason: 'MOVED_AWAY' });
    await epi('E9', 0, 1, 'ONE_OFF', 'CLOSED', { closed: '2026-11-21T10:00:00Z', reason: 'INFORMATION_PROVIDED' });
    // observations (append-only; corrections are rows)
    const obs = async (i, e, dim, value, source, at, { goal = null, ref = null, corr = null } = {}) => {
      const oid = id();
      await x(sql`INSERT INTO "OutcomeObservation" (id, "structureId", "caseId", "episodeId", "goalKey", dimension, "valueCode", source, "sourceRef", "definitionVersion", "observedAt", "correctionOfId", "correctionReasonCode")
        VALUES (${oid}, ${S.M}, ${caseOf[i]}, ${e ? ep[e] : null}, ${goal}, ${dim}, ${value}, ${source}, ${ref}, 'r11b.1', ${ts(at)}, ${corr}, ${corr ? 'WRONG_STATUS' : null})`);
      return oid;
    };
    const G = (n) => `goal-${n}-${T}`.slice(0, 64);
    // E1: two needs; g1 professional ACHIEVED vs person NOT_ACHIEVED (disagreement); g2 professional UNKNOWN, person PARTLY
    await obs(1, 'E1', 'GOAL_ACHIEVEMENT', 'ACHIEVED', 'PROFESSIONAL', '2026-11-30T22:30:00Z', { goal: G(1) });
    await obs(1, 'E1', 'GOAL_ACHIEVEMENT', 'UNKNOWN', 'PROFESSIONAL', '2026-11-30T22:30:00Z', { goal: G(2) });
    await obs(1, 'E1', 'GOAL_ACHIEVEMENT', 'NOT_ACHIEVED', 'CITIZEN', '2026-11-30T22:40:00Z', { goal: G(1) });
    await obs(1, 'E1', 'GOAL_ACHIEVEMENT', 'PARTLY_ACHIEVED', 'CITIZEN', '2026-11-30T22:41:00Z', { goal: G(2) });
    // E6: g3 professional NOT_ACHIEVED corrected to PARTLY_ACHIEVED; the person agrees
    const wrong = await obs(5, 'E6', 'GOAL_ACHIEVEMENT', 'NOT_ACHIEVED', 'PROFESSIONAL', '2026-11-12T10:00:00Z', { goal: G(3) });
    await obs(5, 'E6', 'GOAL_ACHIEVEMENT', 'PARTLY_ACHIEVED', 'PROFESSIONAL', '2026-11-13T10:00:00Z', { goal: G(3), corr: wrong });
    await obs(5, 'E6', 'GOAL_ACHIEVEMENT', 'PARTLY_ACHIEVED', 'CITIZEN', '2026-11-14T10:00:00Z', { goal: G(3) });
    // E9 (no account owner): g4 professional ACHIEVED
    await obs(0, 'E9', 'GOAL_ACHIEVEMENT', 'ACHIEVED', 'PROFESSIONAL', '2026-11-21T10:00:00Z', { goal: G(4) });
    // the person's receipt: E1 twice (repeated record), E5 partly, E6 received then corrected to not received, E7 prefer not to say, E8 received, E4 none
    await obs(1, 'E1', 'CITIZEN_REPORTED_RECEIPT', 'RECEIVED', 'CITIZEN', '2026-11-26T10:00:00Z');
    await obs(1, 'E1', 'CITIZEN_REPORTED_RECEIPT', 'RECEIVED', 'CITIZEN', '2026-11-27T10:00:00Z');
    await obs(4, 'E5', 'CITIZEN_REPORTED_RECEIPT', 'PARTLY_RECEIVED', 'CITIZEN', '2026-11-11T10:00:00Z');
    const first = await obs(5, 'E6', 'CITIZEN_REPORTED_RECEIPT', 'RECEIVED', 'CITIZEN', '2026-11-12T12:00:00Z');
    await obs(5, 'E6', 'CITIZEN_REPORTED_RECEIPT', 'NOT_RECEIVED', 'CITIZEN', '2026-11-15T12:00:00Z', { corr: first });
    await obs(6, 'E7', 'CITIZEN_REPORTED_RECEIPT', 'PREFER_NOT_TO_SAY', 'CITIZEN', '2026-11-16T10:00:00Z');
    await obs(7, 'E8', 'CITIZEN_REPORTED_RECEIPT', 'RECEIVED', 'CITIZEN', '2026-11-21T10:00:00Z');
    // service delivered (observations in November): two; one in October excluded
    await obs(6, 'E7', 'SERVICE_DELIVERED', 'ONE_OFF_HELP_GIVEN', 'PROFESSIONAL', '2026-11-15T10:00:00Z');
    await obs(1, 'E1', 'SERVICE_DELIVERED', 'DELIVERED', 'PARTNER', '2026-11-20T10:00:00Z');
    await obs(3, 'E3', 'SERVICE_DELIVERED', 'DELIVERED', 'PROFESSIONAL', '2026-10-20T10:00:00Z');
    // démarches: c1 aide:x1 SUBMITTED_WITH_HELP then AWAITING_RESPONSE then GRANTED (official); c5 demarche:y1 SUBMITTED_BY_PERSON
    await obs(1, 'E1', 'APPLICATION', 'SUBMITTED_WITH_HELP', 'PROFESSIONAL', '2026-11-03T10:00:00Z', { ref: 'aide:x1' });
    await obs(1, 'E1', 'APPLICATION', 'AWAITING_RESPONSE', 'PROFESSIONAL', '2026-11-10T10:00:00Z', { ref: 'aide:x1' });
    await obs(1, 'E1', 'OFFICIAL_RESPONSE', 'GRANTED', 'OFFICIAL', '2026-11-25T10:00:00Z', { ref: 'aide:x1' });
    await obs(5, 'E6', 'APPLICATION', 'SUBMITTED_BY_PERSON', 'PROFESSIONAL', '2026-11-08T10:00:00Z', { ref: 'demarche:y1' });
    // goals: g5 ACTIVE without a due date on c2 (versions are rows: the latest counts)
    await x(sql`INSERT INTO "ProCaseGoal" (id, "structureId", "caseId", "episodeId", "goalKey", version, "labelSealed", status) VALUES (${id()}, ${S.M}, ${caseOf[2]}, ${ep.E10}, ${G(5)}, 1, 'v2:fixture', 'PROPOSED')`);
    await x(sql`INSERT INTO "ProCaseGoal" (id, "structureId", "caseId", "episodeId", "goalKey", version, "labelSealed", status) VALUES (${id()}, ${S.M}, ${caseOf[2]}, ${ep.E10}, ${G(5)}, 2, 'v2:fixture', 'ACTIVE')`);
    // tasks: overdue on the closed case c3, future on c1 (E10 on c2 has none → no next step), done on c4
    const task = (i, st, due, done = null) => x(sql`INSERT INTO "ProTask" (id, "structureId", "caseId", "taskTypeCode", "assigneeKind", "assigneeProUserId", status, priority, "dueAt", "completedAt", "updatedAt")
      VALUES (${id()}, ${S.M}, ${caseOf[i]}, 'FOLLOW_UP_CALL', 'PROFESSIONAL', ${U.mPro}, ${st}, 'NORMAL', ${ts(due)}, ${done ? ts(done) : null}, NOW())`);
    await task(3, 'OPEN', '2026-11-28T10:00:00Z'); await task(1, 'OPEN', '2026-12-10T10:00:00Z'); await task(4, 'DONE', '2026-11-20T10:00:00Z', '2026-11-19T10:00:00Z');
    // interventions: two held, one addendum (not a new intervention), one no-show
    const contact = (i, ch, att, at, corr = null) => { const cid = id(); return x(sql`INSERT INTO "ProCaseContact" (id, "structureId", "caseId", channel, "purposeCode", attendance, "occurredAt", "correctionOfContactId", "correctionReasonCode")
      VALUES (${cid}, ${S.M}, ${caseOf[i]}, ${ch}, 'FOLLOW_UP', ${att}, ${ts(at)}, ${corr}, ${corr ? 'WRONG_DATE' : null})`).then(() => cid); };
    await contact(1, 'IN_PERSON', 'HELD', '2026-11-05T10:00:00Z');
    const phone = await contact(2, 'PHONE', 'HELD', '2026-11-06T10:00:00Z');
    await contact(2, 'PHONE', 'HELD', '2026-11-06T11:00:00Z', phone);
    await contact(4, 'IN_PERSON', 'NO_SHOW', '2026-11-07T10:00:00Z');
    // appointments (service of M)
    const svc = `r11mM-svc-${T}`;
    await x(sql`INSERT INTO "ProRdvService" (id, "structureId", name, "durationMinutes", "updatedAt") VALUES (${svc}, ${S.M}, 'Accueil', 30, NOW())`);
    const appt = (st, at, name = 'Fixture') => x(sql`INSERT INTO "ProAppointment" (id, "structureId", "serviceId", "startAt", "endAt", status, "beneficiaryName", "updatedAt")
      VALUES (${id()}, ${S.M}, ${svc}, ${ts(at)}, ${new Date(ts(at).getTime() + 1800000)}, ${st}, ${name}, NOW())`);
    await appt('done', '2026-11-05T09:00:00Z'); await appt('done', '2026-11-06T09:00:00Z'); await appt('done', '2026-10-31T23:15:00Z');   // Paris 1 Nov 00:15 → November
    await appt('done', '2026-11-30T23:15:00Z');   // Paris 1 Dec → excluded
    await appt('no_show', '2026-11-07T09:00:00Z'); await appt('no_show', '2026-11-08T09:00:00Z'); await appt('booked', '2026-11-09T09:00:00Z');
    await appt('cancelled', '2026-11-10T09:00:00Z'); await appt('done', '2026-11-11T09:00:00Z', GUEST_DECOY_NAME);
    await appt('requested', '2026-12-05T09:00:00Z');
    // R11-H (AUD-219): a request waiting for the person's answer to a question or a proposal is still pending; a past one is not
    await appt('clarification_requested', '2026-12-05T10:00:00Z'); await appt('alternative_proposed', '2026-12-05T11:00:00Z'); await appt('reassignment_proposed', '2026-11-20T09:00:00Z');
    // absence of a member next week; none for the leaver
    await x(sql`INSERT INTO "ProTimeOff" (id, "structureId", "proUserId", "startAt", "endAt", "updatedAt") VALUES (${id()}, ${S.M}, ${U.mPro}, ${ts('2026-12-05T08:00:00Z')}, ${ts('2026-12-06T18:00:00Z')}, NOW())`);
    // referrals of M (pro family): R1 declined NO_CAPACITY → R2 follows it (one chain) accepted; R3 expired unanswered; R4 refused by the person;
    // R5 sent in October (Paris); R7 sent and unanswered past its due date; R6 received by M, unanswered past due
    const ref = async (rid, d, from, to, st, { created, sent = null, responded = null, due = null, closed = null, rc = null, prev = null }) => {
      await x(sql`INSERT INTO "Referral" (id, "sharedDiagnosticId", "fromStructureId", "toStructureId", "createdByProUserId", status, "reasonCode", "responseCode", "grantId", "citizenDecisionAt", "sentAt", "respondedAt", "dueAt", "closedAt", "createdAt", "updatedAt", "previousReferralId")
        VALUES (${rid}, ${dossierOf[d]}, ${from}, ${to}, ${from === S.M ? U.mPro : null}, ${st}, 'HOUSING', ${rc}, ${sent ? 'g-fixture' : null}, ${sent ? ts(sent) : null}, ${sent ? ts(sent) : null}, ${responded ? ts(responded) : null}, ${due ? ts(due) : null}, ${closed ? ts(closed) : null}, ${ts(created)}, NOW(), ${prev})`);
    };
    const ev = (rid, actor, from, to, at) => x(sql`INSERT INTO "ReferralEvent" (id, "referralId", "actorType", "fromStatus", "toStatus", "createdAt") VALUES (${id()}, ${rid}, ${actor}, ${from}, ${to}, ${ts(at)})`);
    const R = Object.fromEntries(['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7'].map((k) => [k, `r11mM-${k}-${T}`]));
    await ref(R.R1, 1, S.M, S.N1, 'DECLINED', { created: '2026-11-01T10:00:00Z', sent: '2026-11-02T10:00:00Z', responded: '2026-11-04T10:00:00Z', closed: '2026-11-04T10:00:00Z', rc: 'NO_CAPACITY' });
    await ev(R.R1, 'CITIZEN', 'PENDING_CITIZEN', 'SENT', '2026-11-02T10:00:00Z'); await ev(R.R1, 'RECEIVER', 'SENT', 'ACKNOWLEDGED', '2026-11-03T10:00:00Z'); await ev(R.R1, 'RECEIVER', 'ACKNOWLEDGED', 'DECLINED', '2026-11-04T10:00:00Z');
    await ref(R.R2, 1, S.M, S.N2, 'ACCEPTED', { created: '2026-11-05T10:00:00Z', sent: '2026-11-06T10:00:00Z', responded: '2026-11-08T10:00:00Z', prev: R.R1 });
    await ev(R.R2, 'CITIZEN', 'PENDING_CITIZEN', 'SENT', '2026-11-06T10:00:00Z'); await ev(R.R2, 'RECEIVER', 'SENT', 'ACCEPTED', '2026-11-08T10:00:00Z');
    await ref(R.R3, 2, S.M, S.N1, 'EXPIRED', { created: '2026-11-09T10:00:00Z', sent: '2026-11-10T10:00:00Z', due: '2026-11-15T10:00:00Z', closed: '2026-11-29T10:00:00Z' });
    await ev(R.R3, 'CITIZEN', 'PENDING_CITIZEN', 'SENT', '2026-11-10T10:00:00Z'); await ev(R.R3, 'SYSTEM', 'SENT', 'EXPIRED', '2026-11-29T10:00:00Z');
    await ref(R.R4, 3, S.M, S.N2, 'CANCELLED', { created: '2026-11-12T10:00:00Z', closed: '2026-11-13T10:00:00Z' });
    await ev(R.R4, 'CITIZEN', 'PENDING_CITIZEN', 'CANCELLED', '2026-11-13T10:00:00Z');
    await ref(R.R5, 4, S.M, S.N1, 'SENT', { created: '2026-10-30T10:00:00Z', sent: '2026-10-31T22:30:00Z', due: '2026-12-20T10:00:00Z' });
    await ref(R.R7, 5, S.M, S.N2, 'SENT', { created: '2026-11-25T10:00:00Z', sent: '2026-11-25T11:00:00Z', due: '2026-11-28T10:00:00Z' });
    await ref(R.R6, 6, S.N2, S.M, 'SENT', { created: '2026-11-20T10:00:00Z', sent: '2026-11-20T11:00:00Z', due: '2026-11-25T10:00:00Z' });
    // social family: S1 proposed 14 Nov, sent 15 Nov, acknowledged 16 Nov (24 h), accepted 18 Nov
    const S1 = `r11mM-S1-${T}`;
    await x(sql`INSERT INTO "SocialReferral" (id, "fromStructureId", "toStructureId", "createdByProUserId", "citizenId", status, "reasonCodes", "citizenDecisionAt", "consentChannel", "sentAt", "dueAt", "respondedAt", "createdAt", "updatedAt")
      VALUES (${S1}, ${S.M}, ${S.N1}, ${U.mPro}, ${C[7]}, 'ACCEPTED', '{HOUSING}'::text[], ${ts('2026-11-15T10:00:00Z')}, 'MON_ESPACE', ${ts('2026-11-15T10:00:00Z')}, ${ts('2026-11-25T10:00:00Z')}, ${ts('2026-11-18T10:00:00Z')}, ${ts('2026-11-14T10:00:00Z')}, NOW())`);
    const sev = (actor, from, to, at) => x(sql`INSERT INTO "SocialReferralEvent" (id, "referralId", "actorType", "fromStatus", "toStatus", "createdAt") VALUES (${id()}, ${S1}, ${actor}, ${from}, ${to}, ${ts(at)})`);
    await sev('CITIZEN', 'PENDING_CITIZEN', 'SENT', '2026-11-15T10:00:00Z'); await sev('RECEIVER', 'SENT', 'ACKNOWLEDGED', '2026-11-16T10:00:00Z'); await sev('RECEIVER', 'SENT', 'ACCEPTED', '2026-11-18T10:00:00Z');
    pil = await OM.structurePilotage(ctxM, { period: 'month' }, { db, now: NOW });
  }, 120000);

  afterAll(async () => {
    if (!db) return;
    const sts = sql.join(Object.values(S).map((s) => sql`${s}`), sql`, `);
    await db.execute(sql`DELETE FROM "SocialReferral" WHERE "fromStructureId" IN (${sts})`);
    await db.execute(sql`DELETE FROM "Referral" WHERE "fromStructureId" IN (${sts})`);
    await db.execute(sql`DELETE FROM "SharedDiagnostic" WHERE id LIKE ${'r11mM-d%-' + T}`);
    await db.execute(sql`DELETE FROM "ProAppointment" WHERE "structureId" IN (${sts})`);
    await db.execute(sql`DELETE FROM "ProRdvService" WHERE "structureId" IN (${sts})`);
    await db.execute(sql`DELETE FROM "ProTimeOff" WHERE "structureId" IN (${sts})`);
    await db.execute(sql`DELETE FROM "ProTask" WHERE "structureId" IN (${sts})`);
    await db.execute(sql`DELETE FROM "ProAuditLog" WHERE "structureId" IN (${sts})`).catch(() => {});
    await db.execute(sql`DELETE FROM "ProUser" WHERE "structureId" IN (${sts})`);
    await db.execute(sql`DELETE FROM "Structure" WHERE id IN (${sts})`);
    await db.execute(sql`DELETE FROM "CitizenUser" WHERE id LIKE ${'r11mM-c%-' + T}`);
  });

  it('the period is November 2026 in Paris time, complete', () => {
    expect(pil.ok, JSON.stringify(pil)).toBe(true);
    expect(pil.period).toMatchObject({ kind: 'month', label: '2026-11', from: '2026-10-31T23:00:00.000Z', to: '2026-11-30T23:00:00.000Z', timeZone: 'Europe/Paris', complete: true });
    expect(pil.rows.every((r) => pil.definitions[r.id])).toBe(true);
  });

  it('operations (current state at now): exact counts, people within the structure, the departed assignee counted as unassigned', () => {
    const v = (k) => m(pil, k).value;
    expect([v('ops.active_accompaniments'), v('ops.paused_accompaniments'), v('ops.proposals_awaiting_person'), v('ops.people_with_live_accompaniment')]).toEqual([1, 1, 1, 2]);
    expect([v('ops.active_professionals'), v('ops.unassigned_live_cases'), v('ops.tasks_open'), v('ops.tasks_overdue'), v('ops.requests_pending'), v('ops.upcoming_absences')]).toEqual([2, 2, 2, 1, 3, 1]);   // AUD-219: 1 → 3 (all pending states)
    expect([v('ops.referrals_unanswered_sent'), v('ops.referrals_unanswered_received'), v('ops.referrals_follow_up_needed')]).toEqual([1, 1, 1]);
    // owner decision 02/12/2026: every breakdown of the JSON view is protected — one referral (and the zero beside it) cannot be shown by family
    expect(m(pil, 'ops.referrals_unanswered_sent').breakdown).toEqual({ pro: null, social: null });
    expect(pil.classification).toBe('INTERNAL_RESTRICTED');
  });

  it('attendance: November in Paris time; decoys and cancelled excluded; unknown shown apart; the rate only among recorded', () => {
    expect([m(pil, 'att.appointments_past').value, m(pil, 'att.attended').value, m(pil, 'att.no_show').value, m(pil, 'att.not_recorded').value]).toEqual([6, 3, 2, 1]);
    expect(m(pil, 'att.appointments_past').note).toEqual({ cancelled: 1 });
    // the fixture appointments name no account: one unidentified « person » — the rate needs 5 DISTINCT people among the recorded ones
    expect(m(pil, 'att.attendance_rate')).toMatchObject({ value: null, denominator: 5, withheldBelow: 5 });
    expect(m(pil, 'att.interventions_held')).toMatchObject({ value: 2, breakdown: { IN_PERSON: null, PHONE: null } });
  });

  it('referrals: proposed ≠ sent ≠ acknowledged ≠ accepted; a transferred referral is one chain; unanswered never get a duration', () => {
    const r = (k) => m(pil, k);
    // totals are the structure's internal counts; the family breakdowns count DISTINCT people (5 pro proposals = 4 people) and are masked
    expect(r('ref.out.proposed')).toMatchObject({ value: 6, breakdown: { pro: null, social: null } });
    expect(r('ref.out.sent')).toMatchObject({ value: 5, breakdown: { pro: null, social: null } });
    expect(r('ref.out.acknowledged').value).toBe(3);
    expect(r('ref.out.accepted').value).toBe(2);
    expect(r('ref.out.declined')).toMatchObject({ value: 1, breakdown: { NO_CAPACITY: null } });
    expect(r('ref.out.expired').value).toBe(1);
    expect(r('ref.out.completed_declared').value).toBe(0);
    expect(r('ref.out.refused_or_withdrawn').value).toBe(1);
    expect(r('ref.out.chains').value).toBe(4);   // R1+R2, R3, R7, S1
    expect(r('ref.in.received').value).toBe(1); expect(r('ref.in.accepted').value).toBe(0);
    expect(r('ref.reply_hours')).toMatchObject({ value: { n: 3, median: null, p90: null }, note: { unanswered: 2 } });
  });

  it('outcomes: closures by real reason, reopening, interruptions; goals per source with disagreement kept; the person’s answers with respondents and eligible apart', () => {
    expect(m(pil, 'out.episodes_closed')).toMatchObject({ value: 7, breakdown: { GOALS_MET: null, NO_RESPONSE: null, CITIZEN_WITHDREW: null, GOALS_PARTLY_MET: null, ONE_OFF_DONE: null, MOVED_AWAY: null, INFORMATION_PROVIDED: null } });
    expect(m(pil, 'out.episodes_closed').breakdownMasked).toHaveLength(7);
    expect(Object.values(m(pil, 'out.interruptions').breakdown).every((x) => x === null)).toBe(true);   // three people: the zeros beside them are masked too
    expect(m(pil, 'out.episodes_reopened').value).toBe(1);
    expect(m(pil, 'out.interruptions').value).toBe(3);
    expect(m(pil, 'out.goal_achievement_professional')).toMatchObject({ value: 4, denominator: 4, breakdown: { ACHIEVED: null, UNKNOWN: null, PARTLY_ACHIEVED: null } });
    expect(m(pil, 'out.goal_achievement_citizen').respondents).toMatchObject({ eligible: 3, respondents: 3, nonRespondents: 0, withheld: true, cells: null });
    expect(m(pil, 'out.goal_disagreement')).toMatchObject({ value: null, denominator: 2, withheldBelow: 5 });
    expect(m(pil, 'out.citizen_receipt').respondents).toEqual({ eligible: 6, respondents: 5, nonRespondents: 1, withheld: false,
      cells: { RECEIVED: null, PARTLY_RECEIVED: null, NOT_RECEIVED: null, PREFER_NOT_TO_SAY: null },
      shareOfRespondents: { RECEIVED: null, PARTLY_RECEIVED: null, NOT_RECEIVED: null, PREFER_NOT_TO_SAY: null }, shareOfEligible: { RECEIVED: null, PARTLY_RECEIVED: null, NOT_RECEIVED: null, PREFER_NOT_TO_SAY: null } });
    expect(m(pil, 'out.citizen_feedback').respondents).toMatchObject({ eligible: 6, respondents: 0, withheld: true });
    expect(m(pil, 'out.service_delivered')).toMatchObject({ value: 2, breakdown: { 'ONE_OFF_HELP_GIVEN·PROFESSIONAL': null, 'DELIVERED·PARTNER': null } });
    expect(m(pil, 'out.applications')).toMatchObject({ value: 2, breakdown: { AWAITING_RESPONSE: null, SUBMITTED_BY_PERSON: null } });
    expect(m(pil, 'out.official_responses')).toMatchObject({ value: 1, breakdown: { GRANTED: null } });
    expect(m(pil, 'q.outcome_unknown')).toMatchObject({ value: 1, denominator: 4 });
    // unknown / unconfirmed, next to what is known: the service of E7 is the only one observed on a closed episode (E1's was recorded by the partner
    // on 20 Nov, also on E1 → known); the receipt is stated for E1, E5, E6, E8 — never inferred from the démarche of c1 or the official GRANTED
    expect(m(pil, 'q.service_unknown')).toMatchObject({ value: 5, denominator: 7 });
    expect(m(pil, 'q.receipt_unconfirmed')).toMatchObject({ value: 3, denominator: 7 });
    // closure ≠ resolved: no « success » figure anywhere
    expect(pil.rows.some((r) => /success|resolved|helped/i.test(r.id))).toBe(false);
  });

  it('quality suggestions and the backup managers', () => {
    expect([m(pil, 'q.live_without_next_step').value, m(pil, 'q.closed_with_open_tasks').value, m(pil, 'q.goals_without_due_date').value, m(pil, 'q.backup_managers').value]).toEqual([1, 1, 1, 1]);
  });

  it('managers only; a member gets their own caseload; another tenant sees none of these facts', async () => {
    expect(await OM.structurePilotage({ userId: U.mPro, structureId: S.M, role: 'pro' }, { period: 'month' }, { db, now: NOW })).toMatchObject({ status: 403, code: 'PILOTAGE_MANAGERS_ONLY' });
    const own = await OM.caseload({ userId: U.mPro, structureId: S.M, role: 'pro' }, { db, now: NOW });
    expect(own.rows.find((r) => r.id === 'caseload.assigned_live_cases').value).toBe(1);
    expect(own.rows.find((r) => r.id === 'caseload.tasks_overdue').value).toBe(1);
    const x = await OM.structurePilotage({ userId: U.xAdm, structureId: S.X, role: 'structure_admin' }, { period: 'month' }, { db, now: NOW });
    for (const k of ['ops.active_accompaniments', 'out.episodes_closed', 'ref.out.sent', 'att.appointments_past', 'ops.tasks_open']) expect(m(x, k).value, k).toBe(0);
    expect(x.stalledReferrals).toEqual([]);
    expect(await OM.caseload({ userId: U.mPro, structureId: S.X, role: 'pro' }, { db, now: NOW })).toMatchObject({ status: 403 });
  });

  it('owner decision 02/12/2026 §1: a unit manager reads the aggregates of their units only (never the structure), never the stalled items of another unit, never the ABS', async () => {
    const mgr = `r11mM-mm-${T}`; const unit = `r11mM-u-${T}`;
    await db.execute(sql`INSERT INTO "ProUser" (id, email, password_hash, role, status, "structureId", "notificationEmailEnabled", "updatedAt") VALUES (${mgr}, ${mgr + '@example.test'}, 'x', 'PRO', 'active', ${S.M}, false, NOW())`);
    await db.execute(sql`INSERT INTO "OrgUnit" (id, "structureId", kind, name, "updatedAt") VALUES (${unit}, ${S.M}, 'TEAM', 'Équipe B', NOW())`);
    await db.execute(sql`INSERT INTO "OrgUnitMember" (id, "structureId", "orgUnitId", "proUserId", "roleInUnit", "validFrom", "updatedAt") VALUES (${unit + '-m'}, ${S.M}, ${unit}, ${mgr}, 'MANAGER', '2026-01-01T00:00:00Z', NOW())`);
    try {
      const admin = await OM.structurePilotage(ctxM, { period: 'month' }, { db, now: NOW });
      const ofMPro = admin.stalledReferrals.filter((x) => x.side === 'SENDER').map((x) => x.referralId);   // referrals proposed by mPro (not in the manager's unit)
      expect(ofMPro.length, JSON.stringify(admin.stalledReferrals)).toBeGreaterThan(0);
      expect(admin).toMatchObject({ stalledScope: 'STRUCTURE', scope: 'STRUCTURE', absExport: true });
      const mine = await OM.structurePilotage({ userId: mgr, structureId: S.M, role: 'pro' }, { period: 'month' }, { db, now: NOW });
      expect(mine.ok, JSON.stringify(mine)).toBe(true);
      expect(mine).toMatchObject({ stalledScope: 'UNITS', scope: 'UNITS', absExport: false, classification: 'INTERNAL_RESTRICTED' });
      expect(mine.stalledReferrals.some((x) => ofMPro.includes(x.referralId))).toBe(false);
      expect(mine.stalledReferrals.some((x) => x.responsible?.kind === 'MEMBER')).toBe(false);
      expect(JSON.stringify(admin)).not.toContain('ownerProUserId');
      // the unit holds the manager only: none of mPro's cases, tasks, appointments or referrals is counted; one active professional (themself)
      const v = (k) => m(mine, k).value;
      expect([v('ops.active_professionals'), v('ops.tasks_open'), v('ops.active_accompaniments'), v('ops.upcoming_absences'), v('ref.out.sent'), v('out.episodes_closed'), v('att.appointments_past')])
        .toEqual([1, 0, 0, 0, 0, 0, 0]);
      expect(v('ops.referrals_follow_up_needed')).toBeLessThan(m(admin, 'ops.referrals_follow_up_needed').value + 1);
      for (const k of ['ref.in.received', 'req.received', 'ops.waitlist_open']) expect(m(mine, k), k).toMatchObject({ value: null, status: 'NOT_MEASURED_IN_SCOPE' });
      expect(await OM.absCsv({ userId: mgr, structureId: S.M, role: 'pro' }, {}, { db, now: NOW })).toMatchObject({ status: 403, code: 'PILOTAGE_ABS_ADMINS_ONLY' });
    } finally {
      await db.execute(sql`DELETE FROM "OrgUnitMember" WHERE id = ${unit + '-m'}`); await db.execute(sql`DELETE FROM "OrgUnit" WHERE id = ${unit}`);
      await db.execute(sql`DELETE FROM "ProUser" WHERE id = ${mgr}`);
    }
  });

  it('the running month is protected like an export (polling it twice must not give a difference)', async () => {
    const mtd = await OM.structurePilotage(ctxM, { period: 'month_to_date' }, { db, now: NOW });
    expect(mtd.period).toMatchObject({ kind: 'month_to_date', complete: false });
    expect(m(mtd, 'out.episodes_closed')).toMatchObject({ value: null, withheldBelow: 5 });   // E2, closed 1 Dec 00:30 Paris: one person
    expect(mtd.protection).toMatchObject({ runningPeriodProtected: true });
  });

  it('ABS CSV: the last complete quarter only, k DISTINCT people per cell, linked totals and complements, ANONYMOUS_AGGREGATE, formula-safe, no personal data, repeatable', async () => {
    // 15 Jan 2027 → 2026-T4 = [2026-09-30T22:00Z, 2026-12-31T23:00Z): October, November and the December fixtures
    const NOW_Q = new Date('2027-01-15T10:00:00Z');
    const a = await OM.absCsv(ctxM, {}, { db, now: NOW_Q });
    expect(a.ok, JSON.stringify(a)).toBe(true);
    expect(a.period).toMatchObject({ kind: 'quarter', label: '2026-T4', complete: true });
    const lines = a.csv.replace(/^\uFEFF/, '').trim().split('\r\n');
    expect(lines[0]).toBe('schema,indicateur,version,unite,debut,fin,fuseau,detail,valeur,denominateur,statut,classification');
    for (const l of lines.slice(1)) expect(l.split(',').at(-1)).toBe('ANONYMOUS_AGGREGATE');
    const find = (ind, detail) => lines.find((l) => l.split(',')[1] === ind && l.split(',')[7] === detail)?.split(',');
    // nine closures of eight distinct people (c3 closed twice): published; every reason cell is masked, never « <5 »
    expect(find('out.episodes_closed', 'total').slice(8, 11)).toEqual(['9', '', 'PUBLIE']);
    expect(find('out.episodes_closed', 'GOALS_MET').slice(8, 11)).toEqual(['', '', 'MASQUE']);
    expect(a.csv).not.toContain('<5');
    // seven past appointments, but no account behind any of them: one unidentified person — masked although 7 ≥ 5 events, with all its parts
    expect(find('att.appointments_past', 'total').slice(8, 11)).toEqual(['', '', 'MASQUE']);
    for (const id of ['att.attended', 'att.no_show', 'att.not_recorded']) expect(find(id, 'total')[10], id).toBe('MASQUE');
    // six referrals sent to five distinct people: published; accepted / declined / expired / still pending can't all be shown (linked total)
    expect(find('ref.out.sent', 'total').slice(8, 11)).toEqual(['6', '', 'PUBLIE']);
    for (const id of ['ref.out.accepted', 'ref.out.declined', 'ref.out.expired']) expect(find(id, 'total')[10], id).toBe('MASQUE');
    // five chains for six referrals: « sent − chains » would give the one follow-up — the chains are masked
    expect(find('ref.out.chains', 'total')[10]).toBe('MASQUE');
    // the interruption reasons are closure cells: masked with them
    expect(find('out.interruptions', 'total').slice(8, 11)).toEqual(['', '', 'MASQUE']);
    expect(lines.filter((l) => l.split(',')[1] === 'out.interruptions')).toHaveLength(1);
    for (const l of lines.slice(1)) for (const c of l.split(',')) expect(/^[=+\-@\t\r]/.test(c), c).toBe(false);
    for (const secret of [...C, NAME, U.mPro, S.M, 'Fixture', 'example.test']) expect(a.csv).not.toContain(secret);
    expect(a.csv).not.toMatch(/,(ops|q|caseload)\./);   // current-state operations and the quality list are not exported
    expect((await OM.absCsv(ctxM, { period: 'quarter' }, { db, now: NOW_Q })).csv).toBe(a.csv);
    // differencing: one time grain only — a month, a year or the running month is refused
    for (const period of ['month', 'year', 'month_to_date']) expect(await OM.absCsv(ctxM, { period }, { db, now: NOW_Q }), period).toMatchObject({ status: 400, code: 'ABS_QUARTER_ONLY' });
    expect(await OM.absCsv({ userId: U.mPro, structureId: S.M, role: 'pro' }, {}, { db, now: NOW_Q })).toMatchObject({ status: 403 });
  });

  it('the ABS export is journalised before it leaves (365-day AuditLog row: who, quarter, lines — no figure)', async () => {
    const out = await OM.exportAbs(ctxM, {}, '203.0.113.7', { db, now: new Date('2027-01-15T10:00:00Z') });
    expect(out.ok).toBe(true);
    const [j] = (await db.execute(sql`SELECT details FROM "AuditLog" WHERE action = 'PILOTAGE_ABS_EXPORTED' AND actor_id = ${U.mAdm} ORDER BY "timestamp" DESC LIMIT 1`)).rows;
    expect(j.details).toMatchObject({ period: '2026-T4', rows: out.rows, classification: 'ANONYMOUS_AGGREGATE', structureId: S.M });
    await db.execute(sql`DELETE FROM "AuditLog" WHERE action = 'PILOTAGE_ABS_EXPORTED' AND actor_id = ${U.mAdm}`);
  });

  it('the route: query allowlist, managers only, ABS administrators and quarter only, CSV headers (capability open in the LAB)', async () => {
    const tok = (uid, st, role) => auth.signProToken({ id: uid, email: `${uid}@example.test`, structureId: st, role });
    const get = async (uid, st, role, query) => { const r = mk(); await H.pilotage({ method: 'GET', url: '/api/pro/pilotage', query, headers: { host: 'localhost', authorization: `Bearer ${tok(uid, st, role)}` } }, r); return r; };
    // R12 (owner decision 02/12/2026, D-2026-12-02-01): no Pilotage before the structure's own legal-basis declaration — refused for every view and the export
    for (const query of [{ view: 'structure', period: 'quarter' }, { view: 'caseload' }, { format: 'abs', period: 'quarter' }]) {
      const r = await get(U.mAdm, S.M, 'STRUCTURE_ADMIN', query);
      expect([r.statusCode, r.body?.error], JSON.stringify(query)).toEqual([403, 'LEGAL_BASIS_NOT_RECORDED']);
    }
    // the structure administrator records it through the route (member cannot; no ADA approval)
    const { LEGAL_BASIS_TEXT_VERSION, STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION, ANNEX_2E_VERSION } = await import('../../src/config/legalBasis.js');   // D0303: with the acceptance of conditions v12 + annex 2E
    const declare = async (uid, role) => { const r = mk(); await H.legalBasis({ method: 'POST', url: '/api/pro/legal-basis', body: { capability: 'pro.outcome_measurement', legalBasis: 'e', confirmTextVersion: LEGAL_BASIS_TEXT_VERSION, conditionsVersion: STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION, annexVersion: ANNEX_2E_VERSION }, headers: { host: 'localhost', authorization: `Bearer ${tok(uid, S.M, role)}` } }, r); return r; };
    expect((await declare(U.mPro, 'PRO')).statusCode, 'a member cannot declare').toBe(403);
    // RC-05: the accepted terms are in force only with the approved legal set putting conditions-structures v12 in force (explicit, around the recording)
    vi.stubEnv('VITE_LEGAL_DOCS_APPROVED_VERSION', (await import('../../src/config/legal-drafts.js')).LEGAL_DRAFTS_STRUCTURES_V13);
    const d = await declare(U.mAdm, 'STRUCTURE_ADMIN');
    vi.unstubAllEnvs();
    expect(d.statusCode, JSON.stringify(d.body)).toBe(201);
    expect((await get(U.mAdm, S.M, 'STRUCTURE_ADMIN', { view: 'structure', period: 'quarter' })).statusCode).toBe(200);
    expect((await get(U.mAdm, S.M, 'STRUCTURE_ADMIN', { view: 'structure', caseId: 'x' })).statusCode).toBe(400);
    expect((await get(U.mPro, S.M, 'PRO', { view: 'structure' })).statusCode).toBe(403);
    expect((await get(U.mPro, S.M, 'PRO', { view: 'caseload' })).statusCode).toBe(200);
    expect((await get(U.mAdm, S.M, 'STRUCTURE_ADMIN', { format: 'abs', period: 'month' })).statusCode).toBe(400);
    expect((await get(U.mPro, S.M, 'PRO', { format: 'abs' })).statusCode).toBe(403);
    const csv = await get(U.mAdm, S.M, 'STRUCTURE_ADMIN', { format: 'abs', period: 'quarter' });
    expect(csv.statusCode).toBe(200); expect(csv.headers['Content-Type']).toMatch(/text\/csv/); expect(csv.headers['Content-Disposition']).toMatch(/^attachment; filename="indicateurs-abs-[0-9A-Za-z-]+\.csv"$/);
    const { closedCapabilityOfRoute } = await import('../../api/_utils/capabilities.js');
    expect(closedCapabilityOfRoute('pro/pilotage', { ADA_CAPABILITY_ENFORCEMENT: '1' })).toBe('pro.outcome_measurement');
  });

  it('territory (owner-gated, not routed): a cell from 4 organisations is published, small cells masked, the quarter grid only, repeated reads identical', async () => {
    // 2025-T2: two acceptances for each of four receivers (M, N1, N2, N3) — four contributors, none dominant
    const rid = () => `r11mM-T-${id().slice(0, 8)}`;
    const pairs = [[S.N3, S.M], [S.M, S.N1], [S.M, S.N2], [S.M, S.N3]];
    for (const [from, to] of pairs) for (let k = 0; k < 2; k += 1) {
      const r = rid();
      await db.execute(sql`INSERT INTO "Referral" (id, "sharedDiagnosticId", "fromStructureId", "toStructureId", status, "reasonCode", "grantId", "citizenDecisionAt", "sentAt", "closedAt", "createdAt", "updatedAt")
        VALUES (${r}, ${dossierOf[7]}, ${from}, ${to}, 'CLOSED', 'HOUSING', 'g-fixture', ${ts('2025-05-02T10:00:00Z')}, ${ts('2025-05-02T10:00:00Z')}, ${ts('2025-06-01T10:00:00Z')}, ${ts('2025-05-01T10:00:00Z')}, NOW())`);
      await db.execute(sql`INSERT INTO "ReferralEvent" (id, "referralId", "actorType", "fromStatus", "toStatus", "createdAt") VALUES (${id()}, ${r}, 'RECEIVER', 'SENT', 'ACCEPTED', ${ts('2025-05-03T10:00:00Z')})`);
    }
    const now = new Date('2025-07-15T10:00:00Z');
    const t1 = await OM.territoryOutcomeAggregates({ now }, db);
    expect(t1).toMatchObject({ ok: true, quarter: '2025-T2', publication: 'DEFINED_NOT_PUBLISHED' });
    const block = t1.blocks.find((b) => b.communes.some((c) => c.name === 'Strasbourg'));
    const sxb = block.communes.find((c) => c.name === 'Strasbourg');
    if (block.communes.length === 1) expect(sxb.accepted).toBe(8);   // published: ≥ 5, four contributors, no dominance
    expect(sxb.expired).toBeNull();   // zero is masked like any small cell
    for (const b of t1.blocks) for (const c of b.communes) for (const k of OM.TERRITORY_MEASURES) expect(c[k] === null || c[k] >= 5).toBe(true);
    expect(await OM.territoryOutcomeAggregates({ now }, db)).toEqual(t1);
    expect(await OM.territoryOutcomeAggregates({ period: 'month', now }, db)).toMatchObject({ status: 400, code: 'PERIOD_NOT_OFFERED' });
    // three contributors only: the cell is never published (two can recover the third)
    await db.execute(sql`DELETE FROM "Referral" WHERE "toStructureId" = ${S.N3} AND "createdAt" < ${ts('2026-01-01T00:00:00Z')}`);
    const t2 = await OM.territoryOutcomeAggregates({ now }, db);
    expect(t2.blocks.find((b) => b.communes.some((c) => c.name === 'Strasbourg')).communes.find((c) => c.name === 'Strasbourg').accepted).toBeNull();
    expect(JSON.stringify(t2)).not.toMatch(/r11mM-/);
  });
});
