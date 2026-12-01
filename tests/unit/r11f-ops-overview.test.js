/**
 * R11-F (D4 § 8, § 13, § 45) — the operations overview classifies only recorded signals into the six states, never shows HEALTHY without fresh data,
 * and the interrupted-run self-healing stays inside its boundary. Pure rules here; the real database run is tests/integration/r11f-ops-overview-db.test.js.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { classifyHeartbeat, classifyCheck, classifyJob, classifyMailQuota, summarizeAlerts, summarizeSupport, worstState, overallState, nextActions, OPS_STATES, HEARTBEAT_MAX_MINUTES,
  buildOpsOverview } from '../../api/_services/ops-overview.js';
import { interruptedAlert, runShape, INTERRUPTED_AFTER_MINUTES, SELF_MANAGED_JOBS } from '../../api/_services/job-watch.js';

const NOW = Date.parse('2026-12-01T12:00:00.000Z');
const ago = (min) => new Date(NOW - min * 60_000).toISOString();
const root = path.resolve(import.meta.dirname, '../..');

describe('R11-F heartbeat: no green without fresh data', () => {
  it('no run, a stale run or a run in progress is UNKNOWN', () => {
    expect(classifyHeartbeat(null, NOW)).toMatchObject({ state: 'UNKNOWN', reason: 'NO_RUN_RECORDED', fresh: false });
    expect(classifyHeartbeat({ status: 'success', startedAt: ago(HEARTBEAT_MAX_MINUTES + 1), metrics: { checks: { db: true } } }, NOW)).toMatchObject({ state: 'UNKNOWN', reason: 'HEARTBEAT_STALE' });
    expect(classifyHeartbeat({ status: 'running', startedAt: ago(1) }, NOW).state).toBe('UNKNOWN');
  });
  it('a fresh success with every check ok is HEALTHY; a raised check DEGRADED; partial DEGRADED; failed UNAVAILABLE', () => {
    expect(classifyHeartbeat({ status: 'success', startedAt: ago(30), metrics: { checks: { db: true, kv: true } } }, NOW)).toMatchObject({ state: 'HEALTHY', fresh: true, ageMinutes: 30 });
    expect(classifyHeartbeat({ status: 'success', startedAt: ago(30), metrics: { checks: { db: true, mailVolume: false } } }, NOW).state).toBe('DEGRADED');
    expect(classifyHeartbeat({ status: 'partial', startedAt: ago(30), metrics: {} }, NOW).state).toBe('DEGRADED');
    expect(classifyHeartbeat({ status: 'failed', startedAt: ago(30) }, NOW).state).toBe('UNAVAILABLE');
  });
  it('a check flag is believed only while the heartbeat is fresh', () => {
    const fresh = classifyHeartbeat({ status: 'success', startedAt: ago(10), metrics: { checks: { security: false, kvData: true } } }, NOW);
    expect(classifyCheck('security', fresh).state).toBe('DEGRADED'); expect(classifyCheck('kvData', fresh).state).toBe('HEALTHY'); expect(classifyCheck('veille', fresh).state).toBe('UNKNOWN');
    const stale = classifyHeartbeat({ status: 'success', startedAt: ago(600), metrics: { checks: { kvData: true } } }, NOW);
    expect(classifyCheck('kvData', stale).state).toBe('UNKNOWN');
  });
});

describe('R11-F scheduled jobs: six states', () => {
  const row = (job, state, lastRun = null) => ({ job, state, lastRun });
  it('closed, legacy and awaiting-approval jobs are DISABLED / AWAITING_CONFIGURATION, never an incident', () => {
    expect(classifyJob(row('ingest-aids', 'CLOSED'), { nowMs: NOW }).state).toBe('DISABLED');
    expect(classifyJob(row('ingest-demarches', 'LEGACY_CLOSED'), { nowMs: NOW }).state).toBe('DISABLED');
    expect(classifyJob(row('gdpr-purge', 'AWAITING_APPROVAL'), { nowMs: NOW }).state).toBe('AWAITING_CONFIGURATION');
  });
  it('an open job follows the per-job verdict; overlap or a run near the 300 s limit degrades an OK job', () => {
    const last = { status: 'success', startedAt: ago(30), durationMs: 1000 };
    expect(classifyJob(row('partner-outbox', 'OPEN', last), { verdict: { state: 'OK' }, nowMs: NOW }).state).toBe('HEALTHY');
    expect(classifyJob(row('partner-outbox', 'OPEN', last), { verdict: { state: 'FAILED' }, nowMs: NOW }).state).toBe('UNAVAILABLE');
    expect(classifyJob(row('partner-outbox', 'OPEN', last), { verdict: { state: 'LATE' }, nowMs: NOW }).state).toBe('DEGRADED');
    expect(classifyJob(row('partner-outbox', 'OPEN', null), { verdict: { state: 'AWAITING_FIRST_RUN' }, nowMs: NOW }).state).toBe('UNKNOWN');
    expect(classifyJob(row('partner-outbox', 'OPEN', last), { verdict: { state: 'OK' }, runningNow: 2, nowMs: NOW })).toMatchObject({ state: 'DEGRADED', reason: 'OVERLAP', overlap: true });
    expect(classifyJob(row('partner-outbox', 'OPEN', { ...last, durationMs: 250_000 }), { verdict: { state: 'OK' }, nowMs: NOW })).toMatchObject({ state: 'DEGRADED', reason: 'NEAR_TIME_LIMIT' });
    expect(classifyJob(row('rdv-reminder', 'OPEN', last), { nowMs: NOW }).state, 'no verdict = not watched = UNKNOWN').toBe('UNKNOWN');
  });
  it('the veille uses its own 48 h rule; the health check takes the heartbeat state', () => {
    expect(classifyJob(row('veille', 'OPEN', { status: 'success', startedAt: ago(60 * 10) }), { nowMs: NOW }).state).toBe('HEALTHY');
    expect(classifyJob(row('veille', 'OPEN', { status: 'success', startedAt: ago(60 * 50) }), { nowMs: NOW }).state).toBe('DEGRADED');
    expect(classifyJob(row('veille', 'OPEN', { status: 'interrupted', startedAt: ago(60) }), { nowMs: NOW }).state).toBe('UNAVAILABLE');
    expect(classifyJob(row('veille', 'OPEN', null), { nowMs: NOW }).state).toBe('UNKNOWN');
    expect(classifyJob(row('health-alert', 'OPEN', null), { heartbeat: { state: 'UNKNOWN', reason: 'HEARTBEAT_STALE' }, nowMs: NOW }).state).toBe('UNKNOWN');
  });
});

describe('R11-F quotas, alerts, support', () => {
  it('mail quota: under 150/day HEALTHY, warning DEGRADED, limit or a quota refusal UNAVAILABLE, unreadable UNKNOWN', () => {
    const v = (accepted, month = 0, q = 0) => ({ day: '2026-12-01', month: '2026-12', today: { accepted, failed_quota: q }, monthAccepted: month });
    expect(classifyMailQuota(v(10, 100)).state).toBe('HEALTHY');
    expect(classifyMailQuota(v(150, 200)).state).toBe('DEGRADED');
    expect(classifyMailQuota(v(10, 4800)).state).toBe('DEGRADED');
    expect(classifyMailQuota(v(200)).state).toBe('UNAVAILABLE');
    expect(classifyMailQuota(v(5, 5, 1)).state).toBe('UNAVAILABLE');
    expect(classifyMailQuota(null).state).toBe('UNKNOWN');
  });
  it('alerts: counts and names only, never the details', () => {
    const s = summarizeAlerts([{ name: 'db.down', timestamp: ago(30), severity: 'critical', details: { error: 'secret-ish text' } }, { name: 'kv.down', timestamp: ago(60 * 30) }], NOW);
    expect(s).toMatchObject({ state: 'DEGRADED', last24h: 1, last7d: 2, activeNames: ['db.down'] });
    expect(JSON.stringify(s)).not.toMatch(/secret-ish/);
    expect(summarizeAlerts([], NOW).state).toBe('HEALTHY'); expect(summarizeAlerts(null, NOW).state).toBe('UNKNOWN');
  });
  it('support: counts per status and the oldest open age; older than 7 days is DEGRADED (no promised response time)', () => {
    expect(summarizeSupport([{ status: 'OPEN', n: 2 }, { status: 'CLOSED', n: 5 }], ago(60 * 24 * 8), NOW)).toMatchObject({ state: 'DEGRADED', open: 2, oldestOpenHours: 192 });
    expect(summarizeSupport([{ status: 'OPEN', n: 1 }], ago(60), NOW).state).toBe('HEALTHY');
    expect(summarizeSupport(null, null, NOW).state).toBe('UNKNOWN');
  });
  it('worst state ignores deliberate DISABLED / AWAITING; empty is UNKNOWN; every state is one of the six', () => {
    expect(worstState(['HEALTHY', 'DISABLED'])).toBe('HEALTHY'); expect(worstState(['HEALTHY', 'UNKNOWN', 'DEGRADED'])).toBe('UNKNOWN'); expect(worstState(['DEGRADED', 'UNAVAILABLE'])).toBe('UNAVAILABLE');
    expect(worstState([])).toBe('UNKNOWN');
    for (const s of ['HEALTHY', 'DEGRADED', 'UNAVAILABLE', 'UNKNOWN', 'DISABLED', 'AWAITING_CONFIGURATION']) expect(OPS_STATES).toContain(s);
  });
});

describe('R11-F buildOpsOverview with stand-in stores (no provider is called, nothing is written)', () => {
  const fakeDb = (fail = false) => { const seen = []; return { seen, execute: async (q) => {
    const text = (q?.queryChunks || []).map((c) => (Array.isArray(c?.value) ? c.value.join('') : '')).join(' ');
    seen.push(text);
    if (fail) throw new Error('down');
    if (/SELECT 1/.test(text)) return { rows: [{ '?column?': 1 }] };
    if (/job = 'health-alert'/.test(text)) return { rows: [{ status: 'success', startedAt: new Date(NOW - 20 * 60_000), metrics: { checks: { db: true, kv: true } } }] };
    return { rows: [] };
  } }; };
  const fakeKv = { get: async (k) => (k === 'alert:log' ? [] : null) };
  it('a healthy platform with every job closed: HEALTHY overall, backups UNKNOWN, writes nothing', async () => {
    const db = fakeDb();
    const o = await buildOpsOverview({ db, kv: fakeKv, env: { ADA_PUBLIC_BETA_RESTRICTED: '1' }, now: new Date(NOW), release: 'abcdef0123456789', environment: 'test' });
    expect(o.platform.database.state).toBe('HEALTHY'); expect(o.heartbeat.state).toBe('HEALTHY');
    expect(o.backups.state).toBe('UNKNOWN'); expect(o.restoreTest.state).toBe('UNKNOWN');
    expect(o.release.sha).toBe('abcdef012345');
    expect(o.quotas.consoleOnly.every((q) => q.state === 'UNKNOWN')).toBe(true);
    expect(o.nextActions.map((a) => a.item)).toContain('backups');
    expect(db.seen.join('\n')).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/i);
  });
  it('a database that does not answer makes the overview UNAVAILABLE — the page still answers', async () => {
    const o = await buildOpsOverview({ db: fakeDb(true), kv: fakeKv, env: {}, now: new Date(NOW) });
    expect(o.platform.database.state).toBe('UNAVAILABLE'); expect(o.heartbeat.state).toBe('UNKNOWN'); expect(o.overall).toBe('UNAVAILABLE'); expect(o.jobsRead).toBe(false);
    expect(overallState(o)).toBe('UNAVAILABLE'); expect(nextActions(o).map((a) => a.item)).toEqual(expect.arrayContaining(['database', 'heartbeat']));
  });
});

describe('R11-F interrupted runs: bounded self-healing on the scheduler’s own records', () => {
  it('one grouped alert, names and counts only', () => {
    expect(interruptedAlert({ closed: 0, jobs: {} })).toBeNull();
    const a = interruptedAlert({ closed: 3, jobs: { 'partner-outbox': 2, 'link-check': 1 } });
    expect(a.name).toBe('job.interrupted'); expect(a.details).toEqual({ closed: 3, jobs: { 'partner-outbox': 2, 'link-check': 1 } });
    expect(a.message).toMatch(/Aucune tâche n’a été relancée/);
  });
  it('the veille (own heartbeat) is left out; the limit is well above the 300 s function limit', () => {
    expect(SELF_MANAGED_JOBS).toContain('veille'); expect(INTERRUPTED_AFTER_MINUTES * 60).toBeGreaterThan(JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')).functions['api/index.js'].maxDuration * 5);
    expect(runShape({ lastRun: { durationMs: 240_000 }, runningNow: 1 })).toEqual({ overlap: false, nearTimeLimit: true });
  });
  it('the close statement only touches « running » rows and only sets the run record (no business table, no re-run)', () => {
    const src = fs.readFileSync(path.join(root, 'api/_services/job-watch.js'), 'utf8');
    const fn = src.slice(src.indexOf('export async function closeInterruptedRuns'), src.indexOf('export function interruptedAlert'));
    expect(fn).toMatch(/UPDATE "CronRun" SET status = 'interrupted'/); expect(fn).toMatch(/AND status = 'running' RETURNING job/); expect(fn).toMatch(/LIMIT \$\{limit\}/);
    expect(fn).not.toMatch(/INSERT|DELETE|fetch\(|import\(/);
    const health = fs.readFileSync(path.join(root, 'api/_handlers/cron/health-alert.js'), 'utf8');
    expect(health).toMatch(/closeInterruptedRuns\(db\)/);
  });
  it('the overview endpoint is routed behind an MFA administrator session', () => {
    expect(fs.readFileSync(path.join(root, 'api/routes.js'), 'utf8')).toMatch(/path: 'admin\/ops-overview'/);
    expect(fs.readFileSync(path.join(root, 'api/_handlers/admin/ops-overview.js'), 'utf8')).toMatch(/adminGate\(req, res, \{ write: true \}\)/);
  });
});

describe('R11-F public monitoring heartbeat and reproducible seed', () => {
  it('/api/status « monitoring »: fresh within 135 min, stale after, unknown without a record', async () => {
    const { monitoringFreshness, MONITORING_STALE_MINUTES } = await import('../../api/_handlers/public-status.js');
    expect(MONITORING_STALE_MINUTES).toBe(HEARTBEAT_MAX_MINUTES);
    expect(monitoringFreshness(ago(30), NOW)).toBe('fresh'); expect(monitoringFreshness(new Date(NOW - 200 * 60_000), NOW)).toBe('stale');
    expect(monitoringFreshness(null, NOW)).toBe('unknown'); expect(monitoringFreshness('not a date', NOW)).toBe('unknown');
  });
  it('the watchdog fails on a stale heartbeat, a DNS failure and a certificate under 14 days', () => {
    const wf = fs.readFileSync(path.join(root, '.github/workflows/healthcheck.yml'), 'utf8');
    expect(wf).toMatch(/\[ "\$mon" = stale \]/); expect(wf).toMatch(/getent hosts "\$host"/); expect(wf).toMatch(/-lt 14/);
    const mw = fs.readFileSync(path.join(root, '.github/workflows/maintenance-weekly.yml'), 'utf8');
    expect(mw).toMatch(/npm audit --omit=dev --audit-level=high/); expect(mw).toMatch(/permissions:\n {2}contents: read/); expect(mw).not.toMatch(/secrets\./);
  });
  it('`npm run db:seed` imports a function the seed module really exports (clean-room finding)', async () => {
    const src = fs.readFileSync(path.join(root, 'scripts/seed.mjs'), 'utf8');
    const names = [...src.matchAll(/import \{([^}]+)\} from '\.\/seed-strasbourg\.mjs'/g)].flatMap((m) => m[1].split(',').map((x) => x.trim()).filter(Boolean));
    const mod = fs.readFileSync(path.join(root, 'scripts/seed-strasbourg.mjs'), 'utf8');
    expect(names.length).toBeGreaterThan(0);
    for (const n of names) expect(mod, n).toMatch(new RegExp(`export (async )?function ${n}\\b`));
  });
});
