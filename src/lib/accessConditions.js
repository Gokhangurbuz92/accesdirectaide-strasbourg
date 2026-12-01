// @ts-check
/**
 * R11-E (directive 03 §3.3, M15; D3-§3.3-01) — the REAL access conditions of a place, from what its published record says, never more. Each row says
 * how much it can be trusted:
 *   confirmed   in a record ADA verified against an official source (provenance VERIFIED) within the last 90 days;
 *   outdated    in a verified record whose verification is older than 90 days (to be checked again with the place);
 *   declared    published by another platform (data·inclusion: DORA, France Travail…) or in a record ADA has not verified — attributed, not checked;
 *   estimated   a value a source itself gives as an estimate (no such field exists today: never produced, kept for the contract);
 *   unknown     no source says it — ADA never fills the gap (no invented availability, waiting time, cost, language or partnership).
 * Pure: no I/O, `now` is given. Values are returned as data (codes, lists, dates): the screen translates the labels.
 */
import { getFreshnessState } from './provenance.js';

export const ACCESS_STATES = Object.freeze(['confirmed', 'outdated', 'declared', 'estimated', 'unknown']);
/** the rows, in the order the comparison shows them */
export const ACCESS_ROWS = Object.freeze(['provides', 'public', 'conditions', 'coverage', 'cost', 'languages', 'accessibility', 'hours', 'booking', 'documents', 'waiting']);

const list = (/** @type {unknown} */ v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()) : []);

/**
 * @param {any} s a public structure record (api/_handlers/structures.js) @param {{ now?: Date, onlineBooking?: boolean }} [opts]
 *   onlineBooking: the place takes AccèsDirectAide online requests in this build (decided by the caller from its booking profile)
 * @returns {{ verifiedAt: string | null, freshness: string, rows: { key: string, state: string, values: string[], producers?: string[] }[] }}
 */
export function accessConditions(s, opts = {}) {
  const now = opts.now || new Date();
  const verified = s?.provenance?.contentStatus === 'VERIFIED' && s?.provenance?.verifiedAt ? String(s.provenance.verifiedAt) : null;
  const freshness = verified ? getFreshnessState(verified, now) : 'not_verified';
  /** the state of a value carried by the place's own record */
  const own = verified ? (freshness === 'up_to_date' ? 'confirmed' : 'outdated') : 'declared';
  const ext = Array.isArray(s?.services_externes?.services) ? s.services_externes.services : [];
  const producers = [...new Set(ext.map((/** @type {any} */ x) => x && x.producer).filter(Boolean))];
  /** @type {{ key: string, state: string, values: string[], producers?: string[] }[]} */
  const rows = [];
  const row = (/** @type {string} */ key, /** @type {string[]} */ values, /** @type {string} */ state, /** @type {string[] | undefined} */ by = undefined) => rows.push({ key, state: values.length ? state : 'unknown', values, ...(values.length && by && by.length ? { producers: by } : {}) });

  const services = list(s?.services);
  const extNames = list(ext.map((/** @type {any} */ x) => x && x.nom));
  if (services.length) row('provides', services, own); else row('provides', extNames, 'declared', producers);
  const publics = list(s?.publics_accueillis);
  if (publics.length) row('public', publics, own); else row('public', [...new Set(ext.flatMap((/** @type {any} */ x) => list(x && x.publics)))], 'declared', producers);
  row('conditions', [], 'unknown');
  row('coverage', list([s?.territory_scope || '']).concat(list(s?.department_codes)).slice(0, 4), own);
  row('cost', [...new Set(ext.map((/** @type {any} */ x) => x && typeof x.frais === 'string' ? x.frais : (Array.isArray(x?.frais) ? x.frais.join(', ') : null)).filter(Boolean))], 'declared', producers);
  row('languages', [], 'unknown');
  // a « true » says the place is accessible (per the source); a « false » or nothing is NOT evidence of the contrary: unknown
  row('accessibility', s?.accessibilite_pmr === true ? ['step_free'] : [], own);
  row('hours', typeof s?.horaires === 'string' && s.horaires.trim() ? [s.horaires.trim()] : [], own);
  const booking = [];
  if (opts.onlineBooking) booking.push('online_ada');
  if (s?.external_booking) booking.push('online_external');
  if (s?.telephone || (Array.isArray(s?.verification_auto?.phones) && s.verification_auto.phones.length)) booking.push('phone');
  if (s?.email) booking.push('email');
  if (s?.site_web) booking.push('website');
  if (s?.adresse) booking.push('on_site');
  row('booking', booking, own);
  row('documents', [], 'unknown');
  // a waiting time or a free place is never inferred (directive 03 §3.3): only an explicit, reliable figure would be shown — none exists
  row('waiting', [], 'unknown');
  return { verifiedAt: verified, freshness, rows };
}

/** how many rows of a place are known (anything but unknown) — for a fair comparison summary @param {{ rows: { state: string }[] }} c */
export const knownCount = (c) => c.rows.filter((r) => r.state !== 'unknown').length;
