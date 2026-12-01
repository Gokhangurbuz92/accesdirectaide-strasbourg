// @ts-check
/**
 * R11-E (directive 03 §3.2, §3.5; capability citizen.action_plan) — what a person may send as the follow-up of ONE of their Mon Parcours steps, checked
 * here before any database access. Strict: a plain object, only FOLLOWUP_INPUT_KEYS (+ `confirmSubmitted`, `dependsOnItemId`), every value a code of the
 * closed lists of src/lib/parcoursFollowup.js or a real calendar day; a key set to null clears it. No free text is ever accepted.
 *   submittedOn   « I submitted it » is recorded only with `confirmSubmitted: true` in the same request (directive 03 §3.5: never « déposé » without the
 *                 person's confirmation); ADA never submits anything itself.
 *   dependsOnItemId  another step of the SAME person (ownership and loops are checked by the service with the database) — stored at planStep top level.
 */
import { FOLLOWUP_ACTORS, FOLLOWUP_AWAITING, FOLLOWUP_CHANNELS, FOLLOWUP_DATE_KEYS, FOLLOWUP_DOCUMENTS, FOLLOWUP_INPUT_KEYS, FOLLOWUP_OBSTACLES, FOLLOWUP_PRIORITIES,
  followupDay, readFollowup } from '../../src/lib/parcoursFollowup.js';

const ITEM_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const plain = (/** @type {unknown} */ v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const refuse = (/** @type {string} */ code, /** @type {string} */ field) => ({ ok: /** @type {const} */ (false), code, field });
/** @type {Record<string, readonly string[]>} */
const ENUMS = { priority: FOLLOWUP_PRIORITIES, whoActs: FOLLOWUP_ACTORS, awaiting: FOLLOWUP_AWAITING, documents: FOLLOWUP_DOCUMENTS, channel: FOLLOWUP_CHANNELS };

/**
 * @param {unknown} input the request's `followup` object @param {{ confirmSubmitted?: unknown, dependsOnItemId?: unknown }} [extra]
 * @returns {{ ok: true, set: Record<string, any>, clear: string[], dependsOnItemId?: string | null } | { ok: false, code: string, field: string }}
 */
export function validateFollowupInput(input, extra = {}) {
  if (!plain(input)) return refuse('INVALID_FOLLOWUP', 'followup');
  const o = /** @type {Record<string, any>} */ (input);
  const keys = Object.keys(o);
  if (!keys.length && extra.dependsOnItemId === undefined) return refuse('INVALID_FOLLOWUP', 'followup');
  const unknown = keys.find((k) => !FOLLOWUP_INPUT_KEYS.includes(k));
  if (unknown !== undefined) return refuse('INVALID_FOLLOWUP', 'key');
  /** @type {Record<string, any>} */ const set = {}; const clear = keys.filter((k) => o[k] === null);
  for (const k of keys) {
    const v = o[k];
    if (v === null) continue;
    if (ENUMS[k]) { if (typeof v !== 'string' || !ENUMS[k].includes(v)) return refuse('INVALID_FOLLOWUP', k); set[k] = v; continue; }
    if (k === 'obstacles') {
      if (!Array.isArray(v) || v.length > FOLLOWUP_OBSTACLES.length || v.some((x) => typeof x !== 'string' || !FOLLOWUP_OBSTACLES.includes(x))) return refuse('INVALID_FOLLOWUP', k);
      if (v.length) set.obstacles = [...new Set(v)]; else clear.push('obstacles');
      continue;
    }
    if (k === 'helpWanted') { if (typeof v !== 'boolean') return refuse('INVALID_FOLLOWUP', k); if (v) set.helpWanted = true; else clear.push('helpWanted'); continue; }
    if (FOLLOWUP_DATE_KEYS.includes(k)) { const d = followupDay(v); if (!d) return refuse('INVALID_FOLLOWUP', k); set[k] = d; }
  }
  if (set.submittedOn && extra.confirmSubmitted !== true) return refuse('SUBMISSION_CONFIRMATION_REQUIRED', 'submittedOn');
  /** @type {{ ok: true, set: Record<string, any>, clear: string[], dependsOnItemId?: string | null }} */
  const out = { ok: true, set, clear: [...new Set(clear)] };
  if (extra.dependsOnItemId !== undefined) {
    if (extra.dependsOnItemId === null) out.dependsOnItemId = null;
    else if (typeof extra.dependsOnItemId === 'string' && ITEM_ID.test(extra.dependsOnItemId)) out.dependsOnItemId = extra.dependsOnItemId;
    else return refuse('INVALID_FOLLOWUP', 'dependsOnItemId');
  }
  return out;
}

/**
 * The follow-up after a change: the keys set replace the former ones, the keys cleared go, everything else stays. null when nothing is left.
 * @param {unknown} current the stored planStep.followup @param {{ set?: Record<string, any>, clear?: string[] }} change @returns {Record<string, any> | null}
 */
export function mergeFollowup(current, change) {
  /** @type {Record<string, any>} */ const out = { ...(readFollowup(current) || {}) };
  for (const k of change.clear || []) delete out[k];
  Object.assign(out, change.set || {});
  return readFollowup(out);
}
