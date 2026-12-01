// @ts-nocheck
/**
 * R12 (B17, owner decision 30/11/2026: « complete the existing privacy-preserving counters and the needed operating indicators — no external tracking »;
 * docs/adr/R12-x04-b17.md) — the operating indicators of the X04 events and academy pages, read by the ADA administrators only through the existing
 * editorial console (GET /api/admin/events?view=indicators: adminGate, closed with community.events). Every figure is a metric of the dictionary
 * (data/reference/metrics.v1.json, `evt.*`, level PLATFORM, status COMPUTED_INTERNAL): its definition, unit and period travel beside the numbers.
 *
 * What it is built from: the recorded facts only — AcademyItem (published / cancelled events, their capacity, the ADA attendance counts of 0068),
 * EventRegistration (states, the waiting-list provenance of 0068, the accessibility need of a registration) and the attendance COUNTS a structure recorded
 * for its collective action (Structure.settings_json.collectiveActions, only while pro.collective_actions is open here). No person, no account id, no
 * visit, no page view, no cookie, no third-party analytics: nothing is collected for these figures, they are counted from what the service already holds.
 *
 * Disclosure (rules.smallCell of the dictionary): the operational counts are exact (an internal screen); the accessibility needs — which can reveal a
 * disability — are published per code only from 5 (1–4 → null, « < 5 », and the total is the sum of the PUBLISHED cells); a rate is given only when its
 * numerator and its denominator are both ≥ 5, otherwise its value is null and the two counts are shown. « Not measured » (no 0068, capability closed) is
 * null, never 0.
 */
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { capabilityOpen } from '../_utils/capabilities.js';
import { definitionsOf, metricDictionary } from '../lib/metric-dictionary.js';
import { academySchemaAvailable, academyV2Available, ACCESSIBILITY_NEEDS, AUDIENCES } from './academy-events.js';

const rowsOf = (r) => r?.rows || r || [];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** each figure → its dictionary id (one definition per indicator) */
export const EVENT_METRICS = Object.freeze({
  eventsHeld: 'evt.events_held', eventsUpcoming: 'evt.events_upcoming', eventsCancelled: 'evt.events_cancelled', placesOffered: 'evt.places_offered',
  registrations: 'evt.registrations', fillRate: 'evt.fill_rate', waitlistJoined: 'evt.waitlist_joined', waitlistWaiting: 'evt.waitlist_waiting',
  waitlistAccepted: 'evt.waitlist_accepted', waitlistExpired: 'evt.waitlist_expired', accessibilityNeeds: 'evt.accessibility_needs',
  attendanceRecorded: 'evt.attendance_recorded', attendanceNotRecorded: 'evt.attendance_not_recorded', registeredAttended: 'evt.registered_attended',
  noShow: 'evt.no_show', walkIn: 'evt.walk_in', attendanceRate: 'evt.attendance_rate', lessonsPublished: 'evt.lessons_published',
});
export const INDICATORS_VERSION = 'r12-evt-1';

/** the small-cell threshold of the dictionary (rules.smallCell) */
export const smallCell = () => Number(metricDictionary().rules.smallCell) || 5;
/** a count shown only from the threshold: 1–4 → null (« < 5 »), 0 stays 0 @param {number} n @param {number} k */
export const maskSmall = (n, k = smallCell()) => (n > 0 && n < k ? null : n);
/** a rate: numerator and denominator always; the value only when both are ≥ k @param {number} num @param {number} den @param {number} k */
export const rateOf = (num, den, k = smallCell()) => ({ numerator: num, denominator: den, value: num >= k && den >= k ? Math.round((num / den) * 1000) / 10 : null });

/**
 * The period (Europe/Paris days): the events whose start falls in it. Default: the last 365 days up to the next 90; at most 2 years.
 * @param {Record<string, unknown>} [q] @param {Date} [now] @returns {{ from: string, to: string } | null}
 */
export function indicatorPeriod(q = {}, now = new Date()) {
  const d = (x) => x.toISOString().slice(0, 10);
  const from = q.from ? String(q.from) : d(new Date(now.getTime() - 365 * 864e5));
  const to = q.to ? String(q.to) : d(new Date(now.getTime() + 90 * 864e5));
  if (!DAY.test(from) || !DAY.test(to) || from > to) return null;
  if ((Date.parse(to) - Date.parse(from)) / 864e5 > 731) return null;
  return { from, to };
}

/**
 * The indicators from already-read facts (pure). `events`: { id, status, capacity, startsAt, attendance } (attendance = the counts recorded by ADA or by
 * the structure; null = not recorded; undefined = not measurable here, counted in neither); `regs`: { itemId, status, need, fromWaitlist } per registration row (no person); `lessons`: { audience } per published page.
 * @param {{ events: any[], regs: any[], lessons: any[], v2: boolean, now: Date }} facts
 */
export function computeEventIndicators({ events, regs, lessons, v2, now }) {
  const k = smallCell();
  const published = events.filter((e) => e.status === 'published');
  const held = published.filter((e) => new Date(e.startsAt) <= now);
  const ids = new Set(published.map((e) => e.id));
  const inPeriod = new Set(events.map((e) => e.id));
  const registered = regs.filter((r) => r.status === 'REGISTERED' && ids.has(r.itemId));
  const placesOffered = published.reduce((s, e) => s + (Number(e.capacity) || 0), 0);
  const needs = {};
  for (const code of ACCESSIBILITY_NEEDS) {
    const n = registered.filter((r) => r.need === code).length;
    needs[code] = maskSmall(n, k);
  }
  const needsMasked = Object.values(needs).some((v) => v === null);
  const recorded = held.filter((e) => e.attendance);
  const sum = (f) => recorded.reduce((s, e) => s + (Number(e.attendance[f]) || 0), 0);
  const ra = sum('registeredAttended'); const ns = sum('noShow'); const wi = sum('walkIn');
  const wl = (f) => (v2 ? regs.filter((r) => inPeriod.has(r.itemId) && f(r)).length : null);
  const lessonsByAudience = Object.fromEntries(AUDIENCES.map((a) => [a, lessons.filter((l) => (l.audience || 'ALL') === a).length]));
  return {
    eventsHeld: held.length,
    eventsUpcoming: published.length - held.length,
    eventsCancelled: events.filter((e) => e.status === 'cancelled').length,
    placesOffered,
    registrations: registered.length,
    fillRate: rateOf(registered.length, placesOffered, k),
    waitlistJoined: wl((r) => r.fromWaitlist),
    waitlistWaiting: v2 ? regs.filter((r) => r.status === 'WAITLISTED' && ids.has(r.itemId)).length : null,
    waitlistAccepted: wl((r) => r.fromWaitlist && r.status === 'REGISTERED'),
    waitlistExpired: wl((r) => r.status === 'EXPIRED'),
    accessibilityNeeds: { byCode: needs, publishedTotal: Object.values(needs).reduce((s, v) => s + (v || 0), 0), masked: needsMasked },
    attendanceRecorded: recorded.length,
    attendanceNotRecorded: held.filter((e) => e.attendance === null).length,
    registeredAttended: ra, noShow: ns, walkIn: wi,
    attendanceRate: rateOf(ra, ra + ns, k),
    lessonsPublished: { total: lessons.length, byAudience: v2 ? lessonsByAudience : null },
  };
}

/**
 * Reads the facts and computes the indicators of a period. On a database without 0053: `available: false`, every figure null.
 * @param {{ db?: any, now?: Date, period: { from: string, to: string }, envVars?: Record<string, string | undefined> }} o
 */
export async function eventIndicators({ db = defaultDb, now = new Date(), period, envVars = process.env }) {
  const head = { version: INDICATORS_VERSION, asOf: now.toISOString(), period, metrics: EVENT_METRICS, definitions: definitionsOf(Object.values(EVENT_METRICS)),
    rules: { smallCell: smallCell(), rateMin: smallCell(), notCausal: true } };
  if (!(await academySchemaAvailable(db))) return { ...head, available: false, values: null };
  const v2 = await academyV2Available(db);
  const day = (col) => sql`((${sql.raw(col)} AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Paris')::date`;
  const events = rowsOf(await db.execute(v2
    ? sql`SELECT id, status, capacity, "startsAt", "createdBy", attendance FROM "AcademyItem" WHERE kind = 'EVENT' AND status IN ('published', 'cancelled')
      AND ${day('"startsAt"')} BETWEEN ${period.from}::date AND ${period.to}::date`
    : sql`SELECT id, status, capacity, "startsAt", "createdBy", NULL::jsonb AS attendance FROM "AcademyItem" WHERE kind = 'EVENT' AND status IN ('published', 'cancelled')
      AND ${day('"startsAt"')} BETWEEN ${period.from}::date AND ${period.to}::date`));
  // a structure's collective action keeps its attendance in its own settings (counts only) — read only while that capability is open here
  const collectiveOpen = capabilityOpen('pro.collective_actions', envVars);
  const structureAttendance = new Map();
  if (collectiveOpen && events.length) {
    const rows = rowsOf(await db.execute(sql`SELECT e.key AS id, e.value -> 'attendance' AS att FROM "Structure" s,
      jsonb_each(coalesce(s.settings_json -> 'collectiveActions', '{}'::jsonb)) e WHERE e.value ? 'attendance'`));
    for (const r of rows) if (r.att && typeof r.att === 'object') structureAttendance.set(r.id, r.att);
  }
  const facts = events.map((e) => ({ id: e.id, status: e.status, capacity: e.capacity, startsAt: e.startsAt instanceof Date ? e.startsAt : new Date(`${String(e.startsAt).replace(' ', 'T')}Z`),
    // undefined = not measurable here (pro.collective_actions closed, or no 0068 for an ADA event): neither « recorded » nor « not recorded »
    attendance: String(e.createdBy || '').startsWith('pro:') ? (collectiveOpen ? (structureAttendance.get(e.id) || null) : undefined) : (v2 ? (e.attendance || null) : undefined) }));
  const ids = facts.map((e) => e.id);
  const regs = ids.length ? rowsOf(await db.execute(v2
    ? sql`SELECT "itemId", status, "accessibilityNeed" AS need, ("waitlistedAt" IS NOT NULL) AS "fromWaitlist" FROM "EventRegistration" WHERE "itemId" IN (${sql.join(ids.map((x) => sql`${x}`), sql`, `)})`
    : sql`SELECT "itemId", status, "accessibilityNeed" AS need, false AS "fromWaitlist" FROM "EventRegistration" WHERE "itemId" IN (${sql.join(ids.map((x) => sql`${x}`), sql`, `)})`)) : [];
  const lessons = rowsOf(await db.execute(v2
    ? sql`SELECT audience FROM "AcademyItem" WHERE kind = 'LESSON' AND status = 'published'`
    : sql`SELECT 'ALL' AS audience FROM "AcademyItem" WHERE kind = 'LESSON' AND status = 'published'`));
  const values = computeEventIndicators({ events: facts, regs, lessons, v2, now });
  return { ...head, available: true, waitlistMeasured: v2, withheldCapabilities: collectiveOpen ? [] : ['pro.collective_actions'], values };
}
