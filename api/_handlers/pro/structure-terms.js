// @ts-nocheck
import logger from '../../_utils/logger.js';
import { requireProStructureContext } from '../../_utils/auth.js';
import { withProRdvHandler } from '../../_utils/with-pro-rdv-handler.js';
import { acceptStructureTerms, structureTermsView } from '../../_services/structure-terms.js';

/**
 * R12 (03/12/2026) — the structure's acceptance of the « conditions applicables aux structures » version in force (api/_services/structure-terms.js).
 *   GET                                   -> { required, accepted, satisfied, path, canAccept, mfa } (any active member: the console shows a banner)
 *   POST { action: 'accept', version }    -> an active structure administrator, in a second-factor session, accepts the version in force for the structure:
 *                                            ConsentLog (CONTRACT_ACCEPTANCE) + ProAuditLog STRUCTURE_TERMS_ACCEPTED, one transaction
 * Capability pro.account. A database failure answers 503: never « accepted » when it was not stored.
 */
async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const base = requireProStructureContext(req, res);
  if (!base) return undefined;
  const ctx = { ...base, mfa: req.user?.mfa === true };
  const send = (out) => (out.ok === false
    ? res.status(out.status || 400).json({ error: out.code, code: out.code, message: out.message, ...(out.required ? { required: out.required } : {}) })
    : res.status(out.status || 200).json(Object.fromEntries(Object.entries(out).filter(([k]) => !['ok', 'status'].includes(k)))));
  try {
    if (req.method === 'GET') return send(await structureTermsView(ctx));
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (body.action !== 'accept') return res.status(400).json({ error: 'INVALID_ACTION', code: 'INVALID_ACTION' });
    return send(await acceptStructureTerms(ctx, body));
  } catch (error) {
    logger.error({ err: { name: error?.name, code: error?.code } }, '[pro/structure-terms] failed');
    return res.status(503).json({ error: 'SERVICE_UNAVAILABLE', code: 'SERVICE_UNAVAILABLE', message: 'Le service ne répond pas pour le moment : rien n’a été enregistré.' });
  }
}

export default withProRdvHandler('pro.structure-terms', handler);
