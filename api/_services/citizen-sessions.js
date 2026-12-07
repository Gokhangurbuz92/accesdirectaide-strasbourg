// @ts-nocheck
/**
 * R12.2 D4-§19-02 (containment tooling) — citizen sessions. A citizen session is a signed cookie (api/_utils/user-auth.js), not a stored record: there is no
 * per-device list to show. What the server really knows is said instead — the last sign-in (CitizenUser.lastSeenAt), the last time every session was ended
 * (CitizenUser.sessionsValidAfter) and when THIS session started (its iat_ms) — and the existing revocation marker does the work (no new table):
 *   - the person ends every OTHER session: sessionsValidAfter = now, then a fresh session is issued to this browser (signed after the marker, so it stays valid);
 *   - an MFA administrator ends every session of a citizen account (containment: a stolen cookie, a compromised account), with a written reason, audited
 *     (AuditLog CITIZEN_SESSIONS_REVOKED: who, which account id, why — never the e-mail address in the journal details).
 */
import { eq, sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { AuditLog, CitizenUser } from '../../src/db/schema.js';
import { normalizeEmail, signUserSessionToken } from '../_utils/user-auth.js';

const bad = (status, code, message) => ({ ok: false, status, code, message });
const iso = (d) => (d ? new Date(d).toISOString() : null);

/** what the server knows about the sessions of an account @param {{ id: string }} citizen @param {{ iatMs?: number, iat?: number } | null} claims */
export async function sessionSummary(citizen, claims, { db = defaultDb } = {}) {
  const [row] = await db.select({ lastSeenAt: CitizenUser.lastSeenAt, sessionsValidAfter: CitizenUser.sessionsValidAfter }).from(CitizenUser).where(eq(CitizenUser.id, String(citizen.id))).limit(1);
  if (!row) return bad(401, 'Unauthorized', 'Session requise.');
  const started = typeof claims?.iatMs === 'number' ? claims.iatMs : typeof claims?.iat === 'number' ? claims.iat * 1000 : null;
  return { ok: true, status: 200, deviceListAvailable: false, lastSignInAt: iso(row.lastSeenAt), sessionsEndedAt: iso(row.sessionsValidAfter), currentSessionStartedAt: started ? new Date(started).toISOString() : null };
}

/**
 * The person ends every other session of their account; this browser gets a new session token (to set as its cookie). Refused in an assisted session
 * (the router gate already refuses it; defence in depth).
 * @param {{ id: string, email: string, assist?: unknown }} citizen
 */
export async function endOtherSessions(citizen, { db = defaultDb } = {}) {
  if (!citizen?.id) return bad(401, 'Unauthorized', 'Session requise.');
  if (citizen.assist) return bad(403, 'ASSIST_NOT_ALLOWED', 'En mode accompagnant, cette action n’est pas possible.');
  const at = new Date();
  await db.update(CitizenUser).set({ sessionsValidAfter: at }).where(eq(CitizenUser.id, String(citizen.id)));
  // the new token is signed after the marker was taken (iat_ms >= at): citizenSessionRevoked keeps it valid, every earlier token is refused
  const token = signUserSessionToken({ userId: citizen.id, email: citizen.email });
  return { ok: true, status: 200, token, sessionsEndedAt: at.toISOString() };
}

/** the audit action of an administrator's containment */
export const CITIZEN_CONTAINMENT_ACTION = 'CITIZEN_SESSIONS_REVOKED';

/**
 * Containment: an MFA administrator ends every session of a citizen account (the person signs in again; the password is unchanged — a reset is the
 * person's own step). A written reason (10+ characters) is required; the action is audited with the account id, never the address.
 * @param {{ authType?: string, mfa_verified?: boolean, email?: string }} auth @param {{ email?: unknown, reason?: unknown }} input
 */
export async function revokeCitizenSessions(auth, { email, reason }, { db = defaultDb } = {}) {
  if (!auth || auth.authType !== 'admin_jwt' || auth.mfa_verified !== true || !auth.email) return bad(403, 'HUMAN_MFA_SESSION_REQUIRED', 'Cette action demande une session administrateur nominative avec MFA.');
  const target = normalizeEmail(email); const why = String(reason || '').trim();
  if (!target) return bad(400, 'EMAIL_REQUIRED', 'Indiquez l’adresse du compte citoyen.');
  if (why.length < 10) return bad(400, 'REASON_REQUIRED', 'Indiquez la raison (au moins 10 caractères).');
  const rows = await db.update(CitizenUser).set({ sessionsValidAfter: new Date() }).where(sql`lower(${CitizenUser.email}) = ${target}`).returning({ id: CitizenUser.id });
  if (!rows.length) return bad(404, 'not_found', 'Aucun compte citoyen avec cette adresse.');
  const actor = String(auth.email).toLowerCase();
  await db.insert(AuditLog).values({ action: CITIZEN_CONTAINMENT_ACTION, actor, actor_id: actor, entity: 'CitizenUser', entity_id: rows[0].id, details: { target: `citizen:${rows[0].id.slice(0, 8)}`, reason: why.slice(0, 500) } });
  return { ok: true, status: 200, action: 'revoke_citizen', account: `citizen:${rows[0].id.slice(0, 8)}` };
}
