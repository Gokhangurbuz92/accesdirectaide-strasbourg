/**
 * R12.2 D4-§19-02 (containment tooling) — citizen sessions: the person ends every OTHER session (this browser gets a fresh session signed after the
 * revocation marker), an MFA administrator ends every session of a citizen account (written reason, audited by account id, never the address), and the
 * screen says that no device list exists (sessions are signed cookies, not records).
 */
import fs from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const S = vi.hoisted(() => ({ updates: [], inserts: [], rows: [{ id: 'cit-1234567890' }], user: { lastSeenAt: new Date('2026-12-01T10:00:00Z'), sessionsValidAfter: null }, citizen: null }));
vi.mock('../../src/db/index.js', () => ({
  db: {
    update: () => ({ set: (patch) => ({ where: (w) => { S.updates.push({ patch, w }); const p = Promise.resolve([]); p.returning = async () => S.rows; return p; } }) }),
    insert: () => ({ values: async (v) => { S.inserts.push(v); } }),
    select: () => ({ from: () => ({ where: () => ({ limit: async () => (S.user ? [S.user] : []) }) }) }),
  },
}));
vi.mock('../../api/_utils/citizen-auth.js', () => ({ resolveCitizen: async () => S.citizen }));

const { endOtherSessions, revokeCitizenSessions, sessionSummary, CITIZEN_CONTAINMENT_ACTION } = await import('../../api/_services/citizen-sessions.js');
const { citizenSessionRevoked, signUserSessionToken, verifyUserSessionToken } = await import('../../api/_utils/user-auth.js');
const handler = (await import('../../api/_handlers/auth/sessions.js')).default;
const { SESSION_EVENTS } = await import('../../api/_services/admin-identity.js');

const mk = () => ({ statusCode: 200, body: null, headers: {}, status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; }, setHeader(k, v) { this.headers[k] = v; } });
const MFA = { authType: 'admin_jwt', mfa_verified: true, email: 'Admin@Example.test', role: 'ADMIN' };
beforeEach(() => { S.updates = []; S.inserts = []; S.rows = [{ id: 'cit-1234567890' }]; S.citizen = null; S.user = { lastSeenAt: new Date('2026-12-01T10:00:00Z'), sessionsValidAfter: null }; });

describe('the person ends every other session', () => {
  it('moves the revocation marker and issues a session that survives it, while an earlier session is refused', async () => {
    const before = signUserSessionToken({ userId: 'cit-1', email: 'p@example.test' });
    await new Promise((r) => setTimeout(r, 3));
    const out = await endOtherSessions({ id: 'cit-1', email: 'p@example.test' });
    expect(out.ok).toBe(true);
    const marker = S.updates[0].patch.sessionsValidAfter;
    expect(marker).toBeInstanceOf(Date);
    const old = verifyUserSessionToken(before); const fresh = verifyUserSessionToken(out.token);
    expect(citizenSessionRevoked(old.iat, marker, old.iatMs)).toBe(true);
    expect(citizenSessionRevoked(fresh.iat, marker, fresh.iatMs)).toBe(false);
    expect(fresh.userId).toBe('cit-1'); expect(fresh.assist).toBeNull();
  });
  it('is refused in an assisted session (nothing written)', async () => {
    const out = await endOtherSessions({ id: 'cit-1', email: 'p@example.test', assist: { sid: 's' } });
    expect(out).toMatchObject({ ok: false, status: 403, code: 'ASSIST_NOT_ALLOWED' }); expect(S.updates).toEqual([]);
  });
  it('the summary says there is no device list and gives what the server knows', async () => {
    const out = await sessionSummary({ id: 'cit-1' }, { iatMs: Date.parse('2026-12-07T08:00:00Z') });
    expect(out).toMatchObject({ ok: true, deviceListAvailable: false, lastSignInAt: '2026-12-01T10:00:00.000Z', sessionsEndedAt: null, currentSessionStartedAt: '2026-12-07T08:00:00.000Z' });
  });
});

describe('GET/POST /api/auth/sessions', () => {
  it('no citizen session: 401, nothing read or written', async () => {
    for (const method of ['GET', 'POST']) { const r = mk(); await handler({ method, headers: {}, body: { action: 'end_others' } }, r); expect(r.statusCode).toBe(401); }
    expect(S.updates).toEqual([]);
  });
  it('POST end_others: 200 with a fresh session cookie; unknown action 400; other methods 405', async () => {
    S.citizen = { id: 'cit-1', email: 'p@example.test', assist: null };
    let r = mk(); await handler({ method: 'POST', headers: {}, body: { action: 'end_others' } }, r);
    expect(r.statusCode).toBe(200); expect(r.headers['Set-Cookie']).toMatch(/^ada_user_session=/); expect(r.body).not.toHaveProperty('token');
    r = mk(); await handler({ method: 'POST', headers: {}, body: { action: 'everything' } }, r); expect(r.statusCode).toBe(400);
    r = mk(); await handler({ method: 'DELETE', headers: {} }, r); expect(r.statusCode).toBe(405);
  });
  it('GET: the summary, no-store', async () => {
    S.citizen = { id: 'cit-1', email: 'p@example.test', assist: null };
    const r = mk(); await handler({ method: 'GET', headers: {} }, r);
    expect(r.statusCode).toBe(200); expect(r.headers['Cache-Control']).toBe('no-store'); expect(r.body).toMatchObject({ ok: true, deviceListAvailable: false });
  });
});

describe('administrator containment of a citizen account', () => {
  it('needs a named MFA administrator session', async () => {
    for (const auth of [null, { ...MFA, mfa_verified: false }, { ...MFA, authType: 'admin_token' }, { ...MFA, authType: 'pro_jwt' }]) {
      expect((await revokeCitizenSessions(auth, { email: 'p@example.test', reason: 'compte compromis signalé' })).status).toBe(403);
    }
    expect(S.updates).toEqual([]);
  });
  it('needs an address and a reason of 10+ characters; unknown account 404', async () => {
    expect((await revokeCitizenSessions(MFA, { email: '', reason: 'compte compromis signalé' })).code).toBe('EMAIL_REQUIRED');
    expect((await revokeCitizenSessions(MFA, { email: 'p@example.test', reason: 'court' })).code).toBe('REASON_REQUIRED');
    S.rows = [];
    expect((await revokeCitizenSessions(MFA, { email: 'nobody@example.test', reason: 'compte compromis signalé' })).status).toBe(404);
    expect(S.inserts).toEqual([]);
  });
  it('ends every session and journals who, which account id and why — never the address', async () => {
    const out = await revokeCitizenSessions(MFA, { email: ' P@Example.test ', reason: 'cookie volé signalé par la personne' });
    expect(out).toMatchObject({ ok: true, action: 'revoke_citizen', account: 'citizen:cit-1234' });
    expect(S.updates[0].patch.sessionsValidAfter).toBeInstanceOf(Date);
    expect(S.inserts).toHaveLength(1);
    const row = S.inserts[0];
    expect(row).toMatchObject({ action: CITIZEN_CONTAINMENT_ACTION, actor: 'admin@example.test', entity: 'CitizenUser', entity_id: 'cit-1234567890' });
    expect(JSON.stringify(row)).not.toMatch(/p@example/i);
    expect(SESSION_EVENTS).toContain(CITIZEN_CONTAINMENT_ACTION);
  });
  it('is wired in POST /api/admin/sessions as action « revoke_citizen »', () => {
    const src = fs.readFileSync('api/_handlers/admin/sessions.js', 'utf8');
    expect(src).toMatch(/b\.action === 'revoke_citizen' \? await revokeCitizenSessions\(auth, \{ email: b\.email, reason: b\.reason \}\)/);
  });
});

describe('screens', () => {
  it('Mon Espace says no device list exists and offers « Fermer mes autres sessions » beside « Me déconnecter partout »', () => {
    const src = fs.readFileSync('src/pages/CompteParametres.jsx', 'utf8');
    expect(src).toMatch(/data-testid="compte-logout-others"/); expect(src).toMatch(/data-testid="compte-logout-everywhere"/);
    expect(src).toMatch(/ne garde pas la liste de vos appareils/);
    expect(fs.readFileSync('src/lib/citizenApi.js', 'utf8')).toMatch(/endOtherSessions: \(\) => call\('\/api\/auth\/sessions', \{ method: 'POST', body: \{ action: 'end_others' \} \}\)/);
  });
  it('the administrator screen offers the containment with a reason', () => {
    const src = fs.readFileSync('src/pages/admin/AdminParametres.jsx', 'utf8');
    expect(src).toMatch(/action: 'revoke_citizen'/); expect(src).toMatch(/data-testid="admin-citizen-containment"/);
  });
});
