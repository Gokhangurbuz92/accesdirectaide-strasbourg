// @ts-nocheck
import logger from '../../_utils/logger.js';
import { adminGate } from '../../_utils/admin-gate.js';
import { addMessage, getThread, listRequests, updateRequest } from '../../_services/support.js';

/**
 * PKG-5 / A19 — GET ?status= (MFA session: the text is personal data) ; POST { id, status?, resolutionNote?, assignToMe? } (MFA, audited). No dossier content here.
 * R11 (0067, capability support.tickets — closed in Production until OD-10; the service answers 503 CAPABILITY_NOT_OPEN for ticket fields then):
 *   GET ?role=<queue> filters the queue; GET ?thread=<id> reads one request's thread (journaled);
 *   POST { id, priority?, assigneeRole?, category?, independentRouting?, followUpAt? } ; POST { id, message: { visibility: INTERNAL|REPLY, body } }.
 */
export default async function handler(req, res) {
  const auth = await adminGate(req, res, { write: true }); if (!auth) return;
  try {
    let out;
    if (req.method === 'GET') {
      if (req.query?.thread) out = await getThread(req.query.thread, auth.email);
      else return res.status(200).json(await listRequests({ status: req.query?.status, role: req.query?.role, actor: auth.email }));
    } else if (req.method === 'POST') {
      const b = req.body && typeof req.body === 'object' ? req.body : {};
      out = b.message && typeof b.message === 'object' ? await addMessage(b.id, b.message, auth.email) : await updateRequest(b.id, b, auth.email);
    } else return res.status(405).json({ error: 'Method not allowed' });
    return out.ok ? res.status(200).json(out) : res.status(out.status).json({ error: out.code, message: out.message });
  } catch (error) {
    logger.error({ err: { name: error?.name } }, '[AdminSupport] failed');
    return res.status(500).json({ error: 'SUPPORT_FAILED', message: 'Les demandes d’aide n’ont pas pu être lues ou modifiées. Réessayez.' });
  }
}
