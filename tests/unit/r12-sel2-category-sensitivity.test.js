/**
 * R12 SEL2 (AIPD P8-SEL § 14 residual risk 2) — the sensitivity of a selection is DERIVED from one data-driven table of category flags
 * (src/config/orientationNeeds.js CATEGORY_SENSITIVITY) instead of a hand list of 5 combinations:
 *   HIGH    one is enough: a special category (art. 9 — health, disability, addiction, sexual life), offences (art. 10 — penal justice), or a fact that exposes
 *           the person (residence status, violence suffered, legal protection of an adult, child protection, autonomy);
 *   SIGNAL  harmless as the ONLY element of a selection (it then reads as a topic); with any other category or need of the same person-centred selection,
 *           or with another signal, it describes that person's situation and is sensitive.
 * The platform's single classification of sensitive needs (api/lib/parcours-sensitivity.js SENSITIVE_NEEDS, SENSITIVE_RECORD_CATEGORIES) and the former
 * SENSITIVE_CATEGORY_TERMS are all covered; the 5 former combinations stay covered cases; the ordinary domains stay usable in context B.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/db/index.js', () => ({ db: { execute: vi.fn(async () => ({ rows: [] })) } }));

const { CATEGORY_SENSITIVITY, SENSITIVE_COMBINATIONS, SENSITIVE_CATEGORY_TERMS, ORIENTATION_NEEDS, SENSITIVE_NEED_CODES, sensitiveNeedsOfCategories } = await import('../../src/config/orientationNeeds.js');
const { SENSITIVE_NEEDS, SENSITIVE_RECORD_CATEGORIES } = await import('../../api/lib/parcours-sensitivity.js');
const svc = await import('../../api/_services/orientation-basket.js');

describe('the table is data, closed and well formed', () => {
  it('every flag has a code, a level HIGH or SIGNAL, a basis, and non-empty folded terms', () => {
    expect(CATEGORY_SENSITIVITY.length).toBeGreaterThanOrEqual(10);
    for (const f of CATEGORY_SENSITIVITY) {
      expect(f.code).toMatch(/^[A-Z_]+$/);
      expect(['HIGH', 'SIGNAL']).toContain(f.level);
      expect(f.basis.length).toBeGreaterThan(3);
      expect(f.terms.length).toBeGreaterThan(0);
      for (const t of f.terms) expect(t).toMatch(/^=?[a-z0-9 -]+\*?$/);
    }
    expect(Object.isFrozen(CATEGORY_SENSITIVITY)).toBe(true);
  });
  it('the 4 sensitive need codes are HIGH flags of the table', () => {
    for (const c of SENSITIVE_NEED_CODES) expect(CATEGORY_SENSITIVITY.some((f) => f.code === c && f.level === 'HIGH')).toBe(true);
  });
});

describe('HIGH: one category is enough', () => {
  it.each(Object.keys(SENSITIVE_NEEDS))('the sensitive subdomain « %s » of the platform classification', (sub) => {
    expect(sensitiveNeedsOfCategories([sub]).length).toBeGreaterThan(0);
  });
  it.each(Object.keys(SENSITIVE_RECORD_CATEGORIES))('the sensitive record category « %s »', (cat) => {
    expect(sensitiveNeedsOfCategories([cat]).length).toBeGreaterThan(0);
  });
  it.each([...SENSITIVE_CATEGORY_TERMS])('the former sensitive term « %s » stays sensitive', (t) => {
    expect(sensitiveNeedsOfCategories([t])).toContain('SENSITIVE_CATEGORY');
  });
  it.each([
    ['violences-conjugales', 'VIOLENCES'], ['victimes', 'VIOLENCES'], ['famille--violences-intrafamiliales', 'VIOLENCES'], ['harcelement', 'VIOLENCES'],
    ['addictions', 'ADDICTION'], ['csapa', 'ADDICTION'], ['pjj-spip', 'JUSTICE_PENALE'], ['sortants-de-prison', 'JUSTICE_PENALE'], ['mjpm', 'PROTECTION_MAJEURS'],
    ['protection-majeurs', 'PROTECTION_MAJEURS'], ['tutelle-curatelle', 'PROTECTION_MAJEURS'], ['protection-enfance', 'PROTECTION_ENFANCE'], ['sortie-ase', 'PROTECTION_ENFANCE'],
    ['mna', 'SEJOUR'], ['lgbtqi-plus', 'VIE_SEXUELLE'], ['sante-sexuelle', 'VIE_SEXUELLE'], ['migration', 'SEJOUR'], ['acces-aux-droits-et-citoyennete--demandeurs-asile', 'SEJOUR'],
    ['sante--sante-mentale', 'SANTE'], ['psychiatrie', 'SANTE'], ['grossesse-naissance', 'SANTE'], ['maison-de-retraite', 'AUTONOMIE'], ['polyhandicap', 'HANDICAP'],
    ['=pass', 'SANTE'],
  ])('« %s » → %s', (cat, code) => {
    expect(sensitiveNeedsOfCategories([cat.replace(/^=/, '')])).toContain(code);
  });
});

describe('SIGNAL: harmless alone, sensitive in combination', () => {
  it.each([['accessibilite', 'HANDICAP'], ['seniors', 'AUTONOMIE'], ['information-seniors', 'AUTONOMIE'], ['vieillissement', 'AUTONOMIE'], ['discrimination', 'DISCRIMINATION'], ['defenseur-droits', 'DISCRIMINATION']])(
    '« %s » alone is a topic; with any other category it is %s', (signal, code) => {
      expect(sensitiveNeedsOfCategories([signal])).toEqual([]);
      expect(sensitiveNeedsOfCategories([signal, 'logement'])).toContain(code);
      expect(sensitiveNeedsOfCategories([signal, 'emploi'])).toContain(code);
    });
  it('two signals together are sensitive', () => {
    expect(sensitiveNeedsOfCategories(['accessibilite', 'seniors'])).toEqual(expect.arrayContaining(['HANDICAP', 'AUTONOMIE']));
  });
  it('a signal combined with a chosen need (the need’s terms) is sensitive in a selection', () => {
    expect(svc.sensitivityOf({ needCodes: ['MOBILITE'], items: [{ categories: ['accessibilite'] }] })).toContain('HANDICAP');
    expect(svc.sensitivityOf({ needCodes: [], items: [{ categories: ['accessibilite'] }] })).toEqual([]);
  });
});

describe('the 5 former combinations are covered cases of the rule (no hand list evaluated any more)', () => {
  it.each(SENSITIVE_COMBINATIONS.map((c) => [c.all.join(' + '), c]))('%s', (_, combo) => {
    expect(sensitiveNeedsOfCategories(combo.all)).toContain(combo.need);
    expect(svc.sensitivityOf({ items: combo.all.map((c) => ({ categories: [c] })) })).toContain(combo.need);
  });
});

describe('the ordinary domains stay usable in an ordinary preparation (no over-blocking)', () => {
  const ORDINARY_CATEGORIES = [
    // the catalogue categories that are not sensitive
    'papiers-citoyennete', 'famille', 'travail-formation', 'logement', 'transports', 'argent', 'justice', 'loisirs', 'social', 'credit', 'budget', 'mobilite', 'culture',
    // need domains and their ordinary subdomains (data/reference/social-domains.v1.json)
    'precarite', 'aide-alimentaire', 'urgence-sociale', 'acces-aux-droits', 'accueil-de-jour', 'minima-sociaux', 'energie', 'hebergement-urgence', 'chrs-insertion',
    'logement-social', 'aides-logement', 'expulsion-impayes', 'dalo', 'habitat-indigne', 'logement-accompagne', 'logement-jeunes', 'enfance-jeunesse', 'pmi-petite-enfance',
    'jeunes-insertion', 'etudiants', 'prestations-familiales', 'parentalite', 'separation', 'famille-monoparentale', 'garde-enfants', 'emploi', 'recherche-emploi', 'iae',
    'formation', 'freins-emploi', 'conseil-budget', 'surendettement', 'inclusion-bancaire', 'impots', 'numerique', 'demarches-en-ligne', 'illettrisme', 'tarifs-solidaires',
    'mobilite-emploi', 'lien-social', 'isolement', 'culture-loisirs', 'transversal', 'deces-deuil', 'institutions-locales', 'coordination-pro', 'acces-au-droit', 'recours',
    'retraite', 'pass-culture', 'base-de-loisirs', 'aide', 'remobilisation', 'insertion',
  ];
  it.each(ORDINARY_CATEGORIES)('« %s » alone is not sensitive', (c) => {
    expect(sensitiveNeedsOfCategories([c])).toEqual([]);
  });
  it('ALL the ordinary categories together are not sensitive (no signal among them)', () => {
    expect(sensitiveNeedsOfCategories(ORDINARY_CATEGORIES)).toEqual([]);
  });
  it('every non-sensitive need, alone or all together with their terms, is accepted', () => {
    const ordinary = ORIENTATION_NEEDS.filter((n) => !SENSITIVE_NEED_CODES.includes(n.code)).map((n) => n.code);
    for (const c of ordinary) expect(svc.sensitivityOf({ needCodes: [c] }), c).toEqual([]);
    expect(svc.sensitivityOf({ needCodes: ordinary, items: [{ categories: ['logement'], title: 'Aide au loyer' }, { categories: ['social'], title: 'Accès aux droits' }] })).toEqual([]);
  });
});

describe('record titles and labels: the platform lexicon (parcours-sensitivity) on top of the health words', () => {
  it('a record whose title reveals violence, residence status or penal justice is sensitive in an ordinary selection', () => {
    expect(svc.sensitivityOf({ items: [{ categories: ['social'], title: 'Accueil des victimes de violences conjugales' }] })).toContain('SENSITIVE_RECORD');
    expect(svc.sensitivityOf({ items: [{ categories: ['social'], title: 'Demande de titre de séjour' }] })).toContain('SENSITIVE_RECORD');
    expect(svc.sensitivityOf({ items: [{ categories: ['social'], title: 'Accompagnement SPIP' }] })).toContain('SENSITIVE_RECORD');
    expect(svc.recordSensitive({ categories: ['social'], title: 'Permanence CSAPA' })).toBe(true);
    expect(svc.recordSensitive({ categories: ['social'], title: 'Complémentaire santé solidaire' })).toBe(false);
  });
  it('an INDIVIDUAL label that names a sensitive situation is refused; the same words make a RESOURCE collection name', async () => {
    expect(svc.sensitivityOf({ label: 'Préparation titre de séjour' })).toContain('SENSITIVE_LABEL');
    expect(svc.sensitivityOf({ label: 'Sortie de prison — logement' })).toContain('SENSITIVE_LABEL');
    expect(svc.sensitivityOf({ label: 'Premier entretien logement' })).toEqual([]);
  });
});
