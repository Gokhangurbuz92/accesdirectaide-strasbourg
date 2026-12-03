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
/** catalogue category terms that imply health or disability — the vocabulary before R12 SEL2, kept as COVERED CASES: every term is a HIGH flag below (tested) */
export const SENSITIVE_CATEGORY_TERMS = Object.freeze(['handicap', 'mdph', 'esat', 'sante', 'sante-mentale', 'psy', 'addict', 'csapa', 'caarud', 'personnes-agees', 'personnes agees',
  'autonomie', 'aidants', 'aide-domicile', 'accessibilite-mobilite', 'crise-suicide', 'ehpad', 'etranger', 'sejour', 'droits-sans-titre']);
/**
 * The 5 hand-written combinations before R12 SEL2 (owner: « check both explicit need codes and the implications of catalogue references and combinations
 * of information »). No longer evaluated as a list: they are COVERED CASES of the CATEGORY_SENSITIVITY rule (tested), which generalises them.
 */
export const SENSITIVE_COMBINATIONS = Object.freeze([
  Object.freeze({ all: ['adaptation-logement', 'aide'], need: 'AUTONOMIE' }),
  Object.freeze({ all: ['accessibilite', 'transport'], need: 'HANDICAP' }),
  Object.freeze({ all: ['accessibilite', 'logement'], need: 'HANDICAP' }),
  Object.freeze({ all: ['retraite', 'aide-domicile'], need: 'AUTONOMIE' }),
  Object.freeze({ all: ['scolarite-inclusive', 'famille'], need: 'HANDICAP' }),
]);

/**
 * R12 SEL2 (AIPD P8-SEL § 14, residual risk 2) — THE sensitivity flags of catalogue categories (Aide.categorie, Demarche.categorie, Structure.categories_aidees,
 * the need terms), one data table instead of a list of combinations. A category matches a term when the term's words appear, in order, among the category's
 * words (split on anything but a letter or a digit, accents and case ignored); a term word of 5 letters or more also matches a longer word it begins
 * (« violence » → « violences-intrafamiliales »), a shorter one only the same word unless it ends with « * » (« psy* » → « psychiatrie »; « ase » never
 * matches « base »); a term starting with « = » matches only the whole category (« =pass » is the PASS health service, not « pass-culture »).
 *   HIGH    one is enough. Special categories (RGPD art. 9: health, disability, addiction, sexual life), offences (art. 10: penal justice), and facts that
 *           expose the person (residence status, violence suffered, legal protection of an adult, child protection, loss of autonomy). Sources: the
 *           platform classification of sensitive needs (api/lib/parcours-sensitivity.js SENSITIVE_NEEDS, SENSITIVE_RECORD_CATEGORIES — all covered, tested),
 *           the former SENSITIVE_CATEGORY_TERMS, the 13 catalogue categories and the 20 need domains (data/reference/social-domains.v1.json).
 *   SIGNAL  a topic that is harmless as the ONLY element of a selection, but that, in a person-centred preparation, describes that person as soon as anything
 *           else is there: another category, a chosen need, or another signal (« accessibilité » + « transport » → disability).
 * `code` is what a refusal reports (a sensitive need code where one exists). A category may carry several flags.
 * @type {ReadonlyArray<Readonly<{ code: string, level: 'HIGH' | 'SIGNAL', basis: string, terms: ReadonlyArray<string> }>>}
 */
export const CATEGORY_SENSITIVITY = Object.freeze(/** @type {Array<{ code: string, level: 'HIGH' | 'SIGNAL', basis: string, terms: string[] }>} */ ([
  { code: 'SANTE', level: 'HIGH', basis: 'art. 9 — health', terms: ['sante', 'soins', 'psy*', 'suicide', 'crise-suicide', 'grossesse', 'enceinte', 'ivg', 'contraception', 'fin-de-vie',
    'palliatifs', 'vih', 'sida', 'hepatite', '=pass', 'centres-sante', 'maladie', 'maladies', 'malades', 'apa', 'ehpad', 'hopital', 'medical', 'medicale', 'medico'] },
  { code: 'HANDICAP', level: 'HIGH', basis: 'art. 9 — health (disability)', terms: ['handicap', 'polyhandicap', 'mdph', 'esat', 'aah', 'rqth', 'pch', 'aeeh', 'savs', 'samsah', 'sessad',
    'accessibilite-mobilite', 'transport-adapte', 'scolarite-inclusive', 'adaptation-logement', 'travail-handicap', '=vie-sociale', '=adultes-hebergement'] },
  { code: 'ADDICTION', level: 'HIGH', basis: 'art. 9 — health (addiction)', terms: ['addict', 'csapa', 'caarud', 'alcoologie', 'toxicomanie'] },
  { code: 'AUTONOMIE', level: 'HIGH', basis: 'loss of autonomy (health)', terms: ['personnes-agees', 'autonomie', 'aidants', 'aide-domicile', 'ehpad', 'apa', 'adaptation-logement',
    'maison-retraite', 'maison-de-retraite', 'dependance', 'perte-autonomie'] },
  { code: 'SEJOUR', level: 'HIGH', basis: 'residence status (exposes the person)', terms: ['etranger', 'sejour', 'droits-sans-titre', 'migration', 'migrants', 'asile', 'refugie',
    'mna', 'protection-temporaire', 'sans-papiers', 'naturalisation'] },
  { code: 'VIOLENCES', level: 'HIGH', basis: 'violence suffered (exposes the person)', terms: ['violence', 'victime', 'harcelement', 'traite', 'maltraitance', 'emprise', 'exploitation'] },
  { code: 'JUSTICE_PENALE', level: 'HIGH', basis: 'art. 10 — offences and convictions', terms: ['pjj', 'spip', 'prison', 'detention', 'detenus', 'penal', 'penale', 'probation',
    'sortants-de-prison', 'placement-exterieur'] },
  { code: 'PROTECTION_MAJEURS', level: 'HIGH', basis: 'legal protection of an adult (reveals an impairment)', terms: ['protection-majeurs', 'mjpm', 'tutelle', 'curatelle', '=mesures',
    'sauvegarde-de-justice', 'habilitation-familiale'] },
  { code: 'PROTECTION_ENFANCE', level: 'HIGH', basis: 'child protection (exposes a minor)', terms: ['protection-enfance', 'protection-de-l-enfance', 'ase', 'aide-sociale-enfance',
    'aide-sociale-a-l-enfance', 'sortie-ase', 'signalement', 'enfance-en-danger', 'enfant-danger'] },
  { code: 'VIE_SEXUELLE', level: 'HIGH', basis: 'art. 9 — sex life, sexual orientation', terms: ['lgbt*', 'sante-sexuelle', 'violences-sexuelles', 'prostitution', 'orientation-sexuelle'] },
  { code: 'HANDICAP', level: 'SIGNAL', basis: 'accessibility: disability as soon as it concerns a person', terms: ['accessibilite'] },
  { code: 'AUTONOMIE', level: 'SIGNAL', basis: 'old age: loss of autonomy as soon as it concerns a person', terms: ['senior*', 'vieillissement', 'information-seniors'] },
  { code: 'DISCRIMINATION', level: 'SIGNAL', basis: 'discrimination: its ground is often art. 9 data', terms: ['discrimination', 'defenseur-droits', 'defenseur-des-droits'] },
]).map((f) => Object.freeze({ ...f, terms: Object.freeze(f.terms) })));

/** @param {string} s */
const words = (s) => fold(s).split(/[^a-z0-9]+/).filter(Boolean);
/** @param {string} tw a term word @param {string} cw a category word */
const wordMatch = (tw, cw) => (tw.endsWith('*') ? cw.startsWith(tw.slice(0, -1)) : cw === tw || (tw.length >= 5 && cw.startsWith(tw)));
/** does a (folded) category match a term of the table @param {string} cat @param {string} term */
export function categoryMatches(cat, term) {
  if (term.startsWith('=')) return words(cat).join('-') === term.slice(1);
  const cw = words(cat); const tw = term.split(/[^a-z0-9*]+/).filter(Boolean);
  for (let i = 0; i + tw.length <= cw.length; i += 1) if (tw.every((w, k) => wordMatch(w, cw[i + k]))) return true;
  return false;
}

/**
 * The sensitive needs implied by a list of categories (one record's, or a whole selection's with the chosen needs' terms): every HIGH flag a category
 * matches (plus SENSITIVE_CATEGORY), every SIGNAL flag a category matches when the list holds anything else (another category, or another signal).
 * @param {string[]} categories
 */
export function sensitiveNeedsOfCategories(categories) {
  const cats = [...new Set((categories || []).map(fold).filter(Boolean))];
  const out = new Set(needsOfCategories(cats).filter((c) => SENSITIVE_NEED_CODES.includes(c)));
  for (const f of CATEGORY_SENSITIVITY) {
    const hit = cats.filter((c) => f.terms.some((t) => categoryMatches(c, t)));
    if (!hit.length) continue;
    if (f.level === 'HIGH') { out.add(f.code); out.add('SENSITIVE_CATEGORY'); }
    else if (cats.some((c) => !hit.includes(c))) out.add(f.code);
  }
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
