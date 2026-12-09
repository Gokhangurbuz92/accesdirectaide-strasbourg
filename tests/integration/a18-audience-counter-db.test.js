/**
 * A18 — the first-party audience counters on a REAL PostgreSQL (migration 0073 applied; synthetic counts only):
 *   - recordHit increments ONE row per (UTC day, template, language); the table has no identifier, IP, user-agent or URL column;
 *   - the CHECK constraints refuse a raw address, an unknown language or a negative count;
 *   - the report suppresses every cell below 5 (k ≥ 5);
 *   - the purge step audienceCountersDeleted: production policy = decided, not approved (dry-run count only, nothing deleted even when enabled and
 *     listed); an approved test copy deletes counters older than 396 days and keeps the rest; idempotent.
 */
import { vi } from 'vitest';
vi.mock('@sentry/node', () => ({ captureException: vi.fn(), default: { captureException: vi.fn() } }));
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { approvedTestPolicy, approvalEnv } from '../helpers/gdpr-purge-approval.js';

const hasDatabase = !!process.env.DATABASE_URL;
const STEP = 'audienceCountersDeleted';
const NOW = new Date('2026-12-09T03:00:00Z');
// 396 days before 2026-12-09 = 2025-11-08: strictly older days are deleted, 2025-11-08 and later kept
const OLD = '2025-11-07';
const KEPT = '2025-11-08';
const TEST_PATH = '/glossaire';

describe.skipIf(!hasDatabase)('A18: first-party audience counters (real DB)', () => {
  let db, audience, purge;
  const one = async (q) => (await db.execute(q)).rows[0];
  const hits = async (day, path, lang) => (await one(sql`SELECT hits FROM "AudienceDailyCounter" WHERE day = ${day}::date AND path = ${path} AND lang = ${lang}`))?.hits ?? null;
  const step = (body) => body.steps.find((l) => l.id === STEP);

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    audience = await import('../../api/_services/audience.js');
    purge = await import('../../api/_handlers/cron/gdpr-purge.js');
    await db.execute(sql`DELETE FROM "AudienceDailyCounter" WHERE path = ${TEST_PATH} OR day IN (${OLD}::date, ${KEPT}::date)`);
  });
  afterAll(async () => {
    if (!db) return;
    await db.execute(sql`DELETE FROM "AudienceDailyCounter" WHERE path = ${TEST_PATH} OR day IN (${OLD}::date, ${KEPT}::date)`);
  });

  it('the table holds only day, path, lang, hits — no identifier, address, user agent or time of day', async () => {
    const cols = (await db.execute(sql`SELECT column_name AS c FROM information_schema.columns WHERE table_name = 'AudienceDailyCounter' ORDER BY column_name`)).rows.map((r) => r.c);
    expect(cols).toEqual(['day', 'hits', 'lang', 'path']);
  });

  it('recordHit increments one row per day × template × language; a raw address is stored as « other »', async () => {
    for (let i = 0; i < 6; i += 1) expect(await audience.recordHit(TEST_PATH, 'fr', { db, now: NOW })).toBe(1);
    await audience.recordHit(TEST_PATH, 'uk-UA', { db, now: NOW });
    await audience.recordHit('/glossaire?q=secret', 'fr', { db, now: NOW });
    expect(await hits('2026-12-09', TEST_PATH, 'fr')).toBe(6);
    expect(await hits('2026-12-09', TEST_PATH, 'uk')).toBe(1);
    expect((await one(sql`SELECT count(*)::int AS n FROM "AudienceDailyCounter" WHERE path LIKE '%secret%' OR path LIKE '%?%'`)).n).toBe(0);
  });

  it('the CHECK constraints refuse any other shape', async () => {
    await expect(db.execute(sql`INSERT INTO "AudienceDailyCounter" (day, path, lang, hits) VALUES ('2026-12-09', '/aides/rsa?x=1', 'fr', 1)`)).rejects.toThrow();
    await expect(db.execute(sql`INSERT INTO "AudienceDailyCounter" (day, path, lang, hits) VALUES ('2026-12-09', ${TEST_PATH}, 'es', 1)`)).rejects.toThrow();
    await expect(db.execute(sql`INSERT INTO "AudienceDailyCounter" (day, path, lang, hits) VALUES ('2026-12-08', ${TEST_PATH}, 'fr', -1)`)).rejects.toThrow();
  });

  it('the report suppresses every cell below 5', async () => {
    const rep = await audience.audienceReport({ db, days: 1, now: NOW });
    expect(rep.available).toBe(true);
    expect(rep.cells.find((c) => c.path === TEST_PATH && c.lang === 'fr')).toMatchObject({ hits: 6, suppressed: false });
    expect(rep.cells.find((c) => c.path === TEST_PATH && c.lang === 'uk')).toMatchObject({ hits: null, suppressed: true });
    expect(audience.audienceCsv(rep)).toContain(`2026-12-09,${TEST_PATH},uk,\n`);
  });

  it('retention: decided, not approved in production (nothing deleted); an approved copy deletes counters older than 396 days only', async () => {
    await db.execute(sql`INSERT INTO "AudienceDailyCounter" (day, path, lang, hits) VALUES (${OLD}::date, ${TEST_PATH}, 'fr', 9), (${KEPT}::date, ${TEST_PATH}, 'fr', 7)`);
    const { RETENTION_POLICY } = await import('../../api/_services/retention-policy.js');
    let { status, body } = await purge.runGdprPurge({ env: { GDPR_PURGE_ENABLED: 'true', GDPR_PURGE_POLICY_VERSION: RETENTION_POLICY.version, GDPR_PURGE_APPROVED_STEPS: STEP }, now: NOW });
    expect(status).toBe(200);
    expect(step(body)).toMatchObject({ decision: 'not_approved_in_policy' });
    expect(step(body).count).toBeGreaterThanOrEqual(1);
    expect(await hits(OLD, TEST_PATH, 'fr')).toBe(9);

    ({ status, body } = await purge.runGdprPurge({ policy: approvedTestPolicy({ steps: [STEP] }), env: approvalEnv([STEP]), now: NOW }));
    expect(status).toBe(200);
    expect(step(body)).toMatchObject({ decision: 'executed' });
    expect(body.audience_counters_deleted).toBeGreaterThanOrEqual(1);
    expect(await hits(OLD, TEST_PATH, 'fr')).toBeNull();
    expect(await hits(KEPT, TEST_PATH, 'fr')).toBe(7);
    expect(await hits('2026-12-09', TEST_PATH, 'fr')).toBe(6);

    const again = await purge.runGdprPurge({ policy: approvedTestPolicy({ steps: [STEP] }), env: approvalEnv([STEP]), now: NOW });
    expect(again.body.audience_counters_deleted).toBe(0);
  });
});
