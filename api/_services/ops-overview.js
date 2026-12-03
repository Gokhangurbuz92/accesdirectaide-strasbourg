// @ts-nocheck
/**
 * R11-F (directive D4 § 8, § 45) — the unified, READ-ONLY operations overview of /admin/observabilite: one answer to « is the platform healthy, and what
 * must a person do next? », built ONLY from signals the platform already records. Nothing here calls a provider, sends a message or writes a row.
 *
 * Sources (no new store, no new table):
 *   - database and KV: one bounded live ping each (measured now)
 *   - the hourly health check (`health-alert`): its newest CronRun row — time, status and the ok flag of each check (metrics.checks); this is the
 *     platform's own heartbeat, and its age decides whether its flags may be believed
 *   - every scheduled job: newest run (api/_services/cron-latest.js), beta state (api/_utils/public-beta.js), per-job verdict (api/_services/job-watch.js)
 *   - alerts: the KV alert log the health check keeps (names, times, severities — never the details)
 *   - quotas: the B6 e-mail volume counters (KV); the other providers expose no usage to the platform → UNKNOWN, read in their console
 *   - support: SupportRequest counts per status and the age of the oldest open request (no text, no contact — the content stays sealed)
 *   - review queue: open P1 items (count)
 *   - request deadlines (R12 S2): open support and rights requests due within 10 days / overdue (GDPR art. 12(3)), extended, and the operator's recorded
 *     absence (api/_services/request-deadlines.js — counts and dates only)
 *   - providers: adapter configuration from environment variable NAMES (api/_services/provider-status.js)
 * Six states (D4 § 8): HEALTHY, DEGRADED, UNAVAILABLE, UNKNOWN, DISABLED, AWAITING_CONFIGURATION. Rule: no data, or data older than its freshness limit,
 * is UNKNOWN — never HEALTHY. Backups run OUTSIDE the platform (K3 Scaleway job → Cloudflare R2, watched by Healthchecks.io): the platform cannot see
 * them, so the overview says UNKNOWN with the place where they are watched, never « OK ».
 */
import { sql } from 'drizzle-orm';
import { WATCHED_JOBS, evaluateJob, jobRunFacts, runShape, SELF_MANAGED_JOBS } from './job-watch.js';
import { latestRunPerScheduledJob } from './cron-latest.js';
import { readMailVolume, MAIL_DAILY_LIMIT, MAIL_DAILY_WARN, MAIL_MONTHLY_LIMIT, MAIL_MONTHLY_WARN } from './mail-volume.js';
import { providerStatuses, summarizeProviders } from './provider-status.js';
import { deadlineCounts, listOpenItems, readAbsence } from './request-deadlines.js';

export const OPS_STATES = Object.freeze(['HEALTHY', 'DEGRADED', 'UNAVAILABLE', 'UNKNOWN', 'DISABLED', 'AWAITING_CONFIGURATION']);
/** health-alert runs hourly at :07 — two missed runs plus a margin, then its last flags are no longer evidence */
export const HEARTBEAT_MAX_MINUTES = 135;
/** the veille's own alert threshold (health-alert ALERT_VEILLE_STALE_HOURS default) */
export const VEILLE_MAX_HOURS = 48;
const PING_TIMEOUT_MS = 2000;
const MIN = 60_000;

const bounded = (p, ms = PING_TIMEOUT_MS) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('TIMEOUT')), ms).unref?.())]);
const iso = (v) => { if (!v) return null; const d = v instanceof Date ? v : new Date(String(v)); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };
const ageMinutes = (v, nowMs) => { const t = Date.parse(String(v ?? '')); return Number.isFinite(t) ? Math.max(0, Math.round((nowMs - t) / MIN)) : null; };

/** worst-first order used for the overall state (DISABLED and AWAITING_CONFIGURATION are deliberate states, not incidents) */
const RANK = { UNAVAILABLE: 4, UNKNOWN: 3, DEGRADED: 2, AWAITING_CONFIGURATION: 1, DISABLED: 0, HEALTHY: 0 };
/** @param {string[]} states */
export function worstState(states) {
  const list = (states || []).filter(Boolean);
  if (!list.length) return 'UNKNOWN';
  return list.reduce((w, s) => ((RANK[s] ?? 3) > (RANK[w] ?? 3) ? s : w), 'HEALTHY');
}

/**
 * The platform heartbeat: the newest health-alert run. @param {any} run CronRun row (status, startedAt, metrics) or null @param {number} nowMs
 * @returns {{ state: string, reason: string, lastRunAt: string | null, ageMinutes: number | null, fresh: boolean, checks: Record<string, boolean> }}
 */
export function classifyHeartbeat(run, nowMs = Date.now()) {
  if (!run) return { state: 'UNKNOWN', reason: 'NO_RUN_RECORDED', lastRunAt: null, ageMinutes: null, fresh: false, checks: {} };
  const age = ageMinutes(run.startedAt, nowMs);
  const checks = run.metrics && typeof run.metrics.checks === 'object' && run.metrics.checks ? Object.fromEntries(Object.entries(run.metrics.checks).map(([k, v]) => [k, v === true])) : {};
  const base = { lastRunAt: iso(run.startedAt), ageMinutes: age, checks };
  if (age === null || age > HEARTBEAT_MAX_MINUTES) return { ...base, state: 'UNKNOWN', reason: 'HEARTBEAT_STALE', fresh: false };
  if (run.status === 'running') return { ...base, state: 'UNKNOWN', reason: 'IN_PROGRESS', fresh: false };
  if (run.status === 'partial') return { ...base, state: 'DEGRADED', reason: 'SOME_CHECKS_COULD_NOT_RUN', fresh: true };
  if (run.status !== 'success') return { ...base, state: 'UNAVAILABLE', reason: 'HEALTH_CHECK_FAILED', fresh: true };
  return { ...base, state: Object.values(checks).every(Boolean) ? 'HEALTHY' : 'DEGRADED', reason: Object.values(checks).every(Boolean) ? 'ALL_CHECKS_OK' : 'CHECK_RAISED', fresh: true };
}

/** one check flag of the heartbeat: believed only while the heartbeat is fresh @param {string} name @param {ReturnType<typeof classifyHeartbeat>} hb */
export function classifyCheck(name, hb) {
  if (!hb.fresh) return { name, state: 'UNKNOWN', reason: hb.reason };
  if (!(name in hb.checks)) return { name, state: 'UNKNOWN', reason: 'NOT_REPORTED' };
  return { name, state: hb.checks[name] ? 'HEALTHY' : 'DEGRADED', reason: hb.checks[name] ? 'OK' : 'CHECK_RAISED' };
}

/** a live ping result @param {{ ok: boolean, durationMs?: number } | null} p */
export const classifyPing = (p) => (!p ? { state: 'UNKNOWN', reason: 'NOT_MEASURED' } : p.ok ? { state: 'HEALTHY', reason: 'OK' } : { state: 'UNAVAILABLE', reason: 'NO_ANSWER' });

/**
 * One scheduled job. @param {{ job: string, state: string, lastRun: any }} row from cron-latest @param {{ verdict?: ReturnType<typeof evaluateJob> | null,
 *   heartbeat?: ReturnType<typeof classifyHeartbeat>, runningNow?: number, nowMs?: number }} o
 */
export function classifyJob(row, { verdict = null, heartbeat = null, runningNow = 0, nowMs = Date.now() } = {}) {
  const last = row.lastRun || null;
  const shape = runShape({ lastRun: last, runningNow });
  const out = { job: row.job, betaState: row.state, lastStatus: last?.status ?? null, lastRunAt: last?.startedAt ?? null, lastDurationMs: last?.durationMs ?? null,
    ageMinutes: last ? ageMinutes(last.startedAt, nowMs) : null, overlap: shape.overlap, nearTimeLimit: shape.nearTimeLimit };
  if (row.state === 'CLOSED' || row.state === 'LEGACY_CLOSED' || row.state === 'NOT_SCHEDULED') return { ...out, state: 'DISABLED', reason: row.state };
  if (row.state === 'AWAITING_APPROVAL') return { ...out, state: 'AWAITING_CONFIGURATION', reason: 'AWAITING_APPROVAL' };
  if (row.job === 'health-alert' && heartbeat) return { ...out, state: heartbeat.state, reason: heartbeat.reason };
  if (row.job === 'veille') {
    const goodAt = last && ['success', 'partial'].includes(last.status) ? last.startedAt : null;
    const h = goodAt ? ageMinutes(goodAt, nowMs) / 60 : null;
    if (!last) return { ...out, state: 'UNKNOWN', reason: 'NO_RUN_RECORDED' };
    if (last.status === 'running') return { ...out, state: 'HEALTHY', reason: 'IN_PROGRESS' };
    if (h === null) return { ...out, state: last.status === 'failed' || last.status === 'interrupted' ? 'UNAVAILABLE' : 'DEGRADED', reason: `LAST_${String(last.status).toUpperCase()}` };
    return h < VEILLE_MAX_HOURS ? { ...out, state: 'HEALTHY', reason: 'OK' } : { ...out, state: 'DEGRADED', reason: 'LATE' };
  }
  if (!verdict) return { ...out, state: 'UNKNOWN', reason: last ? 'NOT_WATCHED' : 'NO_RUN_RECORDED' };
  const map = { OK: 'HEALTHY', LATE: 'DEGRADED', FAILED: 'UNAVAILABLE', MISSING: 'UNAVAILABLE', AWAITING_FIRST_RUN: 'UNKNOWN', NOT_STARTED: 'UNKNOWN' };
  let state = map[verdict.state] || 'UNKNOWN';
  if (state === 'HEALTHY' && (shape.overlap || shape.nearTimeLimit)) state = 'DEGRADED';
  return { ...out, state, reason: state === 'DEGRADED' && verdict.state === 'OK' ? (shape.overlap ? 'OVERLAP' : 'NEAR_TIME_LIMIT') : verdict.state };
}

/** the B6 e-mail counters against the Mailjet Free limits @param {Awaited<ReturnType<typeof readMailVolume>> | null} v */
export function classifyMailQuota(v) {
  if (!v) return { id: 'mailjet', state: 'UNKNOWN', reason: 'COUNTERS_UNREADABLE', today: null, dailyLimit: MAIL_DAILY_LIMIT, month: null, monthlyLimit: MAIL_MONTHLY_LIMIT };
  const today = Number(v.today?.accepted || 0); const month = Number(v.monthAccepted || 0); const refused = Number(v.today?.failed_quota || 0);
  const state = today >= MAIL_DAILY_LIMIT || month >= MAIL_MONTHLY_LIMIT || refused > 0 ? 'UNAVAILABLE' : today >= MAIL_DAILY_WARN || month >= MAIL_MONTHLY_WARN ? 'DEGRADED' : 'HEALTHY';
  return { id: 'mailjet', state, reason: state === 'HEALTHY' ? 'UNDER_WARNING' : state === 'DEGRADED' ? 'WARNING_THRESHOLD' : 'LIMIT_REACHED_OR_REFUSED', today, dailyWarn: MAIL_DAILY_WARN, dailyLimit: MAIL_DAILY_LIMIT,
    month, monthlyWarn: MAIL_MONTHLY_WARN, monthlyLimit: MAIL_MONTHLY_LIMIT, refusedQuotaToday: refused, period: { day: v.day, month: v.month } };
}

/** providers whose usage the platform cannot read: always UNKNOWN, with where to look (no invented figure) */
export const CONSOLE_ONLY_QUOTAS = Object.freeze([
  { id: 'neon', where: 'Neon console → Usage (CU-hours, network transfer) — docs/ops/Q13_OPERATIONS.md § 3' },
  { id: 'upstash', where: 'Upstash console → Usage (commands this month, 500K on Free)' },
  { id: 'vercel', where: 'Vercel → Usage / Billing (credit, on-demand budget)' },
  { id: 'sentry', where: 'Sentry → Stats (5k errors a month on Developer)' },
  { id: 'cloudflare-r2', where: 'Cloudflare → R2 → Metrics (10 GB-month free tier)' },
]);

/** alert log → counts and the newest few (name, time, severity; never details) @param {any[]} log @param {number} nowMs */
export function summarizeAlerts(log, nowMs = Date.now()) {
  if (!Array.isArray(log)) return { state: 'UNKNOWN', reason: 'ALERT_LOG_UNREADABLE', last24h: null, last7d: null, recent: [] };
  const within = (a, h) => { const t = Date.parse(String(a?.timestamp ?? '')); return Number.isFinite(t) && nowMs - t <= h * 3600_000; };
  const last24h = log.filter((a) => within(a, 24)); const last7d = log.filter((a) => within(a, 24 * 7));
  const names = [...new Set(last24h.map((a) => String(a?.name || '')).filter(Boolean))].sort();
  return { state: last24h.length ? 'DEGRADED' : 'HEALTHY', reason: last24h.length ? 'ALERTS_IN_LAST_24H' : 'NO_ALERT_IN_LAST_24H', last24h: last24h.length, last7d: last7d.length, activeNames: names,
    recent: log.slice(0, 5).map((a) => ({ name: String(a?.name || ''), timestamp: iso(a?.timestamp), severity: a?.severity ? String(a.severity) : null })) };
}

/** support queue counts @param {{ status: string, n: number }[] | null} rows @param {string | null} oldestOpenAt @param {number} nowMs */
export function summarizeSupport(rows, oldestOpenAt, nowMs = Date.now()) {
  if (!rows) return { state: 'UNKNOWN', reason: 'NOT_READ', byStatus: null, oldestOpenHours: null };
  const byStatus = Object.fromEntries(rows.map((r) => [String(r.status), Number(r.n)]));
  const open = (byStatus.OPEN || 0) + (byStatus.IN_PROGRESS || 0);
  const h = oldestOpenAt ? Math.round((ageMinutes(oldestOpenAt, nowMs) ?? 0) / 60) : null;
  // D4 § 25: no staffed support — an open request older than 7 days is a degraded service, said as such (no promise of a response time)
  const state = open && h !== null && h > 24 * 7 ? 'DEGRADED' : 'HEALTHY';
  return { state, reason: state === 'DEGRADED' ? 'OPEN_OLDER_THAN_7_DAYS' : open ? 'OPEN_REQUESTS' : 'NO_OPEN_REQUEST', byStatus, open, oldestOpenHours: h };
}

/**
 * R12 S2 — request deadlines: counts only. An overdue request or a rights request two days or less from its due date is DEGRADED (said, never hidden).
 * @param {any[] | null} items @param {any} absence
 */
export function summarizeDeadlines(items, absence = null) {
  if (!items) return { state: 'UNKNOWN', reason: 'NOT_READ', counts: null, absence: absence || null };
  const counts = deadlineCounts(items);
  const urgent = items.some((i) => i.statutory && !i.overdue && i.threshold === 'D2');
  const state = counts.overdue > 0 || urgent ? 'DEGRADED' : 'HEALTHY';
  return { state, reason: counts.overdue > 0 ? 'OVERDUE' : urgent ? 'RIGHTS_REQUEST_DUE_WITHIN_2_DAYS' : counts.dueSoon > 0 ? 'DUE_WITHIN_10_DAYS' : counts.open ? 'OPEN_REQUESTS' : 'NO_OPEN_REQUEST', counts,
    absence: absence ? { from: absence.from, until: absence.until, planned: absence.planned, active: absence.active } : null };
}

/** next actions for the operator: one per item that is not healthy, pointing at the runbook (no secret, no person) @param {any} o overview */
export function nextActions(o) {
  const acts = [];
  const add = (item, state, runbook) => acts.push({ item, state, runbook });
  if (o.platform.database.state !== 'HEALTHY') add('database', o.platform.database.state, 'docs/ops/RUNBOOK_INDEX.md#rb-db');
  if (o.platform.kv.state !== 'HEALTHY') add('kv', o.platform.kv.state, 'docs/ops/RUNBOOK_INDEX.md#rb-kv');
  if (o.heartbeat.state !== 'HEALTHY') add('heartbeat', o.heartbeat.state, 'docs/ops/RUNBOOK_INDEX.md#rb-job');
  for (const j of o.jobs) if (['UNAVAILABLE', 'DEGRADED', 'UNKNOWN'].includes(j.state) && j.job !== 'health-alert') add(`job:${j.job}`, j.state, 'docs/ops/RUNBOOK_INDEX.md#rb-job');
  for (const c of o.checks) if (c.state === 'DEGRADED') add(`check:${c.name}`, c.state, 'docs/ops/RUNBOOK_INDEX.md#rb-check');
  if (o.quotas.mail.state !== 'HEALTHY') add('quota:mailjet', o.quotas.mail.state, 'docs/ops/RUNBOOK_INDEX.md#rb-mail');
  if (o.support.state === 'DEGRADED') add('support', o.support.state, 'docs/ops/SUPPORT_OPERATING_MODEL.md');
  if (o.deadlines && o.deadlines.state !== 'HEALTHY') add('request-deadlines', o.deadlines.state, 'docs/ops/SUPPORT_OPERATING_MODEL.md#r12-s2-deadlines-and-absence');
  if (o.reviewQueue.state !== 'HEALTHY') add('review-queue', o.reviewQueue.state, 'docs/ops/RUNBOOK_INDEX.md#rb-content');
  add('backups', o.backups.state, 'docs/ops/BACKUP_AND_DR.md');   // always: the platform never sees them — check Healthchecks.io
  return acts;
}

/** the overall state: worst of what makes the platform work (database, KV, heartbeat, open jobs) — quotas and support are reported, not summed in */
export function overallState(o) {
  return worstState([o.platform.database.state, o.platform.kv.state, o.heartbeat.state, ...o.jobs.filter((j) => !['DISABLED', 'AWAITING_CONFIGURATION'].includes(j.state)).map((j) => j.state)]);
}

/**
 * Gather and classify. Every read is independent: one that fails becomes UNKNOWN with its reason, never an exception for the whole page.
 * @param {{ db: any, kv: any, env?: Record<string, string | undefined>, now?: Date, release?: string | null, environment?: string | null }} deps
 */
export async function buildOpsOverview({ db, kv, env = process.env, now = new Date(), release = null, environment = null }) {
  const nowMs = now.getTime();
  const settle = async (fn) => { try { return { ok: true, value: await fn() }; } catch (err) { return { ok: false, error: err?.name || 'Error' }; } };

  const [dbPing, kvPing, latest, hbRow, running, alertLog, mail, support, oldest, p1, deadlineItems, absence] = await Promise.all([
    settle(async () => { const t = Date.now(); await bounded(db.execute(sql`SELECT 1`)); return { ok: true, durationMs: Date.now() - t }; }),
    settle(async () => { const t = Date.now(); await bounded(kv.get('ops-overview:ping')); return { ok: true, durationMs: Date.now() - t }; }),
    settle(() => latestRunPerScheduledJob(db, env)),
    settle(async () => (await db.execute(sql`SELECT status, "startedAt", metrics FROM "CronRun" WHERE job = 'health-alert' ORDER BY "startedAt" DESC LIMIT 1`)).rows?.[0] || null),
    settle(async () => (await db.execute(sql`SELECT job, count(*)::int AS n FROM "CronRun" WHERE status = 'running' GROUP BY job`)).rows || []),
    settle(async () => (await bounded(kv.get('alert:log'))) || []),
    settle(() => bounded(readMailVolume({ kv, now }))),
    settle(async () => (await db.execute(sql`SELECT status, count(*)::int AS n FROM "SupportRequest" GROUP BY status`)).rows || []),
    settle(async () => (await db.execute(sql`SELECT MIN("createdAt") AS at FROM "SupportRequest" WHERE status IN ('OPEN', 'IN_PROGRESS')`)).rows?.[0]?.at ?? null),
    settle(async () => Number((await db.execute(sql`SELECT count(*)::int AS n FROM "ReviewQueueItem" WHERE severity = 'P1' AND lower(status) = 'open'`)).rows?.[0]?.n ?? 0)),
    settle(() => listOpenItems(db, { env, now })),
    settle(() => readAbsence(db, now)),
  ]);

  const database = { ...classifyPing(dbPing.ok ? dbPing.value : { ok: false }), durationMs: dbPing.ok ? dbPing.value.durationMs : null, measuredAt: now.toISOString() };
  const kvState = { ...classifyPing(kvPing.ok ? kvPing.value : { ok: false }), durationMs: kvPing.ok ? kvPing.value.durationMs : null, measuredAt: now.toISOString() };
  const heartbeat = hbRow.ok ? classifyHeartbeat(hbRow.value, nowMs) : { state: 'UNKNOWN', reason: 'NOT_READ', lastRunAt: null, ageMinutes: null, fresh: false, checks: {} };

  const runningBy = running.ok ? Object.fromEntries(running.value.map((r) => [r.job, Number(r.n)])) : {};
  let jobs = [];
  if (latest.ok) {
    const watched = latest.value.filter((r) => WATCHED_JOBS[r.job] && ['OPEN', 'OPEN_ALL_JOBS'].includes(r.state)).map((r) => r.job);
    const facts = await settle(() => jobRunFacts(db, watched));
    jobs = latest.value.filter((r) => !SELF_MANAGED_JOBS.includes(r.job) || r.job === 'veille').map((r) => classifyJob(r, {
      verdict: facts.ok && facts.value[r.job] ? evaluateJob({ job: r.job, named: true, facts: facts.value[r.job], firstExpectedAgeHours: null }) : null,
      heartbeat, runningNow: runningBy[r.job] || 0, nowMs }));
  }
  const CHECKS = ['kvData', 'tombstoneRetention', 'tombstoneCopy', 'interruptedRuns', 'ingestionFreshness', 'jobs', 'veille', 'reviewQueue', 'staleEntities', 'mailEvents', 'mailVolume', 'security', 'alertChannel', 'requestDeadlines'];
  const checks = CHECKS.map((n) => classifyCheck(n, heartbeat));
  const providers = providerStatuses(env);

  const o = {
    checkedAt: now.toISOString(),
    basis: 'RECORDED_SIGNALS_ONLY',
    release: { sha: release ? String(release).slice(0, 12) : null, environment: environment || null },
    platform: { database, kv: kvState },
    heartbeat,
    jobs: latest.ok ? jobs : [],
    jobsRead: latest.ok,
    checks,
    alerts: alertLog.ok ? summarizeAlerts(alertLog.value, nowMs) : summarizeAlerts(null),
    // no incident register exists in the product (docs/ops/SECURITY_AND_CONTINUITY.md): alerts of the last 24 h stand for « open signals », said as such
    incidents: { state: 'UNKNOWN', reason: 'NO_INCIDENT_REGISTER_IN_PRODUCT', register: 'docs/runbooks.md § 12' },
    backups: { state: 'UNKNOWN', reason: 'NOT_OBSERVABLE_FROM_PLATFORM', watchedBy: 'Healthchecks.io (K3 producer + monthly restore verifier)', policy: 'docs/ops/BACKUP_AND_DR.md' },
    restoreTest: { state: 'UNKNOWN', reason: 'RECORDED_IN_DOCUMENTATION', evidence: 'docs/ops/BACKUP_AND_DR.md § 5' },
    quotas: { mail: mail.ok ? classifyMailQuota(mail.value) : classifyMailQuota(null), consoleOnly: CONSOLE_ONLY_QUOTAS.map((q) => ({ ...q, state: 'UNKNOWN', reason: 'CONSOLE_ONLY' })) },
    support: support.ok ? summarizeSupport(support.value, oldest.ok ? oldest.value : null, nowMs) : summarizeSupport(null, null, nowMs),
    deadlines: summarizeDeadlines(deadlineItems.ok ? deadlineItems.value : null, absence.ok ? absence.value : null),
    reviewQueue: p1.ok ? { state: p1.value > 100 ? 'DEGRADED' : 'HEALTHY', openP1: p1.value, threshold: 100 } : { state: 'UNKNOWN', reason: 'NOT_READ', openP1: null, threshold: 100 },
    providers: { basis: 'ENV_PRESENCE_ONLY', summary: summarizeProviders(providers) },
    security: classifyCheck('security', heartbeat),
  };
  o.overall = overallState(o);
  o.nextActions = nextActions(o);
  return o;
}
