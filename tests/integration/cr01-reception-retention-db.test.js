/**
 * CR-01 B5e-1 (D-13) — the anonymous reception counters keep 400 days, enforced by the daily purge (step receptionCountersPruned), on a REAL PostgreSQL
 * (synthetic structures only):
 *   - production policy: the step is decided, not approved — even with GDPR_PURGE_ENABLED and the step listed, nothing changes (dry run count only);
 *   - approved test copy: counter days strictly older than today (Paris) − 400 days are removed, the 400th day and later kept, units and cells untouched,
 *     a non-day key left alone; a structure under an active legal hold keeps everything; a structure without counters is not touched; idempotent.
 */
import { vi } from 'vitest';
vi.mock('@sentry/node', () => ({ captureException: vi.fn(), default: { captureException: vi.fn() } }));
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { approvedTestPolicy, approvalEnv } from '../helpers/gdpr-purge-approval.js';

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now();
const S = { a: `cr01rc-a-${TS}`, held: `cr01rc-held-${TS}`, none: `cr01rc-none-${TS}` };
const HOLD = `cr01rc-hold-${TS}`;
const STEP = 'receptionCountersPruned';
// 03:00 UTC = the cron hour; Paris day 2026-12-01; 400 days before = 2025-10-27 (kept), 2025-10-26 and earlier (removed)
const NOW = new Date('2026-12-01T03:00:00Z');
const counts = () => ({
  '2025-01-15': { _: { 'AN:RECEPTION_DESK:INFORMATION': 4 } },
  '2025-10-26': { _: { 'AN:RECEPTION_DESK:ORIENTATION': 1 }, u1: { 'ID:PERMANENCE:ADMIN_HELP': 2 } },
  '2025-10-27': { _: { 'AN:RECEPTION_DESK:ORIENTATION': 3 } },
  '2026-11-30': { u1: { 'AN:OUTREACH:LISTENING': 5 } },
  note: 'not-a-day',
});

describe.skipIf(!hasDatabase)('CR-01 B5e-1: reception counters pruned by the daily purge (real DB)', () => {
  let db, mod;
  const one = async (q) => (await db.execute(q)).rows[0];
  const countsOf = async (id) => (await one(sql`SELECT settings_json -> 'receptionCounts' AS c FROM "Structure" WHERE id = ${id}`)).c;
  const step = (body) => body.steps.find((l) => l.id === STEP);

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    mod = await import('../../api/_handlers/cron/gdpr-purge.js');
    for (const [k, id] of Object.entries(S)) {
      const settings = k === 'none' ? { other: true } : { other: true, receptionCounts: counts() };
      await db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, settings_json, "updatedAt", "createdAt")
        VALUES (${id}, 'CR01 RC', ${'slug-' + id}, 'association', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['tout_public'], ARRAY['social'], ${JSON.stringify(settings)}::jsonb, NOW(), NOW())`);
    }
    await db.execute(sql`INSERT INTO "LegalHold" (id, "dataCategory", "recordId", "reasonCode", "createdBy", status, "createdAt") VALUES (${HOLD}, 'Structure', ${S.held}, 'CR01 TEST', 'test', 'ACTIVE', NOW())`);
  });
  afterAll(async () => {
    if (!db) return;
    await db.execute(sql`DELETE FROM "LegalHold" WHERE id = ${HOLD}`);
    await db.execute(sql`DELETE FROM "Structure" WHERE id IN (${S.a}, ${S.held}, ${S.none})`);
  });

  it('the production policy (step decided, not approved): a dry-run count, nothing changed even when enabled, pinned and listed', async () => {
    const { RETENTION_POLICY } = await import('../../api/_services/retention-policy.js');
    const { status, body } = await mod.runGdprPurge({ env: { GDPR_PURGE_ENABLED: 'true', GDPR_PURGE_POLICY_VERSION: RETENTION_POLICY.version, GDPR_PURGE_APPROVED_STEPS: STEP }, now: NOW });
    expect(status).toBe(200);
    expect(step(body)).toMatchObject({ decision: 'not_approved_in_policy' });
    expect(step(body).count).toBeGreaterThanOrEqual(2);   // 2 old days of A (the held structure is never counted); other synthetic rows may exist
    expect(await countsOf(S.a)).toEqual(counts());
  });

  it('a dry run of an approved copy counts the removable days of A only (held structure and structure without counters excluded)', async () => {
    const { body } = await mod.runGdprPurge({ policy: approvedTestPolicy({ steps: [STEP] }), env: approvalEnv([STEP]), now: NOW, dryRunRequested: true });
    expect(step(body).decision).toBe('dry-run');
    const own = Number((await one(sql`SELECT count(*)::int AS n FROM "Structure" s, jsonb_object_keys(s.settings_json->'receptionCounts') k
      WHERE s.id IN (${S.a}, ${S.held}) AND k < '2025-10-27' AND k ~ '^[0-9]{4}-'`)).n);
    expect(own).toBe(4);   // 2 days × 2 structures exist...
    expect(step(body).count).toBeGreaterThanOrEqual(2);   // ...but only A's 2 are removable
    expect(await countsOf(S.a)).toEqual(counts());
  });

  it('executed: days older than 400 days removed, the 400th day kept, other keys and structures untouched; idempotent', async () => {
    const { status, body } = await mod.runGdprPurge({ policy: approvedTestPolicy({ steps: [STEP] }), env: approvalEnv([STEP]), now: NOW });
    expect(status).toBe(200);
    expect(step(body)).toMatchObject({ decision: 'executed' });
    expect(body.reception_counter_days_pruned).toBeGreaterThanOrEqual(2);
    const kept = Object.fromEntries(Object.entries(counts()).filter(([day]) => day !== '2025-01-15' && day !== '2025-10-26'));
    expect(await countsOf(S.a)).toEqual(kept);
    expect(await countsOf(S.held)).toEqual(counts());   // legal hold on the structure
    expect(await countsOf(S.none)).toBeNull();
    expect((await one(sql`SELECT settings_json AS s FROM "Structure" WHERE id = ${S.a}`)).s.other).toBe(true);   // the rest of the settings kept
    const again = await mod.runGdprPurge({ policy: approvedTestPolicy({ steps: [STEP] }), env: approvalEnv([STEP]), now: NOW });
    expect(await countsOf(S.a)).toEqual(kept);
    expect(step(again.body).decision).toBe('executed');
    // evidence row of the executing run: counts only
    const ev = await one(sql`SELECT details FROM "AuditLog" WHERE action = 'GDPR_PURGE_RUN' ORDER BY timestamp DESC LIMIT 1`);
    expect(JSON.stringify(ev.details)).not.toMatch(/AN:|ID:|cr01rc/);
  });
});
