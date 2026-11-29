/**
 * V2 (owner review 09/11/2026) — erasure tombstones: the durable record of an erasure, written OUTSIDE the database at the moment it happens.
 *
 * Why: the erasure ledger travels with each backup (scripts/db-erasure-replay.mjs), so it only knows the erasures completed BEFORE that backup. If the
 * database is lost between two backups (≤ 12 h), the latest backup brings back everyone erased in that interval. The tombstones close that interval.
 * Content: request id, subject id (pseudonymous UUID — no e-mail, no name, no content), domains, time, phase. Store: the KV store (Upstash, already a
 * V2 processor, Frankfurt), each entry kept 40 days (Y2: pruned entry by entry on every write and hourly — pruneTombstones; longer than the 35-day backups, so every restorable
 * backup is younger).
 *
 * Two phases (final data-integrity review, 09/11/2026):
 *   - `intent`  written BEFORE anything is erased; if it cannot be written, nothing is erased (fail-closed, request stays open);
 *   - `done`    written after the erasure committed (best effort — the data are already gone);
 *   - `aborted` written when the erasure failed before committing (best effort).
 * A restore replays only `done` erasures. An `intent` with neither `done` nor `aborted` is UNCONFIRMED: it is never replayed automatically (an erasure
 * that may not have happened must not delete anyone); the replay refuses to run until the operator decides (scripts/db-erasure-replay.mjs).
 * Coverage: every write also sets `…:last` (no TTL). A replay whose list lacks the `last` record, or whose list is full and starts after the backup,
 * is INCOMPLETE and refuses to execute — a silent loss (eviction, flush, trimming) is never mistaken for « no erasure ».
 *
 * D5 b (owner decision 17/11/2026): when the second copy is configured (api/_services/erasure-tombstone-copy.js, K3 object storage, encrypted), every
 * record is written to BOTH stores — the copy first, then Upstash. A write is refused only when BOTH fail (then, for `intent`, nothing is erased). Each
 * store notes the other's failure so a restore can tell an explained gap from a loss: the Upstash record carries `copy: 'written' | 'failed'`; when
 * Upstash fails, the copy's record is rewritten with `kv: 'failed'`. A copy failure is logged and leaves `…:copy-failed` in Upstash, which the hourly
 * health check turns into the alert « tombstone_copy.write_failed ». Without the copy variables: Upstash only, exactly as before.
 * The restore reads the UNION of both stores and refuses when either store shows an unexplained gap (combineTombstoneSnapshots below).
 */
import { kv as defaultKv } from '../_utils/kv.js';
import logger from '../_utils/logger.js';
import { tombstoneCopyFromEnv } from './erasure-tombstone-copy.js';

export const TOMBSTONE_KEY = 'ada:erasure-tombstones:v1';
export const TOMBSTONE_LAST_KEY = 'ada:erasure-tombstones:v1:last';
export const TOMBSTONE_TTL_SECONDS = 40 * 86400;
export const TOMBSTONE_MAX = 10000;
export const TOMBSTONE_KIND = 'ada-erasure-tombstone';
export const PHASES = Object.freeze(['intent', 'done', 'aborted']);
/**
 * A7 (29/11/2026) — Mon Parcours: a step the person deletes would come back with a backup older than the deletion (35-day rotation). Each deletion is
 * recorded like an erasure, in the same two stores, with the same phases and coverage: requestId « parcours-item:<step id> », subjectId the person's
 * account id, domain « parcours-item » — no title, no content. The restore deletes that step again (scripts/db-erasure-replay.mjs, same prefix).
 */
export const PARCOURS_ITEM_PREFIX = 'parcours-item:';
export const PARCOURS_ITEM_DOMAIN = 'parcours-item';
/** D5 b: set in Upstash when a write to the second copy failed (time + phase only); read and cleared by the health check */
export const TOMBSTONE_COPY_FAILED_KEY = 'ada:erasure-tombstones:v1:copy-failed';

/** @param {{ requestId: string, subjectId: string, domains?: string[], at?: Date }} e @param {'intent' | 'done' | 'aborted'} [phase] */
export function tombstoneOf(e, phase = 'intent') {
  return { kind: TOMBSTONE_KIND, phase, requestId: String(e.requestId), subjectId: String(e.subjectId), domains: [...new Set((e.domains || []).map(String))],
    completedAt: (e.at || new Date()).toISOString() };
}

const unavailable = () => Object.assign(new Error('ERASURE_TOMBSTONE_UNAVAILABLE'), { code: 'ERASURE_TOMBSTONE_UNAVAILABLE' });

/**
 * @param {{ kv?: any, requireRemote?: boolean }} [opts] requireRemote: Production — refuse when only the in-memory fallback exists
 */
/** outside Production: a process-local store (development, tests, QA — whose KV variables may point at a placeholder host) */
const localKv = (() => {
  /** @type {Map<string, any>} */ const m = new Map();
  /** @param {any[]} l @param {number} a @param {number} b */ const cut = (l, a, b) => l.slice(a, b < 0 ? l.length + b + 1 : b + 1);
  return { isRemote: false,
    /** @param {string} k @param {string} v */ async lpush(k, v) { const l = m.get(k) || []; l.unshift(v); m.set(k, l); return l.length; },
    /** @param {string} k @param {number} a @param {number} b */ async lrange(k, a, b) { return cut(m.get(k) || [], a, b); },
    /** @param {string} k @param {number} a @param {number} b */ async ltrim(k, a, b) { m.set(k, cut(m.get(k) || [], a, b)); return 'OK'; },
    async expire() { return 1; },
    /** @param {string} k @param {any} v */ async set(k, v) { m.set(k, v); return 'OK'; },
    /** @param {string} k */ async get(k) { return m.get(k) ?? null; } };
})();

/**
 * Production (VERCEL_ENV=production): the real KV store, required — no store, no erasure (fail-closed). Elsewhere: a process-local store, so a
 * development or test environment never depends on (or waits for) a remote KV it does not own; the fail-closed path is tested with an explicit kv.
 */
/** @param {{ requireRemote?: boolean, kv?: any, copy?: any, log?: { error: Function, warn: Function } }} [opts] copy: the second copy (null = off; default: from the environment) */
export function createErasureTombstones(opts = {}) {
  const requireRemote = opts.requireRemote ?? process.env.VERCEL_ENV === 'production';
  const kv = opts.kv ?? (requireRemote ? defaultKv : localKv);
  const copy = opts.copy !== undefined ? opts.copy : tombstoneCopyFromEnv();
  const log = opts.log ?? logger;
  const pushKv = async (/** @type {any} */ t) => {
    if (requireRemote && !kv.isRemote) throw unavailable();
    try {
      await kv.lpush(TOMBSTONE_KEY, JSON.stringify(t));
      await kv.ltrim(TOMBSTONE_KEY, 0, TOMBSTONE_MAX - 1);
      // Y2: the key TTL below only removes a list nobody wrote to for 40 days; each ENTRY expires on its own (pruneTombstones), here and hourly
      await kv.expire(TOMBSTONE_KEY, TOMBSTONE_TTL_SECONDS);
      // the marker has NO TTL on purpose: with Upstash eviction enabled, keys WITH a TTL go first (« optimistic-volatile »), so the marker outlives a
      // silently evicted list and reveals it (eviction is disabled by default; it cannot be read through the REST API: owner console check)
      await kv.set(TOMBSTONE_LAST_KEY, JSON.stringify({ requestId: t.requestId, phase: t.phase, completedAt: t.completedAt }));
    } catch { throw unavailable(); }
    // Y2: never refuses the erasure (the record is written); the hourly health check prunes again
    try { await pruneTombstones(kv); } catch (e) { log.warn({ event: 'tombstones.prune_failed', err: /** @type {any} */ (e)?.name || 'Error' }, '[TOMBSTONES] retention prune failed'); }
  };
  const push = async (/** @type {ReturnType<typeof tombstoneOf>} */ t) => {
    if (!copy) return pushKv(t);   // copy off: Upstash only, exactly as before
    let copyOk = true;
    try { await copy.write(t); } catch (e) {
      copyOk = false;
      // names and codes only: never the record, never a credential
      log.error({ event: 'tombstone_copy.write_failed', phase: t.phase, err: /** @type {any} */ (e)?.name || 'Error', status: /** @type {any} */ (e)?.$metadata?.httpStatusCode ?? null }, '[TOMBSTONES] second copy write failed');
    }
    let kvOk = true;
    try { await pushKv({ ...t, copy: copyOk ? 'written' : 'failed' }); } catch { kvOk = false; }
    if (!copyOk && kvOk) { try { await kv.set(TOMBSTONE_COPY_FAILED_KEY, JSON.stringify({ at: new Date().toISOString(), phase: t.phase }), { ex: TOMBSTONE_TTL_SECONDS }); } catch { /* logged above */ } }
    if (copyOk && !kvOk) {
      log.warn({ event: 'tombstone_kv.write_failed', phase: t.phase }, '[TOMBSTONES] Upstash write failed, the second copy holds the record');
      try { await copy.rewrite({ ...t, kv: 'failed' }); } catch { /* the restore will report the gap as unexplained (fail closed) */ }
    }
    if (!copyOk && !kvOk) throw unavailable();
  };
  return {
    /** BEFORE the erasure; throws ERASURE_TOMBSTONE_UNAVAILABLE (the caller must then erase nothing) */
    async record(/** @type {{ requestId: string, subjectId: string, domains: string[], at?: Date }} */ e) { await push(tombstoneOf(e, 'intent')); },
    /** after the commit; never throws (the data are gone already): false = not recorded, the restore will report it as unconfirmed */
    async complete(/** @type {{ requestId: string, subjectId: string, domains: string[], at?: Date }} */ e) { try { await push(tombstoneOf(e, 'done')); return true; } catch { return false; } },
    /** the erasure failed before committing; never throws */
    async abort(/** @type {{ requestId: string, subjectId: string, domains: string[], at?: Date }} */ e) { try { await push(tombstoneOf(e, 'aborted')); return true; } catch { return false; } },
    /** every record, newest first, and the `last` marker */
    async snapshot() {
      const rows = await kv.lrange(TOMBSTONE_KEY, 0, -1);
      let last = await kv.get(TOMBSTONE_LAST_KEY);
      if (typeof last === 'string') { try { last = JSON.parse(last); } catch { last = null; } }
      return { entries: parseTombstones(rows), last: last && typeof last === 'object' ? last : null, length: Array.isArray(rows) ? rows.length : 0 };
    },
    /** @deprecated kept for callers that only need the records */
    async list() { return (await this.snapshot()).entries; },
  };
}

/**
 * Y2 (owner, 18/11/2026) — the privacy notice says each erasure trace is kept 40 days (§ 4). The list's whole-key TTL is refreshed by every write, so it
 * never removed old entries while erasures kept coming: each entry now expires on its own. The list is newest-first (LPUSH), so it is cut at the first
 * entry aged 40 days or more (an entry pushed after it can only be younger, up to clock skew of a few seconds). The `…:last` marker (no TTL, on purpose:
 * it reveals a lost list) keeps no request id once it is 40 days old — the coverage check ignores a marker of that age anyway. Called on every write
 * (best effort) and by the hourly health check (api/_handlers/cron/health-alert.js). Counts only.
 * @param {any} kv @param {number} [now] @returns {Promise<{ removed: number, kept: number, markerScrubbed: boolean } | { skipped: string }>}
 */
export async function pruneTombstones(kv, now = Date.now()) {
  if (typeof kv?.lrange !== 'function' || typeof kv?.ltrim !== 'function') return { skipped: 'KV_NO_LIST' };
  const limit = now - TOMBSTONE_TTL_SECONDS * 1000;
  const rows = await kv.lrange(TOMBSTONE_KEY, 0, -1);
  const list = Array.isArray(rows) ? rows : [];
  const timeOf = (/** @type {unknown} */ r) => { const e = parseTombstones([r])[0]; return e ? Date.parse(e.completedAt) : null; };
  const cut = list.findIndex((r) => { const t = timeOf(r); return t !== null && t <= limit; });
  let removed = 0;
  if (cut >= 0) {
    // LTRIM 1 0 (start > stop) empties the list
    await kv.ltrim(TOMBSTONE_KEY, cut === 0 ? 1 : 0, cut === 0 ? 0 : cut - 1);
    removed = list.length - cut;
  }
  let markerScrubbed = false;
  let last = typeof kv.get === 'function' ? await kv.get(TOMBSTONE_LAST_KEY) : null;
  if (typeof last === 'string') { try { last = JSON.parse(last); } catch { last = null; } }
  if (last && typeof last === 'object' && last.requestId && Date.parse(last.completedAt) <= limit && typeof kv.set === 'function') {
    await kv.set(TOMBSTONE_LAST_KEY, JSON.stringify({ requestId: null, phase: null, completedAt: last.completedAt, expired: true }));
    markerScrubbed = true;
  }
  return { removed, kept: cut >= 0 ? cut : list.length, markerScrubbed };
}

/** @param {unknown[]} rows raw KV values (strings, or objects when the client already parsed JSON) */
export function parseTombstones(rows) {
  const out = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    let v = r; if (typeof v === 'string') { try { v = JSON.parse(v); } catch { continue; } }
    const x = /** @type {any} */ (v);
    if (x && typeof x === 'object' && x.kind === TOMBSTONE_KIND && x.requestId && x.subjectId && Number.isFinite(Date.parse(x.completedAt))) {
      out.push({ ...x, phase: PHASES.includes(x.phase) ? x.phase : 'intent' });
    }
  }
  return out;
}

/**
 * One state per erasure request: `done` (a done record exists), `aborted` (an aborted record after its newest intent, no done), else `unconfirmed`.
 * @param {ReturnType<typeof parseTombstones>} entries newest first, as stored (LPUSH)
 */
export function tombstoneStates(entries) {
  /** @type {Map<string, { requestId: string, subjectId: string, domains: string[], completedAt: string, state: 'done' | 'aborted' | 'unconfirmed', intentAt: number }>} */
  const by = new Map();
  // insertion order, oldest first: the KV list is newest first (LPUSH). Timestamps can tie (intent and abort in the same millisecond), the order cannot.
  const ordered = [...entries].reverse();
  let i = 0;
  for (const e of ordered) {
    i += 1;
    const cur = by.get(e.requestId) || { requestId: e.requestId, subjectId: e.subjectId, domains: e.domains || [], completedAt: e.completedAt, state: 'unconfirmed', intentAt: -1 };
    if (e.phase === 'done') { cur.state = 'done'; cur.completedAt = e.completedAt; cur.domains = e.domains?.length ? e.domains : cur.domains; }
    else if (e.phase === 'aborted') { if (cur.state !== 'done' && i > cur.intentAt) cur.state = 'aborted'; }
    else { cur.intentAt = i; if (cur.state !== 'done') { cur.state = 'unconfirmed'; cur.completedAt = e.completedAt; } }
    by.set(e.requestId, cur);
  }
  return [...by.values()];
}

/**
 * Is the record complete enough to trust « no tombstone ⇒ no erasure » after `since`? @param {{ entries: any[], last: any, length?: number }} snap
 * @param {string | Date | null} since @returns {string[]} problems (empty = complete)
 */
export function tombstoneCoverage(snap, since = null, now = Date.now()) {
  const problems = [];
  const entries = Array.isArray(snap?.entries) ? snap.entries : [];
  const last = snap?.last;
  // the list lives TTL after its LAST write: a marker younger than the TTL whose record is absent means the list was lost (eviction, flush, deletion);
  // an older marker with no list is the normal expiry (no erasure for 40 days, longer than any restorable backup)
  const lastWithinTtl = last && now - Date.parse(last.completedAt) < TOMBSTONE_TTL_SECONDS * 1000;
  if (last && lastWithinTtl && !entries.some((e) => e.requestId === last.requestId && e.phase === last.phase && e.completedAt === last.completedAt)) problems.push('TOMBSTONE_LAST_RECORD_MISSING');
  if (!last && entries.length > 0) problems.push('TOMBSTONE_LAST_MARKER_MISSING');
  const t = since ? new Date(since).getTime() : null;
  if (Number(snap?.length ?? entries.length) >= TOMBSTONE_MAX && entries.length) {
    const oldest = Math.min(...entries.map((e) => Date.parse(e.completedAt)));
    if (t === null || oldest >= t) problems.push('TOMBSTONE_LIST_TRIMMED_AFTER_BACKUP');
  }
  return problems;
}

const identity = (/** @type {any} */ e) => `${e.requestId}|${e.phase}|${e.completedAt}`;
const rank = (/** @type {any} */ e) => (e.phase === 'intent' ? 0 : 1);

/**
 * D5 b — the restore reads BOTH stores and replays their union. It refuses (problems non-empty) whenever the history cannot be trusted:
 *   - a store's own coverage problems (tombstoneCoverage: lost list, missing marker, trimmed list), prefixed « KV: » / « COPY: »;
 *   - COPY: TOMBSTONE_COPY_TAMPERED (an object that does not authenticate), TOMBSTONE_COPY_LIST_TRUNCATED;
 *   - « X:TOMBSTONE_RECORDS_MISSING » — a record of the other store, inside the window, that X lacks WITHOUT the note that X's write failed (X lost
 *     data, or is stale): a complete Upstash loss, a flushed list, an emptied or stale bucket all land here;
 *   - « X:NOT_READ » — a store that was not read although the records show it was in use (an Upstash record written with the copy on), or (copy only).
 * Window: records at or after the backup time and younger than the retention minus one day (older ones may have expired in one store and not the other).
 * acceptSingle ('kv' | 'copy'): the operator's written decision, after checking the alert history, that THIS store is complete — only its own problems
 * then count; the union is still replayed (a done record of the other store is a real erasure).
 * @param {{ kv?: { entries: any[], last: any, length?: number } | null, copy?: { entries: any[], last: any, tampered?: number, truncated?: boolean } | null,
 *   copyExpected?: boolean }} sources copyExpected: the copy variables were given to the restore
 * @param {string | Date | null} [since] @param {{ acceptSingle?: 'kv' | 'copy' | null, now?: number }} [opts]
 * @returns {{ entries: any[], problems: string[], sources: string[], acceptedSingle: string | null }}
 */
export function combineTombstoneSnapshots({ kv = null, copy = null, copyExpected = false }, since = null, { acceptSingle = null, now = Date.now() } = {}) {
  const own = { kv: /** @type {string[]} */ ([]), copy: /** @type {string[]} */ ([]) };
  const kvEntries = kv ? parseTombstones(kv.entries) : [];
  const copyEntries = copy ? parseTombstones(copy.entries) : [];
  if (kv) own.kv.push(...tombstoneCoverage({ ...kv, entries: kvEntries }, since, now).map((p) => `KV:${p}`));
  if (copy) {
    own.copy.push(...tombstoneCoverage({ entries: copyEntries, last: copy.last, length: 0 }, since, now).map((p) => `COPY:${p}`));
    if (Number(copy.tampered || 0) > 0) own.copy.push('COPY:TOMBSTONE_COPY_TAMPERED');
    if (copy.truncated) own.copy.push('COPY:TOMBSTONE_COPY_LIST_TRUNCATED');
  }
  const t = since ? new Date(since).getTime() : null;
  const inWindow = (/** @type {any} */ e) => { const at = Date.parse(e.completedAt); return (t === null || at >= t) && now - at < (TOMBSTONE_TTL_SECONDS - 86400) * 1000; };
  if (!kv) own.kv.push('KV:NOT_READ');
  if (!copy && (copyExpected || kvEntries.some((e) => inWindow(e) && (e.copy === 'written' || e.copy === 'failed')))) own.copy.push('COPY:NOT_READ');
  if (kv && copy) {
    const kvIds = new Set(kvEntries.map(identity)); const copyIds = new Set(copyEntries.map(identity));
    // a gap is explained only by the other store's note that this store's write failed
    if (copyEntries.some((e) => inWindow(e) && !kvIds.has(identity(e)) && e.kv !== 'failed')) own.kv.push('KV:TOMBSTONE_RECORDS_MISSING');
    // an Upstash record without `copy` was written while the copy was off (before it was configured): not expected in the bucket
    if (kvEntries.some((e) => inWindow(e) && !copyIds.has(identity(e)) && e.copy === 'written')) own.copy.push('COPY:TOMBSTONE_RECORDS_MISSING');
  }
  // only the copy used: without the copy variables and without any sign the copy was on, the result is exactly the Upstash-only behaviour
  const copyInUse = Boolean(copy) || own.copy.includes('COPY:NOT_READ');
  const problems = acceptSingle === 'kv' ? own.kv : acceptSingle === 'copy' ? own.copy : [...own.kv, ...(copyInUse ? own.copy : [])];
  /** @type {Map<string, any>} */ const by = new Map();
  for (const e of [...kvEntries, ...copyEntries]) by.set(identity(e), { ...(by.get(identity(e)) || {}), ...e });
  // newest first like the Upstash list; same millisecond: done / aborted after the intent (tombstoneStates reads oldest first)
  const entries = copy ? [...by.values()].sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt) || rank(b) - rank(a)) : kvEntries;
  return { entries, problems, sources: [kv ? 'kv' : null, copy ? 'copy' : null].filter(/** @returns {x is string} */ (x) => Boolean(x)), acceptedSingle: acceptSingle };
}

/** a no-op recorder (the restore tool replaying erasures into a restored copy writes no new tombstone) */
export const NO_TOMBSTONES = Object.freeze({ async record() {}, async complete() { return true; }, async abort() { return true; },
  async snapshot() { return { entries: [], last: null, length: 0 }; }, async list() { return []; } });
