// @ts-nocheck
import { requireProStructureContext } from '../../_utils/auth.js';
import { withProRdvHandler } from '../../_utils/with-pro-rdv-handler.js';
import { withCapability } from '../../_utils/capabilities.js';
import logger from '../../_utils/logger.js';
import { proRelations } from '../../_services/relations.js';

/**
 * R11-X M01 (professional side) — GET /api/pro/relations?caseId=<id>: for a case the member may open, the representations the person CHOSE to make
 * known to this structure (verified only) and her protected-communications choice. Never a household, guardian or trusted person; every view is shown
 * to the person. Needs pro.case_management and citizen.relations (both closed in Production).
 */
async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const ctx = requireProStructureContext(req, res);
  if (!ctx) return undefined;
  try {
    const out = await proRelations(req.query?.caseId, ctx);
    if (out.ok === false) return res.status(out.status).json({ error: out.code, message: out.message });
    const status = out.status; const body = { ...out }; delete body.ok; delete body.status;
    return res.status(status || 200).json(body);
  } catch (error) {
    logger.error({ err: { name: error?.name, code: error?.code || error?.cause?.code } }, '[pro/relations] failed');
    return res.status(503).json({ error: 'SERVICE_UNAVAILABLE', message: 'Le service ne répond pas pour le moment : rien n’a été lu.' });
  }
}

export default withCapability(['pro.case_management', 'citizen.relations'], withProRdvHandler('pro.relations', handler));
