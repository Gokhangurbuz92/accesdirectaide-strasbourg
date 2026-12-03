// @ts-nocheck
/**
 * R11-M — real-outcome measurement at four separate levels (directive 01 §9 OWNER:PRO-07, addendum 02 §6, directive 03 §13 « organisation pilotage »
 * and §17 « territory »; register D1-§9-01 … D1-§9-18, D2-§6-01 … 04, D3-§13-01, D3-§17-01, D1-§11C-03).
 *
 * Reads the EXISTING event tables (ProCaseEpisode, OutcomeObservation, ProCaseContact, ProTask, ProCaseGoal,
 * ProAppointment, AppointmentAllocation / AppointmentRequestAction (through rdv-allocation-indicators.js), ServiceWaitlistEntry, Referral / ReferralEvent,
 * SocialReferral / SocialReferralEvent, ProCaseDocumentVersion, AcknowledgementRequest, OrgUnitMember, ProTimeOff, ProUser) for its figures — never a
 * copy of them. Its ONE own store is "PilotageAbsSnapshot" (migration 0071, R12): the anonymous published lines of the FIRST ABS export of a quarter,
 * frozen and returned unchanged afterwards (freeze on first export, below; retention PILOTAGE_ABS_SNAPSHOT_DAYS). Every figure is a metric of
 * the versioned dictionary (data/reference/metrics.v1.json via api/lib/metric-dictionary.js: unknown ids throw).
 *
 *   caseload       (CASELOAD)  the caller's own counts — any active member; never compared with a colleague;
 *   structurePilotage (STRUCTURE) the organisation dashboard of directive 03 §13 — administrators and unit managers only (isAllocationManager);
 *   absCsv         (STRUCTURE)  the same period figures as a CSV for the CCAS « analyse des besoins sociaux » (ABS) work — aggregates only, every count
 *                              below 5 masked with a complementary mask, formula-safe cells, schema ada.abs-structure.v1. It is « ABS-compatible »
 *                              (indicators a CCAS can use), not an official ABS format: none is prescribed by the texts. Its own switch
 *                              pro.outcome_measurement_export (R12 AIPD review): pro.outcome_measurement alone opens the internal views only;
 *   territoryOutcomeAggregates (TERRITORY) new referral-outcome measures over the observatory's single suppressed base — DEFINED_NOT_PUBLISHED: no route
 *                              serves them; publishing needs the disclosure review and the owner's separate decision (D2-§6-04).
 * Case level: api/lib/outcome-observations.js caseOutcomeSummary (in the case sections).
 *
 * Invariants (tests: tests/unit/r11m-*.test.js, tests/integration/r11m-*-db.test.js): closure ≠ referral accepted ≠ application submitted ≠ document
 * acknowledged ≠ service received — each is its own metric; silence, a timeout or a refusal is never a success, a failure or a « not received »; the
 * person's answers are shown with eligible / respondents / non-respondents apart and only from 5 respondents; no ranking, no per-professional figure;
 * distributions (median from 5 values, p90 from 10) never give a duration to an unanswered item; no causal claim.
 */
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { AuditLog } from '../../src/db/schema.js';
import { activeMemberSql } from '../_utils/share-access.js';
import { notGuestDecoySql } from '../_utils/rdv-guest-decoy.js';
import { OUTCOME_EXPORT_CAPABILITY, capabilityOpen, capabilityRefusal } from '../_utils/capabilities.js';
import { caseworkSchemaInstalled, referralChainSchema } from '../_utils/schema-features.js';
import { definitionsOf, metricDef, metricDictionary } from '../lib/metric-dictionary.js';
import { NOT_A_POSITION, csvCell, distribution, disagree, effectiveObservations, protectCells, respondentView } from '../lib/outcome-observations.js';

const OUTCOME_MEASUREMENT = 'pro.outcome_measurement';

export const PILOTAGE_VERSION = 'ada.pilotage/1';
export const ABS_SCHEMA = 'ada.abs-structure.v1';
export const TIME_ZONE = 'Europe/Paris';
export const PERIODS = Object.freeze(['month', 'quarter', 'year', 'month_to_date']);
export const INTERRUPTION_REASONS = Object.freeze(['NO_RESPONSE', 'CITIZEN_WITHDREW', 'MOVED_AWAY', 'SERVICE_NOT_SUITABLE', 'ORGANISATION_CLOSED']);
/** R11-H (AUD-219): every state in which an appointment request still waits for an answer (the team's, or the person's after a question or a proposal) —
 * the v2 states of api/_services/rdv-request-actions.js; a waiting-list offer ('offered') is counted by ops.waitlist_open */
export const PENDING_REQUEST_STATUSES = Object.freeze(['requested', 'clarification_requested', 'alternative_proposed', 'reassignment_proposed']);
const PENDING_REQUEST_SQL = sql`(${sql.join(PENDING_REQUEST_STATUSES.map((x) => sql`${x}`), sql`, `)})`;
export const NOT_CAUSAL = 'Ces chiffres décrivent ce qui a été enregistré. Ils ne disent pas que l’accompagnement ou une aide a causé un résultat : aucune étude comparative ne l’établit.';
const day = 86400000;
const rowsOf = (r) => r?.rows || r || [];
const one = async (db, q) => rowsOf(await db.execute(q))[0] || {};
const all = async (db, q) => rowsOf(await db.execute(q));
const K = () => Number(metricDictionary().rules.smallCell) || 5;
const DIST_MIN = () => metricDictionary().rules.distributionMin;

/* ------------------------------------------------------------------------------------------------------------------------- periods (Europe/Paris) */
const PARTS = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' });
/** Paris wall-clock parts of an instant */
function parisParts(d) {
  const p = Object.fromEntries(PARTS.formatToParts(d).filter((x) => x.type !== 'literal').map((x) => [x.type, Number(x.value)]));
  return { y: p.year, m: p.month - 1, d: p.day, h: p.hour, min: p.minute, s: p.second };
}
/** the instant of Paris local midnight on (y, m, 1) — exact across the DST changes (the offset is read at that instant) */
export function parisMonthStart(y, m) {
  const yy = y + Math.floor(m / 12); const mm = ((m % 12) + 12) % 12;
  const guess = Date.UTC(yy, mm, 1);
  for (let off = -3; off <= 3; off += 1) {   // Paris is UTC+1 or UTC+2: try the candidates and keep the one that reads 00:00 on day 1 in Paris
    const t = new Date(guess - off * 3600000); const p = parisParts(t);
    if (p.y === yy && p.m === mm && p.d === 1 && p.h === 0 && p.min === 0) return t;
  }
  return new Date(guess - 3600000);
}
/**
 * The period of a structure dashboard, in Paris calendar time: 'month' | 'quarter' | 'year' = the last COMPLETE one before `now`; 'month_to_date' = the
 * running month up to now (internal operations only — never exported: a running period polled twice gives the difference).
 */
export function pilotagePeriod(kind = 'month', now = new Date()) {
  const p = parisParts(now);
  if (kind === 'month_to_date') return { kind, label: `${p.y}-${String(p.m + 1).padStart(2, '0')} (en cours)`, from: parisMonthStart(p.y, p.m), to: now, complete: false };
  if (kind === 'year') return { kind, label: String(p.y - 1), from: parisMonthStart(p.y - 1, 0), to: parisMonthStart(p.y, 0), complete: true };
  if (kind === 'quarter') { const q = Math.floor(p.m / 3); const sq = q === 0 ? 9 : (q - 1) * 3; const sy = q === 0 ? p.y - 1 : p.y;
    return { kind, label: `${sy}-T${sq / 3 + 1}`, from: parisMonthStart(sy, sq), to: parisMonthStart(sy, sq + 3), complete: true }; }
  const sm = p.m === 0 ? 11 : p.m - 1; const sy = p.m === 0 ? p.y - 1 : p.y;
  return { kind: 'month', label: `${sy}-${String(sm + 1).padStart(2, '0')}`, from: parisMonthStart(sy, sm), to: parisMonthStart(sy, sm + 1), complete: true };
}

/* ------------------------------------------------------------------------------------------------------------------------- access and scope */
async function isMember(ctx, db) { return Boolean((await one(db, sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`)).ok); }
/** a structure administrator (the role helpers: STRUCTURE_ADMIN, or the platform's SUPERADMIN) — the only reader of structure-wide figures and the ABS export */
export const isStructureAdmin = (ctx) => ['STRUCTURE_ADMIN', 'SUPERADMIN'].includes(String(ctx?.role || '').toUpperCase());
async function isUnitManager(ctx, db) {
  // the role arrives normalised by requireProStructureContext (lower case); a service caller may pass the upper-case form
  return (await import('./rdv-allocation.js')).isAllocationManager({ ...ctx, role: String(ctx.role || '').toLowerCase() }, db);
}
/** the capability that serves each source family read by Pilotage: a closed one is « not measured here » — its SQL never runs, its rows are null */
export const SOURCE_CAPABILITIES = Object.freeze({ cases: 'pro.case_management', referrals: 'pro.referrals', social: 'pro.referrals_social', agenda: 'pro.agenda',
  allocation: 'rdv.allocation_v2', organisation: 'pro.workspace_v2' });
/** which families this environment serves (a closed capability is « not measured here », never zero) */
export function servedFamilies(envVars = process.env) {
  return Object.fromEntries(Object.entries(SOURCE_CAPABILITIES).map(([f, cap]) => [f, capabilityOpen(cap, envVars)]));
}
const inList = (col, ids) => sql`${col} IN (${sql.join([...ids].map((x) => sql`${x}`), sql`, `)})`;
/**
 * SQL filters of the reader's scope: null = the whole structure (administrator); a unit manager reads only what their units' members hold — the cases
 * assigned to them, their tasks, appointments, absences, documents and the referrals they proposed (pro-org.js managerScope, 90-day membership history).
 */
function scopeSql(scope) {
  return {
    member: (col) => (scope ? inList(col, scope.memberIds) : sql`TRUE`),
    kase: (col) => (scope ? sql`EXISTS (SELECT 1 FROM "ProCase" sc WHERE sc.id = ${col} AND ${inList(sql`sc."assigneeProUserId"`, scope.memberIds)})` : sql`TRUE`),
    unit: (col) => (scope ? (scope.unitIds.size ? inList(col, scope.unitIds) : sql`FALSE`) : sql`TRUE`),
  };
}

/** one dashboard row: the value and what defines it (the dictionary id is checked) */
const row = (id, section, value, extra = {}) => { metricDef(id); return { id, section, value: value === undefined ? null : value, ...extra }; };
/** a row that is not measured: its source capability is closed (NOT_MEASURED), it has no meaning at the reader's unit scope (NOT_MEASURED_IN_SCOPE), or
 * its source read hit the safety cap (TRUNCATED) — always null, never a zero */
const off = (id, section, status = 'NOT_MEASURED') => row(id, section, null, { status });

/* ------------------------------------------------------------------------------------------------------------------------- distinct people */
// Owner decision 02/12/2026 §1: the disclosure threshold counts DISTINCT individuals, never events. Each counted item carries a person key computed
// inside the processing boundary (the citizen account, else the dossier / case / social referral / guest address, else one shared « unknown » bucket).
// The keys stay in non-enumerable properties: they are never serialised.
// AIPD R11-2-M § 12 residual risk 3 (conservative k): only keys that are CERTAINLY distinct people count toward k — the citizen ACCOUNT, one id space
// for every family (« u:<account id> »). A dossier, a case, a social referral without an account, a guest address or the unknown bucket may be the same
// person as an account or as each other: such an item still counts as an event (n) but never helps a cell reach k, nor the complement cover k.
const UNKNOWN_PERSON = '?';
/** the prefix of a certainly-distinct person key (a citizen account) */
export const ACCOUNT_KEY = 'u:';
/** a person key that certainly names one distinct person (an account) — every other key (case, dossier, social referral, guest, unknown) does not */
export const certainPerson = (p) => typeof p === 'string' && p.startsWith(ACCOUNT_KEY) && p.length > ACCOUNT_KEY.length;
const CASE_PERSON = (caseCol, ownerCol) => sql`coalesce('u:' || ${ownerCol}, 'case:' || ${caseCol})`;
const APPT_PERSON = sql`coalesce('u:' || a."citizenUserId", 'guest:' || a."guestEmailHash", ${UNKNOWN_PERSON})`;
/** @typedef {{ n: number, set: Set<string>, cells: Record<string, { n: number, set: Set<string> } | null> | null }} Tally */
/** count items ({ p: person key, n?: weight, code? }): the events, and the CERTAINLY distinct people (accounts only), in total and per code @returns {Tally} */
export function tally(items = [], codeOf = null, codes = []) {
  const t = { n: 0, set: new Set(), cells: codeOf ? Object.fromEntries(codes.map((c) => [c, { n: 0, set: new Set() }])) : null };
  for (const x of items) {
    const n = Number(x.n ?? 1); if (!(n > 0)) continue;
    const p = String(x.p ?? UNKNOWN_PERSON); const sure = certainPerson(p);
    t.n += n; if (sure) t.set.add(p);
    if (codeOf) { const c = String(codeOf(x)); const cell = t.cells[c] || (t.cells[c] = { n: 0, set: new Set() }); cell.n += n; if (sure) cell.set.add(p); }
  }
  return t;
}
/** the union of tallies (null ones skipped; null when all are) */
function mergeTallies(...list) {
  const ts = list.filter(Boolean); if (!ts.length) return null;
  const out = { n: 0, set: new Set(), cells: ts.some((t) => t.cells) ? {} : null };
  for (const t of ts) {
    out.n += t.n; for (const p of t.set) out.set.add(p);
    for (const [c, v] of Object.entries(t.cells || {})) { const cell = out.cells[c] || (out.cells[c] = { n: 0, set: new Set() }); cell.n += v.n; for (const p of v.set) cell.set.add(p); }
  }
  return out;
}
/** the two referral families side by side (a closed family stays null in the breakdown) */
export function familyTally(pro, social) {
  const t = mergeTallies(pro, social); if (!t) return null;
  t.cells = { pro: pro ? { n: pro.n, set: pro.set } : null, social: social ? { n: social.n, set: social.set } : null };
  return t;
}
const hide = (obj, key, value) => Object.defineProperty(obj, key, { value, enumerable: false, configurable: true, writable: true });
/** a row from a tally (value = events, breakdown = events per code; the people stay hidden in _t / _d) */
export function trow(id, section, t, extra = {}, den = null) {
  if (!t) return off(id, section, extra.status || 'NOT_MEASURED');
  const r = row(id, section, t.n, { ...extra, ...(t.cells ? { breakdown: Object.fromEntries(Object.entries(t.cells).map(([c, v]) => [c, v ? v.n : null])) } : {}),
    ...(den ? { denominator: den.n } : {}) });
  hide(r, '_t', t); if (den) hide(r, '_d', den);
  return r;
}

/**
 * The person's own answers per eligible item (one closed episode whose dossier belongs to an account): items [{ p, code | null }] (null = no answer).
 * The respondents view (eligible / respondents / non-respondents apart, from k respondents) and, hidden in _r for the protected outputs, the eligible
 * people and the answers with the non-respondents as cells of ONE breakdown of the eligible (« SANS_REPONSE »).
 * @param {string} id @param {Array<{ p: string, code: string | null }>} items @param {number} k
 */
export function answersRow(id, items, k) {
  const answered = items.filter((x) => x.code !== null && x.code !== undefined);
  const counts = {}; const persons = {};
  for (const x of answered) { counts[x.code] = (counts[x.code] || 0) + 1; const set = persons[x.code] || (persons[x.code] = new Set()); if (certainPerson(x.p)) set.add(String(x.p)); }
  const r = row(id, 'outcomes', null, { respondents: respondentView({ eligible: items.length, counts, persons }, { k, minRespondents: k }) });
  const none = items.filter((x) => x.code === null || x.code === undefined).map((x) => ({ p: x.p, code: 'SANS_REPONSE' }));
  hide(r, '_r', { eligible: tally(items.map((x) => ({ p: x.p }))), cells: tally([...answered, ...none], (x) => x.code).cells });
  return r;
}
/** the reply-time distribution of the referrals sent in the period (answered ones only; the unanswered counted apart), its people hidden in _t
 * @param {{ answered: number[], people: Array<{ p: string }>, unanswered: number }} rh */
export function replyHoursRow(rh) {
  const r = row('ref.reply_hours', 'referrals', distribution(rh.answered, DIST_MIN()), { note: { unanswered: rh.unanswered } }); hide(r, '_t', tally(rh.people));
  return r;
}

/* ------------------------------------------------------------------------------------------------------------------------- caseload (own) */
export async function caseload(ctx, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env; const now = deps.now || new Date();
  if (!(await isMember(ctx, db))) return { ok: false, status: 403, code: 'forbidden', message: 'Accès refusé.' };
  const fam = servedFamilies(env); const cw = await caseworkSchemaInstalled(db);
  // a closed pro.case_management is never read here (ProCase, ProCaseEpisode, ProTask, the stalled list): the SQL does not run, the rows are « non mesuré »
  const cases = fam.cases && cw;
  const g = (cases || fam.referrals) ? await one(db, sql`SELECT
    ${cases ? sql`(SELECT count(*)::int FROM "ProCase" WHERE "structureId" = ${ctx.structureId} AND "assigneeProUserId" = ${ctx.userId} AND status <> 'CLOSED')` : sql`NULL::int`} AS cases,
    ${cases ? sql`(SELECT count(*)::int FROM "ProCaseEpisode" e JOIN "ProCase" c ON c.id = e."caseId" WHERE c."structureId" = ${ctx.structureId} AND c."assigneeProUserId" = ${ctx.userId} AND e.status = 'PROPOSED')` : sql`NULL::int`} AS proposals,
    ${cases ? sql`(SELECT count(*)::int FROM "ProTask" WHERE "structureId" = ${ctx.structureId} AND "assigneeProUserId" = ${ctx.userId} AND status IN ('OPEN', 'IN_PROGRESS', 'WAITING'))` : sql`NULL::int`} AS "tasksOpen",
    ${cases ? sql`(SELECT count(*)::int FROM "ProTask" WHERE "structureId" = ${ctx.structureId} AND "assigneeProUserId" = ${ctx.userId} AND status IN ('OPEN', 'IN_PROGRESS', 'WAITING') AND "dueAt" < ${now} AND ("snoozedUntil" IS NULL OR "snoozedUntil" < ${now}))` : sql`NULL::int`} AS "tasksOverdue",
    ${fam.referrals ? sql`(SELECT count(*)::int FROM "Referral" WHERE "fromStructureId" = ${ctx.structureId} AND "createdByProUserId" = ${ctx.userId} AND status IN ('SENT', 'ACKNOWLEDGED'))` : sql`NULL::int`} AS "proAwaiting"`) : {};
  const social = fam.social && (await (await import('./social-referrals.js')).socialReferralsAvailable(db))
    ? Number((await one(db, sql`SELECT count(*)::int AS n FROM "SocialReferral" WHERE "fromStructureId" = ${ctx.structureId} AND "createdByProUserId" = ${ctx.userId} AND status = 'SENT'`)).n) : null;
  const pa = g.proAwaiting === undefined ? null : g.proAwaiting;
  const awaiting = pa === null && social === null ? null : Number(pa || 0) + Number(social || 0);
  const stalled = cases ? (await (await import('./casework-tasks.js')).stalledSituations(ctx, db)).items?.length ?? null : null;
  const v = (on, x) => (on && x !== null && x !== undefined ? Number(x) : null);
  const rows = [cases ? row('caseload.assigned_live_cases', 'caseload', v(true, g.cases)) : off('caseload.assigned_live_cases', 'caseload'),
    cases ? row('caseload.proposals_awaiting_person', 'caseload', v(true, g.proposals)) : off('caseload.proposals_awaiting_person', 'caseload'),
    cases ? row('caseload.tasks_open', 'caseload', v(true, g.tasksOpen)) : off('caseload.tasks_open', 'caseload'),
    cases ? row('caseload.tasks_overdue', 'caseload', v(true, g.tasksOverdue)) : off('caseload.tasks_overdue', 'caseload'),
    awaiting === null ? off('caseload.referrals_awaiting_answer', 'caseload') : row('caseload.referrals_awaiting_answer', 'caseload', awaiting),
    cases && stalled !== null ? row('caseload.stalled_situations', 'caseload', stalled) : off('caseload.stalled_situations', 'caseload')];
  return { ok: true, status: 200, version: PILOTAGE_VERSION, classification: CLASSIFICATION.internal, asOf: now.toISOString(), rows, definitions: definitionsOf(rows.map((r) => r.id)),
    withheldCapabilities: withheldOf(fam, ['cases', 'referrals', 'social']) };
}
/** the closed source capabilities among the given families */
const withheldOf = (fam, keys = Object.keys(SOURCE_CAPABILITIES)) => keys.filter((f) => !fam[f]).map((f) => SOURCE_CAPABILITIES[f]);

/* ------------------------------------------------------------------------------------------------------------------------- structure pilotage */
const REFERRAL_TABLES = (pro) => ({ T: pro ? sql`"Referral"` : sql`"SocialReferral"`, E: pro ? sql`"ReferralEvent"` : sql`"SocialReferralEvent"`,
  J: pro ? sql`LEFT JOIN "SharedDiagnostic" d ON d.id = r."sharedDiagnosticId"` : sql``,
  P: pro ? sql`coalesce('u:' || d."ownerCitizenId", 'dossier:' || r."sharedDiagnosticId")` : sql`coalesce('u:' || r."citizenId", 'sref:' || r.id)` });
/** referral funnel of one family and side, by event (one per referral and stage), each with its distinct people */
async function funnel(db, family, side, s, from, to, S) {
  const { T, E, J, P } = REFERRAL_TABLES(family === 'pro');
  const mine = side === 'out' ? sql`r."fromStructureId" = ${s} AND ${S.member(sql`r."createdByProUserId"`)}` : sql`r."toStructureId" = ${s} AND r."sentAt" IS NOT NULL`;
  const inP = (col) => sql`(${col} >= ${from} AND ${col} < ${to})`;
  const base = await all(db, sql`SELECT ${P} AS p, ${inP(sql`r."createdAt"`)} AS proposed, coalesce(${inP(sql`r."sentAt"`)}, false) AS sent FROM ${T} r ${J}
    WHERE ${mine} AND (${inP(sql`r."createdAt"`)} OR coalesce(${inP(sql`r."sentAt"`)}, false))`);
  // the receiver's first reaction (an explicit acknowledgement, or an answer that implies reception) — one per referral, dated by its first event
  const reacted = await all(db, sql`SELECT f.p FROM (SELECT e."referralId", min(e."createdAt") AS at, min(${P}) AS p FROM ${E} e JOIN ${T} r ON r.id = e."referralId" ${J}
    WHERE ${mine} AND e."actorType" = 'RECEIVER' AND e."toStatus" IN ('ACKNOWLEDGED', 'ACCEPTED', 'DECLINED', 'NEEDS_INFO') GROUP BY e."referralId") f WHERE f.at >= ${from} AND f.at < ${to}`);
  const ev = await all(db, sql`SELECT DISTINCT r.id, e."toStatus" AS st, e."actorType" AS actor, r."responseCode" AS rc, ${P} AS p FROM ${E} e JOIN ${T} r ON r.id = e."referralId" ${J}
    WHERE ${mine} AND e."createdAt" >= ${from} AND e."createdAt" < ${to} AND e."toStatus" IN ('ACCEPTED', 'DECLINED', 'EXPIRED', 'COMPLETED', 'CANCELLED', 'WITHDRAWN')`);
  const of = (f) => tally(ev.filter(f));
  return { proposed: tally(base.filter((x) => x.proposed)), sent: tally(base.filter((x) => x.sent)), acknowledged: tally(reacted),
    accepted: of((x) => x.st === 'ACCEPTED'), declined: tally(ev.filter((x) => x.st === 'DECLINED'), (x) => x.rc || 'UNKNOWN'), expired: of((x) => x.st === 'EXPIRED'),
    completed: of((x) => x.st === 'COMPLETED'), refusedOrWithdrawn: of((x) => (x.st === 'CANCELLED' && x.actor === 'CITIZEN') || x.st === 'WITHDRAWN'),
    lapsed: of((x) => x.st === 'CANCELLED' && x.actor === 'SYSTEM') };
}
/** hours from sending to the receiver's first reaction, referrals sent in the period; unanswered counted apart */
async function replyHours(db, family, s, from, to, S) {
  const { T, E, J, P } = REFERRAL_TABLES(family === 'pro');
  const r = await all(db, sql`SELECT r.id, min(${P}) AS p, extract(epoch FROM (min(e."createdAt") - r."sentAt")) / 3600 AS h FROM ${T} r ${J}
    LEFT JOIN ${E} e ON e."referralId" = r.id AND e."actorType" = 'RECEIVER' AND e."toStatus" IN ('ACKNOWLEDGED', 'ACCEPTED', 'DECLINED', 'NEEDS_INFO')
    WHERE r."fromStructureId" = ${s} AND ${S.member(sql`r."createdByProUserId"`)} AND r."sentAt" >= ${from} AND r."sentAt" < ${to} GROUP BY r.id, r."sentAt"`);
  const answered = r.filter((x) => x.h !== null);
  return { answered: answered.map((x) => Number(x.h)), people: answered.map((x) => ({ p: x.p })), unanswered: r.filter((x) => x.h === null).length };
}
/** distinct referral chains among referrals sent in the period (a follow-up of a declined / expired referral is the same chain), with their people */
async function chains(db, fam, s, from, to, S) {
  const roots = new Map();
  const walk = (list, prefix) => {
    const prev = new Map(list.map((x) => [x.id, x.prev]));
    for (const x of list.filter((y) => y.sentAt && new Date(y.sentAt) >= from && new Date(y.sentAt) < to)) {
      let at = x.id; for (let i = 0; i < 50 && prev.get(at); i += 1) at = prev.get(at);
      if (!roots.has(`${prefix}:${at}`)) roots.set(`${prefix}:${at}`, x.p);
    }
  };
  if (fam.referrals) {
    const chain = (await referralChainSchema(db)).chain === true;
    walk(await all(db, sql`SELECT r.id, ${chain ? sql`r."previousReferralId"` : sql`NULL::text`} AS prev, r."sentAt", ${REFERRAL_TABLES(true).P} AS p FROM "Referral" r ${REFERRAL_TABLES(true).J}
      WHERE r."fromStructureId" = ${s} AND ${S.member(sql`r."createdByProUserId"`)}`), 'p');
  }
  if (fam.social) {
    walk(await all(db, sql`SELECT r.id, r."sentAt", ${REFERRAL_TABLES(false).P} AS p, (SELECT a.details->>'previousReferralId' FROM "AuditLog" a WHERE a.action = 'SOCIAL_REFERRAL_FOLLOW_UP_PROPOSED' AND a.entity_id = r.id LIMIT 1) AS prev
      FROM "SocialReferral" r WHERE r."fromStructureId" = ${s} AND ${S.member(sql`r."createdByProUserId"`)}`), 's');
  }
  return tally([...roots.values()].map((p) => ({ p })));
}
const addFunnels = (a, b) => {
  if (!a || !b) return a || b;
  return Object.fromEntries(Object.keys(a).map((k) => [k, mergeTallies(a[k], b[k])]));
};

/**
 * The organisation dashboard (directive 03 §13; directive 01 §9 « structure dashboard / rapport d'activité »). Structure administrators read the whole
 * structure; a unit manager reads the aggregates of their units' members and cases only (scope.memberIds, same suppression); anyone else 403.
 * JSON classification INTERNAL_RESTRICTED: internal operational counts, not anonymous statistics (only the ABS CSV is ANONYMOUS_AGGREGATE).
 * @param {{ userId: string, structureId: string, role: string }} ctx @param {{ period?: string }} [q]
 * @param {{ db?: any, env?: Record<string, string | undefined>, now?: Date }} [deps]
 */
export async function structurePilotage(ctx, q = {}, deps = {}) {
  const p = await computeStructure(ctx, q, deps);
  if (!p.ok) return p;
  return protectStructureJson(p);
}

/** the raw figures (people kept hidden on the rows) — shared by the JSON view and the ABS export, which protect them differently */
async function computeStructure(ctx, q = {}, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env; const now = deps.now || new Date();
  const admin = isStructureAdmin(ctx);
  if (!(await isMember(ctx, db)) || (!admin && !(await isUnitManager(ctx, db)))) return { ok: false, status: 403, code: 'PILOTAGE_MANAGERS_ONLY', message: 'Le pilotage est réservé aux responsables de la structure.' };
  const scope = admin ? null : await (await import('./pro-org.js')).managerScope(ctx, db, { now });
  const S = scopeSql(scope); const unit = Boolean(scope);
  const kind = PERIODS.includes(q.period) ? q.period : 'month';
  const period = pilotagePeriod(kind, now);
  const { from, to } = period; const s = ctx.structureId; const k = K();
  const cw = await caseworkSchemaInstalled(db);
  const served = servedFamilies(env);
  const socialOn = served.social && (await (await import('./social-referrals.js')).socialReferralsAvailable(db));
  const fam = { cases: served.cases && cw, referrals: served.referrals, social: socialOn, agenda: served.agenda, allocation: served.agenda && served.allocation && cw,
    organisation: served.organisation && cw };
  const withheld = withheldOf(served);
  const out = [];
  const in14 = new Date(now.getTime() + 14 * day);
  const NS = 'NOT_MEASURED_IN_SCOPE';

  // ── operations (current state)
  const o = fam.cases ? await one(db, sql`SELECT
      (SELECT count(*)::int FROM "ProCaseEpisode" e WHERE e."structureId" = ${s} AND e.status = 'ACTIVE' AND e.kind IN ('FOLLOW_UP', 'ONGOING') AND ${S.kase(sql`e."caseId"`)}) AS active,
      (SELECT count(*)::int FROM "ProCaseEpisode" e WHERE e."structureId" = ${s} AND e.status = 'PAUSED' AND ${S.kase(sql`e."caseId"`)}) AS paused,
      (SELECT count(*)::int FROM "ProCaseEpisode" e WHERE e."structureId" = ${s} AND e.status = 'PROPOSED' AND ${S.kase(sql`e."caseId"`)}) AS proposals,
      (SELECT count(DISTINCT d."ownerCitizenId")::int FROM "ProCaseEpisode" e JOIN "ProCase" c ON c.id = e."caseId" JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId"
        WHERE e."structureId" = ${s} AND e.status IN ('ACTIVE', 'PAUSED') AND e.kind IN ('FOLLOW_UP', 'ONGOING') AND d."ownerCitizenId" IS NOT NULL AND ${S.member(sql`c."assigneeProUserId"`)}) AS people,
      (SELECT count(DISTINCT c.id)::int FROM "ProCaseEpisode" e JOIN "ProCase" c ON c.id = e."caseId" JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId"
        WHERE e."structureId" = ${s} AND e.status IN ('ACTIVE', 'PAUSED') AND e.kind IN ('FOLLOW_UP', 'ONGOING') AND d."ownerCitizenId" IS NULL AND ${S.member(sql`c."assigneeProUserId"`)}) AS "withoutAccount",
      (SELECT count(*)::int FROM "ProCase" c WHERE c."structureId" = ${s} AND c.status <> 'CLOSED'
        AND ${unit ? sql`${S.member(sql`c."assigneeProUserId"`)} AND NOT EXISTS (SELECT 1 FROM "ProUser" u WHERE u.id = c."assigneeProUserId" AND u.status = 'active')`
    : sql`(c."assigneeProUserId" IS NULL OR NOT EXISTS (SELECT 1 FROM "ProUser" u WHERE u.id = c."assigneeProUserId" AND u.status = 'active'))`}) AS unassigned,
      (SELECT count(*)::int FROM "ProTask" WHERE "structureId" = ${s} AND status IN ('OPEN', 'IN_PROGRESS', 'WAITING') AND ${S.member(sql`"assigneeProUserId"`)}) AS "tasksOpen",
      (SELECT count(*)::int FROM "ProTask" WHERE "structureId" = ${s} AND status IN ('OPEN', 'IN_PROGRESS', 'WAITING') AND "dueAt" < ${now} AND ("snoozedUntil" IS NULL OR "snoozedUntil" < ${now}) AND ${S.member(sql`"assigneeProUserId"`)}) AS "tasksOverdue",
      (SELECT count(*)::int FROM "ProCaseDocumentVersion" WHERE "structureId" = ${s} AND status = 'IN_REVIEW' AND ${S.member(sql`"authorProUserId"`)}) AS "docsReview",
      (SELECT count(*)::int FROM "AcknowledgementRequest" WHERE "structureId" = ${s} AND status = 'PENDING' AND ${S.kase(sql`"caseId"`)}) AS "acksPending"`) : {};
  // a closed pro.agenda (appointments, requests, time off), rdv.allocation_v2 (waiting list, capacity) or pro.workspace_v2 (replacements) is never read
  const a = await one(db, sql`SELECT
      (SELECT count(*)::int FROM "ProUser" u WHERE u."structureId" = ${s} AND u.status = 'active' AND ${S.member(sql`u.id`)}) AS staff
      ${fam.agenda ? sql`, (SELECT count(*)::int FROM "ProAppointment" a WHERE a."structureId" = ${s} AND a.status IN ${PENDING_REQUEST_SQL} AND a."startAt" > ${now} AND ${notGuestDecoySql(sql`a."beneficiaryName"`)} AND ${S.member(sql`a."createdByProUserId"`)}) AS "requestsPending",
      (SELECT count(DISTINCT "proUserId")::int FROM "ProTimeOff" WHERE "structureId" = ${s} AND "proUserId" IS NOT NULL AND "startAt" >= ${now} AND "startAt" < ${in14} AND ${S.member(sql`"proUserId"`)}) AS absences,
      (SELECT count(*)::int FROM "ProTimeOff" WHERE "structureId" = ${s} AND "proUserId" IS NULL AND "endAt" > ${now} AND "startAt" < ${in14}) AS closures` : sql``}
      ${fam.allocation && !unit ? sql`, (SELECT count(*)::int FROM "ServiceWaitlistEntry" WHERE "structureId" = ${s} AND status IN ('OPEN', 'OFFERED')) AS waitlist` : sql``}
      ${fam.organisation ? sql`, (SELECT count(*)::int FROM "OrgUnitMember" WHERE "structureId" = ${s} AND "assignmentKind" IN ('TEMPORARY', 'REPLACEMENT') AND "validFrom" < ${in14} AND "validTo" > ${now} AND ${S.unit(sql`"orgUnitId"`)}) AS replacements` : sql``}`);
  const c = (id, x, extra) => (fam.cases ? row(id, 'operations', Number(x), extra) : off(id, 'operations'));
  out.push(c('ops.active_accompaniments', o.active), c('ops.paused_accompaniments', o.paused), c('ops.proposals_awaiting_person', o.proposals),
    c('ops.people_with_live_accompaniment', o.people, { note: fam.cases ? { casesWithoutAccount: Number(o.withoutAccount) } : undefined }),
    row('ops.active_professionals', 'operations', Number(a.staff)), c('ops.unassigned_live_cases', o.unassigned),
    c('ops.tasks_open', o.tasksOpen), c('ops.tasks_overdue', o.tasksOverdue),
    fam.agenda ? row('ops.requests_pending', 'operations', Number(a.requestsPending)) : off('ops.requests_pending', 'operations'),
    !fam.allocation ? off('ops.waitlist_open', 'operations') : unit ? off('ops.waitlist_open', 'operations', NS) : row('ops.waitlist_open', 'operations', Number(a.waitlist)),
    c('ops.documents_in_review', o.docsReview), c('ops.acknowledgements_pending', o.acksPending),
    fam.organisation ? row('ops.upcoming_replacements', 'operations', Number(a.replacements)) : off('ops.upcoming_replacements', 'operations'),
    fam.agenda ? row('ops.upcoming_absences', 'operations', Number(a.absences), { note: { structureClosures: Number(a.closures) } }) : off('ops.upcoming_absences', 'operations'));
  // capacity: the team total of the current Paris week (never per member here) — the administrator's whole team, a unit manager's units (fairnessView
  // applies managerScope to a non-administrator); a closed pro.agenda or rdv.allocation_v2 is not read
  let capacity = null;
  if (fam.agenda && fam.allocation) {
    try {
      const { fairnessView } = await import('./rdv-allocation.js'); const { readBookingConfig } = await import('./rdv-booking-config.js');
      const f = await fairnessView({ ...ctx, role: admin ? 'STRUCTURE_ADMIN' : String(ctx.role || '').toUpperCase() }, { config: await readBookingConfig(s, db), now }, db);
      if (f.status === 200) {
        const m = f.body.members;   // labels never leave here: only the team totals
        capacity = { bookedMinutes: m.reduce((x, y) => x + Number(y.bookedMinutes || 0), 0), declaredMinutes: m.reduce((x, y) => x + Number(y.capacityMinutes || 0), 0),
          membersWithoutDeclaredCapacity: m.filter((y) => !y.capacityMinutes).length, bookableMembers: m.length, week: f.body.week };
      }
    } catch { capacity = null; }
  }
  out.push(capacity ? row('ops.capacity_week', 'operations', capacity.bookedMinutes, { denominator: capacity.declaredMinutes, note: capacity }) : off('ops.capacity_week', 'operations'));
  // referrals waiting past the receiver's declared window, and the ones flagged for a human (both families); the received side has no member: unit → not measured
  const ref = await one(db, sql`SELECT
      ${fam.referrals ? sql`(SELECT count(*)::int FROM "Referral" WHERE "fromStructureId" = ${s} AND status IN ('SENT', 'ACKNOWLEDGED', 'NEEDS_INFO') AND "dueAt" < ${now} AND ${S.member(sql`"createdByProUserId"`)})` : sql`NULL::int`} AS "proOut",
      ${fam.referrals && !unit ? sql`(SELECT count(*)::int FROM "Referral" WHERE "toStructureId" = ${s} AND "sentAt" IS NOT NULL AND status IN ('SENT', 'ACKNOWLEDGED') AND "dueAt" < ${now})` : sql`NULL::int`} AS "proIn",
      ${fam.social ? sql`(SELECT count(*)::int FROM "SocialReferral" WHERE "fromStructureId" = ${s} AND status = 'SENT' AND "dueAt" < ${now} AND ${S.member(sql`"createdByProUserId"`)})` : sql`NULL::int`} AS "socOut",
      ${fam.social && !unit ? sql`(SELECT count(*)::int FROM "SocialReferral" WHERE "toStructureId" = ${s} AND status = 'SENT' AND "dueAt" < ${now})` : sql`NULL::int`} AS "socIn"`);
  const both = (x, y) => (x === null && y === null ? null : Number(x || 0) + Number(y || 0));
  const { stalledReferralItems } = await import('./referral-lifecycle.js');
  const stalledAll = (fam.referrals || fam.social) ? (await stalledReferralItems({ ...ctx, role: 'STRUCTURE_ADMIN' }, db, { now })).filter((x) => (x.family === 'pro' ? fam.referrals : fam.social)) : [];
  // R11-H (AUD-225): the LIST names members, so a unit manager only gets the items of their units' members (and the ones nobody in particular holds)
  const stalled = stalledAll.filter((x) => !scope || (x.responsible?.kind === 'MEMBER' ? scope.memberIds.has(String(x.responsible.id))
    : x.ownerProUserId ? scope.memberIds.has(String(x.ownerProUserId)) : true));
  const unansweredRow = (id, x, y) => (x === null && y === null ? off(id, 'operations', (fam.referrals || fam.social) && unit ? NS : 'NOT_MEASURED')
    : row(id, 'operations', both(x, y), { breakdown: { pro: x, social: y } }));
  out.push(unansweredRow('ops.referrals_unanswered_sent', ref.proOut, ref.socOut), unansweredRow('ops.referrals_unanswered_received', ref.proIn, ref.socIn),
    (fam.referrals || fam.social) ? row('ops.referrals_follow_up_needed', 'operations', stalled.filter((x) => x.why !== 'NO_ANSWER_IN_WINDOW').length) : off('ops.referrals_follow_up_needed', 'operations'));

  // ── requests (addendum 02 §6) — the indicators of rdv-allocation-indicators.js, same definitions; the people of the exported ones counted here
  const REQ = ['req.received', 'req.auto_allocated', 'req.manual', 'req.refused_by_reason', 'req.expired'];
  if (!fam.agenda || unit) out.push(...REQ.map((id) => off(id, 'requests', fam.agenda ? NS : 'NOT_MEASURED')));
  else {
    const { allocationIndicators } = await import('./rdv-allocation-indicators.js');
    const req = await allocationIndicators(s, period, db);
    const rc = req.counts || {};
    if (!req.available) out.push(...REQ.map((id) => off(id, 'requests')));
    else {
      const inP = (col) => sql`(${col} >= ${from} AND ${col} < ${to})`;
      const rq = await all(db, sql`SELECT ${APPT_PERSON} AS p, (a.status <> 'offered' AND ${inP(sql`a."createdAt"`)}) AS rec, (a.status = 'expired' AND ${inP(sql`a."startAt"`)}) AS exp
        FROM "ProAppointment" a WHERE a."structureId" = ${s} AND a."citizenUserId" IS NOT NULL AND (${inP(sql`a."createdAt"`)} OR ${inP(sql`a."startAt"`)})`);
      const rf = fam.allocation ? await all(db, sql`SELECT r."reasonCode" AS rc, ${APPT_PERSON} AS p FROM "AppointmentRequestAction" r JOIN "ProAppointment" a ON a.id = r."appointmentId"
        WHERE r."structureId" = ${s} AND r.kind = 'REFUSE' AND ${inP(sql`r."createdAt"`)}`) : null;
      out.push(trow('req.received', 'requests', tally(rq.filter((x) => x.rec))),
        fam.allocation ? row('req.auto_allocated', 'requests', rc.autoAllocated ?? null) : off('req.auto_allocated', 'requests'),
        fam.allocation ? row('req.manual', 'requests', rc.manuallyHandled ?? null) : off('req.manual', 'requests'),
        rf ? trow('req.refused_by_reason', 'requests', tally(rf, (x) => String(x.rc))) : off('req.refused_by_reason', 'requests'),
        trow('req.expired', 'requests', tally(rq.filter((x) => x.exp))));
    }
  }

  // ── attendance (appointments of the period already past) and interventions held
  if (fam.agenda) {
    const until = new Date(Math.min(to.getTime(), now.getTime()));
    const at = await all(db, sql`SELECT ${APPT_PERSON} AS p, count(*) FILTER (WHERE status IN ('booked', 'confirmed', 'locked', 'done', 'no_show'))::int AS past, count(*) FILTER (WHERE status = 'done')::int AS done,
        count(*) FILTER (WHERE status = 'no_show')::int AS "noShow", count(*) FILTER (WHERE status = 'cancelled')::int AS cancelled
      FROM "ProAppointment" a WHERE a."structureId" = ${s} AND a."startAt" >= ${from} AND a."startAt" < ${until} AND ${notGuestDecoySql(sql`a."beneficiaryName"`)}
        AND ${S.member(sql`a."createdByProUserId"`)} GROUP BY 1`);
    const past = tally(at.map((x) => ({ p: x.p, n: x.past }))); const done = tally(at.map((x) => ({ p: x.p, n: x.done })));
    const noShow = tally(at.map((x) => ({ p: x.p, n: x.noShow }))); const notRec = tally(at.map((x) => ({ p: x.p, n: Number(x.past) - Number(x.done) - Number(x.noShow) })));
    const recorded = mergeTallies(done, noShow);
    const cancelled = at.reduce((m, x) => m + Number(x.cancelled), 0);
    // the rate needs k distinct people among the recorded ones (a masked denominator masks the rate)
    out.push(trow('att.appointments_past', 'attendance', past, { note: { cancelled } }), trow('att.attended', 'attendance', done, {}, past),
      trow('att.no_show', 'attendance', noShow, {}, past), trow('att.not_recorded', 'attendance', notRec, {}, past),
      row('att.attendance_rate', 'attendance', recorded.set.size >= k && recorded.n > 0 ? Math.round((1000 * done.n) / recorded.n) / 10 : null,
        { denominator: recorded.n, unit: 'PERCENT', withheldBelow: recorded.set.size < k ? k : undefined }));
  } else out.push(...['att.appointments_past', 'att.attended', 'att.no_show', 'att.not_recorded', 'att.attendance_rate'].map((id) => off(id, 'attendance')));
  if (fam.cases) {
    const ch = await all(db, sql`SELECT x.channel, ${CASE_PERSON(sql`x."caseId"`, sql`d."ownerCitizenId"`)} AS p, count(*)::int AS n FROM "ProCaseContact" x
      LEFT JOIN "ProCase" c ON c.id = x."caseId" LEFT JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId"
      WHERE x."structureId" = ${s} AND x.attendance = 'HELD' AND x."correctionOfContactId" IS NULL AND x."occurredAt" >= ${from} AND x."occurredAt" < ${to} AND ${S.kase(sql`x."caseId"`)} GROUP BY 1, 2`);
    out.push(trow('att.interventions_held', 'attendance', tally(ch, (x) => x.channel)));
  } else out.push(off('att.interventions_held', 'attendance'));

  // ── referrals of the period (both families kept apart in the breakdown); the received side has no member: unit → not measured
  const fo = { pro: fam.referrals ? await funnel(db, 'pro', 'out', s, from, to, S) : null, social: fam.social ? await funnel(db, 'social', 'out', s, from, to, S) : null };
  const fi = unit ? { pro: null, social: null } : { pro: fam.referrals ? await funnel(db, 'pro', 'in', s, from, to, S) : null, social: fam.social ? await funnel(db, 'social', 'in', s, from, to, S) : null };
  const O = addFunnels(fo.pro, fo.social); const I = addFunnels(fi.pro, fi.social);
  const fb = (f, key) => familyTally(f.pro && f.pro[key], f.social && f.social[key]);
  const inStatus = (fam.referrals || fam.social) && unit ? NS : 'NOT_MEASURED';
  if (O) {
    const ft = (id, key, extra) => { const r = trow(id, 'referrals', fb(fo, key), extra); hide(r, '_family', true); return r; };
    out.push(ft('ref.out.proposed', 'proposed'), ft('ref.out.sent', 'sent'), ft('ref.out.acknowledged', 'acknowledged'), ft('ref.out.accepted', 'accepted'),
      trow('ref.out.declined', 'referrals', O.declined), ft('ref.out.expired', 'expired'), ft('ref.out.completed_declared', 'completed'),
      trow('ref.out.refused_or_withdrawn', 'referrals', O.refusedOrWithdrawn, { note: { lapsedWithoutAnswer: O.lapsed.n } }),
      trow('ref.out.chains', 'referrals', await chains(db, fam, s, from, to, S)));
  } else out.push(...['ref.out.proposed', 'ref.out.sent', 'ref.out.acknowledged', 'ref.out.accepted', 'ref.out.declined', 'ref.out.expired', 'ref.out.completed_declared',
    'ref.out.refused_or_withdrawn', 'ref.out.chains'].map((id) => off(id, 'referrals')));
  if (I) {
    const r = trow('ref.in.received', 'referrals', fb(fi, 'sent')); hide(r, '_family', true);
    out.push(r, trow('ref.in.accepted', 'referrals', I.accepted), trow('ref.in.declined', 'referrals', I.declined), trow('ref.in.expired', 'referrals', I.expired));
  } else out.push(...['ref.in.received', 'ref.in.accepted', 'ref.in.declined', 'ref.in.expired'].map((id) => off(id, 'referrals', inStatus)));
  if (O) {
    const rh = { answered: [], people: [], unanswered: 0 };
    for (const f of ['pro', 'social'].filter((x) => (x === 'pro' ? fam.referrals : fam.social))) {
      const r = await replyHours(db, f, s, from, to, S); rh.answered.push(...r.answered); rh.people.push(...r.people); rh.unanswered += r.unanswered;
    }
    out.push(replyHoursRow(rh));
  } else out.push(off('ref.reply_hours', 'referrals'));

  // ── outcomes of the episodes closed in the period
  if (fam.cases) out.push(...(await outcomeRows(db, s, from, to, k, S)));
  else for (const id of OUTCOME_IDS) out.push(off(id, id.startsWith('q.') ? 'quality' : 'outcomes'));

  // ── quality (M11): suggestions, never a block
  const managers = await (await import('./referral-lifecycle.js')).backupManagers(db, s);
  // « no next step » looks at the planned appointments too: with pro.agenda closed it is not measured (never computed from the tasks alone)
  const qa = fam.cases ? await one(db, sql`SELECT
      ${fam.agenda ? sql`(SELECT count(*)::int FROM "ProCaseEpisode" e WHERE e."structureId" = ${s} AND e.status = 'ACTIVE' AND ${S.kase(sql`e."caseId"`)}
        AND NOT EXISTS (SELECT 1 FROM "ProTask" t WHERE t."caseId" = e."caseId" AND t.status IN ('OPEN', 'IN_PROGRESS', 'WAITING') AND t."dueAt" > ${now})
        AND NOT EXISTS (SELECT 1 FROM "ProCaseAppointmentLink" l JOIN "ProAppointment" a ON a.id = l."appointmentId" WHERE l."caseId" = e."caseId" AND a."startAt" > ${now} AND a.status NOT IN ('cancelled')))` : sql`NULL::int`} AS "noNext",
      (SELECT count(DISTINCT c.id)::int FROM "ProCase" c JOIN "ProTask" t ON t."caseId" = c.id WHERE c."structureId" = ${s} AND c.status = 'CLOSED' AND t.status IN ('OPEN', 'IN_PROGRESS', 'WAITING') AND ${S.member(sql`c."assigneeProUserId"`)}) AS "closedOpen",
      (SELECT count(*)::int FROM (SELECT DISTINCT ON ("caseId", "goalKey") status, "dueAt" FROM "ProCaseGoal" WHERE "structureId" = ${s} AND ${S.kase(sql`"caseId"`)} ORDER BY "caseId", "goalKey", version DESC) g
        WHERE g.status = 'ACTIVE' AND g."dueAt" IS NULL) AS "goalsNoDue"`) : {};
  const qrow = (id, x) => (fam.cases ? row(id, 'quality', Number(x)) : off(id, 'quality'));
  out.push(fam.agenda ? qrow('q.live_without_next_step', qa.noNext) : off('q.live_without_next_step', 'quality'), qrow('q.closed_with_open_tasks', qa.closedOpen), qrow('q.goals_without_due_date', qa.goalsNoDue),
    row('q.backup_managers', 'quality', managers.length));

  const { replyWindowOf } = await import('./referral-lifecycle.js');
  return { ok: true, status: 200, version: PILOTAGE_VERSION, dictionaryVersion: metricDictionary().version, classification: CLASSIFICATION.internal, asOf: now.toISOString(),
    period: { kind: period.kind, label: period.label, from: from.toISOString(), to: to.toISOString(), timeZone: TIME_ZONE, complete: period.complete },
    scope: unit ? 'UNITS' : 'STRUCTURE', absExport: absExportOffered({ unit: Boolean(unit), env }),
    rows: out, definitions: definitionsOf(out.map((r) => r.id)), withheldCapabilities: withheld, smallCell: k,
    stalledScope: scope ? 'UNITS' : 'STRUCTURE',
    // CR-01 C1 / owner decision 02/12/2026: a member is labelled by their display name or « Membre xxxx », never by an e-mail address
    stalledReferrals: stalled.map(({ responsible, ...x }) => ({ ...x, responsible: responsible.kind === 'MEMBER' ? { kind: 'MEMBER', label: safeLabel(responsible.label) } : responsible })),
    replyWindow: { pro: await replyWindowOf(db, s, 'pro'), social: await replyWindowOf(db, s, 'social') }, notCausal: NOT_CAUSAL };
}
/** a display label never carries an e-mail address (defence in depth: referral-lifecycle.js already labels « Membre xxxx ») */
export const safeLabel = (label) => (/@/.test(String(label || '')) ? 'Membre' : String(label || 'Membre'));

export const OUTCOME_IDS = Object.freeze(['out.episodes_closed', 'out.episodes_reopened', 'out.interruptions', 'out.goal_achievement_professional', 'out.goal_achievement_citizen',
  'out.goal_disagreement', 'out.citizen_receipt', 'out.citizen_feedback', 'out.service_delivered', 'out.applications', 'out.official_responses', 'q.outcome_unknown',
  'q.service_unknown', 'q.receipt_unconfirmed']);
/** the person's own receipt answers that state something (the rest — no answer, prefer not to say, unknown, no account — is « non confirmé ») */
export const RECEIPT_STATED = Object.freeze(['RECEIVED', 'PARTLY_RECEIVED', 'NOT_RECEIVED']);
/** at most this many OutcomeObservation rows per read; reaching it makes the dependent rows « non mesuré » (TRUNCATED), never a partial count */
export const OBS_CAP = 50000;

/** the outcome rows of one period (episodes closed in it; observations dated in it) */
async function outcomeRows(db, s, from, to, k, S) {
  const out = [];
  const closed = await all(db, sql`SELECT e.id, e.kind, e."closureReasonCode" AS reason, e."caseId", d."ownerCitizenId" AS owner FROM "ProCaseEpisode" e JOIN "ProCase" c ON c.id = e."caseId"
    JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId" WHERE e."structureId" = ${s} AND e."closedAt" >= ${from} AND e."closedAt" < ${to} AND ${S.kase(sql`e."caseId"`)}`);
  const personOf = new Map(closed.map((e) => [e.id, e.owner ? `${ACCOUNT_KEY}${e.owner}` : `case:${e.caseId}`]));
  const closedT = tally(closed.map((e) => ({ p: personOf.get(e.id), code: e.reason })), (x) => x.code);
  const reopened = await all(db, sql`SELECT ${CASE_PERSON(sql`e."caseId"`, sql`d."ownerCitizenId"`)} AS p FROM "ProCaseEpisode" e LEFT JOIN "ProCase" c ON c.id = e."caseId"
    LEFT JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId" WHERE e."structureId" = ${s} AND e."previousEpisodeId" IS NOT NULL AND e."openedAt" >= ${from} AND e."openedAt" < ${to} AND ${S.kase(sql`e."caseId"`)}`);
  out.push(trow('out.episodes_closed', 'outcomes', closedT), trow('out.episodes_reopened', 'outcomes', tally(reopened)),
    trow('out.interruptions', 'outcomes', tally(closed.filter((e) => INTERRUPTION_REASONS.includes(e.reason)).map((e) => ({ p: personOf.get(e.id), code: e.reason })), (x) => x.code, INTERRUPTION_REASONS)));
  const ids = closed.map((e) => e.id);
  // every observation of the closed episodes (an answer may come after the closure); bounded by the episode set, ordered, capped — a cap reached is said
  const obs = ids.length ? await all(db, sql`SELECT id, "episodeId", "goalKey", dimension, "valueCode", source, "sourceRef", "observedAt", "correctionOfId" FROM "OutcomeObservation"
    WHERE "structureId" = ${s} AND "episodeId" IN (${sql.join(ids.map((x) => sql`${x}`), sql`, `)}) ORDER BY "observedAt", id LIMIT ${OBS_CAP + 1}`) : [];
  const closedTruncated = obs.length > OBS_CAP;
  const eff = effectiveObservations(obs);
  const goals = new Map();   // (episode|goal) → { pro, cit, owner, p }
  const ownerOf = new Map(closed.map((e) => [e.id, e.owner]));
  for (const x of eff.filter((y) => y.dimension === 'GOAL_ACHIEVEMENT' && y.goalKey)) {
    const key = `${x.episodeId}|${x.goalKey}`; const g = goals.get(key) || { owner: ownerOf.get(x.episodeId), p: personOf.get(x.episodeId) };
    if (x.source === 'PROFESSIONAL') g.pro = x.valueCode; if (x.source === 'CITIZEN') g.cit = x.valueCode;
    goals.set(key, g);
  }
  const G = [...goals.values()];
  const setsBy = (list, codeOf) => { const m = {}; for (const x of list) { const set = m[codeOf(x)] || (m[codeOf(x)] = new Set()); if (certainPerson(x.p)) set.add(String(x.p)); } return m; };
  const sure = (list) => new Set(list.map((g) => String(g.p)).filter(certainPerson));
  const countBy = (list, codeOf) => list.reduce((m, x) => ({ ...m, [codeOf(x)]: (m[codeOf(x)] || 0) + 1 }), {});
  if (closedTruncated) {
    for (const id of ['out.goal_achievement_professional', 'out.goal_achievement_citizen', 'out.goal_disagreement', 'out.citizen_receipt', 'out.citizen_feedback']) out.push(off(id, 'outcomes', 'TRUNCATED'));
  } else {
    const pro = G.filter((g) => g.pro);
    out.push(trow('out.goal_achievement_professional', 'outcomes', tally(pro.map((g) => ({ p: g.p, code: g.pro })), (x) => x.code), {}, tally(G.map((g) => ({ p: g.p })))));
    const eligibleGoals = G.filter((g) => g.owner); const citGoals = eligibleGoals.filter((g) => g.cit);
    out.push(row('out.goal_achievement_citizen', 'outcomes', null, { respondents: respondentView({ eligible: eligibleGoals.length, counts: countBy(citGoals, (g) => g.cit), persons: setsBy(citGoals, (g) => g.cit) }, { k, minRespondents: k }) }));
    const both = G.filter((g) => g.pro && g.cit && !NOT_A_POSITION.includes(g.pro) && !NOT_A_POSITION.includes(g.cit));
    const dis = both.filter((g) => disagree(g.pro, g.cit));
    const dCells = { d: { n: dis.length, set: sure(dis) }, a: { n: both.length - dis.length, set: sure(both.filter((g) => !disagree(g.pro, g.cit))) } };
    const bothPeople = sure(both).size;
    const dv = bothPeople >= k ? protectCells(dCells, k).cells.d : null;
    out.push(row('out.goal_disagreement', 'outcomes', dv, { denominator: both.length, withheldBelow: dv === null && both.length ? k : undefined }));
    // the person's own answers per closed episode (eligible: the dossier belongs to an account that can answer in Mon Espace)
    const eligibleEp = closed.filter((e) => e.owner);
    for (const [id, dim] of [['out.citizen_receipt', 'CITIZEN_REPORTED_RECEIPT'], ['out.citizen_feedback', 'CITIZEN_FEEDBACK']]) {
      const ans = new Map(eff.filter((x) => x.dimension === dim && x.source === 'CITIZEN' && x.episodeId).map((x) => [x.episodeId, x.valueCode]));
      out.push(answersRow(id, eligibleEp.map((e) => ({ p: personOf.get(e.id), code: ans.has(e.id) ? ans.get(e.id) : null })), k));
    }
  }
  // observations dated in the period (not tied to a closure): service delivered, démarches, official responses — only the rows of [from, to) that no
  // row of the same source dated before `to` corrects (the same reading as effectiveObservations over the whole history, without loading it)
  const inPeriodRaw = await all(db, sql`SELECT o.id, o."episodeId", o."goalKey", o.dimension, o."valueCode", o.source, o."sourceRef", o."observedAt", o."correctionOfId", o."caseId",
      ${CASE_PERSON(sql`o."caseId"`, sql`d."ownerCitizenId"`)} AS p
    FROM "OutcomeObservation" o LEFT JOIN "ProCase" c ON c.id = o."caseId" LEFT JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId"
    WHERE o."structureId" = ${s} AND o.dimension IN ('SERVICE_DELIVERED', 'APPLICATION', 'OFFICIAL_RESPONSE') AND o."observedAt" >= ${from} AND o."observedAt" < ${to}
      AND NOT EXISTS (SELECT 1 FROM "OutcomeObservation" x WHERE x."correctionOfId" = o.id AND x.source = o.source AND x."observedAt" < ${to}) AND ${S.kase(sql`o."caseId"`)}
    ORDER BY o."observedAt", o.id LIMIT ${OBS_CAP + 1}`);
  if (inPeriodRaw.length > OBS_CAP) for (const id of ['out.service_delivered', 'out.applications', 'out.official_responses']) out.push(off(id, 'outcomes', 'TRUNCATED'));
  else {
    const inPeriod = effectiveObservations(inPeriodRaw);
    const sd = inPeriod.filter((x) => x.dimension === 'SERVICE_DELIVERED');
    out.push(trow('out.service_delivered', 'outcomes', tally(sd, (x) => `${x.valueCode}·${x.source}`)));
    for (const [id, dim] of [['out.applications', 'APPLICATION'], ['out.official_responses', 'OFFICIAL_RESPONSE']]) {
      const latest = new Map();
      for (const x of inPeriod.filter((y) => y.dimension === dim)) { const key = `${x.caseId}|${x.sourceRef}`; const cur = latest.get(key); if (!cur || new Date(x.observedAt) > new Date(cur.observedAt)) latest.set(key, x); }
      out.push(trow(id, 'outcomes', tally([...latest.values()], (x) => x.valueCode)));
    }
  }
  if (closedTruncated) for (const id of ['q.outcome_unknown', 'q.service_unknown', 'q.receipt_unconfirmed']) out.push(off(id, 'quality', 'TRUNCATED'));
  else {
    const pro = G.filter((g) => g.pro);
    out.push(trow('q.outcome_unknown', 'quality', tally(pro.filter((g) => g.pro === 'UNKNOWN').map((g) => ({ p: g.p }))), {}, tally(pro.map((g) => ({ p: g.p })))));
    // owner decision 02/12/2026: « inconnu / non confirmé » shown next to what is known. A completed démarche, an official answer, an accepted referral or a
    // closure never counts as a service delivered nor as help received: only SERVICE_DELIVERED observations and the person's own receipt answer do.
    const delivered = new Map(); for (const x of eff.filter((y) => y.dimension === 'SERVICE_DELIVERED' && y.episodeId)) (delivered.get(x.episodeId) || delivered.set(x.episodeId, []).get(x.episodeId)).push(x.valueCode);
    const receipt = new Map(eff.filter((x) => x.dimension === 'CITIZEN_REPORTED_RECEIPT' && x.source === 'CITIZEN' && x.episodeId).map((x) => [x.episodeId, x.valueCode]));
    const base = tally(closed.map((e) => ({ p: personOf.get(e.id) })));
    out.push(trow('q.service_unknown', 'quality', tally(closed.filter((e) => !(delivered.get(e.id) || []).some((v) => v !== 'UNKNOWN')).map((e) => ({ p: personOf.get(e.id) }))), {}, base),
      trow('q.receipt_unconfirmed', 'quality', tally(closed.filter((e) => !RECEIPT_STATED.includes(receipt.get(e.id))).map((e) => ({ p: personOf.get(e.id) }))), {}, base));
  }
  return out;
}

/* ------------------------------------------------------------------------------------------------------------------------- disclosure control */
/**
 * Totals that add up or overlap (owner decision 02/12/2026 « complementary suppression must cover linked totals »): for each group, the parts and the
 * never-published rest (total minus the parts — e.g. referrals sent minus accepted, declined and expired = still pending) form one protected breakdown
 * of the total. A masked part is never recovered by subtraction; when the complement runs out, the total is masked too.
 * R12 anonymisation validation (tests/unit/r12-pilotage-anonymisation-attacks.test.js) added two subsets an attacker could subtract:
 *   ref.reply_hours (its n = the answered referrals sent in the period) ⊆ ref.out.sent — « sent − n » gave the UNANSWERED referrals;
 *   the eligible people of the person's answers (closed episodes whose dossier has an account) ⊆ out.episodes_closed — « closed − eligible » gave the
 *   closures WITHOUT an account.
 */
export const LINKED_TOTALS = Object.freeze([
  { total: 'att.appointments_past', parts: ['att.attended', 'att.no_show', 'att.not_recorded'] },
  { total: 'ref.out.sent', parts: ['ref.out.accepted', 'ref.out.declined', 'ref.out.expired'] },
  { total: 'ref.out.sent', parts: ['ref.out.acknowledged'] },
  { total: 'ref.out.sent', parts: ['ref.out.chains'] },
  { total: 'ref.out.sent', parts: ['ref.reply_hours'] },
  { total: 'ref.in.received', parts: ['ref.in.accepted', 'ref.in.declined', 'ref.in.expired'] },
  { total: 'out.episodes_closed', parts: ['out.interruptions'] },
  { total: 'out.episodes_closed', parts: ['out.citizen_receipt'] },
  { total: 'out.episodes_closed', parts: ['out.citizen_feedback'] },
  { total: 'req.received', parts: ['req.refused_by_reason'] },
  { total: 'req.received', parts: ['req.expired'] },
]);
/** the people behind a row: its own tally, or — for the person's answers — the eligible people */
const peopleOf = (r) => r?._t || r?._r?.eligible || null;
const isLive = (r) => Boolean(r && peopleOf(r) && (r.respondents || (r.value !== null && r.value !== undefined)));
/** the ids of the period rows whose TOTAL must be withheld (k distinct people, linked totals, masked denominators) */
export function maskedTotals(rows, k) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const masked = new Set();
  const small = (t) => t && t.n > 0 && t.set.size < k;
  for (const r of rows) {
    // the person's answers: their eligible people must reach k (no people known: withheld — fail closed)
    if (r.respondents) { if (!r._r || small(r._r.eligible)) masked.add(r.id); continue; }
    if (r.value === null || r.value === undefined) continue;
    if (!r._t) { masked.add(r.id); continue; }   // no people known for this figure: never published in a protected output (fail closed)
    if (small(r._t) || small(r._d)) masked.add(r.id);
  }
  for (let changed = true, guard = 0; changed && guard < 10; guard += 1) {
    changed = false;
    for (const g of LINKED_TOTALS) {
      const tot = byId.get(g.total); if (!isLive(tot)) continue;
      const parts = g.parts.map((id) => byId.get(id)).filter(isLive);
      // a masked total masks its parts, zeros included (a masked denominator masks what is counted over it)
      if (masked.has(g.total)) { for (const r of parts) if (!masked.has(r.id)) { masked.add(r.id); changed = true; } continue; }
      const T = peopleOf(tot);
      const cells = Object.fromEntries(parts.map((r) => [r.id, peopleOf(r)]));
      const inParts = new Set(parts.flatMap((r) => [...peopleOf(r).set]));
      cells['#rest'] = { n: Math.max(0, T.n - parts.reduce((x, r) => x + peopleOf(r).n, 0)), set: new Set([...T.set].filter((p) => !inParts.has(p))) };
      const res = protectCells(cells, k, { forced: parts.filter((r) => masked.has(r.id)).map((r) => r.id) });
      for (const id of res.masked) if (id !== '#rest' && !masked.has(id)) { masked.add(id); changed = true; }
      if (res.totalMasked && !masked.has(g.total)) { masked.add(g.total); changed = true; }
    }
  }
  return masked;
}
/**
 * The publishable part of the person's answers (shared by the ABS export and the running month): the eligible count, the respondents (null when the
 * non-respondent cell is masked: eligible − respondents would give it back), the answer cells protected TOGETHER with the non-respondents (k distinct
 * people, complement), or cells null below k respondents. null = no people known (never published); { eligible: null } = withheld entirely.
 * @returns {{ eligible: number | null, respondents?: number | null, cells?: Record<string, number | null> | null } | null}
 */
function protectAnswers(r, k, masked) {
  const x = r._r; if (!x) return null;
  if (masked.has(r.id) || (x.eligible.n > 0 && x.eligible.set.size < k)) return { eligible: null };
  const res = protectCells(x.cells, k);
  if (res.totalMasked) return { eligible: null };
  const hidden = res.cells.SANS_REPONSE === null;
  const v = r.respondents;
  return { eligible: x.eligible.n, respondents: hidden ? null : v.respondents,
    cells: v.withheld ? null : Object.fromEntries(Object.entries(res.cells).filter(([c]) => c !== 'SANS_REPONSE')) };
}
const WITHHELD_ANSWERS = Object.freeze({ eligible: null, respondents: null, nonRespondents: null, withheld: true, cells: null, shareOfRespondents: null, shareOfEligible: null });
/** the running month's person's answers, protected like the export (never a share that would give a hidden respondent count back) */
function answersJson(r, k, masked) {
  const a = protectAnswers(r, k, masked);
  if (!a || a.eligible === null) return { ...WITHHELD_ANSWERS };
  const pct = (n, d) => (n === null || !d ? null : Math.round((1000 * n) / d) / 10);
  const cells = a.cells ?? null; const resp = a.respondents ?? null;
  return { eligible: a.eligible, respondents: resp, nonRespondents: resp === null ? null : a.eligible - resp, withheld: cells === null, cells,
    shareOfRespondents: cells && resp !== null ? Object.fromEntries(Object.entries(cells).map(([c, n]) => [c, pct(n, resp)])) : null,
    shareOfEligible: cells ? Object.fromEntries(Object.entries(cells).map(([c, n]) => [c, pct(n, a.eligible)])) : null };
}
const PERIOD_SECTIONS = ['requests', 'attendance', 'referrals', 'outcomes'];
/** the rows a running period protects: every period figure, and the quality figures counted over the period's closures (they carry their people) */
const runningProtected = (r) => PERIOD_SECTIONS.includes(r.section) || (r.section === 'quality' && Boolean(r._t));
/**
 * The JSON view (INTERNAL_RESTRICTED: restricted internal operational counts, not anonymous statistics): totals of a COMPLETE period are the
 * structure's (or the unit's) own counts; every breakdown is protected (k distinct people, complement, zeros). The running month (month_to_date) is
 * protected like an export — totals, the quality figures of its closures and the person's answers included — since polling it twice would give the
 * difference (each read is protected; the difference of two protected reads is not: the running month is never exported).
 */
export function protectStructureJson(p) {
  const k = p.smallCell; const running = !p.period.complete;
  const masked = running ? maskedTotals(p.rows.filter(runningProtected), k) : new Set();
  for (const r of p.rows) {
    if (running && r.respondents) {
      r.respondents = answersJson(r, k, masked);
      if (r.respondents.eligible === null) r.withheldBelow = k;
      continue;
    }
    if (masked.has(r.id)) {
      r.value = null; r.withheldBelow = k; if (r.breakdown) r.breakdown = Object.fromEntries(Object.keys(r.breakdown).map((c) => [c, null]));
      if (r.denominator !== undefined) r.denominator = null;
      continue;
    }
    if (running && r._d && r._d.n > 0 && r._d.set.size < k) r.denominator = null;
    if (r.breakdown && r.value !== null) {
      if (!r._t?.cells) {   // a breakdown without its people (current-state referral counts by family): only zero or k-sized events are shown
        const cells = Object.fromEntries(Object.entries(r.breakdown).map(([c, n]) => [c, n === null ? null : { n: Number(n), set: new Set(Array.from({ length: Number(n) }, (_, i) => `${c}#${i}`)) }]));
        const res = protectCells(cells, k);
        r.breakdown = res.cells; if (res.masked.length) r.breakdownMasked = res.masked;
        continue;
      }
      const res = protectCells(r._t.cells, k);
      r.breakdown = res.cells; if (res.masked.length) r.breakdownMasked = res.masked;
    }
  }
  return { ...p, protection: { smallCellDistinctPeople: k, certainPeopleOnly: true, complementary: true, runningPeriodProtected: running, note: THRESHOLD_NOTE } };
}
export const THRESHOLD_NOTE = 'Seuil de 5 personnes distinctes au minimum (seules les personnes identifiées par leur compte comptent), avec masquage complémentaire : ce seuil seul ne prouve pas l’anonymat.';
export const CLASSIFICATION = Object.freeze({ internal: 'INTERNAL_RESTRICTED', anonymous: 'ANONYMOUS_AGGREGATE' });

/* ------------------------------------------------------------------------------------------------------------------------- ABS-compatible CSV */
export const ABS_COLUMNS = Object.freeze(['schema', 'indicateur', 'version', 'unite', 'debut', 'fin', 'fuseau', 'detail', 'valeur', 'denominateur', 'statut', 'classification']);
/** the indicators exported (period figures only; the current-state operations and the internal quality list are not part of an ABS) */
export const ABS_INDICATORS = Object.freeze(['req.received', 'req.refused_by_reason', 'att.appointments_past', 'att.attended', 'att.no_show', 'att.not_recorded', 'att.interventions_held',
  'ref.out.sent', 'ref.out.accepted', 'ref.out.declined', 'ref.out.expired', 'ref.out.chains', 'ref.in.received', 'ref.in.accepted', 'ref.in.declined', 'ref.reply_hours',
  'out.episodes_closed', 'out.interruptions', 'out.citizen_receipt', 'out.applications', 'out.official_responses']);
/** differencing protection: ONE non-overlapping time grain — complete calendar quarters only (a month, a year or the running month would let quarter
 * minus months, or year minus quarters, give back a masked cell) */
export const ABS_PERIOD = 'quarter';
/**
 * The protected ABS table of a computed period (pure: the rows with their hidden people) — one entry per CSV line: { id, detail, value, denominator,
 * status }. Every published cell has at least k CERTAINLY distinct people (accounts), with the complement of linked totals, breakdowns and denominators;
 * masked cells are empty with status MASQUE (never « <5 », which would tell primary from complementary masks); the person's answers only from k
 * respondents; distributions only from 5 / 10 values and k people. No name, no id, no text, no per-professional row.
 * @param {{ smallCell: number, rows: any[] }} p
 * @returns {Array<{ id: string, detail: string, value: number | string, denominator: number | string, status: string }>}
 */
export function absTable(p) {
  const k = p.smallCell; const out = [];
  const put = (id, detail, value, denominator, status) => out.push({ id, detail, value, denominator: denominator ?? '', status });
  const rowOf = (id) => p.rows.find((x) => x.id === id);
  const masked = maskedTotals(p.rows.filter((r) => ABS_INDICATORS.includes(r.id) || LINKED_TOTALS.some((g) => g.total === r.id || g.parts.includes(r.id))), k);
  // the interruption reasons are cells of the closure breakdown: a masked closure cell withholds the interruption total and its breakdown
  const closedRow = rowOf('out.episodes_closed');
  if (closedRow?._t?.cells && protectCells(closedRow._t.cells, k).masked.length) masked.add('out.interruptions');
  const smallDen = (r) => r._d && r._d.n > 0 && r._d.set.size < k;
  for (const id of ABS_INDICATORS) {
    const r = rowOf(id);
    if (!r) continue;
    if (id === 'ref.reply_hours') {
      if (r.value === null) { put(id, 'mediane', '', '', 'NON_MESURE'); continue; }
      // n is a linked part of ref.out.sent (sent − answered = unanswered): masked with it, and below k people
      const nMasked = masked.has(id) || !r._t || (r.value.n > 0 && r._t.set.size < k);
      put(id, 'n', nMasked ? '' : r.value.n, '', nMasked ? 'MASQUE' : 'PUBLIE');
      put(id, 'mediane', nMasked || r.value.median === null ? '' : r.value.median, '', nMasked ? 'MASQUE' : r.value.median === null ? 'TROP_PEU' : 'PUBLIE');
      put(id, 'p90', nMasked || r.value.p90 === null ? '' : r.value.p90, '', nMasked ? 'MASQUE' : r.value.p90 === null ? 'TROP_PEU' : 'PUBLIE');
      continue;
    }
    if (r.respondents) {
      const a = protectAnswers(r, k, masked);
      if (!a) { put(id, 'eligibles', '', '', 'NON_MESURE'); continue; }
      if (a.eligible === null) { put(id, 'eligibles', '', '', 'MASQUE'); continue; }
      put(id, 'eligibles', a.eligible, '', 'PUBLIE');
      // eligible − respondents = non-respondents: the respondents are published only when the non-respondent cell is (or is empty)
      put(id, 'repondants', a.respondents === null ? '' : a.respondents, '', a.respondents === null ? 'MASQUE' : 'PUBLIE');
      if (a.cells === null) { put(id, 'reponses', '', '', 'TROP_PEU_DE_REPONDANTS'); continue; }
      for (const [code, n] of Object.entries(a.cells)) put(id, code, n === null ? '' : n, n === null || a.respondents === null ? '' : a.respondents, n === null ? 'MASQUE' : 'PUBLIE');
      continue;
    }
    if (r.value === null || r.value === undefined) { put(id, 'total', '', '', 'NON_MESURE'); continue; }
    if (masked.has(id) || smallDen(r)) { put(id, 'total', '', '', 'MASQUE'); continue; }
    put(id, 'total', r.value, r.denominator === undefined || r.denominator === null ? '' : r.denominator, 'PUBLIE');
    if (r._t?.cells && !r._family) {
      const res = protectCells(r._t.cells, k);
      for (const [code, n] of Object.entries(res.cells)) put(id, code, n === null ? '' : n, '', n === null ? 'MASQUE' : 'PUBLIE');
    }
  }
  return out;
}
/** the CSV text of ABS lines (header first; BOM; CRLF; formula-safe cells) */
const absCsvText = (lines) => `\uFEFF${[ABS_COLUMNS, ...lines].map((l) => l.map(csvCell).join(',')).join('\r\n')}\r\n`;
/**
 * R12 AIPD review (03/12/2026, owner condition): the export has its OWN switch. Opening pro.outcome_measurement opens the internal views only; the export
 * — the live CSV, the PilotageAbsSnapshot freeze and the journal row — needs pro.outcome_measurement_export AND pro.outcome_measurement, checked first,
 * before any read or write (503 CAPABILITY_NOT_OPEN naming the closed one). @param {Record<string, string | undefined>} env
 */
function exportCapabilityRefusal(env) {
  const closed = [OUTCOME_MEASUREMENT, OUTCOME_EXPORT_CAPABILITY].find((c) => !capabilityOpen(c, env));
  return closed ? { ok: false, status: 503, ...capabilityRefusal(closed) } : null;
}
/** whether the dashboard offers the export: the whole structure (never a unit view) and the export switch open @param {{ unit: boolean, env?: Record<string, string | undefined> }} o */
export const absExportOffered = ({ unit, env = process.env }) => !unit && exportCapabilityRefusal(env) === null;
/** who may export which period: the export switch, structure administrators only, the last complete quarter only — checked before any read */
function absRefusal(ctx, q = {}, env = process.env) {
  const closed = exportCapabilityRefusal(env); if (closed) return closed;
  if (!isStructureAdmin(ctx)) return { ok: false, status: 403, code: 'PILOTAGE_ABS_ADMINS_ONLY', message: 'L’export est réservé aux administrateurs de la structure.' };
  if (q.period !== undefined && q.period !== ABS_PERIOD) return { ok: false, status: 400, code: 'ABS_QUARTER_ONLY', message: 'L’export ne porte que sur le dernier trimestre civil complet.' };
  return null;
}
/**
 * The LIVE ABS CSV of the last COMPLETE calendar quarter — structure administrators only (a unit manager never exports the whole structure). Classification
 * ANONYMOUS_AGGREGATE (one column on every line); protection: absTable. Not routed on its own: the route serves exportAbs (journal + freeze).
 */
export async function absCsv(ctx, q = {}, deps = {}) {
  const refused = absRefusal(ctx, q, deps.env || process.env); if (refused) return refused;
  const p = await computeStructure(ctx, { period: ABS_PERIOD }, deps);
  if (!p.ok) return p;
  const lines = absTable(p).map((x) => { const d = metricDef(x.id); return [ABS_SCHEMA, x.id, d.version, d.unit, p.period.from, p.period.to, TIME_ZONE, x.detail, x.value, x.denominator, x.status, CLASSIFICATION.anonymous]; });
  return { ok: true, status: 200, csv: absCsvText(lines), lines, period: p.period, rows: lines.length, classification: CLASSIFICATION.anonymous };
}

/* ------------------------------------------------------------------------------------------------------------------------- freeze on first export */
// AIPD R11-2-M § 12 residual risks 2 and 4 (a late observation, a late answer or an erasure changes an already-exported quarter; two exports of the same
// quarter compared would give the difference): the FIRST export of a (structure, quarter) stores the protected published lines — the anonymous
// aggregate only: indicator codes, period bounds, published values and statuses; no person key, no author, no identifier — in "PilotageAbsSnapshot"
// (migration 0071). Every later export of that quarter returns those frozen lines unchanged: the live figures are not even computed, so nothing (not a
// number, not a flag) can reveal whether they changed. Owner decision 02/12/2026 (D-2026-12-02-01 § 1): anonymous historical snapshots kept three years
// (retention PILOTAGE_ABS_SNAPSHOT_DAYS = 1095, purge step pilotageAbsSnapshotsDeleted). Without the table the export is refused (fail closed).
const FREEZE_FAILED = Object.freeze({ ok: false, status: 503, code: 'PILOTAGE_EXPORT_FREEZE_FAILED', message: 'L’export n’a pas pu être figé : il n’est pas délivré. Réessayez plus tard.' });
const EXPORTED_BEFORE_CLOSURE = Object.freeze({ ok: false, status: 409, code: 'PILOTAGE_EXPORT_AFTER_CLOSURE',
  message: 'Ce trimestre ne peut plus être exporté : l’espace de la structure a été fermé depuis, et son export figé a été effacé avec ses données.' });
/** has an organisation closure of this structure completed at or after `since` (RC-09 erases the structure's snapshots)? throws on a read error */
async function closedAfter(db, structureId, since) {
  return Boolean((await one(db, sql`SELECT 1 AS ok FROM "DSRRequest" WHERE "requestType" = ${'ORGANIZATION_CLOSURE'} AND "subjectId" = ${structureId}
    AND status = 'COMPLETED' AND "completedAt" >= ${since} LIMIT 1`)).ok);
}
const linesOf = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
/** the frozen lines of a (structure, quarter), or null */
async function frozenAbs(db, structureId, label) {
  const r = await one(db, sql`SELECT lines, "frozenAt" FROM "PilotageAbsSnapshot" WHERE "structureId" = ${structureId} AND period = ${label} AND schema = ${ABS_SCHEMA}`);
  return Array.isArray(linesOf(r.lines)) ? { lines: linesOf(r.lines), frozenAt: new Date(r.frozenAt) } : null;
}
/** freeze the first export; a concurrent first export that won keeps ITS lines (ON CONFLICT DO NOTHING, then read back) */
async function freezeAbs(db, structureId, label, lines, now) {
  const r = await one(db, sql`INSERT INTO "PilotageAbsSnapshot" (id, "structureId", period, schema, classification, lines, "frozenAt")
    VALUES (${crypto.randomUUID()}, ${structureId}, ${label}, ${ABS_SCHEMA}, ${CLASSIFICATION.anonymous}, ${JSON.stringify(lines)}::jsonb, ${now})
    ON CONFLICT ("structureId", period, schema) DO NOTHING RETURNING lines, "frozenAt"`);
  return Array.isArray(linesOf(r.lines)) ? { lines: linesOf(r.lines), frozenAt: new Date(r.frozenAt) } : frozenAbs(db, structureId, label);
}

/**
 * The ABS export, frozen on its first delivery, with its journal written BEFORE the file leaves (owner decision 02/12/2026: professional export audit
 * records kept 365 days — the AuditLog retention AUDIT_LOG_DAYS = 365 of api/_services/retention-policy.js already covers this row). The row says who,
 * which period, how many lines and whether the file was the first (freezing) export — never a figure — and only the HASH of the network address (data
 * minimisation: the raw address is never stored next to it). If the snapshot or the row cannot be written the export is refused (fail closed: 503
 * PILOTAGE_EXPORT_FREEZE_FAILED / PILOTAGE_EXPORT_AUDIT_FAILED), never sent unfrozen or unjournalised.
 * @param {{ userId: string, structureId: string, role: string }} ctx @param {{ period?: string }} q @param {string | null} ip
 * @param {{ db?: any, env?: Record<string, string | undefined>, now?: Date }} [deps]
 */
export async function exportAbs(ctx, q, ip, deps = {}) {
  const refused = absRefusal(ctx, q, deps.env || process.env); if (refused) return refused;   // the export switch first: no freeze, no journal while closed
  const db = deps.db || defaultDb; const now = deps.now || new Date();
  if (!(await isMember(ctx, db))) return { ok: false, status: 403, code: 'PILOTAGE_MANAGERS_ONLY', message: 'Le pilotage est réservé aux responsables de la structure.' };
  const period = pilotagePeriod(ABS_PERIOD, now);
  let frozen; let first = false;
  try { frozen = await frozenAbs(db, ctx.structureId, period.label); } catch { return { ...FREEZE_FAILED }; }
  if (!frozen) {
    // RC-10 finding 2: an organisation closure erases the structure's snapshots (RC-09). A closure completed after this quarter ended may have erased its
    // frozen file: computing it again would hand out a second, different version of an already exported quarter. Refused; unreadable → refused.
    try { if (await closedAfter(db, ctx.structureId, period.to)) return { ...EXPORTED_BEFORE_CLOSURE }; } catch { return { ...FREEZE_FAILED }; }
    // RC-10 finding 1: ONE clock reading. The figures are computed at the instant that chose the label — before, computeStructure read the clock again,
    // and an export straddling the end of a quarter froze the new quarter's figures under the previous quarter's label (then froze the new one twice).
    const live = await absCsv(ctx, q, { ...deps, db, now });
    if (!live.ok) return live;
    if (live.period.label !== period.label) return { ...FREEZE_FAILED };   // defence in depth: never freeze a file under another quarter's label
    try { frozen = await freezeAbs(db, ctx.structureId, period.label, live.lines, now); } catch { return { ...FREEZE_FAILED }; }
    if (!frozen) return { ...FREEZE_FAILED };
    first = true;
  }
  const out = { ok: true, status: 200, csv: absCsvText(frozen.lines), period: { kind: period.kind, label: period.label, from: period.from.toISOString(), to: period.to.toISOString(), timeZone: TIME_ZONE, complete: true },
    rows: frozen.lines.length, classification: CLASSIFICATION.anonymous, frozenAt: frozen.frozenAt.toISOString() };
  try {
    await db.insert(AuditLog).values({ action: 'PILOTAGE_ABS_EXPORTED', actor_id: ctx.userId, actor: ctx.userId, entity: 'ProUser',
      details: { period: out.period.label, rows: out.rows, classification: out.classification, structureId: ctx.structureId, frozenAt: out.frozenAt, firstExport: first }, ip: null, ip_hash: ipHash(ip) });
  } catch {
    return { ok: false, status: 503, code: 'PILOTAGE_EXPORT_AUDIT_FAILED', message: 'L’export n’a pas pu être journalisé : il n’est pas délivré. Réessayez plus tard.' };
  }
  return out;
}
const ipHash = (ip) => (ip ? crypto.createHash('sha256').update(String(ip)).digest('hex').substring(0, 16) : 'unknown');

/* ------------------------------------------------------------------------------------------------------------------------- territory (owner-gated) */
export const TERRITORY_MEASURES = Object.freeze(['accepted', 'expired', 'socialSent', 'socialNoCapacity']);
const TERRITORY_METRIC = { accepted: 'terr.referrals_accepted', expired: 'terr.referrals_expired_unanswered', socialSent: 'terr.social_referrals_sent', socialNoCapacity: 'terr.social_declined_no_capacity' };
/**
 * New territory measures (directive 03 §17: unanswered requests, referral obstacles, capacity) over the observatory's single suppressed base
 * (territorial-stats.js locatedPopulation, primaryCell with the collusion rule, complementColumn): the last COMPLETE calendar quarter of the observatory
 * grid only (no other period is computed — no time slicing), per located commune of shown blocks, contributors = organisations (D8). Counted by EVENT
 * time, so a closed quarter cannot gain events after it ended. Returns codes and masked counts only: no organisation, person, case or text.
 * DEFINED_NOT_PUBLISHED: no route serves this function; publication needs the disclosure review, freezing (0052 grid) and the owner's decision.
 */
export async function territoryOutcomeAggregates({ period = 'quarter', now = new Date(), envVars = process.env } = {}, db = defaultDb) {
  if (period !== 'quarter') return { ok: false, status: 400, code: 'PERIOD_NOT_OFFERED', message: 'Seul le dernier trimestre civil complet est calculé.' };
  const base = await import('./territorial-stats.js');
  const { start, end, label } = base.periodWindow('quarter', now);
  const rules = base.disclosureRules(envVars);
  const pop = await base.locatedPopulation(db);
  const empty = { ok: true, status: 200, publication: 'DEFINED_NOT_PUBLISHED', ownerGate: 'D2-§6-04', quarter: label, metrics: Object.values(TERRITORY_METRIC), blocks: [] };
  if (!pop.orgs.length) return empty;
  const m = sql`jsonb_to_recordset(${JSON.stringify(pop.orgs)}::jsonb) AS m(id text, c text)`;
  const pro = await all(db, sql`SELECT m.id AS org, m.c AS commune, count(DISTINCT r.id) FILTER (WHERE e."toStatus" = 'ACCEPTED')::int AS accepted, count(DISTINCT r.id) FILTER (WHERE e."toStatus" = 'EXPIRED')::int AS expired
    FROM "ReferralEvent" e JOIN "Referral" r ON r.id = e."referralId" JOIN ${m} ON m.id = r."toStructureId" WHERE e."createdAt" >= ${start} AND e."createdAt" < ${end} AND e."toStatus" IN ('ACCEPTED', 'EXPIRED') GROUP BY m.id, m.c`);
  const socialOn = await (await import('./social-referrals.js')).socialReferralsAvailable(db);
  const soc = socialOn ? await all(db, sql`SELECT m.id AS org, m.c AS commune, count(*) FILTER (WHERE r."sentAt" >= ${start} AND r."sentAt" < ${end})::int AS "socialSent",
      count(*) FILTER (WHERE r.status = 'DECLINED' AND r."responseCode" = 'NO_CAPACITY' AND r."respondedAt" >= ${start} AND r."respondedAt" < ${end})::int AS "socialNoCapacity"
    FROM "SocialReferral" r JOIN ${m} ON m.id = r."toStructureId" GROUP BY m.id, m.c`) : [];
  const who = (org) => pop.contributorOf?.get(org) || org;
  const blocks = [];
  for (const [, communes] of pop.blocks.entries()) {
    const cols = {};
    for (const measure of TERRITORY_MEASURES) {
      const src = measure.startsWith('social') ? soc : pro;
      cols[measure] = base.complementColumn(communes.map((c) => {
        const per = new Map(); for (const r of src.filter((x) => x.commune === c)) per.set(who(r.org), (per.get(who(r.org)) || 0) + Number(r[measure] || 0));
        const xs = [...per.values()]; const total = xs.reduce((x, y) => x + y, 0);
        return measure.startsWith('social') && !socialOn ? null : base.primaryCell(total, xs, rules);
      }));
    }
    blocks.push({ communes: communes.map((c, i) => ({ code: c, name: pop.names.get(c), ...Object.fromEntries(TERRITORY_MEASURES.map((x) => [x, cols[x][i]])) })) });
  }
  return { ...empty, blocks, rules: { kMin: rules.kMin, minOrganisations: rules.minOrganizations, coalition: rules.coalition, pPercent: rules.pPercent } };
}
