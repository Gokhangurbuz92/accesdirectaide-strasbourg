import { checkRateLimit, getRateLimitStatus } from '../../_utils/rateLimit.js';
import { getClientIp } from '../../_utils/user-auth.js';
import { objectToRecovery } from '../../_services/privacy-console.js';

/**
 * B11-A — the account holder's « Ce n'est pas moi » (objection to an assisted recovery of their account), POST { token }.
 * The link e-mailed to the CURRENT address opens the page /auth/recovery-object, which posts here only when the person confirms (a mail scanner that
 * fetches the link does not object). A valid, unused, unexpired token rejects the open case; a reused, expired or unknown token is refused. The answer
 * never says whether a case existed or anything about it. Rate-limited per IP like the other public token endpoints.
 * @param {import('../../_utils/http-types').ApiRequest} req
 * @param {import('../../_utils/http-types').ApiResponse} res
 */
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
  const token = String(req.body?.token || '').trim();
  if (!token) return res.status(400).json({ error: 'INVALID_OR_EXPIRED', message: 'Ce lien n’est plus valable.' });
  const limit = await checkRateLimit('RECOVERY_OBJECT', `ip:${getClientIp(req)}`);
  if (!limit.allowed) return res.status(getRateLimitStatus(/** @type {{ status?: number }} */ (limit))).json(limit.error || { error: 'Too many attempts' });
  try {
    const out = await objectToRecovery(token);
    if (!out.ok) return res.status(400).json({ error: 'INVALID_OR_EXPIRED', message: 'Ce lien n’est plus valable : il a déjà servi ou il a expiré. Si vous pensez que quelqu’un essaie de prendre votre compte, contactez-nous.' });
    return res.status(200).json({ ok: true });
  } catch {
    return res.status(500).json({ error: 'Internal error', message: 'Votre opposition n’a pas pu être enregistrée : réessayez dans quelques minutes, ou contactez-nous.' });
  }
}
