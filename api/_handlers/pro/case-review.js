// @ts-nocheck
import { requireProStructureContext } from '../../_utils/auth.js';
import { withProRdvHandler } from '../../_utils/with-pro-rdv-handler.js';
import { withCapability } from '../../_utils/capabilities.js';
import logger from '../../_utils/logger.js';
import {
  answerSupervision, cancelMeeting, candidates, closeMeeting, createMeeting, getMeeting, getSupervision, overview, preparePack, requestSupervision, selectableItems, startSummary,
} from '../../_services/case-review.js';

/**
 * R11-X — directive 03 §7.5 synthesis meetings and §7.6 supervision (api/_services/case-review.js holds every rule).
 *   GET ?view=overview                       my meetings (organiser / participant) and supervision requests (requester / supervisor)
 *   GET ?view=candidates[&caseId=|&orgUnitId=]  members of my structure: may participate / may supervise (labels only, no e-mail)
 *   GET ?view=items&caseId=                  what I may select from a case I can open, with the exact minimised preview
 *   GET ?view=meeting&id=                    one meeting (its pack only for the organiser and participants; each read logged)
 *   GET ?view=supervision&id=                one supervision request (excerpt only for requester and supervisor; each read logged)
 *   POST { action: 'meeting_create', caseId? | orgUnitId?, purposeCode, at, participantIds, items?, question?, idempotencyKey? }
 *        | 'meeting_prepare' { id, items, question?, expectedUpdatedAt? } | 'meeting_close' { id, decisions?, actions?, expectedUpdatedAt? }
 *        | 'meeting_cancel' { id } | 'meeting_summary' { id, templateKey? }
 *        | 'supervision_request' { caseId, supervisorId, items?, question, idempotencyKey? } | 'supervision_answer' { id, advice, close? } | 'supervision_withdraw' { id }
 * Identifiers ride in the query or the body; no name, text or wording ever rides in an address.
 */
async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const ctx = requireProStructureContext(req, res);
  if (!ctx) return undefined;
  const send = (out) => {
    const { ok, status, code, message, ...rest } = out;
    if (ok === false) return res.status(status || 400).json({ error: code, message, ...rest });
    return res.status(status || 200).json(rest);
  };
  const q = req.query || {};
  try {
    if (req.method === 'GET') {
      switch (String(q.view || '')) {
        case 'overview': return send(await overview(ctx));
        case 'candidates': return send(await candidates(ctx, { caseId: q.caseId, orgUnitId: q.orgUnitId }));
        case 'items': return send(await selectableItems(q.caseId, ctx));
        case 'meeting': return send(await getMeeting(ctx, q.id));
        case 'supervision': return send(await getSupervision(ctx, q.id));
        default: return res.status(400).json({ error: 'INVALID_VIEW' });
      }
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const b = req.body || {};
    switch (b.action) {
      case 'meeting_create': return send(await createMeeting(ctx, b));
      case 'meeting_prepare': return send(await preparePack(ctx, b.id, b));
      case 'meeting_close': return send(await closeMeeting(ctx, b.id, b));
      case 'meeting_cancel': return send(await cancelMeeting(ctx, b.id));
      case 'meeting_summary': return send(await startSummary(ctx, b.id, b));
      case 'supervision_request': return send(await requestSupervision(ctx, b));
      case 'supervision_answer': return send(await answerSupervision(ctx, b.id, b));
      case 'supervision_withdraw': return send(await answerSupervision(ctx, b.id, { withdraw: true }));
      default: return res.status(400).json({ error: 'INVALID_ACTION' });
    }
  } catch (error) {
    // M13: a database / provider failure is said as such (503), never a fake success; no text of the request is logged
    logger.error({ err: { name: error?.name, code: error?.code } }, '[pro/case-review] failed');
    return res.status(503).json({ error: 'SERVICE_UNAVAILABLE', message: 'Le service ne répond pas pour le moment : rien n’a été enregistré.' });
  }
}

// case work: refused before authentication and any database access while pro.case_management is closed
export default withCapability('pro.case_management', withProRdvHandler('pro.case-review', handler));
