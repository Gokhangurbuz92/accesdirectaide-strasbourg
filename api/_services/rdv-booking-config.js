/**
 * R42 (owner decisions R42-A03 / R42-A04) — the booking configuration a structure controls, on the Production schema 0042 (no new column):
 *   - confirmation per structure and per service: 'DIRECT' (Mode A, the request is confirmed at once) or 'APPROVAL' (Mode B, the structure accepts or refuses);
 *   - team choice: whether the person may choose a professional, and for each member whether they take bookings (no-preference routing) and whether they
 *     are publicly selectable, and for which services.
 *
 * Stored under the key `rdvBooking` of Structure.settings_json (jsonb, default '{}', present since the first migration and read nowhere else). That column
 * is never returned by a public API (api/_handlers/structures.js leaves it out). Unknown or malformed content reads as the safe defaults below; a write is
 * validated by api/_handlers/pro/rdv-settings.js (members and services of the structure only) and journaled there.
 *
 * Default when nothing is configured: Mode A (the R41 behaviour: a booking is confirmed at once) and no team choice (the structure is one agenda).
 *
 * R11 phase D — configuration v2 (addendum 02 §2–3, register D2-§2-04/05/06/07, D2-§3-04; audit AUD-005, AUD-010). BACKWARD COMPATIBLE:
 *   - `allocation` (automatic team allocation = `team.enabled`, its engine, continuity, waiting list) is DECOUPLED from `publicChoice` (whether the
 *     person may pick a named professional / « the same person as last time »). In v1 both hung on `team.enabled`.
 *   - `publicChoice.nominative` / `.previous` = null means « as in v1 »: follows `team.enabled` (the R42 coupling). A v1 configuration therefore reads
 *     with exactly its v1 behaviour. The v2 settings screen always writes them explicitly; nominative selection is then OFF unless the structure opts in.
 *   - `allocation.engine` = 'LEGACY' (default, the R42 engine unchanged) or 'V2' (opt-in, structure level): capacity-relative balancing, explainable
 *     allocation record, continuity, explicit service scope, functions filter, replacements, resources, waiting list. Nothing of v2 runs until a
 *     structure opts in, so Production behaviour is identical until then (directive item 11).
 *   - service scope of a member: in LEGACY an empty list means every service (R42 meaning, kept and documented); in V2 (the new onboarding) an empty
 *     list means NO service unless the member carries the explicit confirmation `allServices: true` (D2-§3-04). The opt-in is refused while a bookable
 *     member would silently change meaning (api/_handlers/pro/rdv-settings.js, SERVICE_SCOPE_CONFIRMATION_REQUIRED).
 *   - migration of the stored JSON happens LAZILY ON READ with the pure function migrateBookingConfig(); nothing is written back on read, so an
 *     organisation's settings are never silently overwritten (D2-§2-07). A later explicit save stores the v2 shape with the same meaning.
 */
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';

/** @typedef {'DIRECT' | 'APPROVAL'} ConfirmationMode */
/** @typedef {{ minutesPerWeek?: number, appointmentsPerDay?: number, appointmentsPerWeek?: number }} MemberCapacity */
/** @typedef {{ bookable: boolean, selectable: boolean, serviceIds: string[], allServices?: true, modes?: string[], capacity?: MemberCapacity }} MemberConfig */
/** @typedef {{ kind: string, units: number }} ResourceNeed */
/** @typedef {{ confirmation?: ConfirmationMode, requiredFunctions?: string[], resources?: ResourceNeed[], external?: string[] }} ServiceConfig */
/** @typedef {{ engine: 'LEGACY' | 'V2', continuity: boolean, waitlist: boolean, offerHours: number }} AllocationConfig */
/** @typedef {{ nominative: boolean | null, previous: boolean | null }} PublicChoiceConfig */
/** @typedef {{ v: 2, confirmation: ConfirmationMode, services: Record<string, ServiceConfig>, team: { enabled: boolean, members: Record<string, MemberConfig> }, allocation: AllocationConfig, publicChoice: PublicChoiceConfig }} BookingConfig */

export const CONFIRMATION_MODES = Object.freeze(['DIRECT', 'APPROVAL']);
export const ALLOCATION_ENGINES = Object.freeze(['LEGACY', 'V2']);
export const RESOURCE_KINDS = Object.freeze(['ROOM', 'INTERPRETER', 'EQUIPMENT', 'VEHICLE', 'OTHER']);
export const MEMBER_MODES = Object.freeze(['IN_PERSON', 'VIDEO']);
export const DEFAULT_OFFER_HOURS = 48;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const FUNCTION_CODE = /^[a-z][a-z0-9_.-]{1,63}$/;

/** @returns {BookingConfig} */
export function defaultBookingConfig() {
  return { v: 2, confirmation: 'DIRECT', services: {}, team: { enabled: false, members: {} },
    allocation: { engine: 'LEGACY', continuity: false, waitlist: false, offerHours: DEFAULT_OFFER_HOURS }, publicChoice: { nominative: null, previous: null } };
}

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {unknown} v @returns {ConfirmationMode | null} */
export const asConfirmation = (v) => (v === 'DIRECT' || v === 'APPROVAL' ? v : null);
/** a positive integer within bounds, else undefined @param {unknown} v @param {number} max */
const bounded = (v, max) => (Number.isInteger(v) && Number(v) >= 1 && Number(v) <= max ? Number(v) : undefined);

/** @param {unknown} raw @returns {MemberCapacity | undefined} */
export function parseCapacity(raw) {
  if (!isObject(raw)) return undefined;
  /** @type {MemberCapacity} */
  const out = {};
  const m = bounded(raw.minutesPerWeek, 60 * 24 * 7); if (m) out.minutesPerWeek = m;
  const d = bounded(raw.appointmentsPerDay, 200); if (d) out.appointmentsPerDay = d;
  const w = bounded(raw.appointmentsPerWeek, 1000); if (w) out.appointmentsPerWeek = w;
  return Object.keys(out).length ? out : undefined;
}

/** @param {unknown} raw @returns {ResourceNeed[] | undefined} */
function parseResourceNeeds(raw) {
  if (!Array.isArray(raw)) return undefined;
  const out = raw.filter(isObject).map((r) => ({ kind: String(r.kind), units: bounded(r.units, 1000) || 1 })).filter((r) => RESOURCE_KINDS.includes(r.kind)).slice(0, 5);
  return out.length ? out : undefined;
}

/** @param {unknown} raw @returns {MemberConfig | null} */
function parseMember(raw) {
  if (!isObject(raw)) return null;
  const bookable = raw.bookable === true;
  /** @type {MemberConfig} */
  const member = {
    bookable,
    selectable: bookable && raw.selectable === true,   // a selectable professional always takes bookings
    serviceIds: Array.isArray(raw.serviceIds) ? raw.serviceIds.filter((s) => typeof s === 'string' && ID.test(s)).slice(0, 100) : [],
  };
  // v2 fields are kept only when set, so a v1 member reads exactly as before
  if (raw.allServices === true) member.allServices = true;
  if (Array.isArray(raw.modes)) { const modes = MEMBER_MODES.filter((m) => /** @type {unknown[]} */ (raw.modes).includes(m)); if (modes.length) member.modes = modes; }
  const capacity = parseCapacity(raw.capacity); if (capacity) member.capacity = capacity;
  return member;
}

/** @param {unknown} raw @returns {ServiceConfig | null} */
function parseService(raw) {
  if (!isObject(raw)) return null;
  /** @type {ServiceConfig} */
  const out = {};
  const mode = asConfirmation(raw.confirmation); if (mode) out.confirmation = mode;
  if (Array.isArray(raw.requiredFunctions)) { const f = raw.requiredFunctions.filter((x) => typeof x === 'string' && FUNCTION_CODE.test(x)).slice(0, 20); if (f.length) out.requiredFunctions = f; }
  const needs = parseResourceNeeds(raw.resources); if (needs) out.resources = needs;
  if (Array.isArray(raw.external)) { const e = raw.external.filter((x) => typeof x === 'string' && ID.test(x)).slice(0, 5); if (e.length) out.external = e; }
  return Object.keys(out).length ? out : null;
}

/** @param {unknown} v @returns {boolean | null} */
const triState = (v) => (v === true ? true : v === false ? false : null);

/**
 * PURE — the stored `rdvBooking` value (v1, v2 or anything) → the v2 configuration with the SAME meaning, and where it came from. Never writes.
 *   v1 → v2: allocation.engine LEGACY, continuity / waiting list off, publicChoice null (= follows team.enabled, the v1 coupling); members and
 *   per-service confirmation kept as they are (an empty service list keeps meaning « every service » under LEGACY).
 * @param {unknown} raw @returns {{ config: BookingConfig, from: 0 | 1 | 2 }} from: 0 = nothing / unreadable (defaults), 1 = a v1 value, 2 = a v2 value
 */
export function migrateBookingConfig(raw) {
  const out = defaultBookingConfig();
  if (!isObject(raw)) return { config: out, from: 0 };
  const from = raw.v === 2 ? 2 : 1;
  out.confirmation = asConfirmation(raw.confirmation) || 'DIRECT';
  if (isObject(raw.services)) {
    for (const [id, value] of Object.entries(raw.services)) {
      const svc = ID.test(id) ? parseService(value) : null;
      if (svc && (from === 2 || svc.confirmation)) out.services[id] = from === 2 ? svc : { confirmation: svc.confirmation };
    }
  }
  if (isObject(raw.team)) {
    out.team.enabled = raw.team.enabled === true;
    if (isObject(raw.team.members)) {
      for (const [id, value] of Object.entries(raw.team.members)) {
        if (!ID.test(id)) continue;
        const member = parseMember(value);
        if (!member) continue;
        if (from === 1) { delete member.allServices; delete member.modes; delete member.capacity; }   // a v1 value has no v2 field: nothing is invented
        out.team.members[id] = member;
      }
    }
  }
  if (from === 2) {
    if (isObject(raw.allocation)) {
      const a = raw.allocation;
      out.allocation.engine = a.engine === 'V2' ? 'V2' : 'LEGACY';
      out.allocation.continuity = a.continuity === true;
      out.allocation.waitlist = a.waitlist === true;
      out.allocation.offerHours = bounded(a.offerHours, 24 * 14) || DEFAULT_OFFER_HOURS;
    }
    if (isObject(raw.publicChoice)) out.publicChoice = { nominative: triState(raw.publicChoice.nominative), previous: triState(raw.publicChoice.previous) };
  }
  return { config: out, from };
}

/**
 * The configuration as stored, made safe: anything unknown is dropped (v1 values are read through migrateBookingConfig with their v1 meaning).
 * @param {unknown} raw the `rdvBooking` value of settings_json
 * @returns {BookingConfig}
 */
export function parseBookingConfig(raw) {
  return migrateBookingConfig(raw).config;
}

/** Mode A or Mode B for one service: the service's own setting, else the structure's @param {BookingConfig} config @param {string} serviceId @returns {ConfirmationMode} */
export function confirmationModeFor(config, serviceId) {
  return config.services[serviceId]?.confirmation || config.confirmation;
}

/** does this member serve this service — R42 meaning: an empty list = every service (LEGACY engine) @param {MemberConfig} member @param {string} serviceId */
export const memberServes = (member, serviceId) => member.serviceIds.length === 0 || member.serviceIds.includes(serviceId);

/** is the v2 allocation engine on for this structure (opt-in) @param {BookingConfig} config */
export const allocationV2 = (config) => config.team.enabled && config.allocation.engine === 'V2';

/**
 * The service scope of a member under the structure's engine: LEGACY = memberServes (empty = all); V2 = the explicit list, or every service only with
 * the explicit confirmation `allServices: true`. Returns the reason code when it does not serve.
 * @param {BookingConfig} config @param {MemberConfig} member @param {string} serviceId @returns {null | 'SERVICE_NOT_AUTHORISED' | 'SERVICE_SCOPE_UNCONFIRMED'}
 */
export function serviceScopeRefusal(config, member, serviceId) {
  if (!allocationV2(config)) return memberServes(member, serviceId) ? null : 'SERVICE_NOT_AUTHORISED';
  if (member.serviceIds.includes(serviceId)) return null;
  if (member.serviceIds.length === 0) return member.allServices === true ? null : 'SERVICE_SCOPE_UNCONFIRMED';
  return 'SERVICE_NOT_AUTHORISED';
}

/** may the person pick a NAMED professional (v1: whenever team choice is on; v2: only on the structure's explicit opt-in) @param {BookingConfig} config */
export const nominativeChoice = (config) => config.team.enabled && (config.publicChoice.nominative ?? true);
/** may the person ask for « the same person as last time » (same rule) @param {BookingConfig} config */
export const previousChoice = (config) => config.team.enabled && (config.publicChoice.previous ?? true);

/**
 * The members that would change meaning if the structure switched to the V2 engine now: bookable, empty service list, no explicit confirmation.
 * @param {BookingConfig} config @returns {string[]}
 */
export function unconfirmedServiceScopes(config) {
  return Object.entries(config.team.members).filter(([, m]) => m.bookable && m.serviceIds.length === 0 && m.allServices !== true).map(([id]) => id);
}

/**
 * @param {string} structureId
 * @param {typeof defaultDb} [database]
 * @returns {Promise<BookingConfig>}
 */
export async function readBookingConfig(structureId, database = defaultDb) {
  const res = await database.execute(sql`SELECT settings_json -> 'rdvBooking' AS cfg FROM "Structure" WHERE id = ${structureId}`);
  /** @type {Array<Record<string, unknown>>} */
  const rows = Array.isArray(res?.rows) ? res.rows : [];
  return parseBookingConfig(rows[0]?.cfg ?? null);
}

/**
 * Replaces the `rdvBooking` key only (the other keys of settings_json are kept). Always stores the v2 shape (same meaning as what was read).
 * @param {string} structureId @param {BookingConfig} config @param {typeof defaultDb} [database]
 */
export async function writeBookingConfig(structureId, config, database = defaultDb) {
  const clean = parseBookingConfig({ ...config, v: 2 });
  await database.execute(sql`UPDATE "Structure" SET settings_json = jsonb_set(coalesce(settings_json, '{}'::jsonb), '{rdvBooking}', ${JSON.stringify(clean)}::jsonb, true) WHERE id = ${structureId}`);
  return clean;
}
