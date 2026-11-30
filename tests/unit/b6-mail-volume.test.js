// B6 (owner 30/11/2026): address-free daily/monthly counters; 150/day warning; any refused send is visible; test / sandbox / noop never counted.
import { describe, expect, it } from 'vitest';
import { MAIL_DAILY_WARN, evaluateMailVolume, parisPeriod, readMailVolume, recordMailOutcome, volumeBucket } from '../../api/_services/mail-volume.js';

const memKv = () => { const m = new Map(); return { m, async incr(k) { m.set(k, (m.get(k) || 0) + 1); return m.get(k); }, async expire() { return 1; }, async get(k) { return m.get(k) ?? null; } }; };
const acc = { provider: 'mailjet', outcome: 'PROVIDER_ACCEPTED' };

describe('B6 — mail volume', () => {
  it('Paris day across midnight UTC', () => { expect(parisPeriod(new Date('2026-11-30T23:30:00Z'))).toEqual({ day: '2026-12-01', month: '2026-12' }); });
  it('buckets: accepted, quota, retryable, permanent; test, sandbox, noop and invalid are not counted', () => {
    expect(volumeBucket(acc)).toBe('accepted');
    expect(volumeBucket({ provider: 'mailjet', outcome: 'NOT_DELIVERED', providerStatus: 429, failure: 'retryable' })).toBe('failed_quota');
    expect(volumeBucket({ provider: 'mailjet', outcome: 'NOT_DELIVERED', errorCode: 'network', failure: 'retryable' })).toBe('failed_retryable');
    expect(volumeBucket({ provider: 'mailjet', outcome: 'NOT_DELIVERED', providerStatus: 400, failure: 'permanent' })).toBe('failed_permanent');
    for (const o of [{ provider: 'test', outcome: 'TEST_RECORDED' }, { provider: 'mailjet', outcome: 'SANDBOX_VALIDATED' }, { provider: 'noop', outcome: 'NOT_SENT' }, { provider: 'mailjet', outcome: 'INVALID' }]) expect(volumeBucket(o)).toBeNull();
  });
  it('150 accepted → warning; a refused send → alert; keys hold no address', async () => {
    const kv = memKv(); const now = new Date('2026-11-30T10:00:00Z');
    for (let i = 0; i < MAIL_DAILY_WARN; i += 1) await recordMailOutcome({ ...acc, to: 'x@example.invalid' }, { kv, now });
    await recordMailOutcome({ provider: 'mailjet', outcome: 'NOT_DELIVERED', providerStatus: 429, failure: 'retryable' }, { kv, now });
    const v = await readMailVolume({ kv, now });
    expect(v.today).toMatchObject({ accepted: 150, failed_quota: 1 });
    expect(v.monthAccepted).toBe(150);
    const e = evaluateMailVolume(v);
    expect(e.alerts.map((a) => a.name)).toEqual(['mail.daily_volume', 'mail.send_failed']);
    expect([...kv.m.keys()].join(' ')).not.toMatch(/@/);
  });
  it('a KV failure never throws', async () => {
    const kv = { async incr() { throw new Error('down'); }, async expire() {} };
    expect(await recordMailOutcome(acc, { kv })).toBe(false);
  });
});
