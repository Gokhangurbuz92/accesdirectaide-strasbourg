// @ts-nocheck
import logger from '../../_utils/logger.js';
import { resolveAuthContext, isAdminRole, isElevated } from '../../_utils/auth.js';
import { actOnAdministrator, logoutAll, sessionOverview } from '../../_services/admin-identity.js';
import { revokeCitizenSessions } from '../../_services/citizen-sessions.js';

/**
 * PKG-11 / ADM-10 — administrator sessions.
 *   GET                                                  -> the administrators (no secret) and the recent session events (named admin session)
 *   POST { action: 'logout' }                            -> end every session of mine (this one included)
 *   POST { action: 'revoke' | 'disable' | 'enable', email, reason } -> on ANOTHER administrator: elevated superadmin only, audited
 *   POST { action: 'revoke_citizen', email, reason }    -> R12.2 containment: every session of a citizen account ends (MFA session, audited)
 */
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const auth = await resolveAuthContext(req);
  if (!auth || auth.authType !== 'admin_jwt' || !isAdminRole(auth.role)) return res.status(401).json({ error: 'Unauthorized' });
  try {
    // R40: the administrators and their session events are personal data — MFA session only (ending my own sessions stays open)
    if (req.method === 'GET') return auth.mfa_verified === true ? res.status(200).json(await sessionOverview()) : res.status(403).json({ error: 'MFA required', mfa_required: true, code: 'ADMIN_MFA_REQUIRED' });
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    const out = b.action === 'logout' ? await logoutAll(auth)
      // R12.2 D4-§19-02 (containment): end every session of a CITIZEN account — MFA administrator session, written reason, audited (CITIZEN_SESSIONS_REVOKED)
      : b.action === 'revoke_citizen' ? await revokeCitizenSessions(auth, { email: b.email, reason: b.reason })
      : await actOnAdministrator(auth, { action: b.action, email: b.email, reason: b.reason }, { elevated: isElevated(auth) && String(auth.role).toUpperCase() === 'SUPERADMIN' });
    if (!out.ok) return res.status(out.status).json({ error: out.code, message: out.message });
    return res.status(200).json(out);
  } catch (error) {
    logger.error({ err: { name: error?.name } }, '[AdminSessions] failed');
    return res.status(500).json({ error: 'ADMIN_SESSIONS_FAILED' });
  }
}
