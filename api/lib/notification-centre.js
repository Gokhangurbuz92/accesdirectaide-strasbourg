// @ts-check
/**
 * R12.1 (D1-§6-09, D3-M07) — the rules of the notification centre that are not tied to one channel. Pure (no I/O).
 *
 *  - Quiet hours: between 21:00 and 08:00 Paris time no NUDGE is sent (push, Telegram; SMS has its own stricter 08:00–20:00 window in
 *    api/lib/sms-policy.js). A nudge is never the record: the e-mail and the in-app centre keep the information, so nothing is lost — the cron that
 *    defers a nudge leaves it unclaimed and a later run (catch-up window) sends it. A person may allow night nudges (privacy key « night_nudges »,
 *    api/_services/citizen-privacy-prefs.js; off by default, so the quiet hours apply to everyone who did not choose otherwise).
 *  - Grouping and dedup of the citizen centre (api/_services/citizen-inbox.js): items of the same kind that lead to the same page form one group with a
 *    count, so a busy conversation is one line, not ten; a repeated opaque id is counted once.
 *  - Dedup of professional notices (api/_services/pro-notifications.js coalesceUnread): the record a notice is about — appointment, referral, case,
 *    selection — in a fixed order; a notice without such an identifier is never merged with another.
 * Delivery ≠ read ≠ done: the professional notice keeps its delivery outcome (metadata.delivery), its read time (readAt) separately, and the work itself
 * is done on the record (task, referral, appointment), never by reading the notice; the citizen centre keeps only « seen up to ».
 */

export const QUIET_HOURS = Object.freeze({ startHour: 21, endHour: 8, timeZone: 'Europe/Paris' });
/** the channels that only nudge (the record stays the e-mail and the in-app centre) */
export const NUDGE_CHANNELS = Object.freeze(['push', 'telegram', 'sms']);
/** the record identifiers a professional notice is coalesced on, in this order */
export const DEDUP_KEYS = Object.freeze(['appointmentId', 'referralId', 'caseId', 'basketId']);

/** Hour 0..23 of `date` in Paris, NaN for an invalid date @param {Date} date */
function parisHour(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return Number.NaN;
  const part = new Intl.DateTimeFormat('en-GB', { timeZone: QUIET_HOURS.timeZone, hour: '2-digit', hourCycle: 'h23' }).formatToParts(date).find((p) => p.type === 'hour');
  return Number(part?.value);
}

/** Is `date` inside the quiet hours? An invalid date counts as quiet (fail-closed: never a nudge at night by mistake). @param {Date} [date] */
export function inQuietHours(date = new Date()) {
  const h = parisHour(date);
  if (!Number.isFinite(h)) return true;
  return h >= QUIET_HOURS.startHour || h < QUIET_HOURS.endHour;
}

/**
 * Must a message on `channel` wait for the end of the quiet hours? Only nudge channels, only inside the window, only when the person did not allow
 * night nudges. @param {string} channel @param {Date} now @param {boolean} nightAllowed
 */
export function nudgeDeferred(channel, now, nightAllowed) {
  if (!NUDGE_CHANNELS.includes(channel)) return false;
  if (nightAllowed === true) return false;
  return inQuietHours(now);
}

/** @param {unknown} metadata @returns {[string, string] | null} the record a professional notice is about */
export function dedupKeyOf(metadata) {
  if (!metadata || typeof metadata !== 'object') return null;
  const m = /** @type {Record<string, unknown>} */ (metadata);
  for (const k of DEDUP_KEYS) if (typeof m[k] === 'string' && m[k]) return [k, /** @type {string} */ (m[k])];
  return null;
}

/**
 * @typedef {{ id: string, kind: string, link: string, at: string, unread: boolean }} CentreItem
 * @typedef {{ kind: string, link: string, count: number, unread: number, latestAt: string, ids: string[] }} CentreGroup
 */

/**
 * Group the centre's items by (kind, link), newest group first; within a group ids keep the items' order. Carries nothing but kind, link, counts,
 * the latest time and the opaque ids. @param {unknown} items @returns {CentreGroup[]}
 */
export function groupNotifications(items) {
  if (!Array.isArray(items)) return [];
  /** @type {Map<string, CentreGroup>} */
  const groups = new Map();
  const seen = new Set();
  for (const raw of items) {
    const i = /** @type {CentreItem} */ (raw);
    if (!i || typeof i.id !== 'string' || seen.has(i.id)) continue;
    seen.add(i.id);
    const key = `${i.kind}\n${i.link}`;
    const at = new Date(i.at).toISOString();
    const g = groups.get(key);
    if (!g) { groups.set(key, { kind: String(i.kind), link: String(i.link), count: 1, unread: i.unread ? 1 : 0, latestAt: at, ids: [i.id] }); continue; }
    g.count += 1; if (i.unread) g.unread += 1; g.ids.push(i.id);
    if (at > g.latestAt) g.latestAt = at;
  }
  return [...groups.values()].sort((a, b) => (a.latestAt < b.latestAt ? 1 : a.latestAt > b.latestAt ? -1 : 0));
}
