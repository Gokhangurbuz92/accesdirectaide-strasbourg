/**
 * R18 (R31) — the closed list of needs a professional organizes an orientation around, shared by the ADA Pro screen and the server
 * (api/_services/orientation-basket.js). `terms` are matched, accents and case ignored, against the categories the catalogue records already carry
 * (Aide.categorie, Demarche.categorie, Structure.categories_aidees): a match explains « why this item », it never decides a right.
 */
export const ORIENTATION_NEEDS = Object.freeze([
  { code: 'LOGEMENT', label: 'Logement, hébergement', terms: ['logement', 'hebergement', 'loyer'] },
  { code: 'SANTE', label: 'Santé, soins', terms: ['sante', 'social-sante', 'soins'] },
  { code: 'HANDICAP', label: 'Handicap', terms: ['handicap'] },
  { code: 'AUTONOMIE', label: 'Personnes âgées, autonomie', terms: ['personnes agees', 'personnes-agees', 'autonomie'] },
  { code: 'EMPLOI', label: 'Emploi, insertion', terms: ['emploi', 'insertion', 'chomage', 'remobilisation'] },
  { code: 'FAMILLE', label: 'Famille, enfants', terms: ['famille', 'enfant', 'parent'] },
  { code: 'BUDGET', label: 'Budget, alimentation, dettes', terms: ['budget', 'credit', 'surendettement', 'alimentation'] },
  { code: 'DROITS', label: 'Accès aux droits, démarches', terms: ['acces aux droits', 'acces au droit', 'action sociale', 'service public de proximite', 'social', 'justice'] },
  { code: 'MOBILITE', label: 'Mobilité, transport', terms: ['mobilite', 'transport'] },
  { code: 'SEJOUR', label: 'Droit au séjour, personnes étrangères', terms: ['etranger', 'sejour'] },
  { code: 'LIEN_SOCIAL', label: 'Lien social, culture, loisirs', terms: ['lien social', 'culture', 'loisirs'] },
]);

export const FOLLOW_UPS = Object.freeze({ A_PROPOSER: 'À proposer', PROPOSE: 'Proposé à la personne', FAIT: 'Démarche faite', SANS_SUITE: 'Sans suite' });
export const ITEM_KINDS = Object.freeze({ aide: 'Aide', demarche: 'Démarche', structure: 'Lieu d’accueil' });

/** @param {string} s */
export const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** the need codes a record's categories match @param {string[]} categories */
export function needsOfCategories(categories) {
  const cats = categories.map(fold).filter(Boolean);
  return ORIENTATION_NEEDS.filter((n) => cats.some((c) => n.terms.some((t) => c === t || c.includes(t)))).map((n) => n.code);
}

/** @param {string} code */
export const needLabel = (code) => ORIENTATION_NEEDS.find((n) => n.code === code)?.label || code;

/**
 * R12 P8-SEL (owner decision 02/12/2026, D-2026-12-02-01) — the three usage contexts of a selection, chosen at creation and never changed:
 *   RESOURCE    a general thematic collection of verified public records (every domain, health and disability included): no person, no situation,
 *               no case, never transmitted;
 *   INDIVIDUAL  an ordinary, unlinked orientation preparation: non-sensitive needs and records only, generic label, structured reasons;
 *   PROTECTED   health, disability, autonomy, residence-status or other special-category situations, and every selection linked to a dossier: the working
 *               label and the free-text reasons go through the protected-record mechanism; usable only where the protected case work is available.
 */
export const BASKET_MODES = Object.freeze({
  RESOURCE: 'Collection de ressources (aucune personne)',
  INDIVIDUAL: 'Préparation d’orientation ordinaire (non sensible)',
  PROTECTED: 'Sélection protégée (santé, handicap, dossier suivi)',
});
/** the need codes that reveal a health, disability, autonomy or residence-status situation (special category or highly sensitive) */
export const SENSITIVE_NEED_CODES = Object.freeze(['SANTE', 'HANDICAP', 'AUTONOMIE', 'SEJOUR']);
/** catalogue category terms (folded, matched like `terms`) that imply health or disability — the categoryTone vocabulary (handicap, sante, autonomie…) */
export const SENSITIVE_CATEGORY_TERMS = Object.freeze(['handicap', 'mdph', 'esat', 'sante', 'sante-mentale', 'psy', 'addict', 'csapa', 'caarud', 'personnes-agees', 'personnes agees',
  'autonomie', 'aidants', 'aide-domicile', 'accessibilite-mobilite', 'crise-suicide', 'ehpad', 'etranger', 'sejour', 'droits-sans-titre']);
/**
 * combinations of catalogue categories that, TOGETHER, describe a sensitive situation even when no single record does (owner: « check both explicit need
 * codes and the implications of catalogue references and combinations of information »): every term of `all` present → `need` is implied.
 */
export const SENSITIVE_COMBINATIONS = Object.freeze([
  Object.freeze({ all: ['adaptation-logement', 'aide'], need: 'AUTONOMIE' }),
  Object.freeze({ all: ['accessibilite', 'transport'], need: 'HANDICAP' }),
  Object.freeze({ all: ['accessibilite', 'logement'], need: 'HANDICAP' }),
  Object.freeze({ all: ['retraite', 'aide-domicile'], need: 'AUTONOMIE' }),
  Object.freeze({ all: ['scolarite-inclusive', 'famille'], need: 'HANDICAP' }),
]);

/** the sensitive needs implied by catalogue categories: a sensitive category term, a sensitive need of the categories, or a combination @param {string[]} categories */
export function sensitiveNeedsOfCategories(categories) {
  const cats = (categories || []).map(fold).filter(Boolean);
  const out = new Set(needsOfCategories(cats).filter((c) => SENSITIVE_NEED_CODES.includes(c)));
  if (cats.some((c) => SENSITIVE_CATEGORY_TERMS.some((t) => c === t || c.includes(t)))) out.add('SENSITIVE_CATEGORY');
  for (const combo of SENSITIVE_COMBINATIONS) if (combo.all.every((t) => cats.some((c) => c === t || c.includes(t)))) out.add(combo.need);
  return [...out];
}

/**
 * The structured reasons of RESOURCE and INDIVIDUAL selections (no free text in ordinary infrastructure: owner, « prefer structured reasons »). A PROTECTED
 * selection may also keep a free-text reason (up to 280 characters), sealed by the protected-record mechanism.
 */
export const REASON_CODES = Object.freeze({
  MATCHES_NEED: 'Correspond à un besoin retenu',
  FIRST_STEP: 'Première démarche à engager',
  NEARBY: 'Lieu proche ou facile d’accès',
  INFORMATION: 'Pour information',
  ALTERNATIVE: 'Solution complémentaire ou de repli',
  TO_CHECK: 'À vérifier au prochain entretien',
  REFERENCE: 'Ressource de référence sur le thème',
});
