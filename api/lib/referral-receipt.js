// @ts-check
/**
 * R12.1 D1-§11B-18 (CC:OPP-21) — a minimal VERIFIABLE RECEIPT of a social-referral event, issued to the PERSON on her request (citizen-controlled: she
 * decides whether and to whom she shows it). Pure functions, no I/O. Capability `citizen.referral_receipts` (closed; see api/_utils/capabilities.js).
 *
 *   events      three DISTINCT kinds, never merged: DELIVERED (the referral reached the receiving organisation after her consent — SocialReferralEvent
 *               toStatus SENT), ACKNOWLEDGED (the receiver confirmed reception — toStatus ACKNOWLEDGED), ACCEPTED (the receiver accepted to follow it up —
 *               toStatus ACCEPTED). A delivery is not an acknowledgement, an acknowledgement is not an acceptance.
 *   content     `ADAR1.<payload>.<mac>`; payload = base64url of the canonical JSON { v: 1, k: kind, d: day (YYYY-MM-DD, UTC), r: opaque reference }.
 *               NO name, organisation, reason, person or referral identifier: `r` is an HMAC of the event id (it only distinguishes two receipts).
 *   verification anyone holding the code can check it (POST /api/social-referrals/receipt): the answer is { valid, kind, day } — nothing identifying.
 *   key         derived from ADA_ENCRYPTION_KEY (label « ada-referral-receipt-v1 »); without a server key nothing is issued or verified (fail closed).
 *   reuse       §8 evidence principles (exact event, server UTC date — not a qualified timestamp, tamper-evident MAC; no new crypto scheme: HMAC-SHA256);
 *               not a verifiable credential / EUDI attestation (only after a safe prototype and an owner decision).
 * A receipt stays verifiable after the referral ends (it states that an event happened on a day); it is not revocable in this prototype.
 */
import crypto from 'node:crypto';

export const RECEIPT_PREFIX = 'ADAR1';
/** SocialReferralEvent.toStatus → receipt kind */
export const RECEIPT_KINDS = Object.freeze({ SENT: 'DELIVERED', ACKNOWLEDGED: 'ACKNOWLEDGED', ACCEPTED: 'ACCEPTED' });
export const KIND_VALUES = Object.freeze(Object.values(RECEIPT_KINDS));
const MAX_LEN = 400;
const B64 = /^[A-Za-z0-9_-]+$/;

/** the receipt key, or null without a usable server key @param {Record<string, string | undefined>} [env] */
export function receiptKey(env = process.env) {
  const base = String(env.ADA_ENCRYPTION_KEY || '').trim();
  if (base.length < 32) return null;
  return crypto.createHmac('sha256', base).update('ada-referral-receipt-v1', 'utf8').digest();
}

/** @param {Buffer} key @param {string} payload */
const macOf = (key, payload) => crypto.createHmac('sha256', key).update(`${RECEIPT_PREFIX}.${payload}`, 'utf8').digest('base64url');

/**
 * @param {{ eventId: string, toStatus: string, createdAt: Date | string }} ev the SocialReferralEvent of the person's own referral
 * @param {Buffer | null} key
 * @returns {{ ok: true, receipt: string, kind: string, day: string } | { ok: false, code: string }}
 */
export function issueReceipt(ev, key) {
  if (!key) return { ok: false, code: 'RECEIPT_KEY_MISSING' };
  const kind = /** @type {Record<string, string>} */ (RECEIPT_KINDS)[String(ev?.toStatus || '')];
  if (!kind) return { ok: false, code: 'NO_RECEIPT_FOR_EVENT' };
  const at = new Date(ev.createdAt);
  if (Number.isNaN(at.getTime())) return { ok: false, code: 'NO_RECEIPT_FOR_EVENT' };
  const day = at.toISOString().slice(0, 10);
  const r = crypto.createHmac('sha256', key).update(`event|${String(ev.eventId)}`, 'utf8').digest('base64url').slice(0, 16);
  const payload = Buffer.from(JSON.stringify({ d: day, k: kind, r, v: 1 }), 'utf8').toString('base64url');
  return { ok: true, receipt: `${RECEIPT_PREFIX}.${payload}.${macOf(key, payload)}`, kind, day };
}

/**
 * @param {unknown} code @param {Buffer | null} key
 * @returns {{ valid: true, kind: string, day: string } | { valid: false }}
 */
export function verifyReceipt(code, key) {
  if (!key || typeof code !== 'string' || code.length > MAX_LEN) return { valid: false };
  const parts = code.trim().split('.');
  if (parts.length !== 3 || parts[0] !== RECEIPT_PREFIX || !B64.test(parts[1]) || !B64.test(parts[2])) return { valid: false };
  const want = Buffer.from(macOf(key, parts[1]));
  const got = Buffer.from(parts[2]);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return { valid: false };
  try {
    const p = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (p?.v !== 1 || !KIND_VALUES.includes(p.k) || !/^\d{4}-\d{2}-\d{2}$/.test(p.d)) return { valid: false };
    return { valid: true, kind: p.k, day: p.d };
  } catch { return { valid: false }; }
}
