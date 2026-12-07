// @ts-nocheck
import logger from '../../_utils/logger.js';
import { resolveCitizen } from '../../_utils/citizen-auth.js';
import { buildUserSessionCookie, getUserSessionTokenFromRequest, verifyUserSessionToken } from '../../_utils/user-auth.js';
import { endOtherSessions, sessionSummary } from '../../_services/citizen-sessions.js';

/**
 * R12.2 D4-§19-02 — the citizen's own sessions (Mon Espace › Paramètres › Sécurité). Capability citizen.account (router gate, family « auth »); refused in an
 * assisted session (assist gate: not an always-served route).
 *   GET                              -> { deviceListAvailable: false, lastSignInAt, sessionsEndedAt, currentSessionStartedAt } (sessions are not stored per device)
 *   POST { action: 'end_others' }    -> every other session ends; this browser receives a fresh session cookie
 */
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ error: 'Method not allowed' });
  try {
    const citizen = await resolveCitizen(req);
    if (!citizen) return res.status(401).json({ error: 'Unauthorized' });
    if (req.method === 'GET') {
      const out = await sessionSummary(citizen, verifyUserSessionToken(getUserSessionTokenFromRequest(req)));
      if (!out.ok) return res.status(out.status).json({ error: out.code, message: out.message });
      const { ok, status, ...body } = out; void status;
      return res.status(200).json({ ok, ...body });
    }
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    if (b.action !== 'end_others') return res.status(400).json({ error: 'unknown_action', message: 'Action inconnue.' });
    const out = await endOtherSessions(citizen);
    if (!out.ok) return res.status(out.status).json({ error: out.code, message: out.message });
    res.setHeader('Set-Cookie', buildUserSessionCookie(out.token));
    return res.status(200).json({ ok: true, sessionsEndedAt: out.sessionsEndedAt });
  } catch (error) {
    logger.error({ err: { name: error?.name } }, '[CitizenSessions] failed');
    return res.status(500).json({ error: 'SESSIONS_FAILED', message: 'Action impossible pour le moment. Réessayez.' });
  }
}
