// @ts-nocheck
import { checkRateLimit, getClientIp, getRateLimitStatus } from '../../_utils/rateLimit.js';
import { receiptKey, verifyReceipt } from '../../lib/referral-receipt.js';

/**
 * R12.1 D1-§11B-18 — POST /api/social-referrals/receipt { receipt } → { valid, kind?, day? }: anyone the person showed her receipt to can check it.
 * The answer carries nothing identifying (no person, organisation, reason or referral id); abuse-limited per IP; no database access, nothing stored.
 * Gated (api/_utils/capabilities.js) by pro.referrals_social AND citizen.referral_receipts — closed until their AIPD line is signed.
 */
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
  const rl = await checkRateLimit('REFERRAL_RECEIPT_VERIFY', `receipt:${getClientIp(req)}`);
  if (!rl.allowed) return res.status(getRateLimitStatus(rl)).json(rl.error || { error: 'Too many requests' });
  const b = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  if (Object.keys(b).some((k) => k !== 'receipt')) return res.status(400).json({ error: 'FIELDS_NOT_ALLOWED' });
  const key = receiptKey();
  if (!key) return res.status(503).json({ error: 'RECEIPT_KEY_MISSING', message: 'La vérification des reçus n’est pas disponible sur ce service.' });
  const out = verifyReceipt(b.receipt, key);
  return res.status(200).json(out.valid ? { valid: true, kind: out.kind, day: out.day } : { valid: false });
}
