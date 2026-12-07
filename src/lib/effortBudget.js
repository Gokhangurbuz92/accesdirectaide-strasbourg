// @ts-check
/**
 * R12.1 D1-§11B-17 (GPT:O013) — « Mon rythme »: an administrative EFFORT BUDGET the person chooses for her own Mon Parcours steps. PURE and browser-only:
 * the choice lives in the page (nothing is sent, stored or inferred), so no new processing of personal data exists.
 *
 *   - preferred rhythm: how many steps at a time (1, 2 or 3) and an indicative session length (10, 20 or 30 minutes) — the person's choice, never a
 *     measure of her capacity: no diagnosis, no « fatigue », no score is derived from it, and nothing about her is concluded from the choice;
 *   - chunked tasks: only the next chunk is shown as « maintenant », the rest stays visible as « ensuite » (nothing is hidden or removed);
 *   - clear urgent deadlines: EVERY official deadline (ParcoursItem.dueDate, the one shown with its official fiche) of an open step is listed with its
 *     date, whatever the chunk — overdue / within URGENT_DAYS marked « urgent » — so a budget can never hide a deadline;
 *   - adjustable order: the person moves a step up or down (her order wins over the default order of planOverview);
 *   - human help: always offered (HumanHelpBlock directory), never conditioned on the choice;
 *   - no sanction: the plan never says that a delay is penalised; the texts are reviewed by tests (no « sanction », « radiation », « pénalité »).
 */
import { planOverview } from './parcoursFollowup.js';

export const STEPS_PER_SESSION = Object.freeze([1, 2, 3]);
export const SESSION_MINUTES = Object.freeze([10, 20, 30]);
export const URGENT_DAYS = 14;
/** the only inputs of the budget: nothing else (no reason, no health or capacity field) is accepted */
export const BUDGET_KEYS = Object.freeze(['perSession', 'minutes', 'order']);

/** @param {string} a YYYY-MM-DD @param {string} b YYYY-MM-DD */
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);

/**
 * a budget kept only to its known keys and values (anything else is dropped, never stored)
 * @param {unknown} raw @returns {{ perSession: number, minutes: number, order: string[] }}
 */
export function readBudget(raw) {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? /** @type {Record<string, any>} */ (raw) : {};
  return {
    perSession: STEPS_PER_SESSION.includes(o.perSession) ? o.perSession : 1,
    minutes: SESSION_MINUTES.includes(o.minutes) ? o.minutes : 20,
    order: Array.isArray(o.order) ? [...new Set(o.order.filter((/** @type {unknown} */ x) => typeof x === 'string'))] : [],
  };
}

/**
 * @param {import('./parcoursFollowup.js').PlanItem[]} items the person's steps
 * @param {unknown} budget
 * @param {string} today YYYY-MM-DD (Paris day)
 * @returns {{ now: any[], later: any[], deadlines: { id: string, title?: string, date: string, days: number, urgent: boolean, overdue: boolean }[], minutes: number, perSession: number }}
 */
export function effortPlan(items, budget, today) {
  const b = readBudget(budget);
  const base = planOverview(items, today).ordered;
  const pos = new Map(b.order.map((id, i) => [id, i]));
  const ordered = [...base].sort((x, y) => (pos.has(x.id) ? /** @type {number} */ (pos.get(x.id)) : Infinity) - (pos.has(y.id) ? /** @type {number} */ (pos.get(y.id)) : Infinity));
  const deadlines = base.filter((i) => typeof i.dueDate === 'string' && i.dueDate)
    .map((i) => { const date = String(i.dueDate).slice(0, 10); const d = daysBetween(today, date); return { id: i.id, title: i.title, date, days: d, overdue: d < 0, urgent: d <= URGENT_DAYS }; })
    .sort((x, y) => x.date.localeCompare(y.date));
  return { now: ordered.slice(0, b.perSession), later: ordered.slice(b.perSession), deadlines, minutes: b.minutes, perSession: b.perSession };
}

/**
 * move one step up (-1) or down (+1) in the person's order; returns the new order (ids of the open steps, complete)
 * @param {string[]} currentIds the ids in the order shown @param {string} id @param {-1 | 1} delta @returns {string[]}
 */
export function moveStep(currentIds, id, delta) {
  const list = [...currentIds];
  const i = list.indexOf(id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= list.length) return list;
  [list[i], list[j]] = [list[j], list[i]];
  return list;
}
