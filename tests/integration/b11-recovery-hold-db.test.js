/**
 * B11-A — assisted recovery of a citizen account, on REAL PostgreSQL (synthetic data only; the TOTP check is injected except where its refusal is proven):
 *   must allow  approval after the hold (two administrators); a sole-administrator decision after the hold
 *   must block  approval before the hold, even with two administrators; approval without a fresh MFA code; approval after an objection; a second open
 *               case; a professional's, institution's or administrator's address as the new one; an identifier in the note; knowledge-only evidence;
 *               self-approval with two administrators; a reused or expired objection token; an overview exposing an e-mail address or dossier content
 *   plus        the immediate notice to the CURRENT address (link only, token stored hashed), the objection handler's answer (no case detail), and the purge
 *               step (decided cases 12 months after the decision; open or held cases kept; duration decided by CR-01 01/12/2026, the step executes only once approved);
 *               CR-01 B1: an open case expires 30 days after the end of its hold (system decision, audited), never earlier.
 */
import { vi, afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';

vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1'), getRateLimitStatus: vi.fn().mockReturnValue(429), rateLimitMiddleware: vi.fn() }));

const TS = Date.now();
const ADM = `b11-adm-${TS}@example.test`; const ADM2 = `b11-adm2-${TS}@example.test`;
const PRO = `b11-pro-${TS}@example.test`; const INST = `b11-inst-${TS}@example.test`; const ST = `b11-st-${TS}`;
const C = (k) => ({ id: `b11-cit-${k}-${TS}`, email: `b11-cit-${k}-${TS}@example.test` });
const U = { a: C('a'), b: C('b'), c: C('c'), d: C('d'), e: C('e'), f: C('f'), g: C('g') };
const SOLE = async () => ({ registered: true, others: 0, sole: true });
const TWO = async () => ({ registered: true, others: 1, sole: false });
const FRESH = async () => ({ id: 'fresh' });
const NOTE = 'Vérifié en personne au guichet de la structure partenaire, rappelée au numéro publié ; aucune copie de pièce.';

describe('B11-A: assisted recovery — hold, objection, elevation (real DB)', () => {
  let db, pc, purge, handler; const sent = [];
  const sendMail = async (m) => { sent.push(m); return { outcome: 'TEST_RECORDED' }; };
  const mailsTo = (to) => sent.filter((m) => m.to === to);
  const propose = (u, next, extra = {}, actor = ADM) => pc.proposeRecovery({ currentEmail: u.email, newEmail: next, evidenceMethod: 'IN_PERSON_PARTNER_CALLBACK', evidenceNote: NOTE, ...extra }, actor, db, { sendMail });
  const backdate = (id, hours) => db.execute(sql`UPDATE "OwnershipRecoveryCase" SET "proposedAt" = NOW() - make_interval(hours => ${hours}) WHERE id = ${id}`);
  const tokenOf = (to) => new URL(mailsTo(to).at(-1).text.match(/https?:\/\/\S+recovery-object\S*/)[0]).searchParams.get('token');
  const decide = (id, decision, actor, deps = {}) => pc.decideRecovery(id, { decision, note: 'Vérification relue : cohérente.', code: '123456' }, actor, db, { sendMail, soleAdministratorCheck: TWO, freshTotp: FRESH, ...deps });
  const status = async (id) => (await db.execute(sql`SELECT status, "decidedBy" AS by, "soleAdministrator" AS sole FROM "OwnershipRecoveryCase" WHERE id = ${id}`)).rows[0];
  const callObject = async (token) => {
    const res = { statusCode: 0, body: null, headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
    await handler({ method: 'POST', url: '/api/auth/recovery-object', headers: { host: 'localhost' }, body: { token }, socket: {} }, res);
    return res;
  };

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    pc = await import('../../api/_services/privacy-console.js');
    purge = await import('../../api/_handlers/cron/gdpr-purge.js');
    handler = (await import('../../api/_handlers/auth/recovery-object.js')).default;
    for (const u of Object.values(U)) await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES (${u.id}, ${u.email}, 'x', NOW(), NOW())`);
    await db.execute(sql`INSERT INTO "AdminUser" (id, email, password, role, "updatedAt", "failedLoginAttempts", "mfaEnabled") VALUES (${`id-${ADM}`}, ${ADM}, 'x', 'admin', NOW(), 0, true)`);
    await db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, verification_status, "updatedAt", "createdAt")
      VALUES (${ST}, 'Org B11', ${ST}, 'association', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['tout_public'], ARRAY['social'], 'actif', 'VERIFIED', NOW(), NOW())`);
    await db.execute(sql`INSERT INTO "ProUser" (id, email, password_hash, role, status, "structureId", "notificationEmailEnabled", "updatedAt") VALUES (${`id-${PRO}`}, ${PRO}, 'x', 'STRUCTURE_ADMIN', 'active', ${ST}, false, NOW())`);
    await db.execute(sql`INSERT INTO "PartnerAgreement" (id, "partnerName", kind, status, "recordedBy", "signedAt", "documentRef", "signedByPartner") VALUES (${`ag-${TS}`}, 'Partenaire synthétique B11', 'CONVENTION', 'SIGNED', ${ADM}, CURRENT_DATE - 1, 'SYNTHETIC-TEST-ONLY-B11', 'Signataire synthétique')`);
    await db.execute(sql`INSERT INTO "InstitutionAccount" (id, email, "passwordHash", "organisationName", territory, status, "agreementId", "createdBy") VALUES (${`id-${INST}`}, ${INST}, 'x', 'Institution synthétique B11', '67482', 'ACTIVE', ${`ag-${TS}`}, ${ADM})`);
  }, 90000);
  afterAll(async () => {
    if (!db) return;
    const ids = Object.values(U).map((u) => u.id);
    await db.execute(sql`DELETE FROM "AuditLog" WHERE entity = 'OwnershipRecoveryCase' AND entity_id IN (SELECT id FROM "OwnershipRecoveryCase" WHERE "citizenUserId" IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)}))`).catch(() => {});
    await db.execute(sql`DELETE FROM "LegalHold" WHERE "recordId" IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`).catch(() => {});
    await db.execute(sql`DELETE FROM "CitizenUser" WHERE id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`).catch(() => {});
    await db.execute(sql`DELETE FROM "InstitutionAccount" WHERE email = ${INST}`).catch(() => {});
    await db.execute(sql`DELETE FROM "PartnerAgreement" WHERE id = ${`ag-${TS}`}`).catch(() => {});
    await db.execute(sql`DELETE FROM "ProUser" WHERE email = ${PRO}`).catch(() => {});
    await db.execute(sql`DELETE FROM "Structure" WHERE id = ${ST}`).catch(() => {});
    await db.execute(sql`DELETE FROM "AdminUser" WHERE email = ${ADM}`).catch(() => {});
  });

  it('proposal: the CURRENT address is told at once with a single-use link (stored hashed), the hold is recorded; approval waits for its end even with two administrators, then passes', async () => {
    const next = `b11-new-a-${TS}@example.test`;
    const p = await propose(U.a, next);
    expect(p).toMatchObject({ ok: true, holdHours: 72, currentNotified: 'TEST_RECORDED' });
    expect(Date.parse(p.decidableFrom) - Date.now()).toBeGreaterThan(71 * 3600e3);
    const [notice] = mailsTo(U.a.email);
    expect(notice.subject).toBe('Demande de récupération de votre compte Accès Direct Aide');
    expect(notice.text).toMatch(/Ce n’est pas moi/); expect(notice.text).not.toContain(next); expect(mailsTo(next)).toEqual([]);
    const raw = tokenOf(U.a.email);
    const [tok] = (await db.execute(sql`SELECT "tokenHash" AS h FROM "AuthToken" WHERE "userId" = ${U.a.id} AND type = 'RECOVERY_OBJECTION'`)).rows;
    expect(tok.h).toBe(crypto.createHash('sha256').update(raw).digest('hex'));
    const [au] = (await db.execute(sql`SELECT details FROM "AuditLog" WHERE action = 'OWNERSHIP_RECOVERY_PROPOSED' AND entity_id = ${p.id}`)).rows;
    expect(au.details).toEqual({ method: 'IN_PERSON_PARTNER_CALLBACK', holdHours: 72, decidableFrom: p.decidableFrom });
    // before the hold: refused even for ANOTHER administrator (G2)
    const early = await decide(p.id, 'APPROVE', ADM2);
    expect([early.status, early.code, early.decidableFrom]).toEqual([409, 'RECOVERY_HOLD', p.decidableFrom]);
    await backdate(p.id, 71);
    expect((await decide(p.id, 'APPROVE', ADM2)).code).toBe('RECOVERY_HOLD');
    // after the hold: the current flow — new address unverified, password voided, sessions ended, verify link to the new address, notice to the old one
    await backdate(p.id, 73);
    const ok = await decide(p.id, 'APPROVE', ADM2);
    expect(ok).toMatchObject({ ok: true, linkSent: 'TEST_RECORDED', previousNotified: 'TEST_RECORDED' });
    const [u] = (await db.execute(sql`SELECT email, "emailVerifiedAt", "passwordHash", "sessionsValidAfter" FROM "CitizenUser" WHERE id = ${U.a.id}`)).rows;
    expect(u.email).toBe(next); expect(u.emailVerifiedAt).toBeNull(); expect(u.passwordHash).not.toBe('x'); expect(u.sessionsValidAfter).not.toBeNull();
    expect(mailsTo(next)[0].text).toMatch(/\/api\/auth\/verify-email\?token=/);
    expect(mailsTo(U.a.email).at(-1).text).toMatch(/remplacée/);
    expect((await db.execute(sql`SELECT count(*)::int AS n FROM "AuthToken" WHERE "userId" = ${U.a.id} AND type = 'RECOVERY_OBJECTION'`)).rows[0].n).toBe(0);
    expect(await status(p.id)).toMatchObject({ status: 'APPROVED', by: ADM2 });
  });

  it('sole administrator: decides their own proposal only after the hold (the 24 h G12 delay is not enough); with two administrators self-approval stays refused', async () => {
    const p = await propose(U.b, `b11-new-b-${TS}@example.test`);
    expect((await decide(p.id, 'APPROVE', ADM, { soleAdministratorCheck: TWO })).code).toBe('TWO_PERSON_RULE');
    await backdate(p.id, 30);
    expect((await decide(p.id, 'APPROVE', ADM, { soleAdministratorCheck: SOLE })).code).toBe('RECOVERY_HOLD');
    await backdate(p.id, 80);
    expect((await decide(p.id, 'APPROVE', ADM, { soleAdministratorCheck: TWO })).code, 'self-approval with two administrators, even after the hold').toBe('TWO_PERSON_RULE');
    expect(await decide(p.id, 'APPROVE', ADM, { soleAdministratorCheck: SOLE })).toMatchObject({ ok: true });
    expect(await status(p.id)).toMatchObject({ status: 'APPROVED', by: ADM, sole: true });
  });

  it('every decision needs a fresh MFA code of the decider (the real check: no code, a wrong code, a non-administrator)', async () => {
    const p = await propose(U.c, `b11-new-c-${TS}@example.test`);
    await backdate(p.id, 73);
    for (const code of [undefined, '', '000000', 'abcdef']) {
      const r = await pc.decideRecovery(p.id, { decision: 'APPROVE', note: 'Vérification relue : cohérente.', code }, ADM2, db, { sendMail, soleAdministratorCheck: TWO });
      expect([r.status, r.code], String(code)).toEqual([403, 'FRESH_MFA_CODE_REQUIRED']);
    }
    const rej = await pc.decideRecovery(p.id, { decision: 'REJECT', note: 'Preuve insuffisante après relecture.' }, ADM2, db, { sendMail, soleAdministratorCheck: TWO });
    expect(rej.code).toBe('FRESH_MFA_CODE_REQUIRED');
    expect(await status(p.id)).toMatchObject({ status: 'PROPOSED' });
    // a rejection (with a fresh code) needs no hold and spends the objection link
    expect(await decide(p.id, 'REJECT', ADM2)).toMatchObject({ ok: true });
    expect((await db.execute(sql`SELECT count(*)::int AS n FROM "AuthToken" WHERE "userId" = ${U.c.id} AND type = 'RECOVERY_OBJECTION' AND "usedAt" IS NULL`)).rows[0].n).toBe(0);
  });

  it('« Ce n’est pas moi »: a valid link rejects the case (no detail in the answer); a reused, expired or unknown link is refused; approval after an objection is refused', async () => {
    const p = await propose(U.d, `b11-new-d-${TS}@example.test`);
    const raw = tokenOf(U.d.email);
    const first = await callObject(raw);
    expect(first.statusCode).toBe(200); expect(first.body).toEqual({ ok: true });
    expect(await status(p.id)).toMatchObject({ status: 'REJECTED', by: pc.RECOVERY_OBJECTION_DECIDER });
    const again = await callObject(raw);
    expect(again.statusCode).toBe(400); expect(Object.keys(again.body).sort()).toEqual(['error', 'message']); expect(JSON.stringify(again.body)).not.toMatch(/@|b11-/);
    expect((await callObject('f'.repeat(64))).statusCode).toBe(400);
    expect((await callObject('not-a-token')).statusCode).toBe(400);
    await backdate(p.id, 80);
    const after = await decide(p.id, 'APPROVE', ADM2);
    expect([after.status, after.code]).toEqual([409, 'RECOVERY_OBJECTED']);
    const [obj] = (await db.execute(sql`SELECT actor FROM "AuditLog" WHERE action = 'OWNERSHIP_RECOVERY_OBJECTED' AND entity_id = ${p.id}`)).rows;
    expect(obj.actor).toBe(pc.RECOVERY_OBJECTION_DECIDER);
    // an expired link is refused and leaves the case open
    const q = await propose(U.d, `b11-new-d2-${TS}@example.test`);
    const raw2 = tokenOf(U.d.email);
    await db.execute(sql`UPDATE "AuthToken" SET "expiresAt" = NOW() - interval '1 minute' WHERE "userId" = ${U.d.id} AND type = 'RECOVERY_OBJECTION' AND "usedAt" IS NULL`);
    expect((await callObject(raw2)).statusCode).toBe(400);
    expect(await status(q.id)).toMatchObject({ status: 'PROPOSED' });
  });

  it('one open case per account; the new address may not be a professional’s, an institution’s or an administrator’s, nor another citizen’s', async () => {
    const p = await propose(U.e, `b11-new-e-${TS}@example.test`);
    expect(p.ok).toBe(true);
    const second = await propose(U.e, `b11-new-e2-${TS}@example.test`);
    expect([second.status, second.code]).toEqual([409, 'RECOVERY_ALREADY_OPEN']);
    // concurrent proposals: exactly one passes
    const both = await Promise.all([propose(U.f, `b11-new-f1-${TS}@example.test`), propose(U.f, `b11-new-f2-${TS}@example.test`)]);
    expect(both.filter((r) => r.ok).length).toBe(1);
    expect((await db.execute(sql`SELECT count(*)::int AS n FROM "OwnershipRecoveryCase" WHERE "citizenUserId" = ${U.f.id} AND status = 'PROPOSED'`)).rows[0].n).toBe(1);
    for (const addr of [PRO, PRO.toUpperCase(), ADM]) expect((await propose(U.g, addr)).code, addr).toBe('EMAIL_RESERVED');
    expect((await propose(U.g, INST)).code).toBe('EMAIL_RESERVED');
    expect((await propose(U.g, U.e.email)).code).toBe('EMAIL_IN_USE');
    expect((await db.execute(sql`SELECT count(*)::int AS n FROM "OwnershipRecoveryCase" WHERE "citizenUserId" = ${U.g.id}`)).rows[0].n).toBe(0);
  });

  it('evidence: method from the closed list only (knowledge alone refused); a note with an identifier is refused and nothing is stored', async () => {
    for (const m of [undefined, '', 'KNOWLEDGE', 'KNOWS_EMAIL', 'PHONE_CALL']) expect((await propose(U.g, `b11-new-g-${TS}@example.test`, { evidenceMethod: m })).code, String(m)).toBe('EVIDENCE_METHOD_REQUIRED');
    expect((await propose(U.g, `b11-new-g-${TS}@example.test`, { evidenceMethod: 'franceconnect_linked' })).ok).toBe(true);   // the closed list, case-insensitive
    const bad = ['NIR 1 85 05 78 006 084 36 vu au guichet de la structure partenaire', 'Passeport 12AB34567 présenté au guichet de la structure partenaire',
      'Carte d’identité 880692310285 présentée au guichet de la structure partenaire', 'Carte d’identité X4RTBPFW4 présentée au guichet de la structure partenaire',
      'IBAN FR76 3000 6000 0112 3456 7890 189 donné au guichet de la structure partenaire', 'Joignable à jean.dupont@example.test après vérification au guichet',
      'Joignable au 06 12 34 56 78 après la vérification au guichet partenaire'];
    for (const note of bad) expect((await propose(U.c, `b11-new-c2-${TS}@example.test`, { evidenceNote: note })).code, note).toBe('EVIDENCE_NOTE_IDENTIFIER');
    expect((await db.execute(sql`SELECT count(*)::int AS n FROM "OwnershipRecoveryCase" WHERE "citizenUserId" = ${U.c.id} AND status = 'PROPOSED'`)).rows[0].n).toBe(0);
  });

  it('the overview never exposes an e-mail address or dossier content; it says the method and « décidable à partir du »', async () => {
    const ov = await pc.overview(db, { viewer: ADM });
    const mine = ov.recoveryCases.filter((c) => Object.values(U).some((u) => u.id === c.citizenUserId));
    expect(mine.length).toBeGreaterThan(0);
    expect(JSON.stringify(ov.recoveryCases)).not.toMatch(/@/);
    for (const c of mine) {
      expect(Object.keys(c).sort()).toEqual(['citizenUserId', 'decidable', 'decidableFrom', 'evidenceMethod', 'evidenceNote', 'holdHours', 'id', 'proposedAt', 'proposedByYou', 'status']);
      expect(c.proposedByYou).toBe(true); expect(pc.RECOVERY_EVIDENCE_METHODS).toContain(c.evidenceMethod); expect(c.decidableFrom).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    }
    expect((await pc.overview(db, { viewer: ADM2 })).recoveryCases.filter((c) => mine.some((m) => m.id === c.id)).every((c) => c.proposedByYou === false)).toBe(true);
  });

  it('purge: a decided case goes 12 months after the decision; an open, recent or held case stays; the duration is decided (CR-01), the step not approved', async () => {
    const step = purge.PURGE_STEPS.find((s) => s.id === 'ownershipRecoveryCasesDeleted');
    expect(step).toMatchObject({ durationKey: 'OWNERSHIP_RECOVERY_DECIDED_DAYS', kind: 'delete', table: 'OwnershipRecoveryCase' });
    const mk = async (k, st, daysAgo) => {
      const id = `b11-purge-${k}-${TS}`;
      await db.execute(sql`INSERT INTO "OwnershipRecoveryCase" (id, "citizenUserId", "newEmailEncrypted", "evidenceNote", status, "proposedBy", "proposedAt", "decidedBy", "decidedAt", "decisionNote")
        VALUES (${id}, ${U.g.id}, 'sealed', ${NOTE}, ${st}, ${ADM}, NOW() - make_interval(days => ${daysAgo + 5}), ${st === 'PROPOSED' ? null : ADM2}, ${st === 'PROPOSED' ? null : sql`NOW() - make_interval(days => ${daysAgo})`}, ${st === 'PROPOSED' ? null : 'note'})`);
      return id;
    };
    const old = [await mk('old-a', 'APPROVED', 400), await mk('old-r', 'REJECTED', 370)];
    const keep = [await mk('recent', 'REJECTED', 300)];
    const held = await mk('held', 'REJECTED', 500);
    await db.execute(sql`INSERT INTO "LegalHold" (id, "dataCategory", "recordId", "reasonCode", "createdBy", status) VALUES (${`b11-hold-${TS}`}, 'CitizenUser', ${held}, 'LITIGATION', ${ADM}, 'ACTIVE')`);
    const cutoff = new Date(Date.now() - 365 * 86400e3);
    const ctx = { now: new Date(), cutoff: () => cutoff };
    const mineOnly = sql`"citizenUserId" = ${U.g.id}`;
    const before = (await db.execute(sql`SELECT id FROM "OwnershipRecoveryCase" WHERE ${mineOnly}`)).rows.map((r) => r.id);
    expect(await step.count(db, ctx)).toBeGreaterThanOrEqual(2);
    await db.transaction(async (tx) => step.run(tx, ctx));
    const after = (await db.execute(sql`SELECT id FROM "OwnershipRecoveryCase" WHERE ${mineOnly}`)).rows.map((r) => r.id);
    for (const id of old) expect(after, id).not.toContain(id);
    for (const id of [...keep, held]) expect(after, id).toContain(id);
    expect(after.length).toBe(before.length - 2);
    await db.execute(sql`DELETE FROM "LegalHold" WHERE id = ${`b11-hold-${TS}`}`);
    const { RETENTION_POLICY, stepApprovalProblem } = await import('../../api/_services/retention-policy.js');
    expect(stepApprovalProblem(RETENTION_POLICY, step)).toBe('STEP_NOT_APPROVED_IN_POLICY');
  });

  it('CR-01 B1: an open case still undecided 30 days after its hold expires (REJECTED by the system, audited); 29 days after, it stays open; a decision on it is refused', async () => {
    const mk = async (k, hoursAgo) => {
      const id = `b11-exp-${k}-${TS}`;
      await db.execute(sql`INSERT INTO "OwnershipRecoveryCase" (id, "citizenUserId", "newEmailEncrypted", "evidenceNote", status, "proposedBy", "proposedAt")
        VALUES (${id}, ${k === 'stale' ? U.f.id : U.e.id}, 'sealed', ${NOTE}, 'PROPOSED', ${ADM}, NOW() - make_interval(hours => ${hoursAgo}))`);
      await db.execute(sql`INSERT INTO "AuditLog" (id, action, actor, actor_id, entity, entity_id, details, timestamp) VALUES (${crypto.randomUUID()}, 'OWNERSHIP_RECOVERY_PROPOSED', ${ADM}, ${ADM}, 'OwnershipRecoveryCase', ${id}, ${JSON.stringify({ method: 'IN_PERSON_PARTNER_CALLBACK', holdHours: 72 })}::jsonb, NOW())`);
      return id;
    };
    await db.execute(sql`UPDATE "OwnershipRecoveryCase" SET status = 'REJECTED', "decidedBy" = ${ADM2}, "decidedAt" = NOW(), "decisionNote" = 'clean' WHERE "citizenUserId" IN (${U.e.id}, ${U.f.id}) AND status = 'PROPOSED'`);
    const stale = await mk('stale', 72 + 30 * 24 + 1);
    const fresh = await mk('fresh', 72 + 29 * 24);
    const overview = await pc.recoveryOverview(db, ADM);
    expect(overview.map((c) => c.id)).toContain(fresh);
    expect(overview.map((c) => c.id)).not.toContain(stale);
    expect(await status(stale)).toMatchObject({ status: 'REJECTED', by: pc.RECOVERY_EXPIRY_DECIDER });
    expect(await status(fresh)).toMatchObject({ status: 'PROPOSED' });
    const [au] = (await db.execute(sql`SELECT details FROM "AuditLog" WHERE action = 'OWNERSHIP_RECOVERY_EXPIRED' AND entity_id = ${stale}`)).rows;
    expect(au.details).toEqual({ daysAfterHold: 30 });
    expect(await decide(stale, 'APPROVE', ADM2)).toMatchObject({ ok: false, code: 'RECOVERY_EXPIRED' });
    expect(await pc.expireStaleRecoveryCases(db)).toEqual([]);   // idempotent
    // the expired case is a decided case: it follows the 12-month rule from its expiry
    const [row] = (await db.execute(sql`SELECT "decidedAt" IS NOT NULL AS d, "decisionNote" AS n FROM "OwnershipRecoveryCase" WHERE id = ${stale}`)).rows;
    expect(row).toEqual({ d: true, n: pc.RECOVERY_EXPIRY_NOTE });
  });
});
