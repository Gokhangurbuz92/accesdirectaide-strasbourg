// @ts-check
/**
 * R11 / B11 part B (design B11_KURTARMA_TASARIMI_2026-11-30.md § B; owner decision Y05 of 01/12/2026: a sealed emergency kit, NO second administrator) —
 * one-time MFA recovery codes of an administrator (migration 0067: AdminUser.mfaRecoveryCodes, mfaRecoveryCodesIssuedAt).
 *
 *   issue      10 codes, shown ONCE (first enrolment, re-enrolment after a recovery, or a regeneration confirmed by a fresh TOTP code); a regeneration replaces
 *              the whole set, so every earlier code stops working. Stored HASHED only: « r1$ » + HMAC-SHA256 keyed per administrator (a code of one administrator
 *              never matches another's), over the normalised code. 16 Crockford base-32 characters = 80 bits per code: an offline guess from a stolen hash is
 *              out of reach without a server secret (none is needed, so a rotation of the session secret never voids the sealed kit).
 *   spend      atomic compare-and-set (array_remove … WHERE hash = ANY): a code is accepted once, even under concurrent use. Wrong codes count on the
 *              administrator's failure counter (shared with the password and the TOTP code: 5 → 15 min lock) and the route is rate-limited per address.
 *   recovery   a spent code gives a 10-minute « mfa_recovery » session that can only re-enrol (api/_utils/auth.js refuses it on every other route; it is
 *              never mfa_verified). Re-enrolment = a new TOTP secret (mfa-setup), its first code (mfa-verify), then every session ends, new codes are issued
 *              and the audit trail records each step. No web route resets or disables MFA; the single-administrator rule (0058) is untouched: no account,
 *              role or administrator is created here.
 * Never logged or audited: a code, a hash, a secret.
 */
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';

export const RECOVERY_CODE_COUNT = 10;
export const RECOVERY_SESSION_SECONDS = 10 * 60;
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';   // Crockford base 32 (no I, L, O, U)
const CODE_RE = /^[0-9A-HJKMNP-TV-Z]{16}$/;
const HASH_PREFIX = 'r1$';

/** a code as the person may type it (spaces, dashes, lower case, O for 0, I / L for 1) → its canonical form, or '' when it cannot be one @param {unknown} input */
export function normaliseRecoveryCode(input) {
  const s = String(input ?? '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return CODE_RE.test(s) ? s : '';
}

/** @param {string} adminId @param {string} canonical */
export function hashRecoveryCode(adminId, canonical) {
  return HASH_PREFIX + crypto.createHmac('sha256', `ada.admin-mfa-recovery.v1|${adminId}`).update(canonical).digest('hex');
}

/** one fresh code, grouped by four for paper (« ABCD-EFGH-JKMN-PQRS ») */
function newCode() {
  const bytes = crypto.randomBytes(16);
  let out = '';
  for (let i = 0; i < 16; i += 1) out += ALPHABET[bytes[i] & 31];   // 256 is a multiple of 32: no modulo bias
  return out.replace(/(.{4})(?=.)/g, '$1-');
}

/**
 * Replace the administrator's whole set with RECOVERY_CODE_COUNT new codes; returns them (the only time they exist in clear).
 * @param {any} db @param {string} adminId @param {Date} [now] @returns {Promise<{ codes: string[], issuedAt: Date }>}
 */
export async function issueRecoveryCodes(db, adminId, now = new Date()) {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, newCode);
  const hashes = codes.map((c) => hashRecoveryCode(adminId, normaliseRecoveryCode(c)));
  const rows = (await db.execute(sql`UPDATE "AdminUser" SET "mfaRecoveryCodes" = ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(hashes)}::jsonb)), "mfaRecoveryCodesIssuedAt" = ${now}, "updatedAt" = NOW()
    WHERE id = ${adminId} RETURNING id`)).rows;
  if (rows.length !== 1) throw Object.assign(new Error('ADMIN_NOT_FOUND'), { code: 'ADMIN_NOT_FOUND' });
  return { codes, issuedAt: now };
}

/**
 * Spend one code of THIS administrator, atomically. false = not a code of this administrator, already spent, or malformed.
 * @param {any} db @param {string} adminId @param {unknown} input @returns {Promise<{ ok: boolean, remaining: number }>}
 */
export async function spendRecoveryCode(db, adminId, input) {
  const canonical = normaliseRecoveryCode(input);
  if (!canonical) return { ok: false, remaining: -1 };
  const h = hashRecoveryCode(adminId, canonical);
  const rows = (await db.execute(sql`UPDATE "AdminUser" SET "mfaRecoveryCodes" = array_remove("mfaRecoveryCodes", ${h}), "updatedAt" = NOW()
    WHERE id = ${adminId} AND ${h} = ANY("mfaRecoveryCodes") RETURNING cardinality("mfaRecoveryCodes") AS n`)).rows;
  return rows.length === 1 ? { ok: true, remaining: Number(rows[0].n || 0) } : { ok: false, remaining: -1 };
}

/** what the administrator may see about their set (never a code) @param {{ mfaRecoveryCodes?: string[] | null, mfaRecoveryCodesIssuedAt?: Date | string | null }} admin */
export function recoveryCodeStatus(admin) {
  const list = Array.isArray(admin?.mfaRecoveryCodes) ? admin.mfaRecoveryCodes : null;
  return { issued: Boolean(list && admin?.mfaRecoveryCodesIssuedAt), remaining: list ? list.length : 0, issuedAt: admin?.mfaRecoveryCodesIssuedAt ? new Date(admin.mfaRecoveryCodesIssuedAt).toISOString() : null };
}

/** the routes a recovery session may call (everything else refuses it) */
export const RECOVERY_SESSION_ROUTES = Object.freeze(['/api/admin/mfa-setup', '/api/admin/mfa-verify']);

/** is this request path one a recovery session may call @param {unknown} url */
export function recoverySessionRouteAllowed(url) {
  let p = '';
  try { p = new URL(String(url || '/'), 'http://localhost').pathname.replace(/\/+$/, ''); } catch { return false; }
  return RECOVERY_SESSION_ROUTES.includes(p);
}
