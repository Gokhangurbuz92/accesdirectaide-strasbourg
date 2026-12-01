// @ts-nocheck
import logger from '../../_utils/logger.js';
import { db } from '../../../src/db/index.js';
import { checkRateLimit, getClientIp } from '../../_utils/rateLimit.js';
import { listPublicRegister } from '../../_services/verification/source-quality.js';

/**
 * R11-E2 (CC:OPP-24) — GET /api/public/contradictions: the public register of official-information contradictions. Only entries a named administrator
 * reviewed and published (api/_handlers/admin/source-quality.js): the reviewed neutral text, the official sources, the status and the dates. Never the
 * internal evidence, never a person. Read-only and anonymous. CLOSED unless ADA_PUBLIC_CONTRADICTIONS=open (exact value): while closed it answers 404 before
 * any database access, in every environment (opening the register is an owner decision).
 */
export const contradictionsOpen = (env = process.env) => String(env.ADA_PUBLIC_CONTRADICTIONS || '').trim() === 'open';
export default async function handler(req, res) {
  if (!contradictionsOpen()) return res.status(404).json({ error: 'Not found' });
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.setHeader?.('Allow', 'GET, HEAD'); return res.status(405).json({ error: 'Method not allowed' }); }
  const rl = await checkRateLimit('TRANSLATION_READ', getClientIp(req));
  if (rl && rl.allowed === false) return res.status(429).json(rl.error || { error: 'Too many requests' });
  try {
    res.setHeader?.('Cache-Control', 'public, max-age=300, s-maxage=600');
    return res.status(200).json({ entries: await listPublicRegister(db), statement: 'Contradictions relevées entre informations officielles, relues par une personne. Les organismes compétents décident ; ADA ne tranche pas.' });
  } catch (error) {
    logger.error({ err: { name: error?.name } }, '[Contradictions] failed');
    return res.status(500).json({ error: 'CONTRADICTIONS_UNAVAILABLE' });
  }
}
