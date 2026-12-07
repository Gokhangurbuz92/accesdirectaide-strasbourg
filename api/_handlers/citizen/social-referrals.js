// @ts-nocheck
import { citizenHandler } from '../../_utils/citizen-handler.js';
import { checkRateLimit, getClientIp } from '../../_utils/rateLimit.js';
import { socialReferralRequestRefusal } from '../../lib/social-referral-policy.js';
import { socialReferralsCitizen } from '../../_services/social-referrals.js';
import { capabilityOpen, capabilityRefusal } from '../../_utils/capabilities.js';

/**
 * G14-PS — « Mes orientations sociales » (non-HDS).  GET -> { available, referrals }
 *   POST { action: 'receipt', id, kind: 'DELIVERED' | 'ACKNOWLEDGED' | 'ACCEPTED' } (R12.1 D1-§11B-18, only while citizen.referral_receipts is open;
 *   GET then also carries { receipts: { <referralId>: kinds } })
 *   POST { action: 'claim', code }   POST { action: 'decide', id, decision: 'accept' | 'refuse', shareEmail?, sharePhone? }   POST { action: 'withdraw', id }
 * Nothing is shared before 'accept'; the person may withdraw at any time. No other field is accepted (no free text, no file).
 */
export default citizenHandler('social-referrals', ['GET', 'POST'], async (citizen, req) => {
  const refusal = socialReferralRequestRefusal('citizen', { method: req.method, body: req.body, query: req.query });
  if (refusal) return refusal;
  const svc = socialReferralsCitizen();
  const receipts = capabilityOpen('citizen.referral_receipts');
  if (req.method === 'GET') {
    const out = await svc.list(citizen.id);
    return receipts && out.ok && out.available ? { ...out, receipts: await svc.receiptKinds(citizen.id) } : out;
  }
  const b = req.body;
  if (b.action === 'receipt') return receipts ? svc.receipt(citizen.id, b.id, b.kind) : { ok: false, status: 503, ...capabilityRefusal('citizen.referral_receipts') };
  if (b.action === 'claim') {
    const limit = await checkRateLimit('SOCIAL_REFERRAL_CLAIM', `${citizen.id}:${getClientIp(req)}`);
    if (!limit.allowed) return { ok: false, status: 429, code: 'RATE_LIMITED', message: 'Trop d’essais. Réessayez dans quelques minutes.' };
    return svc.claim(citizen.id, b.code);
  }
  if (b.action === 'decide') return svc.decide(citizen.id, b);
  return svc.withdraw(citizen.id, b.id);
});
