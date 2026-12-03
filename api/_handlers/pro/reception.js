// @ts-nocheck
import { requireProStructureContext } from '../../_utils/auth.js';
import { withProRdvHandler } from '../../_utils/with-pro-rdv-handler.js';
import { withCapability } from '../../_utils/capabilities.js';
import { checkRateLimit, getRateLimitStatus } from '../../_utils/rateLimit.js';
import logger from '../../_utils/logger.js';
import { correctCount, linkVisit, receptionOverview, recordAnonymous } from '../../_services/reception.js';
import { requireStructureTerms, sendStructureTermsRefusal } from '../../_services/structure-terms.js';

/**
 * R11-X M02 — walk-in reception and permanences (api/_services/reception.js). Capability pro.reception (closed in Production).
 *   GET ?days=7|30|90                       aggregate counts (today, period), units, purposes, whether the identified path exists here
 *   POST { action: 'count', channel, purpose, unitId?, count?, day? }        anonymous visits (no identity)
 *   POST { action: 'correct', channel, purpose, unitId?, count?, day?, reason }   count down a mistake (journaled)
 *   POST { action: 'link', code, channel, purpose, unitId? }               identified visit: the code the person issued from her own account
 * M13: a database failure answers 503 SERVICE_UNAVAILABLE — never a count that was not stored.
 * R12 (03/12/2026): counting (count, link) needs the structure's acceptance of the conditions-structures version in force (role-3 clauses, art. 28(3)):
 * 403 STRUCTURE_TERMS_NOT_ACCEPTED otherwise (api/_services/structure-terms.js). Reading and correcting a count down never depend on it.
 */
async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const ctx = requireProStructureContext(req, res);
  if (!ctx) return undefined;
  const send = (out) => { if (out.ok === false) return res.status(out.status || 400).json({ error: out.code, message: out.message }); const b = { ...out }; delete b.ok; delete b.status; return res.status(out.status || 200).json(b); };
  try {
    if (req.method === 'GET') return send(await receptionOverview(ctx, req.query || {}));
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    if (b.action === 'count' || b.action === 'link') {
      const terms = await requireStructureTerms(ctx);
      if (!terms.ok) return sendStructureTermsRefusal(res, terms);
    }
    if (b.action === 'count') return send(await recordAnonymous(b, ctx));
    if (b.action === 'correct') return send(await correctCount(b, ctx));
    if (b.action === 'link') {
      // a code is 8 characters: guessing is bounded per member (the account write limit, like the other one-time codes)
      const limit = await checkRateLimit('ASSIST_REAUTH', `rcp:${ctx.userId}`);
      if (!limit.allowed) return res.status(getRateLimitStatus(limit)).json(limit.error || { error: 'Too many requests' });
      return send(await linkVisit(b, ctx));
    }
    return res.status(400).json({ error: 'INVALID_ACTION' });
  } catch (error) {
    logger.error({ err: { name: error?.name, code: error?.code || error?.cause?.code } }, '[pro/reception] failed');
    return res.status(503).json({ error: 'SERVICE_UNAVAILABLE', message: 'Le service ne répond pas pour le moment : rien n’a été enregistré.' });
  }
}

export default withCapability(['pro.account', 'pro.reception'], withProRdvHandler('pro.reception', handler));
