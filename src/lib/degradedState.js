// @ts-check
/**
 * R11-X M13 (directive 03 M13, product side) — one truthful reading of a failed request for every R11 screen (docs/adr/R11-crosscutting-mechanisms.md §7).
 *
 * A failure is never shown as a success and never as an empty list. It is classified from what the client really observed:
 *   OFFLINE              the request never reached the server (network down, browser offline, aborted by a time limit)
 *   NOT_OPEN             the function is closed here (capability / surface gate): not an outage, nothing was read
 *   PROTECTED_STORE      the protected store of the case work (sealed rows / HDS service) is not available: nothing was read or written
 *   AT_HDS               the text belongs to the certified health-data host and the browser must send it there (never this server)
 *   SERVICE_UNAVAILABLE  the server or one of its providers (database, HDS gateway, e-mail, calendar) answered « unavailable » (5xx)
 *   CONFLICT             someone changed the item meanwhile (409): reload, nothing was overwritten
 *   FORBIDDEN / NOT_FOUND / INVALID / RATE_LIMITED / UNKNOWN
 * `retryable` says whether trying again can help; `writeLost` says that a write was NOT recorded (the screen must say so). Nothing here stores anything:
 * no draft is written to localStorage, sessionStorage or IndexedDB (no insecure offline storage — tests/unit/r11x-degraded-state.test.js scans for it).
 */

export const FAILURE_KINDS = Object.freeze(['OFFLINE', 'NOT_OPEN', 'PROTECTED_STORE', 'AT_HDS', 'SERVICE_UNAVAILABLE', 'CONFLICT', 'FORBIDDEN', 'NOT_FOUND', 'INVALID',
  'RATE_LIMITED', 'UNKNOWN']);

const NOT_OPEN_CODES = ['CAPABILITY_NOT_OPEN', 'PUBLIC_BETA_RESTRICTED', 'MODULE_NOT_OPEN'];
const STORE_CODES = ['PROTECTED_STORE_REFUSED', 'HDS_MODULE_NOT_PORTED', 'HDS_GATEWAY_NOT_CONFIGURED', 'PACK_STORE_UNAVAILABLE'];
const HDS_CODES = ['NARRATIVE_AT_HDS', 'BODY_AT_HDS'];

/**
 * @param {any} err an ApiError of src/api/pro-rdv-client.js ({ status, payload }), a CitizenApiError ({ status, code }), a fetch TypeError, or a body
 * @param {{ write?: boolean, online?: boolean }} [o] write: the failed request was a write; online: navigator.onLine at the time (tests pass it)
 * @returns {{ kind: string, code: string, status: number, retryable: boolean, writeLost: boolean }}
 */
export function classifyFailure(err, o = {}) {
  const status = Number(err?.status || 0);
  const code = String(err?.payload?.code || err?.payload?.error || err?.code || err?.error || '');
  const online = o.online ?? (typeof navigator === 'undefined' ? true : navigator.onLine !== false);
  const write = Boolean(o.write);
  const out = (/** @type {string} */ kind, /** @type {boolean} */ retryable) => ({ kind, code, status, retryable, writeLost: write });
  if (!online) return out('OFFLINE', true);
  if (status === 0) {
    // the pro client throws Error('Pro API network error'), the citizen client code 'network'; an AbortError is a time limit
    // nosemgrep: regex_dos -- constant linear-time regex (no nested unbounded quantifier) on bounded or trusted input
    if (code === 'network' || /network|failed to fetch|load failed|abort|timeout/i.test(String(err?.message || '')) || err?.name === 'AbortError' || err?.name === 'TypeError') return out('OFFLINE', true);
    return out('UNKNOWN', true);
  }
  if (NOT_OPEN_CODES.includes(code)) return out('NOT_OPEN', false);
  if (HDS_CODES.includes(code)) return out('AT_HDS', false);
  if (STORE_CODES.includes(code)) return out('PROTECTED_STORE', true);
  if (status === 409) return out('CONFLICT', false);
  if (status === 429) return out('RATE_LIMITED', true);
  if (status === 401 || status === 403) return out('FORBIDDEN', false);
  if (status === 404) return out('NOT_FOUND', false);
  if (status >= 500) return out('SERVICE_UNAVAILABLE', true);
  if (status >= 400) return out('INVALID', false);
  return out('UNKNOWN', true);
}

/**
 * Retries a READ a bounded number of times with a growing pause (never a write: a write is retried only by the person, so it is never sent twice
 * behind their back; the R11 writes carry idempotency keys where a double click matters).
 * @template T @param {() => Promise<T>} fn @param {{ tries?: number, baseMs?: number, sleep?: (ms: number) => Promise<void> }} [o] @returns {Promise<T>}
 */
export async function retryRead(fn, o = {}) {
  const tries = Math.max(1, Math.min(4, o.tries ?? 2));
  const sleep = o.sleep || ((ms) => new Promise((r) => { setTimeout(r, ms); }));
  let last;
  for (let i = 1; i <= tries; i += 1) {
    try { return await fn(); } catch (e) {
      last = e;
      const f = classifyFailure(e);
      if (!f.retryable || i === tries) throw e;
      await sleep((o.baseMs ?? 400) * i);
    }
  }
  throw last;
}

/** what the status page says about the dependency most likely behind a failure (component id of GET /api/status) @param {string} kind */
export function statusComponentOf(kind) {
  if (kind === 'SERVICE_UNAVAILABLE' || kind === 'PROTECTED_STORE') return 'comptes';
  return null;
}
