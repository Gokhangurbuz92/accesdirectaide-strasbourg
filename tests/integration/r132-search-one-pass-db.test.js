/**
 * R13.2 (A9/Q05 R13.1, P2 performance) — on REAL PostgreSQL: the word searches no longer run a separate best-match scan (bestMatchCondition) before the
 * items query. One word → `matchCount >= 1` (no pre-scan); several words → the match count computed once in a MATERIALIZED CTE. This file proves the
 * results are IDENTICAL to the previous two-pass strategy (kept as the reference through setBestMatchModeForTests): same ids, same order, same ranks,
 * same totals, same facets, same pages — for aides, démarches, dispositifs, structures and the global search (actualités, guides), over single-word,
 * multi-word, synonym, empty, no-match and partly-matching queries. Visibility (strict mode) is unchanged: hidden synthetic rows never appear.
 * Synthetic rows only; skipped without DATABASE_URL.
 */
import { vi, afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';

vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1'), getRateLimitStatus: vi.fn().mockReturnValue(429) }));
// the global search caches its answer: both strategies must really run
vi.mock('../../api/lib/search-cache.js', () => ({ cachedSearch: vi.fn(async (_key, fn) => ({ data: await fn(), cached: false })) }));

const hasDatabase = !!process.env.DATABASE_URL;
const N = String(Date.now()).slice(-7);
const TAG = `zqv${N}`;   // a word that exists only in this file's rows
const P = `r132-${N}`;
const mk = () => ({ statusCode: 200, body: null, headers: {}, status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; }, setHeader() {}, end() { return this; } });
const render = (q) => new PgDialect().sqlToQuery(q).sql;

const QUERIES = [
  '',                                  // no query: no word plan (unchanged path)
  TAG,                                 // one word, only the synthetic rows
  'logement',                          // one word with synonyms
  'hébergement',                       // a synonym of logement (accents folded)
  `logement ${TAG}`,                   // two words, both found
  `aide alimentaire ${TAG}`,           // three words, best level 3 on one row only
  `logement zzqqxxwv${N}`,             // two words, one found nowhere: best level 1
  `zzqqxxwv${N}`,                      // one word, no match
  `zzqqxxwv${N} wwkkyy${N}`,           // two words, no match
  'CCAS Strasbourg',                   // the R27 example
  `ccas ${TAG} strasbourg`,            // three words, a four-letter word-start term
];

describe.skipIf(!hasDatabase)('R13.2: one-pass best-match search = the previous two-pass search (real DB)', () => {
  let db; let q; let handler;
  /** @type {string[]} */
  let statements = [];
  let spy;

  /** runs fn under both strategies and returns [twoPass, onePass] */
  const both = async (fn) => {
    const prev = q.setBestMatchModeForTests('two-pass');
    try {
      const before = await fn();
      q.setBestMatchModeForTests('one-pass');
      const after = await fn();
      return [before, after];
    } finally { q.setBestMatchModeForTests(prev); }
  };
  const globalSearch = async (query) => {
    const r = mk();
    await handler({ method: 'POST', url: '/api/search', headers: {}, query: {}, body: { query, limit: 10 } }, r);
    expect(r.statusCode, JSON.stringify(r.body).slice(0, 300)).toBe(200);
    const { actualites, guides, demarches, dispositifs, structures, items, total } = r.body;
    return { actualites, guides, demarches, dispositifs, structures, items, total };
  };

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    q = await import('../../api/lib/search-query.js');
    ({ default: handler } = await import('../../api/_handlers/search.js'));
    const ok = { statut: 'publie', vs: 'VERIFIED' };
    const aide = (id, titre, cestQuoi, theme, visible = true) => db.execute(sql`INSERT INTO "Aide" (id, slug, titre, cest_quoi, theme, "providerName", audiences, territoires, statut, launch_eligible, verification_status, verified_by, territory_verified, date_verification, data_origin, source_url, published_at, "updatedAt")
      VALUES (${`${P}-a-${id}`}, ${`${P}-a-${id}`}, ${titre}, ${cestQuoi}, ${theme}, 'Organisme R132', ${'{tout_public}'}::text[], ${'{Strasbourg}'}::text[], ${ok.statut}, ${visible}, ${visible ? ok.vs : 'UNVERIFIED'}, 'reviewer-seed@example.test', true, NOW(), 'official', 'https://www.service-public.fr/particuliers/vosdroits/F1', NOW() - make_interval(days => ${id.length}), NOW())`);
    await aide('1', `Aide au logement ${TAG}`, 'Pour payer le loyer.', 'logement');
    await aide('2', `Hébergement d’urgence ${TAG}`, 'Un abri pour la nuit.', 'logement');
    await aide('3', `Aide alimentaire ${TAG}`, 'Colis et épicerie solidaire.', 'famille');
    await aide('44', `Aide ${TAG}`, 'Aide alimentaire et logement temporaire.', 'famille');
    await aide('555', `Logement social ${TAG}`, 'Demande de logement HLM.', 'logement');
    await aide('hid', `Aide au logement cachée ${TAG}`, 'Non vérifiée.', 'logement', false);
    const demarche = (id, titre, desc, visible = true) => db.execute(sql`INSERT INTO "Demarche" (id, slug, titre, description_courte, statut, departements, launch_eligible, verification_status, verified_by, territory_verified, data_origin, date_verification, source_url, published_at, "updatedAt")
      VALUES (${`${P}-d-${id}`}, ${`${P}-d-${id}`}, ${titre}, ${desc}, 'publie', ARRAY[]::text[], ${visible}, ${visible ? 'VERIFIED' : 'UNVERIFIED'}, 'rev-1', true, 'official', NOW(), 'https://www.service-public.fr/d', NOW() - make_interval(days => ${id.length}), NOW())`);
    await demarche('1', `Demander un logement social ${TAG}`, 'Dossier unique.');
    await demarche('2', `Aide alimentaire : où s’adresser ${TAG}`, 'Banques alimentaires.');
    await demarche('33', `Changer d’adresse ${TAG}`, 'Après un déménagement dans un nouveau logement.');
    await demarche('hid', `Logement caché ${TAG}`, 'Non vérifiée.', false);
    const dispositif = (id, titre, falc, visible = true) => db.execute(sql`INSERT INTO "Dispositif" (id, slug, titre, public, summary_falc, statut, verification_status, verified_by, date_verification, territory_verified, launch_eligible, data_origin, source_url, published_at, "updatedAt")
      VALUES (${`${P}-x-${id}`}, ${`${P}-x-${id}`}, ${titre}, ARRAY['Tous'], ${falc}, 'publie', ${visible ? 'VERIFIED' : 'UNVERIFIED'}, 'ada-veille-automatique', NOW(), true, ${visible}, 'official', 'https://www.service-public.gouv.fr/x', NOW(), NOW())`);
    await dispositif('1', `Aide personnalisée au logement ${TAG}`, 'Une aide pour le loyer.');
    await dispositif('2', `Aide alimentaire d’urgence ${TAG}`, 'Des repas.');
    await dispositif('3', `Hébergement ${TAG}`, 'Un logement provisoire.');
    await dispositif('hid', `Logement caché ${TAG}`, 'Non vérifié.', false);
    const place = (id, nom, type, ville, services, visible = true) => db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, description_courte, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees,
      statut, launch_eligible, verification_status, verified_by, territory_verified, data_origin, date_verification, source_url, insee_codes, quality_score, "updatedAt", "createdAt")
      VALUES (${`${P}-s-${id}`}, ${nom}, ${`${P}-s-${id}`}, ${type}, ${`Lieu ${TAG}.`}, '1 rue', ${ville}, '67000', false, ${`{${services.join(',')}}`}::text[], ARRAY['tout_public'], ARRAY['social'],
      'actif', ${visible}, ${visible ? 'VERIFIED' : 'UNVERIFIED'}, 'reviewer@example.test', true, 'official', NOW(), 'https://example.test/s', ARRAY['67482'], ${id.length}, NOW(), NOW())`);
    const CCAS = "CCAS (centre communal d'action sociale)";
    await place('1', `CCAS de Strasbourg ${TAG}`, CCAS, 'Strasbourg', ['aide alimentaire', 'domiciliation']);
    await place('2', `CCAS de Bischheim ${TAG}`, CCAS, 'Bischheim', ['aide au logement']);
    await place('3', `Accueil de jour ${TAG}`, 'Association', 'Strasbourg', ['hébergement d’urgence', 'aide alimentaire']);
    await place('44', `Épicerie solidaire ${TAG}`, 'Association', 'Schiltigheim', ['aide alimentaire']);
    await place('555', `Agence logement ${TAG}`, 'Association', 'Strasbourg', ['logement social']);
    await place('hid', `CCAS caché ${TAG}`, CCAS, 'Strasbourg', ['logement'], false);
    const guide = (id, titre, intro, statut = 'publie') => db.execute(sql`INSERT INTO "Guide" (id, slug, titre, statut, categorie, publics, contexte, mots_cles, sources_urls, contenu_json, published_at, "createdAt", "updatedAt")
      VALUES (${`${P}-g-${id}`}, ${`${P}-g-${id}`}, ${titre}, ${statut}, 'droits', '{}', ${'{logement}'}::text[], ${`{${TAG}}`}::text[], '{}', ${JSON.stringify({ intro })}::jsonb, NOW(), NOW(), NOW())`);
    await guide('1', `Trouver un logement ${TAG}`, 'Les démarches pour se loger.');
    await guide('2', `Aide alimentaire ${TAG}`, 'Où trouver de l’aide alimentaire.');
    await guide('hid', `Logement brouillon ${TAG}`, 'Brouillon.', 'brouillon');
    const news = (id, titre, resume, statut = 'publie') => db.execute(sql`INSERT INTO "Actualite" (id, titre, resume, contenu, statut, slug, canonical_url, date_publication, published_at, type_actu, key_points_falc, departements, tags, score_fiabilite, "updatedAt", auto_publish)
      VALUES (${`${P}-n-${id}`}, ${titre}, ${resume}, ${'<p>Texte</p>'}, ${statut}, ${`${P}-n-${id}`}, ${`https://example.test/${P}-n-${id}`}, NOW() - make_interval(days => ${id.length}), NOW(), 'info', '{}', '{}', '{}', 0, NOW(), true)`);
    await news('1', `Logement : nouvelles règles ${TAG}`, 'Les aides au logement changent.');
    await news('22', `Aide alimentaire ${TAG}`, 'Plus de colis cet hiver.');
    await news('hid', `Logement brouillon ${TAG}`, 'Brouillon.', 'brouillon');
    spy = vi.spyOn(db, 'execute');
  });
  afterEach(() => { statements = []; spy?.mockClear(); });
  afterAll(async () => {
    spy?.mockRestore();
    if (!db) return;
    for (const t of ['Aide', 'Demarche', 'Dispositif', 'Structure', 'Guide', 'Actualite']) await db.execute(sql`DELETE FROM ${sql.raw(`"${t}"`)} WHERE id LIKE ${`${P}-%`}`);
  });

  it('aides: same items, ranks, totals, facets and pages (relevance and default order)', async () => {
    for (const query of QUERIES) {
      for (const extra of [{ sort: 'pertinence', pageSize: 20 }, { pageSize: 2, page: 1 }, { pageSize: 2, page: 2, sort: 'pertinence' }, { pageSize: 3, page: 99 }, { theme: 'logement', sort: 'pertinence' }]) {
        const [a, b] = await both(() => q.searchAides({ q: query, ...extra }));
        expect(b, `${query} ${JSON.stringify(extra)}`).toEqual(a);
      }
    }
    const [a, b] = await both(() => q.searchAides({ q: `logement ${TAG}`, sort: 'pertinence' }));
    expect(b.items.map((i) => i.id)).toEqual(a.items.map((i) => i.id));
    expect(a.items.map((i) => i.id)).toEqual(expect.arrayContaining([`${P}-a-1`, `${P}-a-555`]));
    expect(JSON.stringify([a, b])).not.toContain(`${P}-a-hid`);   // visibility unchanged
  });

  it('démarches: same items, ranks, totals and pages', async () => {
    for (const query of QUERIES) {
      for (const extra of [{ sort: 'pertinence' }, {}, { pageSize: 1, page: 2 }, { pageSize: 2, page: 50 }]) {
        const [a, b] = await both(() => q.searchDemarches({ q: query, ...extra }));
        expect(b, `${query} ${JSON.stringify(extra)}`).toEqual(a);
        expect(JSON.stringify(b)).not.toContain(`${P}-d-hid`);
      }
    }
    const [, b] = await both(() => q.searchDemarches({ q: `logement ${TAG}` }));
    expect(b.items.map((i) => i.id)).toEqual(expect.arrayContaining([`${P}-d-1`, `${P}-d-33`]));
  });

  it('dispositifs: same items, same order, same pages', async () => {
    for (const query of QUERIES) {
      for (const extra of [{}, { pageSize: 1, page: 2 }, { pageSize: 50 }]) {
        const [a, b] = await both(() => q.searchDispositifs({ q: query, ...extra }));
        expect(b, `${query} ${JSON.stringify(extra)}`).toEqual(a);
        expect(JSON.stringify(b)).not.toContain(`${P}-x-hid`);
      }
    }
    const [, b] = await both(() => q.searchDispositifs({ q: `aide alimentaire ${TAG}` }));
    expect(b.items.map((i) => i.id)).toEqual([`${P}-x-2`]);   // only the record with the three words
  });

  it('structures: same items, ranks, totals and pages, with and without filters (incl. a page past the last result)', async () => {
    for (const query of QUERIES) {
      for (const extra of [{ sort: 'pertinence', pageSize: 12 }, { pageSize: 2, page: 2, sort: 'pertinence' }, { pageSize: 5, page: 40 }, { city: 'Strasbourg', sort: 'pertinence' }, { serves: '67482', sort: 'quality' }]) {
        const [a, b] = await both(() => q.searchStructures({ q: query, ...extra }));
        expect(b, `${query} ${JSON.stringify(extra)}`).toEqual(a);
        expect(JSON.stringify(b)).not.toContain(`${P}-s-hid`);
      }
    }
    const [a] = await both(() => q.searchStructures({ q: `ccas ${TAG} strasbourg`, sort: 'pertinence' }));
    expect(a.items.map((i) => i.id)).toEqual([`${P}-s-1`]);
    expect(a.total).toBe(1);
  });

  it('global search (actualités, guides and every other group): same answer', async () => {
    for (const query of QUERIES.filter(Boolean)) {
      const [a, b] = await both(() => globalSearch(query));
      expect(b, query).toEqual(a);
    }
    const [, b] = await both(() => globalSearch(`logement ${TAG}`));
    expect(b.guides.map((g) => g.id)).toContain(`${P}-g-1`);
    expect(b.actualites.map((n) => n.id)).toContain(`${P}-n-1`);
    expect(JSON.stringify(b)).not.toMatch(new RegExp(`${P}-[gn]-hid`));
  });

  it('one pass: no separate best-match scan; several words use ONE MATERIALIZED CTE per statement', async () => {
    const prev = q.setBestMatchModeForTests('one-pass');
    try {
      spy.mockClear();
      await q.searchStructures({ q: 'logement', sort: 'pertinence' });
      statements = spy.mock.calls.map(([s]) => render(s));
      expect(statements.some((s) => s.includes('AS best'))).toBe(false);
      expect(statements.some((s) => s.includes('best_match'))).toBe(false);   // one word: `matchCount >= 1`, no CTE

      spy.mockClear();
      await q.searchStructures({ q: `logement ${TAG}`, sort: 'pertinence' });
      statements = spy.mock.calls.map(([s]) => render(s));
      expect(statements.some((s) => s.includes('AS best'))).toBe(false);
      const items = statements.find((s) => s.includes('count(*) OVER ()'));
      expect(items).toMatch(/^WITH best_match AS MATERIALIZED \(SELECT id, /);

      spy.mockClear();
      await q.searchAides({ q: `logement ${TAG}`, sort: 'pertinence' });
      statements = spy.mock.calls.map(([s]) => render(s));
      expect(statements.some((s) => s.includes('AS best'))).toBe(false);
      expect(statements.filter((s) => s.trim().startsWith('WITH best_match AS MATERIALIZED')).length).toBe(3);   // items, count, facets
    } finally { q.setBestMatchModeForTests(prev); }
  });

  it('the reference mode really is the previous two-pass strategy (a separate best-match scan)', async () => {
    const prev = q.setBestMatchModeForTests('two-pass');
    try {
      spy.mockClear();
      await q.searchStructures({ q: 'logement', sort: 'pertinence' });
      expect(spy.mock.calls.map(([s]) => render(s)).some((s) => s.includes('AS best'))).toBe(true);
    } finally { q.setBestMatchModeForTests(prev); }
  });
});
