/**
 * R12 SEL2 (AIPD P8-SEL § 14 residual risk 1, owner « approuvé avec réserves » 02/12/2026) — the working name of an unprotected selection (contexts A
 * RESOURCE and B INDIVIDUAL) must not name or describe a person: civility + name or initial, a common first name, a relationship phrase (« fils de Mme K. »),
 * a family / dossier cue followed by a surname or an initial. Deterministic detector (src/lib/personReference.js), enforced by the server
 * (api/_services/orientation-basket.js checkLabel → LABEL_PERSON), with zero false positive on the closed vocabularies and on the catalogue titles of the repo.
 */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { PgDialect } from 'drizzle-orm/pg-core';

vi.mock('../../src/db/index.js', () => ({ db: { execute: vi.fn(async () => ({ rows: [] })) } }));

const { personReference, FIRST_NAMES } = await import('../../src/lib/personReference.js');
const { ORIENTATION_NEEDS, REASON_CODES, FOLLOW_UPS, BASKET_MODES, ITEM_KINDS } = await import('../../src/config/orientationNeeds.js');
const svc = await import('../../api/_services/orientation-basket.js');

const POSITIVE = [
  // the AIPD examples
  'Préparation Mme X', 'dossier M. Dupont', 'pour Fatima', 'fils de Mme K.',
  // civility + name / initial (any case for the long forms)
  'Mme Dupont', 'Mme D.', 'M. K', 'M Dupont logement', 'Monsieur Benali', 'madame dupont', 'Mlle Nguyen', 'Mr Smith', 'Dr Martin', 'Préparation Madame Z.',
  'RDV Mme MÜLLER', 'Mmes Durand', 'mme k.', 'pour M. et Mme Kaya',
  // relationship phrase + name / initial / civility
  'mère de Fatima', 'épouse de M. Dupont', 'fils de K.', 'Fille de Durand', 'petit-fils de Mme B', 'conjoint de Leila', 'enfants de Mme Y', 'frère d’Ahmed',
  // a common first name (case and accents ignored), in any position
  'Préparation Fatima', 'Logement Mohamed', 'yusuf emploi', 'Rendez-vous Oleksandr', 'Inès — budget', 'Accompagnement Jean-Pierre', 'pour aïcha', 'Mamadou CAF',
  'Budget de Nathalie', 'Logement Zeynep et enfants',
  // family / dossier cue + surname or initial
  'Famille Dupont', 'famille B.', 'Dossier DUPONT', 'dossier Kowalski', 'chez Benali', 'pour K.', 'Situation de la famille Ortiz', 'chez Nguyen',
];

const GENERIC = [
  'Préparation', 'Préparation logement', 'Premier entretien logement', 'Hébergement d’urgence à Strasbourg', 'Accès aux droits — ressources', 'Ressources logement',
  'Jeune sans logement, premier entretien', 'Logement, hébergement', 'Budget et dettes — mars', 'Préparation emploi et mobilité', 'Recherche de logement social',
  'Aides au loyer', 'Dossier CAF', 'Dossier logement', 'Dossier APL', 'Famille monoparentale', 'Famille nombreuse — vacances', 'Situation de surendettement',
  'Préparation RSA', 'Orientation CCAS Strasbourg', 'Démarches France Travail', 'Mobilité et permis', 'Pour information', 'Préparation rentrée scolaire',
  'Préparation Visale et garantie', 'Rendez-vous Pôle emploi', 'Suivi budget', 'Parcours emploi', 'Préparation entretien URSSAF', 'Plan B', 'Option A logement',
  'Liste 2', 'Collège Marie Curie — sorties', 'Fondation Abbé Pierre — logement', 'Saint-Vincent-de-Paul — repas', 'Rue Jean Jaurès accueil', 'Secours populaire',
  'Restos du Cœur', 'Croix-Rouge — aide alimentaire', 'Emmaüs Strasbourg', 'Préparation Noël', 'Famille et parentalité', 'Mère isolée — logement',
  'Femme de ménage — emploi', 'Enfant de 3 ans — garde', 'Mme la directrice', 'Monsieur le maire', 'Préparation M2 logement', 'Accueil de jour', 'Énergie et factures',
  'Contrat d’engagement jeune', 'Garde d’enfants', 'Situation claire', 'Foyer Notre-Dame — hébergement', 'Dossier Logement', 'Famille Monoparentale',
];

describe('personReference: civility, first names, relationship phrases, cue + surname or initial', () => {
  it.each(POSITIVE)('« %s » is a person reference', (label) => {
    expect(personReference(label)).not.toBeNull();
  });
  it.each(GENERIC)('« %s » is a generic working name', (label) => {
    expect(personReference(label)).toBeNull();
  });
  it('reports which rule matched, never the matched text', () => {
    expect(personReference('Préparation Mme X')).toEqual({ rule: 'CIVILITY' });
    expect(personReference('fils de K.')).toEqual({ rule: 'RELATION' });
    expect(personReference('pour Fatima')).toEqual({ rule: 'FIRST_NAME' });
    expect(personReference('Famille Dupont')).toEqual({ rule: 'CUE_NAME' });
    expect(personReference('')).toBeNull();
    expect(personReference(null)).toBeNull();
  });
  it('the first-name list is folded, de-duplicated, and holds no common French word that would refuse an ordinary label', () => {
    expect(FIRST_NAMES.size).toBeGreaterThan(300);
    for (const n of FIRST_NAMES) expect(n).toMatch(/^[a-z]+$/);
    for (const word of ['rose', 'claire', 'france', 'noel', 'aurore', 'ambre', 'marine', 'grace', 'ange', 'victoire', 'constant', 'blanche', 'reine', 'olive', 'max', 'ina', 'eden', 'nancy', 'lorraine']) {
      expect(FIRST_NAMES.has(word)).toBe(false);
    }
  });
});

/** the titles and names of the catalogue records shipped in the repo (CSV first column titles, the structures sample, the seed aids, the domain labels) */
function catalogueTexts() {
  const out = [];
  // a minimal RFC 4180 reader (quoted fields may hold commas, quotes and line breaks)
  const rows = (text) => {
    const out = []; let row = []; let f = ''; let q = false;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (q) { if (ch === '"' && text[i + 1] === '"') { f += '"'; i += 1; } else if (ch === '"') q = false; else f += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { row.push(f); f = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i += 1; row.push(f); out.push(row); row = []; f = ''; }
      else f += ch;
    }
    if (f || row.length) { row.push(f); out.push(row); }
    return out;
  };
  const csvTitles = (file) => {
    const [head, ...body] = rows(readFileSync(new URL(`../../data/${file}`, import.meta.url), 'utf8'));
    const col = head.findIndex((h) => /^(titre|title|nom)$/i.test(h.trim()));
    return col < 0 ? [] : body.map((r) => r[col]).filter(Boolean);
  };
  for (const f of ['aides-alsace.csv', 'demarches-alsace.csv', 'dispositifs-alsace.csv']) out.push(...csvTitles(f));
  const json = (p) => JSON.parse(readFileSync(new URL(`../../data/${p}`, import.meta.url), 'utf8'));
  for (const s of json('structures-alsace.json')) out.push(s.nom, ...(s.categories_aidees || []));
  const seed = json('seed/aids.initial.json');
  for (const a of Array.isArray(seed) ? seed : seed.aids || []) out.push(a.titre || a.title || a.nom);
  const domains = json('reference/social-domains.v1.json').domains;
  for (const d of domains) { out.push(d.fr); for (const s of d.subdomains || []) out.push(s.fr); }
  return out.filter((s) => typeof s === 'string' && s.trim());
}

describe('zero false positive on the closed vocabularies and the catalogue', () => {
  it('need labels and terms, reason codes, follow-ups, modes and item kinds are never person references', () => {
    const texts = [...ORIENTATION_NEEDS.flatMap((n) => [n.label, ...n.terms]), ...Object.values(REASON_CODES), ...Object.values(FOLLOW_UPS),
      ...Object.values(BASKET_MODES), ...Object.values(ITEM_KINDS), 'Sélection', 'Collection de ressources', 'Sélection protégée'];
    expect(texts.filter((t) => personReference(t))).toEqual([]);
  });
  it('catalogue record titles, structure names and domain labels of the repo are never person references', () => {
    const texts = catalogueTexts();
    expect(texts.length).toBeGreaterThan(100);
    expect(texts.filter((t) => personReference(t))).toEqual([]);
  });
});

describe('server enforcement: an unprotected selection refuses a working name that designates a person', () => {
  const dialect = new PgDialect();
  const ctx = { userId: 'u1', structureId: 's1', role: 'member' };
  const STAMP = '2026-12-01 10:00:00.000';
  const row = (over = {}) => ({ id: 'b1', structureId: 's1', ownerProUserId: 'u1', mode: 'INDIVIDUAL', needCodes: [], items: [], privateEncrypted: null, caseId: null,
    status: 'ACTIVE', sharedAt: null, createdAt: STAMP, updatedAt: STAMP, stamp: STAMP, lastUsedAt: STAMP, archivedAt: null, ...over });
  const fakeDb = (basket = null) => {
    const calls = [];
    return { calls, execute: vi.fn(async (q) => {
      const { sql: text, params } = dialect.sqlToQuery(q); calls.push({ text, params });
      if (text.startsWith('SELECT 1 AS ok WHERE')) return { rows: [{ ok: 1 }] };
      if (text.includes('FROM "ProOrientationBasket" b WHERE b.id')) return { rows: basket ? [basket] : [] };
      if (text.includes('count(*)::int AS n')) return { rows: [{ n: 0 }] };
      if (text.includes('RETURNING id')) return { rows: [{ id: 'b1' }] };
      return { rows: [] };
    }) };
  };
  it.each(['INDIVIDUAL', 'RESOURCE'])('%s: creation is refused with LABEL_PERSON (400) and nothing is written', async (mode) => {
    for (const label of ['Préparation Mme X', 'dossier M. Dupont', 'pour Fatima', 'fils de Mme K.']) {
      const db = fakeDb();
      const out = await svc.createBasket(ctx, { mode, label, needCodes: [] }, db, {});
      expect(out).toMatchObject({ ok: false, status: 400, code: svc.LABEL_PERSON });
      expect(out.message).toMatch(/nom générique/);
      expect(JSON.stringify(out)).not.toContain(label);
      expect(db.calls.some((c) => c.text.startsWith('INSERT'))).toBe(false);
    }
  });
  it('a rename to a person reference is refused too; a generic name is accepted', async () => {
    expect(await svc.updateBasket('b1', ctx, { label: 'Famille Dupont' }, fakeDb(row()), {})).toMatchObject({ code: svc.LABEL_PERSON });
    expect(await svc.createBasket(ctx, { mode: 'INDIVIDUAL', label: 'Premier entretien logement', needCodes: ['LOGEMENT'] }, fakeDb(row()), {})).toMatchObject({ ok: true });
  });
  it('a PROTECTED selection keeps its free working name (sealed by the protected-record mechanism; context C is outside this check)', async () => {
    expect(await svc.createBasket(ctx, { mode: 'PROTECTED', label: 'Mme D., suivi', needCodes: [] }, fakeDb(row({ mode: 'PROTECTED' })), {})).toMatchObject({ ok: true });
  });
  it('the interface maps LABEL_PERSON to its own message in the 5 translated locales (French canonical in the page)', () => {
    const page = readFileSync(new URL('../../src/pages/pro/Selections.jsx', import.meta.url), 'utf8');
    expect(page).toContain("LABEL_PERSON: t('pro:selections.err_label_person'");
    for (const lng of ['en', 'de', 'tr', 'ar', 'uk']) {
      const pro = JSON.parse(readFileSync(new URL(`../../src/i18n/locales/${lng}/pro.json`, import.meta.url), 'utf8'));
      expect(typeof pro['selections.err_label_person']).toBe('string');
      expect(pro['selections.err_label_person'].length).toBeGreaterThan(40);
    }
  });
});
