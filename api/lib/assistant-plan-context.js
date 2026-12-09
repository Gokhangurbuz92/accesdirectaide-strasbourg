// @ts-check
/**
 * D17 (owner decision 09/12/2026; AIPD extension AIPD-EXT-D17-PLAN v1.0, § 2, § 8 V2) — « Utiliser mon plan (Mon Parcours) » in the citizen assistant.
 *
 * The browser of a signed-in person may attach, when she ticks the box (off by default, per conversation, never remembered by the server), a MINIMISED
 * view of her own Mon Parcours: for each OPEN step only { code: the step type of the reviewed closed list, status: its self-declared state }. The server
 * NEVER reads Mon Parcours for the assistant; it re-validates what it receives here and keeps nothing:
 *   - closed: the capability ai.citizen_plan_context (closed by default, outside the AIPD) AND citizen.parcours AND ai.citizen_assistant must be open,
 *     otherwise the request is refused (400 PLAN_CONTEXT_NOT_OPEN) before anything is read or sent;
 *   - shape: a list of at most PLAN_MAX_ITEMS objects; anything else is refused (400 invalid_context);
 *   - items: a code of the reviewed list (STEP_TYPE_CODE_RE, then membership) and an OPEN state (allow-list) — any other item is dropped, any other field
 *     (note, title, date, structure, free text…) is dropped. The model receives the code and the list's own French label (derived from the code).
 * The due date is NOT transmitted: its form (a range) is decision D3 of the AIPD extension, not taken.
 * Nothing of the plan reaches a log, a metric or the feedback (tests/unit/d17-assistant-plan-context.test.js).
 */
import { capabilityOpen } from '../_utils/capabilities.js';
import { STEP_TYPE_CODE_RE, stepTypeOf } from './parcours-step-types.js';

export const PLAN_CONTEXT_CAPABILITY = 'ai.citizen_plan_context';
export const PLAN_CONTEXT_NOT_OPEN = 'PLAN_CONTEXT_NOT_OPEN';
export const PLAN_MAX_ITEMS = 20;
/** the open states of PARCOURS_STATUSES (api/_services/mon-espace.js) — CLOSED, DECISION_POSITIVE and DECISION_NEGATIVE end a step and are never sent */
export const PLAN_OPEN_STATUSES = Object.freeze(['NOT_STARTED', 'IN_PROGRESS', 'DOCUMENTS_REQUIRED', 'READY', 'SUBMITTED', 'WAITING_ORGANIZATION', 'ADDITIONAL_INFORMATION']);

/** may a plan be attached in this environment @param {Record<string, string | undefined>} [envVars] */
export function planContextOpen(envVars = process.env) {
  return capabilityOpen(PLAN_CONTEXT_CAPABILITY, envVars) && capabilityOpen('citizen.parcours', envVars) && capabilityOpen('ai.citizen_assistant', envVars);
}

/**
 * The plan the model may see, rebuilt from the allow-list only.
 * @param {unknown} raw @returns {{ ok: true, plan: Array<{ code: string, status: string, label: string }> } | { ok: false }}
 */
export function sanitizePlanContext(raw) {
  if (!Array.isArray(raw) || raw.length > PLAN_MAX_ITEMS) return { ok: false };
  /** @type {Array<{ code: string, status: string, label: string }>} */
  const plan = [];
  const seen = new Set();
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const { code, status } = /** @type {Record<string, unknown>} */ (item);
    if (typeof code !== 'string' || !STEP_TYPE_CODE_RE.test(code) || typeof status !== 'string' || !PLAN_OPEN_STATUSES.includes(status)) continue;
    const type = stepTypeOf(code);
    if (!type) continue;
    const key = `${code}:${status}`;
    if (seen.has(key)) continue;
    seen.add(key);
    plan.push({ code, status, label: type.label });
  }
  return { ok: true, plan };
}

/** the instruction added to the system prompt only when a valid plan is attached (the grounding rules of the assistant stay unchanged) */
export const PLAN_SYSTEM_INSTRUCTION = [
  'Si planPersonnelReadOnly est fourni, c est le suivi personnel que la personne tient elle-meme dans Mon Parcours : des types d etape et des etats qu elle a declares.',
  'Ce plan n est ni une decision, ni une preuve, ni une demande deposee : ne le presente jamais comme tel et ne le modifie jamais.',
  'Utilise-le seulement pour situer ta reponse ; les informations viennent toujours exclusivement des verifiedRecords fournis, avec leurs sourceId.',
  'Ne deduis jamais du plan un droit, une eligibilite, un montant ou un delai : seul l organisme concerne decide.',
].join('\n');
