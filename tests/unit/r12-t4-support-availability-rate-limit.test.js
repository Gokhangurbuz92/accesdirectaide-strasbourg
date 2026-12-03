/**
 * R12 T4 — GET /api/support (the anonymous availability of the operator) is abuse-limited per IP like the POST: its own bucket (SUPPORT_AVAILABILITY),
 * keyed on the client IP; over the limit the read answers 429 without touching the availability service.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const checkRateLimit = vi.fn();
const publicAvailability = vi.fn();
vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: (...a) => checkRateLimit(...a), getClientIp: () => '203.0.113.7', getRateLimitStatus: () => 429 }));
vi.mock('../../api/_services/request-deadlines.js', () => ({ publicAvailability: (...a) => publicAvailability(...a) }));
vi.mock('../../api/_services/feature-flags.js', () => ({ isFeatureOn: async () => true }));
vi.mock('../../api/_services/support.js', () => ({ createRequest: async () => ({ ok: true, reference: 'S-TEST' }) }));
vi.mock('../../api/_utils/logger.js', () => ({ default: { error: () => {}, info: () => {}, warn: () => {} } }));

const { default: handler } = await import('../../api/_handlers/support.js');
const res = () => ({ statusCode: 0, body: null, headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } });

describe('R12 T4 — GET /api/support rate limit', () => {
  beforeEach(() => { checkRateLimit.mockReset(); publicAvailability.mockReset(); });

  it('is checked on every read, in its own bucket, keyed on the client IP', async () => {
    checkRateLimit.mockResolvedValue({ allowed: true });
    publicAvailability.mockResolvedValue({ absence: null, dueAt: '2027-01-03' });
    const r = res();
    await handler({ method: 'GET', headers: {} }, r);
    expect(checkRateLimit).toHaveBeenCalledWith('SUPPORT_AVAILABILITY', 'support-availability:203.0.113.7');
    expect([r.statusCode, r.body]).toEqual([200, { ok: true, availability: { absence: null, dueAt: '2027-01-03' } }]);
  });

  it('over the limit: 429, the availability is not read', async () => {
    checkRateLimit.mockResolvedValue({ allowed: false, error: { error: 'Too many requests', retryAfter: 60 } });
    const r = res();
    await handler({ method: 'GET', headers: {} }, r);
    expect([r.statusCode, r.body]).toEqual([429, { error: 'Too many requests', retryAfter: 60 }]);
    expect(publicAvailability).not.toHaveBeenCalled();
  });

  it('the POST keeps its own bucket (FEEDBACK)', async () => {
    checkRateLimit.mockResolvedValue({ allowed: true });
    publicAvailability.mockResolvedValue(null);
    const r = res();
    await handler({ method: 'POST', headers: {}, body: { category: 'OTHER', message: 'Bonjour, une question.' } }, r);
    expect(checkRateLimit).toHaveBeenCalledWith('FEEDBACK', 'support:203.0.113.7');
    expect(r.statusCode).toBe(201);
  });

  it('the bucket exists and a store failure does not lock the public read out (public read action)', async () => {
    const src = (await import('node:fs')).readFileSync('api/_utils/rateLimit.js', 'utf8');
    expect(src).toMatch(/SUPPORT_AVAILABILITY: \{ limit: 30, window: 60 \}/);
    expect(src).toMatch(/'PUBLIC_OBSERVATOIRE', 'SUPPORT_AVAILABILITY'\n\]\);/);
  });
});
