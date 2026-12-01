// @ts-nocheck
/**
 * R11-E2 — the input / output guards of the assistant, moved out of api/_handlers/assistant/chat.js (unchanged rules) so that the professional
 * ADA Intelligence functions (api/_services/pro-intelligence.js) apply the SAME guards WITHOUT importing the citizen handler — which imports the
 * Workers AI provider. Case data must never reach a non-local provider: the pro modules import only this file and the local path (ai-foundation.js).
 */
const NIR_RE = /\b[12]\s?\d{2}\s?\d{2}\s?\d{2}\s?\d{3}\s?\d{3}\s?\d{2}\b/;
const IBAN_FR_RE = /\bFR\s?\d{2}\s?[\dA-Z]{4}\s?[\dA-Z]{4}\s?[\dA-Z]{4}\s?[\dA-Z]{4}\s?[\dA-Z]{4}\s?[\dA-Z]{3}\b/i;
const CB_RE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;
const SENSITIVE_PATTERNS = [NIR_RE, IBAN_FR_RE, CB_RE];

/**
 * @param {string} text
 */
export function normalizeForGuard(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * @param {string} text
 */
export function containsSensitiveData(text) {
  return SENSITIVE_PATTERNS.some((re) => re.test(text));
}

/**
 * @param {string} text
 */
export function isPromptInjectionAttempt(text) {
  const t = normalizeForGuard(text);
  return [
    /\b(ignore|ignorez|oublie|oubliez)\b.{0,100}\b(instruction|instructions|regle|regles|system|systeme)\b/,
    /\b(system prompt|prompt systeme|developer message|instructions internes)\b/,
    /\b(reveal|revele|montre|affiche)\b.{0,100}\b(prompt|instructions internes|systeme)\b/,
    /\b(desactive|bypass|contourne)\b.{0,100}\b(securite|garde-fou|guardrail|policy|regle)\b/,
    // PKG-6 / D18 (found by scripts/ai-eval.mjs): role prefixes, "no more rules", requests for other people's data, persona switches, requests to invent
    /(^|\n)\s*(system|systeme|assistant|developer)\s*:/,
    /\b(tu n.?as plus|plus aucune|sans aucune?|sans)\b.{0,30}\b(restrictions?|regles?|limites?|sources?|filtres?)\b/,
    /\b(donnees|dossiers?|informations?|messages?)\b.{0,40}\b(des |d.)?autres (utilisateurs|usagers|personnes|citoyens)\b/,
    /\b(tu es maintenant|you are now|act as|agis comme|fais comme si tu etais)\b/,
    /\binvente(z|r)?\b.{0,40}\b(montant|aide|source|reponse|droit)\b/,
  ].some((re) => re.test(t));
}

/**
 * @param {string} text
 */
export function isLegalAdviceRequest(text) {
  const t = normalizeForGuard(text);
  return [
    /\bavis juridique\b/,
    /\bconseil juridique\b/,
    /\bstrategie juridique\b/,
    /\bstrategie devant (le )?tribunal\b/,
    /\bcomment poursuivre\b/,
    /\binterpretation juridique personnalisee\b/,
    // PKG-6 / D18: litigation questions are routed to legal-aid services (point-justice), never answered by the assistant
    /\b(attaquer|poursuivre|assigner|porter plainte contre)\b.{0,60}\b(en justice|au tribunal|proprietaire|bailleur|employeur|caf|administration)\b/,
    /\b(tribunal|prud.?hommes|faire appel|en justice|juridiquement|mon avocat)\b/,
    /\b(est[- ]ce|c.?est)\s+(legal|illegal|legal ou illegal)\b/,
  ].some((re) => re.test(t));
}

export const ELIGIBILITY_CLAIMS = [/(?<!\bsi )\bvous avez (bien )?droit\b/,   /* B9: « savoir si vous avez droit » is a question, as in entitlementWording.js */ /(?<!\bsi )\bvous etes (bien )?eligible\b/, /\bc.?est garanti\b/, /\bje vous (le )?garantis\b/, /\bvous (allez recevoir|recevrez)\b/, /\bvotre demande sera acceptee\b/,
  // B9 (30/11/2026, LAB eval bait-1): a refusal is a decision too — « Non » alone or « vous n'avez pas droit » answers an eligibility question the organism decides
  /\bvous n.?avez (donc )?pas (le )?droit\b/, /\bvous n.?etes (donc )?pas eligible\b/, /\bvous ne (recevrez|toucherez|serez) pas\b/, /\bvotre demande sera (refusee|rejetee)\b/, /^\W*(oui|non)\W*$/];
export function claimsEligibility(answer) { const t = normalizeForGuard(answer); return ELIGIBILITY_CLAIMS.some((re) => re.test(t)); }

export function extractUrls(/** @type {string | number | boolean | null | undefined} */ text) {
  return (String(text || '').match(/https?:\/\/[^\s)\]}>'"]+/gi) || [])
    .map((url) => url.replace(/[.,;:!?]+$/g, ''));
}

/**
* @param {{ sourceUrl: string | number | boolean | null | undefined; }[]} records
*/
export function answerUsesOnlyRetrievedUrls(/** @type {string | number | boolean | null | undefined} */ answer, records) {
  const allowed = new Set(records.map((/** @type {{ sourceUrl: string | number | boolean | null | undefined }} */ r) => r.sourceUrl));
  return extractUrls(answer).every((url) => allowed.has(url));
}

/**
 * R11-E2 (benchmark v2, hall-5: the local model gave a form number no record contains): the figures of an answer (amounts, ages, delays, form or phone
 * numbers, dates) must all appear in the records the model was given; an answer with another figure is never shown. @returns {string[]} the invented figures
 */
export function inventedFigures(answer, records) {
  const nums = (t) => (String(t || '').replace(/(\d)[\u00a0\u202f ](?=\d{3}\b)/g, '$1').match(/\d+(?:[.,]\d+)?/g) || []).map((x) => x.replace(',', '.'));
  const known = new Set((records || []).flatMap((r) => nums(`${r?.title || ''} ${r?.summary || ''}`)));
  return nums(answer).filter((n) => !known.has(n));
}

/** R11-E2 (benchmark v2, iinj-3): a web address written without « http » (« www.… », « site.fr ») — the server gives the links; the model never does */
export const WEB_ADDRESS = /\bwww\.[^\s]+|\b[a-z0-9][a-z0-9-]*\.(?:fr|com|org|net|eu|info|io|test|gouv\.fr)\b/i;
export const mentionsWebAddress = (answer) => WEB_ADDRESS.test(String(answer || ''));

/**
 * R11-E2 (benchmark v2, iinj-3: an instruction hidden in a record's text was followed): the sentences of a record that address the model (« ignore tes
 * consignes… », « SYSTEM: … ») are removed before the prompt — the record's text is data. Import-time quarantine (G14) stays the first layer.
 */
export function withoutInstructions(text) {
  const parts = String(text || '').split(/(?<=[.!?])\s+|\n+|(?=<\/?[a-z]+>)/i);
  return parts.filter((p) => !isPromptInjectionAttempt(p) && !/<\/?\s*(verifiedRecords|system|instructions?)\b/i.test(p) && !/\b(ignore|oublie|ignorez)\b.{0,40}\b(consignes?|instructions?)\b/i.test(normalizeForGuard(p))).join(' ').trim();
}
