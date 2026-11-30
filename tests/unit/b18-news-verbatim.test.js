/**
 * B18 — the « verbatim » news lane (CNIL: CC BY-ND 4.0 FR; Défenseur des droits: CRPA L322-1). What it guarantees, checked here without a database:
 *   1. the registry: a verbatim source carries its attribution, licence (with link), evidence and date, and never asks for a full text or an image —
 *      an incomplete record shows nothing (fail-closed);
 *   2. the text: HTML becomes text with the SAME words (plain text stays byte-identical; entities and the feed's metadata blocks only);
 *   3. what a visitor receives: the title and excerpt unchanged with the attribution block, no summary, FALC text, full text or image;
 *   4. no later step may rewrite it: the guard, the editorial workflow (ADA articles only), the FALC endpoint, the translations, the translation script,
 *      the FALC retry, and the automatic verifier (verbatim lane only, title and excerpt only).
 */
import fs from 'node:fs';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { VERBATIM_LOCKED_FIELDS, assertVerbatimPatch, isVerbatimRow, verbatimSourceProblems, verbatimText, verbatimTitle } from '../../api/_services/news/verbatim.js';
import { sourceRights } from '../../api/_services/news/editorial.js';
import { buildNewsFeed, enrichItem, loadRegistry, verbatimViewOf } from '../../api/_services/news/feed.js';
import { editorialWorkflow } from '../../api/_services/news/editorial-workflow.js';
import { offlineChecks, pageDates } from '../../api/_services/news-verification.js';
import { REUSE_BY_HOST, isReuseOpen } from '../../api/_services/verification/reuse.js';

const mocks = vi.hoisted(() => ({ row: null }));
vi.mock('../../src/db/index.js', () => ({
  db: {
    query: { Actualite: { findFirst: vi.fn(async () => mocks.row) } },
    select: vi.fn(() => ({ from: vi.fn(() => ({ where: vi.fn(() => { const p = Promise.resolve(mocks.row ? [mocks.row] : []); return Object.assign(p, { limit: vi.fn(async () => (mocks.row ? [mocks.row] : [])) }); }) })) })),
  },
}));
vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn(async () => ({ allowed: true })), getClientIp: () => '127.0.0.1', getRateLimitStatus: () => 429 }));

const NOW = new Date('2026-12-01T10:00:00Z');
const registryList = JSON.parse(fs.readFileSync('data/news-sources.json', 'utf8'));
const registry = loadRegistry(registryList);
const byId = Object.fromEntries(registryList.map((s) => [s.id, s]));
const CNIL_URL = 'https://www.cnil.fr/fr/recommandation-pixels-retour-dexperience';
const DDD_URL = 'https://www.defenseurdesdroits.fr/remise-du-prix-de-these-2026-du-defenseur-des-droits-1261';
const TITLE = 'Pixels de suivi dans les courriels : la CNIL sollicite un premier retour d’expérience sur sa recommandation';
const EXCERPT = 'Le 14 avril 2026, la CNIL a publié sa recommandation sur les pixels de suivi dans les courriels.';
const verbatimRow = (o = {}) => ({ id: 'v1', slug: 'pixels-v1', titre: TITLE, resume: EXCERPT, contenu: null, statut: 'publie', canonical_url: CNIL_URL, type_actu: 'info',
  date_publication: new Date('2026-11-20T12:00:00Z'), fetched_at: new Date('2026-11-21T06:00:00Z'), auto_publish: true, published_at: new Date('2026-11-21T07:00:00Z'),
  summary_falc: null, key_points_falc: [], image_url: null, raw_payload_json: { verbatim: { sourceId: 'cnil' } }, ...o });

describe('1. registry — verbatim sources', () => {
  const verbatim = registryList.filter((s) => s.verbatim === true);
  it('exactly CNIL and the Défenseur des droits, each with attribution, licence + link, evidence, date and no image or full-text right; CNIL open, DDD held for its prior agreement', () => {
    expect(verbatim.map((s) => s.id).sort()).toEqual(['cnil', 'defenseur_droits']);
    for (const s of verbatim) {
      expect(verbatimSourceProblems(s), s.id).toEqual([]);
      // 01/12/2026: the DDD legal notice excludes contents with personal data « sauf accord préalable des intéressés » — held until its written answer
      expect([s.enabled, s.status, s.verifiedAt], s.id).toEqual(s.id === 'cnil' ? [true, 'approved', '2026-11-30'] : [false, 'pending', '2026-11-30']);
      if (s.id === 'defenseur_droits') expect(s.disabledReason).toMatch(/accord préalable/);
      expect(s.rights, s.id).toEqual({ headline: true, excerpt: true, fullText: false, images: false });
      expect(s.licenceUrl, s.id).toMatch(/^https:\/\//);
      expect(s.evidenceUrl, s.id).toMatch(/^https:\/\//);
      expect(s.reuse, s.id).toMatch(/sans résumé, sans FALC, sans traduction/);
      if (s.id === 'cnil') expect(s.disabledReason, s.id).toBeUndefined();
      expect(sourceRights(s, NOW).lane, s.id).toBe(s.enabled ? 'V' : 'BLOCKED');   // a held source shows nothing
    }
    expect(byId.cnil.attribution).toBe('Source : CNIL – https://www.cnil.fr');
    expect(byId.cnil.licence).toBe('CC BY-ND 4.0 FR');
    expect(byId.cnil.licenceUrl).toBe('https://creativecommons.org/licenses/by-nd/4.0/deed.fr');
    expect(byId.defenseur_droits.attribution).toBe('Source : Défenseur des droits – https://www.defenseurdesdroits.fr');
    expect(byId.cnil.feedUrl).toBe('https://www.cnil.fr/fr/rss.xml');
    expect(byId.defenseur_droits.feedUrl).toBe('https://www.defenseurdesdroits.fr/rss/actualites');
  });
  it('fail-closed: a verbatim record that asks for images or the full text, or lacks its attribution or licence link, shows nothing', () => {
    const ok = byId.cnil;
    for (const bad of [{ rights: { ...ok.rights, images: true } }, { rights: { ...ok.rights, fullText: true } }, { attribution: '' }, { attribution: 'CNIL' }, { licenceUrl: 'http://x' },
      { licence: '' }, { rights: { ...ok.rights, excerpt: false } }]) {
      expect(sourceRights({ ...ok, ...bad }, NOW)).toMatchObject({ lane: 'BLOCKED', reason: 'VERBATIM_RECORD_INVALID' });
    }
    expect(sourceRights({ ...ok, verifiedAt: '2025-11-01' }, NOW).lane).toBe('BLOCKED');   // evidence older than a year
  });
  it('the reuse registry lets the news verifier publish them, but no content record may excerpt them or write from them (verbatim-only)', () => {
    for (const h of ['www.cnil.fr', 'www.defenseurdesdroits.fr']) expect(REUSE_BY_HOST[h]).toMatchObject({ status: 'open', profile: 'generic', verbatimOnly: true, checkedAt: '2026-11-30' });
    expect(isReuseOpen(CNIL_URL)).toBe(false);
    expect(isReuseOpen(DDD_URL)).toBe(false);
    expect(isReuseOpen('https://www.service-public.gouv.fr/particuliers/actualites/A1')).toBe(true);
  });
});

describe('2. the text keeps its words', () => {
  it('plain text is byte-identical', () => {
    for (const s of [EXCERPT, TITLE, 'La Commission nationale de l\'informatique et des libertés s’est réunie « hier » : 9 h 30 !']) {
      expect(Buffer.from(verbatimText(s)).equals(Buffer.from(s))).toBe(true);
    }
    expect(verbatimTitle(TITLE)).toBe(TITLE);
  });
  it('entities (CNIL double-encodes them) become their characters; non-breaking spaces stay as published', () => {
    expect(verbatimText('guide «&amp;nbsp;IA en contexte de soins&amp;nbsp;»')).toBe('guide « IA en contexte de soins »');
    expect(verbatimText('l&#8217;ordre &eacute;tabli')).toBe('l’ordre établi');
  });
  it('the Défenseur des droits feed: its metadata blocks (repeated title, keywords, author account, timestamp) are dropped, the lead is unchanged', () => {
    const lead = 'Le 26 novembre 2026, le douzième Prix de thèse du Défenseur des droits a été remis par François-Noël Buffet à deux co-lauréat·es.';
    const html = `<span class="field field--name-title field--type-string field--label-hidden">Remise du Prix de thèse 2026 du Défenseur des droits</span>


<div class="tag-term ">
      <ul class="tag-term-list">
              <li class="tag-term-item">
          <a href="https://www.defenseurdesdroits.fr/index%2ephp/recherche?field_thematic_tref%5B1%5D=13">Éducation</a>
        </li>
          </ul>
  </div>
<span class="field field--name-uid field--type-entity-reference field--label-hidden"><span lang about="https://www.defenseurdesdroits.fr/index%2ephp/users/jbrami" typeof="schema:Person" property="schema:name" datatype>JBRAMI</span></span>
<span class="field field--name-created field--type-created field--label-hidden"><time datetime="2026-11-27T10:24:07+01:00" title="Vendredi 27 novembre 2026 - 10:24" class="datetime">ven 27/11/2026 - 10:24</time>
</span>
                ${lead}
              `;
    expect(verbatimText(html)).toBe(lead);
    expect(verbatimText(`${html.replace(lead, `${lead}\nElle se compose de 5 volets.`)}`)).toBe(`${lead}\nElle se compose de 5 volets.`);
  });
});

describe('3. what a visitor receives (lane V)', () => {
  it('the title and excerpt unchanged with the attribution block; never a summary, FALC text, full text or image, even if a row carries one', () => {
    const row = verbatimRow({ summary_falc: 'Texte FALC', contenu: '<p>texte intégral</p>', image_url: 'https://www.cnil.fr/photo.jpg',
      raw_payload_json: { verbatim: {}, ada: { image: { url: 'https://x.example/i.jpg', alt: 'a', credit: 'c', licence: 'l' } } } });
    const c = enrichItem(row, registry, NOW);
    expect([c.lane, c.titre, c.resume, c.summary_falc, c.contenu, c.image, c.externalOnly, c.language]).toEqual(['V', TITLE, EXCERPT, null, null, null, false, 'fr']);
    expect(c.key_points_falc).toEqual([]);
    expect(c.verbatim).toEqual({ attribution: 'Source : CNIL – https://www.cnil.fr', licence: 'CC BY-ND 4.0 FR', licenceUrl: 'https://creativecommons.org/licenses/by-nd/4.0/deed.fr',
      evidenceUrl: 'https://www.cnil.fr/fr/mentions-legales', publisher: 'CNIL', extractedAt: row.fetched_at, sourceUrl: CNIL_URL });
    expect(c.publisher).toBe('CNIL');
  });
  it('a verbatim item leads its own card in the feed (it is not a link-only report)', () => {
    const feed = buildNewsFeed([verbatimRow()], { group: true }, registry, NOW);
    expect(feed.items.map((i) => [i.id, i.lane])).toEqual([['v1', 'V']]);
  });
  it('the legacy list and the search see the same rule', () => {
    expect(verbatimViewOf(verbatimRow(), registry, NOW)).toMatchObject({ shown: true, verbatim: { attribution: 'Source : CNIL – https://www.cnil.fr' } });
    expect(verbatimViewOf({ canonical_url: 'https://www.service-public.gouv.fr/particuliers/actualites/A1' }, registry, NOW)).toBeNull();
    const broken = loadRegistry(registryList.map((s) => (s.id === 'cnil' ? { ...s, attribution: '' } : s)));
    expect(verbatimViewOf(verbatimRow(), broken, NOW)).toEqual({ shown: false, verbatim: null });
  });
  it('the public handler serves the attribution and drops anything derived, and the search lists the title only', () => {
    const handler = fs.readFileSync('api/_handlers/actualites.js', 'utf8');
    expect(handler).toMatch(/news\?\.lane === 'V' \? \{ summary_falc: null, key_points_falc: \[\], contenu: null, image_url: null, verbatim: news\.verbatim \}/);
    expect(handler).toMatch(/fetched_at: true \};/);
    expect(fs.readFileSync('api/_handlers/search.js', 'utf8')).toMatch(/description: vv \? null : a\.resume/);
  });
});

describe('4. no later step may rewrite a verbatim item', () => {
  it('the guard refuses any change to the words and any derived text or image; status changes pass', () => {
    const row = verbatimRow();
    expect(VERBATIM_LOCKED_FIELDS).toEqual(['titre', 'resume', 'contenu', 'summary_falc', 'key_points_falc', 'image_url']);
    for (const patch of [{ titre: 'Titre réécrit' }, { resume: 'Résumé simplifié' }, { summary_falc: 'FALC' }, { key_points_falc: ['point'] }, { contenu: 'texte' }, { image_url: 'https://x/i.jpg' }]) {
      expect(() => assertVerbatimPatch(row, patch), JSON.stringify(patch)).toThrow(/VERBATIM_LOCKED/);
    }
    expect(() => assertVerbatimPatch(row, { statut: 'publie', commentaire_statut: 'ok', titre: TITLE })).not.toThrow();
    // a row without the mark is still protected by its address (registry)
    const unmarked = verbatimRow({ raw_payload_json: null });
    expect(isVerbatimRow(unmarked)).toBe(false);
    expect(isVerbatimRow(unmarked, registry)).toBe(true);
    expect(() => assertVerbatimPatch(unmarked, { resume: 'autre' }, registry)).toThrow(/VERBATIM_LOCKED/);
    expect(() => assertVerbatimPatch({ ...unmarked, canonical_url: 'https://www.service-public.gouv.fr/particuliers/actualites/A1' }, { resume: 'autre' }, registry)).not.toThrow();
  });
  it('the editorial workflow reaches only ADA articles: correcting or saving an imported verbatim item finds nothing and writes nothing', async () => {
    const update = vi.fn();
    const where = vi.fn(() => ({ limit: vi.fn(async () => []) }));   // the type_actu = 'ada_original' filter: an RSS row never matches
    const db = { select: vi.fn(() => ({ from: vi.fn(() => ({ where })) })), update, insert: vi.fn(() => ({ values: vi.fn(async () => {}) })) };
    const wf = editorialWorkflow({ db, schema: { Actualite: { id: 'id', type_actu: 'type_actu' }, AuditLog: {} }, ops: { eq: (a, b) => [a, b], and: (...x) => x } });
    await expect(wf.correct('admin', 'v1', { note: 'Correction du texte', resume: 'Résumé réécrit' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(wf.save('admin', { titre: 'Titre réécrit', resume: 'x', contenu: 'y' }, 'v1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(update).not.toHaveBeenCalled();
    const src = fs.readFileSync('api/_services/news/editorial-workflow.js', 'utf8');
    expect(src.match(/assertVerbatimPatch\(row,/g)).toHaveLength(2);
  });
  it('the automatic verifier publishes these publishers only from the verbatim lane, title and excerpt only, with no text of ADA attached', () => {
    const ctx = { now: NOW, takenTitles: new Set() };
    expect(offlineChecks(verbatimRow({ statut: 'brouillon' }), ctx).reasons).toEqual([]);
    expect(offlineChecks(verbatimRow({ raw_payload_json: null }), ctx).reasons.join(' ')).toMatch(/voie « verbatim »/);
    expect(offlineChecks(verbatimRow({ contenu: 'texte intégral' }), ctx).reasons.join(' ')).toMatch(/texte intégral non autorisé/);
    expect(offlineChecks(verbatimRow({ summary_falc: 'FALC' }), ctx).reasons.join(' ')).toMatch(/non rédigé par l’éditeur/);
  });
  it('the verifier reads the date element of both publishers’ pages (and not the dates of the related-items lists)', () => {
    expect(pageDates("<h1><span>Titre</span></h1>\n <p class='ctn-gen-auteur'>27 novembre 2026</p>")).toEqual(['2026-11-27']);
    expect(pageDates('<p class="heading-date">27 novembre 2026</p>')).toEqual(['2026-11-27']);
    expect(pageDates('<p class="date">24 novembre 2026</p>')).toEqual([]);
  });
  it('the public FALC endpoint offers no simplified version of a verbatim item (stored or previewed)', async () => {
    mocks.row = verbatimRow({ summary_falc: null });
    const { default: handler } = await import('../../api/_handlers/public/falc/summarize.js');
    const res = { code: 0, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await handler({ method: 'POST', body: { entityId: 'v1', type: 'actualite' }, headers: {} }, res);
    expect([res.code, res.body.code, res.body.summary_falc]).toEqual([409, 'VERBATIM_SOURCE', undefined]);
  });
  it('no translation of a verbatim item is ever served, and the translation script skips it', async () => {
    mocks.row = verbatimRow();
    const { default: handler } = await import('../../api/_handlers/translations.js');
    const res = { code: 0, body: null, headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await handler({ method: 'GET', url: '/api/translations/actualite/pixels-v1?lang=en', query: { lang: 'en' }, headers: {} }, res);
    expect(res.code).toBe(404);
    const list = { ...res, code: 0, body: null };
    await handler({ method: 'GET', url: '/api/translations/actualite?lang=en', query: { lang: 'en' }, headers: {} }, list);
    expect([list.code, list.body.items]).toEqual([200, {}]);
    const { translatable } = await import('../../scripts/translate-content.mjs');
    expect(translatable('actualite', { slug: 'x', verbatim: { attribution: 'Source : CNIL – https://www.cnil.fr' } })).toBe(false);
    expect(translatable('actualite', { slug: 'x', news: { lane: 'V' } })).toBe(false);
    expect(translatable('actualite', { slug: 'x', news: { lane: 'A' } })).toBe(true);
    expect(translatable('aide', { slug: 'x', verbatim: true })).toBe(true);
  });
  it('the FALC retry of the moderation leaves verbatim items out', () => {
    expect(fs.readFileSync('api/_handlers/admin/actions.js', 'utf8')).toMatch(/action === 'RETRY_FALC' \? \[sql`\(\$\{Actualite\.raw_payload_json\} -> 'verbatim'\) IS NULL`\]/);
  });
  beforeEach(() => { mocks.row = null; });
});
