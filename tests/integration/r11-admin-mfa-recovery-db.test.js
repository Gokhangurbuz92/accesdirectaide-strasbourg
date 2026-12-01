/**
 * R11 / B11 part B (owner decision Y05: sealed emergency kit, no second administrator) on REAL PostgreSQL with migration 0067 — the administrator's MFA
 * recovery codes:
 *   issue / regenerate  MFA session AND a fresh code; 10 codes shown once, stored hashed only; a regeneration voids every earlier code; a wrong code is refused
 *   use                 a code gives a 10-minute recovery session (never MFA-verified); a code is spent once (also twice at the same moment); another
 *                       administrator's code never works; 5 wrong codes lock the account (then even a good code waits)
 *   recovery session    refused on every route but mfa-setup / mfa-verify; expired → refused; a password-only session cannot replace an active secret
 *   re-enrolment        new secret → its first code → every session ends, new codes replace the old set, audit trail without any code
 * Synthetic data only; skipped without DATABASE_URL.
 */
import { vi, afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';

vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1'), getRateLimitStatus: vi.fn().mockReturnValue(429) }));

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now();
const ADM = `rk1-adm-${TS}@example.test`, OTHER = `rk1-oth-${TS}@example.test`, BRUTE = `rk1-bru-${TS}@example.test`;
const mk = () => ({ statusCode: 200, body: null, headers: {}, status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; }, send(d) { this.body = d; return this; },
  end() { return this; }, setHeader(k, v) { this.headers[k] = v; }, getHeader() { return undefined; } });

describe.skipIf(!hasDatabase)('administrator MFA recovery codes (real DB, migration 0067)', () => {
  let db, auth, otp, vault, verify, setup, codesRoute, features;
  const secrets = {};
  const at = (secret, ahead = 0) => otp.generateSync({ secret, epoch: Math.floor(Date.now() / 1000) + 30 * ahead });
  const token = (email, claims = {}) => auth.signAdminSessionToken({ email, role: 'admin', mfa_verified: false, ...claims });
  const req = (url, tok, body, method = 'POST') => ({ method, url, query: {}, body, headers: { host: 'localhost', authorization: `Bearer ${tok}` } });
  const call = async (h, r) => { const res = mk(); await h(r, res); return res; };
  const row = async (email) => (await db.execute(sql`SELECT * FROM "AdminUser" WHERE email = ${email}`)).rows[0];
  const issue = async (email, ahead) => call(codesRoute, req('/api/admin/mfa-recovery-codes', token(email, { mfa_verified: true }), { code: at(secrets[email], ahead) }));

  beforeAll(async () => {
    process.env.OUTLOOK_TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');   // synthetic vault key for this suite only
    ({ db } = await import('../../src/db/index.js'));
    auth = await import('../../api/_utils/auth.js'); otp = await import('otplib'); vault = await import('../../api/_utils/vault.js');
    features = await import('../../api/_utils/schema-features.js');
    verify = (await import('../../api/_handlers/admin/mfa-verify.js')).default;
    setup = (await import('../../api/_handlers/admin/mfa-setup.js')).default;
    codesRoute = (await import('../../api/_handlers/admin/mfa-recovery-codes.js')).default;
    for (const email of [ADM, OTHER, BRUTE]) {
      secrets[email] = otp.generateSecret();
      const enc = vault.encryptToken(secrets[email]);
      await db.execute(sql`INSERT INTO "AdminUser" (id, email, password, role, "createdAt", "updatedAt", "failedLoginAttempts", "mfaEnabled", "mfaSecret", "mfaIv")
        VALUES (${'rk1-' + crypto.randomUUID()}, ${email}, 'x', 'admin', NOW(), NOW(), 0, true, ${enc.content}, ${enc.iv})`);
    }
  }, 60000);
  afterAll(async () => {
    if (!db) return;
    await db.execute(sql`DELETE FROM "AuditLog" WHERE actor IN (${ADM}, ${OTHER}, ${BRUTE})`).catch(() => {});
    await db.execute(sql`DELETE FROM "AdminUser" WHERE email IN (${ADM}, ${OTHER}, ${BRUTE})`).catch(() => {});
  });

  it('the database has 0067 (this suite needs it)', async () => {
    features.forgetSupportTicketSchema(db);
    expect(await features.supportTicketSchemaInstalled(db)).toBe(true);
  });

  it('issue: an MFA session with a fresh code gets 10 codes once, stored hashed; a regeneration voids the earlier set; a wrong or reused code is refused', async () => {
    const r1 = await issue(ADM, 0);
    expect(r1.statusCode, JSON.stringify(r1.body)).toBe(200);
    expect(r1.body.codes).toHaveLength(10); expect(new Set(r1.body.codes).size).toBe(10);
    for (const c of r1.body.codes) expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/);
    const stored = (await row(ADM)).mfaRecoveryCodes;
    expect(stored).toHaveLength(10);
    for (const h of stored) { expect(h).toMatch(/^r1\$[0-9a-f]{64}$/); for (const c of r1.body.codes) expect(h).not.toContain(c.replace(/-/g, '')); }
    expect((await issue(ADM, 0)).statusCode, 'the same 6-digit code twice').toBe(403);
    const status = await call(codesRoute, req('/api/admin/mfa-recovery-codes', token(ADM, { mfa_verified: true }), undefined, 'GET'));
    expect(status.body).toMatchObject({ issued: true, remaining: 10 }); expect(JSON.stringify(status.body)).not.toMatch(/r1\$/);
    // a password-only session cannot issue codes
    expect((await call(codesRoute, req('/api/admin/mfa-recovery-codes', token(ADM), { code: at(secrets[ADM], 1) }))).statusCode).toBe(403);
    const r2 = await issue(ADM, 1);
    expect(r2.statusCode).toBe(200); expect(r2.body.regenerated).toBe(true);
    const old = await call(verify, req('/api/admin/mfa-verify', token(ADM), { recoveryCode: r1.body.codes[0] }));
    expect(old.statusCode, 'a code of the replaced set').toBe(403);
    secrets.admCodes = r2.body.codes;
    await db.execute(sql`UPDATE "AdminUser" SET "failedLoginAttempts" = 0 WHERE email = ${ADM}`);
  });

  it('use: a code gives a recovery session (not MFA-verified); spent once, also under concurrent use; another administrator’s code never works', async () => {
    const [c0, c1] = secrets.admCodes;
    const ok = await call(verify, req('/api/admin/mfa-verify', token(ADM), { recoveryCode: c0.toLowerCase().replace(/-/g, ' ') }));   // typed loosely
    expect(ok.statusCode, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body).toMatchObject({ mfa_verified: false, mfa_recovery: true, step: 'REENROL_REQUIRED', recoveryCodesRemaining: 9 });
    const claims = auth.verifyAdminSessionToken(ok.body.token);
    expect(claims.mfa_verified).toBe(false); expect(claims.mfa_recovery_until * 1000).toBeGreaterThan(Date.now()); expect(claims.mfa_recovery_until * 1000).toBeLessThanOrEqual(Date.now() + 600000);
    expect((await call(verify, req('/api/admin/mfa-verify', token(ADM), { recoveryCode: c0 }))).statusCode, 'reuse').toBe(403);
    const [a, b] = await Promise.all([call(verify, req('/api/admin/mfa-verify', token(ADM), { recoveryCode: c1 })), call(verify, req('/api/admin/mfa-verify', token(ADM), { recoveryCode: c1 }))]);
    expect([a.statusCode, b.statusCode].sort(), 'exactly one of two simultaneous uses').toEqual([200, 403]);
    expect((await call(verify, req('/api/admin/mfa-verify', token(OTHER), { recoveryCode: secrets.admCodes[2] }))).statusCode, 'another administrator’s code').toBe(403);
    expect((await row(ADM)).mfaRecoveryCodes).toHaveLength(8);
    secrets.recoveryToken = ok.body.token;
    await db.execute(sql`UPDATE "AdminUser" SET "failedLoginAttempts" = 0 WHERE email IN (${ADM}, ${OTHER})`);
  });

  it('brute force: 5 wrong codes lock the account for 15 minutes; then even a good code waits; audited without any code', async () => {
    await db.execute(sql`UPDATE "AdminUser" SET "mfaLastTimeStep" = NULL WHERE email = ${BRUTE}`);
    const good = (await issue(BRUTE, 0)).body.codes;
    for (let i = 0; i < 5; i += 1) expect((await call(verify, req('/api/admin/mfa-verify', token(BRUTE), { recoveryCode: `AAAA-BBBB-CCCC-${String(1000 + i).slice(-4)}` }))).statusCode).toBe(403);
    expect((await row(BRUTE)).lockoutUntil).not.toBeNull();
    expect((await call(verify, req('/api/admin/mfa-verify', token(BRUTE), { recoveryCode: good[0] }))).statusCode).toBe(423);
    expect((await row(BRUTE)).mfaRecoveryCodes, 'nothing spent while locked').toHaveLength(10);
    const audit = (await db.execute(sql`SELECT action, details::text AS d FROM "AuditLog" WHERE actor = ${BRUTE}`)).rows;
    expect(audit.filter((x) => x.action === 'ADMIN_MFA_RECOVERY_FAILED')).toHaveLength(4);
    expect(audit.filter((x) => x.action === 'ADMIN_LOGIN_LOCKED')).toHaveLength(1);
    for (const x of audit) for (const c of good) expect(x.d).not.toContain(c);
  });

  it('the recovery session is refused on every other route, refused once expired, and a password-only session cannot replace an active secret', async () => {
    const rec = secrets.recoveryToken;
    expect(await auth.resolveAuthContext(req('/api/admin/support', rec, undefined, 'GET'))).toBeNull();
    expect(await auth.resolveAuthContext(req('/api/admin/mfa-recovery-codes', rec, undefined, 'GET'))).toBeNull();
    expect(await auth.resolveAuthContext(req('/api/auth/me', rec, undefined, 'GET'))).toBeNull();
    expect(await auth.resolveAuthContext(req('/api/admin/mfa-setup', rec))).toMatchObject({ authType: 'admin_jwt', mfa_verified: false });
    const expired = token(ADM, { mfa_recovery_until: Math.floor(Date.now() / 1000) - 1 });
    expect(await auth.resolveAuthContext(req('/api/admin/mfa-setup', expired))).toBeNull();
    // a recovery claim never rides on an MFA-verified session
    expect(auth.verifyAdminSessionToken(token(ADM, { mfa_verified: true, mfa_recovery_until: Math.floor(Date.now() / 1000) + 600 })).mfa_recovery_until).toBe(0);
    const plain = await call(setup, req('/api/admin/mfa-setup', token(ADM)));
    expect(plain.statusCode, 'password-only session').toBe(409);
  });

  it('re-enrolment: new secret, its first code → every session ends, MFA stays enabled throughout, new codes replace the old set, audit trail', async () => {
    const rec = secrets.recoveryToken;
    const before = await row(ADM);
    const s = await call(setup, req('/api/admin/mfa-setup', rec));
    expect(s.statusCode, JSON.stringify(s.body)).toBe(200);
    const mid = await row(ADM);
    expect(mid.mfaEnabled).toBe(true); expect(mid.mfaSecret).not.toBe(before.mfaSecret);
    const secret2 = new URL(s.body.otpauth).searchParams.get('secret');
    expect((await call(verify, req('/api/admin/mfa-verify', rec, { code: at(secrets[ADM]) }))).statusCode, 'the lost device’s secret is gone').toBe(403);
    await db.execute(sql`UPDATE "AdminUser" SET "failedLoginAttempts" = 0 WHERE email = ${ADM}`);
    const done = await call(verify, req('/api/admin/mfa-verify', rec, { code: at(secret2) }));
    expect(done.statusCode, JSON.stringify(done.body)).toBe(200);
    expect(done.body.mfa_verified).toBe(true); expect(done.body.recoveryCodes).toHaveLength(10);
    const after = await row(ADM);
    expect(after.mfaEnabled).toBe(true); expect(after.sessionsValidAfter).not.toBeNull(); expect(after.mfaRecoveryCodes).toHaveLength(10);
    // every earlier session ends; the new one is valid
    expect(await auth.resolveAuthContext(req('/api/admin/mfa-setup', rec))).toBeNull();
    expect(await auth.resolveAuthContext(req('/api/admin/support', done.body.token, undefined, 'GET'))).toMatchObject({ mfa_verified: true });
    // the codes left from the earlier set no longer work; a new one does
    expect((await call(verify, req('/api/admin/mfa-verify', token(ADM), { recoveryCode: secrets.admCodes[3] }))).statusCode).toBe(403);
    expect((await call(verify, req('/api/admin/mfa-verify', token(ADM), { recoveryCode: done.body.recoveryCodes[0] }))).statusCode).toBe(200);
    const audit = (await db.execute(sql`SELECT action, details::text AS d FROM "AuditLog" WHERE actor = ${ADM} ORDER BY timestamp`)).rows;
    const acts = audit.map((x) => x.action);
    for (const a of ['ADMIN_MFA_RECOVERY_CODES_ISSUED', 'ADMIN_MFA_RECOVERY_CODE_USED', 'ADMIN_MFA_RECOVERY_SETUP', 'ADMIN_MFA_REENROLLED']) expect(acts, a).toContain(a);
    for (const x of audit) for (const c of [...secrets.admCodes, ...done.body.recoveryCodes]) { expect(x.d).not.toContain(c); expect(x.d).not.toContain(c.replace(/-/g, '')); }
  });
});
