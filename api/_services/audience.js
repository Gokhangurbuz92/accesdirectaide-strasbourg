// @ts-nocheck
/**
 * A18 (owner decision 09/12/2026; docs/adr/ADR-024-first-party-audience-measurement.md) — the ONLY writer and reader of the first-party audience
 * counters (drizzle/0073: "AudienceDailyCounter").
 *
 *   recordHit()       +1 for (UTC day, route template, language); never throws, never stores anything else; nothing when the table does not exist
 *                     (database before 0073) or when the values are not of the allowed shape.
 *   audienceReport()  the counters of the last N days by day / route / language, every cell below K_MIN (5) suppressed, totals from the shown cells only.
 *   audienceCsv()     the same report as CSV (the suppressed cells stay empty).
 * Retention: step audienceCountersDeleted of api/_handlers/cron/gdpr-purge.js (AUDIENCE_COUNTER_DAYS; decided, not approved: dry run).
 */
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import logger from '../_utils/logger.js';
import { K_MIN, OTHER, audienceLang, isAudienceTemplate, suppressSmall } from '../../src/lib/audienceRoutes.js';

const rowsOf = (r) => r?.rows || r || [];
const TTL_MS = 60_000;
const presence = new WeakMap();

/** whether drizzle/0073 is applied in this database — asked of the catalogue at most once a minute per process */
export function audienceTableAvailable(database = defaultDb) {
  if (!database || typeof database.execute !== 'function') return Promise.resolve(false);
  const hit = presence.get(database);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = database.execute(sql`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = 'AudienceDailyCounter'`)
    .then((res) => Number(rowsOf(res)[0]?.n) === 1);
  presence.set(database, { at: Date.now(), value });
  value.catch(() => { if (presence.get(database)?.value === value) presence.delete(database); });
  return value;
}
/** tests: forget what was read */
export function forgetAudienceSchema(database = defaultDb) { presence.delete(database); }

/** YYYY-MM-DD of a date in UTC @param {Date} d */
export const utcDay = (d) => d.toISOString().slice(0, 10);

/**
 * Counts one page for today (UTC). Only a template of the allow-list (or 'other') and a site language (or 'other') are written. Returns 1 when counted,
 * 0 otherwise (closed shape, missing table, any error — the caller never sees an error).
 * @param {string} path @param {string} lang @param {{ db?: any, now?: Date }} [opts]
 */
export async function recordHit(path, lang, { db = defaultDb, now = new Date() } = {}) {
  try {
    const p = isAudienceTemplate(path) ? path : OTHER;
    const l = audienceLang(lang);
    if (!(await audienceTableAvailable(db))) return 0;
    await db.execute(sql`INSERT INTO "AudienceDailyCounter" (day, path, lang, hits) VALUES (${utcDay(now)}::date, ${p}, ${l}, 1)
      ON CONFLICT (day, path, lang) DO UPDATE SET hits = "AudienceDailyCounter".hits + 1`);
    return 1;
  } catch (error) {
    logger.warn({ err: { name: error?.name } }, '[audience] not recorded');
    return 0;
  }
}

/** sums rows by a key and suppresses the small totals @param {Array<{ hits: number }>} rows @param {(r: any) => string} keyOf @param {(k: string) => object} shape */
function marginal(rows, keyOf, shape) {
  const by = new Map();
  for (const r of rows) by.set(keyOf(r), (by.get(keyOf(r)) || 0) + Number(r.hits || 0));
  return suppressSmall([...by.entries()].map(([k, hits]) => ({ ...shape(k), hits })));
}

/**
 * The report of the admin view and its export: the last `days` UTC days (1 to 400, default 30). Every cell (day × route × language) and every marginal
 * below K_MIN is suppressed (hits null). The marginals (by day, by route, by language) are sums of the RAW counts, suppressed on their own below K_MIN;
 * a marginal whose group holds exactly ONE suppressed cell is suppressed too (secondary suppression: otherwise that cell would be the marginal minus the
 * shown cells). No grand total is given.
 * @param {{ db?: any, days?: number, now?: Date }} [opts]
 */
export async function audienceReport({ db = defaultDb, days = 30, now = new Date() } = {}) {
  const span = Math.min(400, Math.max(1, Math.trunc(Number(days)) || 30));
  const from = new Date(now.getTime() - (span - 1) * 86_400_000);
  const base = { kMin: K_MIN, days: span, from: utcDay(from), to: utcDay(now), unit: 'pages vues (pas des personnes)' };
  if (!(await audienceTableAvailable(db))) return { ...base, available: false, cells: [], byDay: [], byPath: [], byLang: [] };
  const raw = rowsOf(await db.execute(sql`SELECT to_char(day, 'YYYY-MM-DD') AS day, path, lang, hits FROM "AudienceDailyCounter"
    WHERE day >= ${utcDay(from)}::date AND day <= ${utcDay(now)}::date ORDER BY day, path, lang`)).map((r) => ({ day: r.day, path: r.path, lang: r.lang, hits: Number(r.hits) }));
  const cells = suppressSmall(raw);
  const secondary = (list, keyOf) => {
    const smallBy = new Map();
    for (const c of cells) if (c.suppressed) smallBy.set(keyOf(c), (smallBy.get(keyOf(c)) || 0) + 1);
    return list.map((m) => (smallBy.get(keyOf(m)) === 1 ? { ...m, hits: null, suppressed: true } : m));
  };
  return {
    ...base, available: true, cells,
    byDay: secondary(marginal(raw, (r) => r.day, (day) => ({ day })), (r) => r.day),
    byPath: secondary(marginal(raw, (r) => r.path, (path) => ({ path })), (r) => r.path),
    byLang: secondary(marginal(raw, (r) => r.lang, (lang) => ({ lang })), (r) => r.lang),
  };
}

/** the report's cells as CSV (day,path,lang,hits — a suppressed cell has an empty count) @param {{ cells: Array<{ day: string, path: string, lang: string, hits: number | null }> }} report */
export function audienceCsv(report) {
  const esc = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return ['day,path,lang,hits', ...report.cells.map((c) => [c.day, c.path, c.lang, c.hits === null ? '' : c.hits].map(esc).join(','))].join('\n') + '\n';
}
