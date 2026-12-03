// @ts-nocheck
import logger from '../_utils/logger.js';
import { checkRateLimit, getClientIp, getRateLimitStatus } from '../_utils/rateLimit.js';
import { isFeatureOn } from '../_services/feature-flags.js';
import { createRequest } from '../_services/support.js';
import { publicAvailability } from '../_services/request-deadlines.js';

/** PKG-5 / A19 — POST /api/support { category, message, contact? }: a help request, stored sealed; abuse-limited; the administrator kill switch applies.
 * R11 (0067): where support.tickets is open, the complaint categories and { concernsCurrentProfessional } are accepted and the reference is « S-XXXXXXXXXX ».
 * R12 S2 (support AIPD risk S2): GET → { availability } — the operator's recorded absence (until, planned), the due date of a rights request received now
 * (GDPR art. 12(3): one month), whether it falls before the return, whether rights requests are overdue right now; no personal data. The acknowledgement
 * of a PRIVACY request carries its due date (a statutory deadline); no other category is promised a delay (p36_operator_v20 « sans délai garanti »). */
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') {
    // R12 T4: the anonymous availability read is abuse-limited per IP like the POST (its own bucket: a page reads it once; a public read — no personal data)
    const rl = await checkRateLimit('SUPPORT_AVAILABILITY', `support-availability:${getClientIp(req)}`);
    if (!rl.allowed) return res.status(getRateLimitStatus(rl)).json(rl.error || { error: 'Too many requests' });
    try { return res.status(200).json({ ok: true, availability: await publicAvailability() }); }
    catch (error) { logger.error({ err: { name: error?.name } }, '[Support] availability failed'); return res.status(200).json({ ok: true, availability: null }); }
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    if (!(await isFeatureOn('SUPPORT_FORM'))) return res.status(503).json({ error: 'FEATURE_DISABLED', message: 'Le formulaire est momentanément fermé.' });
    const rl = await checkRateLimit('FEEDBACK', `support:${getClientIp(req)}`);
    if (!rl.allowed) return res.status(getRateLimitStatus(rl)).json(rl.error || { error: 'Too many requests' });
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    if (b.website) return res.status(201).json({ ok: true });   // honeypot: silently ignored
    const out = await createRequest(b);
    if (!out.ok) return res.status(out.status).json({ error: out.code, message: out.message });
    const availability = await publicAvailability().catch(() => null);
    return res.status(201).json({ ok: true, reference: out.reference, privacy: out.privacy, ...(out.privacy && availability ? { dueAt: availability.dueAt } : {}),
      ...(availability?.absence ? { absence: availability.absence, dueBeforeReturn: availability.dueBeforeReturn } : {}) });
  } catch (error) {
    logger.error({ err: { name: error?.name } }, '[Support] failed');
    return res.status(500).json({ error: 'SUPPORT_FAILED' });
  }
}
