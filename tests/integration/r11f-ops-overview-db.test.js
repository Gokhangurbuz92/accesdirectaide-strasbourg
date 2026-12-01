/**
 * R11-F (D4 § 8, § 11, § 13, § 43 C) — on REAL PostgreSQL, synthetic rows only:
 *   - the hourly health check closes a run record left « running » after the time limit (status « interrupted », bounded, idempotent), raises ONE grouped
 *     alert, leaves fresh « running » rows and the veille's own rows alone, and the per-job verdict then reads the interrupted run as a failure;
 *   - GET /api/admin/ops-overview answers only an MFA administrator session, reads (never writes) and classifies the recorded signals.
 * Skipped without DATABASE_URL.
 */
import { vi } from 'vitest';
vi.hoisted(() => { for (const k of Object.keys(process.env)) if (/^(KV_|UPSTASH_)/.test(k)) delete process.env[k]; });
vi.mock('@sentry/node', () => ({ captureException: vi.fn(), captureMessage: vi.fn(), default: { captureException: vi.fn(), captureMessage: vi.fn() } }));

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';

const hasDatabase = !!process.env.DATABASE_URL;
const TAG = `r11f${Date.now().toString(36)}`;
const mkRes = () => ({ statusCode: 200, body: null, headersSent: false, _h: {}, on() { return this; }, setHeader(k, v) { this._h[String(k).toLowerCase()] = String(v); }, getHeader(k) { return this._h[String(k).toLowerCase()]; },
  status(c) { this.statusCode = c; return this; }, writeHead(c) { this.statusCode = c; return this; }, json(b) { this.body = b; this.headersSent = true; return this; },
  send(b) { this.body = b; this.headersSent = true; return this; }, end(b) { if (b !== undefined) this.body = b; this.headersSent = true; return this; } });

describe.skipIf(!hasDatabase)('R11-F interrupted runs and the operations overview (real DB)', () => {
  let db; let kv; let apiHandler; let auth;
  const JOBS = ['partner-outbox', 'link-check', 'veille', 'health-alert'];
  const wipe = () => db.execute(sql`DELETE FROM "CronRun" WHERE job IN (${sql.join(JOBS.map((j) => sql`${j}`), sql`, `)}) OR id LIKE ${`${TAG}%`}`);
  const run = (id, job, status, minutesAgo) => db.execute(sql`INSERT INTO "CronRun" (id, job, status, "startedAt", "updatedAt")
    VALUES (${`${TAG}-${id}`}, ${job}, ${status}, (NOW() AT TIME ZONE 'UTC') - make_interval(mins => ${minutesAgo}), (NOW() AT TIME ZONE 'UTC') - make_interval(mins => ${minutesAgo}))`);
  const status = async (id) => (await db.execute(sql`SELECT status, "errorSample", "finishedAt" FROM "CronRun" WHERE id = ${`${TAG}-${id}`}`)).rows[0];
  const saved = {};
  const ENV = ['ADA_PUBLIC_BETA_RESTRICTED', 'ADA_BETA_OPEN_JOBS', 'ADA_JOBS_APPROVED', 'ADA_BETA_OPEN_SURFACES', 'ALERT_WEBHOOK_URL', 'ALERT_EMAIL'];

  beforeAll(async () => {
    for (const k of ENV) saved[k] = process.env[k];
    delete process.env.ALERT_WEBHOOK_URL; delete process.env.ALERT_EMAIL;
    ({ db } = await import('../../src/db/index.js')); ({ kv } = await import('../../api/_utils/kv.js'));
    apiHandler = (await import('../../api/index.js')).default; auth = await import('../../api/_utils/auth.js');
  });
  beforeEach(async () => { await wipe(); for (const k of ['ADA_PUBLIC_BETA_RESTRICTED', 'ADA_BETA_OPEN_JOBS', 'ADA_JOBS_APPROVED', 'ADA_BETA_OPEN_SURFACES']) delete process.env[k]; await kv.del?.('alert:cooldown:job.interrupted'); });
  afterAll(async () => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } if (db) await wipe(); });

  it('closes only stale « running » rows of platform jobs, once, and alerts once', async () => {
    const { closeInterruptedRuns } = await import('../../api/_services/job-watch.js');
    await run('stale-outbox', 'partner-outbox', 'running', 90);
    await run('fresh-outbox', 'partner-outbox', 'running', 2);
    await run('stale-veille', 'veille', 'running', 90);
    await run('old-success', 'link-check', 'success', 600);
    const first = await closeInterruptedRuns(db);
    expect(first).toEqual({ closed: 1, jobs: { 'partner-outbox': 1 } });
    expect(await status('stale-outbox')).toMatchObject({ status: 'interrupted', errorSample: expect.stringMatching(/^INTERRUPTED/) });
    expect((await status('stale-outbox')).finishedAt).toBeTruthy();
    expect((await status('fresh-outbox')).status, 'a run inside the time limit is left alone').toBe('running');
    expect((await status('stale-veille')).status, 'the veille closes its own rows').toBe('running');
    expect((await status('old-success')).status).toBe('success');
    expect(await closeInterruptedRuns(db), 'idempotent').toEqual({ closed: 0, jobs: {} });
    expect((await closeInterruptedRuns(db, { minutes: 1, limit: 1 })).closed, 'bounded per pass').toBe(1);
  });

  it('the health check closes them, raises job.interrupted once, and the per-job verdict reads the interrupted run as a failure', async () => {
    process.env.ADA_PUBLIC_BETA_RESTRICTED = '1'; process.env.ADA_BETA_OPEN_JOBS = 'partner-outbox'; process.env.ADA_JOBS_APPROVED = 'partner-outbox';
    await run('good', 'partner-outbox', 'success', 120);
    await run('killed', 'partner-outbox', 'running', 60);
    const { default: health } = await import('../../api/_handlers/cron/health-alert.js');
    const call = async () => { const r = mkRes(); await health({ method: 'GET', url: '/api/cron/health-alert', query: {}, headers: { host: 'x', authorization: `Bearer ${process.env.CRON_SECRET}` } }, r); return r; };
    const r1 = await call();
    expect(r1.body.checks.interruptedRuns).toMatchObject({ ok: true, closed: 1, jobs: { 'partner-outbox': 1 } });
    expect(r1.body.checks.jobs.jobs['partner-outbox'].state).toBe('FAILED');
    const log = (await kv.get('alert:log')) || [];
    expect(log.filter((a) => a.name === 'job.interrupted')).toHaveLength(1);
    const r2 = await call();
    expect(r2.body.checks.interruptedRuns.closed, 'nothing left to close').toBe(0);
  });

  it('GET /api/admin/ops-overview: MFA session required; read-only; six-state classification of the recorded signals', async () => {
    const get = async (token) => { const res = mkRes(); await apiHandler({ method: 'GET', url: '/api/admin/ops-overview', headers: { host: 'localhost', 'x-forwarded-proto': 'http', ...(token ? { authorization: `Bearer ${token}` } : {}) }, query: {}, body: null, cookies: {} }, res); return res; };
    process.env.ADA_PUBLIC_BETA_RESTRICTED = '1'; process.env.ADA_BETA_OPEN_SURFACES = 'admin'; process.env.ADA_BETA_OPEN_JOBS = 'partner-outbox'; process.env.ADA_JOBS_APPROVED = 'partner-outbox';
    expect((await get(null)).statusCode).toBe(401);
    const noMfa = auth.signAdminSessionToken({ email: `${TAG}-nomfa@example.test`, role: 'admin', mfa_verified: false });
    expect((await get(noMfa)).statusCode).toBe(403);
    await db.execute(sql`INSERT INTO "CronRun" (id, job, status, "startedAt", "updatedAt", metrics) VALUES (${`${TAG}-hb`}, 'health-alert', 'success', (NOW() AT TIME ZONE 'UTC') - make_interval(mins => 10), NOW(), ${JSON.stringify({ checks: { db: true, kv: true, security: true } })}::jsonb)`);
    await run('outbox-ok', 'partner-outbox', 'success', 20);
    const before = Number((await db.execute(sql`SELECT count(*)::int AS n FROM "CronRun"`)).rows[0].n);
    const token = auth.signAdminSessionToken({ email: `${TAG}@example.test`, role: 'admin', mfa_verified: true });
    const r = await get(token);
    expect(r.statusCode).toBe(200);
    const o = r.body;
    expect(o.basis).toBe('RECORDED_SIGNALS_ONLY');
    expect(o.platform.database.state).toBe('HEALTHY');
    expect(o.heartbeat).toMatchObject({ state: 'HEALTHY', fresh: true });
    expect(o.jobs.find((j) => j.job === 'partner-outbox')).toMatchObject({ state: 'HEALTHY', betaState: 'OPEN' });
    expect(o.jobs.find((j) => j.job === 'ingest-aids').state).toBe('DISABLED');
    expect(o.backups.state).toBe('UNKNOWN');
    expect(o.security.state).toBe('HEALTHY');
    expect(['HEALTHY', 'DEGRADED', 'UNAVAILABLE', 'UNKNOWN', 'DISABLED', 'AWAITING_CONFIGURATION']).toContain(o.overall);
    expect(r._h['cache-control']).toBe('no-store');
    expect(JSON.stringify(o)).not.toMatch(/postgres(ql)?:\/\/|Bearer |@example\.test/);
    expect(Number((await db.execute(sql`SELECT count(*)::int AS n FROM "CronRun"`)).rows[0].n), 'the overview writes nothing').toBe(before);
  });
});
