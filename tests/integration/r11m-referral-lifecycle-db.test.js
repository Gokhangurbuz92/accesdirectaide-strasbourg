/**
 * R11-M on REAL PostgreSQL — directive 01 §13 acceptance scenario 4 (end-to-end partner referral on BOTH existing paths) and directive 03 M09 / M10:
 *   - the receiving organisation's DECLARED reply window gives the due date (not a legal deadline); without a declaration the historical defaults stay;
 *   - pro path (Referral): consent → sent → acknowledged → declined NO_CAPACITY → stalled item (what / why / who / how long, responsible + backup) →
 *     a NEW referral only with the person's new consent to an eligible receiver (documented link) → acknowledged → accepted → service declared completed;
 *     the person contradicts (« not received »): both statements stay; a second referral times out (EXPIRED, never a refusal); staff departure moves the
 *     responsibility to the managers, never to a departed member;
 *   - social path (SocialReferral, no free text): acknowledgement (an event; status stays SENT; once), decline NO_CAPACITY, follow-up only with a new code
 *     and new consent (same receiver refused, one live follow-up), the receiver never learns the chain, the person sees status and next step, overdue
 *     notices reach receiver AND sender once, no personal data in any notice;
 *   - institution visibility: aggregate-only (territoryOutcomeAggregates), masked small cells, no id or name of a person, case or organisation.
 * FIXTURES: synthetic organisations and accounts (example.test), deleted afterwards. Skipped without DATABASE_URL.
 */
import { vi, afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';

vi.mock('../../api/_utils/pro-rdv-rate-limit.js', () => ({ enforceProRdvRateLimit: vi.fn().mockResolvedValue({ allowed: true }) }));
vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1'), getRateLimitStatus: vi.fn().mockReturnValue(429) }));
vi.mock('@sentry/node', () => ({ captureException: vi.fn(), default: { captureException: vi.fn() } }));

const hasDatabase = !!process.env.DATABASE_URL;
const T = Date.now().toString(36);
const S = { A: `r11mL-A-${T}`, B: `r11mL-B-${T}`, C: `r11mL-C-${T}`, D: `r11mL-D-${T}` };
const KIND = { A: 'CCAS', B: 'Association', C: 'Bailleur social', D: 'Association' };
const P = { a1: { id: `r11mL-a1-${T}`, st: S.A, role: 'PRO' }, aAdm: { id: `r11mL-aa-${T}`, st: S.A, role: 'STRUCTURE_ADMIN' }, b: { id: `r11mL-b-${T}`, st: S.B, role: 'PRO' },
  bAdm: { id: `r11mL-ba-${T}`, st: S.B, role: 'STRUCTURE_ADMIN' }, c: { id: `r11mL-c-${T}`, st: S.C, role: 'PRO' }, cAdm: { id: `r11mL-ca-${T}`, st: S.C, role: 'STRUCTURE_ADMIN' },
  dAdm: { id: `r11mL-da-${T}`, st: S.D, role: 'STRUCTURE_ADMIN' } };
const CIT = { id: `r11mL-cit-${T}`, email: `r11mL-cit-${T}@example.test`, name: `Camille Fixture ${T}` };
const DOSSIER = `r11mL-dos-${T}`;
const day = 864e5;
const ctx = (p, extra = {}) => ({ userId: p.id, structureId: p.st, role: p.role, ...extra });
const mk = () => ({ statusCode: 200, body: null, headers: {}, status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; }, send(d) { this.body = d; return this; }, setHeader(k, v) { this.headers[k] = v; }, end() { return this; } });

describe.skipIf(!hasDatabase)('R11-M — referral lifecycle on both paths (real DB)', () => {
  let db; let R; let SR; let L; let OM; let auth; let H; let caseA; let notices; let socialPro; let socialCit;
  const one = async (q) => (await db.execute(q)).rows[0];
  const tok = (p) => auth.signProToken({ id: p.id, email: `${p.id}@example.test`, structureId: p.st, role: p.role });
  const call = async (h, p, { method = 'GET', query = {}, body } = {}) => { const r = mk(); await h({ method, url: '/api/pro/x', query, body, headers: { host: 'localhost', authorization: `Bearer ${tok(p)}` } }, r); return r; };
  const mail = async () => ({ ok: true, provider: 'test' });

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    R = await import('../../api/_services/referrals.js'); SR = await import('../../api/_services/social-referrals.js'); L = await import('../../api/_services/referral-lifecycle.js');
    OM = await import('../../api/_services/outcome-metrics.js'); auth = await import('../../api/_utils/auth.js');
    H = { structure: (await import('../../api/_handlers/pro/structure.js')).default };
    SR.forgetSocialReferralSchema(db);
    for (const [k, id] of Object.entries(S)) {
      await db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, verification_status, "updatedAt", "createdAt")
        VALUES (${id}, ${'Fixture ' + id}, ${id}, ${KIND[k]}, '1 rue Fixture', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['tout_public'], ARRAY['social'], 'actif', 'VERIFIED', NOW(), NOW())`);
    }
    for (const p of Object.values(P)) await db.execute(sql`INSERT INTO "ProUser" (id, email, password_hash, role, status, "structureId", "notificationEmailEnabled", "updatedAt") VALUES (${p.id}, ${p.id + '@example.test'}, 'x', ${p.role}, 'active', ${p.st}, false, NOW())`);
    await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES (${CIT.id}, ${CIT.email}, 'x', NOW(), NOW())`);
    await db.execute(sql`INSERT INTO "SharedDiagnostic" (id, "expiresAt", situation, results, "viewCount", "rightsSecretHash", "shareTokenHash", "subjectType", "ownerCitizenId") VALUES (${DOSSIER}, NOW() + interval '60 days', '{}'::jsonb, '{}'::jsonb, 0, ${'h' + T}, ${'t' + T}, 'GUEST_SHARE', ${CIT.id})`);
    await db.execute(sql`INSERT INTO "SharedDossierGrant" (id, "sharedDiagnosticId", "structureId", "grantedByProUserId", "grantedVia") VALUES (${'g-' + DOSSIER}, ${DOSSIER}, ${S.A}, ${P.a1.id}, 'invite')`);
    caseA = (await (await import('../../api/_services/pro-cases.js')).ensureCase(DOSSIER, ctx(P.a1), db)).id;
    process.env.MAILER_PROVIDER = 'test'; process.env.MAILER_FROM = 'qa@example.test';
    notices = []; const notify = async (m) => { notices.push(m); return { inApp: 1, email: {} }; };
    socialPro = SR.socialReferralsPro({ db, notify }); socialCit = SR.socialReferralsCitizen({ db, notify });
  }, 60000);

  afterAll(async () => {
    if (!db) return;
    const sts = sql.join(Object.values(S).map((s) => sql`${s}`), sql`, `);
    await db.execute(sql`DELETE FROM "AuditLog" WHERE entity IN ('Referral', 'SocialReferral') AND (entity_id IN (SELECT id FROM "Referral" WHERE "sharedDiagnosticId" = ${DOSSIER}) OR entity_id IN (SELECT id FROM "SocialReferral" WHERE "fromStructureId" IN (${sts})))`).catch(() => {});
    await db.execute(sql`DELETE FROM "SocialReferral" WHERE "fromStructureId" IN (${sts})`);
    await db.execute(sql`DELETE FROM "SharedDiagnostic" WHERE id = ${DOSSIER}`);
    await db.execute(sql`DELETE FROM "ProNotification" WHERE "structureId" IN (${sts})`);
    await db.execute(sql`DELETE FROM "ProAuditLog" WHERE "structureId" IN (${sts})`).catch(() => {});
    await db.execute(sql`DELETE FROM "ConsentLog" WHERE subject_id = ${CIT.id}`);
    await db.execute(sql`DELETE FROM "ProUser" WHERE "structureId" IN (${sts})`);
    await db.execute(sql`DELETE FROM "Structure" WHERE id IN (${sts})`);
    await db.execute(sql`DELETE FROM "CitizenUser" WHERE id = ${CIT.id}`);
    SR.forgetSocialReferralSchema(db);
  });

  it('M09 — the receiver declares its reply window (administrators only, 2..30 days); it is not a legal deadline and defaults stay without it', async () => {
    expect(await L.replyWindowOf(db, S.B, 'pro')).toEqual({ days: 5, declared: false });
    expect(await L.replyWindowOf(db, S.B, 'social')).toEqual({ days: 10, declared: false });
    expect((await call(H.structure, P.b, { method: 'POST', body: { action: 'reply_window', days: 7 } })).statusCode).toBe(403);
    expect((await call(H.structure, P.bAdm, { method: 'POST', body: { action: 'reply_window', days: 45 } })).statusCode).toBe(400);
    const ok = await call(H.structure, P.bAdm, { method: 'POST', body: { action: 'reply_window', days: 7 } });
    expect(ok.statusCode, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.replyWindow).toMatchObject({ days: 7, declared: true });
    expect(await L.replyWindowOf(db, S.B, 'social')).toEqual({ days: 7, declared: true });
    // the other keys of settings_json are untouched
    expect((await one(sql`SELECT settings_json ? 'referralReplyWindow' AS has FROM "Structure" WHERE id = ${S.B}`)).has).toBe(true);
  });

  let r1; let r2;
  it('scenario 4 (pro path): consent → sent with the declared window → acknowledged → declined NO_CAPACITY; the person sees the next step; nothing re-routed', async () => {
    const p = await R.propose(ctx(P.a1), { caseId: caseA, toStructureId: S.B, reasonCode: 'HOUSING' }, { db, sendMail: mail });
    expect(p.status, JSON.stringify(p)).toBe(201); r1 = p.referral.id;
    expect((await R.getReferral(ctx(P.b), r1, db)).status, 'not the receiver’s before consent').toBe(404);
    expect((await R.citizenDecide(CIT.id, r1, true, db)).referral.status).toBe('SENT');
    const row = await one(sql`SELECT "sentAt", "dueAt" FROM "Referral" WHERE id = ${r1}`);
    expect(Math.round((new Date(row.dueAt) - new Date(row.sentAt)) / day)).toBe(7);
    expect((await R.act(ctx(P.b), r1, 'acknowledge', {}, { db, sendMail: mail })).referral.status).toBe('ACKNOWLEDGED');
    expect((await R.act(ctx(P.b), r1, 'decline', { responseCode: 'NO_CAPACITY' }, { db, sendMail: mail })).referral.status).toBe('DECLINED');
    const mine = (await R.citizenList(CIT.id, db)).referrals.find((x) => x.id === r1);
    expect(mine).toMatchObject({ status: 'DECLINED', responseCode: 'NO_CAPACITY', nextAction: { code: 'SENDER_NEXT', by: 'SENDER' } });
    expect(Number((await one(sql`SELECT count(*)::int AS n FROM "Referral" WHERE "sharedDiagnosticId" = ${DOSSIER}`)).n)).toBe(1);
  });

  it('M10 — 15 days later the decline without follow-up is a stalled item: responsible = the proposer, backup = the managers; nothing else changes', async () => {
    const later = new Date(Date.now() + 15 * day);
    const items = await L.stalledReferralItems(ctx(P.a1), db, { now: later });
    const it1 = items.find((x) => x.referralId === r1);
    expect(it1).toMatchObject({ what: 'REFERRAL', family: 'pro', side: 'SENDER', why: 'ENDED_WITHOUT_FOLLOW_UP', next: 'OUR_ORGANISATION', nextAction: 'SENDER_NEXT',
      responsible: { kind: 'MEMBER', id: P.a1.id }, backup: { kind: 'MANAGERS', count: 1 } });
    expect(it1.days).toBeGreaterThanOrEqual(14);
    // AUD-116: a member without a display name is « Membre xxxx », never the local part of an e-mail address
    expect(it1.responsible.label).toBe(`Membre ${P.a1.id.slice(-4)}`);
    // the receiver is not flagged for a referral it declined; another tenant sees nothing
    expect((await L.stalledReferralItems(ctx(P.bAdm), db, { now: later })).some((x) => x.referralId === r1)).toBe(false);
    expect(await L.stalledReferralItems(ctx(P.dAdm), db, { now: later })).toEqual([]);
    expect((await one(sql`SELECT status FROM "Referral" WHERE id = ${r1}`)).status).toBe('DECLINED');
    // the M10 list of the casework module carries it too (same codes)
    const st = await (await import('../../api/_services/casework-tasks.js')).stalledSituations(ctx(P.aAdm), db);
    expect(st.ok).toBe(true);
  });

  it('scenario 4: a backup referral needs NEW consent and an eligible receiver (documented link); acknowledged, accepted, completed (declared) — and the person may contradict', async () => {
    const p = await R.propose(ctx(P.a1), { caseId: caseA, toStructureId: S.C, reasonCode: 'HOUSING', previousReferralId: r1 }, { db, sendMail: mail });
    expect(p.status, JSON.stringify(p)).toBe(201); r2 = p.referral.id;
    expect(p.referral).toMatchObject({ status: 'PENDING_CITIZEN', previousId: r1 });
    expect(Number((await one(sql`SELECT count(*)::int AS n FROM "SharedDossierGrant" WHERE "sharedDiagnosticId" = ${DOSSIER} AND "structureId" = ${S.C}`)).n), 'nothing shared before consent').toBe(0);
    expect((await R.citizenDecide(CIT.id, r2, true, db)).referral.status).toBe('SENT');
    expect((await R.act(ctx(P.cAdm), r2, 'acknowledge', {}, { db, sendMail: mail })).ok).toBe(true);
    const acc = await R.act(ctx(P.cAdm), r2, 'accept', {}, { db, sendMail: mail });
    expect(acc.referral.status).toBe('ACCEPTED');
    expect((await R.act(ctx(P.cAdm), r2, 'complete', { outcome: 'SUPPORT_COMPLETED' }, { db, sendMail: mail })).referral.status).toBe('COMPLETED');
    // the new receiver does not learn where the dossier was proposed before
    expect((await R.getReferral(ctx(P.cAdm), r2, db)).referral.previous).toBeNull();
    // the person contradicts the declared completion on the receiver's case: a CITIZEN observation beside it, never overwriting
    const { citizenConfirm } = await import('../../api/_services/casework-citizen.js');
    expect((await citizenConfirm(CIT.id, acc.caseId, { dimension: 'CITIZEN_REPORTED_RECEIPT', valueCode: 'NOT_RECEIVED' }, { db })).status).toBe(201);
    const rows = (await db.execute(sql`SELECT source, "valueCode" FROM "OutcomeObservation" WHERE "caseId" = ${acc.caseId}`)).rows;
    expect(rows).toEqual([{ source: 'CITIZEN', valueCode: 'NOT_RECEIVED' }]);
    expect((await one(sql`SELECT status, outcome FROM "Referral" WHERE id = ${r2}`))).toEqual({ status: 'COMPLETED', outcome: 'SUPPORT_COMPLETED' });
    const cit = (await R.citizenList(CIT.id, db)).referrals;
    expect(cit.find((x) => x.id === r1)).toMatchObject({ nextId: r2, nextAction: null });
    expect(cit.find((x) => x.id === r2)).toMatchObject({ status: 'COMPLETED', previousId: r1 });
    // the sender's pilotage counts accepted ≠ completed ≠ received: separate rows, nothing called « resolved »
    // owner decision 02/12/2026 (ADR R11 §9): the running month is protected like an export (k = 5 distinct people, totals included) — one person
    // here, so its referral figures are withheld; the exact counts are read on the current month seen as complete (now = its start + 32 days)
    const mtd = await OM.structurePilotage(ctx(P.aAdm), { period: 'month_to_date' }, { db });
    expect(mtd.ok, JSON.stringify(mtd)).toBe(true);
    for (const id of ['ref.out.accepted', 'ref.out.completed_declared', 'ref.out.chains', 'ref.out.sent']) expect(mtd.rows.find((x) => x.id === id), id).toMatchObject({ value: null, withheldBelow: 5 });
    const running = OM.pilotagePeriod('month_to_date', new Date());
    const pil = await OM.structurePilotage(ctx(P.aAdm), { period: 'month' }, { db, now: new Date(running.from.getTime() + 32 * 86400000) });
    expect(pil.ok, JSON.stringify(pil)).toBe(true);
    expect(new Date(pil.period.from).getTime()).toBe(running.from.getTime());
    const v = (id) => pil.rows.find((x) => x.id === id).value;
    expect(v('ref.out.accepted')).toBeGreaterThanOrEqual(1); expect(v('ref.out.completed_declared')).toBeGreaterThanOrEqual(1);
    expect(v('ref.out.chains')).toBe(1); expect(v('ref.out.sent')).toBe(2);
    expect(pil.rows.some((x) => /resolved|success/i.test(x.id))).toBe(false);
  });

  it('scenario 4: no answer → overdue notice then EXPIRED by the existing timer (due + 14 days); silence is never a decline; staff departure → managers responsible', async () => {
    const p = await R.propose(ctx(P.a1), { caseId: caseA, toStructureId: S.B, reasonCode: 'EMPLOYMENT' }, { db, sendMail: mail });
    const r3 = p.referral.id;
    await R.citizenDecide(CIT.id, r3, true, db);
    const due = new Date((await one(sql`SELECT "dueAt" FROM "Referral" WHERE id = ${r3}`)).dueAt);
    const sum = await R.runReferralTimeouts({ now: new Date(due.getTime() + 15 * day), sendMail: mail }, db);
    expect(sum.expired).toBeGreaterThanOrEqual(1);
    const row = await one(sql`SELECT status, "responseCode" FROM "Referral" WHERE id = ${r3}`);
    expect(row).toEqual({ status: 'EXPIRED', responseCode: null });
    expect((await one(sql`SELECT "actorType", "fromStatus" FROM "ReferralEvent" WHERE "referralId" = ${r3} AND "toStatus" = 'EXPIRED'`))).toEqual({ actorType: 'SYSTEM', fromStatus: 'SENT' });
    // notices to organisations never carry the person's name or e-mail
    const n = (await db.execute(sql`SELECT title, message FROM "ProNotification" WHERE "structureId" IN (${S.A}, ${S.B}, ${S.C})`)).rows;
    expect(n.length).toBeGreaterThan(0);
    expect(JSON.stringify(n)).not.toContain(CIT.email); expect(JSON.stringify(n)).not.toContain(CIT.name);
    // departure: the proposer is disabled — the responsible becomes the managers, never the departed member
    await db.execute(sql`UPDATE "ProUser" SET status = 'disabled' WHERE id = ${P.a1.id}`);
    const items = await L.stalledReferralItems(ctx(P.aAdm), db, { now: new Date(due.getTime() + 30 * day) });
    const it3 = items.find((x) => x.referralId === r3);
    expect(it3).toMatchObject({ why: 'ENDED_WITHOUT_FOLLOW_UP', responsible: { kind: 'MANAGERS', count: 1 } });
    expect(items.every((x) => x.responsible.id !== P.a1.id)).toBe(true);
    await db.execute(sql`UPDATE "ProUser" SET status = 'active' WHERE id = ${P.a1.id}`);
  });

  let s1; let s2;
  it('scenario 4 (social path): code + consent → SENT with the declared window; acknowledgement is an event (status SENT, once); decline NO_CAPACITY', async () => {
    const p = await socialPro.propose(ctx(P.a1, { mfa: true }), { toStructureId: S.B, reasonCodes: ['HOUSING'] });
    expect(p.status, JSON.stringify(p)).toBe(201); s1 = p.referral.id;
    expect((await socialCit.claim(CIT.id, p.code)).status).toBe(200);
    expect((await socialCit.decide(CIT.id, { id: s1, decision: 'accept' })).referral.status).toBe('SENT');
    const row = await one(sql`SELECT "sentAt", "dueAt" FROM "SocialReferral" WHERE id = ${s1}`);
    expect(Math.round((new Date(row.dueAt) - new Date(row.sentAt)) / day)).toBe(7);
    expect((await socialPro.get(ctx(P.a1, { mfa: true }), s1)).referral.nextAction).toMatchObject({ code: 'RECEIVER_ACKNOWLEDGE', by: 'RECEIVER' });
    expect(await socialPro.acknowledge(ctx(P.a1, { mfa: true }), s1)).toMatchObject({ status: 404 });   // the sender cannot acknowledge
    expect(await socialPro.acknowledge(ctx(P.b, { mfa: true }), s1)).toMatchObject({ status: 200, referral: { status: 'SENT', acknowledged: true } });
    expect(await socialPro.acknowledge(ctx(P.b, { mfa: true }), s1)).toMatchObject({ status: 200, replay: true });
    expect(Number((await one(sql`SELECT count(*)::int AS n FROM "SocialReferralEvent" WHERE "referralId" = ${s1} AND "toStatus" = 'ACKNOWLEDGED'`)).n)).toBe(1);
    expect((await one(sql`SELECT status FROM "SocialReferral" WHERE id = ${s1}`)).status).toBe('SENT');
    expect((await socialPro.get(ctx(P.a1, { mfa: true }), s1)).referral.nextAction.code).toBe('RECEIVER_ANSWER');
    expect((await socialPro.answer(ctx(P.b, { mfa: true }), s1, 'decline', 'NO_CAPACITY')).referral.status).toBe('DECLINED');
    const g = (await socialPro.get(ctx(P.a1, { mfa: true }), s1)).referral;
    expect(g).toMatchObject({ status: 'DECLINED', responseCode: 'NO_CAPACITY', canProposeFollowUp: true, nextAction: { code: 'SENDER_NEXT', by: 'SENDER' } });
    expect((await socialCit.list(CIT.id)).referrals.find((x) => x.id === s1)).toMatchObject({ status: 'DECLINED', nextAction: { code: 'SENDER_NEXT' } });
  });

  it('social path: a follow-up only with a new code and new consent, to ANOTHER receiver, once; the receiver never learns the chain', async () => {
    expect(await socialPro.propose(ctx(P.a1, { mfa: true }), { toStructureId: S.B, reasonCodes: ['HOUSING'], previousReferralId: s1 })).toMatchObject({ status: 400, code: 'SAME_RECEIVER' });
    // AUD-120: two concurrent follow-ups of the same referral → exactly one (the check, the insert and the link are one serialised transaction)
    const both = await Promise.all([1, 2].map(() => socialPro.propose(ctx(P.a1, { mfa: true }), { toStructureId: S.C, reasonCodes: ['HOUSING'], previousReferralId: s1 })));
    expect(both.map((x) => x.status).sort(), JSON.stringify(both)).toEqual([201, 409]);
    const p = both.find((x) => x.status === 201);
    expect(p.status, JSON.stringify(p)).toBe(201); s2 = p.referral.id;
    expect(Number((await one(sql`SELECT count(*)::int n FROM "AuditLog" WHERE action = 'SOCIAL_REFERRAL_FOLLOW_UP_PROPOSED' AND details->>'previousReferralId' = ${s1}`)).n)).toBe(1);
    expect(p.code).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
    expect(await socialPro.propose(ctx(P.a1, { mfa: true }), { toStructureId: S.D, reasonCodes: ['HOUSING'], previousReferralId: s1 })).toMatchObject({ status: 409, code: 'FOLLOW_UP_EXISTS' });
    expect((await socialPro.list(ctx(P.c, { mfa: true }), 'inbox')).referrals.map((x) => x.id)).not.toContain(s2);   // nothing reaches C before consent
    await socialCit.claim(CIT.id, p.code);
    expect((await socialCit.decide(CIT.id, { id: s2, decision: 'accept' })).referral.status).toBe('SENT');
    const inbox = (await socialPro.list(ctx(P.c, { mfa: true }), 'inbox')).referrals.find((x) => x.id === s2);
    expect(inbox).toMatchObject({ previousId: null, nextId: null });
    const out = (await socialPro.list(ctx(P.a1, { mfa: true }), 'outbox')).referrals;
    expect(out.find((x) => x.id === s1)).toMatchObject({ nextId: s2, nextAction: null, needsFollowUp: false });
    expect(out.find((x) => x.id === s2)).toMatchObject({ previousId: s1 });
    expect((await socialPro.answer(ctx(P.c, { mfa: true }), s2, 'accept')).referral.status).toBe('ACCEPTED');
    expect((await socialPro.answer(ctx(P.c, { mfa: true }), s2, 'complete')).referral.status).toBe('COMPLETED');
    // no personal narrative in the low-data path: the tables have no free-text column
    const cols = (await db.execute(sql`SELECT column_name AS c FROM information_schema.columns WHERE table_name IN ('SocialReferral', 'SocialReferralEvent') AND data_type IN ('text', 'character varying')`)).rows.map((x) => x.c).sort();
    expect(cols.filter((c) => /message|note|comment|text|body|summary|narrative/i.test(c))).toEqual([]);
  });

  it('social path: overdue → one notice to the receiver AND one to the sender (same claim, never repeated); notices carry no personal data', async () => {
    const p = await socialPro.propose(ctx(P.a1, { mfa: true }), { toStructureId: S.D, reasonCodes: ['EMPLOYMENT'] });
    await socialCit.claim(CIT.id, p.code); await socialCit.decide(CIT.id, { id: p.referral.id, decision: 'accept' });
    notices.length = 0;
    const now = new Date(Date.now() + 11 * day);
    const a = await SR.runSocialReferralTimeouts({ now, notify: async (m) => { notices.push(m); return {}; } }, db);
    expect(a.socialOverdueNotified).toBeGreaterThanOrEqual(1);
    const mine = notices.filter((n) => [S.A, S.D].includes(n.structureId));
    expect(mine.map((n) => n.structureId).sort()).toEqual([S.A, S.D].sort());
    expect(JSON.stringify(notices)).not.toContain(CIT.email);
    notices.length = 0;
    await SR.runSocialReferralTimeouts({ now, notify: async (m) => { notices.push(m); return {}; } }, db);
    expect(notices.filter((n) => [S.A, S.D].includes(n.structureId))).toEqual([]);
    const st = (await L.stalledReferralItems(ctx(P.a1), db, { now })).find((x) => x.referralId === p.referral.id);
    expect(st).toMatchObject({ family: 'social', why: 'NO_ANSWER_IN_WINDOW', next: 'OTHER_ORGANISATION', responsible: { kind: 'OTHER_ORGANISATION' } });
  });

  it('institution visibility: aggregate only — commune codes and masked counts; no id or name of a person, a case or an organisation; no free period', async () => {
    const out = await OM.territoryOutcomeAggregates({ now: new Date(Date.now() + 100 * day) }, db);
    expect(out).toMatchObject({ ok: true, publication: 'DEFINED_NOT_PUBLISHED', ownerGate: 'D2-§6-04' });
    const s = JSON.stringify(out);
    for (const x of [...Object.values(S), CIT.id, CIT.email, DOSSIER, caseA, r1, r2, s1, s2, 'Fixture']) expect(s).not.toContain(x);
    for (const b of out.blocks) for (const c of b.communes) for (const m of OM.TERRITORY_MEASURES) expect(c[m] === null || c[m] >= 5).toBe(true);
    expect(await OM.territoryOutcomeAggregates({ period: 'month' }, db)).toMatchObject({ status: 400, code: 'PERIOD_NOT_OFFERED' });
  });
});
