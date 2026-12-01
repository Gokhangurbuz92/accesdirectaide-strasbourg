// @ts-check
/**
 * R11-E (directive 03 §3.4, M05; D3-§3.4-01) — « Préparer mon rendez-vous »: what the person needs to know before going, built ONLY from the appointment the
 * server returned (api/_handlers/rdv.js serializeAppointment) — objective (the service chosen), date and modality, place and how it was verified, map link,
 * accessibility as the place declared it, the move / cancel limits, and how to reach the structure otherwise. The structures publish no list of documents
 * to bring today: the item says so and points to « Écrire à la structure » instead of inventing a list. No personal or medical information is asked or
 * shown. Pure: `now` is given.
 */

/** an OpenStreetMap search of the address (no coordinates are sent with the appointment): a map, not verified transport information @param {string} address */
export const mapSearchUrl = (address) => `https://www.openstreetmap.org/search?query=${encodeURIComponent(String(address || '').slice(0, 200))}`;

/**
 * @param {any} a an appointment of GET /api/rdv/appointments @param {Date} [now]
 * @returns {null | { upcoming: true, objective: string | null, startsAt: string, mode: string, place: null | { address: string, verified: boolean, map: string },
 *   access: 'step_free' | 'unknown' | null, video: boolean, canMove: boolean, moveUntil: string | null, canCancel: boolean, documents: 'not_published', canWrite: boolean }}
 */
export function appointmentPreparation(a, now = new Date()) {
  if (!a || !a.startsAt || !['CONFIRMED', 'REQUESTED'].includes(a.state)) return null;
  if (new Date(a.startsAt).getTime() <= now.getTime()) return null;
  const mode = a.mode || 'IN_PERSON';
  const inPerson = mode === 'IN_PERSON';
  const place = inPerson && a.location && a.location.address ? { address: String(a.location.address), verified: a.location.verified === true, map: mapSearchUrl(a.location.address) } : null;
  return {
    upcoming: true,
    objective: a.service && a.service.name ? String(a.service.name) : null,
    startsAt: String(a.startsAt),
    mode,
    place,
    // « accessible » only when the place says so; anything else is unknown — never « not accessible »
    access: inPerson ? (a.location && a.location.stepFreeAccess ? 'step_free' : 'unknown') : null,
    video: mode === 'VIDEO',
    canMove: Boolean(a.canReschedule),
    moveUntil: a.reschedule && a.reschedule.until ? String(a.reschedule.until) : null,
    canCancel: Boolean(a.canCancel),
    documents: 'not_published',
    canWrite: true,
  };
}
