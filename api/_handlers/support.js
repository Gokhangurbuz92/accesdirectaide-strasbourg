// @ts-nocheck
import logger from '../_utils/logger.js';
import { checkRateLimit, getClientIp, getRateLimitStatus } from '../_utils/rateLimit.js';
import { isFeatureOn } from '../_services/feature-flags.js';
import { createRequest } from '../_services/support.js';
import { publicAvailability } from '../_services/request-deadlines.js';
import { capabilityOpen } from '../_utils/capabilities.js';

/**
 * R12.2 D4-§24-01: the signed-in account behind a help request, for duplicate detection only — a verified citizen session (never an assisted one: the
 * helper must not learn of the person's requests) or an active, unrevoked professional session; otherwise anonymous (null). Never read from the body.
 */
export async function requesterOf(req) {
  try {
    const { resolveAuthContext, currentProMembership, proSessionRevoked, PRO_SESSION_STATUSES } = await import('../_utils/auth.js');
    const auth = await resolveAuthContext(req);
    if (auth?.authType === 'pro_jwt' && auth.userId) {
      const m = await currentProMembership(String(auth.userId));
      if (m && PRO_SESSION_STATUSES.includes(m.status) && !proSessionRevoked(auth.iat, m, auth.iatMs)) return { kind: 'pro', id: String(auth.userId) };
      return null;
    }
    if (!capabilityOpen('citizen.account')) return null;
    const { resolveCitizen } = await import('../_utils/citizen-auth.js');
    const citizen = await resolveCitizen(req);
    return citizen && !citizen.assist ? { kind: 'citizen', id: citizen.id } : null;
  } catch {
    return null;   // the request is still accepted, as an anonymous one
  }
}

/** PKG-5 / A19 — POST /api/support { category, message, contact? }: a help request, stored sealed; abuse-limited; the administrator kill switch applies.
 * R11 (0067): where support.tickets is open, the complaint categories and { concernsCurrentProfessional } are accepted and the reference is « S-XXXXXXXXXX ».
 * R12 S2 (support AIPD risk S2): GET → { availability } — the operator's recorded absence (until, planned), the due date of a rights request received now
 * (GDPR art. 12(3): one month), whether it falls before the return, whether rights requests are overdue right now; no personal data. The acknowledgement
 * of a PRIVACY request carries its due date (a statutory deadline); no other category is promised a delay (p36_operator_v20 « sans délai garanti »).
 * R12.2 D4-§24-01 (ticket mode + 0072): a request from a signed-in account that repeats one of its open requests answers 200 { duplicate: true, existing:
 * { reference, createdAt } } and creates nothing; { confirmNew: true } creates it anyway, linked to the earlier one for support staff. */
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
    const out = await createRequest(b, undefined, undefined, { requester: await requesterOf(req) });
    if (!out.ok) return res.status(out.status).json({ error: out.code, message: out.message });
    // R12.2 D4-§24-01: the same account already has an open request on this subject — nothing was created; the requester sees it (and may confirm a new one)
    if (out.duplicate) return res.status(200).json({ ok: true, duplicate: true, existing: out.existing });
    const availability = await publicAvailability().catch(() => null);
    return res.status(201).json({ ok: true, reference: out.reference, privacy: out.privacy, ...(out.duplicateOf ? { duplicateOf: out.duplicateOf } : {}), ...(out.privacy && availability ? { dueAt: availability.dueAt } : {}),
      ...(availability?.absence ? { absence: availability.absence, dueBeforeReturn: availability.dueBeforeReturn } : {}) });
  } catch (error) {
    logger.error({ err: { name: error?.name } }, '[Support] failed');
    return res.status(500).json({ error: 'SUPPORT_FAILED' });
  }
}
