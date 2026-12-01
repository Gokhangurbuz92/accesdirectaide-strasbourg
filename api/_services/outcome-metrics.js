// @ts-nocheck
/**
 * R11-M — real-outcome measurement at four separate levels (directive 01 §9 OWNER:PRO-07, addendum 02 §6, directive 03 §13 « organisation pilotage »
 * and §17 « territory »; register D1-§9-01 … D1-§9-18, D2-§6-01 … 04, D3-§13-01, D3-§17-01, D1-§11C-03).
 *
 * Reads the EXISTING event tables only (no new store, no migration): ProCaseEpisode, OutcomeObservation, ProCaseContact, ProTask, ProCaseGoal,
 * ProAppointment, AppointmentAllocation / AppointmentRequestAction (through rdv-allocation-indicators.js), ServiceWaitlistEntry, Referral / ReferralEvent,
 * SocialReferral / SocialReferralEvent, ProCaseDocumentVersion, AcknowledgementRequest, OrgUnitMember, ProTimeOff, ProUser. Every figure is a metric of
 * the versioned dictionary (data/reference/metrics.v1.json via api/lib/metric-dictionary.js: unknown ids throw).
 *
 *   caseload       (CASELOAD)  the caller's own counts — any active member; never compared with a colleague;
 *   structurePilotage (STRUCTURE) the organisation dashboard of directive 03 §13 — administrators and unit managers only (isAllocationManager);
 *   absCsv         (STRUCTURE)  the same period figures as a CSV for the CCAS « analyse des besoins sociaux » (ABS) work — aggregates only, every count
 *                              below 5 masked with a complementary mask, formula-safe cells, schema ada.abs-structure.v1. It is « ABS-compatible »
 *                              (indicators a CCAS can use), not an official ABS format: none is prescribed by the texts;
 *   territoryOutcomeAggregates (TERRITORY) new referral-outcome measures over the observatory's single suppressed base — DEFINED_NOT_PUBLISHED: no route
 *                              serves them; publishing needs the disclosure review and the owner's separate decision (D2-§6-04).
 * Case level: api/lib/outcome-observations.js caseOutcomeSummary (in the case sections).
 *
 * Invariants (tests: tests/unit/r11m-*.test.js, tests/integration/r11m-*-db.test.js): closure ≠ referral accepted ≠ application submitted ≠ document
 * acknowledged ≠ service received — each is its own metric; silence, a timeout or a refusal is never a success, a failure or a « not received »; the
 * person's answers are shown with eligible / respondents / non-respondents apart and only from 5 respondents; no ranking, no per-professional figure;
 * distributions (median from 5 values, p90 from 10) never give a duration to an unanswered item; no causal claim.
 */
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { activeMemberSql } from '../_utils/share-access.js';
import { notGuestDecoySql } from '../_utils/rdv-guest-decoy.js';
import { capabilityOpen } from '../_utils/capabilities.js';
import { caseworkSchemaInstalled, referralChainSchema } from '../_utils/schema-features.js';
import { definitionsOf, metricDef, metricDictionary } from '../lib/metric-dictionary.js';
import { csvCell, distribution, disagree, effectiveObservations, respondentView, suppressBreakdown } from '../lib/outcome-observations.js';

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

/* ------------------------------------------------------------------------------------------------------------------------- access */
async function isMember(ctx, db) { return Boolean((await one(db, sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`)).ok); }
async function isManager(ctx, db) {
  if (!(await isMember(ctx, db))) return false;
  // the role arrives normalised by requireProStructureContext (lower case); a service caller may pass the upper-case form
  return (await import('./rdv-allocation.js')).isAllocationManager({ ...ctx, role: String(ctx.role || '').toLowerCase() }, db);
}
/** which families this environment serves (a closed capability is « not measured here », never zero) */
export function servedFamilies(envVars = process.env) {
  return { cases: capabilityOpen('pro.case_management', envVars), referrals: capabilityOpen('pro.referrals', envVars), social: capabilityOpen('pro.referrals_social', envVars) };
}

/** one dashboard row: the value and what defines it (the dictionary id is checked) */
const row = (id, section, value, extra = {}) => { metricDef(id); return { id, section, value: value === undefined ? null : value, ...extra }; };

/* ------------------------------------------------------------------------------------------------------------------------- caseload (own) */
export async function caseload(ctx, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env; const now = deps.now || new Date();
  if (!(await isMember(ctx, db))) return { ok: false, status: 403, code: 'forbidden', message: 'Accès refusé.' };
  const fam = servedFamilies(env); const cw = await caseworkSchemaInstalled(db);
  const g = await one(db, sql`SELECT
    (SELECT count(*)::int FROM "ProCase" WHERE "structureId" = ${ctx.structureId} AND "assigneeProUserId" = ${ctx.userId} AND status <> 'CLOSED') AS cases,
    ${cw ? sql`(SELECT count(*)::int FROM "ProCaseEpisode" e JOIN "ProCase" c ON c.id = e."caseId" WHERE c."structureId" = ${ctx.structureId} AND c."assigneeProUserId" = ${ctx.userId} AND e.status = 'PROPOSED')` : sql`NULL::int`} AS proposals,
    ${cw ? sql`(SELECT count(*)::int FROM "ProTask" WHERE "structureId" = ${ctx.structureId} AND "assigneeProUserId" = ${ctx.userId} AND status IN ('OPEN', 'IN_PROGRESS', 'WAITING'))` : sql`NULL::int`} AS "tasksOpen",
    ${cw ? sql`(SELECT count(*)::int FROM "ProTask" WHERE "structureId" = ${ctx.structureId} AND "assigneeProUserId" = ${ctx.userId} AND status IN ('OPEN', 'IN_PROGRESS', 'WAITING') AND "dueAt" < ${now} AND ("snoozedUntil" IS NULL OR "snoozedUntil" < ${now}))` : sql`NULL::int`} AS "tasksOverdue",
    ${fam.referrals ? sql`(SELECT count(*)::int FROM "Referral" WHERE "fromStructureId" = ${ctx.structureId} AND "createdByProUserId" = ${ctx.userId} AND status IN ('SENT', 'ACKNOWLEDGED'))` : sql`NULL::int`} AS "proAwaiting"`);
  const social = fam.social && (await (await import('./social-referrals.js')).socialReferralsAvailable(db))
    ? Number((await one(db, sql`SELECT count(*)::int AS n FROM "SocialReferral" WHERE "fromStructureId" = ${ctx.structureId} AND "createdByProUserId" = ${ctx.userId} AND status = 'SENT'`)).n) : null;
  const awaiting = g.proAwaiting === null && social === null ? null : Number(g.proAwaiting || 0) + Number(social || 0);
  const stalled = cw ? (await (await import('./casework-tasks.js')).stalledSituations(ctx, db)).items?.length ?? null : null;
  const rows = [row('caseload.assigned_live_cases', 'caseload', fam.cases ? g.cases : null), row('caseload.proposals_awaiting_person', 'caseload', fam.cases ? g.proposals : null),
    row('caseload.tasks_open', 'caseload', g.tasksOpen), row('caseload.tasks_overdue', 'caseload', g.tasksOverdue), row('caseload.referrals_awaiting_answer', 'caseload', awaiting),
    row('caseload.stalled_situations', 'caseload', stalled)];
  return { ok: true, status: 200, version: PILOTAGE_VERSION, asOf: now.toISOString(), rows, definitions: definitionsOf(rows.map((r) => r.id)) };
}

/* ------------------------------------------------------------------------------------------------------------------------- structure pilotage */
/** referral funnel of one family and side, by event (one per referral and stage) */
async function funnel(db, family, side, s, from, to) {
  const pro = family === 'pro';
  const T = pro ? sql`"Referral"` : sql`"SocialReferral"`; const E = pro ? sql`"ReferralEvent"` : sql`"SocialReferralEvent"`;
  const mine = side === 'out' ? sql`r."fromStructureId" = ${s}` : sql`r."toStructureId" = ${s} AND r."sentAt" IS NOT NULL`;
  const base = await one(db, sql`SELECT count(*) FILTER (WHERE r."createdAt" >= ${from} AND r."createdAt" < ${to})::int AS proposed,
    count(*) FILTER (WHERE r."sentAt" >= ${from} AND r."sentAt" < ${to})::int AS sent FROM ${T} r WHERE ${mine}`);
  // the receiver's first reaction (an explicit acknowledgement, or an answer that implies reception) — one per referral, dated by its first event
  const reacted = await one(db, sql`SELECT count(*)::int AS n FROM (SELECT e."referralId", min(e."createdAt") AS at FROM ${E} e JOIN ${T} r ON r.id = e."referralId"
    WHERE ${mine} AND e."actorType" = 'RECEIVER' AND e."toStatus" IN ('ACKNOWLEDGED', 'ACCEPTED', 'DECLINED', 'NEEDS_INFO') GROUP BY e."referralId") f WHERE f.at >= ${from} AND f.at < ${to}`);
  const ev = await all(db, sql`SELECT e."toStatus" AS st, e."actorType" AS actor, r."responseCode" AS rc, count(DISTINCT r.id)::int AS n FROM ${E} e JOIN ${T} r ON r.id = e."referralId"
    WHERE ${mine} AND e."createdAt" >= ${from} AND e."createdAt" < ${to} AND e."toStatus" IN ('ACCEPTED', 'DECLINED', 'EXPIRED', 'COMPLETED', 'CANCELLED', 'WITHDRAWN') GROUP BY 1, 2, 3`);
  const sum = (f) => ev.filter(f).reduce((a, x) => a + Number(x.n), 0);
  const declined = {}; for (const x of ev.filter((y) => y.st === 'DECLINED')) declined[x.rc || 'UNKNOWN'] = (declined[x.rc || 'UNKNOWN'] || 0) + Number(x.n);
  return { proposed: Number(base.proposed), sent: Number(base.sent), acknowledged: Number(reacted.n), accepted: sum((x) => x.st === 'ACCEPTED'), declined,
    expired: sum((x) => x.st === 'EXPIRED'), completed: sum((x) => x.st === 'COMPLETED'),
    refusedOrWithdrawn: sum((x) => (x.st === 'CANCELLED' && x.actor === 'CITIZEN') || x.st === 'WITHDRAWN'), lapsed: sum((x) => x.st === 'CANCELLED' && x.actor === 'SYSTEM') };
}
/** hours from sending to the receiver's first reaction, referrals sent in the period; unanswered counted apart */
async function replyHours(db, family, s, from, to) {
  const pro = family === 'pro';
  const T = pro ? sql`"Referral"` : sql`"SocialReferral"`; const E = pro ? sql`"ReferralEvent"` : sql`"SocialReferralEvent"`;
  const r = await all(db, sql`SELECT r.id, extract(epoch FROM (min(e."createdAt") - r."sentAt")) / 3600 AS h FROM ${T} r
    LEFT JOIN ${E} e ON e."referralId" = r.id AND e."actorType" = 'RECEIVER' AND e."toStatus" IN ('ACKNOWLEDGED', 'ACCEPTED', 'DECLINED', 'NEEDS_INFO')
    WHERE r."fromStructureId" = ${s} AND r."sentAt" >= ${from} AND r."sentAt" < ${to} GROUP BY r.id, r."sentAt"`);
  return { answered: r.filter((x) => x.h !== null).map((x) => Number(x.h)), unanswered: r.filter((x) => x.h === null).length };
}
/** distinct referral chains among referrals sent in the period (a follow-up of a declined / expired referral is the same chain) */
async function chains(db, fam, s, from, to) {
  const roots = new Set();
  if (fam.referrals) {
    const chain = (await referralChainSchema(db)).chain === true;
    const list = await all(db, sql`SELECT id, ${chain ? sql`"previousReferralId"` : sql`NULL::text`} AS prev, "sentAt" FROM "Referral" WHERE "fromStructureId" = ${s}`);
    const prev = new Map(list.map((x) => [x.id, x.prev]));
    for (const x of list.filter((y) => y.sentAt && new Date(y.sentAt) >= from && new Date(y.sentAt) < to)) { let at = x.id; for (let i = 0; i < 50 && prev.get(at); i += 1) at = prev.get(at); roots.add(`p:${at}`); }
  }
  if (fam.social) {
    const list = await all(db, sql`SELECT r.id, r."sentAt", (SELECT a.details->>'previousReferralId' FROM "AuditLog" a WHERE a.action = 'SOCIAL_REFERRAL_FOLLOW_UP_PROPOSED' AND a.entity_id = r.id LIMIT 1) AS prev
      FROM "SocialReferral" r WHERE r."fromStructureId" = ${s}`);
    const prev = new Map(list.map((x) => [x.id, x.prev]));
    for (const x of list.filter((y) => y.sentAt && new Date(y.sentAt) >= from && new Date(y.sentAt) < to)) { let at = x.id; for (let i = 0; i < 50 && prev.get(at); i += 1) at = prev.get(at); roots.add(`s:${at}`); }
  }
  return roots.size;
}
const addFunnels = (a, b) => (!a ? b : !b ? a : { proposed: a.proposed + b.proposed, sent: a.sent + b.sent, acknowledged: a.acknowledged + b.acknowledged, accepted: a.accepted + b.accepted,
  declined: Object.entries(b.declined).reduce((m, [k, v]) => ({ ...m, [k]: (m[k] || 0) + v }), { ...a.declined }), expired: a.expired + b.expired, completed: a.completed + b.completed,
  refusedOrWithdrawn: a.refusedOrWithdrawn + b.refusedOrWithdrawn, lapsed: a.lapsed + b.lapsed });

/**
 * The organisation dashboard (directive 03 §13; directive 01 §9 « structure dashboard / rapport d'activité »). Administrators and unit managers only.
 * @param {{ userId: string, structureId: string, role: string }} ctx @param {{ period?: string }} [q]
 * @param {{ db?: any, env?: Record<string, string | undefined>, now?: Date }} [deps]
 */
export async function structurePilotage(ctx, q = {}, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env; const now = deps.now || new Date();
  if (!(await isManager(ctx, db))) return { ok: false, status: 403, code: 'PILOTAGE_MANAGERS_ONLY', message: 'Le pilotage est réservé aux responsables de la structure.' };
  const kind = PERIODS.includes(q.period) ? q.period : 'month';
  const period = pilotagePeriod(kind, now);
  const { from, to } = period; const s = ctx.structureId; const k = K();
  const cw = await caseworkSchemaInstalled(db);
  const served = servedFamilies(env);
  const socialOn = served.social && (await (await import('./social-referrals.js')).socialReferralsAvailable(db));
  const fam = { cases: served.cases && cw, referrals: served.referrals, social: socialOn };
  const withheld = [!served.cases && 'pro.case_management', !served.referrals && 'pro.referrals', !served.social && 'pro.referrals_social'].filter(Boolean);
  const out = [];
  const in14 = new Date(now.getTime() + 14 * day);

  // ── operations (current state)
  const o = fam.cases ? await one(db, sql`SELECT
      (SELECT count(*)::int FROM "ProCaseEpisode" WHERE "structureId" = ${s} AND status = 'ACTIVE' AND kind IN ('FOLLOW_UP', 'ONGOING')) AS active,
      (SELECT count(*)::int FROM "ProCaseEpisode" WHERE "structureId" = ${s} AND status = 'PAUSED') AS paused,
      (SELECT count(*)::int FROM "ProCaseEpisode" WHERE "structureId" = ${s} AND status = 'PROPOSED') AS proposals,
      (SELECT count(DISTINCT d."ownerCitizenId")::int FROM "ProCaseEpisode" e JOIN "ProCase" c ON c.id = e."caseId" JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId"
        WHERE e."structureId" = ${s} AND e.status IN ('ACTIVE', 'PAUSED') AND e.kind IN ('FOLLOW_UP', 'ONGOING') AND d."ownerCitizenId" IS NOT NULL) AS people,
      (SELECT count(DISTINCT c.id)::int FROM "ProCaseEpisode" e JOIN "ProCase" c ON c.id = e."caseId" JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId"
        WHERE e."structureId" = ${s} AND e.status IN ('ACTIVE', 'PAUSED') AND e.kind IN ('FOLLOW_UP', 'ONGOING') AND d."ownerCitizenId" IS NULL) AS "withoutAccount",
      (SELECT count(*)::int FROM "ProCase" c WHERE c."structureId" = ${s} AND c.status <> 'CLOSED'
        AND (c."assigneeProUserId" IS NULL OR NOT EXISTS (SELECT 1 FROM "ProUser" u WHERE u.id = c."assigneeProUserId" AND u.status = 'active'))) AS unassigned,
      (SELECT count(*)::int FROM "ProTask" WHERE "structureId" = ${s} AND status IN ('OPEN', 'IN_PROGRESS', 'WAITING')) AS "tasksOpen",
      (SELECT count(*)::int FROM "ProTask" WHERE "structureId" = ${s} AND status IN ('OPEN', 'IN_PROGRESS', 'WAITING') AND "dueAt" < ${now} AND ("snoozedUntil" IS NULL OR "snoozedUntil" < ${now})) AS "tasksOverdue",
      (SELECT count(*)::int FROM "ProCaseDocumentVersion" WHERE "structureId" = ${s} AND status = 'IN_REVIEW') AS "docsReview",
      (SELECT count(*)::int FROM "AcknowledgementRequest" WHERE "structureId" = ${s} AND status = 'PENDING') AS "acksPending"`) : {};
  const a = await one(db, sql`SELECT
      (SELECT count(*)::int FROM "ProUser" WHERE "structureId" = ${s} AND status = 'active') AS staff,
      (SELECT count(*)::int FROM "ProAppointment" a WHERE a."structureId" = ${s} AND a.status IN ${PENDING_REQUEST_SQL} AND a."startAt" > ${now} AND ${notGuestDecoySql(sql`a."beneficiaryName"`)}) AS "requestsPending",
      (SELECT count(DISTINCT "proUserId")::int FROM "ProTimeOff" WHERE "structureId" = ${s} AND "proUserId" IS NOT NULL AND "startAt" >= ${now} AND "startAt" < ${in14}) AS absences,
      (SELECT count(*)::int FROM "ProTimeOff" WHERE "structureId" = ${s} AND "proUserId" IS NULL AND "endAt" > ${now} AND "startAt" < ${in14}) AS closures
      ${cw ? sql`, (SELECT count(*)::int FROM "ServiceWaitlistEntry" WHERE "structureId" = ${s} AND status IN ('OPEN', 'OFFERED')) AS waitlist,
      (SELECT count(*)::int FROM "OrgUnitMember" WHERE "structureId" = ${s} AND "assignmentKind" IN ('TEMPORARY', 'REPLACEMENT') AND "validFrom" < ${in14} AND "validTo" > ${now}) AS replacements` : sql``}`);
  const v = (x) => (fam.cases ? Number(x) : null);
  out.push(row('ops.active_accompaniments', 'operations', v(o.active)), row('ops.paused_accompaniments', 'operations', v(o.paused)),
    row('ops.proposals_awaiting_person', 'operations', v(o.proposals)),
    row('ops.people_with_live_accompaniment', 'operations', v(o.people), { note: fam.cases ? { casesWithoutAccount: Number(o.withoutAccount) } : undefined }),
    row('ops.active_professionals', 'operations', Number(a.staff)), row('ops.unassigned_live_cases', 'operations', served.cases ? v(o.unassigned) : null),
    row('ops.tasks_open', 'operations', v(o.tasksOpen)), row('ops.tasks_overdue', 'operations', v(o.tasksOverdue)),
    row('ops.requests_pending', 'operations', Number(a.requestsPending)), row('ops.waitlist_open', 'operations', cw ? Number(a.waitlist) : null),
    row('ops.documents_in_review', 'operations', v(o.docsReview)), row('ops.acknowledgements_pending', 'operations', v(o.acksPending)),
    row('ops.upcoming_replacements', 'operations', cw ? Number(a.replacements) : null), row('ops.upcoming_absences', 'operations', Number(a.absences), { note: { structureClosures: Number(a.closures) } }));
  // capacity: the team total of the current Paris week (never per member here)
  let capacity = null;
  try {
    const { fairnessView } = await import('./rdv-allocation.js'); const { readBookingConfig } = await import('./rdv-booking-config.js');
    // the TEAM total (an aggregate, no label leaves here): computed structure-wide for the (already verified) manager too — R11-H AUD-123
    const f = await fairnessView({ ...ctx, role: 'STRUCTURE_ADMIN' }, { config: await readBookingConfig(s, db), now }, db);
    if (f.status === 200) {
      const m = f.body.members;
      capacity = { bookedMinutes: m.reduce((x, y) => x + Number(y.bookedMinutes || 0), 0), declaredMinutes: m.reduce((x, y) => x + Number(y.capacityMinutes || 0), 0),
        membersWithoutDeclaredCapacity: m.filter((y) => !y.capacityMinutes).length, bookableMembers: m.length, week: f.body.week };
    }
  } catch { capacity = null; }
  out.push(row('ops.capacity_week', 'operations', capacity ? capacity.bookedMinutes : null, { denominator: capacity ? capacity.declaredMinutes : null, note: capacity || undefined }));
  // referrals waiting past the receiver's declared window, and the ones flagged for a human (both families)
  const ref = await one(db, sql`SELECT
      ${fam.referrals ? sql`(SELECT count(*)::int FROM "Referral" WHERE "fromStructureId" = ${s} AND status IN ('SENT', 'ACKNOWLEDGED', 'NEEDS_INFO') AND "dueAt" < ${now})` : sql`NULL::int`} AS "proOut",
      ${fam.referrals ? sql`(SELECT count(*)::int FROM "Referral" WHERE "toStructureId" = ${s} AND "sentAt" IS NOT NULL AND status IN ('SENT', 'ACKNOWLEDGED') AND "dueAt" < ${now})` : sql`NULL::int`} AS "proIn",
      ${fam.social ? sql`(SELECT count(*)::int FROM "SocialReferral" WHERE "fromStructureId" = ${s} AND status = 'SENT' AND "dueAt" < ${now})` : sql`NULL::int`} AS "socOut",
      ${fam.social ? sql`(SELECT count(*)::int FROM "SocialReferral" WHERE "toStructureId" = ${s} AND status = 'SENT' AND "dueAt" < ${now})` : sql`NULL::int`} AS "socIn"`);
  const both = (x, y) => (x === null && y === null ? null : Number(x || 0) + Number(y || 0));
  const { stalledReferralItems } = await import('./referral-lifecycle.js');
  const stalled = (fam.referrals || fam.social) ? (await stalledReferralItems({ ...ctx, role: 'STRUCTURE_ADMIN' }, db, { now })).filter((x) => (x.family === 'pro' ? fam.referrals : fam.social)) : [];
  out.push(row('ops.referrals_unanswered_sent', 'operations', both(ref.proOut, ref.socOut), { breakdown: { pro: ref.proOut, social: ref.socOut } }),
    row('ops.referrals_unanswered_received', 'operations', both(ref.proIn, ref.socIn), { breakdown: { pro: ref.proIn, social: ref.socIn } }),
    row('ops.referrals_follow_up_needed', 'operations', (fam.referrals || fam.social) ? stalled.filter((x) => x.why !== 'NO_ANSWER_IN_WINDOW').length : null));

  // ── requests (addendum 02 §6) — the indicators of rdv-allocation-indicators.js, same definitions
  const { allocationIndicators } = await import('./rdv-allocation-indicators.js');
  const req = await allocationIndicators(s, period, db);
  const rc = req.counts || {};
  out.push(row('req.received', 'requests', req.available ? rc.requestsReceived ?? null : null), row('req.auto_allocated', 'requests', req.available ? rc.autoAllocated ?? null : null),
    row('req.manual', 'requests', req.available ? rc.manuallyHandled ?? null : null), row('req.refused_by_reason', 'requests', req.available ? sumOf(rc.refusedByReason) : null, { breakdown: req.available ? rc.refusedByReason || {} : undefined }),
    row('req.expired', 'requests', req.available ? rc.expired ?? null : null));

  // ── attendance (appointments of the period already past) and interventions held
  const until = new Date(Math.min(to.getTime(), now.getTime()));
  const at = await one(db, sql`SELECT count(*) FILTER (WHERE status IN ('booked', 'confirmed', 'locked', 'done', 'no_show'))::int AS past, count(*) FILTER (WHERE status = 'done')::int AS done,
      count(*) FILTER (WHERE status = 'no_show')::int AS "noShow", count(*) FILTER (WHERE status = 'cancelled')::int AS cancelled
    FROM "ProAppointment" a WHERE a."structureId" = ${s} AND a."startAt" >= ${from} AND a."startAt" < ${until} AND ${notGuestDecoySql(sql`a."beneficiaryName"`)}`);
  const recorded = Number(at.done) + Number(at.noShow);
  out.push(row('att.appointments_past', 'attendance', Number(at.past), { note: { cancelled: Number(at.cancelled) } }),
    row('att.attended', 'attendance', Number(at.done), { denominator: Number(at.past) }), row('att.no_show', 'attendance', Number(at.noShow), { denominator: Number(at.past) }),
    row('att.not_recorded', 'attendance', Number(at.past) - recorded, { denominator: Number(at.past) }),
    row('att.attendance_rate', 'attendance', recorded >= k ? Math.round((1000 * Number(at.done)) / recorded) / 10 : null, { denominator: recorded, unit: 'PERCENT', withheldBelow: recorded < k ? k : undefined }));
  if (fam.cases) {
    const ch = await all(db, sql`SELECT channel, count(*)::int AS n FROM "ProCaseContact" WHERE "structureId" = ${s} AND attendance = 'HELD' AND "correctionOfContactId" IS NULL
      AND "occurredAt" >= ${from} AND "occurredAt" < ${to} GROUP BY channel`);
    out.push(row('att.interventions_held', 'attendance', ch.reduce((x, y) => x + Number(y.n), 0), { breakdown: Object.fromEntries(ch.map((x) => [x.channel, Number(x.n)])) }));
  } else out.push(row('att.interventions_held', 'attendance', null));

  // ── referrals of the period (both families kept apart in the breakdown)
  const fo = { pro: fam.referrals ? await funnel(db, 'pro', 'out', s, from, to) : null, social: fam.social ? await funnel(db, 'social', 'out', s, from, to) : null };
  const fi = { pro: fam.referrals ? await funnel(db, 'pro', 'in', s, from, to) : null, social: fam.social ? await funnel(db, 'social', 'in', s, from, to) : null };
  const O = addFunnels(fo.pro, fo.social); const I = addFunnels(fi.pro, fi.social);
  const fb = (f, key) => ({ pro: f.pro ? f.pro[key] : null, social: f.social ? f.social[key] : null });
  const any = Boolean(O);
  out.push(row('ref.out.proposed', 'referrals', any ? O.proposed : null, { breakdown: fb(fo, 'proposed') }), row('ref.out.sent', 'referrals', any ? O.sent : null, { breakdown: fb(fo, 'sent') }),
    row('ref.out.acknowledged', 'referrals', any ? O.acknowledged : null, { breakdown: fb(fo, 'acknowledged') }), row('ref.out.accepted', 'referrals', any ? O.accepted : null, { breakdown: fb(fo, 'accepted') }),
    row('ref.out.declined', 'referrals', any ? sumOf(O.declined) : null, { breakdown: any ? O.declined : undefined }), row('ref.out.expired', 'referrals', any ? O.expired : null, { breakdown: fb(fo, 'expired') }),
    row('ref.out.completed_declared', 'referrals', any ? O.completed : null, { breakdown: fb(fo, 'completed') }),
    row('ref.out.refused_or_withdrawn', 'referrals', any ? O.refusedOrWithdrawn : null, { note: any ? { lapsedWithoutAnswer: O.lapsed } : undefined }),
    row('ref.out.chains', 'referrals', any ? await chains(db, fam, s, from, to) : null),
    row('ref.in.received', 'referrals', I ? I.sent : null, { breakdown: fb(fi, 'sent') }), row('ref.in.accepted', 'referrals', I ? I.accepted : null),
    row('ref.in.declined', 'referrals', I ? sumOf(I.declined) : null, { breakdown: I ? I.declined : undefined }), row('ref.in.expired', 'referrals', I ? I.expired : null));
  const rh = { answered: [], unanswered: 0 };
  for (const f of ['pro', 'social'].filter((x) => (x === 'pro' ? fam.referrals : fam.social))) { const r = await replyHours(db, f, s, from, to); rh.answered.push(...r.answered); rh.unanswered += r.unanswered; }
  out.push(row('ref.reply_hours', 'referrals', any ? distribution(rh.answered, DIST_MIN()) : null, { note: any ? { unanswered: rh.unanswered } : undefined }));

  // ── outcomes of the episodes closed in the period
  if (fam.cases) out.push(...(await outcomeRows(db, s, from, to, k)));
  else for (const id of ['out.episodes_closed', 'out.episodes_reopened', 'out.interruptions', 'out.goal_achievement_professional', 'out.goal_achievement_citizen', 'out.goal_disagreement',
    'out.citizen_receipt', 'out.citizen_feedback', 'out.service_delivered', 'out.applications', 'out.official_responses', 'q.outcome_unknown']) out.push(row(id, id.startsWith('q.') ? 'quality' : 'outcomes', null));

  // ── quality (M11): suggestions, never a block
  const managers = await (await import('./referral-lifecycle.js')).backupManagers(db, s);
  const qa = fam.cases ? await one(db, sql`SELECT
      (SELECT count(*)::int FROM "ProCaseEpisode" e WHERE e."structureId" = ${s} AND e.status = 'ACTIVE'
        AND NOT EXISTS (SELECT 1 FROM "ProTask" t WHERE t."caseId" = e."caseId" AND t.status IN ('OPEN', 'IN_PROGRESS', 'WAITING') AND t."dueAt" > ${now})
        AND NOT EXISTS (SELECT 1 FROM "ProCaseAppointmentLink" l JOIN "ProAppointment" a ON a.id = l."appointmentId" WHERE l."caseId" = e."caseId" AND a."startAt" > ${now} AND a.status NOT IN ('cancelled'))) AS "noNext",
      (SELECT count(DISTINCT c.id)::int FROM "ProCase" c JOIN "ProTask" t ON t."caseId" = c.id WHERE c."structureId" = ${s} AND c.status = 'CLOSED' AND t.status IN ('OPEN', 'IN_PROGRESS', 'WAITING')) AS "closedOpen",
      (SELECT count(*)::int FROM (SELECT DISTINCT ON ("caseId", "goalKey") status, "dueAt" FROM "ProCaseGoal" WHERE "structureId" = ${s} ORDER BY "caseId", "goalKey", version DESC) g
        WHERE g.status = 'ACTIVE' AND g."dueAt" IS NULL) AS "goalsNoDue"`) : {};
  out.push(row('q.live_without_next_step', 'quality', v(qa.noNext)), row('q.closed_with_open_tasks', 'quality', v(qa.closedOpen)), row('q.goals_without_due_date', 'quality', v(qa.goalsNoDue)),
    row('q.backup_managers', 'quality', managers.length));

  const { replyWindowOf } = await import('./referral-lifecycle.js');
  const scope = await (await import('./pro-org.js')).managerScope(ctx, db, { now });
  return { ok: true, status: 200, version: PILOTAGE_VERSION, dictionaryVersion: metricDictionary().version, asOf: now.toISOString(),
    period: { kind: period.kind, label: period.label, from: from.toISOString(), to: to.toISOString(), timeZone: TIME_ZONE, complete: period.complete },
    rows: out, definitions: definitionsOf(out.map((r) => r.id)), withheldCapabilities: withheld, smallCell: k,
    // R11-H (AUD-225): the counts stay the structure's aggregate; the LIST names members, so a unit manager only gets the items of their units' members
    // (and the ones nobody in particular holds); the administrator gets them all
    stalledScope: scope ? 'UNITS' : 'STRUCTURE',
    stalledReferrals: stalled.filter((x) => !scope || (x.responsible?.kind === 'MEMBER' ? scope.memberIds.has(String(x.responsible.id))
      : x.ownerProUserId ? scope.memberIds.has(String(x.ownerProUserId)) : true)).map(({ responsible, ...x }) => ({ ...x, responsible: responsible.kind === 'MEMBER' ? { kind: 'MEMBER', label: responsible.label } : responsible })),
    replyWindow: { pro: await replyWindowOf(db, s, 'pro'), social: await replyWindowOf(db, s, 'social') }, notCausal: NOT_CAUSAL };
}
const sumOf = (o) => Object.values(o || {}).reduce((a, b) => a + Number(b || 0), 0);

/** the outcome rows of one period (episodes closed in it; observations in it) */
async function outcomeRows(db, s, from, to, k) {
  const out = [];
  const closed = await all(db, sql`SELECT e.id, e.kind, e."closureReasonCode" AS reason, e."caseId", d."ownerCitizenId" AS owner FROM "ProCaseEpisode" e JOIN "ProCase" c ON c.id = e."caseId"
    JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId" WHERE e."structureId" = ${s} AND e."closedAt" >= ${from} AND e."closedAt" < ${to}`);
  const byReason = {}; for (const e of closed) byReason[e.reason] = (byReason[e.reason] || 0) + 1;
  const reopened = Number((await one(db, sql`SELECT count(*)::int AS n FROM "ProCaseEpisode" WHERE "structureId" = ${s} AND "previousEpisodeId" IS NOT NULL AND "openedAt" >= ${from} AND "openedAt" < ${to}`)).n);
  out.push(row('out.episodes_closed', 'outcomes', closed.length, { breakdown: byReason }), row('out.episodes_reopened', 'outcomes', reopened),
    row('out.interruptions', 'outcomes', closed.filter((e) => INTERRUPTION_REASONS.includes(e.reason)).length, { breakdown: Object.fromEntries(INTERRUPTION_REASONS.map((r) => [r, byReason[r] || 0])) }));
  const ids = closed.map((e) => e.id);
  const obs = ids.length ? await all(db, sql`SELECT id, "episodeId", "goalKey", dimension, "valueCode", source, "sourceRef", "observedAt", "correctionOfId" FROM "OutcomeObservation"
    WHERE "structureId" = ${s} AND "episodeId" IN (${sql.join(ids.map((x) => sql`${x}`), sql`, `)}) LIMIT 50000`) : [];
  const eff = effectiveObservations(obs);
  const goals = new Map();   // (episode|goal) → { pro, cit, owner }
  const ownerOf = new Map(closed.map((e) => [e.id, e.owner]));
  for (const x of eff.filter((y) => y.dimension === 'GOAL_ACHIEVEMENT' && y.goalKey)) {
    const key = `${x.episodeId}|${x.goalKey}`; const g = goals.get(key) || { owner: ownerOf.get(x.episodeId) };
    if (x.source === 'PROFESSIONAL') g.pro = x.valueCode; if (x.source === 'CITIZEN') g.cit = x.valueCode;
    goals.set(key, g);
  }
  const count = (list) => list.reduce((m, x) => ({ ...m, [x]: (m[x] || 0) + 1 }), {});
  const G = [...goals.values()];
  out.push(row('out.goal_achievement_professional', 'outcomes', G.filter((g) => g.pro).length, { breakdown: count(G.filter((g) => g.pro).map((g) => g.pro)), denominator: G.length }));
  const eligibleGoals = G.filter((g) => g.owner);
  out.push(row('out.goal_achievement_citizen', 'outcomes', null, { respondents: respondentView({ eligible: eligibleGoals.length, counts: count(eligibleGoals.filter((g) => g.cit).map((g) => g.cit)) }, { k, minRespondents: k }) }));
  const both = G.filter((g) => g.pro && g.cit && !['UNKNOWN', 'PREFER_NOT_TO_SAY'].includes(g.pro) && !['UNKNOWN', 'PREFER_NOT_TO_SAY'].includes(g.cit));
  const dis = both.filter((g) => disagree(g.pro, g.cit)).length;
  out.push(row('out.goal_disagreement', 'outcomes', both.length >= k ? suppressBreakdown({ d: dis, a: both.length - dis }, k).cells.d : null, { denominator: both.length, withheldBelow: both.length < k ? k : undefined }));
  // the person's own answers per closed episode (eligible: the dossier belongs to an account that can answer in Mon Espace)
  const eligibleEp = closed.filter((e) => e.owner);
  for (const [id, dim] of [['out.citizen_receipt', 'CITIZEN_REPORTED_RECEIPT'], ['out.citizen_feedback', 'CITIZEN_FEEDBACK']]) {
    const ans = new Map(eff.filter((x) => x.dimension === dim && x.source === 'CITIZEN' && x.episodeId).map((x) => [x.episodeId, x.valueCode]));
    out.push(row(id, 'outcomes', null, { respondents: respondentView({ eligible: eligibleEp.length, counts: count(eligibleEp.filter((e) => ans.has(e.id)).map((e) => ans.get(e.id))) }, { k, minRespondents: k }) }));
  }
  // observations dated in the period (not tied to a closure): service delivered, démarches, official responses
  const inPeriod = effectiveObservations(await all(db, sql`SELECT id, "episodeId", "goalKey", dimension, "valueCode", source, "sourceRef", "observedAt", "correctionOfId", "caseId" FROM "OutcomeObservation"
    WHERE "structureId" = ${s} AND dimension IN ('SERVICE_DELIVERED', 'APPLICATION', 'OFFICIAL_RESPONSE') AND "observedAt" < ${to} LIMIT 50000`)).filter((x) => new Date(x.observedAt) >= from);
  const sd = inPeriod.filter((x) => x.dimension === 'SERVICE_DELIVERED');
  out.push(row('out.service_delivered', 'outcomes', sd.length, { breakdown: count(sd.map((x) => `${x.valueCode}·${x.source}`)) }));
  for (const [id, dim] of [['out.applications', 'APPLICATION'], ['out.official_responses', 'OFFICIAL_RESPONSE']]) {
    const latest = new Map();
    for (const x of inPeriod.filter((y) => y.dimension === dim)) { const key = `${x.caseId}|${x.sourceRef}`; const cur = latest.get(key); if (!cur || new Date(x.observedAt) > new Date(cur.observedAt)) latest.set(key, x); }
    out.push(row(id, 'outcomes', latest.size, { breakdown: count([...latest.values()].map((x) => x.valueCode)) }));
  }
  const pro = G.filter((g) => g.pro);
  out.push(row('q.outcome_unknown', 'quality', pro.filter((g) => g.pro === 'UNKNOWN').length, { denominator: pro.length }));
  return out;
}

/* ------------------------------------------------------------------------------------------------------------------------- ABS-compatible CSV */
export const ABS_COLUMNS = Object.freeze(['schema', 'indicateur', 'version', 'unite', 'debut', 'fin', 'fuseau', 'detail', 'valeur', 'denominateur', 'statut']);
/** the indicators exported (period figures only; the current-state operations and the internal quality list are not part of an ABS) */
export const ABS_INDICATORS = Object.freeze(['req.received', 'req.refused_by_reason', 'att.appointments_past', 'att.attended', 'att.no_show', 'att.not_recorded', 'att.interventions_held',
  'ref.out.sent', 'ref.out.accepted', 'ref.out.declined', 'ref.out.expired', 'ref.out.chains', 'ref.in.received', 'ref.in.accepted', 'ref.in.declined', 'ref.reply_hours',
  'out.episodes_closed', 'out.interruptions', 'out.citizen_receipt', 'out.applications', 'out.official_responses']);
/**
 * The ABS CSV of a COMPLETE period (month, quarter, year — never the running month). Every count below 5 is masked (« <5 »), with a complementary mask
 * in each breakdown; the person's answers only from 5 respondents; distributions only from 5 / 10 values. No name, no id, no text, no per-professional row.
 */
export async function absCsv(ctx, q = {}, deps = {}) {
  const kind = ['month', 'quarter', 'year'].includes(q.period) ? q.period : 'quarter';
  const p = await structurePilotage(ctx, { period: kind }, deps);
  if (!p.ok) return p;
  const k = p.smallCell; const lines = [ABS_COLUMNS];
  const put = (id, detail, value, denominator, status) => {
    const d = metricDef(id);
    lines.push([ABS_SCHEMA, id, d.version, d.unit, p.period.from, p.period.to, TIME_ZONE, detail, value, denominator ?? '', status]);
  };
  const masked = (n) => (n === null || n === undefined ? ['', 'NON_MESURE'] : n > 0 && n < k ? [`<${k}`, 'MASQUE'] : [n, 'PUBLIE']);
  // AUD-118: rows that add up (or overlap) are masked TOGETHER, so a masked cell is never recovered by subtraction:
  //   attended + no_show + not_recorded = appointments_past  → one small part masks the three parts;
  //   the interruption reasons are a subset of the closure reasons → any masked closure cell withholds the interruption total and its breakdown.
  const small = (n) => typeof n === 'number' && n > 0 && n < k;
  const rowOf = (id) => p.rows.find((x) => x.id === id);
  const forced = new Set();
  const parts = ['att.attended', 'att.no_show', 'att.not_recorded'];
  if (parts.some((id) => small(rowOf(id)?.value))) parts.forEach((id) => forced.add(id));
  const closedBreakdown = rowOf('out.episodes_closed')?.breakdown;
  const closedHasMask = closedBreakdown && suppressBreakdown(Object.fromEntries(Object.entries(closedBreakdown).map(([c, n]) => [c, Number(n || 0)])), k).masked > 0;
  for (const id of ABS_INDICATORS) {
    const r = p.rows.find((x) => x.id === id);
    if (!r) continue;
    if (forced.has(id) && r.value !== null && r.value !== undefined && r.value > 0) { put(id, 'total', '', '', 'MASQUE'); continue; }
    if (id === 'out.interruptions' && closedHasMask) { put(id, 'total', '', '', 'MASQUE'); continue; }
    if (id === 'ref.reply_hours') {
      if (r.value === null) { put(id, 'mediane', '', '', 'NON_MESURE'); continue; }
      put(id, 'n', ...masked(r.value.n).slice(0, 1), '', masked(r.value.n)[1]);
      put(id, 'mediane', r.value.median ?? '', '', r.value.median === null ? 'TROP_PEU' : 'PUBLIE');
      put(id, 'p90', r.value.p90 ?? '', '', r.value.p90 === null ? 'TROP_PEU' : 'PUBLIE');
      continue;
    }
    if (r.respondents) {
      const v = r.respondents;
      put(id, 'eligibles', ...[masked(v.eligible)[0]], '', masked(v.eligible)[1]);
      put(id, 'repondants', ...[masked(v.respondents)[0]], '', masked(v.respondents)[1]);
      if (v.withheld) { put(id, 'reponses', '', '', 'TROP_PEU_DE_REPONDANTS'); continue; }
      for (const [code, n] of Object.entries(v.cells)) put(id, code, n === null ? `<${k}` : n, v.respondents, n === null ? 'MASQUE' : 'PUBLIE');
      continue;
    }
    const [val, status] = masked(r.value);
    put(id, 'total', val, r.denominator === undefined || r.denominator === null ? '' : masked(r.denominator)[0], status);
    if (r.breakdown && r.value !== null && !('pro' in r.breakdown && 'social' in r.breakdown)) {
      const { cells } = suppressBreakdown(Object.fromEntries(Object.entries(r.breakdown).map(([c, n]) => [c, Number(n || 0)])), k);
      for (const [code, n] of Object.entries(cells)) put(id, code, n === null ? `<${k}` : n, '', n === null ? 'MASQUE' : 'PUBLIE');
    }
  }
  const csv = `\uFEFF${lines.map((l) => l.map(csvCell).join(',')).join('\r\n')}\r\n`;
  return { ok: true, status: 200, csv, period: p.period, rows: lines.length - 1 };
}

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
