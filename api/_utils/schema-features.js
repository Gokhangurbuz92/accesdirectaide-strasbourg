// @ts-nocheck
/**
 * R40 / G10 — which optional columns this database actually has. The scheduled jobs run against the database as migrated, which can be behind the code:
 * Production is at migration 0042 while the account-free booking columns of ProAppointment come with 0043 (guest booking) and 0044 (guest reminder
 * consent). A job reads the information schema ONCE per run and leaves out the guest parts the database does not have yet, instead of failing on a missing
 * column. Nothing is cached across runs: applying the migration later is picked up by the next run.
 */
import { Table, getTableColumns, sql } from 'drizzle-orm';
import { ParcoursItem, ProAppointment, ProRdvService, Referral, ResourceAccessibility, StructureRdvSettings } from '../../src/db/schema.js';

/** ProAppointment columns added by drizzle/0043_r38_guest_booking.sql (schema keys = column names) */
export const GUEST_BOOKING_COLUMNS = Object.freeze(['guestEmail', 'guestEmailHash', 'guestPhone', 'guestMailConsentAt', 'guestHoldExpiresAt', 'guestCodeHash',
  'guestCodeAttempts', 'guestConfirmedAt', 'guestManageTokenHash', 'guestManageExpiresAt']);
/** ProAppointment column added by drizzle/0044_r39_guest_reminder_consent.sql */
export const GUEST_REMINDER_COLUMN = 'guestReminderConsentAt';

/**
 * @param {any} database a drizzle client (or transaction) with execute()
 * @returns {Promise<{ guestBooking: boolean, guestReminderConsent: boolean }>} guestBooking = every 0043 column exists; guestReminderConsent = 0043 and the 0044 column
 */
export async function appointmentGuestSchema(database) {
  const wanted = [...GUEST_BOOKING_COLUMNS, GUEST_REMINDER_COLUMN];
  const res = await database.execute(sql`SELECT column_name FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'ProAppointment' AND column_name IN (${sql.join(wanted.map((c) => sql`${c}`), sql`, `)})`);
  const have = new Set((res?.rows || res || []).map((r) => String(r.column_name)));
  const guestBooking = GUEST_BOOKING_COLUMNS.every((c) => have.has(c));
  return { guestBooking, guestReminderConsent: guestBooking && have.has(GUEST_REMINDER_COLUMN) };
}

/**
 * The ProAppointment columns that exist for these features, as drizzle column objects keyed by their schema key — for `.returning(cols)` and, through
 * columnFlags(), for the `columns` option of a relational query (drizzle otherwise selects every column of the schema, including the missing ones).
 * @param {{ guestBooking: boolean, guestReminderConsent: boolean }} f
 */
export function appointmentColumns(f) {
  const out = {};
  for (const [key, col] of Object.entries(getTableColumns(ProAppointment))) {
    if (GUEST_BOOKING_COLUMNS.includes(key) && !f.guestBooking) continue;
    if (key === GUEST_REMINDER_COLUMN && !f.guestReminderConsent) continue;
    out[key] = col;
  }
  return out;
}

/** { key: true } for every column of appointmentColumns(f) @param {{ guestBooking: boolean, guestReminderConsent: boolean }} f */
export function columnFlags(f) {
  return Object.fromEntries(Object.keys(appointmentColumns(f)).map((k) => [k, true]));
}

/**
 * R41-B — the same detection for REQUEST paths (the account-based appointment surface must work on a 0042 database: Production today). Read at most once
 * per GUEST_SCHEMA_TTL_MS per process (a migration applied later is picked up within that delay); a failed read is not remembered.
 */
export const GUEST_SCHEMA_TTL_MS = 60_000;
const requestCache = new WeakMap();
/** @param {any} database @returns {Promise<{ guestBooking: boolean, guestReminderConsent: boolean }>} */
export function requestGuestSchema(database) {
  const hit = requestCache.get(database);
  if (hit && Date.now() - hit.at < GUEST_SCHEMA_TTL_MS) return hit.value;
  const value = appointmentGuestSchema(database);
  requestCache.set(database, { at: Date.now(), value });
  value.catch(() => { if (requestCache.get(database)?.value === value) requestCache.delete(database); });
  return value;
}

/** the 0043 columns of the two other tables (0043 is applied in one transaction: guestBooking true means they exist too) */
export const GUEST_SERVICE_COLUMN = 'guestBookable';
export const GUEST_SETTINGS_COLUMN = 'allowGuestBooking';
/** @param {{ guestBooking: boolean, guestReminderConsent: boolean }} f @returns {string[]} the ProAppointment columns this database does not have */
const missingAppointmentColumns = (f) => [...(f.guestBooking ? [] : GUEST_BOOKING_COLUMNS), ...(f.guestReminderConsent ? [] : [GUEST_REMINDER_COLUMN])];

const clones = new Map();
/**
 * the table object without the given columns, for insert / update / select / returning on a database that does not have them (drizzle lists EVERY column of
 * the table object in an INSERT and in select() / returning() without fields). Same SQL name, same column objects; cached.
 * @template T @param {T} table @param {string[]} missing @returns {T}
 */
function without(table, missing) {
  if (!missing.length) return table;
  const key = `${table[Table.Symbol.Name]}:${missing.join(',')}`;
  if (clones.has(key)) return clones.get(key);
  const clone = Object.create(Object.getPrototypeOf(table));
  for (const k of Reflect.ownKeys(table)) if (!missing.includes(k)) Object.defineProperty(clone, k, Object.getOwnPropertyDescriptor(table, k));
  clone[Table.Symbol.Columns] = Object.fromEntries(Object.entries(table[Table.Symbol.Columns]).filter(([k]) => !missing.includes(k)));
  clones.set(key, clone);
  return clone;
}
/** ProAppointment as this database has it @param {{ guestBooking: boolean, guestReminderConsent: boolean }} f @returns {typeof ProAppointment} */
export const appointmentTable = (f) => without(ProAppointment, missingAppointmentColumns(f));
/** ProRdvService as this database has it @param {{ guestBooking: boolean }} f @returns {typeof ProRdvService} */
export const serviceTable = (f) => without(ProRdvService, f.guestBooking ? [] : [GUEST_SERVICE_COLUMN]);
/** StructureRdvSettings as this database has it @param {{ guestBooking: boolean }} f @returns {typeof StructureRdvSettings} */
export const settingsTable = (f) => without(StructureRdvSettings, f.guestBooking ? [] : [GUEST_SETTINGS_COLUMN]);
/**
 * { key: true } for every column of a table object (the `columns` option of a relational query). Typed with every column of the full table: on a database
 * without the guest columns those keys are simply absent at run time (read as undefined, like a NULL guest value).
 * @template {import('drizzle-orm').Table} T @param {T} table @returns {{ [K in keyof T['_']['columns']]: true }}
 */
export const flagsOf = (table) => Object.fromEntries(Object.keys(table[Table.Symbol.Columns]).map((k) => [k, true]));

/**
 * R43-E — the AppointmentNotice kinds the ledger CHECK of THIS database accepts. Migration 0045 widens "AppointmentNotice_kind_check" with the four
 * booking kinds (NOTICE_KINDS_0045); Production may still be at 0042 when the code is released, so a writer asks before recording one of them (a CHECK
 * violation would only be logged and lost). Read from pg_constraint at most once per GUEST_SCHEMA_TTL_MS per process; a failed read answers null and is
 * not remembered (the caller then behaves as before 0045: these kinds are skipped, never recorded under another kind).
 */
export const NOTICE_KINDS_0045 = Object.freeze(['BOOKED_BY_CITIZEN', 'REQUEST_RECEIVED', 'REQUEST_ACCEPTED', 'REQUEST_REFUSED']);
const ledgerCache = new WeakMap();
/** @param {any} database a drizzle client with execute() @returns {Promise<Set<string> | null>} null = unknown (no CHECK found, or the read failed) */
async function readLedgerKinds(database) {
  const res = await database.execute(sql`SELECT pg_get_constraintdef(c.oid) AS def FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'AppointmentNotice' AND t.relnamespace = current_schema()::regnamespace AND c.conname = 'AppointmentNotice_kind_check'`);
  const def = String((res?.rows || res || [])[0]?.def || '');
  if (!def) return null;
  return new Set([...def.matchAll(/'([A-Z0-9_]+)'/g)].map((m) => m[1]));
}
/** @param {any} database @returns {Promise<Set<string> | null>} */
export function noticeLedgerKinds(database) {
  if (!database || typeof database.execute !== 'function') return Promise.resolve(null);
  const hit = ledgerCache.get(database);
  if (hit && Date.now() - hit.at < GUEST_SCHEMA_TTL_MS) return hit.value;
  const value = readLedgerKinds(database).catch(() => null);
  ledgerCache.set(database, { at: Date.now(), value });
  value.then((kinds) => { if (!kinds && ledgerCache.get(database)?.value === value) ledgerCache.delete(database); });
  return value;
}
/** for the tests: forget what was read (a migration applied or rolled back inside one process) */
export function forgetNoticeLedgerKinds(database) { ledgerCache.delete(database); }

/**
 * M1 — "ParcoursItem"."planStep" comes with migration 0046; Production may still be without it when the code is released. Every reader and writer of
 * ParcoursItem asks first and uses the table as THIS database has it (drizzle otherwise lists the missing column in every SELECT / INSERT / RETURNING,
 * which would break Mon Parcours, the delegate's view and — silently, as an empty list — the person's data export). Read at most once per
 * GUEST_SCHEMA_TTL_MS per process; a failed read is not remembered and answers false (the plan-step parts are left out, nothing else fails because of
 * it). A database double without execute() is taken as fully migrated.
 */
export const PLAN_STEP_COLUMN = 'planStep';
const planStepCache = new WeakMap();
/** @param {any} database @returns {Promise<boolean>} */
async function readPlanStepColumn(database) {
  const res = await database.execute(sql`SELECT 1 AS present FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'ParcoursItem' AND column_name = ${PLAN_STEP_COLUMN}`);
  return (res?.rows || res || []).length > 0;
}
/** @param {any} database a drizzle client (or transaction) @returns {Promise<boolean>} does "ParcoursItem"."planStep" exist here */
export function parcoursPlanStepSchema(database) {
  if (!database || typeof database.execute !== 'function') return Promise.resolve(true);
  const hit = planStepCache.get(database);
  if (hit && Date.now() - hit.at < GUEST_SCHEMA_TTL_MS) return hit.value;
  const read = readPlanStepColumn(database);
  const value = read.catch(() => false);
  planStepCache.set(database, { at: Date.now(), value });
  read.catch(() => { if (planStepCache.get(database)?.value === value) planStepCache.delete(database); });
  return value;
}
/** ParcoursItem as this database has it @param {boolean} hasPlanStep @returns {typeof ParcoursItem} */
export const parcoursItemTable = (hasPlanStep) => without(ParcoursItem, hasPlanStep ? [] : [PLAN_STEP_COLUMN]);
/** for the tests: forget what was read (a migration applied or rolled back inside one process) */
export function forgetParcoursPlanStep(database) { planStepCache.delete(database); }

/**
 * M2 — migrations 0047 (referral redirect, follow-up notice, « référent de parcours ») and 0048 (history of the referral texts). The code may be released before the migration is authorized on a
 * database (Production): every path that existed before M2 must keep working there — the referral-timeouts cron, the person withdrawing an access, a
 * member's departure, an organization's closure. drizzle names EVERY column of a table object in select() / insert() / returning(), so those paths use
 * referralTable(f) (the table without the 0047 columns when the database does not have them); the new features answer « not available » instead of
 * failing. Read at most once per GUEST_SCHEMA_TTL_MS per database object; a failed read is not remembered.
 */
export const REFERRAL_CHAIN_COLUMNS = Object.freeze(['previousReferralId', 'suggestedStructureId', 'followUpNotifiedAt']);
/**
 * @param {any} database a drizzle client (or transaction) with execute()
 * @returns {Promise<{ chain: boolean, referent: boolean, messages: boolean }>} chain = the three 0047 columns of "Referral" exist; referent = "DossierReferent" and
 *   its event table exist (0047); messages = "ReferralMessage" exists (0048, the history of the texts exchanged on a referral)
 */
export async function readReferralChainSchema(database) {
  const res = await database.execute(sql`SELECT
    (SELECT count(*)::int FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'Referral'
      AND column_name IN (${sql.join(REFERRAL_CHAIN_COLUMNS.map((c) => sql`${c}`), sql`, `)})) AS cols,
    (SELECT count(*)::int FROM information_schema.tables WHERE table_schema = current_schema() AND table_name IN ('DossierReferent', 'DossierReferentEvent')) AS tables,
    (SELECT count(*)::int FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = 'ReferralMessage') AS messages`);
  const row = (res?.rows || res || [])[0] || {};
  return { chain: Number(row.cols) === REFERRAL_CHAIN_COLUMNS.length, referent: Number(row.tables) === 2, messages: Number(row.messages) === 1 };
}
const chainCache = new WeakMap();
/** @param {any} database @returns {Promise<{ chain: boolean, referent: boolean, messages: boolean }>} */
export function referralChainSchema(database) {
  const hit = chainCache.get(database);
  if (hit && Date.now() - hit.at < GUEST_SCHEMA_TTL_MS) return hit.value;
  const value = readReferralChainSchema(database);
  chainCache.set(database, { at: Date.now(), value });
  value.catch(() => { if (chainCache.get(database)?.value === value) chainCache.delete(database); });
  return value;
}
/** for the tests: forget what was read (a migration applied or rolled back inside one process) */
export function forgetReferralChainSchema(database) { chainCache.delete(database); }
/** Referral as this database has it @param {{ chain: boolean }} f @returns {typeof Referral} */
export const referralTable = (f) => without(Referral, f.chain ? [] : [...REFERRAL_CHAIN_COLUMNS]);

/**
 * C12 — migration 0050 (publication of the /ressources documents: eight columns of "ResourceAccessibility" and the ledger "ResourcePublicationEvent"). The
 * code may be released before the owner authorises 0050 on Production: there the public list keeps its pre-0050 behaviour (no document can meet the
 * publication contract, so none is listed) and the administration tool answers « not available ». drizzle names EVERY column of the table object in
 * select() / returning(), so readers use resourceTable(f). Read at most once per GUEST_SCHEMA_TTL_MS per database object; a failed read is not remembered
 * and answers false (fail-closed: nothing is published). A database double without execute() is taken as fully migrated.
 */
export const RESOURCE_PUBLICATION_COLUMNS = Object.freeze(['source_publisher', 'verified_at', 'reviewer_type', 'reviewer_id', 'verified_version', 'published_at',
  'withdrawn_at', 'withdrawal_reason']);
/** @param {any} database @returns {Promise<boolean>} every 0050 column and the ledger exist */
export async function readResourcePublicationSchema(database) {
  const res = await database.execute(sql`SELECT
    (SELECT count(*)::int FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'ResourceAccessibility'
      AND column_name IN (${sql.join(RESOURCE_PUBLICATION_COLUMNS.map((c) => sql`${c}`), sql`, `)})) AS cols,
    (SELECT count(*)::int FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = 'ResourcePublicationEvent') AS ledger`);
  const row = (res?.rows || res || [])[0] || {};
  return Number(row.cols) === RESOURCE_PUBLICATION_COLUMNS.length && Number(row.ledger) === 1;
}
const resourceCache = new WeakMap();
/** @param {any} database a drizzle client (or transaction) @returns {Promise<boolean>} */
export function resourcePublicationSchema(database) {
  if (!database || typeof database.execute !== 'function') return Promise.resolve(true);
  const hit = resourceCache.get(database);
  if (hit && Date.now() - hit.at < GUEST_SCHEMA_TTL_MS) return hit.value;
  const read = readResourcePublicationSchema(database);
  const value = read.catch(() => false);
  resourceCache.set(database, { at: Date.now(), value });
  read.catch(() => { if (resourceCache.get(database)?.value === value) resourceCache.delete(database); });
  return value;
}
/** for the tests: forget what was read (a migration applied or rolled back inside one process) */
export function forgetResourcePublicationSchema(database) { resourceCache.delete(database); }
/** ResourceAccessibility as this database has it @param {boolean} has0050 @returns {typeof ResourceAccessibility} */
export const resourceTable = (has0050) => without(ResourceAccessibility, has0050 ? [] : [...RESOURCE_PUBLICATION_COLUMNS]);

/**
 * P19 (RECON public A-6) — the "ContentType" value DISPOSITIF comes with migration 0051; Production may still be without it when the code is released.
 * A writer asks first: with it, a dispositif report is filed as DISPOSITIF; without it (or when the read fails, or for a database double without
 * execute()), exactly as before 0051 — under AIDE with its target written « dispositif:<id> » (LEGACY_DISPOSITIF_PREFIX). Readers treat both forms as
 * the same kind (dispositifReportKind()). Read from pg_enum at most once per GUEST_SCHEMA_TTL_MS per process; a failed read answers false and is not
 * remembered.
 */
export const CONTENT_TYPE_DISPOSITIF = 'DISPOSITIF';
export const LEGACY_DISPOSITIF_PREFIX = 'dispositif:';
const contentTypeCache = new WeakMap();
/** @param {any} database @returns {Promise<boolean>} */
async function readContentTypeDispositif(database) {
  const res = await database.execute(sql`SELECT 1 AS present FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'ContentType' AND t.typnamespace = current_schema()::regnamespace AND e.enumlabel = ${CONTENT_TYPE_DISPOSITIF}`);
  return (res?.rows || res || []).length > 0;
}
/** @param {any} database a drizzle client @returns {Promise<{ dispositif: boolean }>} dispositif = "ContentType" has DISPOSITIF here (0051) */
export function contentTypeSchema(database) {
  if (!database || typeof database.execute !== 'function') return Promise.resolve({ dispositif: false });
  const hit = contentTypeCache.get(database);
  if (hit && Date.now() - hit.at < GUEST_SCHEMA_TTL_MS) return hit.value;
  const read = readContentTypeDispositif(database);
  const value = read.then((dispositif) => ({ dispositif }), () => ({ dispositif: false }));
  contentTypeCache.set(database, { at: Date.now(), value });
  read.catch(() => { if (contentTypeCache.get(database)?.value === value) contentTypeCache.delete(database); });
  return value;
}
/** for the tests, and after an insert refused for the value (0051 rolled back inside the cache delay): forget what was read */
export function forgetContentTypeSchema(database) { contentTypeCache.delete(database); }
/**
 * where a dispositif report goes on THIS database
 * @param {{ dispositif: boolean }} f @param {string} target the id, or « slug:<slug> »
 * @returns {{ contentType: 'AIDE' | 'DISPOSITIF', contentId: string }}
 */
export function dispositifReportRow(f, target) {
  const bare = target.startsWith(LEGACY_DISPOSITIF_PREFIX) ? target.slice(LEGACY_DISPOSITIF_PREFIX.length) : target;
  return f.dispositif ? { contentType: CONTENT_TYPE_DISPOSITIF, contentId: bare } : { contentType: 'AIDE', contentId: `${LEGACY_DISPOSITIF_PREFIX}${bare}` };
}
/**
 * the kind a reviewer sees: DISPOSITIF for both forms (0051 rows, and AIDE + « dispositif:… » filed before 0051 or on a database without it)
 * @param {{ contentType: string, contentId: string }} row @returns {{ kind: string, target: string, legacyDispositif: boolean }}
 */
export function dispositifReportKind(row) {
  const legacy = row.contentType === 'AIDE' && typeof row.contentId === 'string' && row.contentId.startsWith(LEGACY_DISPOSITIF_PREFIX);
  if (legacy) return { kind: CONTENT_TYPE_DISPOSITIF, target: row.contentId.slice(LEGACY_DISPOSITIF_PREFIX.length), legacyDispositif: true };
  return { kind: row.contentType, target: row.contentId, legacyDispositif: false };
}
/** a refused enum value (22P02 invalid_text_representation, as PostgreSQL reports « invalid input value for enum ») @param {any} e */
export const isEnumValueRefusal = (e) => (e?.code || e?.cause?.code) === '22P02';

/**
 * G14 release 3 — migration 0063 ("ProRdvServiceSubdomain": the needs of a bookable service; "StructureExternalBooking": a place's own booking page). The
 * code is released before the owner runs 0063 on Production: there the service editor saves no need, the need filter matches nothing and the external
 * booking routes answer 503. Read at most once per GUEST_SCHEMA_TTL_MS per database object; a failed read is not remembered and answers « absent ». A
 * database double without execute() is taken as WITHOUT the tables (nothing new is written or shown).
 */
const bookingReachCache = new WeakMap();
/** @param {any} database @returns {Promise<{ needs: boolean, external: boolean }>} */
export function bookingReachSchema(database) {
  if (!database || typeof database.execute !== 'function') return Promise.resolve({ needs: false, external: false });
  const hit = bookingReachCache.get(database);
  if (hit && Date.now() - hit.at < GUEST_SCHEMA_TTL_MS) return hit.value;
  const read = Promise.resolve().then(() => database.execute(sql`SELECT to_regclass('"ProRdvServiceSubdomain"') IS NOT NULL AS needs, to_regclass('"StructureExternalBooking"') IS NOT NULL AS external`))
    .then((res) => { const row = (res?.rows || res || [])[0] || {}; return { needs: row.needs === true, external: row.external === true }; });
  const value = read.catch(() => ({ needs: false, external: false }));
  bookingReachCache.set(database, { at: Date.now(), value });
  read.catch(() => { if (bookingReachCache.get(database)?.value === value) bookingReachCache.delete(database); });
  return value;
}
/** for the tests: forget what was read (a migration applied or rolled back inside one process) */
export function forgetBookingReachSchema(database) { bookingReachCache.delete(database); }

/**
 * R11 — migration 0066 (casework children of ProCase, allocation record, request actions, waiting list, resources, organisation units, functions,
 * workspace preferences; one transaction, so one table answers for all). The code is released before the owner runs 0066 on Production: there no route
 * reads or writes them and the person's export has no waiting-list / acknowledgement section rows (an absent table is not a failed read). Read at most
 * once per GUEST_SCHEMA_TTL_MS per database object; a failed read is not remembered and answers « absent »; a double without execute() is « absent ».
 */
const caseworkCache = new WeakMap();
/** @param {any} database @returns {Promise<boolean>} */
export function caseworkSchemaInstalled(database) {
  if (!database || typeof database.execute !== 'function') return Promise.resolve(false);
  const hit = caseworkCache.get(database);
  if (hit && Date.now() - hit.at < GUEST_SCHEMA_TTL_MS) return hit.value;
  const read = Promise.resolve().then(() => database.execute(sql`SELECT to_regclass('"ProCaseEpisode"') IS NOT NULL AS ok`))
    .then((res) => ((res?.rows || res || [])[0] || {}).ok === true);
  const value = read.catch(() => false);
  caseworkCache.set(database, { at: Date.now(), value });
  read.catch(() => { if (caseworkCache.get(database)?.value === value) caseworkCache.delete(database); });
  return value;
}
/** for the tests: forget what was read (a migration applied or rolled back inside one process) */
export function forgetCaseworkSchema(database) { caseworkCache.delete(database); }

/**
 * R11 — migration 0067 (one transaction, so the SupportMessage table answers for all of it): administrator MFA recovery codes, the support ticket
 * lifecycle (SupportRequest priority / reference / assignee role / independent routing / follow-up hint / reopening, SupportMessage thread, widened
 * category and state CHECKs), the append-only re-wrap trigger and the three notice-ledger kinds. Production may run the code before the owner applies 0067:
 * the support queue then keeps its 0026 four-state lifecycle. Same caching rules as caseworkSchemaInstalled.
 */
const supportTicketCache = new WeakMap();
/** @param {any} database @returns {Promise<boolean>} */
export function supportTicketSchemaInstalled(database) {
  if (!database || typeof database.execute !== 'function') return Promise.resolve(false);
  const hit = supportTicketCache.get(database);
  if (hit && Date.now() - hit.at < GUEST_SCHEMA_TTL_MS) return hit.value;
  const read = Promise.resolve().then(() => database.execute(sql`SELECT to_regclass('"SupportMessage"') IS NOT NULL AS ok`))
    .then((res) => ((res?.rows || res || [])[0] || {}).ok === true);
  const value = read.catch(() => false);
  supportTicketCache.set(database, { at: Date.now(), value });
  read.catch(() => { if (supportTicketCache.get(database)?.value === value) supportTicketCache.delete(database); });
  return value;
}
/** for the tests: forget what was read (a migration applied or rolled back inside one process) */
export function forgetSupportTicketSchema(database) { supportTicketCache.delete(database); }

/**
 * R12.2 — migration 0072 (support duplicate detection): "SupportRequest"."requesterKey" and "duplicateOf". Without it requests are created exactly as
 * before (no requester key, no duplicate lookup). Same caching rules as supportTicketSchemaInstalled.
 */
const supportDuplicateCache = new WeakMap();
/** @param {any} database @returns {Promise<boolean>} */
export function supportDuplicateSchemaInstalled(database) {
  if (!database || typeof database.execute !== 'function') return Promise.resolve(false);
  const hit = supportDuplicateCache.get(database);
  if (hit && Date.now() - hit.at < GUEST_SCHEMA_TTL_MS) return hit.value;
  const read = Promise.resolve().then(() => database.execute(sql`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
      AND table_name = 'SupportRequest' AND column_name = 'requesterKey') AS ok`))
    .then((res) => ((res?.rows || res || [])[0] || {}).ok === true);
  const value = read.catch(() => false);
  supportDuplicateCache.set(database, { at: Date.now(), value });
  read.catch(() => { if (supportDuplicateCache.get(database)?.value === value) supportDuplicateCache.delete(database); });
  return value;
}
/** for the tests: forget what was read */
export function forgetSupportDuplicateSchema(database) { supportDuplicateCache.delete(database); }

/** R11 / 0067: the three notice kinds of the request actions and the waiting list (ledger from migration 0067; asked like NOTICE_KINDS_0045) */
export const NOTICE_KINDS_0067 = Object.freeze(['REQUEST_UPDATE', 'WAITLIST_OFFER', 'WAITLIST_UPDATE']);
