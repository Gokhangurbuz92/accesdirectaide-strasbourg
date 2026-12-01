// @ts-check
/**
 * R11 phase B — WHERE the narrative of the case work lives (meeting summaries, contact summaries, goal wordings, citizen comments, task details, notes,
 * closing messages). Binding design input: CONTROL/master/completion/LEGAL_READINESS_2026-12-01/HDS_APPLICABILITY_AND_PROVIDER_EVIDENCE_MATRIX.md row 12
 * (« port notes/reports to the HDS service before any ESSMS opening ») and PROFESSIONAL_SECRECY_AND_DATA_SHARING_MATRIX.md.
 *
 *   mode « sealed-row » — LAB only (VERCEL_ENV neither production nor preview): the text is sealed by ADA (api/lib/data-keys.ts, purpose « case-note »,
 *                         context « case:<caseId> », the convention of docs/adr/R11-0066-casework-allocation-schema.md) into the `…Sealed` column of the
 *                         0066 row. Synthetic data only. This is the « legacy pattern » that keeps the LAB journeys and tests meaningful.
 *   mode « hds »        — deployed, and the module `pro.case_management` is PORTED (api/_utils/hds-gateway.js HDS_MODULES) and the gateway is ready: the
 *                         main application NEVER receives or stores a narrative. The browser writes / reads it at the HDS service
 *                         (services/hds/src/casework.js) with a single-use ticket bound to ONE case (pro: `procase:<case>:<structure>:<person>`,
 *                         person: `procasecit:<case>:<structure>:<person>`), issued by /api/pro/hds-ticket and /api/citizen/hds-ticket after the case
 *                         access rule of this application. The 0066 rows keep codes, dates and ids only; a NOT NULL sealed column (ProCaseGoal.labelSealed)
 *                         receives a sealed SENTINEL that says « the wording is at the HDS service » (no narrative).
 *   mode « refused »    — deployed without the ported module or the ready gateway: nothing narrative is read or written (fail closed, 503).
 *
 * The narrative reference (`ref`) names the HDS record of a row: `contact:<id>`, `goal:<goalKey>:<version>`, `goalc:<goalKey>:<version>`, `task:<id>`,
 * `note:<id>`, `closure:<episodeId>`. It is an identifier, never content.
 */
import { openText, sealText } from '../lib/data-keys.js';
import { hdsGatewayState, hdsModuleReady, isDeployed } from '../_utils/hds-gateway.js';

export const NARRATIVE_CAPABILITY = 'pro.case_management';
export const NARRATIVE_AT_HDS = 'NARRATIVE_AT_HDS';
export const NARRATIVE_REFUSED = 'PROTECTED_STORE_REFUSED';
export const NARRATIVE_AT_HDS_MESSAGE = 'Ce texte est conservé chez l’hébergeur certifié pour les données de santé : il n’est pas enregistré par ce service.';
export const NARRATIVE_REFUSED_MESSAGE = 'Le stockage protégé du suivi n’est pas disponible sur ce service : aucun texte n’a été lu ni enregistré.';
/** sealed in a NOT NULL column when the wording lives at the HDS service — never shown, never a narrative */
export const HDS_SENTINEL = '\u0000ada:narrative-at-hds';
export const REF_PATTERN = /^(contact|goal|goalc|task|note|closure):[A-Za-z0-9-]{8,64}(:[1-9][0-9]{0,4})?$/;

/**
 * @param {Record<string, string | undefined>} [env]
 * @returns {{ mode: 'sealed-row' | 'hds' | 'refused', ok: boolean, reason: string | null, origin: string | null }}
 */
export function narrativeState(env = process.env) {
  if (!isDeployed(env)) return { mode: 'sealed-row', ok: true, reason: null, origin: null };
  if (!hdsModuleReady(NARRATIVE_CAPABILITY)) return { mode: 'refused', ok: false, reason: 'HDS_MODULE_NOT_PORTED', origin: null };
  const gw = hdsGatewayState(env);
  if (!gw.ready) return { mode: 'refused', ok: false, reason: gw.reason, origin: null };
  return { mode: 'hds', ok: true, reason: null, origin: gw.origin };
}

const ctxOf = (/** @type {string} */ caseId) => ({ purpose: /** @type {const} */ ('case-note'), context: `case:${caseId}` });

/**
 * The value to store for an OPTIONAL narrative column (or a refusal). sealed-row: the sealed text (null when empty); hds: a text is refused (the browser
 * sends it to the HDS service), an empty one gives null; refused: any text is refused.
 * @param {string} caseId @param {unknown} text @param {Record<string, string | undefined>} [env]
 * @returns {{ ok: true, value: string | null } | { ok: false, status: number, code: string, message: string }}
 */
export function narrativeColumn(caseId, text, env = process.env) {
  const s = narrativeState(env);
  const t = String(text ?? '').trim();
  if (!t) return { ok: true, value: null };
  if (s.mode === 'sealed-row') return { ok: true, value: sealText(t, ctxOf(caseId)) };
  if (s.mode === 'hds') return { ok: false, status: 422, code: NARRATIVE_AT_HDS, message: NARRATIVE_AT_HDS_MESSAGE };
  return { ok: false, status: 503, code: NARRATIVE_REFUSED, message: NARRATIVE_REFUSED_MESSAGE };
}

/**
 * The value of a REQUIRED narrative column (ProCaseGoal.labelSealed). hds: the sentinel (the wording itself goes to the HDS service, keyed by `ref`).
 * @param {string} caseId @param {unknown} text @param {Record<string, string | undefined>} [env]
 * @returns {{ ok: true, value: string } | { ok: false, status: number, code: string, message: string }}
 */
export function requiredNarrativeColumn(caseId, text, env = process.env) {
  const s = narrativeState(env);
  const t = String(text ?? '').trim();
  if (s.mode === 'hds') return t ? { ok: false, status: 422, code: NARRATIVE_AT_HDS, message: NARRATIVE_AT_HDS_MESSAGE } : { ok: true, value: sealText(HDS_SENTINEL, ctxOf(caseId)) };
  if (s.mode === 'refused') return { ok: false, status: 503, code: NARRATIVE_REFUSED, message: NARRATIVE_REFUSED_MESSAGE };
  if (!t) return { ok: false, status: 400, code: 'TEXT_REQUIRED', message: 'Le texte est obligatoire.' };
  return { ok: true, value: sealText(t, ctxOf(caseId)) };
}

/**
 * What a stored value shows: the text (sealed-row), `null` with `atHds` (the sentinel, or any row in hds mode), never the sealed value itself.
 * @param {string} caseId @param {string | null | undefined} stored @param {Record<string, string | undefined>} [env]
 * @returns {{ text: string | null, atHds: boolean }}
 */
export function openNarrative(caseId, stored, env = process.env) {
  const s = narrativeState(env);
  if (s.mode !== 'sealed-row') return { text: null, atHds: s.mode === 'hds' };
  if (!stored) return { text: null, atHds: false };
  let t = null;
  try { t = String(stored).startsWith('v2:') ? openText(String(stored), ctxOf(caseId)) : null; } catch { t = null; }   // a value of another case or key never opens (and never breaks the page)
  if (t === HDS_SENTINEL) return { text: null, atHds: true };
  return { text: t, atHds: false };
}

/** the refusal body of a narrative store that is not available here @param {Record<string, string | undefined>} [env] */
export function narrativeRefusal(env = process.env) {
  const s = narrativeState(env);
  return s.ok ? null : { ok: false, status: 503, code: NARRATIVE_REFUSED, message: NARRATIVE_REFUSED_MESSAGE };
}
