// @ts-nocheck
/**
 * R11-X M03 (directive 03 M03; docs/adr/R11-crosscutting-mechanisms.md) — collective actions run by a structure, built on the X04 event tables (drizzle/0053:
 * AcademyItem kind EVENT + EventRegistration). NO schema change.
 *
 * Storage mapping:
 *   - one session of a collective activity = one AcademyItem EVENT, written through the X04 editorial workflow (academy-events.js academyEditorial):
 *     organizerName = the structure's name (forced), createdBy / updatedBy / submittedBy = `pro:<proUserId>` (the admin side uses an e-mail: the two never mix).
 *   - the link to the structure and what the event tables have no column for live in Structure.settings_json.collectiveActions[<itemId>]:
 *     { v: 1, programmeCode, seriesLabel?, registrationMode: 'ONLINE' | 'ON_SITE_ONLY', responsibleProUserIds: [...], createdByProUserId, createdAt,
 *       attendance?: { registeredAttended, noShow, walkIn, recordedAt, recordedByProUserId } }   — COUNTS only, never a person.
 *   An item that is not in the caller's structure map does not exist for it (404): another structure, or an ADA editorial event.
 *
 * Rules:
 *   - publication (ONLINE) goes through the EXISTING ADA editorial approval: the structure saves a draft and submits it (draft → review); approval and
 *     publication stay the administrator's MFA step (admin/events). Nothing unverified is published by a structure.
 *   - ON_SITE_ONLY activities are never submitted: they stay internal (AcademyItem draft) and only carry the attendance counts; no online registration.
 *   - registration = the existing citizen registration of community.events (row lock on the event: the capacity is never exceeded).
 *   - the structure sees counts only: registered, remaining places, accessibility needs per code, attendance counts. Never a name or an e-mail of a
 *     participant; responsible staff are shown by a short label (display name first word + initial, or « Membre xxxx »), never an e-mail.
 *   - reading: every active member of the structure; changes: the structure's administrator or a responsible member of that activity.
 *   - the structure may delete its own unpublished draft (no registration can exist) and cancel its own published event (the X04 cancel: the registered
 *     persons see EVENT_CANCELLED; cancelling removes public content, it never adds unverified content).
 *   - waiting list: R12 (drizzle/0068, academy-events.js settleWaitlist) — the X04 waiting list of the session; an offered place is held, so the places
 *     left are capacity − registered − offered. Without 0068: no waiting list (as before).
 *     R12 (AUD ADR R12-x04-b17 open item 5): every active member sees the list IN ORDER without any person (rank, state, joining time, deadline of an
 *     offer — never an identity or a need: waitlistEntries); the administrator or a responsible member may settle it now (settleEventWaitlist: lapsed
 *     offers expire, freed places are offered in order for OFFER_HOURS) — the same rule every change of the event applies; nobody is chosen by hand.
 *   - R12 (B17): every figure of the report is a metric of the dictionary (col.*, data/reference/metrics.v1.json), sent with its definition.
 *   - every write is journaled (AuditLog via logProAudit; the X04 steps also write their own ACADEMY_* rows).
 *   - without migration 0053: 503 ACADEMY_NOT_AVAILABLE, nothing read or written.
 */
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { logProAudit } from '../_utils/auth.js';
import { csvCell } from '../../src/lib/csv.js';
import { ACCESSIBILITY_FEATURES, ACCESSIBILITY_NEEDS, OFFER_HOURS, academyEditorial, academySchemaAvailable, academyV2Available, approvalProblems, normaliseDraft, registrationCounts, settleEventWaitlist, waitlistEntries } from './academy-events.js';
import { definitionsOf } from '../lib/metric-dictionary.js';

/** R12 (B17): each figure of the report → its dictionary id (one definition per indicator) */
export const COLLECTIVE_METRICS = Object.freeze({
  sessionsPlanned: 'col.sessions_planned', sessionsHeld: 'col.sessions_held', sessionsCancelled: 'col.sessions_cancelled', sessionsOnSiteOnly: 'col.sessions_on_site_only',
  placesOnline: 'col.places_online', registrations: 'col.registrations', fillRate: 'col.fill_rate', attendanceRecorded: 'col.attendance_recorded',
  attendanceNotRecorded: 'col.attendance_not_recorded', registeredAttended: 'col.registered_attended', noShow: 'col.no_show', walkIn: 'col.walk_in',
  attendanceRate: 'col.attendance_rate', accessibilityNeeds: 'col.accessibility_needs', needsMatched: 'col.needs_matched',
});

export const PROGRAMME_CODES = Object.freeze(['BUDGET', 'LANGUAGE', 'EMPLOYMENT', 'RIGHTS', 'DIGITAL_INCLUSION', 'ADMIN_SUPPORT_GROUP', 'INCLUSION', 'OTHER']);
export const REGISTRATION_MODES = Object.freeze(['ONLINE', 'ON_SITE_ONLY']);
export const MAX_RESPONSIBLES = 6;
export const MAX_ACTIVITIES = 400;
/** cells of an EXPORT below this are masked (« <5 »); the screen of the structure's own members shows its own operational counts */
export const EXPORT_MIN_CELL = 5;
export const MAX_ATTENDANCE = 5000;
const ID = /^[A-Za-z0-9-]{8,64}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** problems an internal, on-site-only session may carry (it is never published: a past session can be recorded afterwards) */
const ON_SITE_IGNORED = ['START_IN_THE_PAST', 'REGISTRATION_CLOSES_AFTER_START'];

const ok = (body, status = 200) => ({ ...body, ok: true, status });
const bad = (code, status = 400, extra = {}) => ({ ok: false, status, code, ...extra });
const NOT_FOUND = Object.freeze(bad('NOT_FOUND', 404));
const NOT_AVAILABLE = Object.freeze(bad('ACADEMY_NOT_AVAILABLE', 503, { message: 'Les actions collectives ne sont pas disponibles sur ce service : aucune donnée n’a été lue ni enregistrée.' }));
const rowsOf = (r) => r?.rows || r || [];
const isAdmin = (ctx) => ['STRUCTURE_ADMIN', 'SUPERADMIN'].includes(String(ctx?.role || '').toUpperCase());
export const actorOf = (ctx) => `pro:${ctx.userId}`;

/* ------------------------------------------------------------------------------------------------------------------------------ pure rules */

/** a member label without e-mail: « Camille D. » from a display name, otherwise a neutral handle @param {{ id: string, displayName?: string | null }} m */
export function staffLabel(m) {
  const parts = String(m?.displayName || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return `Membre ${String(m?.id || '').slice(-4)}`;
  const first = parts[0].slice(0, 40);
  return parts.length > 1 ? `${first} ${parts[parts.length - 1][0].toUpperCase()}.` : first;
}

/**
 * The structure-side metadata of an activity (codes and ids only). Responsible members must be active members of the structure.
 * @param {any} input @param {string[]} memberIds active member ids @param {string} creatorId
 * @returns {{ ok: true, meta: { programmeCode: string, registrationMode: string, responsibleProUserIds: string[], seriesLabel: string | null } } | { ok: false, code: string }}
 */
export function normaliseMeta(input, memberIds, creatorId) {
  const i = input && typeof input === 'object' ? input : {};
  if (!PROGRAMME_CODES.includes(i.programmeCode)) return { ok: false, code: 'INVALID_PROGRAMME' };
  const registrationMode = i.registrationMode === undefined ? 'ONLINE' : i.registrationMode;
  if (!REGISTRATION_MODES.includes(registrationMode)) return { ok: false, code: 'INVALID_REGISTRATION_MODE' };
  const asked = Array.isArray(i.responsibleProUserIds) ? i.responsibleProUserIds.map(String) : [];
  const responsible = [...new Set([...(asked.length ? asked : [creatorId])])];
  if (responsible.length > MAX_RESPONSIBLES) return { ok: false, code: 'TOO_MANY_RESPONSIBLES' };
  if (responsible.some((id) => !memberIds.includes(id))) return { ok: false, code: 'RESPONSIBLE_NOT_MEMBER' };
  const seriesLabel = String(i.seriesLabel ?? '').replace(/<[^>]*>/g, '').split('').map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch)).join('').trim().slice(0, 120) || null;
  return { ok: true, meta: { programmeCode: i.programmeCode, registrationMode, responsibleProUserIds: responsible, seriesLabel } };
}

/** what still prevents the session from being submitted (ONLINE) or kept as an internal session (ON_SITE_ONLY) */
export function activityProblems(draft, registrationMode, now = new Date()) {
  const p = approvalProblems(draft, 'EVENT', now);
  return registrationMode === 'ON_SITE_ONLY' ? p.filter((x) => !ON_SITE_IGNORED.includes(x)) : p;
}

const nonNegInt = (v) => (Number.isInteger(v) && v >= 0 && v <= MAX_ATTENDANCE ? v : null);
/**
 * Attendance of one session as COUNTS: registered persons who came, registered persons who did not, persons who came without registering.
 * @param {any} input @param {{ registered: number, mode: string }} o
 * @returns {{ ok: true, value: { registeredAttended: number, noShow: number, walkIn: number } } | { ok: false, code: string }}
 */
export function normaliseAttendance(input, o) {
  const i = input && typeof input === 'object' ? input : {};
  if (['name', 'names', 'participants', 'emails', 'persons', 'people'].some((k) => k in i)) return { ok: false, code: 'COUNTS_ONLY' };
  const v = { registeredAttended: nonNegInt(Number(i.registeredAttended ?? 0)), noShow: nonNegInt(Number(i.noShow ?? 0)), walkIn: nonNegInt(Number(i.walkIn ?? 0)) };
  if (Object.values(v).some((x) => x === null)) return { ok: false, code: 'INVALID_COUNT' };
  if (o.mode === 'ON_SITE_ONLY' && (v.registeredAttended || v.noShow)) return { ok: false, code: 'NO_ONLINE_REGISTRATION' };
  if (v.registeredAttended + v.noShow > o.registered) return { ok: false, code: 'MORE_THAN_REGISTERED' };
  return { ok: true, value: v };
}

const rate = (num, den) => ({ numerator: num, denominator: den, value: den > 0 ? Math.round((num / den) * 1000) / 10 : null });

/**
 * The aggregate report of a period (pure). Sessions are the activities whose start falls in the period; cancelled ones are counted apart and offer no
 * places. Attendance rates use ONLY the sessions where staff recorded attendance (the others are « non renseigné », never zero).
 * @param {Array<{ id: string, status: string, capacity: number | null, startsAt: any, programmeCode: string, registrationMode: string,
 *   accessibilityFeatures: string[], attendance?: any }>} items @param {Map<string, { registered: number, needs: Record<string, number> }>} counts @param {Date} now
 */
export function buildReport(items, counts, now = new Date()) {
  const live = items.filter((i) => i.status !== 'cancelled');
  const held = live.filter((i) => i.startsAt && new Date(i.startsAt) <= now);
  const withAtt = held.filter((i) => i.attendance);
  const sum = (arr, f) => arr.reduce((s, x) => s + (f(x) || 0), 0);
  const online = live.filter((i) => i.registrationMode === 'ONLINE');
  const placesOnline = sum(online, (i) => i.capacity);
  const registrations = sum(online, (i) => counts.get(i.id)?.registered);
  const ra = sum(withAtt, (i) => i.attendance.registeredAttended); const ns = sum(withAtt, (i) => i.attendance.noShow); const wi = sum(withAtt, (i) => i.attendance.walkIn);
  const needs = {}; let needsMatched = 0; let needsTotal = 0;
  for (const i of online) {
    for (const [need, n] of Object.entries(counts.get(i.id)?.needs || {})) {
      needs[need] = (needs[need] || 0) + n; needsTotal += n;
      // « matched » = the session announced the corresponding arrangement (the X04 feature list); an accompanying person needs no arrangement code
      if ((i.accessibilityFeatures || []).includes(need) || need === 'ACCOMPANYING_PERSON') needsMatched += n;
    }
  }
  const byProgramme = {};
  for (const code of PROGRAMME_CODES) {
    const its = live.filter((i) => i.programmeCode === code);
    if (!its.length) continue;
    const att = its.filter((i) => i.attendance && i.startsAt && new Date(i.startsAt) <= now);
    byProgramme[code] = { sessions: its.length, places: sum(its.filter((i) => i.registrationMode === 'ONLINE'), (i) => i.capacity),
      registrations: sum(its.filter((i) => i.registrationMode === 'ONLINE'), (i) => counts.get(i.id)?.registered),
      attended: sum(att, (i) => i.attendance.registeredAttended + i.attendance.walkIn) };
  }
  return {
    sessions: { planned: live.length, held: held.length, upcoming: live.length - held.length, cancelled: items.length - live.length, onSiteOnly: live.length - online.length },
    places: { offeredOnline: placesOnline },
    registrations: { current: registrations, fillRate: rate(registrations, placesOnline) },
    attendance: { sessionsRecorded: withAtt.length, sessionsNotRecorded: held.length - withAtt.length, registeredAttended: ra, noShow: ns, walkIn: wi, total: ra + wi,
      attendanceRate: rate(ra, ra + ns) },
    accessibility: { needs, needsTotal, matchedByAnnouncedArrangement: rate(needsMatched, needsTotal) },
    byProgramme,
    definitions: {
      period: 'sessions whose start falls in the period',
      fillRate: 'current online registrations / places offered by sessions open to online registration (cancelled sessions excluded)',
      attendanceRate: 'registered persons who came / (registered persons who came + who did not come), over sessions with recorded attendance only',
      matched: 'accessibility needs asked at registration whose arrangement the session announced; it does not prove the need was met',
    },
  };
}

/** a count for an EXPORT: 1–4 is masked, 0 stays 0 (an absence is not identifying) @param {number} n */
export const maskCell = (n) => (Number.isInteger(n) && n > 0 && n < EXPORT_MIN_CELL ? '<5' : String(n ?? ''));

/** the CSV export of a report (masked small cells; rates only when both numerator and denominator are ≥ 5) */
export function reportCsv(report, period) {
  const lines = [['indicateur', 'valeur', 'denominateur']];
  const add = (k, v, d = '') => lines.push([k, typeof v === 'number' ? maskCell(v) : String(v ?? ''), typeof d === 'number' ? maskCell(d) : d]);
  const pct = (r) => (r.numerator >= EXPORT_MIN_CELL && r.denominator >= EXPORT_MIN_CELL && r.value !== null ? `${r.value} %` : 'masque');
  add('periode', `${period.from}..${period.to}`);
  add('seances_prevues', report.sessions.planned); add('seances_tenues', report.sessions.held); add('seances_annulees', report.sessions.cancelled);
  add('places_en_ligne', report.places.offeredOnline); add('inscriptions', report.registrations.current);
  add('taux_remplissage', pct(report.registrations.fillRate), report.registrations.fillRate.denominator);
  add('seances_presence_renseignee', report.attendance.sessionsRecorded); add('seances_presence_non_renseignee', report.attendance.sessionsNotRecorded);
  add('presents_inscrits', report.attendance.registeredAttended); add('absents_inscrits', report.attendance.noShow); add('presents_sans_inscription', report.attendance.walkIn);
  add('taux_presence', pct(report.attendance.attendanceRate), report.attendance.attendanceRate.denominator);
  for (const [need, n] of Object.entries(report.accessibility.needs)) add(`besoin_${need}`, n);
  for (const [code, b] of Object.entries(report.byProgramme)) { add(`programme_${code}_seances`, b.sessions); add(`programme_${code}_presents`, b.attended); }
  return lines.map((l) => l.map((c) => csvCell(c)).join(';')).join('\r\n');
}

/** a period from the query (default: the last 90 days up to the next 90 days) @returns {{ from: string, to: string } | null} */
export function periodOf(q = {}, now = new Date()) {
  const d = (x) => x.toISOString().slice(0, 10);
  const from = q.from ? String(q.from) : d(new Date(now.getTime() - 90 * 864e5));
  const to = q.to ? String(q.to) : d(new Date(now.getTime() + 90 * 864e5));
  if (!DAY.test(from) || !DAY.test(to) || from > to) return null;
  if ((Date.parse(to) - Date.parse(from)) / 864e5 > 731) return null;
  return { from, to };
}

/* ------------------------------------------------------------------------------------------------------------------------------ database */

async function members(db, sid) {
  return rowsOf(await db.execute(sql`SELECT u.id, p."displayName" AS "displayName" FROM "ProUser" u LEFT JOIN "ProProfile" p ON p."proUserId" = u.id
    WHERE u."structureId" = ${sid} AND u.status = 'active' AND upper(u.role) IN ('PRO', 'STRUCTURE_ADMIN') ORDER BY u."createdAt", u.id`));
}
async function isActiveMember(db, ctx) {
  return rowsOf(await db.execute(sql`SELECT 1 AS ok FROM "ProUser" u JOIN "Structure" s ON s.id = u."structureId" WHERE u.id = ${ctx.userId} AND u."structureId" = ${ctx.structureId}
    AND u.status = 'active' AND upper(u.role) IN ('PRO', 'STRUCTURE_ADMIN') AND s.statut = 'actif'`)).length > 0;
}
async function mapOf(db, sid, lock = false) {
  const r = rowsOf(await db.execute(lock
    ? sql`SELECT nom, coalesce(settings_json -> 'collectiveActions', '{}'::jsonb) AS m FROM "Structure" WHERE id = ${sid} FOR UPDATE`
    : sql`SELECT nom, coalesce(settings_json -> 'collectiveActions', '{}'::jsonb) AS m FROM "Structure" WHERE id = ${sid}`))[0];
  return r ? { name: r.nom, map: r.m && typeof r.m === 'object' ? r.m : {} } : { name: '', map: {} };
}
async function setMeta(db, sid, id, meta) {
  await db.execute(sql`UPDATE "Structure" SET settings_json = jsonb_set(jsonb_set(coalesce(settings_json, '{}'::jsonb), '{collectiveActions}',
      coalesce(settings_json -> 'collectiveActions', '{}'::jsonb), true), ARRAY['collectiveActions', ${id}::text], ${JSON.stringify(meta)}::jsonb, true), "updatedAt" = now() WHERE id = ${sid}`);
}
async function dropMeta(db, sid, id) {
  await db.execute(sql`UPDATE "Structure" SET settings_json = settings_json #- ARRAY['collectiveActions', ${id}::text], "updatedAt" = now() WHERE id = ${sid}`);
}
async function itemsOf(db, ids) {
  if (!ids.length) return [];
  return rowsOf(await db.execute(sql`SELECT id, status, title, summary, body, "organizerName", "startsAt", "endsAt", "registrationClosesAt", "venueName", "venueAddress", "venueCommune",
    capacity, "accessibilityFeatures", "accessibilityNote", "reviewNote", "statusNote", slug, "publishedAt", "updatedAt", translations FROM "AcademyItem"
    WHERE kind = 'EVENT' AND id IN (${sql.join(ids.map((x) => sql`${x}`), sql`, `)})`));
}
const view = (it, meta, c, labels, ctx, now) => ({
  id: it.id, status: it.status, title: it.title, summary: it.summary, body: it.body, organizerName: it.organizerName, startsAt: it.startsAt, endsAt: it.endsAt,
  registrationClosesAt: it.registrationClosesAt, venueName: it.venueName, venueAddress: it.venueAddress, venueCommune: it.venueCommune, capacity: it.capacity,
  accessibilityFeatures: it.accessibilityFeatures || [], accessibilityNote: it.accessibilityNote, reviewNote: it.reviewNote, statusNote: it.statusNote, slug: it.slug,
  programmeCode: meta.programmeCode, seriesLabel: meta.seriesLabel || null, registrationMode: meta.registrationMode,
  responsible: (meta.responsibleProUserIds || []).map((id) => ({ id, label: labels.get(id) || 'Membre parti' })),
  counts: { capacity: it.capacity, registered: c?.registered || 0, offered: c?.offered || 0, waitlisted: c?.waitlisted || 0,
    remaining: Math.max(0, (it.capacity || 0) - (c?.registered || 0) - (c?.offered || 0)), needs: c?.needs || {} },
  attendance: meta.attendance ? { registeredAttended: meta.attendance.registeredAttended, noShow: meta.attendance.noShow, walkIn: meta.attendance.walkIn, recordedAt: meta.attendance.recordedAt } : null,
  canEdit: isAdmin(ctx) || (meta.responsibleProUserIds || []).includes(ctx.userId),
  problems: activityProblems(normaliseDraft(it, 'EVENT'), meta.registrationMode, now),
});

/**
 * The service. @param {{ db?: any, now?: () => Date, env?: Record<string, string | undefined>, audit?: Function }} [deps]
 */
export function collectiveActions({ db = defaultDb, now = () => new Date(), env = process.env, audit = logProAudit } = {}) {
  const editorial = academyEditorial({ db, now, env });
  const journal = (action, ctx, details) => audit(action, ctx.userId, ctx.structureId, details, null);
  const guard = async (ctx) => {
    if (!(await academySchemaAvailable(db))) return NOT_AVAILABLE;
    if (!(await isActiveMember(db, ctx))) return bad('forbidden', 403);
    return null;
  };
  const labelsOf = async (sid) => new Map((await members(db, sid)).map((m) => [m.id, staffLabel(m)]));
  /** the activity of the caller's structure, or null (another structure, an ADA editorial event, an unknown id) */
  const own = async (ctx, id) => {
    if (!ID.test(String(id || ''))) return null;
    const { map, name } = await mapOf(db, ctx.structureId);
    const meta = map[String(id)];
    if (!meta) return null;
    const [it] = await itemsOf(db, [String(id)]);
    return it ? { it, meta, structureName: name } : null;
  };
  const mayEdit = (ctx, meta) => isAdmin(ctx) || (meta.responsibleProUserIds || []).includes(ctx.userId);

  return {
    async list(ctx) {
      const g = await guard(ctx); if (g) return g;
      const { map } = await mapOf(db, ctx.structureId);
      const ids = Object.keys(map).filter((x) => ID.test(x));
      const its = await itemsOf(db, ids);
      const counts = await registrationCounts(db, its.map((i) => i.id), now());
      const labels = await labelsOf(ctx.structureId);
      const at = now();
      const activities = its.map((it) => view(it, map[it.id], counts.get(it.id), labels, ctx, at)).sort((a, b) => String(a.startsAt || '').localeCompare(String(b.startsAt || '')));
      return ok({ activities, programmes: PROGRAMME_CODES, registrationModes: REGISTRATION_MODES, accessibilityFeatures: ACCESSIBILITY_FEATURES, accessibilityNeeds: ACCESSIBILITY_NEEDS,
        staff: [...labels.entries()].map(([id, label]) => ({ id, label })), isAdmin: isAdmin(ctx), waitlist: { available: await academyV2Available(db) } });
    },
    async get(ctx, id) {
      const g = await guard(ctx); if (g) return g;
      const o = await own(ctx, id); if (!o) return NOT_FOUND;
      const counts = await registrationCounts(db, [o.it.id], now());
      return ok({ activity: view(o.it, o.meta, counts.get(o.it.id), await labelsOf(ctx.structureId), ctx, now()) });
    },
    /** create a session (draft) — any active member; the creator is responsible unless others are named */
    async create(ctx, input) {
      const g = await guard(ctx); if (g) return g;
      const mem = await members(db, ctx.structureId);
      const m = normaliseMeta(input, mem.map((x) => x.id), ctx.userId);
      if (!m.ok) return bad(m.code);
      const { map, name } = await mapOf(db, ctx.structureId);
      if (Object.keys(map).length >= MAX_ACTIVITIES) return bad('TOO_MANY_ACTIVITIES', 409);
      let out;
      try { out = await editorial.save(actorOf(ctx), { ...input, kind: 'EVENT', organizerName: name }); } catch (e) { return bad(e.code || 'INVALID', e.status || 400); }
      const meta = { v: 1, ...m.meta, createdByProUserId: ctx.userId, createdAt: now().toISOString() };
      await setMeta(db, ctx.structureId, out.id, meta);
      await journal('COLLECTIVE_ACTION_CREATED', ctx, { itemId: out.id, programmeCode: meta.programmeCode, registrationMode: meta.registrationMode });
      return ok({ id: out.id, state: out.status, problems: activityProblems(normaliseDraft({ ...input, organizerName: name }, 'EVENT'), meta.registrationMode, now()) }, 201);
    },
    async update(ctx, id, input) {
      const g = await guard(ctx); if (g) return g;
      const o = await own(ctx, id); if (!o) return NOT_FOUND;
      if (!mayEdit(ctx, o.meta)) return bad('NOT_RESPONSIBLE', 403);
      let meta = o.meta;
      if (input && ('programmeCode' in input || 'registrationMode' in input || 'responsibleProUserIds' in input || 'seriesLabel' in input)) {
        const m = normaliseMeta({ programmeCode: o.meta.programmeCode, registrationMode: o.meta.registrationMode, responsibleProUserIds: o.meta.responsibleProUserIds,
          seriesLabel: o.meta.seriesLabel, ...input }, (await members(db, ctx.structureId)).map((x) => x.id), ctx.userId);
        if (!m.ok) return bad(m.code);
        if (m.meta.registrationMode !== o.meta.registrationMode && o.it.status !== 'draft') return bad('MODE_LOCKED', 409);
        meta = { ...o.meta, ...m.meta };
      }
      let out;
      try { out = await editorial.save(actorOf(ctx), { ...o.it, ...input, organizerName: o.structureName }, o.it.id); } catch (e) { return bad(e.code || 'INVALID', e.status || 400); }
      await setMeta(db, ctx.structureId, o.it.id, meta);
      await journal('COLLECTIVE_ACTION_UPDATED', ctx, { itemId: o.it.id });
      return ok({ id: o.it.id, state: out.status, problems: activityProblems(normaliseDraft({ ...o.it, ...input }, 'EVENT'), meta.registrationMode, now()) });
    },
    /** draft → review (ONLINE only, no problem left); the administrator approves and publishes in admin/events */
    async submit(ctx, id) {
      const g = await guard(ctx); if (g) return g;
      const o = await own(ctx, id); if (!o) return NOT_FOUND;
      if (!mayEdit(ctx, o.meta)) return bad('NOT_RESPONSIBLE', 403);
      if (o.meta.registrationMode !== 'ONLINE') return bad('ON_SITE_ONLY_NOT_PUBLISHED', 409);
      const problems = activityProblems(normaliseDraft(o.it, 'EVENT'), 'ONLINE', now());
      if (problems.length) return bad('NOT_READY', 422, { problems });
      try { await editorial.submit(actorOf(ctx), o.it.id); } catch (e) { return bad(e.code || 'INVALID', e.status || 400); }
      await journal('COLLECTIVE_ACTION_SUBMITTED', ctx, { itemId: o.it.id });
      return ok({ id: o.it.id, state: 'review' });
    },
    /** delete an unpublished session (draft / review: no registration can exist) */
    async remove(ctx, id) {
      const g = await guard(ctx); if (g) return g;
      const o = await own(ctx, id); if (!o) return NOT_FOUND;
      if (!mayEdit(ctx, o.meta)) return bad('NOT_RESPONSIBLE', 403);
      if (!['draft', 'review'].includes(o.it.status)) return bad('PUBLISHED_CANCEL_INSTEAD', 409);
      // AUD-113: the structure link is dropped only when the row was really deleted (approved meanwhile → 409, the link stays)
      const deleted = await db.transaction(async (tx) => {
        const r = await tx.execute(sql`DELETE FROM "AcademyItem" WHERE id = ${o.it.id} AND status IN ('draft', 'review') RETURNING id`);
        if (!(r.rows || r).length) return false;
        await dropMeta(tx, ctx.structureId, o.it.id);
        return true;
      });
      if (!deleted) return bad('PUBLISHED_CANCEL_INSTEAD', 409);
      await journal('COLLECTIVE_ACTION_DELETED', ctx, { itemId: o.it.id });
      return ok({ id: o.it.id, deleted: true });
    },
    /** cancel a published session (X04 cancel: registration stops, the registered persons are told in their notification centre) */
    async cancel(ctx, id, note) {
      const g = await guard(ctx); if (g) return g;
      const o = await own(ctx, id); if (!o) return NOT_FOUND;
      if (!mayEdit(ctx, o.meta)) return bad('NOT_RESPONSIBLE', 403);
      try { await editorial.cancel(actorOf(ctx), o.it.id, note); } catch (e) { return bad(e.code || 'INVALID', e.status || 400); }
      await journal('COLLECTIVE_ACTION_CANCELLED', ctx, { itemId: o.it.id });
      return ok({ id: o.it.id, state: 'cancelled' });
    },
    /** R12 — the waiting list of one session, in order, without any person (0068; without it: 503 WAITLIST_NOT_AVAILABLE) */
    async waitlist(ctx, id) {
      const g = await guard(ctx); if (g) return g;
      const o = await own(ctx, id); if (!o) return NOT_FOUND;
      if (!(await academyV2Available(db))) return bad('WAITLIST_NOT_AVAILABLE', 503);
      const at = now();
      const counts = await registrationCounts(db, [o.it.id], at);
      return ok({ id: o.it.id, offerHours: OFFER_HOURS, entries: await waitlistEntries(db, o.it.id, at), counts: view(o.it, o.meta, counts.get(o.it.id), new Map(), ctx, at).counts, canEdit: mayEdit(ctx, o.meta) });
    },
    /** R12 — settle the waiting list of a published session now: lapsed offers expire, freed places are offered in order (no person chosen by hand) */
    async settleWaitlist(ctx, id) {
      const g = await guard(ctx); if (g) return g;
      const o = await own(ctx, id); if (!o) return NOT_FOUND;
      if (!mayEdit(ctx, o.meta)) return bad('NOT_RESPONSIBLE', 403);
      if (!(await academyV2Available(db))) return bad('WAITLIST_NOT_AVAILABLE', 503);
      if (o.it.status !== 'published') return bad('NOT_PUBLISHED', 409);
      const done = await settleEventWaitlist(db, o.it.id, now());
      if (!done) return NOT_FOUND;
      await journal('COLLECTIVE_WAITLIST_SETTLED', ctx, { itemId: o.it.id, expired: done.expired, offered: done.offered });
      return ok({ id: o.it.id, ...done });
    },
    /** attendance COUNTS of a session that has started (correction = a new recording; the previous one stays in the journal) */
    async attendance(ctx, id, input) {
      const g = await guard(ctx); if (g) return g;
      const o = await own(ctx, id); if (!o) return NOT_FOUND;
      if (!mayEdit(ctx, o.meta)) return bad('NOT_RESPONSIBLE', 403);
      if (o.it.status === 'cancelled') return bad('SESSION_CANCELLED', 409);
      if (o.meta.registrationMode === 'ONLINE' && o.it.status !== 'published') return bad('NOT_PUBLISHED', 409);
      if (!o.it.startsAt || new Date(o.it.startsAt) > now()) return bad('SESSION_NOT_STARTED', 409);
      const registered = (await registrationCounts(db, [o.it.id], now())).get(o.it.id)?.registered || 0;
      const a = normaliseAttendance(input, { registered, mode: o.meta.registrationMode });
      if (!a.ok) return bad(a.code);
      const value = { ...a.value, recordedAt: now().toISOString(), recordedByProUserId: ctx.userId };
      await db.transaction(async (tx) => {
        const { map } = await mapOf(tx, ctx.structureId, true);
        if (!map[o.it.id]) return;
        await setMeta(tx, ctx.structureId, o.it.id, { ...map[o.it.id], attendance: value });
      });
      await journal('COLLECTIVE_ATTENDANCE_RECORDED', ctx, { itemId: o.it.id, ...a.value, correction: Boolean(o.meta.attendance) });
      return ok({ id: o.it.id, attendance: a.value });
    },
    /** the aggregate report of a period; CSV = masked small cells */
    async report(ctx, q = {}) {
      const g = await guard(ctx); if (g) return g;
      const period = periodOf(q, now()); if (!period) return bad('INVALID_PERIOD');
      const { map } = await mapOf(db, ctx.structureId);
      const its = (await itemsOf(db, Object.keys(map).filter((x) => ID.test(x))))
        .filter((i) => ['published', 'cancelled'].includes(i.status) || map[i.id].registrationMode === 'ON_SITE_ONLY')
        .filter((i) => i.startsAt && new Date(i.startsAt) >= new Date(`${period.from}T00:00:00Z`) && new Date(i.startsAt) < new Date(Date.parse(`${period.to}T00:00:00Z`) + 864e5));
      const counts = await registrationCounts(db, its.map((i) => i.id), now());
      const report = buildReport(its.map((i) => ({ ...i, programmeCode: map[i.id].programmeCode, registrationMode: map[i.id].registrationMode, attendance: map[i.id].attendance || null })), counts, now());
      if (q.format === 'csv') {
        await journal('COLLECTIVE_REPORT_EXPORTED', ctx, { from: period.from, to: period.to });
        return ok({ csv: reportCsv(report, period), period });
      }
      return ok({ period, report, metrics: COLLECTIVE_METRICS, metricDefinitions: definitionsOf(Object.values(COLLECTIVE_METRICS)) });
    },
  };
}
