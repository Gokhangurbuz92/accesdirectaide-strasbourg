// D3-§29-01 integrations audit (07/12/2026): the Upstash (KV) REST client had no per-request time limit; a stalled call (rate limit, sessions,
// tombstones, cron locks) held the function. A signal FACTORY is required: with a static signal @upstash/redis turns an abort into a silent null result.
import { describe, it, expect } from 'vitest';
import { kvClientOptions, KV_REQUEST_TIMEOUT_MS } from '../../api/_utils/kv.js';

describe('KV client time limit', () => {
  it('passes a fresh AbortSignal per request (factory, not a shared signal)', () => {
    const o = kvClientOptions({ url: 'https://example.upstash.io', token: 't' });
    expect(typeof o.signal).toBe('function');
    const a = o.signal(); const b = o.signal();
    expect(a).toBeInstanceOf(AbortSignal);
    expect(a).not.toBe(b);
    expect(a.aborted).toBe(false);
    expect(o.url).toBe('https://example.upstash.io');
  });
  it('bounds a request to at most 5 s', () => {
    expect(KV_REQUEST_TIMEOUT_MS).toBeGreaterThan(0);
    expect(KV_REQUEST_TIMEOUT_MS).toBeLessThanOrEqual(5000);
  });
});
