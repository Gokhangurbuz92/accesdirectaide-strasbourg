/**
 * B18 — the RSS ingestion of a « verbatim » source (CNIL, Défenseur des droits): the title and the description are stored exactly as published (byte for
 * byte when the feed gives plain text), nothing is summarised, simplified, translated or cut, no full text and no image are kept, the item is marked so no
 * later step may rewrite it, and a verbatim source whose record is incomplete is not read at all. No network beyond the feed itself (so no model call).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const TITLE = 'Pixels de suivi dans les courriels : la CNIL sollicite un premier retour d’expérience sur sa recommandation';
const DESCRIPTION = 'Le 14 avril 2026, la CNIL a publié sa recommandation sur les pixels de suivi dans les courriels. Elle invite désormais les acteurs concernés, expéditeurs de messages et fournisseurs de solutions, à effectuer un retour d’expérience jusqu’au 31 décembre 2026.';
const LONG = `${'Une phrase longue de la CNIL, reprise sans aucune coupe. '.repeat(20)}Fin.`;

const mocks = vi.hoisted(() => ({
  dbValues: vi.fn(),
  onConflict: vi.fn().mockResolvedValue([{}]),
  parseString: vi.fn(),
  fetch: vi.fn(),
  summarizeFALC: vi.fn(() => 'RÉSUMÉ'),
  findMany: vi.fn(),
}));

vi.mock('../../src/db/index.js', () => {
  const values = (v) => { mocks.dbValues(v); return { onConflictDoUpdate: mocks.onConflict, returning: vi.fn().mockResolvedValue([{ id: 'doc1' }]) }; };
  return {
    db: {
      insert: vi.fn(() => ({ values })),
      update: vi.fn(() => ({ set: vi.fn(() => ({ where: vi.fn().mockResolvedValue([]) })) })),
      query: {
        RssSource: { findMany: (...a) => mocks.findMany(...a) },
        Actualite: { findFirst: vi.fn().mockResolvedValue(null) },
        SourceDocument: { findFirst: vi.fn().mockResolvedValue(null) },
      },
    },
  };
});
vi.mock('rss-parser', () => ({ default: class { parseString(xml) { return mocks.parseString(xml); } } }));
// any summariser or model a later change might wire into the ingestion: none may be called for a verbatim source
vi.mock('../../api/lib/falc-summarizer.js', () => ({ summarizeFALC: mocks.summarizeFALC }));

const REGISTRY = [
  { id: 'cnil', name: 'CNIL - Actualités', feedUrl: 'https://www.cnil.fr/fr/rss.xml', domain: 'cnil.fr', trustLevel: 'OFFICIAL', category: 'general', enabled: true, territory: 'FRANCE',
    status: 'approved', verbatim: true, publisher: 'CNIL', rights: { headline: true, excerpt: true, fullText: false, images: false }, licence: 'CC BY-ND 4.0 FR',
    licenceUrl: 'https://creativecommons.org/licenses/by-nd/4.0/deed.fr', attribution: 'Source : CNIL – https://www.cnil.fr', evidenceUrl: 'https://www.cnil.fr/fr/mentions-legales',
    verifiedAt: '2026-11-30', hosts: ['www.cnil.fr'] },
  // a verbatim record that asks for images and has no attribution: refused as a whole (never fetched)
  { id: 'bad', name: 'Bad verbatim', feedUrl: 'https://bad.example/rss', domain: 'bad.example', trustLevel: 'OFFICIAL', enabled: true, status: 'approved', verbatim: true,
    rights: { headline: true, excerpt: true, fullText: false, images: true }, licence: 'X', licenceUrl: 'https://bad.example/l', evidenceUrl: 'https://bad.example/e', verifiedAt: '2026-11-30' },
];
vi.mock('fs', async () => {
  const actual = await vi.importActual('fs');
  const mocked = { ...actual, existsSync: vi.fn((p) => String(p).endsWith('data/news-sources.json')), readFileSync: vi.fn(() => JSON.stringify(REGISTRY)) };
  return { ...mocked, default: mocked };
});

const actualiteRows = () => mocks.dbValues.mock.calls.map((c) => c[0]).filter((v) => v && Object.prototype.hasOwnProperty.call(v, 'titre'));

describe('B18 — ingestion of a verbatim source', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    global.fetch = mocks.fetch;
    mocks.fetch.mockResolvedValue({ ok: true, status: 200, text: vi.fn().mockResolvedValue('<rss/>') });
    mocks.findMany.mockResolvedValue([
      { id: 'db-cnil', name: 'CNIL - Actualités', feed_url: 'https://www.cnil.fr/fr/rss.xml', trust_level: 'OFFICIAL', enabled: true },
      { id: 'db-bad', name: 'Bad verbatim', feed_url: 'https://bad.example/rss', trust_level: 'OFFICIAL', enabled: true },
    ]);
    mocks.parseString.mockResolvedValue({ items: [
      { title: TITLE, link: 'https://www.cnil.fr/fr/recommandation-pixels-retour-dexperience', content: DESCRIPTION, contentSnippet: DESCRIPTION, isoDate: '2026-11-20T12:00:00.000Z', enclosure: { url: 'https://www.cnil.fr/sites/photo.jpg' } },
      // CNIL double-encodes its non-breaking spaces; the Défenseur des droits wraps its lead in Drupal metadata fields
      { title: 'Ordre du jour de la séance plénière', link: 'https://www.cnil.fr/fr/odj', content: 'réunie le jeudi à 9&amp;nbsp;h&amp;nbsp;30 avec l’ordre du jour suivant&amp;nbsp;:', isoDate: '2026-11-26T12:00:00.000Z' },
      { title: 'Long', link: 'https://www.cnil.fr/fr/long', content: LONG, isoDate: '2026-11-26T12:00:00.000Z' },
    ] });
  });

  it('stores the title and the description byte for byte, no full text, no summary, no FALC text, no image, and marks the item verbatim', async () => {
    const { runIngestActualitesRss } = await import('../../api/_handlers/cron/ingest-actualites-rss.js');
    const stats = await runIngestActualitesRss({ limit: 10, runId: 'run-b18' });
    expect(stats.created).toBe(3);
    const [row, odj, long] = actualiteRows();
    expect(row.titre).toBe(TITLE);
    expect(Buffer.from(row.resume, 'utf8').equals(Buffer.from(DESCRIPTION, 'utf8'))).toBe(true);
    expect([row.contenu, row.summary_falc, row.image_url, row.key_points_falc, row.falc_status]).toEqual([null, null, null, [], 'not_applicable']);
    expect(row.raw_payload_json.verbatim).toMatchObject({ sourceId: 'cnil', attribution: 'Source : CNIL – https://www.cnil.fr', licence: 'CC BY-ND 4.0 FR',
      licenceUrl: 'https://creativecommons.org/licenses/by-nd/4.0/deed.fr' });
    expect(row.raw_payload_json.verbatim.extractedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    // the HTML entities become the characters they stand for; no word changes
    expect(odj.resume).toBe('réunie le jeudi à 9 h 30 avec l’ordre du jour suivant :');
    // never cut (the lane-A ingestion keeps 600 characters; a cut text is a modified text)
    expect(long.resume).toBe(LONG);
    expect(long.resume.length).toBeGreaterThan(600);
  });

  it('calls no summariser and makes no request beyond the feed itself (so no model is asked anything)', async () => {
    const { runIngestActualitesRss } = await import('../../api/_handlers/cron/ingest-actualites-rss.js');
    await runIngestActualitesRss({ limit: 10, runId: 'run-b18' });
    expect(mocks.summarizeFALC).not.toHaveBeenCalled();
    expect(mocks.fetch.mock.calls.map((c) => c[0])).toEqual(['https://www.cnil.fr/fr/rss.xml']);
  });

  it('a verbatim source whose record is incomplete or asks for images is not read at all', async () => {
    const { runIngestActualitesRss } = await import('../../api/_handlers/cron/ingest-actualites-rss.js');
    const stats = await runIngestActualitesRss({ limit: 10, runId: 'run-b18' });
    expect(stats.errors.join(' ')).toMatch(/Bad verbatim: verbatim source record incomplete - .*VERBATIM_IMAGES_NOT_ALLOWED.*VERBATIM_ATTRIBUTION_MISSING/);
    expect(mocks.fetch.mock.calls.some((c) => String(c[0]).includes('bad.example'))).toBe(false);
  });
});
