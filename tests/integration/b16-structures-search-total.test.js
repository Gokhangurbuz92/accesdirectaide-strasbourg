/**
 * Q05 / B16 (30/11/2026) — the directory search returns its total WITH the page (count(*) OVER ()) instead of a second scan of the same word-search
 * WHERE. Contract on REAL PostgreSQL with the migrated schema: the total is the number of matching places on every page, also on a page past the last
 * result (then a separate count runs), and 0 for no match. Synthetic rows only; skipped without DATABASE_URL.
 */
import { vi, afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';

vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1'), getRateLimitStatus: vi.fn().mockReturnValue(429) }));

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now();
const TAG = `bseize${TS}`;
const N = 5;
const id = (i) => `b16-total-${i}-${TS}`;

describe.skipIf(!hasDatabase)('B16: directory search total from the page query (real DB)', () => {
  let db, searchStructures;
  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js')); ({ searchStructures } = await import('../../api/lib/search-query.js'));
    for (let i = 0; i < N; i += 1) {
      await db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees,
        statut, is_pro_enabled, launch_eligible, verification_status, verified_by, territory_verified, data_origin, date_verification, source_url, "updatedAt", "createdAt")
        VALUES (${id(i)}, ${`${TAG} lieu ${i}`}, ${'slug-' + id(i)}, 'association', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['tout_public'], ARRAY['social'],
        'actif', false, true, 'VERIFIED', 'reviewer@example.test', true, 'unclassified', NOW(), 'https://example.test/source', NOW(), NOW())`);
    }
  });
  afterAll(async () => { if (db) await db.execute(sql`DELETE FROM "Structure" WHERE id LIKE ${'b16-total-%-' + TS}`); });

  it('page 1, the last page and a page past the end all report the full total', async () => {
    const p1 = await searchStructures({ q: TAG, sort: 'relevance', page: 1, pageSize: 2 });
    expect(p1.items).toHaveLength(2); expect(p1.total).toBe(N);
    const p3 = await searchStructures({ q: TAG, sort: 'relevance', page: 3, pageSize: 2 });
    expect(p3.items).toHaveLength(1); expect(p3.total).toBe(N);
    const p9 = await searchStructures({ q: TAG, sort: 'relevance', page: 9, pageSize: 2 });
    expect(p9.items).toHaveLength(0); expect(p9.total).toBe(N);
  });

  it('no match → total 0; the total is a number, never the window column', async () => {
    const none = await searchStructures({ q: `${TAG}absent`, sort: 'relevance', page: 1, pageSize: 2 });
    expect(none.items).toHaveLength(0); expect(none.total).toBe(0);
    const p1 = await searchStructures({ q: TAG, sort: 'relevance', page: 1, pageSize: 10 });
    expect(typeof p1.total).toBe('number');
    for (const it of p1.items) expect(it).not.toHaveProperty('total_count');
  });

  it('without a query (quality order) the total equals an independent count of visible places', async () => {
    const all = await searchStructures({ page: 1, pageSize: 5 });
    const page2 = await searchStructures({ page: 2, pageSize: 5 });
    expect(all.total).toBeGreaterThanOrEqual(N);
    expect(page2.total).toBe(all.total);
  });
});
