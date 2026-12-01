// @ts-nocheck
import { requireProStructureContext } from '../../_utils/auth.js';
import { withProRdvHandler } from '../../_utils/with-pro-rdv-handler.js';
import { withCapability } from '../../_utils/capabilities.js';
import { adminTrames, availableTrames } from '../../_services/trames.js';
import { aiDecide, aiSuggest, amend, createDocument, deleteDraft, exportVersion, finalise, getVersion, listDocuments, refreshPrefill, reviewDecision, saveDraft, submitForReview, withdrawDocument } from '../../_services/case-documents.js';
import { acknowledge, decline, evidenceOf, openRequest, recordPaper, remind, requestAcknowledgement, shareWithPerson, verifyPaper, withdrawShare } from '../../_services/case-acknowledgements.js';

/**
 * R11 phase C — « Rapports & documents » of ADA Pro: individual accompaniment documents (api/_services/case-documents.js), their sharing with the person
 * and the native acknowledgement (api/_services/case-acknowledgements.js), and the structure's trames (api/_services/trames.js). Separate from the
 * aggregate activity reports (/api/pro/reports).
 *   GET ?view=list[&caseId=&type=&status=&mine=1&page=] | ?view=version&id= | ?view=trames | ?view=evidence&id= | ?view=export&id=&format=html|csv|json
 *   POST { action: 'create', caseId, templateKey, language?, audience?, episodeId?, from?, to?, idempotencyKey? }
 *        | 'save_draft' | 'refresh_prefill' | 'submit_review' | 'review' | 'finalise' | 'amend' | 'withdraw' | 'delete_draft'
 *        | 'share' | 'withdraw_share' | 'request_ack' | 'cancel_requests' | 'remind' | 'paper' | 'paper_verify'
 *        | 'ack_open' | 'ack_give' | 'ack_decline' (the professional as a signer) | 'ai_suggest' | 'ai_decide' | 'trames_admin'
 * Identifiers travel in the query or the body; no name, note or document text ever rides in an address.
 */
async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const base = requireProStructureContext(req, res);
  if (!base) return undefined;
  const ctx = { ...base, mfa: req.user?.mfa === true };
  const bodyOf = (out) => { const b = { ...out }; delete b.ok; delete b.status; return b; };
  const send = (out) => (out.ok === false ? res.status(out.status || 400).json({ error: out.code, message: out.message, ...(out.errors ? { errors: out.errors } : {}), ...(out.stale ? { stale: out.stale } : {}) }) : res.status(out.status || 200).json(bodyOf(out)));
  const q = req.query || {};
  try {
    if (req.method === 'GET') {
      switch (String(q.view || '')) {
        case 'list': return send(await listDocuments(ctx, { caseId: q.caseId, type: q.type, status: q.status, mine: q.mine, page: q.page }));
        case 'version': return send(await getVersion(q.id, ctx));
        case 'trames': return send({ ok: true, status: 200, ...(await availableTrames(ctx.structureId)), admin: ['structure_admin', 'STRUCTURE_ADMIN'].includes(String(ctx.role)) });
        case 'evidence': return send(await evidenceOf(q.id, ctx));
        case 'export': return send(await exportVersion(q.id, q.format, ctx));
        default: return res.status(400).json({ error: 'INVALID_VIEW' });
      }
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const b = req.body || {};
    const who = { kind: 'PROFESSIONAL', ctx, mfa: ctx.mfa };
    switch (b.action) {
      case 'create': return send(await createDocument(b.caseId, b, ctx));
      case 'save_draft': return send(await saveDraft(b.versionId, b, ctx));
      case 'refresh_prefill': return send(await refreshPrefill(b.versionId, b, ctx));
      case 'submit_review': return send(await submitForReview(b.versionId, ctx));
      case 'review': return send(await reviewDecision(b.versionId, b, ctx));
      case 'finalise': return send(await finalise(b.versionId, b, ctx));
      case 'amend': return send(await amend(b.versionId, b, ctx));
      case 'withdraw': return send(await withdrawDocument(b.versionId, b, ctx));
      case 'delete_draft': return send(await deleteDraft(b.versionId, ctx));
      case 'share': return send(await shareWithPerson(b.versionId, b, ctx));
      case 'withdraw_share': return send(await withdrawShare(b.versionId, { ...b, scope: 'share' }, ctx));
      case 'cancel_requests': return send(await withdrawShare(b.versionId, { ...b, scope: 'requests' }, ctx));
      case 'request_ack': return send(await requestAcknowledgement(b.versionId, b, ctx));
      case 'remind': return send(await remind(b.versionId, ctx));
      case 'paper': return send(await recordPaper(b.versionId, b, ctx));
      case 'paper_verify': return send(await verifyPaper(b.versionId, b, ctx));
      case 'ack_open': return send(await openRequest(who, b.requestId));
      case 'ack_give': return send(await acknowledge(who, b.requestId, b));
      case 'ack_decline': return send(await decline(who, b.requestId, b));
      case 'ai_suggest': return send(await aiSuggest(b.versionId, b, ctx));
      case 'ai_decide': return send(await aiDecide(b.versionId, b, ctx));
      case 'trames_admin': return send(await adminTrames(ctx, b));
      default: return res.status(400).json({ error: 'INVALID_ACTION' });
    }
  } catch (error) {
    if (error && error.code === 'PROTECTED_STORE_REFUSED') return res.status(503).json({ error: 'PROTECTED_STORE_REFUSED', message: 'Le stockage protégé des documents n’est pas disponible sur ce service : aucun document n’a été lu ni enregistré.' });
    throw error;
  }
}

// outside the AIPD, HDS for an ESSMS — refused before authentication and any database access while pro.case_management is closed
export default withCapability('pro.case_management', withProRdvHandler('pro.case-documents', handler));
