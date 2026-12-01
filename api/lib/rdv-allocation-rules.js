/**
 * R11 phase D (addendum 02 §3, register D2-§3-01…08, D3 §12) — the PURE rules of the v2 team allocation. No database, no clock, no randomness: the same
 * inputs always give the same choice and the same explanation. The engine stays api/_services/rdv-team.js (candidatesFor / teamSlots /
 * pickFreeUnderLock) and api/_handlers/rdv.js (bookTeamSlot); these functions are what it calls when a structure opted into the V2 engine.
 *
 * Eligibility of a member for one request (each refusal is a reason code, recorded in AppointmentAllocation.candidates):
 *   active member of the structure, role PRO / STRUCTURE_ADMIN, MFA (verified sign-in) — as R42 requires;
 *   configured bookable; authorised for the service (explicit list; empty = none unless `allServices` was confirmed — D2-§3-04);
 *   when the service lists required functions: one of them CONFIRMED by the structure for this member (ProUserFunction.confirmedAt), valid at the slot —
 *     a function is a filter only, never inferred from a job title, never a permission (D2-§1-11/12);
 *   the modality, if the member restricted theirs; working hours, absences, calendar busy, existing appointments (checked by the engine, codes below);
 *   declared capacity: appointments per day / per week, minutes per week (a full member is not eligible).
 * A REPLACEMENT / TEMPORARY assignment (OrgUnitMember with replacesProUserId, validity window) lets a member take the replaced colleague's services
 * inside that window only — for allocation, never for case files (D2-§5-04/05).
 *
 * Choice among the eligible and free members:
 *   1. continuity: the person's previous professional FOR THIS SERVICE when free and eligible (CONTINUITY_PREVIOUS); else the member who replaces that
 *      professional now (CONTINUITY_REPLACEMENT) — only when the structure enabled continuity;
 *   2. otherwise the lowest load ratio = minutes already booked in the Paris week of the slot / weekly capacity (declared minutes, else the member's own
 *      weekly hours, else the structure's opening hours: the basis is recorded) — relative to capacity, not raw counts (D2-§3-03);
 *   3. ties (equal ratio): the member allocated least recently first (never allocated = first), then a stable hash rotation of (slot, service, member) —
 *      no alphabetical or id bias, and no member can be starved by a fixed order.
 * No citizen data enters the choice except « who was this person's professional for this service » (continuity). No score of the person, no AI.
 */
import crypto from 'node:crypto';

export const RULE_VERSION = 'rdv-team/2';

/** reason codes (AppointmentAllocation.candidates[].codes and .reasonCodes; CHECK ^[A-Z][A-Z0-9_]{1,47}$) */
export const CODES = Object.freeze({
  NOT_BOOKABLE: 'NOT_BOOKABLE', SERVICE_NOT_AUTHORISED: 'SERVICE_NOT_AUTHORISED', SERVICE_SCOPE_UNCONFIRMED: 'SERVICE_SCOPE_UNCONFIRMED',
  FUNCTION_NOT_CONFIRMED: 'FUNCTION_NOT_CONFIRMED', MODE_NOT_OFFERED: 'MODE_NOT_OFFERED', OUTSIDE_REPLACEMENT_WINDOW: 'OUTSIDE_REPLACEMENT_WINDOW',
  BUSY: 'BUSY', ABSENT: 'ABSENT', OUTSIDE_HOURS: 'OUTSIDE_HOURS', CALENDAR_UNAVAILABLE: 'CALENDAR_UNAVAILABLE',
  CAPACITY_DAY_FULL: 'CAPACITY_DAY_FULL', CAPACITY_WEEK_FULL: 'CAPACITY_WEEK_FULL', CAPACITY_MINUTES_FULL: 'CAPACITY_MINUTES_FULL',
  NOT_CHOSEN_BY_PERSON: 'NOT_CHOSEN_BY_PERSON',
  ELIGIBLE: 'ELIGIBLE', REPLACEMENT_COVER: 'REPLACEMENT_COVER',
  CHOSEN_BY_PERSON: 'CHOSEN_BY_PERSON', PREVIOUS_REQUESTED: 'PREVIOUS_REQUESTED', CONTINUITY_PREVIOUS: 'CONTINUITY_PREVIOUS', CONTINUITY_REPLACEMENT: 'CONTINUITY_REPLACEMENT',
  LOWEST_LOAD_RATIO: 'LOWEST_LOAD_RATIO', TIE_LEAST_RECENT: 'TIE_LEAST_RECENT', TIE_ROTATION: 'TIE_ROTATION', ONLY_CANDIDATE: 'ONLY_CANDIDATE',
  MANUAL_ASSIGNMENT: 'MANUAL_ASSIGNMENT',
});

/** @typedef {{ start: Date, end: Date }} Interval */
/** @typedef {import('../_services/rdv-booking-config.js').MemberConfig} MemberConfig */
/** @typedef {{ dayCount: number, weekCount: number, weekMinutes: number }} Usage */
/** @typedef {{ ratio: number, basis: 'DECLARED_CAPACITY' | 'MEMBER_HOURS' | 'NONE', capacityMinutes: number, code: string | null }} CapacityState */

/**
 * Static eligibility (no time, no agenda): configuration, service scope, functions, modality. `scopeRefusal` comes from rdv-booking-config.js
 * serviceScopeRefusal (null = authorised). `replacementWindows` = windows in which the member covers a colleague who serves the service.
 * @param {{ member: MemberConfig | undefined, scopeRefusal: string | null, mode: string | null, requiredFunctions?: string[], confirmedFunctions?: Set<string>,
 *   replacementWindows?: Interval[] }} input
 * @returns {{ ok: boolean, codes: string[], windows: Interval[] | null }} windows: null = no restriction; else the slot must lie in one of them
 */
export function staticEligibility({ member, scopeRefusal, mode, requiredFunctions = [], confirmedFunctions = new Set(), replacementWindows = [] }) {
  if (!member || !member.bookable) return { ok: false, codes: [CODES.NOT_BOOKABLE], windows: null };
  /** @type {string[]} */
  const codes = [];
  let windows = null;
  if (scopeRefusal) {
    if (replacementWindows.length) { windows = replacementWindows; codes.push(CODES.REPLACEMENT_COVER); }
    else return { ok: false, codes: [scopeRefusal], windows: null };
  }
  if (requiredFunctions.length && !requiredFunctions.some((f) => confirmedFunctions.has(f))) return { ok: false, codes: [CODES.FUNCTION_NOT_CONFIRMED], windows: null };
  if (mode && Array.isArray(member.modes) && member.modes.length && !member.modes.includes(mode)) return { ok: false, codes: [CODES.MODE_NOT_OFFERED], windows: null };
  codes.push(CODES.ELIGIBLE);
  return { ok: true, codes, windows };
}

/** does [start, end) lie inside one of the windows (null = yes) @param {Interval[] | null} windows @param {Date} start @param {Date} end */
export function insideWindows(windows, start, end) {
  if (!windows) return true;
  return windows.some((w) => w.start.getTime() <= start.getTime() && end.getTime() <= w.end.getTime());
}

/**
 * Capacity of one member for a request of `durationMinutes`, from its usage in the slot's Paris day / week.
 * @param {{ capacity?: import('../_services/rdv-booking-config.js').MemberCapacity, usage: Usage, durationMinutes: number, memberWeeklyMinutes: number | null,
 *   structureWeeklyMinutes: number }} input
 * @returns {CapacityState}
 */
export function capacityState({ capacity, usage, durationMinutes, memberWeeklyMinutes, structureWeeklyMinutes }) {
  const declared = capacity?.minutesPerWeek;
  const basis = declared ? 'DECLARED_CAPACITY' : memberWeeklyMinutes ? 'MEMBER_HOURS' : 'NONE';
  const capacityMinutes = Math.max(1, declared || memberWeeklyMinutes || structureWeeklyMinutes || 1);
  let code = null;
  if (capacity?.appointmentsPerDay && usage.dayCount >= capacity.appointmentsPerDay) code = CODES.CAPACITY_DAY_FULL;
  else if (capacity?.appointmentsPerWeek && usage.weekCount >= capacity.appointmentsPerWeek) code = CODES.CAPACITY_WEEK_FULL;
  else if (declared && usage.weekMinutes + durationMinutes > declared) code = CODES.CAPACITY_MINUTES_FULL;
  return { ratio: usage.weekMinutes / capacityMinutes, basis, capacityMinutes, code };
}

/** a stable, unbiased rotation key of a member for one slot (hex) @param {string} seed @param {string} memberId */
export const rotationKey = (seed, memberId) => crypto.createHash('sha256').update(`ada/rdv-rotation/v1|${seed}|${memberId}`).digest('hex');

const EPS = 1e-9;

/**
 * Orders free, eligible members: lowest ratio, then least recently allocated (null first), then rotation. Returns the order and why the first one won.
 * @param {Array<{ id: string, ratio: number, lastAllocatedAt: Date | null }>} free @param {string} seed
 * @returns {{ order: string[], reason: string }}
 */
export function rankByLoad(free, seed) {
  if (!free.length) return { order: [], reason: CODES.ONLY_CANDIDATE };
  const keyed = free.map((f) => ({ ...f, rot: rotationKey(seed, f.id), last: f.lastAllocatedAt ? f.lastAllocatedAt.getTime() : -Infinity }));
  keyed.sort((a, b) => (Math.abs(a.ratio - b.ratio) > EPS ? a.ratio - b.ratio : 0) || (a.last - b.last) || (a.rot < b.rot ? -1 : a.rot > b.rot ? 1 : 0));
  if (keyed.length === 1) return { order: [keyed[0].id], reason: CODES.ONLY_CANDIDATE };
  const [a, b] = keyed;
  const reason = Math.abs(a.ratio - b.ratio) > EPS ? CODES.LOWEST_LOAD_RATIO : a.last !== b.last ? CODES.TIE_LEAST_RECENT : CODES.TIE_ROTATION;
  return { order: keyed.map((k) => k.id), reason };
}

/**
 * The choice among the free and eligible members (each already within capacity).
 * @param {{ free: Array<{ id: string, ratio: number, lastAllocatedAt: Date | null }>, choiceKind: 'ANY' | 'ONE' | 'PREVIOUS', previousIds: string[],
 *   replacing: Map<string, string>, continuity: boolean, seed: string }} input replacing: member id → id of the colleague they replace now
 * @returns {{ chosenId: string | null, mode: 'AUTO' | 'CHOSEN' | 'PREVIOUS', reasonCodes: string[], continuity: boolean }}
 */
export function chooseMember({ free, choiceKind, previousIds, replacing, continuity, seed }) {
  if (!free.length) return { chosenId: null, mode: choiceKind === 'ONE' ? 'CHOSEN' : choiceKind === 'PREVIOUS' ? 'PREVIOUS' : 'AUTO', reasonCodes: [], continuity: false };
  if (choiceKind === 'ONE') return { chosenId: free[0].id, mode: 'CHOSEN', reasonCodes: [CODES.CHOSEN_BY_PERSON], continuity: false };
  if (choiceKind === 'PREVIOUS') return { chosenId: free[0].id, mode: 'PREVIOUS', reasonCodes: [CODES.PREVIOUS_REQUESTED], continuity: true };
  if (continuity) {
    for (const prev of previousIds) {
      if (free.some((f) => f.id === prev)) return { chosenId: prev, mode: 'AUTO', reasonCodes: [CODES.CONTINUITY_PREVIOUS], continuity: true };
    }
    for (const prev of previousIds) {
      const cover = free.find((f) => replacing.get(f.id) === prev);
      if (cover) return { chosenId: cover.id, mode: 'AUTO', reasonCodes: [CODES.CONTINUITY_REPLACEMENT], continuity: false };
    }
  }
  const ranked = rankByLoad(free, seed);
  return { chosenId: ranked.order[0], mode: 'AUTO', reasonCodes: [ranked.reason], continuity: false };
}

/** the Monday 00:00 (Europe/Paris) week window around an instant, as UTC dates [from, to) @param {Date} at */
export function parisWeek(at) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' })
    .formatToParts(at).filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]));
  const dow = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(String(parts.weekday));
  const midnight = (/** @type {number} */ y, /** @type {number} */ m, /** @type {number} */ d) => {
    const guess = Date.UTC(y, m - 1, d);
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(guess)).filter((x) => x.type !== 'literal').map((x) => [x.type, Number(x.value)]));
    return new Date(guess - (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - guess));
  };
  const y = Number(parts.year); const m = Number(parts.month); const d = Number(parts.day);
  return { from: midnight(y, m, d - dow), to: midnight(y, m, d - dow + 7) };
}

/** the Paris calendar day of an instant 'YYYY-MM-DD' @param {Date} d */
export const parisDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(d);

/** total minutes of weekly ranges { startTime, endTime } (identical ranges counted once) @param {Array<{ weekday: number, startTime: string, endTime: string }>} ranges */
export function weeklyMinutes(ranges) {
  const seen = new Set();
  let total = 0;
  for (const r of ranges) {
    const key = `${r.weekday}|${r.startTime}|${r.endTime}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const mins = (/** @type {string} */ t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    total += Math.max(0, mins(r.endTime) - mins(r.startTime));
  }
  return total;
}
