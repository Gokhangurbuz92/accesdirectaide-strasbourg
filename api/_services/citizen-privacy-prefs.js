// @ts-check
/**
 * R11-E (directive 03 §3.8, M07; CC:OPP-10/17, OPP-15) — two privacy choices of a citizen account, both OFF by default, kept as NotificationPreference
 * rows of the channel « privacy » (no migration; getPreferences reads only the CHANNELS × CATEGORIES pairs, so these rows are never mistaken for a
 * notification option — same pattern as the inbox « seen » row of api/_services/citizen-inbox.js). Exported with the account (art. 15/20, privacy.js
 * reads every NotificationPreference row) and erased with it (foreign key cascade).
 *   neutral_notices    « Messages discrets » — every notice about an appointment uses the neutral minimal wording (no structure, service, date, place,
 *                      no calendar file), even for a service verified ordinary (api/lib/notification-privacy.js). Protective only: it reduces what is
 *                      sent, so it follows the account capability (citizen.account, e-mail preferences of the AIPD).
 *   situation_recheck  « Me proposer de revérifier mon plan quand ma situation change » — an in-app prompt in Mon Espace, nothing sent anywhere, no
 *                      automatic change. Part of « Mon plan d'action »: switching it ON needs citizen.action_plan (closed until its AIPD line is signed);
 *                      switching it OFF is always possible.
 *   night_nudges       R12.1 (D1-§6-09, M07) « Recevoir aussi les notifications la nuit » — OFF by default: push and Telegram nudges wait for the end of
 *                      the quiet hours (21:00–08:00 Paris, api/lib/notification-centre.js); the e-mail and the in-app centre are never held back.
 */
import { and, eq } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { NotificationPreference } from '../../src/db/schema.js';
import { capabilityOpen } from '../_utils/capabilities.js';

export const PRIVACY_CHANNEL = 'privacy';
export const PRIVACY_KEYS = Object.freeze(['neutral_notices', 'situation_recheck', 'night_nudges']);
/** the capability needed to switch a key ON (OFF is always allowed) */
const KEY_CAPABILITY = Object.freeze({ neutral_notices: 'citizen.account', situation_recheck: 'citizen.action_plan', night_nudges: 'citizen.account' });

const bad = (/** @type {string} */ code, /** @type {string} */ message, status = 400) => ({ ok: /** @type {const} */ (false), status, code, message });

/** the two choices of an account (absent row = off) @param {string} userId @param {any} [db] */
export async function getPrivacyPrefs(userId, db = defaultDb) {
  const rows = await db.select({ category: NotificationPreference.category, enabled: NotificationPreference.enabled }).from(NotificationPreference)
    .where(and(eq(NotificationPreference.userId, userId), eq(NotificationPreference.channel, PRIVACY_CHANNEL)));
  const on = (/** @type {string} */ k) => rows.some((/** @type {any} */ r) => r.category === k && r.enabled === true);
  return { neutralNotices: on('neutral_notices'), situationRecheck: on('situation_recheck'), situationRecheckOffered: capabilityOpen('citizen.action_plan'), nightNudges: on('night_nudges') };
}

/** @param {string} userId @param {{ privacy?: unknown, enabled?: unknown }} input @param {any} [db] */
export async function setPrivacyPref(userId, input, db = defaultDb) {
  const key = input && typeof input.privacy === 'string' ? input.privacy : '';
  if (!PRIVACY_KEYS.includes(key)) return bad('INVALID_PREFERENCE', 'Réglage inconnu.');
  if (typeof input.enabled !== 'boolean') return bad('INVALID_PREFERENCE', 'enabled doit être vrai ou faux.');
  if (input.enabled && !capabilityOpen(/** @type {Record<string, string>} */ (KEY_CAPABILITY)[key])) {
    return bad('CAPABILITY_NOT_OPEN', 'Ce réglage n’est pas encore proposé sur ce service. Rien n’a été activé.', 409);
  }
  await db.insert(NotificationPreference).values({ userId, channel: PRIVACY_CHANNEL, category: key, enabled: input.enabled })
    .onConflictDoUpdate({ target: [NotificationPreference.userId, NotificationPreference.channel, NotificationPreference.category], set: { enabled: input.enabled, updatedAt: new Date() } });
  return { ok: /** @type {const} */ (true), status: 200, privacy: await getPrivacyPrefs(userId, db) };
}

/**
 * Does this person ask for neutral notices? Read by api/lib/notification-privacy.js for every citizen notice about an appointment. A read failure is
 * treated as « yes » (fail-closed: the discreet wording can never reveal more). @param {unknown} userId @param {any} [db]
 */
export async function wantsNeutralNotices(userId, db = defaultDb) {
  if (typeof userId !== 'string' || !userId) return false;
  try {
    const [r] = await db.select({ enabled: NotificationPreference.enabled }).from(NotificationPreference)
      .where(and(eq(NotificationPreference.userId, userId), eq(NotificationPreference.channel, PRIVACY_CHANNEL), eq(NotificationPreference.category, 'neutral_notices'))).limit(1);
    return Boolean(r && r.enabled === true);
  } catch {
    return true;
  }
}

/**
 * R12.1 — did this person allow nudges during the quiet hours? Absent row = no. A read failure is « no » (fail-closed: a nudge waits, the e-mail and
 * the in-app centre still carry the information). @param {unknown} userId @param {any} [db]
 */
export async function allowsNightNudges(userId, db = defaultDb) {
  if (typeof userId !== 'string' || !userId) return false;
  try {
    const [r] = await db.select({ enabled: NotificationPreference.enabled }).from(NotificationPreference)
      .where(and(eq(NotificationPreference.userId, userId), eq(NotificationPreference.channel, PRIVACY_CHANNEL), eq(NotificationPreference.category, 'night_nudges'))).limit(1);
    return Boolean(r && r.enabled === true);
  } catch {
    return false;
  }
}
