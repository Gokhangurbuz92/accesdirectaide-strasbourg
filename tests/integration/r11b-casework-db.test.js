/**
 * R11 phase B on REAL PostgreSQL (migrations through 0066), through the real handlers (pro/casework, pro/cases, pro/team, citizen/accompaniments) with
 * synthetic organisations A and B, members (admin, pro1, pro2 of A; pro of B), people with verified accounts, appointments and a shared dossier.
 * Directive 01 §13 acceptance scenarios 1–3 (adapted to the gates: the LAB runs the « sealed-row » narrative mode):
 *   1. a one-off help never becomes an accompaniment; retries / a second booking never duplicate a person, a case or a live episode; a proposal accepted in
 *      Mon Espace becomes an ACTIVE episode visible in both views; a refusal or a withdrawal touches nothing else; two organisations are isolated;
 *      concurrent intakes give one anchor.
 *   2. plan (versioned goals, the person's disagreement kept), interventions with an addendum, démarche with a manual status, tasks (dependency,
 *      recurrence, optimistic concurrency), closure with explicit UNKNOWN outcomes, reopening as a new linked episode (AUD-007), triage label (AUD-009).
 *   3. tenant A vs B, assignment, team view, restricted processing, revoked grant, departed staff (AUD-006: no transfer, hand-over tasks), M14 request
 *      confidential to administrators; organisation closure of the 0066 children; refused answers and stored rows never carry the narrative canary.
 * Skipped without DATABASE_URL.
 */
import crypto from 'node:crypto';
import { vi, afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';

vi.mock('../../api/_utils/pro-rdv-rate-limit.js', () => ({ enforceProRdvRateLimit: vi.fn().mockResolvedValue({ allowed: true }) }));
vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1'), getRateLimitStatus: vi.fn().mockReturnValue(429) }));

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now().toString(36);
const CANARY = `CANARY-R11B-${TS}`;
const S = { A: `r11b-A-${TS}`, B: `r11b-B-${TS}` };
const P = { admin: { id: `r11b-adm-${TS}`, st: S.A, role: 'STRUCTURE_ADMIN' }, pro1: { id: `r11b-p1-${TS}`, st: S.A, role: 'PRO' }, pro2: { id: `r11b-p2-${TS}`, st: S.A, role: 'PRO' },
  b: { id: `r11b-b-${TS}`, st: S.B, role: 'PRO' } };
const CIT = { id: `r11b-cit-${TS}`, email: `r11b-cit-${TS}@example.test` };
const CIT2 = { id: `r11b-cit2-${TS}`, email: `r11b-cit2-${TS}@example.test` };
const CIT3 = { id: `r11b-cit3-${TS}`, email: `r11b-cit3-${TS}@example.test` };
const SVC = { A: `r11b-sa-${TS}`, B: `r11b-sb-${TS}` };
const APPT = { a1: `r11b-a1-${TS}`, a2: `r11b-a2-${TS}`, guest: `r11b-ag-${TS}`, b1: `r11b-b1-${TS}`, c1: `r11b-c1-${TS}`, c2: `r11b-c2-${TS}` };
const DOSSIER2 = `r11b-dos2-${TS}`;
const key = () => crypto.randomUUID();
const mk = () => ({ statusCode: 200, body: null, headers: {}, status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; }, send(d) { this.body = d; return this; }, setHeader(k, v) { this.headers[k] = v; }, end() { return this; } });

describe.skipIf(!hasDatabase)('R11 phase B — case work core (real DB, two organisations)', () => {
  let db, auth, userAuth, H;
  const tok = (p) => auth.signProToken({ id: p.id, email: `${p.id}@example.test`, structureId: p.st, role: p.role });
  const pro = async (h, p, { method = 'GET', query = {}, body, url = '/api/pro/x' } = {}) => { const r = mk(); await h({ method, url, query, body, headers: { host: 'localhost', authorization: `Bearer ${tok(p)}` } }, r); return r; };
  const cw = (p, query) => pro(H.casework, p, { query });
  const act = (p, body) => pro(H.casework, p, { method: 'POST', body });
  const cit = async (who, { method = 'GET', body } = {}) => { const r = mk(); const c = userAuth.buildUserSessionCookie(userAuth.signUserSessionToken({ userId: who.id, email: who.email })).split(';')[0];
    await H.acc({ method, url: '/api/citizen/accompaniments', query: {}, body, headers: { host: 'localhost', cookie: c } }, r); return r; };
  const one = async (q) => (await db.execute(q)).rows[0];
  const count = async (q) => Number((await one(q)).n);
  let caseA; let followUp;

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    auth = await import('../../api/_utils/auth.js'); userAuth = await import('../../api/_utils/user-auth.js');
    H = { casework: (await import('../../api/_handlers/pro/casework.js')).default, cases: (await import('../../api/_handlers/pro/cases.js')).default,
      team: (await import('../../api/_handlers/pro/team.js')).default, acc: (await import('../../api/_handlers/citizen/accompaniments.js')).default };
    for (const id of [S.A, S.B]) {
      await db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, verification_status, "updatedAt", "createdAt")
        VALUES (${id}, ${'Org ' + id}, ${id}, 'association', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['tout_public'], ARRAY['social'], 'actif', 'VERIFIED', NOW(), NOW())`);
    }
    for (const p of Object.values(P)) await db.execute(sql`INSERT INTO "ProUser" (id, email, password_hash, role, status, "structureId", "notificationEmailEnabled", "updatedAt") VALUES (${p.id}, ${p.id + '@example.test'}, 'x', ${p.role}, 'active', ${p.st}, false, NOW())`);
    for (const c of [CIT, CIT2, CIT3]) await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES (${c.id}, ${c.email}, 'x', NOW(), NOW())`);
    for (const [st, svc] of [[S.A, SVC.A], [S.B, SVC.B]]) await db.execute(sql`INSERT INTO "ProRdvService" (id, "structureId", name, "durationMinutes", "updatedAt") VALUES (${svc}, ${st}, 'Accueil', 30, NOW())`);
    const appt = (id, st, svc, citizen, days) => db.execute(sql`INSERT INTO "ProAppointment" (id, "structureId", "serviceId", "startAt", "endAt", status, "beneficiaryName", "createdByProUserId", "citizenUserId", "updatedAt")
      VALUES (${id}, ${st}, ${svc}, NOW() + make_interval(days => ${days}), NOW() + make_interval(days => ${days}) + interval '30 minutes', 'confirmed', 'Camille Exemple', NULL, ${citizen}, NOW())`);
    await appt(APPT.a1, S.A, SVC.A, CIT.id, -1); await appt(APPT.a2, S.A, SVC.A, CIT.id, 2); await appt(APPT.guest, S.A, SVC.A, null, -1); await appt(APPT.b1, S.B, SVC.B, CIT.id, -1);
    await appt(APPT.c1, S.A, SVC.A, CIT3.id, -1); await appt(APPT.c2, S.A, SVC.A, CIT3.id, -2);
    // a dossier CIT2 shared with A (the existing grant path: syncQueue triage)
    await db.execute(sql`INSERT INTO "SharedDiagnostic" (id, "expiresAt", situation, results, "viewCount", "rightsSecretHash", "shareTokenHash", "subjectType", "ownerCitizenId") VALUES (${DOSSIER2}, NOW() + interval '30 days', '{}'::jsonb, '{}'::jsonb, 0, ${'h' + TS}, ${'t' + TS}, 'GUEST_SHARE', ${CIT2.id})`);
    await db.execute(sql`INSERT INTO "SharedDossierGrant" (id, "sharedDiagnosticId", "structureId", "grantedByProUserId", "grantedVia") VALUES (${'g-' + TS}, ${DOSSIER2}, ${S.A}, ${P.pro1.id}, 'invite')`);
    process.env.MAILER_PROVIDER = 'test'; process.env.MAILER_FROM = 'qa@example.test';
  }, 60000);

  afterAll(async () => {
    if (!db) return;
    await db.execute(sql`DELETE FROM "SharedDiagnostic" WHERE "ownerCitizenId" IN (${CIT.id}, ${CIT2.id}, ${CIT3.id})`);
    await db.execute(sql`DELETE FROM "DSRRequest" WHERE "subjectId" IN (${CIT.id}, ${CIT2.id}, ${CIT3.id})`).catch(() => {});
    for (const st of [S.A, S.B]) {
      await db.execute(sql`DELETE FROM "ProNotification" WHERE "structureId" = ${st}`);
      await db.execute(sql`DELETE FROM "ProAuditLog" WHERE "structureId" = ${st}`).catch(() => {});
      await db.execute(sql`DELETE FROM "ProAppointment" WHERE "structureId" = ${st}`);
      await db.execute(sql`DELETE FROM "ProRdvService" WHERE "structureId" = ${st}`);
      await db.execute(sql`DELETE FROM "ProTask" WHERE "structureId" = ${st}`);
      await db.execute(sql`DELETE FROM "ProUser" WHERE "structureId" = ${st}`);
    }
    await db.execute(sql`DELETE FROM "Structure" WHERE id IN (${S.A}, ${S.B})`);
    await db.execute(sql`DELETE FROM "CitizenUser" WHERE id IN (${CIT.id}, ${CIT2.id}, ${CIT3.id})`);
  });

  it('1a. intake of a one-off help: a closed ONE_OFF episode, never an accompaniment; a retry and a second intake on the same appointment are replays', async () => {
    const st = await cw(P.pro1, { view: 'intake', appointment: APPT.a1 });
    expect(st.statusCode, JSON.stringify(st.body)).toBe(200);
    expect(st.body.appointment.hasAccount).toBe(true); expect(st.body.intake).toBeNull(); expect(st.body.candidates).toEqual([]); expect(st.body.narrative).toBe('sealed-row');
    const k = key();
    const body = { action: 'intake', appointmentId: APPT.a1, idempotencyKey: k, channel: 'IN_PERSON', purposeCode: 'ADMIN_HELP', summary: `Aide pour un formulaire ${CANARY}`, nextStep: 'ONE_OFF_INTERVENTION' };
    const out = await act(P.pro1, body);
    expect(out.statusCode, JSON.stringify(out.body)).toBe(201);
    expect(out.body.episode).toMatchObject({ kind: 'ONE_OFF', status: 'CLOSED', closureReasonCode: 'ONE_OFF_DONE', nextStepCode: 'ONE_OFF_INTERVENTION' });
    caseA = out.body.caseId;
    const again = await act(P.pro1, body);
    expect(again.statusCode).toBe(200); expect(again.body).toMatchObject({ replay: true, caseId: caseA });
    const other = await act(P.pro1, { ...body, idempotencyKey: key(), nextStep: 'INFORMATION_ONLY' });
    expect(other.body).toMatchObject({ replay: true, caseId: caseA });
    expect(await count(sql`SELECT count(*)::int n FROM "ProCaseEpisode" WHERE "caseId" = ${caseA}`)).toBe(1);
    expect(await count(sql`SELECT count(*)::int n FROM "ProCaseContact" WHERE "caseId" = ${caseA}`)).toBe(1);
    expect((await one(sql`SELECT status FROM "ProCase" WHERE id = ${caseA}`)).status).toBe('CLOSED');
    const anchor = await one(sql`SELECT d."subjectType", d."ownerCitizenId", (d.situation::text) AS s FROM "ProCase" c JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId" WHERE c.id = ${caseA}`);
    expect(anchor).toMatchObject({ subjectType: 'CASE_ANCHOR', ownerCitizenId: CIT.id });
    // the narrative is sealed in the row (LAB), never in clear
    expect(await count(sql`SELECT count(*)::int n FROM "ProCaseContact" WHERE "caseId" = ${caseA} AND "summarySealed" LIKE 'v2:%' AND "summarySealed" NOT LIKE ${'%' + CANARY + '%'}`)).toBe(1);
    // not active: not in « Mes dossiers actifs », in « Clôturés »; the person sees a finished one-off help, no proposal
    const mine = await cw(P.pro1, { view: 'caseload', list: 'mine' });
    expect(mine.body.cases.map((c) => c.id)).not.toContain(caseA);
    const closed = await cw(P.pro1, { view: 'caseload', list: 'closed' });
    expect(closed.body.cases.find((c) => c.id === caseA)?.episode).toMatchObject({ kind: 'ONE_OFF', status: 'CLOSED' });
    const mineCit = await cit(CIT);
    const acc = mineCit.body.accompaniments.find((a) => a.caseId === caseA);
    expect(acc.live).toBe(false); expect(acc.episodes.every((e) => !e.canAnswer && !e.canWithdraw)).toBe(true);
    expect(JSON.stringify(mineCit.body)).not.toContain(CANARY);   // an INTERNAL meeting summary never reaches the person
  });

  it('1b. a second booking proposes a follow-up on the SAME case (one anchor per person × organisation); the person accepts it in Mon Espace', async () => {
    const out = await act(P.pro1, { action: 'intake', appointmentId: APPT.a2, idempotencyKey: key(), channel: 'PHONE', purposeCode: 'HOUSING', nextStep: 'FOLLOW_UP_PROPOSED',
      sharedItems: ['MEETING_RECORDS', 'PLAN_AND_GOALS'], personInChargeId: P.pro1.id, followUpAt: new Date(Date.now() + 7 * 864e5).toISOString() });
    expect(out.statusCode, JSON.stringify(out.body)).toBe(201);
    expect(out.body.caseId).toBe(caseA);
    expect(out.body.episode).toMatchObject({ kind: 'FOLLOW_UP', status: 'PROPOSED', citizenDecision: 'NOT_ASKED' });
    followUp = out.body.episode.id;
    expect(out.body.taskId).toBeTruthy();
    expect(await count(sql`SELECT count(*)::int n FROM "ProCase" c JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId" WHERE c."structureId" = ${S.A} AND d."ownerCitizenId" = ${CIT.id}`)).toBe(1);
    expect((await one(sql`SELECT status, "assigneeProUserId" a FROM "ProCase" WHERE id = ${caseA}`))).toMatchObject({ status: 'IN_PROGRESS', a: P.pro1.id });
    // the episode cannot become active without the person
    expect((await act(P.pro1, { action: 'episode_status', caseId: caseA, episodeId: followUp, status: 'ACTIVE' })).body.error).toBe('CITIZEN_ACCEPTANCE_REQUIRED');
    const view = await cit(CIT);
    const acc = view.body.accompaniments.find((a) => a.caseId === caseA);
    expect(acc.sharedItems).toEqual(['MEETING_RECORDS', 'PLAN_AND_GOALS']);
    expect(acc.episodes.find((e) => e.id === followUp)).toMatchObject({ canAnswer: true, status: 'PROPOSED' });
    const { listInbox } = await import('../../api/_services/citizen-inbox.js');
    const inbox = await listInbox(CIT.id, db, { isOpen: (c) => c === 'pro.case_management' });
    expect(inbox.notifications.some((n) => n.kind === 'ACCOMPANIMENT_PROPOSAL')).toBe(true);
    expect((await cit(CIT2, { method: 'POST', body: { action: 'decide', episodeId: followUp, decision: 'accept' } })).statusCode, 'another person cannot answer').toBe(404);
    const yes = await cit(CIT, { method: 'POST', body: { action: 'decide', episodeId: followUp, decision: 'accept' } });
    expect(yes.statusCode, JSON.stringify(yes.body)).toBe(200);
    expect((await cit(CIT, { method: 'POST', body: { action: 'decide', episodeId: followUp, decision: 'refuse' } })).statusCode, 'answered once').toBe(409);
    const inProgress = await cw(P.pro1, { view: 'caseload', list: 'in_progress' });
    expect(inProgress.body.cases.find((c) => c.id === caseA)?.episode).toMatchObject({ kind: 'FOLLOW_UP', status: 'ACTIVE', decision: 'ACCEPTED' });
    expect(inProgress.body.counts.in_progress).toBeGreaterThanOrEqual(1);
  });

  it('1c. a refused proposal closes that proposal only (no eligibility effect: the accompaniment and the appointments stay); a withdrawal is the person\'s right', async () => {
    const p = await act(P.pro1, { action: 'episode_open', caseId: caseA, kind: 'ONGOING', idempotencyKey: key() });
    expect(p.statusCode, JSON.stringify(p.body)).toBe(201);
    const no = await cit(CIT, { method: 'POST', body: { action: 'decide', episodeId: p.body.episode.id, decision: 'refuse' } });
    expect(no.statusCode).toBe(200);
    expect((await one(sql`SELECT status, "closureReasonCode" r, "citizenDecision" d FROM "ProCaseEpisode" WHERE id = ${p.body.episode.id}`))).toMatchObject({ status: 'CLOSED', r: 'CITIZEN_DECLINED', d: 'DECLINED' });
    expect((await one(sql`SELECT status FROM "ProCaseEpisode" WHERE id = ${followUp}`)).status).toBe('ACTIVE');
    expect((await one(sql`SELECT status FROM "ProAppointment" WHERE id = ${APPT.a2}`)).status).toBe('confirmed');
    expect((await one(sql`SELECT status FROM "ProCase" WHERE id = ${caseA}`)).status).toBe('IN_PROGRESS');
  });

  it('1d. an appointment without an account opens nothing; organisation B gets its OWN case for the same person; concurrent intakes give one anchor', async () => {
    const g = await act(P.pro1, { action: 'intake', appointmentId: APPT.guest, idempotencyKey: key(), nextStep: 'INFORMATION_ONLY', summary: CANARY });
    expect(g.statusCode).toBe(409); expect(g.body.error).toBe('NO_CITIZEN_ACCOUNT'); expect(JSON.stringify(g.body)).not.toContain(CANARY);
    expect((await act(P.b, { action: 'intake', appointmentId: APPT.a1, idempotencyKey: key(), nextStep: 'INFORMATION_ONLY' })).statusCode, 'another organisation\'s appointment').toBe(404);
    const b = await act(P.b, { action: 'intake', appointmentId: APPT.b1, idempotencyKey: key(), nextStep: 'FOLLOW_UP_PROPOSED' });
    expect(b.statusCode).toBe(201); expect(b.body.caseId).not.toBe(caseA);
    expect((await cw(P.b, { view: 'sections', id: caseA })).statusCode, 'B never opens A\'s case').toBe(404);
    expect((await cw(P.pro1, { view: 'sections', id: b.body.caseId })).statusCode, 'A never opens B\'s case').toBe(404);
    expect((await cw(P.b, { view: 'caseload', list: 'closed' })).body.cases.map((c) => c.id)).not.toContain(caseA);
    expect((await cw(P.b, { view: 'intake', appointment: APPT.b1 })).body.candidates.length, 'B sees only its own case for the person').toBe(1);
    const [x, y] = await Promise.all([
      act(P.pro1, { action: 'intake', appointmentId: APPT.c1, idempotencyKey: key(), nextStep: 'INFORMATION_ONLY' }),
      act(P.pro2, { action: 'intake', appointmentId: APPT.c2, idempotencyKey: key(), nextStep: 'PENDING_EVALUATION' })]);
    expect([x.statusCode, y.statusCode].sort(), JSON.stringify([x.body, y.body])).toEqual([201, 201]);
    expect(x.body.caseId).toBe(y.body.caseId);
    expect(await count(sql`SELECT count(*)::int n FROM "SharedDiagnostic" WHERE "ownerCitizenId" = ${CIT3.id} AND "subjectType" = 'CASE_ANCHOR'`)).toBe(1);
  });

  it('2a. plan: versioned goals, the person\'s disagreement and comment kept, concurrent revision refused once; deterministic progress', async () => {
    const g = await act(P.pro1, { action: 'goal', caseId: caseA, label: `Trouver un logement ${CANARY}`, status: 'ACTIVE', dueAt: new Date(Date.now() + 60 * 864e5).toISOString(), domainCode: 'logement' });
    expect(g.statusCode, JSON.stringify(g.body)).toBe(201);
    const gk = g.body.goal.goalKey;
    const [r1, r2] = await Promise.all([act(P.pro1, { action: 'goal', caseId: caseA, goalKey: gk, status: 'PAUSED', statusReasonCode: 'WAITING_DOCUMENT', expectedVersion: 1 }),
      act(P.pro1, { action: 'goal', caseId: caseA, goalKey: gk, status: 'MET', expectedVersion: 1 })]);
    expect([r1.statusCode, r2.statusCode].sort()).toEqual([201, 409]);
    const c = await cit(CIT, { method: 'POST', body: { action: 'goal', caseId: caseA, goalKey: gk, agreement: 'DISAGREED', comment: 'Je préfère un autre quartier' } });
    expect(c.statusCode, JSON.stringify(c.body)).toBe(201);
    const s = await cw(P.pro1, { view: 'sections', id: caseA });
    const goal = s.body.sections.plan.goals.find((x) => x.goalKey === gk);
    expect(goal).toMatchObject({ version: 3, citizenAgreement: 'DISAGREED', citizenComment: 'Je préfère un autre quartier' });
    expect(goal.label).toContain('Trouver un logement');
    expect(goal.history.map((h) => h.version)).toEqual([1, 2, 3]);
    expect(s.body.sections.plan.total).toBe(1);
    expect(Object.values(s.body.sections.plan.progress).reduce((a, b) => a + b, 0)).toBe(1);
    expect((await cit(CIT)).body.accompaniments.find((a) => a.caseId === caseA).goals[0]).toMatchObject({ agreement: 'DISAGREED' });
    expect(await count(sql`SELECT count(*)::int n FROM "ProCaseGoal" WHERE "caseId" = ${caseA} AND ("labelSealed" LIKE ${'%' + CANARY + '%'} OR "citizenCommentSealed" LIKE '%quartier%')`)).toBe(0);
  });

  it('2b. interventions with an addendum; bookings counted apart; a démarche with a manual status; tasks: dependency, recurrence, concurrency', async () => {
    const ph = await act(P.pro1, { action: 'contact', caseId: caseA, channel: 'PHONE', purposeCode: 'HOUSING', occurredAt: new Date().toISOString(), durationMinutes: 15, summary: 'Appel', visibility: 'CITIZEN' });
    expect(ph.statusCode, JSON.stringify(ph.body)).toBe(201);
    const fix = await act(P.pro1, { action: 'contact', caseId: caseA, channel: 'IN_PERSON', purposeCode: 'HOUSING', correctionOfContactId: ph.body.contact.id, correctionReasonCode: 'WRONG_CHANNEL', summary: 'Rendez-vous sur place' });
    expect(fix.statusCode).toBe(201);
    const s = await cw(P.pro1, { view: 'sections', id: caseA });
    expect(s.body.sections.counts.bookings).toBe(2);
    expect(s.body.sections.contacts.find((x) => x.id === fix.body.contact.id)).toMatchObject({ correctionOf: ph.body.contact.id, correctionReasonCode: 'WRONG_CHANNEL' });
    expect(s.body.sections.timeline.length).toBeGreaterThan(5);
    const dem = await db.execute(sql`SELECT id FROM "Demarche" LIMIT 1`);
    if (dem.rows[0]) {
      const d = await act(P.pro1, { action: 'demarche', caseId: caseA, catalogue: 'demarche', refId: dem.rows[0].id, valueCode: 'SUBMITTED_BY_PERSON' });
      expect(d.statusCode, JSON.stringify(d.body)).toBe(201);
    }
    expect((await act(P.pro1, { action: 'demarche', caseId: caseA, catalogue: 'demarche', refId: crypto.randomUUID(), valueCode: 'SUBMITTED_BY_PERSON' })).body.error).toBe('INVALID_REFERENCE');
    const t1 = await act(P.pro1, { action: 'task_create', caseId: caseA, taskTypeCode: 'DOCUMENT_REQUEST', dueAt: new Date(Date.now() + 864e5).toISOString(), idempotencyKey: key() });
    expect(t1.statusCode, JSON.stringify(t1.body)).toBe(201);
    const t2 = await act(P.pro1, { action: 'task_create', caseId: caseA, taskTypeCode: 'DEMARCHE_FOLLOW_UP', dependsOnTaskId: t1.body.task.id, dueAt: new Date(Date.now() + 2 * 864e5).toISOString(), recurrence: 'P1W', idempotencyKey: key() });
    expect((await act(P.pro1, { action: 'task_update', taskId: t2.body.task.id, status: 'DONE' })).body.error).toBe('DEPENDENCY_OPEN');
    const done1 = await act(P.pro1, { action: 'task_update', taskId: t1.body.task.id, status: 'DONE', expectedUpdatedAt: t1.body.task.updatedAt, completionEvidenceRef: 'document:abc-123' });
    expect(done1.statusCode, JSON.stringify(done1.body)).toBe(200);
    expect((await act(P.pro1, { action: 'task_update', taskId: t1.body.task.id, status: 'OPEN', expectedUpdatedAt: t1.body.task.updatedAt })).body.error, 'a stale write is refused').toBe('CONFLICT');
    const done2 = await act(P.pro1, { action: 'task_update', taskId: t2.body.task.id, status: 'DONE' });
    expect(done2.body.nextTaskId).toBeTruthy();
    const citTask = await act(P.pro1, { action: 'task_create', caseId: caseA, taskTypeCode: 'CITIZEN_ACTION', assigneeKind: 'CITIZEN', dueAt: new Date(Date.now() + 3 * 864e5).toISOString() });
    expect(citTask.statusCode).toBe(201);
    const v = await cit(CIT);
    expect(v.body.accompaniments.find((a) => a.caseId === caseA).tasks.map((t) => t.id)).toContain(citTask.body.task.id);
    expect((await cit(CIT, { method: 'POST', body: { action: 'task', taskId: citTask.body.task.id, done: true } })).statusCode).toBe(200);
    const list = await cw(P.pro1, { view: 'tasks', list: 'mine' });
    expect(list.statusCode).toBe(200); expect(list.body.total).toBeGreaterThanOrEqual(2);
    const desk = await cw(P.pro1, { view: 'desk' });
    expect(desk.body.counters).toMatchObject({ activeCases: expect.any(Number), tasksOpen: expect.any(Number), stalled: expect.any(Number) });
    expect(desk.body.counters.managerTasks).toBeNull();
  });

  it('AUD-107: an intervention never links ANOTHER person\'s appointment to the case', async () => {
    const r = await act(P.pro1, { action: 'contact', caseId: caseA, channel: 'IN_PERSON', purposeCode: 'HOUSING', appointmentId: APPT.c1, summary: 'Rendez-vous' });
    expect(r.statusCode, JSON.stringify(r.body)).toBe(409); expect(r.body.code || r.body.error).toBe('OTHER_PERSON');
    expect(await count(sql`SELECT count(*)::int n FROM "ProCaseAppointmentLink" WHERE "caseId" = ${caseA} AND "appointmentId" = ${APPT.c1}`)).toBe(0);
  });

  it('R11-H (AUD-220): « Bilan & fin » actions — outcome observed, correction of a professional observation, link of the person\'s appointment', async () => {
    const extra = `r11b-a3-${TS}`;
    await db.execute(sql`INSERT INTO "ProAppointment" (id, "structureId", "serviceId", "startAt", "endAt", status, "beneficiaryName", "citizenUserId", "updatedAt")
      VALUES (${extra}, ${S.A}, ${SVC.A}, NOW() + interval '5 days', NOW() + interval '5 days 30 minutes', 'confirmed', 'Camille Exemple', ${CIT.id}, NOW())`);
    let sec = (await cw(P.pro1, { view: 'sections', id: caseA })).body.sections;
    expect(sec.linkable.map((a) => a.id)).toContain(extra);
    expect(sec.linkable.every((a) => !sec.bookings.some((b) => b.id === a.id))).toBe(true);
    expect((await act(P.pro1, { action: 'link_appointment', caseId: caseA, appointmentId: extra })).statusCode).toBe(201);
    sec = (await cw(P.pro1, { view: 'sections', id: caseA })).body.sections;
    expect(sec.linkable.map((a) => a.id)).not.toContain(extra); expect(sec.bookings.map((b) => b.id)).toContain(extra);
    const out = await act(P.pro1, { action: 'outcome', caseId: caseA, dimension: 'SERVICE_DELIVERED', valueCode: 'PARTLY_DELIVERED', source: 'PROFESSIONAL' });
    expect(out.statusCode, JSON.stringify(out.body)).toBe(201);
    const fix = await act(P.pro1, { action: 'observation_correct', caseId: caseA, observationId: out.body.observation.id, valueCode: 'DELIVERED', correctionReasonCode: 'WRONG_STATUS' });
    expect(fix.statusCode, JSON.stringify(fix.body)).toBe(201);
    expect(await one(sql`SELECT "valueCode", "correctionOfId" FROM "OutcomeObservation" WHERE id = ${fix.body.observation.id}`)).toEqual({ valueCode: 'DELIVERED', correctionOfId: out.body.observation.id });
  });

  it('2c. closure: coded reason, per-goal outcome UNKNOWN written explicitly; reopening is a NEW linked episode, the closure stays (AUD-007)', async () => {
    const out = await act(P.pro1, { action: 'episode_close', caseId: caseA, episodeId: followUp, reasonCode: 'GOALS_PARTLY_MET', goals: [] });
    expect(out.statusCode, JSON.stringify(out.body)).toBe(200);
    expect(await count(sql`SELECT count(*)::int n FROM "OutcomeObservation" WHERE "episodeId" = ${followUp} AND dimension = 'GOAL_ACHIEVEMENT' AND "valueCode" = 'UNKNOWN'`)).toBe(1);
    expect(await count(sql`SELECT count(*)::int n FROM "OutcomeObservation" WHERE "episodeId" = ${followUp} AND dimension = 'CLOSURE_REASON' AND "valueCode" = 'GOALS_PARTLY_MET'`)).toBe(1);
    expect((await one(sql`SELECT status, outcome FROM "ProCase" WHERE id = ${caseA}`))).toMatchObject({ status: 'CLOSED', outcome: 'SUPPORT_COMPLETED' });
    const re = await act(P.pro1, { action: 'episode_reopen', caseId: caseA, episodeId: followUp, idempotencyKey: key() });
    expect(re.statusCode, JSON.stringify(re.body)).toBe(201);
    expect(re.body.episode).toMatchObject({ kind: 'FOLLOW_UP', status: 'PROPOSED', previousEpisodeId: followUp });
    expect((await one(sql`SELECT status, "closureReasonCode" r FROM "ProCaseEpisode" WHERE id = ${followUp}`))).toMatchObject({ status: 'CLOSED', r: 'GOALS_PARTLY_MET' });
    expect((await one(sql`SELECT status FROM "ProCase" WHERE id = ${caseA}`)).status).toBe('IN_PROGRESS');
    // the person withdraws the new one when accepted: closure CITIZEN_WITHDREW, source CITIZEN
    await cit(CIT, { method: 'POST', body: { action: 'decide', episodeId: re.body.episode.id, decision: 'accept' } });
    expect((await cit(CIT, { method: 'POST', body: { action: 'withdraw', episodeId: re.body.episode.id } })).statusCode).toBe(200);
    expect(await count(sql`SELECT count(*)::int n FROM "OutcomeObservation" WHERE "episodeId" = ${re.body.episode.id} AND source = 'CITIZEN' AND "valueCode" = 'CITIZEN_WITHDREW'`)).toBe(1);
  });

  it('2d. AUD-009 triage label; AUD-007 legacy close + reopen keeps the closing message and the outcome in the history', async () => {
    const q = await pro(H.cases, P.pro1, { query: { scope: 'unassigned' } });
    const triage = q.body.cases.find((c) => c.dossierId === DOSSIER2);
    expect(triage).toMatchObject({ kind: 'TRIAGE' });
    expect((await cit(CIT2)).body.accompaniments[0]).toMatchObject({ triage: true, live: false });
    const id = triage.id;
    expect((await pro(H.cases, P.pro1, { method: 'POST', body: { action: 'assign', id, userId: P.pro1.id } })).statusCode).toBe(200);
    expect((await pro(H.cases, P.pro1, { method: 'POST', body: { action: 'close', id, outcome: 'INFORMATION_PROVIDED', citizenSummary: 'Message de fin pour la personne' } })).statusCode).toBe(200);
    const r = await pro(H.cases, P.pro1, { method: 'POST', body: { action: 'reopen', id } });
    expect(r.statusCode).toBe(200);
    const c = await pro(H.cases, P.pro1, { query: { id } });
    expect(c.body.notes.some((n) => n.visibility === 'CITIZEN' && n.body === 'Message de fin pour la personne')).toBe(true);
    expect(c.body.events.some((e) => e.kind === 'OUTCOME' && e.toValue === 'INFORMATION_PROVIDED')).toBe(true);
    // addendum instead of edit
    const n1 = await pro(H.cases, P.pro1, { method: 'POST', body: { action: 'note', id, visibility: 'INTERNAL', body: 'Première note' } });
    const n2 = await pro(H.cases, P.pro1, { method: 'POST', body: { action: 'note', id, visibility: 'INTERNAL', body: 'Complément', addendumOf: n1.body.note.id } });
    expect(n2.statusCode).toBe(201);
    const c2 = await pro(H.cases, P.pro1, { query: { id } });
    expect(c2.body.notes.find((n) => n.id === n2.body.note.id).addendumOf).toBe(n1.body.note.id);
  });

  it('3a. fail closed: unassigned colleague, other organisation, team view, restricted processing, revoked grant; no canary in any refusal', async () => {
    const refusals = [await cw(P.pro2, { view: 'sections', id: caseA }), await cw(P.b, { view: 'sections', id: caseA }), await act(P.pro2, { action: 'goal', caseId: caseA, label: CANARY }),
      await act(P.b, { action: 'contact', caseId: caseA, channel: 'PHONE', summary: CANARY }), await act(P.b, { action: 'task_create', caseId: caseA, taskTypeCode: 'OTHER', detail: CANARY })];
    for (const r of refusals) { expect(r.statusCode).toBe(404); expect(JSON.stringify(r.body)).not.toContain(CANARY); }
    expect((await cw(P.pro2, { view: 'caseload', list: 'team' })).statusCode, 'team view: administrators only').toBe(403);
    const team = await cw(P.admin, { view: 'caseload', list: 'closed' });   // the person withdrew in 2c: the case is closed
    expect(team.statusCode).toBe(200); expect(team.body.cases.map((c) => c.id)).toContain(caseA);
    expect((await cw(P.admin, { view: 'sections', id: caseA })).statusCode).toBe(200);
    const pro2Tasks = await cw(P.pro2, { view: 'tasks', list: 'overdue' });
    expect(JSON.stringify(pro2Tasks.body)).not.toContain(caseA);
    // restricted processing (art. 18): the case disappears from every list and opens nothing
    const dsr = `r11b-dsr-${TS}`;
    await db.execute(sql`INSERT INTO "DSRRequest" (id, "subjectType", "subjectId", "requestType", status, "executionMode", "affectedDomains") VALUES (${dsr}, 'CITIZEN', ${CIT.id}, 'RESTRICT', 'ACTIVE', 'MANUAL', '[]'::jsonb)`);
    expect((await cw(P.admin, { view: 'sections', id: caseA })).statusCode).toBe(404);
    expect((await cw(P.admin, { view: 'caseload', list: 'closed' })).body.cases.map((c) => c.id)).not.toContain(caseA);
    await db.execute(sql`DELETE FROM "DSRRequest" WHERE id = ${dsr}`);
    // revoked grant: the shared-dossier case closes for the organisation
    await db.execute(sql`UPDATE "SharedDossierGrant" SET "revokedAt" = NOW() WHERE "sharedDiagnosticId" = ${DOSSIER2}`);
    expect((await pro(H.cases, P.pro1, { query: { scope: 'mine' } })).body.cases.map((c) => c.dossierId)).not.toContain(DOSSIER2);
    expect(await count(sql`SELECT count(*)::int n FROM "ProCaseContact" WHERE "summarySealed" LIKE ${'%' + CANARY + '%'}`)).toBe(0);
  });

  it('3b. M14 change of professional is confidential to administrators; AUD-006 departure creates hand-over tasks and transfers NOTHING', async () => {
    // a live episode again (the case is open and held by pro1)
    expect((await act(P.pro1, { action: 'episode_open', caseId: caseA, kind: 'TRIAGE', idempotencyKey: key() })).statusCode).toBe(201);
    const req = await cit(CIT, { method: 'POST', body: { action: 'other_professional', caseId: caseA } });
    expect(req.statusCode, JSON.stringify(req.body)).toBe(201);
    expect((await cit(CIT, { method: 'POST', body: { action: 'other_professional', caseId: caseA } })).body.alreadyRequested).toBe(true);
    const mine = await cw(P.pro1, { view: 'tasks', list: 'mine' });
    expect(mine.body.tasks.some((t) => t.taskTypeCode === 'CHANGE_OF_PROFESSIONAL_REQUESTED'), 'the professional concerned does not see it').toBe(false);
    expect((await cw(P.pro1, { view: 'tasks', list: 'manager' })).statusCode).toBe(403);
    const mgr = await cw(P.admin, { view: 'tasks', list: 'manager' });
    expect(mgr.body.tasks.some((t) => t.taskTypeCode === 'CHANGE_OF_PROFESSIONAL_REQUESTED' && t.caseId === caseA)).toBe(true);
    expect((await one(sql`SELECT "assigneeProUserId" a, status FROM "ProCase" WHERE id = ${caseA}`))).toMatchObject({ a: P.pro1.id });
    const out = await pro(H.team, P.admin, { method: 'DELETE', query: { userId: P.pro1.id, successorUserId: P.pro2.id }, url: `/api/pro/team?userId=${P.pro1.id}&successorUserId=${P.pro2.id}` });
    expect(out.statusCode, JSON.stringify(out.body)).toBe(200);
    expect(out.body.movedCases).toBe(0); expect(out.body.handoverTasks).toBeGreaterThanOrEqual(1);
    expect((await one(sql`SELECT "assigneeProUserId" a FROM "ProCase" WHERE id = ${caseA}`)).a, 'no automatic transfer').toBe(P.pro1.id);
    expect((await cw(P.pro1, { view: 'caseload', list: 'mine' })).statusCode, 'the departed member loses access at once').toBe(403);
    expect((await cw(P.pro2, { view: 'sections', id: caseA })).statusCode, 'the successor gets no access by the departure').toBe(404);
    const toAssign = await cw(P.admin, { view: 'caseload', list: 'to_assign' });
    expect(toAssign.body.cases.find((c) => c.id === caseA)).toMatchObject({ assigneeLeft: true });
    const handover = await cw(P.admin, { view: 'tasks', list: 'manager' });
    expect(handover.body.tasks.some((t) => t.taskTypeCode === 'CASE_HANDOVER' && t.caseId === caseA && t.assigneeProUserId === P.admin.id)).toBe(true);
    expect(await count(sql`SELECT count(*)::int n FROM "ProTask" WHERE "assigneeProUserId" = ${P.pro1.id} AND status IN ('OPEN', 'IN_PROGRESS', 'WAITING')`)).toBe(0);
    await pro(H.team, P.admin, { method: 'PATCH', body: { targetUserId: P.pro1.id, reactivate: true } });
  });

  it('AUD-103: a task replay is answered only to a member who may see the task (server-made keys are not an oracle)', async () => {
    const h = await one(sql`SELECT "idempotencyKey" k FROM "ProTask" WHERE "caseId" = ${caseA} AND "taskTypeCode" = 'CASE_HANDOVER' AND "idempotencyKey" IS NOT NULL LIMIT 1`);
    expect(h?.k).toBeTruthy();
    const probe = await act(P.pro2, { action: 'task_create', taskTypeCode: 'FOLLOW_UP', idempotencyKey: h.k });
    expect(probe.statusCode, JSON.stringify(probe.body)).toBe(409);
    expect(JSON.stringify(probe.body)).not.toContain('CASE_HANDOVER'); expect(JSON.stringify(probe.body)).not.toContain(caseA);
    // the administrator who may see it still gets the idempotent replay
    const adm = await act(P.admin, { action: 'task_create', taskTypeCode: 'FOLLOW_UP', idempotencyKey: h.k });
    expect(adm.statusCode, JSON.stringify(adm.body)).toBe(200); expect(adm.body.replay).toBe(true);
  });

  it('3c. organisation closure: INTERNAL interventions erased, live episodes closed with a coded reason, open tasks cancelled, saved views erased', async () => {
    expect((await act(P.admin, { action: 'save_views', savedViews: [{ id: 'view-0001', view: 'waiting', sort: 'opened', kind: 'FOLLOW_UP' }] })).statusCode).toBe(200);
    expect((await cw(P.admin, { view: 'prefs' })).body.savedViews).toEqual([{ id: 'view-0001', view: 'waiting', sort: 'opened', kind: 'FOLLOW_UP', page: 'cases' }]);
    expect((await act(P.admin, { action: 'save_views', savedViews: [{ id: 'x', view: 'waiting', name: 'Camille' }] })).statusCode, 'no free text, no name').toBe(400);
    const { closeCaseworkForTest } = await import('../../api/_services/org-closure.js');
    const summary = await db.transaction((tx) => closeCaseworkForTest(tx, S.A));
    expect(summary.episodesClosed).toBeGreaterThanOrEqual(1);
    expect(summary.savedViewsErased).toBe(1);
    expect(await count(sql`SELECT count(*)::int n FROM "ProCaseContact" WHERE "structureId" = ${S.A} AND visibility = 'INTERNAL'`)).toBe(summary.internalContactsKeptReferenced);
    expect(await count(sql`SELECT count(*)::int n FROM "ProCaseEpisode" WHERE "structureId" = ${S.A} AND status <> 'CLOSED'`)).toBe(0);
    expect(await count(sql`SELECT count(*)::int n FROM "ProTask" WHERE "structureId" = ${S.A} AND status IN ('OPEN', 'IN_PROGRESS', 'WAITING')`)).toBe(0);
    expect(await count(sql`SELECT count(*)::int n FROM "ProCaseEpisode" WHERE "structureId" = ${S.B} AND status <> 'CLOSED'`), 'B is untouched').toBe(1);
  });
});
