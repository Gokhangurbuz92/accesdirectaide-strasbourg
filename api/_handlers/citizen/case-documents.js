// @ts-nocheck
import { citizenHandler } from '../../_utils/citizen-handler.js';
import { getUserSessionTokenFromRequest, verifyUserSessionToken } from '../../_utils/user-auth.js';
import { acknowledge, citizenComment, citizenDocuments, decline, downloadRequest, openRequest } from '../../_services/case-acknowledgements.js';

/**
 * R11 phase C — « Documents de mes accompagnements » (Mon Espace): the documents an organisation shared with me and the acknowledgements it asks of me
 * (api/_services/case-acknowledgements.js). In my own session only: an assisted session (« mode accompagnant ») is refused by the wrapper — nobody answers
 * in my name. Giving an acknowledgement needs a recent sign-in (re-authentication); the paper alternative stays open.
 *   GET → { items, narrative }
 *   POST { action: 'open', requestId } → the document, the exact text to confirm and a one-time challenge
 *        { action: 'download', requestId, format: 'html' | 'json' } → the file content (an explicit download; nothing is sent by e-mail)
 *        { action: 'acknowledge', requestId, nonce, contentSha256, confirm: true } → the receipt
 *        { action: 'decline', requestId, reasonCode } | { action: 'comment', requestId, kind: 'QUESTION' | 'CORRECTION', text }
 */
export default citizenHandler('case-documents', ['GET', 'POST'], async (citizen, req) => {
  if (req.method === 'GET') return citizenDocuments(citizen.id);
  const b = req.body || {};
  const who = { kind: 'CITIZEN', userId: citizen.id };
  switch (b.action) {
    case 'open': return openRequest(who, b.requestId);
    case 'download': return downloadRequest(who, b.requestId, b.format === 'json' ? 'json' : 'html');
    case 'acknowledge': {
      // the age of the sign-in of THIS session (sessions are issued at sign-in only: its issue time is the authentication time)
      const claims = verifyUserSessionToken(getUserSessionTokenFromRequest(req));
      const authAgeMs = claims && typeof claims.iatMs === 'number' ? Date.now() - claims.iatMs : claims && typeof claims.iat === 'number' ? Date.now() - claims.iat * 1000 : null;
      return acknowledge({ ...who, authAgeMs }, b.requestId, b);
    }
    case 'decline': return decline(who, b.requestId, b);
    case 'comment': return citizenComment(citizen.id, b.requestId, b);
    default: return { ok: false, status: 400, code: 'INVALID_ACTION', message: 'Action inconnue.' };
  }
});
