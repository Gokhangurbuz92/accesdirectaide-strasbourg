/**
 * R12.2 D4-§19-02 on REAL PostgreSQL — citizen sessions: « end my other sessions » refuses every earlier session of the account and keeps this browser
 * signed in (the new cookie); an MFA administrator's containment ends every session of the account, journaled by account id (never the address).
 * Synthetic data only; skipped without DATABASE_URL.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now();
const CIT = { id: `r122s-cit-${TS}`, email: `r122s-cit-${TS}@example.test` };
const mk = () => ({ statusCode: 200, body: null, headers: {}, status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; }, setHeader(k, v) { this.headers[k] = v; } });
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

describe.skipIf(!hasDatabase)('R12.2 citizen sessions (real DB)', () => {
  let db, userAuth, citizenAuth, handler, svc;
  const cookieOf = () => userAuth.buildUserSessionCookie(userAuth.signUserSessionToken({ userId: CIT.id, email: CIT.email })).split(';')[0];
  const as = (cookie, method = 'GET', body) => ({ method, url: '/api/auth/sessions', query: {}, headers: { host: 'localhost', cookie }, body });
  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    userAuth = await import('../../api/_utils/user-auth.js'); citizenAuth = await import('../../api/_utils/citizen-auth.js');
    handler = (await import('../../api/_handlers/auth/sessions.js')).default; svc = await import('../../api/_services/citizen-sessions.js');
    await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "lastSeenAt", "updatedAt") VALUES (${CIT.id}, ${CIT.email}, 'x', NOW(), NOW(), NOW())`);
  });
  afterAll(async () => {
    await db.execute(sql`DELETE FROM "AuditLog" WHERE entity_id = ${CIT.id}`).catch(() => {});
    await db.execute(sql`DELETE FROM "CitizenUser" WHERE id = ${CIT.id}`).catch(() => {});
  });

  it('end my other sessions: the other device is signed out, this one keeps a working session', async () => {
    const phone = cookieOf(); await sleep(5); const laptop = cookieOf();
    let r = mk(); await handler(as(laptop), r);
    expect(r.statusCode).toBe(200); expect(r.body).toMatchObject({ deviceListAvailable: false, sessionsEndedAt: null }); expect(r.body.lastSignInAt).toBeTruthy();
    r = mk(); await handler(as(laptop, 'POST', { action: 'end_others' }), r);
    expect(r.statusCode).toBe(200);
    const renewed = String(r.headers['Set-Cookie']).split(';')[0];
    expect(await citizenAuth.resolveCitizen(as(phone))).toBeNull();
    expect(await citizenAuth.resolveCitizen(as(laptop))).toBeNull();   // the old cookie of this browser is replaced…
    expect(await citizenAuth.resolveCitizen(as(renewed))).toMatchObject({ id: CIT.id });   // …by the renewed one
    r = mk(); await handler(as(renewed), r); expect(r.body.sessionsEndedAt).toBeTruthy();
  });

  it('administrator containment: every session ends, journaled by account id', async () => {
    const c = cookieOf();
    await sleep(5);
    const out = await svc.revokeCitizenSessions({ authType: 'admin_jwt', mfa_verified: true, email: 'admin@example.test' }, { email: CIT.email.toUpperCase(), reason: 'cookie volé signalé (test)' }, { db });
    expect(out.ok).toBe(true);
    expect(await citizenAuth.resolveCitizen(as(c))).toBeNull();
    const [row] = (await db.execute(sql`SELECT action, actor, details FROM "AuditLog" WHERE entity_id = ${CIT.id} AND action = 'CITIZEN_SESSIONS_REVOKED'`)).rows;
    expect(row).toMatchObject({ action: 'CITIZEN_SESSIONS_REVOKED', actor: 'admin@example.test' });
    expect(JSON.stringify(row.details)).not.toContain(CIT.email);
  });
});
