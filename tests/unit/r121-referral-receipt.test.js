/**
 * R12.1 D1-§11B-18 (CC:OPP-21) — verifiable referral receipt (api/lib/referral-receipt.js, citizen action « receipt », POST /api/social-referrals/receipt):
 * delivery / acknowledgement / acceptance kept distinct; issued only to the person, for HER referral, on her request; the public check answers
 * { valid, kind, day } and nothing identifying; tamper / foreign key / wrong kind → invalid; no key → nothing issued (fail closed); closed capability.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1'), getRateLimitStatus: vi.fn().mockReturnValue(429) }));

const { RECEIPT_KINDS, issueReceipt, receiptKey, verifyReceipt } = await import('../../api/lib/referral-receipt.js');
const { socialReferralsCitizen } = await import('../../api/_services/social-referrals.js');
const { socialReferralRequestRefusal } = await import('../../api/lib/social-referral-policy.js');
const { capabilitiesOfRoute, closedCapabilityOfRoute, CAPABILITIES } = await import('../../api/_utils/capabilities.js');
const { surfaceOf } = await import('../../api/_utils/public-beta.js');

const ENV = { ADA_ENCRYPTION_KEY: 'k'.repeat(64) };
const KEY = receiptKey(ENV);
const EV = { eventId: 'ev-secret-1', toStatus: 'SENT', createdAt: '2026-12-02T09:30:00Z' };
const PII = /ev-secret|referral-|Org |Dupont|HOUSING|citizen/;

describe('receipt contract', () => {
  it('three distinct kinds; the code and its verification carry nothing identifying', () => {
    expect(RECEIPT_KINDS).toEqual({ SENT: 'DELIVERED', ACKNOWLEDGED: 'ACKNOWLEDGED', ACCEPTED: 'ACCEPTED' });
    const kinds = ['SENT', 'ACKNOWLEDGED', 'ACCEPTED'].map((toStatus) => issueReceipt({ ...EV, toStatus }, KEY));
    expect(kinds.map((k) => k.kind)).toEqual(['DELIVERED', 'ACKNOWLEDGED', 'ACCEPTED']);
    for (const k of kinds) {
      const decoded = Buffer.from(k.receipt.split('.')[1], 'base64url').toString('utf8');
      expect(decoded).not.toMatch(PII);
      expect(Object.keys(JSON.parse(decoded)).sort()).toEqual(['d', 'k', 'r', 'v']);
      expect(verifyReceipt(k.receipt, KEY)).toEqual({ valid: true, kind: k.kind, day: '2026-12-02' });
    }
    expect(issueReceipt({ ...EV, toStatus: 'PENDING_CITIZEN' }, KEY)).toEqual({ ok: false, code: 'NO_RECEIPT_FOR_EVENT' });
    expect(issueReceipt({ ...EV, toStatus: 'WITHDRAWN' }, KEY).ok).toBe(false);
  });
  it('tampering, another key, a malformed code or no server key → invalid / nothing issued', () => {
    const { receipt } = issueReceipt(EV, KEY);
    const [p, payload, mac] = receipt.split('.');
    const forged = Buffer.from(JSON.stringify({ d: '2026-12-02', k: 'ACCEPTED', r: 'x', v: 1 })).toString('base64url');
    expect(verifyReceipt(`${p}.${forged}.${mac}`, KEY)).toEqual({ valid: false });
    expect(verifyReceipt(`${p}.${payload}.${mac.slice(0, -2)}AA`, KEY)).toEqual({ valid: false });
    expect(verifyReceipt(receipt, receiptKey({ ADA_ENCRYPTION_KEY: 'z'.repeat(64) }))).toEqual({ valid: false });
    for (const bad of ['', 'ADAR1', 'x.y.z', 'ADAR1..', 42, null, 'ADAR1.' + 'a'.repeat(500) + '.b']) expect(verifyReceipt(bad, KEY)).toEqual({ valid: false });
    expect(receiptKey({})).toBeNull();
    expect(issueReceipt(EV, null)).toEqual({ ok: false, code: 'RECEIPT_KEY_MISSING' });
  });
});

describe('issued only to the person, for her own referral', () => {
  const fakeDb = (events) => ({ execute: vi.fn(async (q) => {
    const text = JSON.stringify(q.queryChunks ?? q);
    if (text.includes('to_regclass')) return { rows: [{ ok: true }] };
    return { rows: events };
  }) });
  it('her own event → a receipt; the SQL binds both the referral and HER id; another person / no event → 404', async () => {
    const db = fakeDb([{ id: 'ev-1', toStatus: 'ACKNOWLEDGED', createdAt: new Date('2026-12-03T10:00:00Z') }]);
    const r = await socialReferralsCitizen({ db, env: ENV }).receipt('citizen-A', 'referral-1', 'ACKNOWLEDGED');
    expect(r).toMatchObject({ ok: true, receipt: { kind: 'ACKNOWLEDGED', day: '2026-12-03' } });
    const q = db.execute.mock.calls.at(-1)[0];
    expect(q.queryChunks.map((c) => (typeof c === 'string' ? c : c?.value ?? '')).flat().join('')).toMatch(/"citizenId" =/);
    expect(JSON.stringify(q)).toContain('citizen-A');
    expect(await socialReferralsCitizen({ db: fakeDb([]), env: ENV }).receipt('citizen-B', 'referral-1', 'ACKNOWLEDGED')).toMatchObject({ ok: false, status: 404, code: 'NO_RECEIPT_FOR_EVENT' });
    expect(await socialReferralsCitizen({ db: fakeDb([]), env: {} }).receipt('citizen-A', 'referral-1', 'DELIVERED')).toMatchObject({ ok: false, status: 503, code: 'RECEIPT_KEY_MISSING' });
  });
  it('the request accepts only { action, id, kind } with a known kind (no free text, no other field)', () => {
    const base = { method: 'POST', query: {} };
    expect(socialReferralRequestRefusal('citizen', { ...base, body: { action: 'receipt', id: 'abc12345', kind: 'DELIVERED' } })).toBeNull();
    expect(socialReferralRequestRefusal('citizen', { ...base, body: { action: 'receipt', id: 'abc12345', kind: 'SIGNED' } })).toMatchObject({ code: 'INVALID_KIND' });
    expect(socialReferralRequestRefusal('citizen', { ...base, body: { action: 'receipt', id: 'abc12345', kind: 'DELIVERED', note: 'x' } })).toBeTruthy();
  });
});

describe('public verification and gating', () => {
  const mk = () => ({ statusCode: 0, body: null, headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; } });
  it('answers { valid, kind, day } only; no other field accepted; nothing identifying', async () => {
    vi.stubEnv('ADA_ENCRYPTION_KEY', ENV.ADA_ENCRYPTION_KEY);
    const h = (await import('../../api/_handlers/public/referral-receipt.js')).default;
    const { receipt } = issueReceipt({ ...EV, toStatus: 'ACCEPTED' }, KEY);
    let res = mk(); await h({ method: 'POST', body: { receipt }, headers: {} }, res);
    expect(res.statusCode).toBe(200); expect(res.body).toEqual({ valid: true, kind: 'ACCEPTED', day: '2026-12-02' });
    res = mk(); await h({ method: 'POST', body: { receipt: receipt + 'x' }, headers: {} }, res);
    expect(res.body).toEqual({ valid: false });
    res = mk(); await h({ method: 'POST', body: { receipt, referralId: 'x' }, headers: {} }, res);
    expect(res.statusCode).toBe(400);
    res = mk(); await h({ method: 'GET', headers: {} }, res);
    expect(res.statusCode).toBe(405);
    vi.unstubAllEnvs();
  });
  it('closed in Production / Preview until both capabilities are listed (AIPD line); its own capability, on the social_referrals surface', () => {
    expect(capabilitiesOfRoute('social-referrals/receipt')).toEqual(['pro.referrals_social', 'citizen.referral_receipts']);
    expect(CAPABILITIES['citizen.referral_receipts']).toMatchObject({ aipd: 'out', requiresHds: false, surface: 'social_referrals' });
    expect(surfaceOf('social-referrals/receipt')).toBe('social_referrals');
    for (const VERCEL_ENV of ['production', 'preview']) {
      expect(closedCapabilityOfRoute('social-referrals/receipt', { VERCEL_ENV, ADA_CAPABILITIES_OPEN: 'pro.referrals_social' })).toBe('citizen.referral_receipts');
      expect(closedCapabilityOfRoute('social-referrals/receipt', { VERCEL_ENV, ADA_CAPABILITIES_OPEN: 'citizen.referral_receipts' })).toBe('pro.referrals_social');
    }
  });
});
