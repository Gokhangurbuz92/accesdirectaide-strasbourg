// @ts-nocheck
/**
 * R46 / C05, R12 / B12 — the client-side checks of the guardian verification forms (the server applies the same rules: api/_services/guardianship.js
 * verificationFacts and the 10–500 note).
 */
export const REASON_MIN = 10;
export const REASON_MAX = 500;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const reasonError = (reason, t) => {
  const r = String(reason || '').trim();
  if (r.length < REASON_MIN || r.length > REASON_MAX) return t('admin:k5.guardians.v.reason_length', 'Le motif doit faire de {{min}} à {{max}} caractères (actuellement {{n}}).', { min: REASON_MIN, max: REASON_MAX, n: r.length });
  if (/[<>]/.test(r)) return t('admin:k5.guardians.v.reason_chars', 'Le motif ne peut pas contenir les signes < ou >.');
  return null;
};

/** @param {{ id: string, method: string, reason: string, authorityKind?: string, exercise?: string, evidenceKind?: string, majorityOn?: string, validUntil?: string }} form @param {(k: string, d: string, o?: object) => string} t */
export function validate(form, t) {
  const errors = {};
  if (!form.id) errors.id = t('admin:k5.guardians.v.link', 'Choisissez le lien vérifié.');
  if ('authorityKind' in form && !form.authorityKind) errors.authorityKind = t('admin:k5.guardians.v.authority', 'Indiquez l’autorité établie par la pièce examinée.');
  if ('exercise' in form && !form.exercise) errors.exercise = t('admin:k5.guardians.v.exercise', 'Indiquez si l’autorité est exercée en commun ou par cette personne seule.');
  if ('evidenceKind' in form && !form.evidenceKind) errors.evidenceKind = t('admin:k5.guardians.v.evidence', 'Indiquez le type de pièce examinée.');
  if (!form.method) errors.method = t('admin:k5.guardians.v.method', 'Choisissez la méthode utilisée.');
  // nosemgrep: regex_dos -- constant linear-time regex (no nested unbounded quantifier) on bounded or trusted input
  if ('majorityOn' in form && !DATE.test(String(form.majorityOn || ''))) errors.majorityOn = t('admin:k5.guardians.v.majority', 'Indiquez la date des 18 ans lue sur la pièce.');
  // nosemgrep: regex_dos -- constant linear-time regex (no nested unbounded quantifier) on bounded or trusted input
  if (form.validUntil && !DATE.test(String(form.validUntil))) errors.validUntil = t('admin:k5.guardians.v.until', 'Date de fin invalide.');
  const r = reasonError(form.reason, t);
  if (r) errors.reason = r;
  return errors;
}

/** the review of a contested or held link: an action, a reason for « end », and the note @param {{ action: string, endReason?: string, reason: string }} form */
export function validateReview(form, t) {
  const errors = {};
  if (!['reinstate', 'refuse', 'end'].includes(form.action)) errors.action = t('admin:k5.guardians.v.action', 'Choisissez la décision.');
  if (form.action === 'end' && !form.endReason) errors.endReason = t('admin:k5.guardians.v.end_reason', 'Choisissez le motif de fin.');
  const r = reasonError(form.reason, t);
  if (r) errors.reason = r;
  return errors;
}
