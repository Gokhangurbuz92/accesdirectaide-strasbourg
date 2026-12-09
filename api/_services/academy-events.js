// @ts-nocheck
/**
 * X04 (EXPANSION, founder authorization 19/11/2026 — not one of the 173) — Academy and events: the only reader / writer of AcademyItem and
 * EventRegistration (drizzle/0053_x04_academy_events.sql).
 *
 * Editorial (api/_handlers/admin/events.js, adminGate: reading = an administrator session; every change = a NAMED administrator with MFA):
 *   draft → review → published, like the ADA articles (api/_services/news/editorial-workflow.js). An approval re-checks the whole content here (never the
 *   form): plain text, lengths, no entitlement wording (api/lib/entitlementWording.js), and for an EVENT: future start, end after start, capacity 1–5000,
 *   a public venue, an organizer name and the ACCESSIBILITY INFORMATION (features from a closed list and / or a note — « not accessible » must be said,
 *   never left blank). Optional four-eyes rule (ACADEMY_EDITORIAL_FOUR_EYES=on). A published EVENT can be cancelled (the registered persons are told in
 *   their notification centre), a published LESSON withdrawn (its address answers 410). Every step writes an AuditLog row (actor, item, step).
 * Citizen (api/_handlers/citizen/events.js, citizenHandler: a verified citizen session):
 *   registration ONLY for an adult account (api/_utils/age-policy.js isAdultAccount — the R42-A07 single entry point), to a published, future EVENT whose
 *   registration is not closed, within its capacity (row lock: two last-place requests cannot both pass). Stored: account id, event id, state, times and
 *   — only when the person explicitly chooses it AND ticks the separate, never pre-ticked agreement — ONE accessibility need from a closed list (no free
 *   text; it can reveal a disability: art. 9 RGPD, explicit choice, [REVUE DPO]). Cancelling clears the need. No anonymous registration exists.
 * Organizer side: COUNTS only (registered, remaining places, number of each accessibility need) — never a list of persons, never an e-mail, never an
 *   export of attendees: preparing the room, the interpreter or the printed material needs numbers, not identities (minimisation, art. 5(1)(c)).
 * Reminder: derived in the existing notification centre (api/_services/citizen-inbox.js, N03 pattern): EVENT_REMINDER from 48 h before the start of an
 *   event the person is registered to, EVENT_CANCELLED when the organizer cancelled it — kind, time and in-app link only (no title, no place, no need).
 * Without 0053 (a database behind the code) nothing is read: the public lists are empty, every write answers 503 ACADEMY_NOT_AVAILABLE.
 * R12 (B13, drizzle/0068, docs/adr/R12-x04-b17.md) — reached by raw SQL behind academyV2Available() (the 0068 columns are not declared in the Drizzle
 *   schema, so everything above keeps working on a database without 0068):
 *   - WAITING LIST: a full event offers « join the waiting list » (opt-in). A freed place (cancellation, declined or expired offer) is OFFERED to the
 *     oldest waiting person under the same event row lock, for OFFER_HOURS (never after the registration closes); an offered place is held (counted in
 *     the places taken) until it is accepted, declined or lazily expired. A place is never promised before it is reserved. In-app notice only.
 *   - ACADEMY PAGES carry an audience (ALL / CITIZEN / PRO) and their OFFICIAL SOURCES ({ url, title, sourceDate, verifiedAt }, D-5): a page is approved
 *     only with at least one official source (https, official host — api/lib/services/official-sources.js) checked within SOURCE_FRESH_DAYS.
 *   - ATTENDANCE COUNTS of an ADA event (registered who came, registered who did not, came without registering) — never a person; a structure's
 *     collective action records its own (collective-actions.js).
 *   - the ADA editorial console (scope 'ada') never shows a structure's unsubmitted draft (on-site-only sessions included): it is the structure's own.
 *   - public discovery filters (commune, accessibility feature, dates, places left; audience for pages) and a calendar file of a public event.
 */
import crypto from 'node:crypto';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { AcademyItem, AuditLog, ConsentLog, EventRegistration } from '../../src/db/schema.js';
import { claimsEntitlement } from '../lib/entitlementWording.js';
import { isAllowedSource } from '../lib/services/official-sources.js';

export const KINDS = Object.freeze(['LESSON', 'EVENT']);
export const STATES = Object.freeze({ draft: 'draft', review: 'review', published: 'published', cancelled: 'cancelled', withdrawn: 'withdrawn' });
/** what the place / the event offers (public information about the event, no person) */
export const ACCESSIBILITY_FEATURES = Object.freeze(['STEP_FREE_ACCESS', 'ACCESSIBLE_TOILETS', 'LSF_INTERPRETATION', 'LIVE_CAPTIONS', 'HEARING_LOOP',
  'FALC_MATERIALS', 'LARGE_PRINT_MATERIALS', 'QUIET_SPACE', 'ASSISTANCE_ANIMALS_WELCOME']);
/** what ONE participant may ask for (closed list, same as the CHECK of drizzle/0053) */
export const ACCESSIBILITY_NEEDS = Object.freeze(['STEP_FREE_ACCESS', 'LSF_INTERPRETATION', 'LIVE_CAPTIONS', 'HEARING_LOOP', 'FALC_MATERIALS',
  'LARGE_PRINT_MATERIALS', 'QUIET_SPACE', 'ACCOMPANYING_PERSON']);
/** the languages a checked human translation may be given in (French is the canonical text) */
export const TRANSLATION_LANGS = Object.freeze(['en', 'de', 'tr', 'ar', 'uk']);
export const REMINDER_WINDOW_HOURS = 48;
export const MAX_CAPACITY = 5000;
export const MY_EVENTS_LINK = '/compte/evenements';
const LIST_LIMIT = 100;
/** R12: how long an offered place is held for the person (never beyond the registration close) */
export const OFFER_HOURS = 24;
/** R12: who an academy page is written for */
export const AUDIENCES = Object.freeze(['ALL', 'CITIZEN', 'PRO']);
/** R12: at most this many sources per item (the CHECK of drizzle/0068); a source checked longer ago than SOURCE_FRESH_DAYS must be checked again */
export const MAX_SOURCES = 8;
export const SOURCE_FRESH_DAYS = 365;
/** R12: an attendance count above this is refused (the capacity bound) */
export const MAX_ATTENDANCE = 5000;
/** R12: the registration states (drizzle/0068 superset; WAITLISTED / OFFERED / EXPIRED exist only with 0068) */
export const REGISTRATION_STATES = Object.freeze(['REGISTERED', 'CANCELLED', 'WAITLISTED', 'OFFERED', 'EXPIRED']);
/** the author marker of a structure (collective-actions.js actorOf): its unsubmitted drafts are not the ADA editorial console's */
export const STRUCTURE_AUTHOR_PREFIX = 'pro:';

const err = (code, status = 400, extra = {}) => Object.assign(new Error(code), { code, status, ...extra });
/** plain text: markup removed, NUL removed, trimmed, bounded */
const plain = (s, max) => String(s ?? '').replace(/<[^>]*>/g, '').split('\u0000').join('').trim().slice(0, max);
const date = (v) => { if (v === null || v === undefined || v === '') return null; const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d; };
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** a raw-SQL timestamp (node-postgres via Drizzle returns « timestamp without time zone » as text, stored in UTC) → Date @param {unknown} v */
export const utcDate = (v) => { if (v === null || v === undefined || v === '') return null; if (v instanceof Date) return v; const t = String(v); const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? t : `${t.replace(' ', 'T')}Z`); return Number.isNaN(d.getTime()) ? null : d; };
const rowsOf = (r) => r?.rows || r || [];
const slugify = (t) => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70);

/* ----------------------------------------------------------------------------------------------------------------------------------- schema */

const schemaCache = new WeakMap();
/** does this database have migration 0053 (read at most once a minute per client; a failed read is not remembered) @param {any} database */
export async function academySchemaAvailable(database = defaultDb) {
  const hit = schemaCache.get(database);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  try {
    const res = await database.execute(sql`SELECT to_regclass('"AcademyItem"') IS NOT NULL AND to_regclass('"EventRegistration"') IS NOT NULL AS ok`);
    const value = Boolean((res?.rows || res || [])[0]?.ok);
    schemaCache.set(database, { at: Date.now(), value });
    return value;
  } catch { return false; }
}
const v2Cache = new WeakMap();
/**
 * R12: does this database have migration 0068 (waiting list, academy audience / sources, attendance counts) — read at most once a minute per client, a
 * failed read is not remembered. Without it the academy works as before 0068: no waiting list, no source can be stored (so no page can be approved), no
 * attendance count. @param {any} database
 */
export async function academyV2Available(database = defaultDb) {
  const hit = v2Cache.get(database);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  try {
    const res = await database.execute(sql`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema = current_schema()
      AND ((table_name = 'EventRegistration' AND column_name IN ('waitlistedAt', 'offerExpiresAt')) OR (table_name = 'AcademyItem' AND column_name IN ('audience', 'sources', 'attendance')))`);
    const value = Number(rowsOf(res)[0]?.n) === 5;
    v2Cache.set(database, { at: Date.now(), value });
    return value;
  } catch { return false; }
}
/** @param {any} database */
async function requireSchema(database) {
  if (!(await academySchemaAvailable(database))) throw err('ACADEMY_NOT_AVAILABLE', 503);
}

/* ----------------------------------------------------------------------------------------------------------------------------- the content */

/** normalises what the editor sent; never trusts types @param {any} input @param {string} kind */
export function normaliseDraft(input, kind) {
  const i = input && typeof input === 'object' ? input : {};
  const translations = {};
  for (const lang of TRANSLATION_LANGS) {
    const tr = i.translations?.[lang];
    if (!tr || typeof tr !== 'object') continue;
    const x = { title: plain(tr.title, 200), summary: plain(tr.summary, 400), body: plain(tr.body, 20000) };
    if (x.title || x.summary || x.body) translations[lang] = x;
  }
  const d = { title: plain(i.title, 200), summary: plain(i.summary, 400), body: plain(i.body, 20000), translations,
    // R12 (0068): the audience of a page and the official sources of any item (stored only with 0068)
    audience: AUDIENCES.includes(i.audience) ? i.audience : 'ALL', sources: normaliseSources(i.sources) };
  if (kind !== 'EVENT') return d;
  const cap = Number(i.capacity);
  return {
    ...d,
    organizerName: plain(i.organizerName, 160) || null,
    startsAt: date(i.startsAt), endsAt: date(i.endsAt), registrationClosesAt: date(i.registrationClosesAt),
    venueName: plain(i.venueName, 160) || null, venueAddress: plain(i.venueAddress, 300) || null, venueCommune: plain(i.venueCommune, 120) || null,
    capacity: Number.isInteger(cap) ? cap : null,
    accessibilityFeatures: [...new Set((Array.isArray(i.accessibilityFeatures) ? i.accessibilityFeatures : []).filter((f) => ACCESSIBILITY_FEATURES.includes(f)))],
    accessibilityNote: plain(i.accessibilityNote, 1000) || null,
  };
}

/**
 * R12: the sources of an item, as the editor typed them (at most MAX_SOURCES, plain text, dates as YYYY-MM-DD) — checked by approvalProblems, never trusted.
 * @param {unknown} list @returns {Array<{ url: string, title: string, sourceDate: string | null, verifiedAt: string | null }>}
 */
export function normaliseSources(list) {
  const day = (v) => (DAY.test(String(v ?? '')) ? String(v) : null);
  return (Array.isArray(list) ? list : []).filter((x) => x && typeof x === 'object').slice(0, MAX_SOURCES)
    .map((x) => ({ url: plain(x.url, 500), title: plain(x.title, 200), sourceDate: day(x.sourceDate), verifiedAt: day(x.verifiedAt) }))
    .filter((x) => x.url || x.title);
}

/** R12: what is wrong with the sources (D-5: an official https address, a title, the date of the source, the date it was checked — recently) */
function sourceProblems(sources, kind, now) {
  const p = [];
  if (kind === 'LESSON' && !sources.length) p.push('SOURCE_REQUIRED');
  const today = now.toISOString().slice(0, 10);
  const fresh = new Date(now.getTime() - SOURCE_FRESH_DAYS * 864e5).toISOString().slice(0, 10);
  for (const x of sources) {
    if (!/^https:\/\//.test(x.url) || !isAllowedSource(x.url)) p.push('SOURCE_NOT_OFFICIAL');
    if (x.title.length < 3) p.push('SOURCE_TITLE_REQUIRED');
    if (!x.sourceDate || x.sourceDate > today) p.push('SOURCE_DATE_REQUIRED');
    if (!x.verifiedAt || x.verifiedAt > today || (x.sourceDate && x.verifiedAt < x.sourceDate)) p.push('SOURCE_VERIFICATION_DATE_REQUIRED');
    else if (x.verifiedAt < fresh) p.push('SOURCE_VERIFICATION_STALE');
  }
  return [...new Set(p)];
}

/**
 * What is missing before an approval (empty = can be published). @param {ReturnType<typeof normaliseDraft>} d @param {string} kind @param {Date} [now]
 * @returns {string[]}
 */
export function approvalProblems(d, kind, now = new Date()) {
  const p = [];
  if (d.title.length < 5) p.push('TITLE_TOO_SHORT');
  if (d.summary.length < 20) p.push('SUMMARY_TOO_SHORT');
  if (d.body.length < (kind === 'LESSON' ? 200 : 20)) p.push('BODY_TOO_SHORT');
  const texts = [d.title, d.summary, d.body, d.accessibilityNote || '', ...Object.values(d.translations).flatMap((x) => [x.title, x.summary, x.body])];
  if (texts.some((t) => t && claimsEntitlement(t))) p.push('ENTITLEMENT_WORDING');
  for (const [lang, x] of Object.entries(d.translations)) {
    if (x.title.length < 5 || x.summary.length < 20 || (kind === 'LESSON' && x.body.length < 200)) p.push(`TRANSLATION_INCOMPLETE_${lang.toUpperCase()}`);
  }
  p.push(...sourceProblems(d.sources || [], kind, now));
  if (kind === 'EVENT') {
    if (!d.startsAt) p.push('START_REQUIRED'); else if (d.startsAt <= now) p.push('START_IN_THE_PAST');
    if (!d.endsAt || (d.startsAt && d.endsAt <= d.startsAt)) p.push('END_AFTER_START_REQUIRED');
    if (d.registrationClosesAt && d.startsAt && d.registrationClosesAt > d.startsAt) p.push('REGISTRATION_CLOSES_AFTER_START');
    if (!Number.isInteger(d.capacity) || d.capacity < 1 || d.capacity > MAX_CAPACITY) p.push('CAPACITY_REQUIRED');
    if (!d.venueName || d.venueName.length < 3) p.push('VENUE_REQUIRED');
    if (!d.venueAddress || d.venueAddress.length < 5) p.push('VENUE_ADDRESS_REQUIRED');
    if (!d.venueCommune) p.push('VENUE_COMMUNE_REQUIRED');
    if (!d.organizerName || d.organizerName.length < 2) p.push('ORGANIZER_REQUIRED');
    // the accessibility information is part of the event: a list of what is offered and / or a note (« lieu non accessible en fauteuil » counts)
    if (!d.accessibilityFeatures.length && !(d.accessibilityNote && d.accessibilityNote.length >= 10)) p.push('ACCESSIBILITY_INFORMATION_REQUIRED');
  }
  return p;
}

const draftOfRow = (row) => normaliseDraft({ ...row, translations: row.translations || {} }, row.kind);

/** R12: the 0068 fields of some items (audience, sources, attendance) — {} per item without 0068 @param {any} q @param {string[]} ids @param {boolean} v2 */
async function v2Fields(q, ids, v2) {
  const out = new Map();
  if (!v2 || !ids.length) return out;
  const rows = rowsOf(await q.execute(sql`SELECT id, audience, sources, attendance FROM "AcademyItem" WHERE id IN (${sql.join(ids.map((x) => sql`${String(x)}`), sql`, `)})`));
  for (const r of rows) out.set(r.id, { audience: r.audience, sources: Array.isArray(r.sources) ? r.sources : [], attendance: r.attendance || null });
  return out;
}
/** R12: a structure's draft that it never submitted (an on-site-only session stays one): not part of the ADA editorial console @param {any} row */
export const isStructureDraft = (row) => row?.status === STATES.draft && String(row?.createdBy || '').startsWith(STRUCTURE_AUTHOR_PREFIX);

/** R12: attendance as COUNTS (registered who came, registered who did not, came without registering) — never a person @param {any} input @param {number} registered */
export function normaliseEventAttendance(input, registered) {
  const i = input && typeof input === 'object' ? input : {};
  if (['name', 'names', 'participants', 'emails', 'persons', 'people', 'citizenUserIds'].some((k) => k in i)) return { ok: false, code: 'COUNTS_ONLY' };
  const n = (v) => { const x = Number(v ?? 0); return Number.isInteger(x) && x >= 0 && x <= MAX_ATTENDANCE ? x : null; };
  const v = { registeredAttended: n(i.registeredAttended), noShow: n(i.noShow), walkIn: n(i.walkIn) };
  if (Object.values(v).some((x) => x === null)) return { ok: false, code: 'INVALID_COUNT' };
  if (v.registeredAttended + v.noShow > registered) return { ok: false, code: 'MORE_THAN_REGISTERED' };
  return { ok: true, value: v };
}

/* -------------------------------------------------------------------------------------------------------------------------- the editorial */

/**
 * The editorial workflow. `scope: 'ada'` = the ADA administrators' console (admin/events): a structure's unsubmitted draft (collective-actions.js, an
 * on-site-only session included) does not exist there — not listed, 404 on every step. The structures' own service (collective-actions.js) uses no scope.
 * @param {{ db?: any, now?: () => Date, env?: Record<string, string | undefined>, scope?: 'ada' | null }} [deps]
 */
export function academyEditorial({ db = defaultDb, now = () => new Date(), env = process.env, scope = null } = {}) {
  const audit = (action, actor, id, details = {}) => db.insert(AuditLog).values({ action, actor, actor_id: actor, entity: 'AcademyItem', entity_id: id, details }).catch(() => {});
  const hidden = (row) => scope === 'ada' && isStructureDraft(row);
  const getRow = async (id) => {
    const row = (await db.select().from(AcademyItem).where(eq(AcademyItem.id, String(id))).limit(1))[0] || null;
    if (!row || hidden(row)) return null;
    const v2 = await academyV2Available(db);
    return { ...row, ...(v2 ? (await v2Fields(db, [row.id], true)).get(row.id) : {}) };
  };
  const mustGet = async (id) => { const row = await getRow(id); if (!row) throw err('NOT_FOUND', 404); return row; };
  /** the 0068 fields of a draft, written in the same transaction as the rest (nothing without 0068) */
  const writeV2 = async (q, id, d) => {
    if (!(await academyV2Available(db))) return;
    await q.execute(sql`UPDATE "AcademyItem" SET audience = ${d.audience}, sources = ${JSON.stringify(d.sources)}::jsonb WHERE id = ${id}`);
  };

  return {
    async list(status) {
      await requireSchema(db);
      const conds = [];
      if (status) conds.push(eq(AcademyItem.status, status));
      // R12 (cross-cutting note of the R11 ADR § 4): a structure's unsubmitted draft is the structure's own, not an ADA editorial item
      if (scope === 'ada') conds.push(sql`NOT (${AcademyItem.status} = 'draft' AND ${AcademyItem.createdBy} LIKE ${`${STRUCTURE_AUTHOR_PREFIX}%`})`);
      const rows = await db.select({ id: AcademyItem.id, kind: AcademyItem.kind, status: AcademyItem.status, slug: AcademyItem.slug, title: AcademyItem.title,
        startsAt: AcademyItem.startsAt, capacity: AcademyItem.capacity, updatedAt: AcademyItem.updatedAt, createdBy: AcademyItem.createdBy }).from(AcademyItem)
        .where(conds.length ? and(...conds) : undefined).orderBy(desc(AcademyItem.updatedAt)).limit(200);
      const counts = await registrationCounts(db, rows.filter((r) => r.kind === 'EVENT').map((r) => r.id), now());
      return rows.map(({ createdBy, ...r }) => ({ ...r, byStructure: String(createdBy || '').startsWith(STRUCTURE_AUTHOR_PREFIX),
        ...(r.kind === 'EVENT' ? { attendance: attendanceOf(r.capacity, counts.get(r.id)) } : {}) }));
    },
    /** one item with everything the editor needs, the problems before approval and the organizer's counts (never a person) */
    async get(id) {
      await requireSchema(db);
      const row = await getRow(id); if (!row) return null;
      const out = { ...row, v2: await academyV2Available(db), byStructure: String(row.createdBy || '').startsWith(STRUCTURE_AUTHOR_PREFIX), problems: approvalProblems(draftOfRow(row), row.kind, now()) };
      if (row.kind === 'EVENT') out.attendance = attendanceOf(row.capacity, (await registrationCounts(db, [row.id], now())).get(row.id));
      if (row.kind === 'EVENT') out.recordedAttendance = row.attendance || null;
      return out;
    },
    /** create (kind required) or update a draft; editing an item in review sends it back to draft */
    async save(actor, input, id = null) {
      await requireSchema(db);
      const at = now();
      if (id) {
        const row = await mustGet(id);
        if (![STATES.draft, STATES.review].includes(row.status)) throw err('PUBLISHED_ITEM_NOT_EDITABLE', 409);
        const d = normaliseDraft(input, row.kind);
        if (d.title.length < 3) throw err('TITLE_REQUIRED');
        const { audience, sources, ...cols } = d;
        await db.transaction(async (tx) => {
          // AUD-112: the state check is part of the UPDATE (an item approved meanwhile is never rewritten)
          const saved = await tx.update(AcademyItem).set({ ...cols, status: STATES.draft, updatedBy: actor, updatedAt: at })
            .where(and(eq(AcademyItem.id, row.id), inArray(AcademyItem.status, [STATES.draft, STATES.review]))).returning({ id: AcademyItem.id });
          if (!saved.length) throw err('PUBLISHED_ITEM_NOT_EDITABLE', 409);
          await writeV2(tx, row.id, { audience, sources });
        });
        await audit('ACADEMY_SAVE', actor, row.id, { kind: row.kind });
        return { id: row.id, status: STATES.draft, problems: approvalProblems(d, row.kind, at) };
      }
      const kind = KINDS.includes(input?.kind) ? input.kind : null;
      if (!kind) throw err('KIND_REQUIRED');
      const d = normaliseDraft(input, kind);
      if (d.title.length < 3) throw err('TITLE_REQUIRED');
      const { audience, sources, ...cols } = d;
      const newId = crypto.randomUUID();
      await db.transaction(async (tx) => {
        await tx.insert(AcademyItem).values({ id: newId, kind, status: STATES.draft, ...cols, createdBy: actor, updatedBy: actor, createdAt: at, updatedAt: at });
        await writeV2(tx, newId, { audience, sources });
      });
      await audit('ACADEMY_CREATE', actor, newId, { kind });
      return { id: newId, status: STATES.draft, problems: approvalProblems(d, kind, at) };
    },
    async submit(actor, id) {
      await requireSchema(db);
      const row = await mustGet(id);
      if (row.status !== STATES.draft) throw err('NOT_A_DRAFT', 409);
      await db.update(AcademyItem).set({ status: STATES.review, submittedBy: actor, updatedBy: actor, updatedAt: now() }).where(eq(AcademyItem.id, row.id));
      await audit('ACADEMY_SUBMIT', actor, row.id); return { id: row.id, status: STATES.review };
    },
    async reject(actor, id, note) {
      await requireSchema(db);
      const row = await mustGet(id);
      if (row.status !== STATES.review) throw err('NOT_IN_REVIEW', 409);
      await db.update(AcademyItem).set({ status: STATES.draft, reviewNote: plain(note, 500) || 'Renvoyé en rédaction', updatedBy: actor, updatedAt: now() }).where(eq(AcademyItem.id, row.id));
      await audit('ACADEMY_REJECT', actor, row.id); return { id: row.id, status: STATES.draft };
    },
    /** AUD-112: `expectedUpdatedAt` = the version the approver reviewed; the publication is refused when the item changed since (or meanwhile) */
    async approve(actor, id, expectedUpdatedAt = undefined) {
      await requireSchema(db);
      const row = await mustGet(id);
      if (row.status !== STATES.review) throw err('NOT_IN_REVIEW', 409);
      if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== null && new Date(expectedUpdatedAt instanceof Date ? expectedUpdatedAt.getTime() : String(expectedUpdatedAt)).getTime() !== new Date(row.updatedAt).getTime()) throw err('CHANGED_SINCE_REVIEW', 409);
      const at = now();
      const problems = approvalProblems(draftOfRow(row), row.kind, at);
      if (env.ACADEMY_EDITORIAL_FOUR_EYES === 'on' && (row.createdBy === actor || row.submittedBy === actor)) problems.push('FOUR_EYES_APPROVER_IS_AUTHOR');
      if (problems.length) throw err('APPROVAL_REFUSED', 422, { problems });
      let slug = `${slugify(row.title) || (row.kind === 'EVENT' ? 'evenement' : 'academie')}-${String(row.id).slice(0, 6)}`;
      const clash = await db.select({ id: AcademyItem.id }).from(AcademyItem).where(eq(AcademyItem.slug, slug)).limit(1);
      if (clash[0] && clash[0].id !== row.id) slug = `${slug}-${crypto.randomBytes(2).toString('hex')}`;
      const published = await db.update(AcademyItem).set({ status: STATES.published, slug: row.slug || slug, approvedBy: actor, approvedAt: at, publishedAt: at, updatedBy: actor, updatedAt: at })
        .where(and(eq(AcademyItem.id, row.id), eq(AcademyItem.status, STATES.review), eq(AcademyItem.updatedAt, row.updatedAt))).returning({ id: AcademyItem.id });
      if (!published.length) throw err('CHANGED_SINCE_REVIEW', 409);
      await audit('ACADEMY_APPROVE', actor, row.id, { kind: row.kind });
      return { id: row.id, status: STATES.published, slug: row.slug || slug };
    },
    /** a published EVENT is cancelled: it stays listed as cancelled, registration stops, the registered persons see EVENT_CANCELLED in their centre */
    async cancel(actor, id, note) {
      await requireSchema(db);
      const row = await mustGet(id);
      if (row.kind !== 'EVENT' || row.status !== STATES.published) throw err('NOT_A_PUBLISHED_EVENT', 409);
      const n = plain(note, 500); if (n.length < 10) throw err('CANCELLATION_NOTE_REQUIRED');
      const at = now();
      await db.update(AcademyItem).set({ status: STATES.cancelled, statusNote: n, cancelledAt: at, updatedBy: actor, updatedAt: at }).where(eq(AcademyItem.id, row.id));
      await audit('ACADEMY_CANCEL', actor, row.id); return { id: row.id, status: STATES.cancelled };
    },
    /** a published LESSON is withdrawn: its address answers 410 (never silently deleted) */
    async withdraw(actor, id, note) {
      await requireSchema(db);
      const row = await mustGet(id);
      if (row.kind !== 'LESSON' || row.status !== STATES.published) throw err('NOT_A_PUBLISHED_LESSON', 409);
      const n = plain(note, 500); if (n.length < 10) throw err('WITHDRAWAL_NOTE_REQUIRED');
      await db.update(AcademyItem).set({ status: STATES.withdrawn, statusNote: n, updatedBy: actor, updatedAt: now() }).where(eq(AcademyItem.id, row.id));
      await audit('ACADEMY_WITHDRAW', actor, row.id); return { id: row.id, status: STATES.withdrawn };
    },
    /**
     * R12: the attendance COUNTS of a published ADA event that has started (a correction replaces them and is journaled as such). A structure's
     * collective action records its own (409 STRUCTURE_RECORDS_ATTENDANCE). Needs 0068.
     */
    async attendance(actor, id, input) {
      await requireSchema(db);
      if (!(await academyV2Available(db))) throw err('ATTENDANCE_NOT_AVAILABLE', 503);
      const row = await mustGet(id);
      if (row.kind !== 'EVENT' || row.status !== STATES.published) throw err('NOT_A_PUBLISHED_EVENT', 409);
      if (String(row.createdBy || '').startsWith(STRUCTURE_AUTHOR_PREFIX)) throw err('STRUCTURE_RECORDS_ATTENDANCE', 409);
      const at = now();
      if (new Date(row.startsAt) > at) throw err('EVENT_NOT_STARTED', 409);
      const registered = (await registrationCounts(db, [row.id], at)).get(row.id)?.registered || 0;
      const v = normaliseEventAttendance(input, registered);
      if (!v.ok) throw err(v.code, 400);
      const value = { ...v.value, recordedAt: at.toISOString() };
      await db.execute(sql`UPDATE "AcademyItem" SET attendance = ${JSON.stringify(value)}::jsonb WHERE id = ${row.id} AND kind = 'EVENT' AND status = 'published'`);
      await audit('ACADEMY_ATTENDANCE_RECORDED', actor, row.id, { correction: Boolean(row.attendance) });
      return { id: row.id, attendance: value };
    },
  };
}

/**
 * Places of some events, per event: registered, offered (a held place, offer not expired), waiting, and the count per accessibility need of the
 * registered persons — numbers only. @param {any} db @param {string[]} ids @param {Date} [now]
 * @returns {Promise<Map<string, { registered: number, offered: number, waitlisted: number, needs: Record<string, number> }>>}
 */
export async function registrationCounts(db, ids, now = new Date()) {
  const out = new Map();
  if (!ids.length) return out;
  const blank = () => ({ registered: 0, offered: 0, waitlisted: 0, needs: {} });
  if (!(await academyV2Available(db))) {
    const rows = await db.select({ itemId: EventRegistration.itemId, need: EventRegistration.accessibilityNeed, n: sql`count(*)::int` }).from(EventRegistration)
      .where(and(inArray(EventRegistration.itemId, ids), eq(EventRegistration.status, 'REGISTERED'))).groupBy(EventRegistration.itemId, EventRegistration.accessibilityNeed);
    for (const r of rows) {
      const c = out.get(r.itemId) || blank();
      c.registered += Number(r.n);
      if (r.need) c.needs[r.need] = (c.needs[r.need] || 0) + Number(r.n);
      out.set(r.itemId, c);
    }
    return out;
  }
  const rows = rowsOf(await db.execute(sql`SELECT "itemId", status, "accessibilityNeed" AS need, count(*)::int AS n FROM "EventRegistration"
    WHERE "itemId" IN (${sql.join(ids.map((x) => sql`${String(x)}`), sql`, `)}) AND (status IN ('REGISTERED', 'WAITLISTED') OR (status = 'OFFERED' AND "offerExpiresAt" > ${now}))
    GROUP BY "itemId", status, "accessibilityNeed"`));
  for (const r of rows) {
    const c = out.get(r.itemId) || blank();
    const n = Number(r.n);
    if (r.status === 'REGISTERED') { c.registered += n; if (r.need) c.needs[r.need] = (c.needs[r.need] || 0) + n; }
    else if (r.status === 'OFFERED') c.offered += n;
    else c.waitlisted += n;
    out.set(r.itemId, c);
  }
  return out;
}
/** the organizer's view of an event: numbers only @param {number | null} capacity @param {{ registered: number, offered?: number, waitlisted?: number, needs: Record<string, number> } | undefined} c */
function attendanceOf(capacity, c) {
  const registered = c?.registered || 0; const offered = c?.offered || 0;
  return { capacity, registered, offered, waitlisted: c?.waitlisted || 0, remaining: Math.max(0, (capacity || 0) - registered - offered), needs: c?.needs || {} };
}

/* ------------------------------------------------------------------------------------------------------------------------------- public */

/** the public form of a source (D-5: the address, its title, the date of the source and the date ADA checked it) */
const publicSources = (list) => (Array.isArray(list) ? list : []).map((x) => ({ url: x.url, title: x.title, sourceDate: x.sourceDate, verifiedAt: x.verifiedAt }));

/** the public fields of a published item (no editor, no reviewer, no note) @param {any} r @param {{ registered: number, offered?: number } | undefined} [c] @param {any} [v2] */
function publicItem(r, c, v2) {
  const base = { slug: r.slug, kind: r.kind, status: r.status, title: r.title, summary: r.summary, translations: r.translations || {}, publishedAt: r.publishedAt,
    audience: v2?.audience || 'ALL', sources: publicSources(v2?.sources) };
  if (r.kind !== 'EVENT') return base;
  return { ...base, organizerName: r.organizerName, startsAt: r.startsAt, endsAt: r.endsAt, registrationClosesAt: r.registrationClosesAt,
    venueName: r.venueName, venueAddress: r.venueAddress, venueCommune: r.venueCommune, capacity: r.capacity,
    remaining: r.status === STATES.published ? Math.max(0, r.capacity - (c?.registered || 0) - (c?.offered || 0)) : 0,
    accessibilityFeatures: r.accessibilityFeatures || [], accessibilityNote: r.accessibilityNote };
}

/** registration is possible now (published, not started, not closed) @param {any} r @param {Date} now */
export function registrationOpen(r, now = new Date()) {
  if (!r || r.kind !== 'EVENT' || r.status !== STATES.published || !r.startsAt) return false;
  const closes = r.registrationClosesAt ? new Date(r.registrationClosesAt) : new Date(r.startsAt);
  return now < closes && now < new Date(r.startsAt);
}
/** when the registration of an event closes @param {any} r */
const closesAt = (r) => new Date(r.registrationClosesAt || r.startsAt);

/**
 * R12: the public filters, checked (anything unknown is dropped, never an error): commune (exact, any case), an accessibility feature of the closed list,
 * a day range (YYYY-MM-DD, Europe/Paris), « places left only », and — for pages — the audience (CITIZEN or PRO also lists the pages for everyone).
 * @param {Record<string, unknown>} [q]
 */
export function publicFilters(q = {}) {
  const f = {};
  const commune = plain(q.commune, 120); if (commune) f.commune = commune;
  if (ACCESSIBILITY_FEATURES.includes(/** @type {string} */ (q.feature))) f.feature = q.feature;
  if (DAY.test(String(q.from ?? ''))) f.from = String(q.from);
  if (DAY.test(String(q.to ?? ''))) f.to = String(q.to);
  if (f.from && f.to && f.from > f.to) delete f.to;
  if (q.available === '1' || q.available === true) f.available = true;
  if (['CITIZEN', 'PRO'].includes(/** @type {string} */ (q.audience))) f.audience = q.audience;
  return f;
}
const parisDay = (col) => sql`((${col} AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Paris')::date`;

/**
 * The public list: published lessons; published or cancelled events that have not ended yet, soonest first. Empty on a database without 0053.
 * R12: filtered by publicFilters (the audience filter needs 0068; without it every page is « for everyone »).
 * @param {'LESSON' | 'EVENT'} kind @param {{ db?: any, now?: Date, filters?: ReturnType<typeof publicFilters> }} [o]
 */
export async function publicList(kind, { db = defaultDb, now = new Date(), filters = {} } = {}) {
  if (!KINDS.includes(kind) || !(await academySchemaAvailable(db))) return [];
  const v2 = await academyV2Available(db);
  if (kind === 'LESSON') {
    const conds = [eq(AcademyItem.kind, 'LESSON'), eq(AcademyItem.status, STATES.published)];
    if (filters.audience && v2) conds.push(sql`"AcademyItem".audience IN (${filters.audience}, 'ALL')`);
    const rows = await db.select().from(AcademyItem).where(and(...conds)).orderBy(desc(AcademyItem.publishedAt)).limit(LIST_LIMIT);
    const extra = await v2Fields(db, rows.map((r) => r.id), v2);
    return rows.map((r) => publicItem(r, undefined, extra.get(r.id)));
  }
  const conds = [eq(AcademyItem.kind, 'EVENT'), inArray(AcademyItem.status, [STATES.published, STATES.cancelled]), sql`${AcademyItem.endsAt} > ${now}`];
  if (filters.commune) conds.push(sql`lower(${AcademyItem.venueCommune}) = lower(${filters.commune})`);
  if (filters.feature) conds.push(sql`${filters.feature} = ANY(${AcademyItem.accessibilityFeatures})`);
  if (filters.from) conds.push(sql`${parisDay(AcademyItem.startsAt)} >= ${filters.from}::date`);
  if (filters.to) conds.push(sql`${parisDay(AcademyItem.startsAt)} <= ${filters.to}::date`);
  const rows = await db.select().from(AcademyItem).where(and(...conds)).orderBy(asc(AcademyItem.startsAt)).limit(LIST_LIMIT);
  const counts = await registrationCounts(db, rows.map((r) => r.id), now);
  const extra = await v2Fields(db, rows.map((r) => r.id), v2);
  const items = rows.map((r) => {
    const item = publicItem(r, counts.get(r.id), extra.get(r.id));
    const open = registrationOpen(r, now);
    return { ...item, registrationOpen: open, waitlistOpen: v2 && open && item.remaining === 0 };
  });
  return filters.available ? items.filter((i) => i.registrationOpen && i.remaining > 0) : items;
}

/** R12: the communes of the events listed now (for the commune filter): names only, sorted @param {{ db?: any, now?: Date }} [o] */
export async function publicCommunes({ db = defaultDb, now = new Date() } = {}) {
  if (!(await academySchemaAvailable(db))) return [];
  const rows = rowsOf(await db.execute(sql`SELECT DISTINCT "venueCommune" AS c FROM "AcademyItem" WHERE kind = 'EVENT' AND status IN ('published', 'cancelled')
    AND "endsAt" > ${now} AND "venueCommune" IS NOT NULL ORDER BY 1 LIMIT 100`));
  return rows.map((r) => r.c).filter(Boolean);
}

/** one public item by its address: { item } | { gone: true } (withdrawn) | null @param {string} slug @param {{ db?: any, now?: Date }} [o] */
export async function publicDetail(slug, { db = defaultDb, now = new Date() } = {}) {
  // nosemgrep: regex_dos -- constant linear-time regex (no nested unbounded quantifier) on bounded or trusted input
  if (!/^[a-z0-9-]{3,90}$/.test(String(slug || '')) || !(await academySchemaAvailable(db))) return null;
  const [r] = await db.select().from(AcademyItem).where(eq(AcademyItem.slug, String(slug))).limit(1);
  if (!r || [STATES.draft, STATES.review].includes(r.status)) return null;
  if (r.status === STATES.withdrawn) return { gone: true };
  const v2 = await academyV2Available(db);
  const c = r.kind === 'EVENT' ? (await registrationCounts(db, [r.id], now)).get(r.id) : undefined;
  const item = publicItem(r, c, (await v2Fields(db, [r.id], v2)).get(r.id));
  const open = r.kind === 'EVENT' ? registrationOpen(r, now) : false;
  return { item: { ...item, ...(r.kind === 'EVENT' ? { registrationOpen: open, waitlistOpen: v2 && open && item.remaining === 0, ended: new Date(r.endsAt) <= now } : {}), body: r.body,
    translations: r.translations || {} } };
}

/* ------------------------------------------------------------------------------------------------------------------------------ citizen */

/** the separate, never pre-ticked agreement that goes with an accessibility need: only the boolean true counts @param {unknown} v */
export const needConsentGiven = (v) => v === true;

/** @param {unknown} v @returns {{ ok: true, value: string | null } | { ok: false }} */
function needOf(v) {
  if (v === null || v === undefined || v === '') return { ok: true, value: null };
  return ACCESSIBILITY_NEEDS.includes(/** @type {string} */ (v)) ? { ok: true, value: /** @type {string} */ (v) } : { ok: false };
}

const refusal = (status, code, message) => ({ ok: false, status, code, message });
/** G14 (owner decision 22/11/2026, formulaire G14 question 3): the proof of the explicit consent (art. 7(1), art. 9(2)(a) RGPD) for an accessibility need —
 * one append-only ConsentLog row per decision (true when a need is given or changed, false when it is removed or the registration cancelled) */
export const NEED_CONSENT_PURPOSE = 'EVENT_ACCESSIBILITY_NEED';
export const NEED_CONSENT_VERSION = 'x04-need-2026-11-22';
/** @param {any} q @param {string} userId @param {string} registrationId @param {boolean} decision @param {Date} at */
async function needConsentRow(q, userId, registrationId, decision, at) {
  await q.insert(ConsentLog).values({ subject_type: 'CITIZEN_USER', subject_id: String(userId), purpose: NEED_CONSENT_PURPOSE, decision: decision === true,
    policy_version: NEED_CONSENT_VERSION, policy_hash: `${NEED_CONSENT_VERSION}:${NEED_CONSENT_PURPOSE}:${registrationId}`, collection_channel: 'account',
    guardian_involved: false, proof_level: decision === true ? 'EXPLICIT_CHECKBOX' : 'AUTHENTICATED_SESSION', created_at: at, ...(decision === true ? {} : { withdrawn_at: at }) });
}
const NEED_CONSENT_REFUSAL = refusal(400, 'NEED_CONSENT_REQUIRED', 'Pour transmettre votre besoin d’accessibilité à l’organisateur, cochez la case d’accord, ou choisissez « aucun » : l’inscription est possible sans besoin indiqué.');

/**
 * R12 (0068): the waiting list of ONE event, under its row lock (the caller holds it): offers past their deadline expire (the place comes back, the need
 * of the offer is erased and its withdrawal recorded), then every free place is offered to the oldest waiting persons, for OFFER_HOURS but never after
 * the registration closes. Nothing is offered once registration is closed (cancelled, started, past its closing date).
 * @param {any} tx @param {any} item the locked event row @param {Date} at @returns {Promise<{ expired: number, offered: number }>}
 */
export async function settleWaitlist(tx, item, at) {
  const expired = rowsOf(await tx.execute(sql`SELECT id, "citizenUserId" AS uid, "accessibilityNeed" AS need FROM "EventRegistration"
    WHERE "itemId" = ${item.id} AND status = 'OFFERED' AND "offerExpiresAt" <= ${at}`));
  if (expired.length) {
    await tx.execute(sql`UPDATE "EventRegistration" SET status = 'EXPIRED', "offerExpiresAt" = NULL, "accessibilityNeed" = NULL, "accessibilityNeedAt" = NULL, "updatedAt" = ${at}
      WHERE "itemId" = ${item.id} AND status = 'OFFERED' AND "offerExpiresAt" <= ${at}`);
    for (const r of expired) if (r.need) await needConsentRow(tx, r.uid, r.id, false, at);
  }
  if (!registrationOpen(item, at)) return { expired: expired.length, offered: 0 };
  const [{ held }] = rowsOf(await tx.execute(sql`SELECT count(*)::int AS held FROM "EventRegistration" WHERE "itemId" = ${item.id}
    AND (status = 'REGISTERED' OR (status = 'OFFERED' AND "offerExpiresAt" > ${at}))`));
  const free = Math.max(0, Number(item.capacity) - Number(held));
  if (!free) return { expired: expired.length, offered: 0 };
  const until = new Date(Math.min(at.getTime() + OFFER_HOURS * 3600e3, closesAt(item).getTime()));
  const next = rowsOf(await tx.execute(sql`SELECT id FROM "EventRegistration" WHERE "itemId" = ${item.id} AND status = 'WAITLISTED' ORDER BY "waitlistedAt", id LIMIT ${free}`));
  if (next.length) {
    await tx.execute(sql`UPDATE "EventRegistration" SET status = 'OFFERED', "offerExpiresAt" = ${until}, "updatedAt" = ${at}
      WHERE id IN (${sql.join(next.map((r) => sql`${r.id}`), sql`, `)}) AND status = 'WAITLISTED'`);
  }
  return { expired: expired.length, offered: next.length };
}

/**
 * R12 (0068) — the organiser's view of ONE event's waiting list, in order (joining time, then id), WITHOUT any person: no identifier, no account, no
 * accessibility need (the organiser counts only REGISTERED needs). Each entry: its rank, its state (WAITING; OFFERED with the offer's deadline; LAPSED =
 * an offer past its deadline not yet settled), when it joined. At most 500 entries.
 * @param {any} q @param {string} itemId @param {Date} at
 * @returns {Promise<Array<{ rank: number, state: 'WAITING' | 'OFFERED' | 'LAPSED', joinedAt: string | null, offerExpiresAt: string | null }>>}
 */
export async function waitlistEntries(q, itemId, at) {
  const rows = rowsOf(await q.execute(sql`SELECT status, "waitlistedAt" AS joined, "offerExpiresAt" AS expires FROM "EventRegistration"
    WHERE "itemId" = ${String(itemId)} AND status IN ('WAITLISTED', 'OFFERED') ORDER BY "waitlistedAt", id LIMIT 500`));
  return rows.map((r, i) => {
    const expires = utcDate(r.expires); const joined = utcDate(r.joined);
    const state = r.status === 'WAITLISTED' ? 'WAITING' : expires && expires > at ? 'OFFERED' : 'LAPSED';
    return { rank: i + 1, state, joinedAt: joined ? joined.toISOString() : null, offerExpiresAt: state === 'WAITING' || !expires ? null : expires.toISOString() };
  });
}

/**
 * R12 (0068) — settle ONE event's waiting list now, under its row lock (what every change of the event does lazily): offers past their deadline expire
 * (need erased, withdrawal recorded) and every free place is offered, in order, to the oldest waiting persons (OFFER_HOURS, never after the registration
 * closes). Used by the organiser (« propose the freed places now »). null when the event does not exist.
 * @param {any} db @param {string} itemId @param {Date} at @returns {Promise<{ expired: number, offered: number } | null>}
 */
export async function settleEventWaitlist(db, itemId, at) {
  return db.transaction(async (/** @type {any} */ tx) => {
    const [locked] = rowsOf(await tx.execute(sql`SELECT id FROM "AcademyItem" WHERE id = ${String(itemId || '')} FOR UPDATE`));
    if (!locked) return null;
    const [item] = await tx.select().from(AcademyItem).where(eq(AcademyItem.id, locked.id)).limit(1);
    return item ? settleWaitlist(tx, item, at) : null;
  });
}

/**
 * The citizen side. `isAdult(userId)` = api/_utils/age-policy.js isAdultAccount (injected for tests).
 * @param {{ db?: any, now?: () => Date, isAdult?: (userId: string) => Promise<boolean> }} [deps]
 */
export function eventRegistrations({ db = defaultDb, now = () => new Date(), isAdult } = {}) {
  const adult = isAdult || (async (id) => (await import('../_utils/age-policy.js')).isAdultAccount(id, db));
  const itemOf = async (q, itemId) => (await q.select().from(AcademyItem).where(eq(AcademyItem.id, String(itemId || ''))).limit(1))[0] || null;
  const regOf = async (q, userId, itemId) => (await q.select().from(EventRegistration)
    .where(and(eq(EventRegistration.citizenUserId, userId), eq(EventRegistration.itemId, String(itemId || '')))).limit(1))[0] || null;
  /** the event row, locked (two requests for the same event are served one after the other) */
  const lockItem = async (tx, by) => {
    const [locked] = rowsOf(await tx.execute(by.slug
      ? sql`SELECT id FROM "AcademyItem" WHERE slug = ${String(by.slug)} FOR UPDATE`
      : sql`SELECT id FROM "AcademyItem" WHERE id = ${String(by.itemId || '')} FOR UPDATE`));
    return locked ? itemOf(tx, locked.id) : null;
  };
  const UNAVAILABLE = refusal(503, 'ACADEMY_NOT_AVAILABLE', 'Les inscriptions aux événements ne sont pas disponibles sur ce service.');

  return {
    /** the person's own registrations (also cancelled ones and cancelled events), with what they need to find the event again */
    async mine(userId) {
      if (!(await academySchemaAvailable(db))) return { ok: true, status: 200, available: false, registrations: [] };
      const v2 = await academyV2Available(db);
      const rows = await db.select({ itemId: EventRegistration.itemId, status: EventRegistration.status, accessibilityNeed: EventRegistration.accessibilityNeed,
        createdAt: EventRegistration.createdAt, cancelledAt: EventRegistration.cancelledAt, slug: AcademyItem.slug, title: AcademyItem.title, translations: AcademyItem.translations,
        eventStatus: AcademyItem.status, startsAt: AcademyItem.startsAt, endsAt: AcademyItem.endsAt, venueName: AcademyItem.venueName, venueCommune: AcademyItem.venueCommune,
        ...(v2 ? { offerExpiresAt: sql`"EventRegistration"."offerExpiresAt"`, waitlistedAt: sql`"EventRegistration"."waitlistedAt"` } : {}) })
        .from(EventRegistration).innerJoin(AcademyItem, eq(AcademyItem.id, EventRegistration.itemId)).where(eq(EventRegistration.citizenUserId, userId))
        .orderBy(asc(AcademyItem.startsAt)).limit(200);
      const at = now();
      // R12: the person's place in each waiting list she is on (1 = next to be offered a place) — a number only, never who is ahead
      /** @type {Map<string, number>} */ const positions = new Map();
      if (v2 && rows.some((r) => r.status === 'WAITLISTED')) {
        for (const p of rowsOf(await db.execute(sql`SELECT mine."itemId", 1 + (SELECT count(*)::int FROM "EventRegistration" o WHERE o."itemId" = mine."itemId" AND o.status = 'WAITLISTED'
            AND (o."waitlistedAt", o.id) < (mine."waitlistedAt", mine.id)) AS position FROM "EventRegistration" mine WHERE mine."citizenUserId" = ${userId} AND mine.status = 'WAITLISTED'`))) {
          positions.set(String(p.itemId), Number(p.position));
        }
      }
      return { ok: true, status: 200, available: true, waitlist: v2, registrations: rows.map(({ translations, offerExpiresAt, waitlistedAt, ...r }) => {
        const expires = utcDate(offerExpiresAt);
        // an offer past its deadline is shown as expired at once (the row itself expires lazily at the next change of the event)
        const status = r.status === 'OFFERED' && expires && expires <= at ? 'EXPIRED' : r.status;
        return { ...r, status, ...(status === 'OFFERED' ? { offerExpiresAt: expires.toISOString() } : {}), ...(status === 'WAITLISTED' && waitlistedAt ? { waitlistedAt: utcDate(waitlistedAt).toISOString() } : {}),
          ...(status === 'WAITLISTED' && positions.has(r.itemId) ? { position: positions.get(r.itemId) } : {}),
          titles: Object.fromEntries(Object.entries(translations || {}).map(([l, x]) => [l, x.title])) };
      }) };
    },
    /**
     * register (or register again after a cancellation) within the capacity; the event by its id or its public address. R12: when the event is full and
     * the person asked for it (`waitlist: true`, 0068), she joins its waiting list instead.
     * @param {string} userId @param {{ itemId?: string, slug?: string, accessibilityNeed?: unknown, accessibilityNeedConsent?: unknown, waitlist?: unknown }} body
     */
    async register(userId, body = {}) {
      if (!(await academySchemaAvailable(db))) return UNAVAILABLE;
      const need = needOf(body.accessibilityNeed);
      if (!need.ok) return refusal(400, 'UNKNOWN_ACCESSIBILITY_NEED', 'Besoin d’accessibilité inconnu : choisissez dans la liste proposée.');
      if (need.value && !needConsentGiven(body.accessibilityNeedConsent)) return NEED_CONSENT_REFUSAL;
      if (!(await adult(userId))) return refusal(403, 'ADULT_ACCOUNT_REQUIRED', 'L’inscription en ligne aux événements est réservée aux comptes de personnes de 18 ans ou plus (déclaration dans votre compte).');
      const v2 = await academyV2Available(db);
      const at = now();
      return db.transaction(async (tx) => {
        const item = await lockItem(tx, body.slug ? { slug: body.slug } : { itemId: body.itemId });
        if (!item || item.kind !== 'EVENT' || [STATES.draft, STATES.review, STATES.withdrawn].includes(item.status)) return refusal(404, 'EVENT_NOT_FOUND', 'Événement introuvable.');
        if (!registrationOpen(item, at)) return refusal(409, 'REGISTRATION_CLOSED', 'Les inscriptions à cet événement sont closes (événement annulé, commencé ou date limite passée).');
        if (v2) await settleWaitlist(tx, item, at);
        const existing = await regOf(tx, userId, item.id);
        if (existing?.status === 'REGISTERED') return refusal(409, 'ALREADY_REGISTERED', 'Vous êtes déjà inscrit ou inscrite à cet événement.');
        if (existing?.status === 'WAITLISTED') return refusal(409, 'ALREADY_WAITLISTED', 'Vous êtes déjà sur la liste d’attente de cet événement.');
        if (existing?.status === 'OFFERED') return refusal(409, 'OFFER_PENDING', 'Une place vous est proposée : acceptez-la depuis « Mes événements ».');
        const [{ n }] = rowsOf(await tx.execute(v2
          ? sql`SELECT count(*)::int AS n FROM "EventRegistration" WHERE "itemId" = ${item.id} AND (status = 'REGISTERED' OR (status = 'OFFERED' AND "offerExpiresAt" > ${at}))`
          : sql`SELECT count(*)::int AS n FROM "EventRegistration" WHERE "itemId" = ${item.id} AND status = 'REGISTERED'`));
        const regId = existing ? existing.id : crypto.randomUUID();
        if (Number(n) >= item.capacity) {
          if (!v2 || body.waitlist !== true) return { ...refusal(409, 'EVENT_FULL', 'Cet événement est complet.'), waitlistAvailable: v2 };
          // R12: the waiting list (opt-in); the need, if any, travels with its consent exactly as for a registration. The order is the order in which the
          // requests got the event lock: the joining time is made strictly later than the last one of this event (two requests never share a rank)
          const [{ last }] = rowsOf(await tx.execute(sql`SELECT max("waitlistedAt") AS last FROM "EventRegistration" WHERE "itemId" = ${item.id} AND status IN ('WAITLISTED', 'OFFERED')`));
          const lastAt = utcDate(last);
          const joinedAt = lastAt && lastAt >= at ? new Date(lastAt.getTime() + 1) : at;
          if (existing) {
            await tx.execute(sql`UPDATE "EventRegistration" SET status = 'WAITLISTED', "waitlistedAt" = ${joinedAt}, "offerExpiresAt" = NULL, "cancelledAt" = NULL,
              "accessibilityNeed" = ${need.value}, "accessibilityNeedAt" = ${need.value ? at : null}, "updatedAt" = ${at} WHERE id = ${existing.id}`);
          } else {
            await tx.execute(sql`INSERT INTO "EventRegistration" (id, "itemId", "citizenUserId", status, "waitlistedAt", "accessibilityNeed", "accessibilityNeedAt", "createdAt", "updatedAt")
              VALUES (${regId}, ${item.id}, ${userId}, 'WAITLISTED', ${joinedAt}, ${need.value}, ${need.value ? at : null}, ${at}, ${at})`);
          }
          if (need.value) await needConsentRow(tx, userId, regId, true, at);
          const [{ ahead }] = rowsOf(await tx.execute(sql`SELECT count(*)::int AS ahead FROM "EventRegistration" WHERE "itemId" = ${item.id} AND status = 'WAITLISTED' AND "waitlistedAt" < ${joinedAt}`));
          return { ok: true, status: existing ? 200 : 201, waitlisted: true, position: Number(ahead) + 1, itemId: item.id, accessibilityNeed: need.value };
        }
        const values = { status: 'REGISTERED', accessibilityNeed: need.value, accessibilityNeedAt: need.value ? at : null, cancelledAt: null, updatedAt: at };
        if (existing) {
          await tx.update(EventRegistration).set(values).where(eq(EventRegistration.id, existing.id));
          // a direct registration is not a waiting-list one (an earlier waiting-list provenance or offer is cleared)
          if (v2) await tx.execute(sql`UPDATE "EventRegistration" SET "waitlistedAt" = NULL, "offerExpiresAt" = NULL WHERE id = ${existing.id}`);
        } else await tx.insert(EventRegistration).values({ id: regId, itemId: item.id, citizenUserId: userId, createdAt: at, ...values });
        // G14 q3: the explicit consent to the need is proven in the same transaction (no proof, no need kept)
        if (need.value) await needConsentRow(tx, userId, regId, true, at);
        return { ok: true, status: existing ? 200 : 201, registered: true, itemId: item.id, accessibilityNeed: need.value };
      });
    },
    /**
     * cancel the person's registration (the accessibility need is erased with it). R12: also leaves the waiting list or declines an offered place; a
     * place freed this way is offered at once to the next waiting person.
     */
    async cancel(userId, itemId) {
      if (!(await academySchemaAvailable(db))) return UNAVAILABLE;
      const v2 = await academyV2Available(db);
      const live = v2 ? ['REGISTERED', 'WAITLISTED', 'OFFERED'] : ['REGISTERED'];
      const at = now();
      return db.transaction(async (tx) => {
        const item = await lockItem(tx, { itemId });
        const reg = item ? await regOf(tx, userId, item.id) : null;
        if (!reg || !live.includes(reg.status)) return refusal(404, 'REGISTRATION_NOT_FOUND', 'Aucune inscription en cours à cet événement.');
        // one statement: an OFFERED row loses its deadline together with its state (EventRegistration_waitlist_check of 0068)
        if (v2) {
          await tx.execute(sql`UPDATE "EventRegistration" SET status = 'CANCELLED', "accessibilityNeed" = NULL, "accessibilityNeedAt" = NULL, "offerExpiresAt" = NULL,
            "cancelledAt" = ${at}, "updatedAt" = ${at} WHERE id = ${reg.id} AND "citizenUserId" = ${userId}`);
        } else {
          await tx.update(EventRegistration).set({ status: 'CANCELLED', accessibilityNeed: null, accessibilityNeedAt: null, cancelledAt: at, updatedAt: at })
            .where(and(eq(EventRegistration.id, reg.id), eq(EventRegistration.citizenUserId, userId)));
        }
        if (reg.accessibilityNeed) await needConsentRow(tx, userId, reg.id, false, at);   // G14 q3: the need goes, its withdrawal is recorded
        if (v2) await settleWaitlist(tx, item, at);
        return { ok: true, status: 200, cancelled: true, previous: reg.status, itemId: reg.itemId };
      });
    },
    /** R12: accept an offered place before its deadline (0068) — the registration is then confirmed */
    async accept(userId, itemId) {
      if (!(await academySchemaAvailable(db))) return UNAVAILABLE;
      if (!(await academyV2Available(db))) return refusal(404, 'NO_OFFER', 'Aucune place ne vous est proposée pour cet événement.');
      const at = now();
      return db.transaction(async (tx) => {
        const item = await lockItem(tx, { itemId });
        if (!item) return refusal(404, 'NO_OFFER', 'Aucune place ne vous est proposée pour cet événement.');
        await settleWaitlist(tx, item, at);
        const reg = await regOf(tx, userId, item.id);
        if (reg?.status === 'EXPIRED') return refusal(409, 'OFFER_EXPIRED', 'Le délai pour accepter cette place est passé. Vous pouvez vous réinscrire sur la liste d’attente.');
        if (reg?.status !== 'OFFERED') return refusal(404, 'NO_OFFER', 'Aucune place ne vous est proposée pour cet événement.');
        if (!registrationOpen(item, at)) return refusal(409, 'REGISTRATION_CLOSED', 'Les inscriptions à cet événement sont closes (événement annulé, commencé ou date limite passée).');
        await tx.execute(sql`UPDATE "EventRegistration" SET status = 'REGISTERED', "offerExpiresAt" = NULL, "updatedAt" = ${at} WHERE id = ${reg.id} AND status = 'OFFERED'`);
        return { ok: true, status: 200, registered: true, itemId: item.id };
      });
    },
    /** change or remove the accessibility need of a current registration (a need again needs the agreement) — also while waiting or offered (0068) */
    async setNeed(userId, itemId, needValue, consent) {
      if (!(await academySchemaAvailable(db))) return UNAVAILABLE;
      const need = needOf(needValue);
      if (!need.ok) return refusal(400, 'UNKNOWN_ACCESSIBILITY_NEED', 'Besoin d’accessibilité inconnu : choisissez dans la liste proposée.');
      if (need.value && !needConsentGiven(consent)) return NEED_CONSENT_REFUSAL;
      const live = (await academyV2Available(db)) ? ['REGISTERED', 'WAITLISTED', 'OFFERED'] : ['REGISTERED'];
      const reg = await regOf(db, userId, itemId);
      if (!reg || !live.includes(reg.status)) return refusal(404, 'REGISTRATION_NOT_FOUND', 'Aucune inscription en cours à cet événement.');
      const at = now();
      await db.transaction(async (tx) => {
        await tx.update(EventRegistration).set({ accessibilityNeed: need.value, accessibilityNeedAt: need.value ? at : null, updatedAt: at })
          .where(and(eq(EventRegistration.id, reg.id), eq(EventRegistration.citizenUserId, userId), inArray(EventRegistration.status, live)));
        // G14 q3: a new or changed need = a new consent; a removed need = its withdrawal
        if (need.value && need.value !== reg.accessibilityNeed) await needConsentRow(tx, userId, reg.id, true, at);
        else if (!need.value && reg.accessibilityNeed) await needConsentRow(tx, userId, reg.id, false, at);
      });
      return { ok: true, status: 200, itemId: reg.itemId, accessibilityNeed: need.value };
    },
  };
}

/* ---------------------------------------------------------------------------------------------------------------- notification centre, DSR */

/**
 * The person's event notices for the notification centre (citizen-inbox.js): { ref, kind, at, link } — never a title, a place or a need.
 *   EVENT_REMINDER       a current registration to a published event that starts within REMINDER_WINDOW_HOURS (time = the window's start)
 *   EVENT_CANCELLED      a current registration (R12: or a place on the waiting list / offered) to an event the organizer cancelled, until its planned end
 *   EVENT_PLACE_OFFERED  R12: a place is offered to the person from the waiting list (time = the offer), until the offer's deadline
 * @param {string} userId @param {{ db?: any, now?: Date, limit?: number }} [o]
 */
export async function eventInboxItems(userId, { db = defaultDb, now = new Date(), limit = 50 } = {}) {
  if (!(await academySchemaAvailable(db))) return [];
  const v2 = await academyV2Available(db);
  const w = REMINDER_WINDOW_HOURS * 3600e3;
  const res = await db.execute(v2
    ? sql`SELECT r.id, r.status AS reg, r."updatedAt" AS updated, r."offerExpiresAt" AS expires, i.status, i."startsAt" AS starts, i."cancelledAt" AS cancelled
      FROM "EventRegistration" r JOIN "AcademyItem" i ON i.id = r."itemId"
      WHERE r."citizenUserId" = ${userId} AND i.kind = 'EVENT' AND (
        (r.status = 'REGISTERED' AND i.status = 'published' AND i."startsAt" > ${now} AND i."startsAt" <= ${new Date(now.getTime() + w)})
        OR (r.status IN ('REGISTERED', 'WAITLISTED', 'OFFERED') AND i.status = 'cancelled' AND i."endsAt" > ${now})
        OR (r.status = 'OFFERED' AND i.status = 'published' AND r."offerExpiresAt" > ${now})) LIMIT ${limit}`
    : sql`SELECT r.id, 'REGISTERED' AS reg, i.status, i."startsAt" AS starts, i."cancelledAt" AS cancelled FROM "EventRegistration" r JOIN "AcademyItem" i ON i.id = r."itemId"
      WHERE r."citizenUserId" = ${userId} AND r.status = 'REGISTERED' AND i.kind = 'EVENT' AND (
        (i.status = 'published' AND i."startsAt" > ${now} AND i."startsAt" <= ${new Date(now.getTime() + w)})
        OR (i.status = 'cancelled' AND i."endsAt" > ${now})) LIMIT ${limit}`);
  return rowsOf(res).map((r) => {
    if (r.status === 'cancelled') return { ref: `ec:${r.id}`, kind: 'EVENT_CANCELLED', at: utcDate(r.cancelled), link: MY_EVENTS_LINK };
    if (r.reg === 'OFFERED') return { ref: `eo:${r.id}:${utcDate(r.expires).getTime()}`, kind: 'EVENT_PLACE_OFFERED', at: utcDate(r.updated), link: MY_EVENTS_LINK };
    const starts = utcDate(r.starts);
    return { ref: `er:${r.id}:${starts.getTime()}`, kind: 'EVENT_REMINDER', at: new Date(starts.getTime() - w), link: MY_EVENTS_LINK };
  });
}

/**
 * Art. 15 / 20 export section (export-account-sections.js): the person's registrations — the event, the state, the times and the accessibility need they
 * chose; R12 (0068): when they joined the waiting list and the deadline of an offered place (read through to_jsonb, so the same query is valid — and
 * gives null — on a database without 0068). The caller asks academySchemaAvailable() first (nothing on a database without 0053, not a failed read).
 * @param {string} userId
 */
export function eventRegistrationsExportSql(userId) {
  return sql`SELECT r."itemId", i.title AS event, i."startsAt", i.status AS "eventStatus", r.status, r."accessibilityNeed", r."accessibilityNeedAt", r."createdAt", r."cancelledAt",
    to_jsonb(r) ->> 'waitlistedAt' AS "waitlistedAt", to_jsonb(r) ->> 'offerExpiresAt' AS "offerExpiresAt"
    FROM "EventRegistration" r JOIN "AcademyItem" i ON i.id = r."itemId" WHERE r."citizenUserId" = ${userId} ORDER BY r."createdAt"`;
}
