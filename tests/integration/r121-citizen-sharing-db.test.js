/**
 * R12.1 on REAL PostgreSQL (all migrations), through the real handlers — synthetic people and organisations only:
 *   D1-§11B-13 citizen-selected change sharing (LAB prototype): ONE organisation (her case) receives coded tasks only; another person cannot share on her
 *     case; another organisation receives nothing; a closed case refuses; an open change can be withdrawn, a handled one cannot; one open task per code.
 *   D1-§11B-18 verifiable referral receipt: issued only for HER referral and for an event that happened (delivered ≠ acknowledged ≠ accepted); the public
 *     check answers { valid, kind, day } and nothing identifying.
 * Skipped without DATABASE_URL.
 */
import { vi, afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import crypto from 'node:crypto';

vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1'), getRateLimitStatus: vi.fn().mockReturnValue(429) }));

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now().toString(36);
const S = { A: `r121-A-${TS}`, B: `r121-B-${TS}` };
const P = { a: { id: `r121-pa-${TS}`, st: S.A, role: 'PRO' }, b: { id: `r121-pb-${TS}`, st: S.B, role: 'STRUCTURE_ADMIN' } };
const C = Object.fromEntries(['person', 'other'].map((k) => [k, { id: `r121-${k}-${TS}`, email: `r121-${k}-${TS}@example.test` }]));
const CASE = { open: `r121-case-${TS}`, closed: `r121-closed-${TS}` };
const REF = `r121-ref-${TS}`;
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');
const mk = () => ({ statusCode: 200, body: null, headers: {}, status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; }, send(d) { this.body = d; return this; }, setHeader(k, v) { this.headers[k] = v; }, end() { return this; } });

describe.skipIf(!hasDatabase)('R12.1 — citizen-selected change sharing and verifiable referral receipts (real DB, two organisations)', () => {
  let db, userAuth, H;
  const cit = async (h, who, { method = 'GET', body } = {}) => { const r = mk(); const c = userAuth.buildUserSessionCookie(userAuth.signUserSessionToken({ userId: who.id, email: who.email })).split(';')[0];
    await h({ method, url: '/api/citizen/x', query: {}, body, headers: { host: 'localhost', cookie: c } }, r); return r; };
  const rowsOf = async (q) => (await db.execute(q)).rows;

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    userAuth = await import('../../api/_utils/user-auth.js');
    H = { acc: (await import('../../api/_handlers/citizen/accompaniments.js')).default, sr: (await import('../../api/_handlers/citizen/social-referrals.js')).default,
      verify: (await import('../../api/_handlers/public/referral-receipt.js')).default };
    for (const id of [S.A, S.B]) {
      await db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, verification_status, "updatedAt", "createdAt")
        VALUES (${id}, ${'Org ' + id}, ${id}, 'association', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['tout_public'], ARRAY['social'], 'actif', 'VERIFIED', NOW(), NOW())`);
    }
    for (const p of Object.values(P)) await db.execute(sql`INSERT INTO "ProUser" (id, email, password_hash, role, status, "structureId", "notificationEmailEnabled", "updatedAt") VALUES (${p.id}, ${p.id + '@example.test'}, 'x', ${p.role}, 'active', ${p.st}, false, NOW())`);
    for (const c of Object.values(C)) {
      await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES (${c.id}, ${c.email}, 'x', NOW(), NOW())`);
      await db.execute(sql`INSERT INTO "ConsentLog" (id, subject_type, subject_id, purpose, decision, policy_version, policy_hash) VALUES (${'age-' + c.id}, 'CITIZEN_USER', ${c.id}, 'AGE_DECLARATION_ADULT', true, 'test', 'test')`);
    }
    for (const [k, status] of [['open', 'IN_PROGRESS'], ['closed', 'CLOSED']]) {
      const dos = `r121-dos-${k}-${TS}`;
      await db.execute(sql`INSERT INTO "SharedDiagnostic" (id, "expiresAt", situation, results, "viewCount", "rightsSecretHash", "shareTokenHash", "subjectType", "ownerCitizenId")
        VALUES (${dos}, NOW() + interval '30 days', '{}'::jsonb, '{}'::jsonb, 0, ${hash('o-' + dos)}, ${hash('s-' + dos)}, 'CITIZEN_ACCOUNT', ${C.person.id})`);
      await db.execute(sql`INSERT INTO "ProCase" (id, "sharedDiagnosticId", "structureId", status, "assigneeProUserId", "openedAt", "closedAt", "updatedAt") VALUES (${CASE[k]}, ${dos}, ${S.A}, ${status}, ${P.a.id}, NOW(), ${status === 'CLOSED' ? new Date() : null}, NOW())`);
    }
    await db.execute(sql`INSERT INTO "ProCaseEpisode" (id, "caseId", "structureId", sequence, kind, status, "openedAt", "updatedAt") VALUES (${'r121-ep-' + TS}, ${CASE.open}, ${S.A}, 1, 'ACCOMPANIMENT', 'ACTIVE', NOW(), NOW())`).catch(() => {});
    // a social referral of the person: A → B, sent (her consent) and acknowledged by B; not accepted
    await db.execute(sql`INSERT INTO "SocialReferral" (id, "fromStructureId", "toStructureId", "citizenId", status, "reasonCodes", "sentAt", "consentChannel", "citizenDecisionAt", "updatedAt")
      VALUES (${REF}, ${S.A}, ${S.B}, ${C.person.id}, 'SENT', '{HOUSING}', NOW(), 'MON_ESPACE', NOW(), NOW())`);
    for (const [i, from, to] of [[1, 'PENDING_CITIZEN', 'SENT'], [2, 'SENT', 'ACKNOWLEDGED']]) {
      await db.execute(sql`INSERT INTO "SocialReferralEvent" (id, "referralId", "actorType", "fromStatus", "toStatus") VALUES (${`r121-ev${i}-${TS}`}, ${REF}, 'SYSTEM', ${from}, ${to})`);
    }
  }, 60000);

  afterAll(async () => {
    if (!db) return;
    await db.execute(sql`DELETE FROM "SocialReferral" WHERE id = ${REF}`).catch(() => {});
    for (const st of [S.A, S.B]) {
      await db.execute(sql`DELETE FROM "ProNotification" WHERE "structureId" = ${st}`).catch(() => {});
      await db.execute(sql`DELETE FROM "ProTask" WHERE "structureId" = ${st}`);
      await db.execute(sql`DELETE FROM "ProCaseEpisode" WHERE "structureId" = ${st}`).catch(() => {});
      await db.execute(sql`DELETE FROM "ProCase" WHERE "structureId" = ${st}`);
      await db.execute(sql`DELETE FROM "ProUser" WHERE "structureId" = ${st}`);
    }
    await db.execute(sql`DELETE FROM "SharedDiagnostic" WHERE "ownerCitizenId" = ${C.person.id}`);
    await db.execute(sql`DELETE FROM "Structure" WHERE id IN (${S.A}, ${S.B})`);
    for (const c of Object.values(C)) await db.execute(sql`DELETE FROM "CitizenUser" WHERE id = ${c.id}`);
  });

  it('§11B-13: coded tasks for HER organisation only; preview confirmation required; another person / closed case refused; withdrawal', async () => {
    const g = await cit(H.acc, C.person);
    expect(g.statusCode, JSON.stringify(g.body)).toBe(200);
    expect(g.body.changeSharing).toBe(true);
    expect((await cit(H.acc, C.person, { method: 'POST', body: { action: 'share_change', caseId: CASE.open, changes: ['ADDRESS'] } })).body.error).toBe('PREVIEW_NOT_CONFIRMED');
    const s = await cit(H.acc, C.person, { method: 'POST', body: { action: 'share_change', caseId: CASE.open, changes: ['ADDRESS', 'INCOME'], confirm: true } });
    expect(s.statusCode, JSON.stringify(s.body)).toBe(201);
    expect(s.body.shared).toEqual(['ADDRESS', 'INCOME']);
    const tasks = await rowsOf(sql`SELECT "structureId", "taskTypeCode", "assigneeKind", "assigneeProUserId", "detailSealed", status FROM "ProTask" WHERE "caseId" = ${CASE.open} ORDER BY "taskTypeCode"`);
    expect(tasks).toEqual([
      { structureId: S.A, taskTypeCode: 'CITIZEN_CHANGE_ADDRESS', assigneeKind: 'PROFESSIONAL', assigneeProUserId: P.a.id, detailSealed: null, status: 'OPEN' },
      { structureId: S.A, taskTypeCode: 'CITIZEN_CHANGE_INCOME', assigneeKind: 'PROFESSIONAL', assigneeProUserId: P.a.id, detailSealed: null, status: 'OPEN' },
    ]);
    expect((await rowsOf(sql`SELECT count(*)::int n FROM "ProTask" WHERE "structureId" = ${S.B}`))[0].n).toBe(0);
    // a second send of the same code while it is open adds nothing
    const again = await cit(H.acc, C.person, { method: 'POST', body: { action: 'share_change', caseId: CASE.open, changes: ['ADDRESS'], confirm: true } });
    expect(again.body).toMatchObject({ shared: [], alreadyOpen: ['ADDRESS'] });
    // another person cannot share on her case; a closed case refuses
    expect((await cit(H.acc, C.other, { method: 'POST', body: { action: 'share_change', caseId: CASE.open, changes: ['HOUSEHOLD'], confirm: true } })).statusCode).toBe(404);
    expect((await cit(H.acc, C.person, { method: 'POST', body: { action: 'share_change', caseId: CASE.closed, changes: ['HOUSEHOLD'], confirm: true } })).body.error).toBe('CASE_CLOSED');
    // withdrawal: the other person cannot; she can while OPEN; a handled one cannot
    const list = (await cit(H.acc, C.person)).body.sharedChanges[CASE.open];
    expect(list.map((x) => x.code).sort()).toEqual(['ADDRESS', 'INCOME']);
    const addr = list.find((x) => x.code === 'ADDRESS'); const inc = list.find((x) => x.code === 'INCOME');
    expect((await cit(H.acc, C.other, { method: 'POST', body: { action: 'withdraw_change', taskId: addr.id } })).statusCode).toBe(409);
    expect((await cit(H.acc, C.person, { method: 'POST', body: { action: 'withdraw_change', taskId: addr.id } })).statusCode).toBe(200);
    await db.execute(sql`UPDATE "ProTask" SET status = 'IN_PROGRESS' WHERE id = ${inc.id}`);
    expect((await cit(H.acc, C.person, { method: 'POST', body: { action: 'withdraw_change', taskId: inc.id } })).body.error).toBe('NOT_WITHDRAWABLE');
    expect((await cit(H.acc, C.other)).body.sharedChanges).toEqual({});
  });

  it('§11B-18: receipts for her own referral and for events that happened only; the public check is not identifying', async () => {
    const g = await cit(H.sr, C.person);
    expect(g.statusCode, JSON.stringify(g.body)).toBe(200);
    expect(g.body.receipts[REF].sort()).toEqual(['ACKNOWLEDGED', 'DELIVERED']);
    expect((await cit(H.sr, C.other)).body.receipts).toEqual({});
    const d = await cit(H.sr, C.person, { method: 'POST', body: { action: 'receipt', id: REF, kind: 'DELIVERED' } });
    const a = await cit(H.sr, C.person, { method: 'POST', body: { action: 'receipt', id: REF, kind: 'ACKNOWLEDGED' } });
    expect([d.statusCode, a.statusCode]).toEqual([200, 200]);
    expect(d.body.receipt.code).not.toBe(a.body.receipt.code);
    expect((await cit(H.sr, C.person, { method: 'POST', body: { action: 'receipt', id: REF, kind: 'ACCEPTED' } })).statusCode).toBe(404);   // not accepted yet
    expect((await cit(H.sr, C.other, { method: 'POST', body: { action: 'receipt', id: REF, kind: 'DELIVERED' } })).statusCode).toBe(404);   // not hers
    const res = mk(); await H.verify({ method: 'POST', body: { receipt: a.body.receipt.code }, headers: {} }, res);
    expect(res.body).toEqual({ valid: true, kind: 'ACKNOWLEDGED', day: a.body.receipt.day });
    expect(JSON.stringify(res.body) + Buffer.from(a.body.receipt.code.split('.')[1], 'base64url').toString()).not.toMatch(new RegExp(`${REF}|${S.A}|${S.B}|${C.person.id}|HOUSING|Org `));
  });
});
