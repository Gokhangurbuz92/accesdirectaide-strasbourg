// @ts-nocheck
import { verify as verifyTotp } from 'otplib';
import { eq, sql } from 'drizzle-orm';
import { db } from '../../../src/db/index.js';
import { AdminUser, AuditLog } from '../../../src/db/schema.js';
import { decryptToken } from '../../_utils/vault.js';
import { claimAdminStep } from '../../_utils/totp-guard.js';
import logger from '../../_utils/logger.js';
import { requireAdminMfa } from '../../_utils/auth.js';
import { checkRateLimit, getClientIp, getRateLimitStatus } from '../../_utils/rateLimit.js';
import { issueRecoveryCodes, recoveryCodeStatus } from '../../_services/admin-mfa-recovery.js';

const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;
const audit = (action, email, details = {}) => db.insert(AuditLog).values({ action, actor: email, actor_id: email, entity: 'AdminSession', details }).catch(() => {});

/**
 * R11 / B11 part B — the administrator's MFA recovery codes (sealed emergency kit, owner decision Y05).
 *   GET   (MFA session) → { issued, remaining, issuedAt } — never a code.
 *   POST  { code } (MFA session AND a fresh 6-digit code, accepted once like every code) → a NEW set of 10 codes, shown once; every earlier code stops
 *         working. A wrong code counts on the administrator's failure counter (5 → 15 min lock). Audited (count only).
 * Nothing here resets, disables or bypasses MFA.
 */
async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const email = req.auth?.email;
  if (!email) return res.status(401).json({ error: 'Admin identity not found' });
  try {
    const admin = await db.query.AdminUser.findFirst({ where: eq(AdminUser.email, email) });
    if (!admin || !admin.mfaEnabled || !admin.mfaSecret || !admin.mfaIv) return res.status(404).json({ error: 'MFA_NOT_CONFIGURED' });
    if (req.method === 'GET') return res.status(200).json(recoveryCodeStatus(admin));
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const rl = await checkRateLimit('ADMIN_MFA_RECOVERY', `admin-recovery-issue:${getClientIp(req)}`);
    if (!rl.allowed) return res.status(getRateLimitStatus(rl)).json(rl.error || { error: 'Too many attempts' });
    const code = String(req.body?.code || '');
    if (!/^\d{6}$/.test(code)) return res.status(400).json({ error: 'Invalid code format. Expected 6 digits.' });
    if (admin.lockoutUntil && new Date(admin.lockoutUntil).getTime() > Date.now()) return res.status(423).json({ error: 'ACCOUNT_LOCKED', message: 'Trop de codes erronés : réessayez dans 15 minutes.' });
    const result = await verifyTotp({ token: code, secret: decryptToken(admin.mfaSecret, admin.mfaIv), epochTolerance: 30, ...(Number.isInteger(admin.mfaLastTimeStep) ? { afterTimeStep: admin.mfaLastTimeStep } : {}) });
    const accepted = Boolean(result && result.valid) && await claimAdminStep(db, admin.id, result.timeStep);
    if (!accepted) {
      const [after] = await db.update(AdminUser).set({ failedLoginAttempts: sql`COALESCE(${AdminUser.failedLoginAttempts}, 0) + 1` }).where(eq(AdminUser.id, admin.id)).returning({ n: AdminUser.failedLoginAttempts });
      const locked = (after?.n || 0) >= MAX_FAILURES;
      if (locked) await db.update(AdminUser).set({ lockoutUntil: new Date(Date.now() + LOCK_MS), failedLoginAttempts: 0 }).where(eq(AdminUser.id, admin.id));
      await audit(locked ? 'ADMIN_LOGIN_LOCKED' : 'ADMIN_MFA_FAILED', email, { step: 'recovery-codes' });
      return res.status(403).json({ error: 'Invalid or expired code' });
    }
    await db.update(AdminUser).set({ failedLoginAttempts: 0, lockoutUntil: null }).where(eq(AdminUser.id, admin.id));
    const regenerated = Array.isArray(admin.mfaRecoveryCodes);
    const issued = await issueRecoveryCodes(db, admin.id);
    await audit('ADMIN_MFA_RECOVERY_CODES_ISSUED', email, { count: issued.codes.length, reason: regenerated ? 'regeneration' : 'first' });
    return res.status(200).json({ codes: issued.codes, issuedAt: issued.issuedAt.toISOString(), regenerated });
  } catch (error) {
    logger.error({ err: { name: error?.name } }, '[AdminMfaRecoveryCodes] failed');
    return res.status(500).json({ error: 'RECOVERY_CODES_FAILED' });
  }
}

export default requireAdminMfa(handler);
