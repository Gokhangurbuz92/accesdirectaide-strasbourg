/**
 * Orphan-handler contract: every api/_handlers/**\/*.js (non-test) is either reachable through api/routes.js or listed here with a reason.
 * An unrouted handler is dead code at best and a latent unreviewed endpoint at worst (cf. the 2026-03-14 deletion of live messaging handlers).
 * Adding to KNOWN_ORPHANS needs an owner decision recorded in docs/release — never to "make the test pass".
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const KNOWN_ORPHANS = new Set([
  // (RA-11, 2026-11-15: the seven unrouted admin handlers — import, mark-fresh, override-reputation, rollback, source-trigger, sources, versions — were
  // deleted: no route, no frontend caller; R41-K F4 had already deleted admin/export.js)
  // R13 closure (10/12/2026, CONTROL/master/completion/R13_CLOSURE_2026-12-10/CLEANUP_DECISIONS.md): deleted — no route, no import outside this test, no
  // frontend caller reaching them: blocked, ratelimit-test, sentry-test, categories, pro/ai/assist, pro/messages/conversations, public/messages,
  // pro/appointments/start-visio (410 stub). Kept below: each is imported by a script, a cron wrapper or a test.
  '_handlers/version.js',   // imported by tests/unit/client-ip.test.js
  '_handlers/cron/ingest-actualites-rss.js',   // run by scripts/news-ingest.mjs (manual ingestion)
  '_handlers/cron/reset-lock.js',   // wrapped by api/cron/reset-lock.js
  '_handlers/pro/appointments/index.js',   // the booking integration suites call it directly
  '_handlers/public/consent.js',   // tests/unit/consent-lifecycle.test.js
]);

function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.js$/.test(n) && !/\.(test|regression\.test)\.js$/.test(n) && !/\.regression\./.test(n) ? [p] : [];
  });
}

describe('orphan handler contract', () => {
  const routed = new Set([...readFileSync('api/routes.js', 'utf8').matchAll(/import\('\.\/(_handlers\/[^']+)'\)/g)].map((m) => m[1]));
  const all = walk('api/_handlers').map((p) => relative('api', p));
  const orphans = all.filter((h) => !routed.has(h)).sort();

  it('every unrouted handler is a documented orphan', () => { expect(orphans.filter((o) => !KNOWN_ORPHANS.has(o))).toEqual([]); });
  it('the orphan allowlist has no stale entries', () => { expect([...KNOWN_ORPHANS].filter((o) => !orphans.includes(o)).sort()).toEqual([]); });
  it('every routed handler file exists', () => { expect([...routed].filter((h) => !all.includes(h))).toEqual([]); });
});
