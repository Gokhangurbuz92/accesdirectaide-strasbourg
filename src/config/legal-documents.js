/**
 * Version and date of the public legal documents (mentions légales, politique de confidentialité, cookies, CGU).
 *
 * The date is FIXED: it only changes when the text of a legal page changes. Never display `new Date()` as the
 * "last updated" date (it made every page look modified on the day of the visit and made it impossible to prove which
 * version a person read). See STRASBOURG_FULL_PRODUCT_PLAN/LEGAL_FR/05_CORRECTIONS_PAGES_APPLICATION.md § 0.
 *
 * Status: the summary pages are drafts unless their source text is approved (legalSummaryLabel); no external legal review is claimed.
 */
export const LEGAL_DOCS_VERSION = Object.freeze({
  // 0.2 (2026-10-25): launch-readiness items 46 (automatic verification), 61 (encryption at rest), 63 (device answers), 64 (information banner)
  // 0.3 (2026-11-04, R42-LEGAL): operator = natural-person project carrier, no association created (R42-A01); appointments require an account
  // (DEC-R42-01); structures' role and retention periods marked as not decided; transfer guarantees no longer asserted without verification
  version: '0.3',
  date: '2026-11-04',
  status: 'PROJET — relecture juridique requise',
});

const MONTHS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** Formats an ISO date (YYYY-MM-DD) in French without depending on the visitor's time zone or locale. */
export function formatLegalDate(iso = LEGAL_DOCS_VERSION.date) {
  const [y, m, d] = String(iso).split('-').map(Number);
  if (!y || !m || !d || m < 1 || m > 12) return String(iso);
  return `${d === 1 ? '1er' : d} ${MONTHS_FR[m - 1]} ${y}`;
}

/** G8: under the privacy page's status line (French, like LEGAL_DOCS_LABEL): names the approved privacy notice in force (VITE_LEGAL_DOCS_APPROVED_VERSION). */
export const PRIVACY_NOTICE_LINK_LABEL = 'Notice de confidentialité (RGPD, articles 13 et 14)';
/** @param {string} version */
export const privacyPageReferenceSentence = (version) => `Cette page résume nos traitements. Le texte approuvé et en vigueur est la notice de confidentialité (version ${version}) :`;

/**
 * L-12 (owner decision D-2026-12-08-03): the status line at the bottom of a legal summary page. A page whose source text is approved and in force in this
 * build (VITE_LEGAL_DOCS_APPROVED_VERSION) names that text and its version; a page with no approved source text keeps a draft label. No review by a lawyer,
 * a DPO or any other external person is claimed: none took place (the former label implied an ongoing legal review).
 */
export const LEGAL_DOCS_LABEL = `Version projet du ${formatLegalDate(LEGAL_DOCS_VERSION.date)} — texte non encore approuvé par le responsable du traitement`;
/** @param {string} documentName the approved source text, e.g. « la notice de confidentialité » @param {string | null | undefined} approvedVersion */
export const legalSummaryLabel = (documentName, approvedVersion) => (approvedVersion
  ? `Cette page est un résumé. Texte en vigueur : ${documentName}, version ${approvedVersion}, approuvée par le responsable du traitement.`
  : LEGAL_DOCS_LABEL);

/**
 * Public beta (owner directive 29/10/2026): the publisher's identity is not kept in the public source code. It comes from build-time variables set in the
 * Vercel project (VITE_LEGAL_*); the release gate runs in the same build, so a production build without them fails.
 * @param {string} name
 */
function legalValue(name) {
  // STATIC references only: a dynamic import.meta.env[name] makes Vite inline EVERY VITE_* variable of the build (integration URLs, Vercel metadata) into the bundle
  // R45: even `import.meta.env || {}` is a bare reference — Vite then inlines the WHOLE env object (every VITE_* of the build) into the bundle
  // (verified with a sentinel variable in a LAB build, 05/11/2026). Each value is read by its full static name; outside Vite (Node scripts) the
  // property access throws and the process environment is used.
  /** @type {Record<string, string | undefined>} */
  let vite = {};
  try {
    vite = {
      VITE_LEGAL_DATA_PROTECTION_CONTACT: import.meta.env.VITE_LEGAL_DATA_PROTECTION_CONTACT,
      VITE_LEGAL_PUBLISHER_IDENTITY: import.meta.env.VITE_LEGAL_PUBLISHER_IDENTITY,
      VITE_LEGAL_CONTROLLER_IDENTITY: import.meta.env.VITE_LEGAL_CONTROLLER_IDENTITY,
      VITE_LEGAL_PUBLICATION_DIRECTOR: import.meta.env.VITE_LEGAL_PUBLICATION_DIRECTOR,
      VITE_LEGAL_SECURITY_CONTACT: import.meta.env.VITE_LEGAL_SECURITY_CONTACT,
      VITE_LEGAL_RIGHTS_HOLDER: import.meta.env.VITE_LEGAL_RIGHTS_HOLDER,
    };
  } catch { /* not under Vite */ }
  const fromVite = vite[name];
  const fromNode = globalThis.process?.env ? globalThis.process.env[name] : undefined;
  return String(fromVite || fromNode || '').trim();
}

/**
 * Visible placeholders: these values are NOT decided yet. They must be shown as-is (never replaced by an invented
 * address, name, SIRET or DPO) until the owner fills them in.
 */
export const LEGAL_PLACEHOLDERS = Object.freeze({
  dataProtectionContact: legalValue('VITE_LEGAL_DATA_PROTECTION_CONTACT') || '[À COMPLÉTER : adresse de contact protection des données]',
  // R42-A01: the publisher is a natural person (the project carrier) until a legal person exists — LCEN art. 1-1 I 1° asks a natural person for
  // name and first names, domicile and telephone (or, for a NON-professional publisher only, art. 1-1 II anonymity through the host)
  publisherIdentity: legalValue('VITE_LEGAL_PUBLISHER_IDENTITY') || "[À COMPLÉTER : identité de l'éditeur — nom et prénom de la personne physique porteuse du projet, domicile et téléphone (LCEN, art. 1-1 I 1°) ; aucune association n'est créée]",
  // R44 (LCEN analysis I-1): the controller shown in the privacy notice (GDPR art. 13(1)(a): identity and contact details) is its own value, so that the
  // publisher's LCEN identification (domicile, telephone, or the art. 1-1 II anonymity wording) is never copied into the privacy notice. Unset = the
  // publisher identity, as before (no visible change until the owner sets it).
  controllerIdentity: legalValue('VITE_LEGAL_CONTROLLER_IDENTITY') || legalValue('VITE_LEGAL_PUBLISHER_IDENTITY')
    || "[À COMPLÉTER : identité du responsable de traitement — nom et prénom de la personne physique porteuse du projet (RGPD, art. 13-1 a) ; aucune association n'est créée]",
  publicationDirector: legalValue('VITE_LEGAL_PUBLICATION_DIRECTOR') || '[À COMPLÉTER : directeur ou directrice de la publication]',
  // address as published in vercel.com/legal/privacy-policy (read 30/10/2026); Vercel publishes no telephone number, only its help centre
  hostAddress: 'Vercel Inc., 440 N Barranca Avenue #4133, Covina, CA 91723, États-Unis — contact : https://vercel.com/help',
  securityContact: legalValue('VITE_LEGAL_SECURITY_CONTACT') || '[À COMPLÉTER : adresse de signalement des failles de sécurité]',
  rightsHolder: legalValue('VITE_LEGAL_RIGHTS_HOLDER') || '[À COMPLÉTER : titulaire des droits]',
});
