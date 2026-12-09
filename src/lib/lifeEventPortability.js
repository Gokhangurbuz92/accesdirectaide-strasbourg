// @ts-check
/**
 * R12.1 D1-§11A-14 — life-event PORTABILITY and DOCUMENT REUSE LIMITS, beside « Ma situation a changé » (LifeChangeCheck, R11-E §3.8). PURE and
 * browser-side: nothing is sent, stored, matched or shared by these functions.
 *
 *   - user-controlled portability: `portablePlan` builds a file of the person's OWN steps (codes, titles, statuses, official dates, coded follow-up) that
 *     she downloads herself when she wants — to carry her plan to a new place, a helper or another service. Nothing leaves without her click.
 *   - local rule refresh / new territorial authority NOT assumed: `recheckAfter` marks every open step « à revérifier »; for an event that can change
 *     the competent body (move, arrival…) the authority is « à confirmer » — never replaced by a guessed one, and no right is re-evaluated.
 *   - document reuse only where relevant, authorised and valid: `documentReuse` says, for one of HER OWN Mon Coffre documents, whether it may be worth
 *     reusing after this event — relevant category for the event, an expiry date known and not passed (a proof of address is outdated by a move);
 *     a document received through a case, an organisation or an institution is never offered for reuse elsewhere (no automatic cross-case or
 *     cross-institution sharing: any sharing stays the existing per-document, per-organisation choice of Mon Coffre); a health document is never
 *     suggested (HDS); a document about a minor follows the authorised policy only (B12 closed: never suggested).
 */

/** the events after which the competent body may change: the authority of each open step is « à confirmer », never assumed */
export const AUTHORITY_MAY_CHANGE = Object.freeze(['territory_change', 'arrival', 'separation', 'leaving_ase', 'retirement']);
/** for each event, the Mon Coffre categories that a démarche of this event commonly asks for (a suggestion only: the organism decides what it asks) */
export const RELEVANT_CATEGORIES = Object.freeze({
  arrival: ['identite', 'logement', 'revenus', 'famille'],
  birth: ['identite', 'famille', 'revenus'],
  separation: ['identite', 'famille', 'revenus', 'logement'],
  bereavement: ['identite', 'famille'],
  job_loss: ['identite', 'emploi', 'revenus'],
  leaving_ase: ['identite', 'logement', 'revenus'],
  retirement: ['identite', 'revenus', 'emploi'],
  disability: ['identite', 'revenus'],
  housing: ['identite', 'revenus', 'logement', 'famille'],
  territory_change: ['identite', 'revenus', 'famille', 'logement'],
});
/** a proof tied to the former home: outdated by these events (never reused, even before its expiry) */
export const OUTDATED_BY_EVENT = Object.freeze({ territory_change: ['logement'], arrival: ['logement'], housing: ['logement'] });
export const EXPIRES_SOON_DAYS = 30;
/** the answers of documentReuse */
export const REUSE = Object.freeze(['VALID', 'EXPIRES_SOON', 'CHECK_VALIDITY', 'EXPIRED', 'OUTDATED_BY_CHANGE', 'NOT_RELEVANT', 'NOT_SUGGESTED', 'MINOR_POLICY', 'NOT_YOURS']);
const DONE = ['DECISION_POSITIVE', 'DECISION_NEGATIVE', 'CLOSED'];

/**
 * @param {string} eventId
 * @param {{ id: string, title?: string, status: string }[]} items the person's steps
 * @returns {{ id: string, title?: string, authority: 'TO_CONFIRM' | 'UNCHANGED_UNLESS_TOLD', recheck: true }[]}
 */
export function recheckAfter(eventId, items) {
  const may = AUTHORITY_MAY_CHANGE.includes(eventId);
  return (Array.isArray(items) ? items : []).filter((i) => !DONE.includes(i.status))
    .map((i) => ({ id: i.id, title: i.title, authority: may ? 'TO_CONFIRM' : 'UNCHANGED_UNLESS_TOLD', recheck: true }));
}

/**
 * @param {{ category?: string, expiresAt?: string | null, source?: 'OWN' | 'CASE' | 'ORGANISATION' | 'INSTITUTION', aboutMinor?: boolean }} doc one document
 * @param {string} eventId @param {string} today YYYY-MM-DD
 * @returns {{ reuse: string, until?: string }}
 */
export function documentReuse(doc, eventId, today) {
  // nosemgrep: regex_dos -- constant linear-time regex (no nested unbounded quantifier) on bounded or trusted input
  const d = doc || {};
  if ((d.source || 'OWN') !== 'OWN') return { reuse: 'NOT_YOURS' };
  if (d.aboutMinor === true) return { reuse: 'MINOR_POLICY' };
  const cat = String(d.category || '');
  if (cat === 'sante') return { reuse: 'NOT_SUGGESTED' };
  const relevant = /** @type {Record<string, readonly string[]>} */ (RELEVANT_CATEGORIES)[eventId] || [];
  if (!relevant.includes(cat)) return { reuse: 'NOT_RELEVANT' };
  if ((/** @type {Record<string, readonly string[]>} */ (OUTDATED_BY_EVENT)[eventId] || []).includes(cat)) return { reuse: 'OUTDATED_BY_CHANGE' };
  const until = typeof d.expiresAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d.expiresAt) ? d.expiresAt.slice(0, 10) : null;
  if (!until) return { reuse: 'CHECK_VALIDITY' };
  if (until < today) return { reuse: 'EXPIRED', until };
  const left = Math.round((Date.parse(`${until}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 864e5);
  return { reuse: left <= EXPIRES_SOON_DAYS ? 'EXPIRES_SOON' : 'VALID', until };
}

/**
 * the file the person downloads herself: her own steps only (no identifier of her account, no place identifier, no document)
 * @param {{ stepType?: string | null, title?: string, status: string, dueDate?: string | null, dueSourceUrl?: string | null, followup?: Record<string, unknown> | null }[]} items
 * @param {string} exportedOn YYYY-MM-DD
 */
export function portablePlan(items, exportedOn) {
  return {
    format: 'ada.mon-plan/1',
    exportedOn,
    note: 'Votre plan, téléchargé par vous. Les règles, les documents demandés et l’organisme compétent peuvent changer avec votre situation ou votre territoire : vérifiez chaque démarche sur sa fiche officielle.',
    steps: (Array.isArray(items) ? items : []).map((i) => ({
      stepType: i.stepType || null, title: i.title || null, status: i.status, officialDeadline: i.dueDate || null, officialSource: i.dueSourceUrl || null,
      followup: i.followup || null,
    })),
  };
}
