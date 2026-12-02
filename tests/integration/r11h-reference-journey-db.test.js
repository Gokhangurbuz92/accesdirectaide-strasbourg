/**
 * R11-H — directive 03 §21: the MANDATORY REFERENCE JOURNEY (Strasbourg) on a REAL PostgreSQL (migrations through 0067), walked step by step through the
 * real handlers and services with synthetic data only. Persona: an adult who lost her job, has rent arrears, reads French with difficulty (account language
 * Arabic) and has two children. Every step asserts the DOWNSTREAM STATE and the AUTHORISATION (positive and negative checks), never a page load.
 *
 *   1 discovers ADA · 2 several needs · 3 verified understandable information · 4 services · 5 service and slot · 6 authenticated booking ·
 *   7 automatic eligible allocation, no employee choice · 8 professional reviews the request · 9 first appointment prepared and completed ·
 *   10 accompaniment episode · 11 goals and plan · 12 housing / employment / budget / family actions coordinated · 13 missing documents requested ·
 *   14 external referral prepared and authorised · 15 the receiver does not answer · 16 blocked situation detected · 17 alternative service ·
 *   18 primary professional temporarily unavailable · 19 replacement and continuity · 20 external application refused · 21 next steps and appeal ·
 *   22 report from authorised existing information · 23 internal review · 24 shared and acknowledged (never a signature) · 25 completed actions and the
 *   person's confirmed outcome · 26 unresolved needs stay visible · 27 indicators correct · 28 access, consent and retention enforceable.
 *
 * Time is moved explicitly where the journey needs it (an appointment that has started, a referral past its due date): `now` parameters of the
 * services, or a start time written back into the past for the attended appointment — never a sleep. Gaps of the product are listed in
 * docs/qa/R11_JOURNEY_COVERAGE.md (step 21: no structured, verified appeal-route content per aid; step 13: no secure document upload while the HDS
 * file store is closed). Skipped without DATABASE_URL. Run: ADA_TEST_DB=ada_hfun_journey_test node …/runint2.mjs tests/integration/r11h-reference-journey-db.test.js
 */
import { vi } from 'vitest';
vi.stubEnv('MAILER_PROVIDER', 'test');
vi.stubEnv('MAILER_FROM', 'noreply@example.test');
vi.mock('@sentry/node', () => ({ captureException: vi.fn(), default: { captureException: vi.fn() } }));
vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1'), getRateLimitStatus: vi.fn().mockReturnValue(429) }));
vi.mock('../../api/_utils/pro-rdv-rate-limit.js', () => ({ enforceProRdvRateLimit: vi.fn().mockResolvedValue({ allowed: true }) }));
vi.mock('../../api/_utils/kv.js', () => ({ kv: { incr: async () => 1, expire: async () => 1, get: async () => null, set: async () => 'OK', del: async () => 0 } }));

import crypto from 'node:crypto';
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { DAY, clients, day, ids, mkRes, seedCitizens, seedPros, seedStructure, setBooking } from './helpers/r11d-fixtures.mjs';

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now();
const { S, pro, cit, svc } = ids('r11h', TS);
const V = S('ccas'); const B = S('assoc'); const C = S('bailleur'); const X = S('autre');
const S1 = svc(1, V.id); const S2 = svc(2, V.id); const BS = svc(1, B.id); const CS = svc(1, C.id); const XS = svc(1, X.id);
const ADMIN = pro('admin', V.id, { role: 'STRUCTURE_ADMIN' });
const M1 = pro('1', V.id, { name: 'Conseillère Fictive', job: 'Conseillère en économie sociale et familiale' });
const M2 = pro('2', V.id, { name: 'Collègue Remplaçant' });
const BA = pro('ba', B.id, { role: 'STRUCTURE_ADMIN' }); const CA = pro('ca', C.id, { role: 'STRUCTURE_ADMIN' }); const XA = pro('xa', X.id, { role: 'STRUCTURE_ADMIN' });
const PERSONA = cit('samira'); const OTHER = cit('autre');
const DOSSIER = `r11h-dos-${TS}`; const AIDE = `r11h-aide-${TS}`;
const CANARY = `CANARY-R11H-${TS}`;
const key = () => crypto.randomUUID();
const ctx = (p) => ({ userId: p.id, structureId: p.sid, role: p.role });

describe.skipIf(!hasDatabase)('R11-H reference journey D3 §21 — Strasbourg, job loss + rent arrears + limited French + two children (real DB)', () => {
  let db; let rdv; let auth; let userAuth; let call; let invoke; let H; let R; let L; let OM;
  const state = {};
  const one = async (q) => (await db.execute(q)).rows[0];
  const count = async (q) => Number((await one(q)).n);
  const cookie = (c) => userAuth.buildUserSessionCookie(userAuth.signUserSessionToken({ userId: c.id, email: c.email })).split(';')[0];
  const citizen = async (h, who, url, { method = 'GET', body } = {}) => { const r = mkRes(); await h({ method, url, query: {}, body, headers: { host: 'localhost', cookie: cookie(who) } }, r); return r; };
  const acc = (who, body) => citizen(H.acc, who, '/api/citizen/accompaniments', body ? { method: 'POST', body } : {});
  const cdocs = (who, body) => citizen(H.cdocs, who, '/api/citizen/case-documents', body ? { method: 'POST', body } : {});
  const cw = (p, query) => invoke(H.casework, p, { url: '/api/pro/casework', query });
  const act = (p, body) => invoke(H.casework, p, { method: 'POST', url: '/api/pro/casework', body });
  const dget = (p, query) => invoke(H.docs, p, { url: '/api/pro/case-documents', query });
  const dpost = (p, body) => invoke(H.docs, p, { method: 'POST', url: '/api/pro/case-documents', body });
  const alloc = (p, body) => invoke(H.alloc, p, { method: 'POST', url: '/api/pro/rdv/allocation', body: { op: 'action', idempotencyKey: `k-${Math.random()}`.slice(0, 40), ...body } });
  const slotsOf = (s, service, as, from = day(2), to = day(9)) => call('GET', `structures/${s.slug}/slots`, { query: { serviceId: service, from, to }, as });
  const book = (s, service, as, startAt) => call('POST', 'appointments', { as, body: { structureSlug: s.slug, serviceId: service, startAt, idempotencyKey: `k-${Math.random()}` } });
  const ledger = async (id) => (await db.execute(sql`SELECT * FROM "AppointmentAllocation" WHERE "appointmentId" = ${id} ORDER BY "createdAt"`)).rows;
  const codesOf = (rec) => Object.fromEntries((rec?.candidates || []).map((c) => [c.m, c.codes]));
  const mail = async () => ({ ok: true, provider: 'test' });

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    ({ default: rdv } = await import('../../api/_handlers/rdv.js'));
    auth = await import('../../api/_utils/auth.js'); userAuth = await import('../../api/_utils/user-auth.js');
    ({ call, invoke } = clients({ rdv, userAuth, auth }));
    H = { casework: (await import('../../api/_handlers/pro/casework.js')).default, cases: (await import('../../api/_handlers/pro/cases.js')).default,
      docs: (await import('../../api/_handlers/pro/case-documents.js')).default, alloc: (await import('../../api/_handlers/pro/rdv-allocation.js')).default,
      appts: (await import('../../api/_handlers/pro/appointments/index.js')).default, acc: (await import('../../api/_handlers/citizen/accompaniments.js')).default,
      cdocs: (await import('../../api/_handlers/citizen/case-documents.js')).default };
    R = await import('../../api/_services/referrals.js'); L = await import('../../api/_services/referral-lifecycle.js'); OM = await import('../../api/_services/outcome-metrics.js');
    await seedStructure(db, sql, V, [{ id: S1, name: 'Accueil social' }, { id: S2, name: 'Budget' }]);
    await seedStructure(db, sql, B, [{ id: BS }], { type: 'Association' });
    await seedStructure(db, sql, C, [{ id: CS }], { type: 'Bailleur social' });
    await seedStructure(db, sql, X, [{ id: XS }]);
    await seedPros(db, sql, [ADMIN, M1, M2, BA, CA, XA]);
    await seedCitizens(db, sql, [PERSONA, OTHER]);
    // the persona reads French with difficulty: her account language is Arabic (notices follow it)
    await db.execute(sql`INSERT INTO "CitizenProfile" ("userId", "displayName", "ageBand", "preferredLanguage", "updatedAt") VALUES (${PERSONA.id}, 'Personne fictive', '25-59', 'ar', NOW())`);
    // V: approval of every request, automatic allocation (no nominative choice, no « previous »), M1 alone serves the reception service S1
    await setBooking(db, sql, V.id, { v: 2, confirmation: 'APPROVAL', team: { enabled: true, members: { [M1.id]: { bookable: true, serviceIds: [S1] }, [M2.id]: { bookable: true, serviceIds: [S2] } } },
      allocation: { engine: 'V2', continuity: true, waitlist: true, offerHours: 24 }, publicChoice: { nominative: false, previous: false } });
    await setBooking(db, sql, X.id, { v: 2, confirmation: 'APPROVAL', team: { enabled: true, members: { [XA.id]: { bookable: true, serviceIds: [XS] } } }, allocation: { engine: 'V2' }, publicChoice: { nominative: false, previous: false } });
    // a verified official aid sheet (strict-mode public) and an unverified one (never shown)
    for (const [id, verified] of [[AIDE, true], [`${AIDE}-u`, false]]) {
      await db.execute(sql`INSERT INTO "Aide" (id, slug, titre, statut, launch_eligible, verification_status, verified_by, territory_verified, date_verification, data_origin, source_url, summary_falc, "updatedAt")
        VALUES (${id}, ${id}, ${verified ? 'Fonds de solidarité pour le logement (fiche fictive)' : 'Aide non vérifiée (fictive)'}, 'publie', ${verified}, ${verified ? 'VERIFIED' : 'UNVERIFIED'}, ${verified ? 'qa@example.test' : null},
          ${verified}, ${verified ? new Date() : null}, 'official_import', 'https://www.service-public.gouv.fr/particuliers/vosdroits/F1334', 'Une aide pour payer une dette de loyer. Le Département décide.', NOW())`);
    }
  }, 120000);

  afterAll(async () => { /* disposable ada_hfun_* database (append-only ledgers keep their rows) */ });

  it('steps 1–3: discovers ADA; several needs from her situations; only verified, sourced, plain-language information is public', async () => {
    // 1 — a public, verified organisation of Strasbourg is visible without an account; another tenant's internal settings never leak
    const profile = await call('GET', `structures/${V.slug}/profile`, {});
    expect(profile.statusCode).toBe(200);
    expect(JSON.stringify(profile.body)).not.toMatch(/@example\.test|r11h-p1/);
    // 2 — her three situations exist in the reviewed life-situation reference, each with needs and official Service-Public sheets
    const ref = JSON.parse(fs.readFileSync('data/reference/life-situations.v1.json', 'utf8')).situations;
    const mine = ['perte-emploi', 'loyer-impaye', 'enfants-a-charge'].map((id) => ref.find((x) => x.id === id));
    for (const s of mine) { expect(s, 'situation present').toBeTruthy(); expect(s.needs.length).toBeGreaterThan(0); expect(s.rights.every((r) => /^[FNR]\d+$/.test(r))).toBe(true); }
    expect(new Set(mine.flatMap((s) => s.needs)).size, 'several distinct needs').toBeGreaterThanOrEqual(3);
    const { LIFE_EVENTS, START_PROFILES } = await import('../../src/lib/startProfiles.js');
    expect(LIFE_EVENTS.find((e) => e.id === 'job_loss')?.situation).toBe('perte-emploi');
    expect(START_PROFILES.find((p) => p.id === 'several')?.routes.map((r) => r.to)).toContain('/situation');
    // 3 — strict public mode: the verified sheet is visible with its official source; the unverified one is hidden (never « probably eligible »)
    const { decide } = await import('../../api/lib/publicVisibility.js');
    const rows = (await db.execute(sql`SELECT * FROM "Aide" WHERE id IN (${AIDE}, ${AIDE + '-u'}) ORDER BY id`)).rows;
    expect(decide(rows[0], 'aide', { mode: 'strict' }).visible).toBe(true);
    expect(decide(rows[1], 'aide', { mode: 'strict' })).toMatchObject({ visible: false });
    expect(decide(rows[1], 'aide', { mode: 'strict' }).reasons).toContain('NOT_VERIFIED');
    expect(rows[0].summary_falc).toMatch(/décide/);   // plain language, and the deciding body is named
  });

  it('steps 4–7: services and slots; the booking needs her account; allocation is automatic among eligible members, no employee is chosen or named', async () => {
    const slots = await slotsOf(V, S1, PERSONA);
    expect(slots.statusCode).toBe(200);
    expect(slots.body.slots.length).toBeGreaterThan(0);
    const team = await call('GET', `structures/${V.slug}/team`, { query: { serviceId: S1 }, as: PERSONA });
    expect(team.body.professionals).toEqual([]);   // 7: no nominative choice offered
    expect(JSON.stringify([slots.body, team.body])).not.toMatch(/Conseillère Fictive|r11h-p1/);
    state.slot1 = slots.body.slots[0].startAt;
    // 6 — negative: without a session the booking is refused and nothing is written
    const anon = await call('POST', 'appointments', { body: { structureSlug: V.slug, serviceId: S1, startAt: state.slot1, idempotencyKey: `k-${TS}` } });
    expect([401, 403]).toContain(anon.statusCode);
    const r = await book(V, S1, PERSONA, state.slot1);
    expect(r.statusCode, JSON.stringify(r.body)).toBe(201);
    state.appt1 = r.body.id;
    // 7 — one explainable AUTO record, the only eligible member chosen; the person's view carries neither the record nor the member
    const [rec] = await ledger(state.appt1);
    expect(rec).toMatchObject({ mode: 'AUTO', chosenProUserId: M1.id });
    expect(codesOf(rec)[M2.id]).toContain('SERVICE_NOT_AUTHORISED');
    const mine = await call('GET', 'appointments', { as: PERSONA });
    expect(JSON.stringify(mine.body)).not.toContain(M1.id);
    const item = (mine.body.items || mine.body.appointments || []).find((a) => a.id === state.appt1);
    expect(item?.state, 'a request is not a confirmed appointment').toBe('REQUESTED');
    // AUD-201: Mon Espace says the next appointment is a pending request, not a confirmed appointment
    const { espaceSummary } = await import('../../api/_services/mon-espace.js');
    const { summary: sum } = await espaceSummary(PERSONA.id, db, { isOpen: (c) => c === 'citizen.booking' });
    expect(sum.nextAppointment).toMatchObject({ id: state.appt1, confirmed: false });
  });

  it('step 8: the professional side reviews the request — a language question first (limited French), then acceptance; another tenant cannot act', async () => {
    expect((await alloc(XA, { id: state.appt1, kind: 'ACCEPT' })).statusCode, 'another organisation').toBeGreaterThanOrEqual(403);
    const q = await alloc(ADMIN, { id: state.appt1, kind: 'REQUEST_CLARIFICATION', questionCode: 'CONFIRM_LANGUAGE' });
    expect(q.statusCode, JSON.stringify(q.body)).toBe(200);
    expect((await one(sql`SELECT status FROM "ProAppointment" WHERE id = ${state.appt1}`)).status, 'a question is not a refusal').toBe('clarification_requested');
    expect((await call('POST', `appointments/${state.appt1}/respond`, { as: OTHER, body: { response: 'ACCEPT' } })).statusCode, 'someone else cannot answer').toBe(404);
    expect((await call('POST', `appointments/${state.appt1}/respond`, { as: PERSONA, body: { response: 'ACCEPT' } })).statusCode).toBe(200);
    const ok = await alloc(ADMIN, { id: state.appt1, kind: 'ACCEPT' });
    expect(ok.statusCode, JSON.stringify(ok.body)).toBe(200);
    expect((await one(sql`SELECT status, "createdByProUserId" AS p FROM "ProAppointment" WHERE id = ${state.appt1}`))).toMatchObject({ status: 'confirmed', p: M1.id });
    // the person's notice exists in her language channel, without any free text of the professional
    expect(await count(sql`SELECT count(*)::int AS n FROM "AppointmentNotice" WHERE "appointmentId" = ${state.appt1}`)).toBeGreaterThan(0);
  });

  it('step 9: the first appointment is prepared (confirmed, with its practical details) and completed (attendance only once it has started)', async () => {
    const mine = await call('GET', 'appointments', { as: PERSONA });
    const item = (mine.body.items || mine.body.appointments || []).find((a) => a.id === state.appt1);
    expect(item.state).toBe('CONFIRMED');
    const { appointmentPreparation } = await import('../../src/lib/appointmentPrep.js');
    const prep = appointmentPreparation(item);
    expect(prep).toMatchObject({ upcoming: true, documents: 'not_published' });
    // attendance before the start is refused
    expect((await invoke(H.appts, M1, { method: 'PATCH', url: '/api/pro/appointments', query: { id: state.appt1 }, body: { status: 'done' } })).statusCode).toBe(409);
    // the meeting takes place: its start moves to ten minutes ago (time travel of the fixture), then M1 records the attendance
    await db.execute(sql`UPDATE "ProAppointment" SET "startAt" = NOW() - interval '10 minutes', "endAt" = NOW() + interval '20 minutes' WHERE id = ${state.appt1}`);
    const done = await invoke(H.appts, M1, { method: 'PATCH', url: '/api/pro/appointments', query: { id: state.appt1 }, body: { status: 'done' } });
    expect(done.statusCode, JSON.stringify(done.body)).toBe(200);
    expect((await one(sql`SELECT status FROM "ProAppointment" WHERE id = ${state.appt1}`)).status).toBe('done');
  });

  it('step 10: an accompaniment is proposed at the end of the first meeting and becomes ACTIVE only with her acceptance in Mon Espace', async () => {
    // she shared her dossier (job loss, arrears, two children — coded only) with V before the meeting: the existing consent path (grant)
    await db.execute(sql`INSERT INTO "SharedDiagnostic" (id, "expiresAt", situation, results, "viewCount", "rightsSecretHash", "shareTokenHash", "subjectType", "ownerCitizenId")
      VALUES (${DOSSIER}, NOW() + interval '90 days', ${JSON.stringify({ situations: ['perte-emploi', 'loyer-impaye', 'enfants-a-charge'], children: 2 })}::jsonb, '{}'::jsonb, 0, ${'h' + TS}, ${'t' + TS}, 'GUEST_SHARE', ${PERSONA.id})`);
    await db.execute(sql`INSERT INTO "SharedDossierGrant" (id, "sharedDiagnosticId", "structureId", "grantedByProUserId", "grantedVia") VALUES (${'g-' + TS}, ${DOSSIER}, ${V.id}, ${M1.id}, 'invite')`);
    const c = await (await import('../../api/_services/pro-cases.js')).ensureCase(DOSSIER, ctx(ADMIN), db);
    state.caseId = c.id;
    expect((await invoke(H.cases, ADMIN, { method: 'POST', url: '/api/pro/cases', body: { action: 'assign', id: state.caseId, userId: M1.id } })).statusCode).toBe(200);
    const intake = await act(M1, { action: 'intake', appointmentId: state.appt1, idempotencyKey: key(), channel: 'IN_PERSON', purposeCode: 'HOUSING', nextStep: 'ONGOING_ACCEPTED',
      summary: `Évaluation interne ${CANARY}`, personInChargeId: M1.id, sharedItems: ['MEETING_RECORDS', 'PLAN_AND_GOALS'] });
    expect(intake.statusCode, JSON.stringify(intake.body)).toBe(201);
    expect(intake.body.caseId, 'joins her shared dossier, no duplicate person or case').toBe(state.caseId);
    expect(intake.body.episode).toMatchObject({ kind: 'ONGOING', status: 'PROPOSED' });
    state.episode = intake.body.episode.id;
    expect((await act(M1, { action: 'episode_status', caseId: state.caseId, episodeId: state.episode, status: 'ACTIVE' })).body.error).toBe('CITIZEN_ACCEPTANCE_REQUIRED');
    expect((await acc(OTHER, { action: 'decide', episodeId: state.episode, decision: 'accept' })).statusCode, 'another person').toBe(404);
    expect((await acc(PERSONA, { action: 'decide', episodeId: state.episode, decision: 'accept' })).statusCode).toBe(200);
    expect((await one(sql`SELECT status, "citizenDecision" AS d FROM "ProCaseEpisode" WHERE id = ${state.episode}`))).toMatchObject({ status: 'ACTIVE', d: 'ACCEPTED' });
    expect((await cw(XA, { view: 'sections', id: state.caseId })).statusCode, 'another tenant').toBe(404);
    expect((await cw(M2, { view: 'sections', id: state.caseId })).statusCode, 'a colleague without the case').toBe(404);
  });

  it('steps 11–13: goals per domain, coordinated actions, missing documents requested — the internal meeting summary never reaches her', async () => {
    state.goals = {};
    for (const [dom, label] of [['logement', 'Résorber la dette de loyer'], ['emploi', 'Reprendre un emploi ou une formation'], ['budget', 'Stabiliser le budget du foyer'], ['famille', 'Mode de garde des deux enfants']]) {
      const g = await act(M1, { action: 'goal', caseId: state.caseId, label, status: 'ACTIVE', domainCode: dom, dueAt: new Date(Date.now() + 60 * DAY).toISOString() });
      expect(g.statusCode, JSON.stringify(g.body)).toBe(201);
      state.goals[dom] = g.body.goal.goalKey;
    }
    // 12 — coordinated actions: an intervention, a follow-up of the housing application, a partner follow-up, an action of her own
    expect((await act(M1, { action: 'contact', caseId: state.caseId, channel: 'PHONE', purposeCode: 'HOUSING', occurredAt: new Date().toISOString(), durationMinutes: 15, summary: `Appel bailleur ${CANARY}`, visibility: 'INTERNAL' })).statusCode).toBe(201);
    const t1 = await act(M1, { action: 'task_create', caseId: state.caseId, taskTypeCode: 'DEMARCHE_FOLLOW_UP', dueAt: new Date(Date.now() + 7 * DAY).toISOString(), idempotencyKey: key() });
    expect(t1.statusCode, JSON.stringify(t1.body)).toBe(201);
    state.task1 = t1.body.task;
    expect((await act(M1, { action: 'task_create', caseId: state.caseId, taskTypeCode: 'PARTNER_FOLLOW_UP', dueAt: new Date(Date.now() + 10 * DAY).toISOString(), idempotencyKey: key() })).statusCode).toBe(201);
    // 13 — the documents she must bring: a task of HER OWN in her space (no document body travels in a notice; the file store stays closed in the LAB)
    const docTask = await act(M1, { action: 'task_create', caseId: state.caseId, taskTypeCode: 'DOCUMENT_REQUEST', assigneeKind: 'CITIZEN', dueAt: new Date(Date.now() + 5 * DAY).toISOString() });
    expect(docTask.statusCode, JSON.stringify(docTask.body)).toBe(201);
    state.docTask = docTask.body.task.id;
    const view = await acc(PERSONA);
    const mineAcc = view.body.accompaniments.find((a) => a.caseId === state.caseId);
    expect(mineAcc.tasks.map((t) => t.id)).toContain(state.docTask);
    expect(mineAcc.goals.length).toBe(4);
    expect(JSON.stringify(view.body)).not.toContain(CANARY);
    expect((await acc(OTHER)).body.accompaniments.find((a) => a.caseId === state.caseId), 'isolation between people').toBeUndefined();
    const s = await cw(M1, { view: 'sections', id: state.caseId });
    expect(s.statusCode).toBe(200);
    expect(new Set(s.body.sections.plan.goals.map((g) => g.domainCode))).toEqual(new Set(['logement', 'emploi', 'budget', 'famille']));
  });

  it('steps 14–16: a referral to a housing association, authorised by her; the receiver never answers → overdue, then EXPIRED (not a refusal) and a blocked situation', async () => {
    const p = await R.propose(ctx(M1), { caseId: state.caseId, toStructureId: B.id, reasonCode: 'HOUSING', idempotencyKey: key() }, { db, sendMail: mail });
    expect(p.status, JSON.stringify(p)).toBe(201);
    state.r1 = p.referral.id;
    expect(p.referral.status).toBe('PENDING_CITIZEN');
    expect((await R.getReferral(ctx(BA), state.r1, db)).status, 'nothing reaches the receiver before her consent').toBe(404);
    expect(await count(sql`SELECT count(*)::int AS n FROM "SharedDossierGrant" WHERE "sharedDiagnosticId" = ${DOSSIER} AND "structureId" = ${B.id}`)).toBe(0);
    expect((await R.citizenDecide(OTHER.id, state.r1, true, db)).status, 'only she decides').toBe(404);
    expect((await R.citizenDecide(PERSONA.id, state.r1, true, db)).referral.status).toBe('SENT');
    expect(await count(sql`SELECT count(*)::int AS n FROM "SharedDossierGrant" WHERE "sharedDiagnosticId" = ${DOSSIER} AND "structureId" = ${B.id} AND "revokedAt" IS NULL`)).toBe(1);
    // a referral is not an appointment: no appointment exists at B for her
    expect(await count(sql`SELECT count(*)::int AS n FROM "ProAppointment" WHERE "structureId" = ${B.id} AND "citizenUserId" = ${PERSONA.id}`)).toBe(0);
    // 15 — no answer: the cron notices the overdue referral once, then expires it and closes the receiver's access
    const due = new Date((await one(sql`SELECT "dueAt" FROM "Referral" WHERE id = ${state.r1}`)).dueAt);
    const s1 = await R.runReferralTimeouts({ now: new Date(due.getTime() + DAY), sendMail: mail, notifyImpl: async () => ({ inApp: 1 }) }, db);
    expect(s1.overdueNotified).toBeGreaterThanOrEqual(1);
    expect((await one(sql`SELECT status FROM "Referral" WHERE id = ${state.r1}`)).status).toBe('SENT');
    state.later = new Date(due.getTime() + 16 * DAY);
    await R.runReferralTimeouts({ now: state.later, sendMail: mail, notifyImpl: async () => ({ inApp: 1 }) }, db);
    expect((await one(sql`SELECT status FROM "Referral" WHERE id = ${state.r1}`)).status, 'an unanswered referral expires; it is never recorded as a refusal').toBe('EXPIRED');
    expect(await count(sql`SELECT count(*)::int AS n FROM "SharedDossierGrant" WHERE "sharedDiagnosticId" = ${DOSSIER} AND "structureId" = ${B.id} AND "revokedAt" IS NULL`)).toBe(0);
    // 16 — the blocked situation is visible to the sender, with who is next; another tenant sees nothing
    const items = await L.stalledReferralItems(ctx(M1), db, { now: new Date(state.later.getTime() + 15 * DAY) });
    const it1 = items.find((x) => x.referralId === state.r1);
    expect(it1, JSON.stringify(items)).toMatchObject({ what: 'REFERRAL', side: 'SENDER', next: 'OUR_ORGANISATION' });
    expect(await L.stalledReferralItems(ctx(XA), db, { now: state.later })).toEqual([]);
    const mine = (await R.citizenList(PERSONA.id, db)).referrals.find((x) => x.id === state.r1);
    expect(mine.status).toBe('EXPIRED');
  });

  it('step 17: an alternative service — a NEW referral to an eligible receiver, linked to the expired one, only with her new consent; acknowledged and accepted', async () => {
    const p = await R.propose(ctx(M1), { caseId: state.caseId, toStructureId: C.id, reasonCode: 'HOUSING', previousReferralId: state.r1, idempotencyKey: key() }, { db, sendMail: mail });
    expect(p.status, JSON.stringify(p)).toBe(201);
    state.r2 = p.referral.id;
    expect(p.referral).toMatchObject({ status: 'PENDING_CITIZEN', previousId: state.r1 });
    expect(await count(sql`SELECT count(*)::int AS n FROM "SharedDossierGrant" WHERE "sharedDiagnosticId" = ${DOSSIER} AND "structureId" = ${C.id}`), 'nothing shared before consent').toBe(0);
    expect((await R.citizenDecide(PERSONA.id, state.r2, true, db)).referral.status).toBe('SENT');
    expect((await R.act(ctx(CA), state.r2, 'acknowledge', {}, { db, sendMail: mail })).ok).toBe(true);
    expect((await R.act(ctx(CA), state.r2, 'accept', {}, { db, sendMail: mail })).referral.status).toBe('ACCEPTED');
    expect((await R.act(ctx(XA), state.r2, 'accept', {}, { db, sendMail: mail })).status, 'another tenant').toBe(404);
  });

  it('steps 18–19: her professional is absent; a colleague covers the follow-up booking (replacement window); the case is NOT transferred until a manager assigns it', async () => {
    const target = day(4);
    const slots = await slotsOf(V, S1, PERSONA, target, target);
    expect(slots.body.slots.length).toBeGreaterThan(0);
    const startAt = new Date(slots.body.slots[0].startAt);
    const from = new Date(startAt.getTime() - 2 * 3600e3); const to = new Date(startAt.getTime() + 6 * 3600e3);
    await db.execute(sql`INSERT INTO "ProTimeOff" (id, "structureId", "proUserId", "startAt", "endAt", reason, "updatedAt") VALUES (${'off-' + TS}, ${V.id}, ${M1.id}, ${from}, ${to}, 'absence', NOW())`);
    await db.execute(sql`INSERT INTO "OrgUnit" (id, "structureId", kind, name, "updatedAt") VALUES (${'u-' + TS}, ${V.id}, 'TEAM', 'Accueil', NOW())`);
    await db.execute(sql`INSERT INTO "OrgUnitMember" (id, "structureId", "orgUnitId", "proUserId", "assignmentKind", "replacesProUserId", "validFrom", "validTo", "updatedAt")
      VALUES (${'um-' + TS}, ${V.id}, ${'u-' + TS}, ${M2.id}, 'REPLACEMENT', ${M1.id}, ${from}, ${to}, NOW())`);
    const again = await slotsOf(V, S1, PERSONA, target, target);
    const r = await book(V, S1, PERSONA, again.body.slots[0].startAt);
    expect(r.statusCode, JSON.stringify(r.body)).toBe(201);
    state.appt2 = r.body.id;
    const [rec] = await ledger(state.appt2);
    expect(rec.chosenProUserId).toBe(M2.id);
    expect(codesOf(rec)[M2.id]).toContain('REPLACEMENT_COVER');
    expect(codesOf(rec)[M1.id]).toContain('ABSENT');
    expect((await alloc(ADMIN, { id: state.appt2, kind: 'ACCEPT' })).statusCode).toBe(200);
    // continuity of the case: no automatic transfer of a confidential file — M2 cannot open it until the manager assigns it explicitly
    expect((await one(sql`SELECT "assigneeProUserId" AS a FROM "ProCase" WHERE id = ${state.caseId}`)).a).toBe(M1.id);
    expect((await cw(M2, { view: 'sections', id: state.caseId })).statusCode).toBe(404);
    expect((await invoke(H.cases, M2, { method: 'POST', url: '/api/pro/cases', body: { action: 'assign', id: state.caseId, userId: M2.id } })).statusCode, 'a member cannot take a colleague’s case').toBeGreaterThanOrEqual(403);
    expect((await invoke(H.cases, ADMIN, { method: 'POST', url: '/api/pro/cases', body: { action: 'assign', id: state.caseId, userId: M2.id } })).statusCode).toBe(200);
    expect((await cw(M2, { view: 'sections', id: state.caseId })).statusCode).toBe(200);
    expect((await one(sql`SELECT status FROM "ProCaseEpisode" WHERE id = ${state.episode}`)).status, 'the accompaniment continues').toBe('ACTIVE');
  });

  it('steps 20–21: her housing-aid application is refused by the deciding body; the next steps are recorded (appeal in progress, dated follow-up) on the official sheet', async () => {
    expect((await act(M2, { action: 'demarche', caseId: state.caseId, catalogue: 'aide', refId: AIDE, valueCode: 'SUBMITTED_WITH_HELP' })).statusCode).toBe(201);
    const refused = await act(M2, { action: 'demarche', caseId: state.caseId, catalogue: 'aide', refId: AIDE, dimension: 'OFFICIAL_RESPONSE', valueCode: 'REFUSED' });
    expect(refused.statusCode, JSON.stringify(refused.body)).toBe(201);
    expect((await act(M2, { action: 'demarche', caseId: state.caseId, catalogue: 'aide', refId: `${AIDE}-nope`, valueCode: 'SUBMITTED_WITH_HELP' })).body.error).toBe('INVALID_REFERENCE');
    expect((await act(M2, { action: 'demarche', caseId: state.caseId, catalogue: 'aide', refId: AIDE, valueCode: 'APPEAL_IN_PROGRESS' })).statusCode).toBe(201);
    expect((await act(M2, { action: 'task_create', caseId: state.caseId, taskTypeCode: 'DEMARCHE_FOLLOW_UP', dueAt: new Date(Date.now() + 14 * DAY).toISOString(), idempotencyKey: key() })).statusCode).toBe(201);
    const obs = (await db.execute(sql`SELECT dimension, "valueCode", "sourceRef", source FROM "OutcomeObservation" WHERE "caseId" = ${state.caseId} AND "sourceRef" = ${'aide:' + AIDE} ORDER BY "createdAt"`)).rows;
    expect(obs.map((o) => `${o.dimension}:${o.valueCode}`)).toEqual(['APPLICATION:SUBMITTED_WITH_HELP', 'OFFICIAL_RESPONSE:REFUSED', 'APPLICATION:APPEAL_IN_PROGRESS']);
    expect(obs.every((o) => o.source === 'PROFESSIONAL'), 'known to the professional — not a verified decision of the body').toBe(true);
    // the sheet it points to is the verified official one (its source is shown with it)
    expect((await one(sql`SELECT source_url, verification_status FROM "Aide" WHERE id = ${AIDE}`))).toMatchObject({ verification_status: 'VERIFIED' });
  });

  it('steps 22–24: a report from authorised existing information, internal review (never by its author), shared with her and acknowledged — never a signature', async () => {
    expect((await dpost(ADMIN, { action: 'trames_admin', op: 'review_required', key: 'bilan_intermediaire', value: true })).statusCode).toBe(200);
    const c = await dpost(M2, { action: 'create', caseId: state.caseId, templateKey: 'bilan_intermediaire', audience: 'CITIZEN', language: 'fr', idempotencyKey: key() });
    expect(c.statusCode, JSON.stringify(c.body)).toBe(201);
    state.version = c.body.versionId;
    expect((await dpost(XA, { action: 'create', caseId: state.caseId, templateKey: 'bilan_intermediaire', audience: 'CITIZEN', idempotencyKey: key() })).statusCode, 'another tenant').toBe(404);
    const v = await dget(M2, { view: 'version', id: state.version });
    expect(v.statusCode).toBe(200);
    const body = JSON.stringify(v.body.body);
    expect(body, 'prefilled from the plan').toContain('Résorber la dette de loyer');
    expect(body, 'the internal meeting summary is never prefilled into a shared document').not.toContain(CANARY);
    const save = await dpost(M2, { action: 'save_draft', versionId: state.version, expectedUpdatedAt: v.body.version.updatedAt, answers: { document_date: { value: new Date().toISOString().slice(0, 10) }, progress_summary: { value: 'Dossier logement déposé ; refus reçu ; recours en cours.' } } });
    expect(save.statusCode, JSON.stringify(save.body)).toBe(200);
    expect((await dpost(M2, { action: 'finalise', versionId: state.version, acknowledgeStale: true })).body.error).toBe('REVIEW_REQUIRED');
    expect((await dpost(M2, { action: 'submit_review', versionId: state.version })).statusCode).toBe(200);
    expect((await dpost(M2, { action: 'review', versionId: state.version, decision: 'approve' })).body.error).toBe('SELF_REVIEW');
    expect((await dpost(ADMIN, { action: 'review', versionId: state.version, decision: 'approve' })).statusCode).toBe(200);
    const f = await dpost(M2, { action: 'finalise', versionId: state.version, acknowledgeStale: true });
    expect(f.statusCode, JSON.stringify(f.body)).toBe(200);
    expect(f.body.contentSha256).toMatch(/^[0-9a-f]{64}$/);
    // 24 — shared with her (purpose + expiry), she opens it, then acknowledges receipt
    const sh = await dpost(M2, { action: 'share', versionId: state.version, purposeCode: 'FOR_YOUR_RECORDS', expiresInDays: 30 });
    expect(sh.statusCode, JSON.stringify(sh.body)).toBe(201);
    state.share = sh.body.shareId;
    expect((await cdocs(OTHER, { action: 'open', requestId: state.share })).statusCode, 'another person').toBe(404);
    const op = await cdocs(PERSONA, { action: 'open', requestId: state.share });
    expect(op.statusCode, JSON.stringify(op.body)).toBe(200);
    expect(op.body.statement.notice).toMatch(/pas une signature électronique/);
    const ack = await cdocs(PERSONA, { action: 'acknowledge', requestId: state.share, nonce: op.body.nonce, contentSha256: op.body.document.contentSha256, confirm: true });
    expect(ack.statusCode, JSON.stringify(ack.body)).toBe(200);
    expect(ack.body.receipt).toMatchObject({ evidenceLevel: 'NATIVE_ACKNOWLEDGEMENT', notASignature: true, intent: 'ACKNOWLEDGE_RECEIPT' });
    expect((await cdocs(PERSONA, { action: 'acknowledge', requestId: state.share, nonce: op.body.nonce, contentSha256: op.body.document.contentSha256, confirm: true })).statusCode, 'once').toBeGreaterThanOrEqual(400);
  });

  it('steps 25–26: completed actions and her own confirmed outcome are recorded side by side; a done task is not a resolved need; open needs stay visible', async () => {
    expect((await acc(PERSONA, { action: 'task', taskId: state.docTask, done: true })).statusCode).toBe(200);
    expect((await act(M2, { action: 'task_update', taskId: state.task1.id, status: 'DONE' })).statusCode).toBe(200);
    // the professional marks the employment goal met; she says « partly » — both statements stay
    const g = await act(M2, { action: 'goal', caseId: state.caseId, goalKey: state.goals.emploi, status: 'MET', expectedVersion: 1 });
    expect(g.statusCode, JSON.stringify(g.body)).toBe(201);
    const conf = await acc(PERSONA, { action: 'confirm', caseId: state.caseId, dimension: 'GOAL_ACHIEVEMENT', goalKey: state.goals.emploi, valueCode: 'PARTLY_ACHIEVED' });
    expect(conf.statusCode, JSON.stringify(conf.body)).toBe(201);
    expect((await acc(OTHER, { action: 'confirm', caseId: state.caseId, dimension: 'GOAL_ACHIEVEMENT', goalKey: state.goals.emploi, valueCode: 'ACHIEVED' })).statusCode).toBe(404);
    expect(await count(sql`SELECT count(*)::int AS n FROM "OutcomeObservation" WHERE "caseId" = ${state.caseId} AND "goalKey" = ${state.goals.emploi} AND source = 'CITIZEN' AND "valueCode" = 'PARTLY_ACHIEVED'`)).toBe(1);
    // 26 — completed tasks did not close any need: housing, budget and family goals are still open and listed
    const s = await cw(M2, { view: 'sections', id: state.caseId });
    const open = s.body.sections.plan.goals.filter((x) => !['MET', 'PARTIALLY_MET', 'NOT_MET', 'ABANDONED'].includes(x.status)).map((x) => x.domainCode);
    expect(new Set(open)).toEqual(new Set(['logement', 'budget', 'famille']));
    expect((await acc(PERSONA)).body.accompaniments.find((a) => a.caseId === state.caseId).goals.filter((x) => x.status === 'ACTIVE').length).toBe(3);
  });

  it('step 27: the organisation indicators count what happened — a refused or pending request is never a « past appointment »; no person-level figure', async () => {
    // owner decision 02/12/2026 (docs/adr/R11-outcomes-metrics-referral-lifecycle.md §9): the running month is protected like an export (k = 5 DISTINCT
    // people per cell, totals included); the totals of a COMPLETE period stay the structure's own counts. The AUD-202 regression is therefore read on
    // the current month seen as complete (now = its start + 32 days), before the request and after its refusal: it adds a received request, never a
    // past appointment, and changes no attendance figure.
    const running = OM.pilotagePeriod('month_to_date', new Date());
    const asComplete = (who) => OM.structurePilotage(ctx(who), { period: 'month' }, { db, now: new Date(running.from.getTime() + 32 * 86400000) });
    const val = (p, id) => p.rows.find((r) => r.id === id).value;
    const ATT = ['att.appointments_past', 'att.attended', 'att.no_show', 'att.not_recorded'];
    const before = await asComplete(ADMIN);
    expect(before.ok !== false, JSON.stringify(before).slice(0, 300)).toBe(true);
    expect(before.period).toMatchObject({ kind: 'month', complete: true });
    expect(new Date(before.period.from).getTime()).toBe(running.from.getTime());
    // another person's request at V, refused with an explanation and moved into the past (AUD-202 regression: it must not count as an appointment)
    const s = await slotsOf(V, S1, OTHER, day(5), day(6));
    const rq = await book(V, S1, OTHER, s.body.slots[0].startAt);
    expect(rq.statusCode).toBe(201);
    const ref = await alloc(ADMIN, { id: rq.body.id, kind: 'REFUSE', reasonCode: 'NO_CAPACITY', citizenExplanationCode: 'NO_CAPACITY_LATER' });
    expect(ref.statusCode, JSON.stringify(ref.body)).toBe(200);
    await db.execute(sql`UPDATE "ProAppointment" SET "startAt" = NOW() - interval '5 minutes', "endAt" = NOW() + interval '25 minutes' WHERE id = ${rq.body.id}`);
    const after = await asComplete(ADMIN);
    for (const id of ATT) expect(val(after, id), `${id}: a refused request is never a « past appointment »`).toBe(val(before, id));
    expect(val(after, 'att.attended'), 'the attended appointment').toBeGreaterThanOrEqual(1);
    expect(val(after, 'req.received')).toBe(val(before, 'req.received') + 1);
    expect(val(after, 'req.received')).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(after)).not.toMatch(/r11h-csamira|@example\.test/);
    // the running month: one person per cell → every attendance figure withheld, never shown as a small number
    const pil = await OM.structurePilotage(ctx(ADMIN), { period: 'month_to_date' }, { db, now: new Date() });
    expect(pil.ok !== false, JSON.stringify(pil).slice(0, 300)).toBe(true);
    expect(pil.protection).toMatchObject({ runningPeriodProtected: true, smallCellDistinctPeople: 5 });
    for (const id of ATT) expect(pil.rows.find((r) => r.id === id), id).toMatchObject({ value: null, withheldBelow: 5 });
    expect(JSON.stringify(pil)).not.toMatch(/r11h-csamira|@example\.test/);
    expect((await OM.structurePilotage(ctx(M2), { period: 'month' }, { db })).status, 'managers only').toBe(403);
    const other = await asComplete(XA);
    expect(val(other, 'att.attended'), 'another tenant counts its own only').toBe(0);
  });

  it('step 28: her rights hold throughout — withdrawing the receiver’s access ends the referral; a withdrawn share is closed; closing the accompaniment keeps history', async () => {
    // consent withdrawn for C: the grant ends and the live referral is cancelled in the same transaction (the dossier-grants « revoke » path)
    const closed = await db.transaction(async (tx) => {
      await tx.execute(sql`UPDATE "SharedDossierGrant" SET "revokedAt" = NOW() WHERE "sharedDiagnosticId" = ${DOSSIER} AND "structureId" = ${C.id} AND "revokedAt" IS NULL`);
      return R.closeForWithdrawnAccess(tx, DOSSIER, C.id, PERSONA.id);
    });
    expect(closed.map((x) => x.id)).toContain(state.r2);
    expect((await one(sql`SELECT status, outcome FROM "Referral" WHERE id = ${state.r2}`))).toMatchObject({ status: 'CANCELLED', outcome: 'CITIZEN_WITHDREW' });
    expect((await R.act(ctx(CA), state.r2, 'complete', { outcome: 'SUPPORT_COMPLETED' }, { db, sendMail: mail })).ok, 'the receiver can no longer act').not.toBe(true);
    // the share is withdrawn: her future access is closed and explained
    const w = await dpost(M2, { action: 'withdraw_share', versionId: state.version, reasonCode: 'SENT_BY_MISTAKE' });
    expect(w.statusCode, JSON.stringify(w.body)).toBe(200);
    expect((await cdocs(PERSONA, { action: 'open', requestId: state.share })).statusCode).toBe(410);
    // closing the accompaniment: coded reason, explicit UNKNOWN per goal, the case closes; reopening would be a NEW episode (history kept, AUD-007)
    const close = await act(M2, { action: 'episode_close', caseId: state.caseId, episodeId: state.episode, reasonCode: 'GOALS_PARTLY_MET', goals: [] });
    expect(close.statusCode, JSON.stringify(close.body)).toBe(200);
    expect((await one(sql`SELECT status FROM "ProCase" WHERE id = ${state.caseId}`)).status).toBe('CLOSED');
    expect(await count(sql`SELECT count(*)::int AS n FROM "OutcomeObservation" WHERE "episodeId" = ${state.episode} AND dimension = 'GOAL_ACHIEVEMENT' AND "valueCode" = 'UNKNOWN'`)).toBeGreaterThanOrEqual(3);
    expect(await count(sql`SELECT count(*)::int AS n FROM "OutcomeObservation" WHERE "caseId" = ${state.caseId} AND source = 'CITIZEN'`), 'her statement survives the closure').toBe(1);
    // nothing of her case reached another tenant at any point; the internal canary is never stored in clear
    expect((await cw(XA, { view: 'sections', id: state.caseId })).statusCode).toBe(404);
    expect(await count(sql`SELECT count(*)::int AS n FROM "ProCaseContact" WHERE "caseId" = ${state.caseId} AND "summarySealed" LIKE ${'%' + CANARY + '%'}`)).toBe(0);
    // B (expired, never answered) and C (access withdrawn) keep the referral's state and dates only: no dossier, no free text about her
    for (const [who, id] of [[BA, state.r1], [CA, state.r2]]) {
      const g = await R.getReferral(ctx(who), id, db);
      expect(g.status).toBe(200);
      expect(g.referral.dossierId, 'no access to her dossier any more').toBeNull();
    }
  });
});
