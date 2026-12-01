/**
 * R11 phase D (addendum 02 §3, register D2-§3-01…07, D2-§5-03/04, D2-§6-02) — the database side of the v2 team allocation. It is NOT a second engine:
 * api/_services/rdv-team.js (candidatesFor / teamSlots / pickUnderLockV2) and api/_handlers/rdv.js (bookTeamSlotV2) call it for a structure that opted
 * into the V2 engine (rdv-booking-config.js allocationV2) on a database with migration 0066 (caseworkSchemaInstalled). Pure rules:
 * api/lib/rdv-allocation-rules.js.
 *
 * Reads: ProUser (active, role, MFA), ProUserFunction (confirmed, valid), OrgUnitMember (REPLACEMENT / TEMPORARY assignments with replacesProUserId and a
 * validity window), ProAppointment (week usage, last allocation), rdvMemberHours / ProAvailabilityRule (weekly capacity basis), StructureResource /
 * AppointmentResource (shared resources). Writes: AppointmentAllocation (append-only, internal), AppointmentResource — both inside the booking transaction.
 *
 * Visibility: the allocation record is internal. Coordinators (administrator, schedule managers, unit COORDINATOR / MANAGER) see the whole record; the
 * assigned professional sees the mode and their own reason codes; nobody else, never a public route, never the person (D2-§2-06, D2-§3-06).
 */
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { ACTIVE_APPOINTMENT_STATUSES } from '../_utils/pro-rdv.js';
import { caseworkSchemaInstalled } from '../_utils/schema-features.js';
import { canManageSchedule } from '../_utils/schedule-permissions.js';
import { AUTH_ROLE } from '../_utils/auth.js';
import { capabilityOpen } from '../_utils/capabilities.js';
import { CODES, RULE_VERSION, capacityState, insideWindows, parisDay, parisWeek, staticEligibility, weeklyMinutes } from '../lib/rdv-allocation-rules.js';
import { allocationV2, serviceScopeRefusal } from './rdv-booking-config.js';
import { readMemberHours } from './rdv-member-hours.js';

/** @typedef {import('./rdv-booking-config.js').BookingConfig} BookingConfig */
/** @typedef {{ start: Date, end: Date }} Interval */
/** CR-01 C1 (décision du responsable 01/12/2026): the label of a member without a display name — « Membre » and the last four characters of the account id, never the e-mail */
export const NEUTRAL_MEMBER_LABEL_SQL = sql`'Membre ' || right(u.id, 4)`;
/** @typedef {{ id: string, email: string, displayName: string | null, jobTitle: string | null, selectable: boolean, windows?: Interval[] | null }} Candidate */
/** @typedef {any} Runner the pool or a transaction */

/** @type {(r: any) => any[]} */
const rowsOf = (r) => (Array.isArray(r?.rows) ? r.rows : Array.isArray(r) ? r : []);
const ACTIVE = sql.raw(`(${ACTIVE_APPOINTMENT_STATUSES.map((/** @type {any} */ s) => `'${s}'`).join(', ')})`);

/**
 * is the v2 engine really on for this structure: opted in AND the capability `rdv.allocation_v2` is open (closed in Production until its AIPD line is
 * signed and the owner lists it) AND this database has migration 0066. Otherwise the R42 engine runs exactly as before.
 * @param {BookingConfig} config @param {Runner} [database] @param {Record<string, string | undefined>} [envVars]
 */
export async function allocationV2Active(config, database = defaultDb, envVars = process.env) {
  return allocationV2(config) && capabilityOpen('rdv.allocation_v2', envVars) && (await caseworkSchemaInstalled(database));
}

/**
 * Members of the structure with what the static rules need, and the static eligibility for one service / modality at one instant.
 * @param {Runner} runner @param {{ structureId: string, serviceId: string, mode: string | null, config: BookingConfig, at: Date }} input
 * @returns {Promise<{ considered: Array<{ m: string, codes: string[] }>, eligible: Candidate[], replacing: Map<string, string> }>}
 */
export async function evaluateTeamV2(runner, { structureId, serviceId, mode, config, at }) {
  const members = rowsOf(await runner.execute(sql`SELECT u.id, u.email, p."displayName" AS "displayName", p."jobTitle" AS "jobTitle"
    FROM "ProUser" u LEFT JOIN "ProProfile" p ON p."proUserId" = u.id
    WHERE u."structureId" = ${structureId} AND u.status = 'active' AND upper(u.role) IN ('PRO', 'STRUCTURE_ADMIN') AND u.mfa_enabled = true
    ORDER BY u.id`));
  const ids = members.map((/** @type {any} */ m) => String(m.id));
  const required = config.services[serviceId]?.requiredFunctions || [];
  /** @type {Map<string, Set<string>>} */
  const functions = new Map();
  if (required.length && ids.length) {
    const rows = rowsOf(await runner.execute(sql`SELECT "proUserId" AS pro, "functionCode" AS code FROM "ProUserFunction"
      WHERE "structureId" = ${structureId} AND "confirmedAt" IS NOT NULL AND "validFrom" <= ${at} AND ("validTo" IS NULL OR "validTo" > ${at})
        AND "proUserId" = ANY(${`{${ids.join(',')}}`}::text[])`));
    for (const r of rows) { const s = functions.get(String(r.pro)) || new Set(); s.add(String(r.code)); functions.set(String(r.pro), s); }
  }
  // replacements: member X replaces colleague Y over [validFrom, validTo) — X may then take Y's services in that window (allocation only)
  const repl = ids.length ? rowsOf(await runner.execute(sql`SELECT "proUserId" AS pro, "replacesProUserId" AS replaced, "validFrom" AS "from", "validTo" AS "to" FROM "OrgUnitMember"
    WHERE "structureId" = ${structureId} AND "replacesProUserId" IS NOT NULL AND "assignmentKind" IN ('REPLACEMENT', 'TEMPORARY') AND "validTo" > ${new Date(at.getTime() - 86_400_000)}`)) : [];
  /** @type {Map<string, string>} */
  const replacing = new Map();
  /** @type {Array<{ m: string, codes: string[] }>} */
  const considered = [];
  /** @type {Candidate[]} */
  const eligible = [];
  for (const r of members) {
    const id = String(r.id);
    const member = config.team.members[id];
    const windows = repl.filter((/** @type {any} */ x) => String(x.pro) === id).filter((/** @type {any} */ x) => {
      const replaced = config.team.members[String(x.replaced)];
      return replaced && replaced.bookable && serviceScopeRefusal(config, replaced, serviceId) === null;
    }).map((/** @type {any} */ x) => ({ start: new Date(x.from), end: new Date(x.to) }));
    for (const x of repl) if (String(x.pro) === id && new Date(x.from) <= at && at < new Date(x.to)) replacing.set(id, String(x.replaced));
    const verdict = staticEligibility({ member, scopeRefusal: member ? serviceScopeRefusal(config, member, serviceId) : 'SERVICE_NOT_AUTHORISED', mode,
      requiredFunctions: required, confirmedFunctions: functions.get(id) || new Set(), replacementWindows: windows });
    considered.push({ m: id, codes: verdict.codes });
    if (!verdict.ok || !member) continue;
    const displayName = typeof r.displayName === 'string' && r.displayName.trim() ? r.displayName.trim().slice(0, 80) : null;
    eligible.push({ id, email: String(r.email), displayName, jobTitle: typeof r.jobTitle === 'string' && r.jobTitle.trim() ? r.jobTitle.trim().slice(0, 80) : null,
      selectable: member.selectable && Boolean(displayName), windows: verdict.windows });
  }
  return { considered, eligible, replacing };
}

/**
 * Week / day usage of members around instants (Paris weeks covering [from, to]); counts only active appointments assigned to them.
 * @param {Runner} runner @param {string} structureId @param {string[]} memberIds @param {{ from: Date, to: Date }} range @param {string | null} [exceptId]
 * @returns {Promise<Array<{ pro: string, startAt: Date, minutes: number }>>}
 */
export async function memberBookings(runner, structureId, memberIds, range, exceptId = null) {
  if (!memberIds.length) return [];
  const from = parisWeek(range.from).from; const to = parisWeek(range.to).to;
  const rows = rowsOf(await runner.execute(sql`SELECT "createdByProUserId" AS pro, "startAt", "endAt" FROM "ProAppointment"
    WHERE "structureId" = ${structureId} AND status IN ${ACTIVE} AND "createdByProUserId" = ANY(${`{${memberIds.join(',')}}`}::text[])
      AND "startAt" >= ${from} AND "startAt" < ${to} ${exceptId ? sql`AND id <> ${exceptId}` : sql``}`));
  return rows.map((/** @type {any} */ r) => ({ pro: String(r.pro), startAt: new Date(r.startAt), minutes: Math.max(0, Math.round((new Date(r.endAt).getTime() - new Date(r.startAt).getTime()) / 60_000)) }));
}

/** @param {Array<{ pro: string, startAt: Date, minutes: number }>} bookings @param {string} pro @param {Date} at */
export function usageAt(bookings, pro, at) {
  const week = parisWeek(at); const day = parisDay(at);
  const mine = bookings.filter((/** @type {any} */ b) => b.pro === pro && b.startAt >= week.from && b.startAt < week.to);
  return { dayCount: mine.filter((/** @type {any} */ b) => parisDay(b.startAt) === day).length, weekCount: mine.length, weekMinutes: mine.reduce((s, b) => s + b.minutes, 0) };
}

/**
 * Weekly capacity bases: each member's own weekly hours (rdvMemberHours, when set) and the structure's opening hours.
 * @param {Runner} runner @param {string} structureId @param {string[]} memberIds
 * @returns {Promise<{ member: Map<string, number | null>, structure: number }>}
 */
export async function capacityBases(runner, structureId, memberIds) {
  const hours = await readMemberHours(structureId, memberIds, runner);
  /** @type {Map<string, number | null>} */
  const member = new Map();
  for (const id of memberIds) { const own = hours.get(id); member.set(id, own && Array.isArray(own.weekly) ? weeklyMinutes(own.weekly) || null : null); }
  const rules = rowsOf(await runner.execute(sql`SELECT weekday, "startTime", "endTime" FROM "ProAvailabilityRule" WHERE "structureId" = ${structureId} AND "isActive" = true`));
  return { member, structure: weeklyMinutes(rules.map((/** @type {any} */ r) => ({ weekday: Number(r.weekday), startTime: String(r.startTime), endTime: String(r.endTime) }))) };
}

/** when each member was last given an appointment of this structure (createdAt of their latest assigned one) @param {Runner} runner @param {string} structureId @param {string[]} memberIds */
export async function lastAllocations(runner, structureId, memberIds) {
  /** @type {Map<string, Date>} */
  const out = new Map();
  if (!memberIds.length) return out;
  const rows = rowsOf(await runner.execute(sql`SELECT "createdByProUserId" AS pro, max("createdAt") AS last FROM "ProAppointment"
    WHERE "structureId" = ${structureId} AND "createdByProUserId" = ANY(${`{${memberIds.join(',')}}`}::text[]) GROUP BY "createdByProUserId"`));
  for (const r of rows) if (r.last) out.set(String(r.pro), new Date(r.last));
  return out;
}

/**
 * A capacity / window filter for slot LISTS (truthful availability: a slot is listed for a member only if the booking would accept it).
 * @param {Runner} runner @param {{ structureId: string, service: { durationMinutes: number }, config: BookingConfig, candidates: Candidate[], range: { from: Date, to: Date } }} input
 * @returns {Promise<(memberId: string, slot: { startAt: string, endAt: string }) => boolean>}
 */
export async function slotFilterV2(runner, { structureId, service, config, candidates, range }) {
  const ids = candidates.map((/** @type {any} */ c) => c.id);
  const [bookings, bases] = await Promise.all([memberBookings(runner, structureId, ids, range), capacityBases(runner, structureId, ids)]);
  const byId = new Map(candidates.map((/** @type {any} */ c) => [c.id, c]));
  return (memberId, slot) => {
    const c = byId.get(memberId);
    const start = new Date(slot.startAt); const end = new Date(slot.endAt);
    if (!c || !insideWindows(c.windows || null, start, end)) return false;
    const cap = capacityState({ capacity: config.team.members[memberId]?.capacity, usage: usageAt(bookings, memberId, start), durationMinutes: service.durationMinutes,
      memberWeeklyMinutes: bases.member.get(memberId) ?? null, structureWeeklyMinutes: bases.structure });
    return cap.code === null;
  };
}

/** a booking that would overlap another active appointment of the same member (or an unassigned one) — DB-level re-check after the insert */
export class OverlapError extends Error { constructor() { super('OVERLAP_UNDER_LOCK'); this.name = 'OverlapError'; this.code = 'OVERLAP_UNDER_LOCK'; } }

/**
 * Inside the booking transaction, AFTER the insert and with the member's row locked (SELECT … FOR UPDATE): is there another active appointment of this
 * member (or an unassigned one, which blocks everyone) overlapping [startAt, endAt)? Throws OverlapError (the caller rolls the transaction back).
 * @param {Runner} tx @param {{ appointmentId: string, structureId: string, proUserId: string, startAt: Date, endAt: Date }} input
 */
export async function assertNoOverlapUnderLock(tx, { appointmentId, structureId, proUserId, startAt, endAt }) {
  const [hit] = rowsOf(await tx.execute(sql`SELECT 1 AS hit FROM "ProAppointment" WHERE "structureId" = ${structureId} AND id <> ${appointmentId}
    AND status IN ${ACTIVE} AND ("createdByProUserId" = ${proUserId} OR "createdByProUserId" IS NULL)
    AND "startAt" < ${endAt} AND "endAt" > ${startAt} LIMIT 1`));
  if (hit) throw new OverlapError();
}

/**
 * Writes one AppointmentAllocation row (append-only) inside the caller's transaction. `considered` holds internal ids and reason codes only.
 * @param {Runner} tx @param {{ structureId: string, appointmentId: string, mode: string, considered: Array<{ m: string, codes: string[], ratio?: number, basis?: string }>,
 *   eligibleCount: number, chosenProUserId: string | null, reasonCodes: string[], continuity: boolean, capacityBasis: string, decidedByProUserId?: string | null,
 *   supersedesAllocationId?: string | null }} row
 */
export async function recordAllocation(tx, row) {
  const id = crypto.randomUUID();
  const reasons = `{${row.reasonCodes.filter((/** @type {any} */ c) => /^[A-Z][A-Z0-9_]{1,47}$/.test(c)).join(',')}}`;
  await tx.execute(sql`INSERT INTO "AppointmentAllocation" (id, "structureId", "appointmentId", mode, "ruleVersion", candidates, "candidateCount", "eligibleCount",
    "chosenProUserId", "reasonCodes", continuity, "capacityBasis", "capacityWindowDays", "decidedByProUserId", "supersedesAllocationId")
    VALUES (${id}, ${row.structureId}, ${row.appointmentId}, ${row.mode}, ${RULE_VERSION}, ${JSON.stringify(row.considered)}::jsonb, ${row.considered.length},
      ${Math.min(row.eligibleCount, row.considered.length)}, ${row.chosenProUserId}, ${reasons}::text[], ${row.continuity}, ${row.capacityBasis}, 7,
      ${row.decidedByProUserId || null}, ${row.supersedesAllocationId || null})`);
  return id;
}

/** the latest allocation record of an appointment (internal) @param {Runner} runner @param {string} appointmentId */
export async function latestAllocation(runner, appointmentId) {
  const [row] = rowsOf(await runner.execute(sql`SELECT * FROM "AppointmentAllocation" WHERE "appointmentId" = ${appointmentId} ORDER BY "createdAt" DESC, id DESC LIMIT 1`));
  return row || null;
}

/* ------------------------------------------------------------------------------------------------------------------------------ shared resources */

/**
 * Under the booking locks: picks, for each need { kind, units }, an active resource of that kind with enough free capacity over [startAt, endAt)
 * (reservations of active appointments, except `exceptAppointmentId`), locking the resource rows (FOR UPDATE). null = a need cannot be met.
 * @param {Runner} tx @param {{ structureId: string, startAt: Date, endAt: Date, needs: Array<{ kind: string, units: number }>, exceptAppointmentId?: string | null, only?: string[] | null }} input
 * @returns {Promise<Array<{ resourceId: string, units: number }> | null>}
 */
export async function reserveUnderLock(tx, { structureId, startAt, endAt, needs, exceptAppointmentId = null, only = null }) {
  if (!needs.length) return [];
  const resources = rowsOf(await tx.execute(sql`SELECT id, kind, capacity FROM "StructureResource" WHERE "structureId" = ${structureId} AND "isActive" = true
    ${only ? sql`AND id = ANY(${`{${only.join(',')}}`}::text[])` : sql``} ORDER BY kind, label, id FOR UPDATE`));
  const used = new Map(rowsOf(await tx.execute(sql`SELECT ar."resourceId" AS id, sum(ar."unitsReserved")::int AS used FROM "AppointmentResource" ar
    JOIN "ProAppointment" a ON a.id = ar."appointmentId" WHERE ar."structureId" = ${structureId} AND a.status IN ${ACTIVE}
      AND a."startAt" < ${endAt} AND a."endAt" > ${startAt} ${exceptAppointmentId ? sql`AND a.id <> ${exceptAppointmentId}` : sql``} GROUP BY ar."resourceId"`)).map((/** @type {any} */ r) => [String(r.id), Number(r.used)]));
  /** @type {Array<{ resourceId: string, units: number }>} */
  const picked = [];
  for (const need of needs) {
    const fit = resources.find((/** @type {any} */ r) => r.kind === need.kind && Number(r.capacity) - (used.get(String(r.id)) || 0) >= need.units);
    if (!fit) return null;
    used.set(String(fit.id), (used.get(String(fit.id)) || 0) + need.units);
    picked.push({ resourceId: String(fit.id), units: need.units });
  }
  return picked;
}

/** @param {Runner} tx @param {string} structureId @param {string} appointmentId @param {Array<{ resourceId: string, units: number }>} picked */
export async function insertReservations(tx, structureId, appointmentId, picked) {
  for (const p of picked) {
    await tx.execute(sql`INSERT INTO "AppointmentResource" ("appointmentId", "resourceId", "structureId", "unitsReserved", "updatedAt") VALUES (${appointmentId}, ${p.resourceId}, ${structureId}, ${p.units}, now())`);
  }
}

/**
 * A slot-list filter for shared resources: is every need of the service coverable at that slot (truthful availability).
 * @param {Runner} runner @param {{ structureId: string, needs: Array<{ kind: string, units: number }>, range: { from: Date, to: Date } }} input
 * @returns {Promise<(slot: { startAt: string, endAt: string }) => boolean>}
 */
export async function resourceSlotFilter(runner, { structureId, needs, range }) {
  if (!needs.length) return () => true;
  const resources = rowsOf(await runner.execute(sql`SELECT id, kind, capacity FROM "StructureResource" WHERE "structureId" = ${structureId} AND "isActive" = true ORDER BY kind, label, id`));
  const reservations = rowsOf(await runner.execute(sql`SELECT ar."resourceId" AS id, ar."unitsReserved" AS units, a."startAt", a."endAt" FROM "AppointmentResource" ar
    JOIN "ProAppointment" a ON a.id = ar."appointmentId" WHERE ar."structureId" = ${structureId} AND a.status IN ${ACTIVE}
      AND a."startAt" < ${new Date(range.to.getTime() + 86_400_000)} AND a."endAt" > ${new Date(range.from.getTime() - 86_400_000)}`));
  return (slot) => {
    const s = new Date(slot.startAt); const e = new Date(slot.endAt);
    const used = new Map();
    for (const r of reservations) if (new Date(r.startAt) < e && new Date(r.endAt) > s) used.set(String(r.id), (used.get(String(r.id)) || 0) + Number(r.units));
    for (const need of needs) {
      const fit = resources.find((/** @type {any} */ r) => r.kind === need.kind && Number(r.capacity) - (used.get(String(r.id)) || 0) >= need.units);
      if (!fit) return false;
      used.set(String(fit.id), (used.get(String(fit.id)) || 0) + need.units);
    }
    return true;
  };
}

/* ------------------------------------------------------------------------------------------------------------------------------ who may see what */

/**
 * A coordinator of the allocation: the administrator, a member delegated the schedule (canManageSchedule), or a member who is COORDINATOR / MANAGER of
 * an organisation unit now (OrgUnitMember, 0066). Read from the database on every request.
 * @param {{ userId: string, structureId: string, role: string }} proCtx @param {Runner} [database]
 */
export async function isAllocationCoordinator(proCtx, database = defaultDb) {
  if (await canManageSchedule(proCtx, database)) return true;
  if (!(await caseworkSchemaInstalled(database))) return false;
  const [row] = rowsOf(await database.execute(sql`SELECT 1 AS ok FROM "OrgUnitMember" om JOIN "ProUser" u ON u.id = om."proUserId"
    WHERE om."proUserId" = ${proCtx.userId} AND om."structureId" = ${proCtx.structureId} AND u.status = 'active' AND om."roleInUnit" IN ('COORDINATOR', 'MANAGER')
      AND om."validFrom" <= now() AND (om."validTo" IS NULL OR om."validTo" > now()) LIMIT 1`));
  return Boolean(row);
}

/** a manager (fairness view): administrator, superadmin, or unit MANAGER now @param {{ userId: string, structureId: string, role: string }} proCtx @param {Runner} [database] */
export async function isAllocationManager(proCtx, database = defaultDb) {
  if (proCtx.role === AUTH_ROLE.STRUCTURE_ADMIN || proCtx.role === AUTH_ROLE.SUPERADMIN) return true;
  if (!(await caseworkSchemaInstalled(database))) return false;
  const [row] = rowsOf(await database.execute(sql`SELECT 1 AS ok FROM "OrgUnitMember" om JOIN "ProUser" u ON u.id = om."proUserId"
    WHERE om."proUserId" = ${proCtx.userId} AND om."structureId" = ${proCtx.structureId} AND u.status = 'active' AND om."roleInUnit" = 'MANAGER'
      AND om."validFrom" <= now() AND (om."validTo" IS NULL OR om."validTo" > now()) LIMIT 1`));
  return Boolean(row);
}

/**
 * « Why this professional » for one appointment of the caller's structure. Coordinators get the full record (members by display label, codes); the
 * assigned professional gets the mode and their own codes; anyone else 404 (no existence oracle).
 * @param {{ userId: string, structureId: string, role: string }} proCtx @param {string} appointmentId @param {Runner} [database]
 */
export async function whyView(proCtx, appointmentId, database = defaultDb) {
  if (!(await caseworkSchemaInstalled(database))) return { status: 503, body: { error: 'ALLOCATION_RECORD_UNAVAILABLE', code: 'ALLOCATION_RECORD_UNAVAILABLE' } };
  const [appt] = rowsOf(await database.execute(sql`SELECT id, "structureId", "createdByProUserId" AS pro FROM "ProAppointment" WHERE id = ${appointmentId}`));
  if (!appt || appt.structureId !== proCtx.structureId) return { status: 404, body: { error: 'Appointment not found' } };
  const coordinator = await isAllocationCoordinator(proCtx, database);
  if (!coordinator && appt.pro !== proCtx.userId) return { status: 404, body: { error: 'Appointment not found' } };
  const records = rowsOf(await database.execute(sql`SELECT id, mode, "ruleVersion", candidates, "candidateCount", "eligibleCount", "chosenProUserId", "reasonCodes", continuity,
    "capacityBasis", "capacityWindowDays", "decidedByProUserId", "supersedesAllocationId", "createdAt" FROM "AppointmentAllocation"
    WHERE "appointmentId" = ${appointmentId} AND "structureId" = ${proCtx.structureId} ORDER BY "createdAt", id`));
  // AUD-402 + CR-01 C1 / notice v18 P35: a member without a display name is shown by a neutral alias, never by the sign-in address
  const labels = new Map(rowsOf(await database.execute(sql`SELECT u.id, coalesce(nullif(btrim(p."displayName"), ''), ${NEUTRAL_MEMBER_LABEL_SQL}) AS label FROM "ProUser" u
    LEFT JOIN "ProProfile" p ON p."proUserId" = u.id WHERE u."structureId" = ${proCtx.structureId}`)).map((/** @type {any} */ r) => [String(r.id), String(r.label)]));
  const label = (/** @type {unknown} */ id) => (typeof id === 'string' ? labels.get(id) || null : null);
  return { status: 200, body: { appointmentId, scope: coordinator ? 'FULL' : 'OWN', records: records.map((/** @type {any} */ r) => ({
    id: r.id, mode: r.mode, ruleVersion: r.ruleVersion, createdAt: r.createdAt, continuity: r.continuity === true, capacityBasis: r.capacityBasis,
    capacityWindowDays: r.capacityWindowDays, reasonCodes: r.reasonCodes || [], candidateCount: r.candidateCount, eligibleCount: r.eligibleCount,
    chosen: r.chosenProUserId === proCtx.userId ? 'YOU' : coordinator ? label(r.chosenProUserId) : null,
    decidedBy: coordinator ? label(r.decidedByProUserId) : null,
    candidates: coordinator ? (Array.isArray(r.candidates) ? r.candidates : []).map((/** @type {any} */ c) => ({ member: label(c.m), you: c.m === proCtx.userId, codes: c.codes || [],
      ...(typeof c.ratio === 'number' ? { loadRatio: c.ratio } : {}), ...(c.basis ? { basis: c.basis } : {}) }))
      : (Array.isArray(r.candidates) ? r.candidates : []).filter((/** @type {any} */ c) => c.m === proCtx.userId).map((/** @type {any} */ c) => ({ member: null, you: true, codes: c.codes || [] })),
  })) } };
}

/**
 * Fairness relative to declared capacity, for managers only: per member, minutes booked in the current Paris week / weekly capacity and the basis —
 * never a ranking (members in label order), never a productivity score (D2-§6-02, D3 §12 « no productivity inferred from raw counts »).
 * @param {{ userId: string, structureId: string, role: string }} proCtx @param {{ config: BookingConfig, now?: Date }} opts @param {Runner} [database]
 */
export async function fairnessView(proCtx, { config, now = new Date() }, database = defaultDb) {
  if (!(await isAllocationManager(proCtx, database))) return { status: 403, body: { error: 'FORBIDDEN', code: 'FAIRNESS_MANAGERS_ONLY' } };
  // R11-H (AUD-123): a unit manager sees the load of their units' members; the administrator sees the whole team — CR-01 C1: both labelled without e-mail
  const scope = await (await import('./pro-org.js')).managerScope(proCtx, database, { now });
  const members = rowsOf(await database.execute(sql`SELECT u.id, coalesce(nullif(btrim(p."displayName"), ''), ${NEUTRAL_MEMBER_LABEL_SQL}) AS label FROM "ProUser" u
    LEFT JOIN "ProProfile" p ON p."proUserId" = u.id WHERE u."structureId" = ${proCtx.structureId} AND u.status = 'active' ORDER BY 2`))
    .filter((/** @type {any} */ m) => config.team.members[String(m.id)]?.bookable && (!scope || scope.memberIds.has(String(m.id))));
  const ids = members.map((/** @type {any} */ m) => String(m.id));
  const [bookings, bases] = await Promise.all([memberBookings(database, proCtx.structureId, ids, { from: now, to: now }), capacityBases(database, proCtx.structureId, ids)]);
  const week = parisWeek(now);
  return { status: 200, body: { week: { from: week.from.toISOString(), to: week.to.toISOString() }, members: members.map((/** @type {any} */ m) => {
    const id = String(m.id);
    const usage = usageAt(bookings, id, now);
    const cap = capacityState({ capacity: config.team.members[id]?.capacity, usage, durationMinutes: 0, memberWeeklyMinutes: bases.member.get(id) ?? null, structureWeeklyMinutes: bases.structure });
    return { label: String(m.label), bookedMinutes: usage.weekMinutes, appointments: usage.weekCount, capacityMinutes: cap.capacityMinutes, basis: cap.basis,
      loadRatio: Math.round(cap.ratio * 1000) / 1000 };
  }) } };
}

export { CODES };
