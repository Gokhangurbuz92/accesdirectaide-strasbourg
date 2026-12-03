// @ts-nocheck
/**
 * R12 S2 (support AIPD risk S2; CR-01 C3 « ne pas promettre une disponibilité inexistante ») — the deadlines of what a person asked, for a platform run by
 * ONE operator with no second administrator (owner decision D-2026-12-01-05). Nothing here invents a substitute: it makes the single operator see every
 * deadline in time, lets him extend one lawfully, and tells the public honestly when he is away or behind. No migration: the extension, the alerts already
 * sent and the absence are journal rows (AuditLog, kept 365 days by the E13 purge step — longer than any deadline here), written with the actor.
 *
 *   items       open data-subject requests (DSRRequest DELETE / ACCESS_REVIEW / OBJECT, not answered) and — only where support.tickets is served — open
 *               support requests. Due date: one month from receipt (GDPR art. 12(3), 1182/71 month counting: dsr-deadline.js); the extended date once an
 *               extension is recorded. « statutory » = a GDPR rights request (every DSR, a support request of category PRIVACY); any other support request
 *               carries the same one-month INTERNAL target, never shown to the person (p36_operator_v20: « sans délai garanti »).
 *   watchdog    D-10, D-5, D-2 (calendar days before the due date) and OVERDUE: one digest e-mail to the operator's existing alert address (ALERT_EMAIL,
 *               else the contact mailbox) through the existing mail sender; each (item, threshold, due date) is alerted once — recorded only once the
 *               provider took the message, so a failed send is retried at the next run. The digest names references, kinds, categories, due dates and
 *               counts: never a message, a contact, a name or an account.
 *   extension   art. 12(3): by one or two months, ONCE, before the first-month deadline, with a written reason; the person is told (extension + reason +
 *               new date) through the existing reply channel BEFORE it is recorded — a notice the provider did not take means no extension.
 *   absence     the operator's absence (date range, planned or not): the public forms say so honestly; a PLANNED absence is refused while a received
 *               statutory request would fall due before the operator is back (+ PLANNED_RETURN_MARGIN_DAYS) — extend or answer it first.
 */
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { AuditLog } from '../../src/db/schema.js';
import { dueAfterMonths } from './dsr-deadline.js';

export const KINDS = Object.freeze(['SUPPORT', 'DSR']);
/** the rights requests of a person (ORGANIZATION_CLOSURE is an organisation's, RESTRICT is applied at once and has no open state) */
export const DSR_TYPES = Object.freeze(['DELETE', 'ACCESS_REVIEW', 'OBJECT']);
const DSR_OPEN = ['RECEIVED', 'IDENTITY_OR_AUTHORITY_CHECK', 'IN_REVIEW', 'APPROVED', 'EXECUTING', 'BLOCKED'];
const SUPPORT_OPEN = ['OPEN', 'IN_PROGRESS', 'AWAITING_REQUESTER', 'ESCALATED'];
/** calendar days before the due date at which the operator is alerted (then OVERDUE) */
export const THRESHOLDS = Object.freeze([10, 5, 2]);
export const EXTENSION_ACTION = 'REQUEST_DEADLINE_EXTENDED';
export const ALERT_ACTION = 'REQUEST_DEADLINE_ALERT_SENT';
export const ABSENCE_SET = 'OPERATOR_ABSENCE_SET';
export const ABSENCE_CLEARED = 'OPERATOR_ABSENCE_CLEARED';
const ENTITY = 'RequestDeadline';
const ABSENCE_ENTITY = 'OperatorAbsence';
export const MAX_EXTENSION_MONTHS = 2;
export const MIN_REASON = 20;
export const PLANNED_RETURN_MARGIN_DAYS = 2;
export const MAX_ABSENCE_DAYS = 92;
/** the contact mailbox (the same address as api/_handlers/contact.js ADMIN_EMAIL): the digest's recipient when ALERT_EMAIL is not set */
export const OPERATOR_FALLBACK_ADDRESS = 'contact@accesdirectaide.fr';
/** the hourly health check runs the watchdog from this UTC hour on (the first run of the day sends; the others find nothing new) */
export const WATCH_FROM_HOUR_UTC = 6;
const DAY = 86_400_000;
const LIST_LIMIT = 500;
const bad = (status, code, message, extra = {}) => ({ ok: false, status, code, message, ...extra });
const rowsOf = async (db, q) => (await db.execute(q)).rows || [];
const keyOf = (kind, id) => `${kind}:${id}`;
const ymd = (d) => d.toISOString().slice(0, 10);
const startOfDay = (s) => new Date(`${s}T00:00:00.000Z`);
const endOfDay = (s) => new Date(`${s}T23:59:59.999Z`);
const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(startOfDay(s).getTime()) && ymd(startOfDay(s)) === s;
const list = (arr) => sql.join(arr.map((v) => sql`${v}`), sql`, `);

/** whole calendar days (UTC) from today to the due date: 0 on the due date, negative once it has passed @param {Date} due @param {Date} now */
export function calendarDaysLeft(due, now) {
  return Math.round((Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate()) - Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())) / DAY);
}

/** the alert threshold an item has reached: 'OVERDUE', 'D2', 'D5', 'D10' or null @param {{ dueAt: string }} item @param {Date} now */
export function thresholdOf(item, now) {
  const due = new Date(item.dueAt);
  if (now.getTime() > due.getTime()) return 'OVERDUE';
  const left = calendarDaysLeft(due, now);
  const hit = [...THRESHOLDS].sort((a, b) => a - b).find((d) => left <= d);
  return hit === undefined ? null : `D${hit}`;
}

/** the recorded extensions of these items → Map(key → { months, dueAt, reason, at }) — a journal that cannot be read means « none » (never a crash) */
export async function extensionsFor(db, keys) {
  const out = new Map();
  if (!keys.length) return out;
  try {
    const rows = await rowsOf(db, sql`SELECT entity_id AS k, details AS d, "timestamp" AS at FROM "AuditLog" WHERE action = ${EXTENSION_ACTION} AND entity = ${ENTITY}
      AND entity_id IN (${list(keys)}) ORDER BY "timestamp"`);
    for (const r of rows) if (r?.k && r?.d?.dueAt && keys.includes(r.k)) out.set(r.k, { months: Number(r.d.months), dueAt: String(r.d.dueAt), reason: String(r.d.reason || ''), at: r.at });
  } catch { /* journal unreadable: the first-month date stands (the earlier one: never later than the law) */ }
  return out;
}

/**
 * The deadline of one request as the person and the operator see it. @param {Date | string} receivedAt @param {{ dueAt: string } | undefined} ext @param {Date} now
 */
export function deadlineOf(receivedAt, ext, now = new Date()) {
  const first = dueAfterMonths(receivedAt, 1);
  const due = ext?.dueAt ? new Date(ext.dueAt) : first;
  return { firstDueAt: first ? first.toISOString() : null, dueAt: due ? due.toISOString() : null, extended: Boolean(ext?.dueAt), overdue: Boolean(due && now.getTime() > due.getTime()),
    daysLeft: due ? calendarDaysLeft(due, now) : null };
}

/**
 * Every open item with its deadline. Support requests only where the ticket lifecycle is served (support.tickets open AND 0067); a support request that
 * is the queue entry of an objection (art. 21) is listed once, as its DSR. @param {any} db @param {{ env?: Record<string, string | undefined>, now?: Date, tickets?: boolean }} [o]
 */
export async function listOpenItems(db = defaultDb, { env = process.env, now = new Date(), tickets } = {}) {
  const served = tickets ?? (await (await import('./support.js')).ticketMode(db, env));
  const support = served ? await rowsOf(db, sql`SELECT r.id, COALESCE(r.reference, left(r.id, 8)) AS reference, r.category, r.status, r."createdAt" FROM "SupportRequest" r
      WHERE r.status IN (${list(SUPPORT_OPEN)}) AND NOT EXISTS (SELECT 1 FROM "DSRRequest" d WHERE d."requestType" = 'OBJECT' AND d."reviewOutcome"->>'supportRequestId' = r.id)
      ORDER BY r."createdAt" LIMIT ${LIST_LIMIT}`) : [];
  // a deletion BLOCKED by a legal hold has been answered (the person is told the hold applies); one parked for a technical reason has not
  const dsr = await rowsOf(db, sql`SELECT id, "requestType" AS type, status, "createdAt" FROM "DSRRequest" WHERE "requestType" IN (${list(DSR_TYPES)})
      AND status IN (${list(DSR_OPEN)}) AND NOT (status = 'BLOCKED' AND "reasonCode" = 'LEGAL_HOLD_ACTIVE') ORDER BY "createdAt" LIMIT ${LIST_LIMIT}`);
  const items = [
    ...support.map((r) => ({ kind: 'SUPPORT', id: r.id, reference: r.reference, category: r.category, status: r.status, receivedAt: r.createdAt, statutory: r.category === 'PRIVACY' })),
    ...dsr.map((r) => ({ kind: 'DSR', id: r.id, reference: r.id, category: r.type, status: r.status, receivedAt: r.createdAt, statutory: true })),
  ];
  const ext = await extensionsFor(db, items.map((i) => keyOf(i.kind, i.id)));
  return items.map((i) => {
    const e = ext.get(keyOf(i.kind, i.id));
    const d = deadlineOf(i.receivedAt, e, now);
    const receivedAt = new Date(i.receivedAt).toISOString();
    return { ...i, receivedAt, ...d, extendedMonths: e ? e.months : 0, canExtend: i.statutory && !d.extended && now.getTime() <= new Date(d.firstDueAt).getTime(),
      threshold: thresholdOf(d, now) };
  }).sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
}

/** counts only (the ops overview, the public notice) @param {any[]} items */
export function deadlineCounts(items) {
  const c = { open: 0, statutoryOpen: 0, dueSoon: 0, statutoryDueSoon: 0, overdue: 0, statutoryOverdue: 0, extended: 0 };
  for (const i of items) {
    c.open += 1; if (i.statutory) c.statutoryOpen += 1; if (i.extended) c.extended += 1;
    if (i.overdue) { c.overdue += 1; if (i.statutory) c.statutoryOverdue += 1; } else if (i.threshold) { c.dueSoon += 1; if (i.statutory) c.statutoryDueSoon += 1; }
  }
  return c;
}

/** the operator's address for the digest: the existing alert address, else the contact mailbox @param {Record<string, string | undefined>} env */
export const operatorAddress = (env = process.env) => String(env.ALERT_EMAIL || '').trim() || OPERATOR_FALLBACK_ADDRESS;

const frDate = (iso) => new Date(iso).toLocaleDateString('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
const KIND_FR = { SUPPORT: 'demande d’aide', DSR: 'demande de droits (RGPD)' };
const STEP_FR = { OVERDUE: 'ÉCHÉANCE DÉPASSÉE', D2: 'J-2', D5: 'J-5', D10: 'J-10' };

/**
 * The digest — references, kinds, categories, due dates and counts only (no message, contact, name or account). @param {any[]} fresh newly reached
 * thresholds @param {ReturnType<typeof deadlineCounts>} counts @param {any} absence @param {Date} now
 */
export function digestMail(fresh, counts, absence, now) {
  const line = (i) => `- ${STEP_FR[i.threshold]} · ${i.reference} · ${KIND_FR[i.kind]} · ${i.category}${i.statutory ? ' · délai légal (RGPD art. 12)' : ' · objectif interne'} · reçue le ${frDate(i.receivedAt)} · échéance ${frDate(i.dueAt)}${i.extended ? ` (prolongée de ${i.extendedMonths} mois)` : i.canExtend && i.statutory ? ' · prolongation encore possible' : ''}`;
  const text = [
    `Échéances des demandes au ${frDate(now.toISOString())}.`,
    '',
    `Nouveaux seuils atteints (${fresh.length}) :`,
    ...fresh.map(line),
    '',
    `Situation : ${counts.open} demande(s) ouverte(s), dont ${counts.statutoryOpen} au titre du RGPD ; ${counts.dueSoon} à échéance dans 10 jours ou moins ; ${counts.overdue} en retard (dont ${counts.statutoryOverdue} au titre du RGPD) ; ${counts.extended} prolongée(s).`,
    ...(absence?.active ? ['', `Absence enregistrée jusqu’au ${frDate(`${absence.until}T12:00:00Z`)} (${absence.planned ? 'prévue' : 'imprévue'}).`] : []),
    '',
    'Répondre, ou prolonger (une fois, avant la fin du premier mois, avec la raison communiquée à la personne) : Administration → Demandes d’aide → « Délais des demandes ».',
    'Procédure : R12_SUPPORT_CONTINUITE_PROCEDURE_FR.md (S-1).',
    'Ce message ne contient aucune donnée personnelle : seulement des références et des dates.',
  ].join('\n');
  const subject = `[AccesDirectAide] Délais des demandes : ${counts.overdue} en retard, ${counts.dueSoon} à échéance proche`;
  return { subject, text };
}

/** the (item, threshold, due date) triples already alerted @param {any} db @param {string[]} keys */
async function alertsSent(db, keys) {
  const out = new Set();
  if (!keys.length) return out;
  for (const r of await rowsOf(db, sql`SELECT entity_id AS k, details->>'threshold' AS t, details->>'dueAt' AS d FROM "AuditLog" WHERE action = ${ALERT_ACTION} AND entity = ${ENTITY}
      AND entity_id IN (${list(keys)})`)) out.add(`${r.k}|${r.t}|${r.d}`);
  return out;
}

/**
 * The watchdog step (hourly health check, from WATCH_FROM_HOUR_UTC): counts only in its summary.
 * @param {{ db?: any, env?: Record<string, string | undefined>, now?: Date, send?: (m: any) => Promise<any>, tickets?: boolean }} [o]
 */
export async function runDeadlineWatch({ db = defaultDb, env = process.env, now = new Date(), send = null, tickets } = {}) {
  if (now.getUTCHours() < WATCH_FROM_HOUR_UTC) return { deadlineWatch: 'NOT_YET_TODAY' };
  const items = await listOpenItems(db, { env, now, tickets });
  const counts = deadlineCounts(items);
  const reached = items.filter((i) => i.threshold);
  const done = await alertsSent(db, reached.map((i) => keyOf(i.kind, i.id)));
  const fresh = reached.filter((i) => !done.has(`${keyOf(i.kind, i.id)}|${i.threshold}|${i.dueAt}`));
  const summary = { deadlineWatch: 'RAN', deadlinesOpen: counts.open, deadlinesDueSoon: counts.dueSoon, deadlinesOverdue: counts.overdue, deadlinesStatutoryOverdue: counts.statutoryOverdue,
    deadlineAlertsNew: fresh.length, deadlineDigest: 'NONE' };
  if (!fresh.length) return summary;
  const absence = await readAbsence(db, now).catch(() => null);
  const mail = digestMail(fresh, counts, absence, now);
  const mailer = await import('../_utils/mailer.js');
  const out = await (send || mailer.sendMail)({ to: operatorAddress(env), subject: mail.subject, text: mail.text, category: 'ops-deadline-digest' }).catch(() => null);
  const status = mailer.mailLedgerStatus(out);
  if (status === 'NOT_DELIVERED') return { ...summary, deadlineDigest: 'NOT_DELIVERED' };   // nothing recorded: the next run sends again
  await db.insert(AuditLog).values(fresh.map((i) => ({ action: ALERT_ACTION, actor: 'system', actor_id: 'system', entity: ENTITY, entity_id: keyOf(i.kind, i.id),
    details: { kind: i.kind, threshold: i.threshold, dueAt: i.dueAt, delivery: status } })));
  return { ...summary, deadlineDigest: status === 'TEST_RECORDED' ? 'TEST_RECORDED' : 'SENT' };
}

// ── absence ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** the absence currently recorded (the newest set / cleared row), with whether it is active now @param {any} db @param {Date} now */
export async function readAbsence(db = defaultDb, now = new Date()) {
  const [r] = await rowsOf(db, sql`SELECT action, details AS d, "timestamp" AS at FROM "AuditLog" WHERE entity = ${ABSENCE_ENTITY} AND action IN (${ABSENCE_SET}, ${ABSENCE_CLEARED})
    ORDER BY "timestamp" DESC LIMIT 1`);
  if (!r || r.action !== ABSENCE_SET || !isYmd(r.d?.from) || !isYmd(r.d?.until)) return null;
  const t = now.getTime();
  return { from: r.d.from, until: r.d.until, planned: r.d.planned === true, setAt: r.at, active: t >= startOfDay(r.d.from).getTime() && t <= endOfDay(r.d.until).getTime(),
    upcoming: t < startOfDay(r.d.from).getTime(), ended: t > endOfDay(r.d.until).getTime() };
}

/** the statutory items that would fall due before the operator is back @param {any[]} items @param {string} until */
export function absenceConflicts(items, until) {
  const back = endOfDay(until).getTime() + PLANNED_RETURN_MARGIN_DAYS * DAY;
  const pick = (i) => ({ kind: i.kind, id: i.id, reference: i.reference, category: i.category, dueAt: i.dueAt, extended: i.extended, canExtend: i.canExtend });
  return { blocking: items.filter((i) => i.statutory && Date.parse(i.dueAt) <= back).map(pick), internal: items.filter((i) => !i.statutory && Date.parse(i.dueAt) <= back).map(pick) };
}

/**
 * Record an absence (MFA administrator; journaled). @param {{ from?: unknown, until?: unknown, planned?: unknown }} input
 * @param {string} actor @param {{ db?: any, env?: Record<string, string | undefined>, now?: Date }} [o]
 */
export async function setAbsence(input, actor, { db = defaultDb, env = process.env, now = new Date() } = {}) {
  const from = String(input?.from || ''); const until = String(input?.until || '');
  if (!actor) return bad(401, 'NO_ACTOR', 'Administrateur inconnu.');
  if (!isYmd(from) || !isYmd(until)) return bad(400, 'INVALID_DATES', 'Indiquez les dates de début et de fin (AAAA-MM-JJ).');
  if (typeof input?.planned !== 'boolean') return bad(400, 'PLANNED_REQUIRED', 'Indiquez si l’absence est prévue ou imprévue.');
  if (startOfDay(from) > startOfDay(until)) return bad(400, 'INVALID_RANGE', 'La date de fin précède la date de début.');
  if (endOfDay(until) < now) return bad(400, 'ALREADY_ENDED', 'Cette absence est déjà terminée.');
  if ((startOfDay(until) - startOfDay(from)) / DAY + 1 > MAX_ABSENCE_DAYS) return bad(400, 'TOO_LONG', `Une absence enregistrée dure au plus ${MAX_ABSENCE_DAYS} jours : enregistrez-en une nouvelle ensuite.`);
  if (input.planned === true && startOfDay(from).getTime() < startOfDay(ymd(now)).getTime()) return bad(400, 'PLANNED_IN_PAST', 'Une absence prévue ne commence pas dans le passé : enregistrez-la comme imprévue.');
  const items = await listOpenItems(db, { env, now });
  const conflicts = absenceConflicts(items, until);
  // a planned absence must not leave a received rights request past its due date: extend it (art. 12(3), before the first month ends) or answer it first
  if (input.planned === true && conflicts.blocking.length) {
    return bad(409, 'ABSENCE_CONFLICTS', 'Des demandes de droits arriveraient à échéance pendant l’absence : répondez-y ou prolongez-les d’abord.', { conflicts: conflicts.blocking, internal: conflicts.internal });
  }
  await db.insert(AuditLog).values({ action: ABSENCE_SET, actor, actor_id: actor, entity: ABSENCE_ENTITY, entity_id: 'operator', ip_hash: 'ADMIN_MFA',
    details: { from, until, planned: input.planned === true, dueDuringAbsence: conflicts.blocking.length, internalDueDuringAbsence: conflicts.internal.length } });
  forgetAvailability();
  return { ok: true, absence: await readAbsence(db, now), warnings: conflicts };
}

/** end the recorded absence (journaled) @param {string} actor @param {{ db?: any }} [o] */
export async function clearAbsence(actor, { db = defaultDb } = {}) {
  if (!actor) return bad(401, 'NO_ACTOR', 'Administrateur inconnu.');
  await db.insert(AuditLog).values({ action: ABSENCE_CLEARED, actor, actor_id: actor, entity: ABSENCE_ENTITY, entity_id: 'operator', ip_hash: 'ADMIN_MFA', details: {} });
  forgetAvailability();
  return { ok: true, absence: null };
}

let availabilityCache = { at: 0, value: null };
export function forgetAvailability() { availabilityCache = { at: 0, value: null }; }

/**
 * What the public forms say (no account, no personal data): the absence (dates, planned), the due date of a rights request received now, whether that date
 * falls before the announced return, and whether rights requests are currently overdue (the operator is behind — said, never hidden). Cached 5 minutes.
 * @param {{ db?: any, env?: Record<string, string | undefined>, now?: Date, fresh?: boolean }} [o]
 */
export async function publicAvailability({ db = defaultDb, env = process.env, now = new Date(), fresh = false } = {}) {
  if (!fresh && availabilityCache.value && now.getTime() - availabilityCache.at < 300_000) return { ...availabilityCache.value, dueAt: dueAfterMonths(now, 1).toISOString() };
  const due = dueAfterMonths(now, 1);
  const absence = await readAbsence(db, now).catch(() => null);
  let delayed = false;
  try { delayed = deadlineCounts(await listOpenItems(db, { env, now })).statutoryOverdue > 0; } catch { delayed = false; }
  const value = { absence: absence?.active ? { until: absence.until, planned: absence.planned } : null, dueAt: due.toISOString(),
    dueBeforeReturn: Boolean(absence?.active && due.getTime() < endOfDay(absence.until).getTime()), delayed };
  availabilityCache = { at: now.getTime(), value };
  return value;
}

// ── extension (art. 12(3)) ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** the French notice (the reason is the operator's own words, in French) @param {{ reference: string, receivedAt: string, months: number, dueAt: string, reason: string }} n */
export function extensionNoticeText(n) {
  return `Vous avez adressé une demande à AccesDirectAide (référence ${n.reference}), reçue le ${frDate(n.receivedAt)}.\n\n`
    + `Le règlement général sur la protection des données (article 12, paragraphe 3) nous laisse un mois pour vous répondre. Ce délai est prolongé de ${n.months} mois : `
    + `nous vous répondrons au plus tard le ${frDate(n.dueAt)}.\n\nRaison de cette prolongation : ${n.reason}\n\n`
    + 'Vous pouvez à tout moment adresser une réclamation à la CNIL (www.cnil.fr).';
}

/**
 * Extend one open request (MFA administrator). The person is informed FIRST; no notice taken by the provider → nothing recorded (503).
 * @param {{ kind?: unknown, id?: unknown, months?: unknown, reason?: unknown, informedOtherwise?: unknown }} input
 * @param {string} actor @param {{ db?: any, env?: Record<string, string | undefined>, now?: Date, sendMail?: (m: any) => Promise<any> }} [o]
 */
export async function extendDeadline(input, actor, { db = defaultDb, env = process.env, now = new Date(), sendMail = null } = {}) {
  const kind = String(input?.kind || '').toUpperCase(); const id = String(input?.id || ''); const months = Number(input?.months);
  const reason = String(input?.reason || '').trim().replace(/\s+/g, ' ').slice(0, 1000);
  if (!actor) return bad(401, 'NO_ACTOR', 'Administrateur inconnu.');
  if (!KINDS.includes(kind) || !id) return bad(400, 'INVALID_ITEM', 'Demande inconnue.');
  if (![1, 2].includes(months)) return bad(400, 'INVALID_MONTHS', `La prolongation est d’un ou ${MAX_EXTENSION_MONTHS} mois (RGPD art. 12, paragraphe 3).`);
  if (reason.length < MIN_REASON) return bad(400, 'REASON_REQUIRED', `Indiquez la raison de la prolongation (au moins ${MIN_REASON} caractères) : elle est communiquée à la personne.`);
  const item = (await listOpenItems(db, { env, now })).find((i) => i.kind === kind && i.id === id);
  if (!item) return bad(404, 'NOT_OPEN', 'Demande introuvable ou déjà traitée.');
  if (!item.statutory) return bad(409, 'NOT_STATUTORY', 'Seule une demande de droits (RGPD) a un délai légal à prolonger ; les autres demandes n’ont pas de délai promis.');
  if (item.extended) return bad(409, 'ALREADY_EXTENDED', 'Ce délai a déjà été prolongé.');
  if (now.getTime() > Date.parse(item.firstDueAt)) return bad(409, 'FIRST_MONTH_PASSED', 'Le premier mois est écoulé : la prolongation devait être notifiée avant. Répondez sans attendre.');
  const dueAt = dueAfterMonths(item.receivedAt, 1 + months).toISOString();
  const text = extensionNoticeText({ reference: item.reference, receivedAt: item.receivedAt, months, dueAt, reason });
  const mailer = await import('../_utils/mailer.js');
  const send = sendMail || mailer.sendMail;
  let notice;
  if (kind === 'DSR') {
    const [subject] = await rowsOf(db, sql`SELECT u.id, u.email, u."emailVerifiedAt" AS verified FROM "DSRRequest" d JOIN "CitizenUser" u ON u.id = d."subjectId" WHERE d.id = ${id}`);
    if (!subject?.email || !subject.verified) return bad(409, 'NO_RECIPIENT', 'La personne n’a pas d’adresse e-mail vérifiée : la prolongation ne peut pas lui être notifiée par ce canal. Répondez dans le premier mois.');
    const { citizenMailLanguage } = await import('./mail-language.js');
    const { templates } = await import('../lib/email-service.js');
    const mail = templates.accountNotice('request_extension', await citizenMailLanguage(String(subject.id), db), 'Prolongation du délai de réponse à votre demande - Accès Direct Aide', text);
    notice = mailer.mailLedgerStatus(await send({ to: subject.email, subject: mail.subject, category: 'rights-extension', text: mail.text, ...(mail.html ? { html: mail.html } : {}) }).catch(() => null));
  } else {
    const [row] = await rowsOf(db, sql`SELECT "contactEncrypted" AS c FROM "SupportRequest" WHERE id = ${id}`);
    let contact = '';
    if (row?.c) { const { openText } = await import('../lib/data-keys.js'); try { contact = String(openText(row.c, { purpose: 'support-request', context: `support-contact:${id}` }) || '').trim(); } catch { contact = ''; } }
    if (!contact) return bad(409, 'NO_CONTACT', 'La personne n’a laissé aucun moyen de la joindre : la prolongation ne peut pas lui être notifiée.');
    if (EMAIL_RE.test(contact)) {
      notice = mailer.mailLedgerStatus(await send({ to: contact, subject: 'Prolongation du délai de réponse à votre demande - Accès Direct Aide', category: 'support-extension', text }).catch(() => null));
    } else if (input?.informedOtherwise === true) notice = 'INFORMED_BY_OPERATOR';   // a telephone: the operator read the notice to the person, then confirms
    else return bad(409, 'INFORM_OTHERWISE', 'Le moyen de contact n’est pas une adresse e-mail : lisez l’avis ci-dessous à la personne (téléphone), puis confirmez.', { noticeText: text });
  }
  if (notice === 'NOT_DELIVERED') {
    await db.insert(AuditLog).values({ action: 'REQUEST_DEADLINE_EXTENSION_REFUSED', actor, actor_id: actor, entity: ENTITY, entity_id: keyOf(kind, id), ip_hash: 'ADMIN_MFA', details: { kind, notice } });
    return bad(503, 'NOTICE_NOT_DELIVERED', 'La personne n’a pas pu être informée (e-mail non remis) : le délai n’est pas prolongé. Réessayez quand l’envoi d’e-mails fonctionne.');
  }
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'request-deadline:' + keyOf(kind, id)}))`);
    if ((await extensionsFor(tx, [keyOf(kind, id)])).size) return bad(409, 'ALREADY_EXTENDED', 'Ce délai a déjà été prolongé.');
    if (kind === 'SUPPORT') {
      // the reply channel of a support request: the notice is kept in its thread as a REPLY (sealed, append-only)
      const { addMessage } = await import('./support.js');
      const m = await addMessage(id, { visibility: 'REPLY', body: text }, actor, tx, env);
      if (!m.ok) throw Object.assign(new Error('extension: the reply could not be recorded'), { code: m.code });
    }
    await tx.insert(AuditLog).values({ action: EXTENSION_ACTION, actor, actor_id: actor, entity: ENTITY, entity_id: keyOf(kind, id), ip_hash: 'ADMIN_MFA',
      details: { kind, id, months, firstDueAt: item.firstDueAt, dueAt, reason, notice } });
    forgetAvailability();
    return { ok: true, item: { kind, id, reference: item.reference, firstDueAt: item.firstDueAt, dueAt, months, notice } };
  });
}

/** for the person's own view of a DSR (delete-account): the due date, extended or not, and the reason given @param {any} db @param {string} id @param {Date | string} receivedAt */
export async function personDeadline(db, id, receivedAt, now = new Date()) {
  const e = (await extensionsFor(db, [keyOf('DSR', id)])).get(keyOf('DSR', id));
  const d = deadlineOf(receivedAt, e, now);
  return { dueAt: d.dueAt, ...(d.extended ? { extended: true, extensionReason: e.reason } : {}) };
}

/** the DSR admin lists: each row's deadline, extension included @param {any} db @param {{ id: string, createdAt: any }[]} rows @param {Date} [now] */
export async function dsrDeadlines(db, rows, now = new Date()) {
  const ext = await extensionsFor(db, rows.map((r) => keyOf('DSR', r.id)));
  return rows.map((r) => { const d = deadlineOf(r.createdAt, ext.get(keyOf('DSR', r.id)), now); return { dueAt: d.dueAt, overdue: d.overdue, daysLeft: d.dueAt ? Math.ceil((Date.parse(d.dueAt) - now.getTime()) / DAY) : null, ...(d.extended ? { extended: true } : {}) }; });
}
