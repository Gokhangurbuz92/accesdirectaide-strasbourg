/**
 * R11 phase D (addendum 02 §6, register D2-§6-01/02/03) — the operational indicators of a structure's appointment requests and allocation, derived from
 * the recorded facts (ProAppointment, AppointmentAllocation, AppointmentRequestAction, ServiceWaitlistEntry, SocialReferral). Read by the structure's
 * managers only (api/_handlers/pro/rdv-allocation.js view=indicators: administrator, unit MANAGER) — no new public endpoint, nothing published: the
 * matching observatory registry entries are DEFINED_NOT_PUBLISHED (api/lib/observatory-metrics.js), publishing would need the disclosure review and the
 * owner's decision. Units are EVENTS (requests, actions, offers), never people. A request, an allocation, a referral, a refusal or silence is never
 * counted as a resolved need (D2-§6-03): there is no « resolved » figure here.
 */
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { caseworkSchemaInstalled } from '../_utils/schema-features.js';

/** @type {(r: any) => any[]} */
const rowsOf = (r) => (Array.isArray(r?.rows) ? r.rows : Array.isArray(r) ? r : []);

export const INDICATOR_DEFINITIONS = Object.freeze({
  requestsReceived: 'Demandes de rendez-vous faites depuis un compte, créées dans la période (événements).',
  autoAllocated: 'Demandes attribuées automatiquement (première décision AUTO du registre d’attribution).',
  chosenByPerson: 'Demandes attribuées au choix de la personne (professionnel nommé ou « même personne »).',
  manuallyHandled: 'Demandes ayant reçu au moins une action manuelle de l’équipe (registre des actions) ou une attribution manuelle.',
  accepted: 'Demandes acceptées par l’équipe (action ACCEPT).',
  internallyReassigned: 'Réattributions internes (action REASSIGN_INTERNAL).',
  clarificationsRequested: 'Questions posées à la personne (action REQUEST_CLARIFICATION) — ce n’est pas un refus.',
  slotsProposed: 'Autres horaires proposés (action PROPOSE_SLOT) — ce n’est pas un refus.',
  transfersProposed: 'Orientations proposées vers une autre structure (action PROPOSE_TRANSFER) — ce n’est pas un rendez-vous.',
  transfersAcceptedByPerson: 'Orientations proposées que la personne a acceptées (orientation sociale transmise, acceptée ou terminée).',
  refusedByReason: 'Refus, par motif structuré.',
  expired: 'Demandes ou propositions arrivées à leur heure sans réponse.',
  waitlistJoined: 'Inscriptions sur la liste d’attente.',
  waitlistOffers: 'Créneaux proposés depuis la liste d’attente.',
  waitlistAccepted: 'Propositions de la liste d’attente acceptées.',
  medianDecisionHours: 'Délai médian (heures) entre la demande et la première action de l’équipe.',
});

/**
 * @param {string} structureId @param {{ from: Date, to: Date }} period @param {typeof defaultDb} [database]
 * @returns {Promise<{ available: boolean, period: { from: string, to: string }, unit: 'EVENT', counts: Record<string, any>, definitions: typeof INDICATOR_DEFINITIONS, isNot: string }>}
 */
export async function allocationIndicators(structureId, period, database = defaultDb) {
  const base = { period: { from: period.from.toISOString(), to: period.to.toISOString() }, unit: /** @type {const} */ ('EVENT'), definitions: INDICATOR_DEFINITIONS,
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
    medianDecisionHours: g.medianDecisionHours === null || g.medianDecisionHours === undefined ? null : Math.round(Number(g.medianDecisionHours) * 10) / 10,
  } };
}
