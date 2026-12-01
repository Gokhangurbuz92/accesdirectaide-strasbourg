/**
 * R11 phase D (owner programme 01/12/2026, addendum 02 §4, register D2-§4-01…05) — the ONE catalogue of the actions a structure takes on an appointment
 * REQUEST, shared by the server (validation, api/_services/rdv-request-actions.js) and the screens (src/components/rdv/RequestActionsPanel.jsx,
 * « Mes rendez-vous »). It extends the R44 refusal list (NOT_SUITABLE, NO_CAPACITY, OTHER — api/_services/rdv-requests.js REFUSAL_REASONS and
 * src/lib/refusalReasons.js): same codes, same meaning, more reasons; no second list that could diverge (PHASE_A_CODE_BASELINE § 9 D4).
 *
 * Rules (validated server-side, the screen only helps):
 *   - REFUSE needs a structured reason AND a standard citizen explanation allowed for that reason. OTHER (or a reason the professional marks « the
 *     standard sentence is not enough ») also needs a short additional explanation, stored SEALED (AppointmentRequestAction.citizenExtraSealed).
 *   - REQUEST_CLARIFICATION needs a standard question code; OTHER needs a sealed additional text.
 *   - The internal note is separate (internalNoteSealed), never shown to the person, never in a notice, a log or an analytics event.
 *   - REQUEST_CLARIFICATION, REASSIGN_INTERNAL, PROPOSE_SLOT and PROPOSE_TRANSFER are NOT refusals (they never count as one in any indicator).
 * French is the source text; the five other languages are in src/i18n/locales/<lang>/booking.json (keys booking:request.*), comprehension aids.
 * Nothing here is health, social or personal detail: the sentences describe the structure's answer, never the person.
 */

export const REQUEST_ACTION_KINDS = Object.freeze(['ACCEPT', 'REASSIGN_INTERNAL', 'PROPOSE_TRANSFER', 'REQUEST_CLARIFICATION', 'PROPOSE_SLOT', 'REFUSE']);
/** the kinds that are never a refusal (D2-§4-05) */
export const NOT_A_REFUSAL = Object.freeze(['ACCEPT', 'REASSIGN_INTERNAL', 'PROPOSE_TRANSFER', 'REQUEST_CLARIFICATION', 'PROPOSE_SLOT']);

/**
 * reason → the standard explanations the person may read (French source). The first one is the default the screen preselects.
 * @type {Readonly<Record<string, Readonly<Record<string, string>>>>}
 */
export const REFUSAL_CATALOGUE = Object.freeze({
  NOT_SUITABLE: Object.freeze({
    NOT_SUITABLE_DIRECTORY: 'La structure indique que cette demande ne relève pas de ses services. Vous pouvez chercher une autre structure dans l’annuaire.',
    NOT_SUITABLE_ORIENTATION: 'Cette demande ne relève pas des services de la structure. Une autre structure peut mieux vous aider : demandez une orientation à un service social.',
  }),
  NO_CAPACITY: Object.freeze({
    NO_CAPACITY_OTHER_SLOT: 'La structure ne peut pas recevoir cette demande à ce créneau. Vous pouvez demander un autre créneau.',
    NO_CAPACITY_LATER: 'La structure n’a plus de place pour ce service en ce moment. Vous pouvez refaire une demande plus tard ou vous inscrire sur la liste d’attente si elle est proposée.',
  }),
  OUT_OF_TERRITORY: Object.freeze({
    OUT_OF_TERRITORY_LOCAL: 'La structure n’intervient pas pour votre lieu de résidence. Vous pouvez chercher une structure proche de chez vous dans l’annuaire.',
  }),
  ALREADY_SUPPORTED: Object.freeze({
    ALREADY_SUPPORTED_CONTACT: 'La structure indique qu’un accompagnement est déjà en cours pour cette démarche. Vous pouvez contacter la personne qui vous suit déjà.',
  }),
  DUPLICATE_REQUEST: Object.freeze({
    DUPLICATE_KEEP_OTHER: 'Vous avez déjà une autre demande en cours pour ce service. Cette demande-ci est close ; l’autre reste valable.',
  }),
  SERVICE_UNAVAILABLE: Object.freeze({
    SERVICE_UNAVAILABLE_LATER: 'Ce service est momentanément indisponible. Vous pouvez refaire une demande plus tard ou contacter la structure.',
  }),
  OTHER: Object.freeze({
    OTHER_CONTACT: 'La structure ne peut pas donner suite à cette demande. Vous pouvez la contacter pour en savoir plus.',
  }),
});
export const REFUSAL_REASON_CODES_V2 = Object.freeze(Object.keys(REFUSAL_CATALOGUE));

/** the standard questions of a clarification request (French source) @type {Readonly<Record<string, string>>} */
export const CLARIFICATION_CATALOGUE = Object.freeze({
  DOCUMENTS_NEEDED: 'La structure a besoin de documents pour préparer ce rendez-vous. Apportez-les ou contactez la structure pour savoir lesquels.',
  MORE_DETAILS: 'La structure a besoin de quelques précisions pour bien préparer ce rendez-vous. Contactez-la ou répondez depuis vos messages.',
  CONFIRM_MODALITY: 'La structure vous demande de confirmer la façon dont vous souhaitez être reçu(e) (sur place ou à distance).',
  CONFIRM_LANGUAGE: 'La structure vous demande si vous avez besoin d’un interprète ou d’une autre langue pour ce rendez-vous.',
  OTHER: 'La structure a une question sur votre demande. Le détail est indiqué ci-dessous.',
});
export const CLARIFICATION_CODES = Object.freeze(Object.keys(CLARIFICATION_CATALOGUE));

/** the sentence the person reads for each pending state of a request (French source) */
export const NEXT_STEP_TEXT = Object.freeze({
  REQUESTED: 'Votre demande attend la réponse de la structure.',
  CLARIFICATION_REQUESTED: 'La structure a une question : lisez-la ci-dessous. Le créneau reste réservé pour vous.',
  ALTERNATIVE_PROPOSED: 'La structure vous propose un autre horaire. Il est réservé pour vous : acceptez-le ou refusez-le.',
  REASSIGNMENT_PROPOSED: 'La structure propose de vous recevoir dans un autre service ou une autre modalité. Acceptez ou refusez la proposition.',
  TRANSFER_PROPOSED: 'La structure propose de vous orienter vers une autre structure. Rien n’est transmis sans votre accord : ce n’est pas un rendez-vous.',
  OFFERED: 'Un créneau s’est libéré et vous est réservé pour un temps limité : acceptez-le ou refusez-le.',
});

/** extra free text: plain, bounded, no markup (sealed at rest; never logged, never in a notice) */
export const EXTRA_TEXT_MIN = 5;
export const EXTRA_TEXT_MAX = 500;
export const INTERNAL_NOTE_MAX = 1000;

/**
 * a short free text as the server accepts it, or a refusal code
 * @param {unknown} value @param {{ min?: number, max?: number }} [limits] @returns {{ ok: true, value: string | null } | { ok: false, code: string }}
 */
export function cleanFreeText(value, { min = EXTRA_TEXT_MIN, max = EXTRA_TEXT_MAX } = {}) {
  if (value === undefined || value === null) return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false, code: 'TEXT_INVALID' };
  // eslint-disable-next-line no-control-regex
  const text = value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (!text) return { ok: true, value: null };
  if (/<[a-z!/][^>]*>/i.test(text)) return { ok: false, code: 'TEXT_MARKUP' };
  if (text.length < min) return { ok: false, code: 'TEXT_TOO_SHORT' };
  if (text.length > max) return { ok: false, code: 'TEXT_TOO_LONG' };
  return { ok: true, value: text };
}

/**
 * Server-side validation of a refusal. `standardInsufficient` = the professional says the standard sentence is not enough (then the extra text is required).
 * @param {{ reasonCode?: unknown, citizenExplanationCode?: unknown, citizenExtra?: unknown, standardInsufficient?: unknown }} input
 * @returns {{ ok: true, reasonCode: string, citizenExplanationCode: string, citizenExtra: string | null } | { ok: false, code: string }}
 */
export function validateRefusal(input) {
  const reasonCode = typeof input.reasonCode === 'string' ? input.reasonCode : '';
  if (!REFUSAL_REASON_CODES_V2.includes(reasonCode)) return { ok: false, code: 'REFUSAL_REASON_REQUIRED' };
  const allowed = REFUSAL_CATALOGUE[reasonCode];
  const explanation = typeof input.citizenExplanationCode === 'string' ? input.citizenExplanationCode : '';
  if (!(explanation in allowed)) return { ok: false, code: 'CITIZEN_EXPLANATION_REQUIRED' };
  const extra = cleanFreeText(input.citizenExtra);
  if (!extra.ok) return { ok: false, code: extra.code };
  if ((reasonCode === 'OTHER' || input.standardInsufficient === true) && !extra.value) return { ok: false, code: 'CITIZEN_EXTRA_REQUIRED' };
  return { ok: true, reasonCode, citizenExplanationCode: explanation, citizenExtra: extra.value };
}

/**
 * Server-side validation of a clarification request.
 * @param {{ questionCode?: unknown, citizenExtra?: unknown }} input
 * @returns {{ ok: true, questionCode: string, citizenExtra: string | null } | { ok: false, code: string }}
 */
export function validateClarification(input) {
  const questionCode = typeof input.questionCode === 'string' ? input.questionCode : '';
  if (!CLARIFICATION_CODES.includes(questionCode)) return { ok: false, code: 'CLARIFICATION_QUESTION_REQUIRED' };
  const extra = cleanFreeText(input.citizenExtra);
  if (!extra.ok) return { ok: false, code: extra.code };
  if (questionCode === 'OTHER' && !extra.value) return { ok: false, code: 'CITIZEN_EXTRA_REQUIRED' };
  return { ok: true, questionCode, citizenExtra: extra.value };
}

/** the French standard sentence of a refusal explanation code (unknown → the neutral OTHER sentence) @param {unknown} code */
export function refusalExplanationFr(code) {
  for (const group of Object.values(REFUSAL_CATALOGUE)) if (typeof code === 'string' && code in group) return group[code];
  return REFUSAL_CATALOGUE.OTHER.OTHER_CONTACT;
}
