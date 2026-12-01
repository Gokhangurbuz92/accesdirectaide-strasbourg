// @ts-check
/**
 * R11-E (directive 03 §3.2, §3.5) — « Mon plan d'action »: the coded follow-up a person keeps on each of their Mon Parcours steps, stored in
 * "ParcoursItem"."planStep".followup (no migration). Constants and PURE helpers shared by the server (api/lib/parcours-followup.js validates what is
 * stored) and the screens (src/components/parcours/*). Every value is a CODE translated on screen: no free text, nothing that names a person, a health
 * fact or another sensitive category (the step itself is a code of the reviewed list, api/lib/parcours-step-types.js).
 * Three kinds of dates are never mixed: an OFFICIAL deadline (ParcoursItem.dueDate, only with its official fiche), an ESTIMATE someone gave the person
 * (`expectedBy`), and the person's own REMINDER (`remindOn`). A step is « déposée » only on the person's own confirmation (`submittedOn`).
 * Nothing here states, decides or predicts a right.
 */

export const FOLLOWUP_PRIORITIES = Object.freeze(['HIGH', 'MEDIUM', 'LOW']);
/** who has to act now — never a person's name */
export const FOLLOWUP_ACTORS = Object.freeze(['ME', 'ORGANISATION', 'HELPER', 'PROFESSIONAL']);
/** what the person is waiting for */
export const FOLLOWUP_AWAITING = Object.freeze(['NOTHING', 'DECISION', 'DOCUMENT_REQUEST', 'APPOINTMENT', 'PAYMENT', 'ANSWER']);
export const FOLLOWUP_DOCUMENTS = Object.freeze(['NOT_CHECKED', 'MISSING', 'READY']);
/** how the person does the step: the same plan carries across online, in person, phone, post and assisted routes */
export const FOLLOWUP_CHANNELS = Object.freeze(['ONLINE', 'IN_PERSON', 'PHONE', 'POST', 'WITH_HELPER']);
/** what blocks the step (several at once) */
export const FOLLOWUP_OBSTACLES = Object.freeze(['DOCUMENTS_MISSING', 'NO_INTERNET', 'NO_DEVICE', 'LANGUAGE', 'HARD_TO_UNDERSTAND', 'CANNOT_REACH', 'TRANSPORT', 'WAITING_LONG', 'COST']);
/** the date keys (YYYY-MM-DD) */
export const FOLLOWUP_DATE_KEYS = Object.freeze(['remindOn', 'expectedBy', 'submittedOn']);
/** the keys a person may send (a key set to null clears it) */
export const FOLLOWUP_INPUT_KEYS = Object.freeze(['priority', 'whoActs', 'awaiting', 'documents', 'channel', 'obstacles', 'remindOn', 'expectedBy', 'submittedOn', 'helpWanted']);

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
/** a real calendar day between 2000 and 2100, as YYYY-MM-DD, or null @param {unknown} v */
export function followupDay(v) {
  if (typeof v !== 'string') return null;
  const m = DAY.exec(v);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 2000 || y > 2100) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? v : null;
}

/** @typedef {{ priority?: string, whoActs?: string, awaiting?: string, documents?: string, channel?: string, obstacles?: string[], remindOn?: string, expectedBy?: string, submittedOn?: string, helpWanted?: boolean }} Followup */

/**
 * Read a stored follow-up defensively: only the valid parts; null when nothing valid is left.
 * @param {unknown} raw @returns {Followup | null}
 */
export function readFollowup(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = /** @type {Record<string, any>} */ (raw);
  /** @type {Followup} */ const out = {};
  if (FOLLOWUP_PRIORITIES.includes(o.priority)) out.priority = o.priority;
  if (FOLLOWUP_ACTORS.includes(o.whoActs)) out.whoActs = o.whoActs;
  if (FOLLOWUP_AWAITING.includes(o.awaiting)) out.awaiting = o.awaiting;
  if (FOLLOWUP_DOCUMENTS.includes(o.documents)) out.documents = o.documents;
  if (FOLLOWUP_CHANNELS.includes(o.channel)) out.channel = o.channel;
  if (Array.isArray(o.obstacles)) {
    const obs = [...new Set(o.obstacles.filter((/** @type {unknown} */ x) => typeof x === 'string' && FOLLOWUP_OBSTACLES.includes(x)))];
    if (obs.length) out.obstacles = /** @type {string[]} */ (obs);
  }
  for (const k of FOLLOWUP_DATE_KEYS) { const d = followupDay(o[k]); if (d) /** @type {any} */ (out)[k] = d; }
  if (o.helpWanted === true) out.helpWanted = true;
  return Object.keys(out).length ? out : null;
}

/** today as YYYY-MM-DD in Europe/Paris (the person's calendar), from a given instant @param {Date} [now] */
export function parisDay(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** @typedef {{ id: string, title?: string, stepType?: string | null, status: string, closure?: string | null, dueDate?: string | null, dueSourceUrl?: string | null, followup?: Followup | null, dependsOn?: { id: string, done: boolean } | null, waiting?: boolean }} PlanItem */

const DONE = ['DECISION_POSITIVE', 'DECISION_NEGATIVE', 'CLOSED'];
const PRIORITY_RANK = { HIGH: 0, MEDIUM: 1, LOW: 2 };

/**
 * The dated marks of a step, each with its kind — never mixed: `official` (deadline with its official fiche), `estimate` (a date someone gave the
 * person), `reminder` (the person's own), `submitted` (the person confirmed they submitted it). @param {PlanItem} item
 * @returns {{ kind: 'official' | 'estimate' | 'reminder' | 'submitted', date: string, source?: string }[]}
 */
export function datedMarks(item) {
  const out = [];
  if (item.dueDate && item.dueSourceUrl) out.push({ kind: /** @type {const} */ ('official'), date: String(item.dueDate).slice(0, 10), source: String(item.dueSourceUrl) });
  const f = item.followup || {};
  if (f.expectedBy) out.push({ kind: /** @type {const} */ ('estimate'), date: f.expectedBy });
  if (f.remindOn) out.push({ kind: /** @type {const} */ ('reminder'), date: f.remindOn });
  if (f.submittedOn) out.push({ kind: /** @type {const} */ ('submitted'), date: f.submittedOn });
  return out;
}

/**
 * The plan view: open steps ordered by the person's priority, then the nearest date; what the person must do now; what they wait for; reminders due;
 * steps with obstacles; and what is left unresolved (a step given up, an unknown outcome, an unfavourable answer). Pure: `today` is given.
 * @param {PlanItem[]} items @param {string} today YYYY-MM-DD
 */
export function planOverview(items, today) {
  const list = Array.isArray(items) ? items : [];
  const open = list.filter((i) => !DONE.includes(i.status));
  const nearest = (/** @type {PlanItem} */ i) => datedMarks(i).filter((m) => m.kind !== 'submitted').map((m) => m.date).sort()[0] || '9999-12-31';
  const rank = (/** @type {PlanItem} */ i) => /** @type {Record<string, number>} */ (PRIORITY_RANK)[i.followup?.priority || 'MEDIUM'] ?? 1;
  const ordered = [...open].sort((a, b) => rank(a) - rank(b) || nearest(a).localeCompare(nearest(b)) || String(a.id).localeCompare(String(b.id)));
  const awaitingOrg = (/** @type {PlanItem} */ i) => ['SUBMITTED', 'WAITING_ORGANIZATION'].includes(i.status) || (i.followup?.whoActs && i.followup.whoActs !== 'ME') || (i.followup?.awaiting && i.followup.awaiting !== 'NOTHING');
  return {
    ordered,
    toDo: ordered.filter((i) => !i.waiting && !awaitingOrg(i)),
    awaiting: ordered.filter((i) => awaitingOrg(i)),
    remindersDue: ordered.filter((i) => i.followup?.remindOn && i.followup.remindOn <= today),
    blocked: ordered.filter((i) => (i.followup?.obstacles || []).length > 0 || i.followup?.helpWanted === true),
    unresolved: list.filter((i) => i.status === 'DECISION_NEGATIVE' || (i.status === 'CLOSED' && (i.closure === 'ABANDONED' || i.closure === 'OUTCOME_UNKNOWN'))),
    done: list.filter((i) => DONE.includes(i.status)),
  };
}
