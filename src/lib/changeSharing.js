// @ts-check
/**
 * R12.1 D1-§11B-13 — CITIZEN-SELECTED CHANGE SHARING, a bounded LAB prototype (capability `citizen.change_sharing`, never openable by a switch).
 * The person tells ONE organisation that follows her (one case at a time — never a broadcast, never a file federation) that something changed, by picking
 * up to MAX_CHANGES codes of this closed list. Nothing else travels: no free text, no document, no date, no detail — she never has to tell her story again
 * (« no forced repetition of trauma »), and no sensitive category exists in the list (no health, disability, violence, justice, residence or child code).
 * The organisation receives a task per code (« La personne signale : … ») and may ask her only what it needs, if she wants to answer.
 * Pressure / coercion: only the person can start it (no professional action asks for it, and nothing records that she chose not to share); she sees the
 * exact preview before sending, must confirm it, and can withdraw a change while it is still open (a change already read cannot be « un-read »).
 */
export const CHANGE_CODES = Object.freeze(['ADDRESS', 'CONTACT_DETAILS', 'HOUSEHOLD', 'INCOME', 'WORK_SITUATION', 'HOUSING_SITUATION', 'AVAILABILITY']);
export const MAX_CHANGES = 3;
export const CHANGE_TASK_PREFIX = 'CITIZEN_CHANGE_';
/** @param {string} code */
export const changeTaskType = (code) => `${CHANGE_TASK_PREFIX}${code}`;

/**
 * @param {unknown} input @returns {{ ok: true, changes: string[] } | { ok: false, code: string }}
 */
export function readChanges(input) {
  const o = input && typeof input === 'object' && !Array.isArray(input) ? /** @type {Record<string, unknown>} */ (input) : {};
  const list = o.changes;
  if (!Array.isArray(list) || !list.length || list.length > MAX_CHANGES || new Set(list).size !== list.length) return { ok: false, code: 'INVALID_CHANGES' };
  if (list.some((c) => typeof c !== 'string' || !CHANGE_CODES.includes(c))) return { ok: false, code: 'INVALID_CHANGES' };
  if (o.confirm !== true) return { ok: false, code: 'PREVIEW_NOT_CONFIRMED' };
  return { ok: true, changes: /** @type {string[]} */ (list) };
}
