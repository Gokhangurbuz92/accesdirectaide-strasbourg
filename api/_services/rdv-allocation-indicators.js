/**
 * R11 phase D (addendum 02 §6, register D2-§6-01/02/03) — the operational indicators of a structure's appointment requests and allocation, derived from
 * the recorded facts (ProAppointment, AppointmentAllocation, AppointmentRequestAction, ServiceWaitlistEntry, SocialReferral). Read by the structure's
 * managers only (api/_handlers/pro/rdv-allocation.js view=indicators: administrator, unit MANAGER) — no new public endpoint, nothing published: these
 * are structure-internal req.* metrics of the dictionary (not observatory entries, R11-H AUD-217); publishing would need the disclosure review and the
 * owner's decision. Units are EVENTS (requests, actions, offers), never people. A request, an allocation, a referral, a refusal or silence is never
 * counted as a resolved need (D2-§6-03): there is no « resolved » figure here.
 */
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { caseworkSchemaInstalled } from '../_utils/schema-features.js';
import { definitionsOf, metricDef } from '../lib/metric-dictionary.js';

/** @type {(r: any) => any[]} */
const rowsOf = (r) => (Array.isArray(r?.rows) ? r.rows : Array.isArray(r) ? r : []);

/**
 * R11-H (AUD-224): ONE definition per indicator — each count below is a metric of the dictionary (data/reference/metrics.v1.json, req.*), whose definition,
 * unit and period wording are sent beside the numbers (definitionsOf). The screens translate the labels by metric id (src/lib/pilotageLabels.js).
 */
export const INDICATOR_METRICS = Object.freeze({
  requestsReceived: 'req.received', autoAllocated: 'req.auto_allocated', chosenByPerson: 'req.chosen_by_person', manuallyHandled: 'req.manual',
  accepted: 'req.accepted', internallyReassigned: 'req.reassigned', clarificationsRequested: 'req.clarifications', slotsProposed: 'req.slots_proposed',
  transfersProposed: 'req.transfers_proposed', transfersAcceptedByPerson: 'req.transfers_accepted_by_person', refusedByReason: 'req.refused_by_reason',
  expired: 'req.expired', waitlistJoined: 'req.waitlist_joined', waitlistOffers: 'req.waitlist_offers', waitlistAccepted: 'req.waitlist_accepted',
  medianDecisionHours: 'req.median_decision_hours',
});
const MEDIAN_MIN = () => Number(metricDef('req.median_decision_hours').disclosure.distributionMin?.median || 5);

/**
 * @param {string} structureId @param {{ from: Date, to: Date, kind?: string, label?: string, complete?: boolean }} period — a Paris calendar period
 *   (api/_services/outcome-metrics.js pilotagePeriod) @param {typeof defaultDb} [database]
 * @returns {Promise<{ available: boolean, period: Record<string, any>, unit: 'EVENT', counts: Record<string, any>, metrics: typeof INDICATOR_METRICS, definitions: Record<string, any>, isNot: string }>}
 */
export async function allocationIndicators(structureId, period, database = defaultDb) {
  const base = { period: { kind: period.kind || null, label: period.label || null, from: period.from.toISOString(), to: period.to.toISOString(), timeZone: 'Europe/Paris',
    complete: period.complete ?? null }, unit: /** @type {const} */ ('EVENT'), metrics: INDICATOR_METRICS, definitions: definitionsOf(Object.values(INDICATOR_METRICS)),
    isNot: 'Ces chiffres comptent des demandes et des actions, pas des personnes. Un rendez-vous, une orientation, un refus ou une absence de réponse ne disent pas qu’un besoin est résolu.' };
  if (!(await caseworkSchemaInstalled(database))) return { available: false, counts: {}, ...base };
  const { from, to } = period;
  const [g] = rowsOf(await database.execute(sql`SELECT
    (SELECT count(*)::int FROM "ProAppointment" WHERE "structureId" = ${structureId} AND "citizenUserId" IS NOT NULL AND status <> 'offered' AND "createdAt" >= ${from} AND "createdAt" < ${to}) AS "requestsReceived",
    (SELECT count(*)::int FROM (SELECT DISTINCT ON ("appointmentId") mode FROM "AppointmentAllocation" WHERE "structureId" = ${structureId} AND "createdAt" >= ${from} AND "createdAt" < ${to}
       ORDER BY "appointmentId", "createdAt", id) f WHERE f.mode = 'AUTO') AS "autoAllocated",
    (SELECT count(*)::int FROM (SELECT DISTINCT ON ("appointmentId") mode FROM "AppointmentAllocation" WHERE "structureId" = ${structureId} AND "createdAt" >= ${from} AND "createdAt" < ${to}
       ORDER BY "appointmentId", "createdAt", id) f WHERE f.mode IN ('CHOSEN', 'PREVIOUS')) AS "chosenByPerson",
    (SELECT count(DISTINCT x.id)::int FROM (SELECT "appointmentId" AS id FROM "AppointmentRequestAction" WHERE "structureId" = ${structureId} AND "createdAt" >= ${from} AND "createdAt" < ${to}
       UNION SELECT "appointmentId" FROM "AppointmentAllocation" WHERE "structureId" = ${structureId} AND mode IN ('MANUAL', 'REASSIGNED') AND "createdAt" >= ${from} AND "createdAt" < ${to}) x) AS "manuallyHandled",
    (SELECT count(*)::int FROM "ProAppointment" WHERE "structureId" = ${structureId} AND "citizenUserId" IS NOT NULL AND status = 'expired' AND "startAt" >= ${from} AND "startAt" < ${to}) AS "expired",
    (SELECT count(*)::int FROM "ServiceWaitlistEntry" WHERE "structureId" = ${structureId} AND "createdAt" >= ${from} AND "createdAt" < ${to}) AS "waitlistJoined",
    (SELECT coalesce(sum("offerCount"), 0)::int FROM "ServiceWaitlistEntry" WHERE "structureId" = ${structureId} AND "createdAt" < ${to} AND coalesce("closedAt", now()) >= ${from}) AS "waitlistOffers",
    (SELECT count(*)::int FROM "ServiceWaitlistEntry" WHERE "structureId" = ${structureId} AND status = 'ACCEPTED' AND "respondedAt" >= ${from} AND "respondedAt" < ${to}) AS "waitlistAccepted",
    (SELECT count(*)::int FROM "ProAppointment" a WHERE a."structureId" = ${structureId} AND a."createdAt" >= ${from} AND a."createdAt" < ${to}
       AND EXISTS (SELECT 1 FROM "AppointmentRequestAction" r WHERE r."appointmentId" = a.id)) AS "decisionObservations",
    (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM (f.at - a."createdAt")) / 3600) FROM "ProAppointment" a
       JOIN LATERAL (SELECT min("createdAt") AS at FROM "AppointmentRequestAction" r WHERE r."appointmentId" = a.id) f ON f.at IS NOT NULL
       WHERE a."structureId" = ${structureId} AND a."createdAt" >= ${from} AND a."createdAt" < ${to}) AS "medianDecisionHours"`));
  const kinds = rowsOf(await database.execute(sql`SELECT kind, "reasonCode", count(*)::int AS n FROM "AppointmentRequestAction"
    WHERE "structureId" = ${structureId} AND "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY kind, "reasonCode"`));
  const sum = (/** @type {string} */ k) => kinds.filter((r) => r.kind === k).reduce((s, r) => s + Number(r.n), 0);
  /** @type {Record<string, number>} */
  const refusedByReason = {};
  for (const r of kinds.filter((x) => x.kind === 'REFUSE')) refusedByReason[String(r.reasonCode)] = (refusedByReason[String(r.reasonCode)] || 0) + Number(r.n);
  let transfersAcceptedByPerson = null;
  try {
    const [t] = rowsOf(await database.execute(sql`SELECT count(*)::int AS n FROM "AppointmentRequestAction" a JOIN "SocialReferral" s ON s.id = a."referralId"
      WHERE a."structureId" = ${structureId} AND a.kind = 'PROPOSE_TRANSFER' AND a."referralKind" = 'SOCIAL_REFERRAL' AND s.status IN ('SENT', 'ACCEPTED', 'COMPLETED')
        AND a."createdAt" >= ${from} AND a."createdAt" < ${to}`));
    transfersAcceptedByPerson = Number(t?.n || 0);
  } catch { transfersAcceptedByPerson = null; }   // no social-referral table on this database: not computed, never estimated
  return { available: true, ...base, counts: {
    requestsReceived: Number(g.requestsReceived), autoAllocated: Number(g.autoAllocated), chosenByPerson: Number(g.chosenByPerson), manuallyHandled: Number(g.manuallyHandled),
    accepted: sum('ACCEPT'), internallyReassigned: sum('REASSIGN_INTERNAL'), clarificationsRequested: sum('REQUEST_CLARIFICATION'), slotsProposed: sum('PROPOSE_SLOT'),
    transfersProposed: sum('PROPOSE_TRANSFER'), transfersAcceptedByPerson, refusedByReason, expired: Number(g.expired), waitlistJoined: Number(g.waitlistJoined),
    waitlistOffers: Number(g.waitlistOffers), waitlistAccepted: Number(g.waitlistAccepted),
    // below the dictionary's distribution minimum the median is withheld (null), never estimated
    medianDecisionHours: g.medianDecisionHours === null || g.medianDecisionHours === undefined || Number(g.decisionObservations) < MEDIAN_MIN() ? null
      : Math.round(Number(g.medianDecisionHours) * 10) / 10,
  } };
}
