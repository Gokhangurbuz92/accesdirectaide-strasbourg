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

describe('every Upstash client uses the bounded options', () => {
  it('no new Redis({...}) / createClient({...}) without kvClientOptions in api/', async () => {
    const fs = await import('node:fs'); const path = await import('node:path');
    const files = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(path.join(d, e.name)) : /\.(m?js|ts)$/.test(e.name) && !/test/.test(e.name) ? [path.join(d, e.name)] : []);
    const bad = files('api').filter((f) => /new Redis\(\s*\{|createClient\(\s*\{/.test(fs.readFileSync(f, 'utf8')));
    expect(bad).toEqual([]);
  });
});
