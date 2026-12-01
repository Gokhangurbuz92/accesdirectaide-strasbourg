/**
 * R11-X — directive 03 §7.5 (synthesis meetings) and §7.6 (supervision) on REAL PostgreSQL through the real handlers (pro/case-review, pro/casework,
 * pro/cases, pro/case-documents). Synthetic organisations A and B; in A: an administrator, the case holder (pro1), a colleague with a confirmed function
 * but no case access (pro2: never a participant, AUD-122), a colleague without function nor access (pro3), a supervisor (current unit MANAGER, AUD-122);
 * in B: one member.
 * Checks: a function alone never makes a participant (AUD-122); a participant reads the minimised pack; a refused member never gets the case; no ProCaseNote / INTERNAL summary unless selected; cross-tenant participants and
 * supervisors refused with nothing written; actions only to people who may open the case; the summary is a case document of the existing editor that
 * reaches FINALISED; the supervision excerpt is invisible to an administrator who is not the supervisor; deployed: packs refused 503, codes still work;
 * idempotent creation. Skipped without DATABASE_URL.
 */
import crypto from 'node:crypto';
import { vi, afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';

vi.mock('../../api/_utils/pro-rdv-rate-limit.js', () => ({ enforceProRdvRateLimit: vi.fn().mockResolvedValue({ allowed: true }) }));
vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1'), getRateLimitStatus: vi.fn().mockReturnValue(429) }));

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now().toString(36);
const NOTE_CANARY = `NOTE-CANARY-R11X-${TS}`;
const SUMMARY_CANARY = `SUMMARY-CANARY-R11X-${TS}`;
const S = { A: `r11x-rA-${TS}`, B: `r11x-rB-${TS}` };
const P = { admin: { id: `r11x-radm-${TS}`, st: S.A, role: 'STRUCTURE_ADMIN' }, pro1: { id: `r11x-rp1-${TS}`, st: S.A, role: 'PRO' }, pro2: { id: `r11x-rp2-${TS}`, st: S.A, role: 'PRO' },
  pro3: { id: `r11x-rp3-${TS}`, st: S.A, role: 'PRO' }, sup: { id: `r11x-rsup-${TS}`, st: S.A, role: 'PRO' }, b: { id: `r11x-rb-${TS}`, st: S.B, role: 'PRO' } };
const CIT = { id: `r11x-rcit-${TS}`, email: `r11x-rcit-${TS}@example.test` };
const SVC = `r11x-rsvc-${TS}`; const SUP_UNIT = `r11x-rsu-${TS}`; const APPT = `r11x-rap-${TS}`;
const key = () => crypto.randomUUID();
const mk = () => ({ statusCode: 200, body: null, headers: {}, status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; }, send(d) { this.body = d; return this; }, setHeader(k, v) { this.headers[k] = v; }, end() { return this; } });

describe.skipIf(!hasDatabase)('R11-X §7.5 / §7.6 — synthesis meetings and supervision (real DB)', () => {
  let db, auth, H, svc;
  const tok = (p) => auth.signProToken({ id: p.id, email: `${p.id}@example.test`, structureId: p.st, role: p.role });
  const pro = async (h, p, { method = 'GET', query = {}, body } = {}) => { const r = mk(); await h({ method, url: '/api/pro/x', query, body, headers: { host: 'localhost', authorization: `Bearer ${tok(p)}` } }, r); return r; };
  const rget = (p, query) => pro(H.review, p, { query });
  const rpost = (p, body) => pro(H.review, p, { method: 'POST', body });
  const cw = (p, body) => pro(H.casework, p, { method: 'POST', body });
  const ctxOf = (p) => ({ structureId: p.st, userId: p.id, role: p.role });
  const one = async (q) => (await db.execute(q)).rows[0];
  const count = async (q) => Number((await one(q)).n);
  let caseA; let goalKey; let contactId; let meetingId;

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    auth = await import('../../api/_utils/auth.js');
    svc = await import('../../api/_services/case-review.js');
    H = { review: (await import('../../api/_handlers/pro/case-review.js')).default, casework: (await import('../../api/_handlers/pro/casework.js')).default,
      cases: (await import('../../api/_handlers/pro/cases.js')).default, docs: (await import('../../api/_handlers/pro/case-documents.js')).default };
    for (const id of [S.A, S.B]) {
      await db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, verification_status, "updatedAt", "createdAt")
        VALUES (${id}, ${'Org ' + id}, ${id}, 'association', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['tout_public'], ARRAY['social'], 'actif', 'VERIFIED', NOW(), NOW())`);
    }
    for (const p of Object.values(P)) await db.execute(sql`INSERT INTO "ProUser" (id, email, password_hash, role, status, "structureId", "notificationEmailEnabled", "updatedAt") VALUES (${p.id}, ${p.id + '@example.test'}, 'x', ${p.role}, 'active', ${p.st}, false, NOW())`);
    const fn = (p, code) => db.execute(sql`INSERT INTO "ProUserFunction" (id, "structureId", "proUserId", "functionCode", "libraryVersion", "confirmedAt", "confirmedByProUserId", "updatedAt") VALUES (${key()}, ${p.st}, ${p.id}, ${code}, '2026-12-01.1', NOW(), ${P.admin.id}, NOW())`);
    await fn(P.pro2, 'social.cesf'); await fn(P.pro2, 'encadrement.chef_service'); await fn(P.b, 'encadrement.chef_service');
    // AUD-122: the supervisor's authority is ORGANISATIONAL (a current unit MANAGER membership recorded by the structure), never a function alone
    await db.execute(sql`INSERT INTO "OrgUnit" (id, "structureId", kind, name, "isActive", "updatedAt") VALUES (${SUP_UNIT}, ${S.A}, 'TEAM', 'Équipe encadrement', true, NOW())`);
    await db.execute(sql`INSERT INTO "OrgUnitMember" (id, "structureId", "orgUnitId", "proUserId", "roleInUnit", "updatedAt") VALUES (${key()}, ${S.A}, ${SUP_UNIT}, ${P.sup.id}, 'MANAGER', NOW())`);
    await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES (${CIT.id}, ${CIT.email}, 'x', NOW(), NOW())`);
    await db.execute(sql`INSERT INTO "ProRdvService" (id, "structureId", name, "durationMinutes", "updatedAt") VALUES (${SVC}, ${S.A}, 'Accueil', 30, NOW())`);
    await db.execute(sql`INSERT INTO "ProAppointment" (id, "structureId", "serviceId", "startAt", "endAt", status, "beneficiaryName", "citizenUserId", "updatedAt")
      VALUES (${APPT}, ${S.A}, ${SVC}, NOW() - interval '1 day', NOW() - interval '1 day' + interval '30 minutes', 'confirmed', 'Camille Exemple', ${CIT.id}, NOW())`);
    // the case of the person, held by pro1 (assigned: pro2 / pro3 cannot open it)
    const intake = await cw(P.pro1, { action: 'intake', appointmentId: APPT, idempotencyKey: key(), channel: 'IN_PERSON', purposeCode: 'HOUSING', summary: `Entretien ${SUMMARY_CANARY}`,
      nextStep: 'FOLLOW_UP_PROPOSED', personInChargeId: P.pro1.id, sharedItems: ['MEETING_RECORDS'] });
    expect(intake.statusCode, JSON.stringify(intake.body)).toBe(201);
    caseA = intake.body.caseId;
    await db.execute(sql`UPDATE "ProCase" SET "assigneeProUserId" = ${P.pro1.id} WHERE id = ${caseA}`);
    const g = await cw(P.pro1, { action: 'goal', caseId: caseA, label: 'Stabiliser le logement', status: 'ACTIVE', dueAt: new Date(Date.now() + 60 * 864e5).toISOString(), domainCode: 'logement' });
    expect(g.statusCode, JSON.stringify(g.body)).toBeLessThan(300);
    goalKey = (await one(sql`SELECT "goalKey" FROM "ProCaseGoal" WHERE "caseId" = ${caseA} LIMIT 1`)).goalKey;
    contactId = (await one(sql`SELECT id FROM "ProCaseContact" WHERE "caseId" = ${caseA} LIMIT 1`)).id;
    await db.execute(sql`INSERT INTO "ProCaseNote" (id, "caseId", "structureId", "authorProUserId", visibility, "bodyEncrypted") VALUES (${key()}, ${caseA}, ${S.A}, ${P.pro1.id}, 'INTERNAL', ${'x' + NOTE_CANARY})`);
  }, 60000);

  afterAll(async () => {
    if (!db) return;
    await db.execute(sql`DELETE FROM "SharedDiagnostic" WHERE "ownerCitizenId" = ${CIT.id}`);
    for (const st of [S.A, S.B]) {
      for (const t of ['ProNotification', 'ProAuditLog', 'ProAppointment', 'ProRdvService', 'ProTask', 'ProUserFunction', 'OrgUnitMember', 'OrgUnit']) await db.execute(sql`DELETE FROM ${sql.raw(`"${t}"`)} WHERE "structureId" = ${st}`).catch(() => {});
      await db.execute(sql`DELETE FROM "ProUser" WHERE "structureId" = ${st}`);
    }
    await db.execute(sql`DELETE FROM "Structure" WHERE id IN (${S.A}, ${S.B})`);
    await db.execute(sql`DELETE FROM "CitizenUser" WHERE id = ${CIT.id}`);
  });

  it('candidates: legitimate participants and supervisors of the same structure only, labels without e-mail', async () => {
    const c = await rget(P.pro1, { view: 'candidates', caseId: caseA });
    expect(c.statusCode, JSON.stringify(c.body)).toBe(200);
    const by = Object.fromEntries(c.body.members.map((m) => [m.id, m]));
    expect(by[P.pro2.id]).toMatchObject({ participant: false, participantReason: 'NO_LEGITIMATE_ROLE', canOpenCase: false, supervisor: false });   // AUD-122
    expect(by[P.pro3.id]).toMatchObject({ participant: false, participantReason: 'NO_LEGITIMATE_ROLE' });
    expect(by[P.sup.id]).toMatchObject({ supervisor: true, supervisorReason: 'UNIT_ROLE' });   // AUD-122: the unit MANAGER role, not a function
    expect(by[P.pro2.id]).toMatchObject({ supervisor: false, supervisorReason: 'NOT_A_SUPERVISOR' });   // encadrement.chef_service alone
    expect(by[P.admin.id]).toMatchObject({ participant: true, canOpenCase: true, supervisor: true });
    expect(by[P.b.id]).toBeUndefined();
    expect(JSON.stringify(c.body)).not.toContain('@example.test');
    // the selectable items never list a note; a contact summary is offered as its own explicit item
    const items = await rget(P.pro1, { view: 'items', caseId: caseA });
    expect(items.statusCode).toBe(200);
    const refs = items.body.items.map((i) => i.ref);
    expect(refs).toContain(`goal:${goalKey}`); expect(refs).toContain(`contact:${contactId}`); expect(refs).toContain(`contact_summary:${contactId}`);
    expect(refs.some((r) => r.startsWith('note'))).toBe(false);
    expect(JSON.stringify(items.body)).not.toContain(NOTE_CANARY);
    expect((await rget(P.pro2, { view: 'items', caseId: caseA })).statusCode).toBe(404);   // pro2 cannot open the case: nothing to select
  });

  it('meeting: cross-tenant / illegitimate / function-only participants refused with nothing written; idempotent creation; the participant reads the pack', async () => {
    const before = await count(sql`SELECT count(*)::int n FROM "ProTask" WHERE "structureId" = ${S.A}`);
    const base = { action: 'meeting_create', caseId: caseA, purposeCode: 'SYNTHESIS', at: new Date(Date.now() + 2 * 864e5).toISOString(), items: [`goal:${goalKey}`, `contact:${contactId}`], question: 'Quelle suite pour le logement ?' };
    const cross = await rpost(P.pro1, { ...base, participantIds: [P.admin.id, P.b.id], idempotencyKey: key() });
    expect(cross.statusCode).toBe(422); expect(cross.body.error).toBe('PARTICIPANT_NOT_ELIGIBLE');
    expect(cross.body.refused).toEqual([{ id: P.b.id, reason: 'NOT_A_MEMBER' }]);
    const noRole = await rpost(P.pro1, { ...base, participantIds: [P.pro3.id], idempotencyKey: key() });
    expect(noRole.body.error).toBe('PARTICIPANT_NOT_ELIGIBLE');
    // AUD-122: a confirmed occupational function alone (pro2: social.cesf, no case access) never makes a participant
    const fnOnly = await rpost(P.pro1, { ...base, participantIds: [P.admin.id, P.pro2.id], idempotencyKey: key() });
    expect(fnOnly.statusCode).toBe(422); expect(fnOnly.body.error).toBe('PARTICIPANT_NOT_ELIGIBLE');
    expect(fnOnly.body.refused).toEqual([{ id: P.pro2.id, reason: 'NO_LEGITIMATE_ROLE' }]);
    expect(await count(sql`SELECT count(*)::int n FROM "ProTask" WHERE "structureId" = ${S.A}`)).toBe(before);
    // a foreign item refuses everything
    const foreign = await rpost(P.pro1, { ...base, participantIds: [P.admin.id], items: ['goal:not-a-goal-123'], idempotencyKey: key() });
    expect(foreign.statusCode).toBe(422); expect(foreign.body.error).toBe('INVALID_ITEM');
    const k = key();
    const created = await rpost(P.pro1, { ...base, participantIds: [P.admin.id], idempotencyKey: k });
    expect(created.statusCode, JSON.stringify(created.body)).toBe(201);
    meetingId = created.body.meetingId;
    const again = await rpost(P.pro1, { ...base, participantIds: [P.admin.id], idempotencyKey: k });
    expect(again.body).toMatchObject({ replay: true, meetingId });
    expect(await count(sql`SELECT count(*)::int n FROM "ProTask" WHERE "taskTypeCode" = 'SYNTHESIS_MEETING' AND "structureId" = ${S.A}`)).toBe(1);
    expect(await count(sql`SELECT count(*)::int n FROM "ProTask" WHERE "dependsOnTaskId" = ${meetingId} AND "taskTypeCode" = 'SYNTHESIS_PARTICIPATION' AND "caseId" IS NULL`)).toBe(1);
    // the pack is sealed under the meeting's own context (never in clear)
    const stored = await one(sql`SELECT "detailSealed" AS d FROM "ProTask" WHERE id = ${meetingId}`);
    expect(stored.d.startsWith('v2:')).toBe(true); expect(stored.d).not.toContain('logement');
    // the participant (the administrator, not the organiser) reads the pack
    const m2 = await rget(P.admin, { view: 'meeting', id: meetingId });
    expect(m2.statusCode, JSON.stringify(m2.body)).toBe(200);
    expect(m2.body.role).toBe('participant');
    expect(m2.body.pack.items.map((i) => i.kind).sort()).toEqual(['contact', 'goal']);
    expect(m2.body.pack.items.find((i) => i.kind === 'goal').label).toBe('Stabiliser le logement');
    const s = JSON.stringify(m2.body);
    expect(s).not.toContain(NOTE_CANARY); expect(s).not.toContain(SUMMARY_CANARY);   // the INTERNAL summary was not selected
    expect(await count(sql`SELECT count(*)::int n FROM "ProAuditLog" WHERE "entityId" = ${meetingId} AND action = 'CASE_REVIEW_PACK_VIEWED' AND "proUserId" = ${P.admin.id}`)).toBe(1);
    expect(await count(sql`SELECT count(*)::int n FROM "ProCaseEvent" WHERE "caseId" = ${caseA} AND "fromValue" = 'MEETING_PACK_VIEWED'`)).toBeGreaterThanOrEqual(1);
    // the function-only member refused above gets neither the meeting nor the case: page, sections, documents
    expect((await rget(P.pro2, { view: 'meeting', id: meetingId })).statusCode).toBe(404);
    const cases = await pro(H.cases, P.pro2, { query: { id: caseA } });
    expect([403, 404]).toContain(cases.statusCode);
    const sections = await pro(H.casework, P.pro2, { query: { view: 'sections', id: caseA } });
    expect(sections.statusCode).toBe(404);
    const docs = await pro(H.docs, P.pro2, { query: { view: 'list', caseId: caseA } });
    expect(docs.body.documents || []).toEqual([]);
    // a participation is never reassigned through the generic task update (its assignee is who may read the pack)
    const part = await one(sql`SELECT id FROM "ProTask" WHERE "dependsOnTaskId" = ${meetingId} AND "assigneeProUserId" = ${P.admin.id}`);
    const reassign = await cw(P.admin, { action: 'task_update', taskId: part.id, assigneeProUserId: P.pro3.id });
    expect(reassign.statusCode).toBe(409); expect(reassign.body.error).toBe('MANAGED_BY_CASE_REVIEW');
    // a non-participant colleague and another structure see nothing
    expect((await rget(P.pro3, { view: 'meeting', id: meetingId })).statusCode).toBe(404);
    expect((await rget(P.b, { view: 'meeting', id: meetingId })).statusCode).toBe(404);
    const ov = await rget(P.admin, { view: 'overview' });
    expect(ov.body.meetings.map((x) => x.id)).toContain(meetingId);
  });

  it('an INTERNAL contact summary reaches a pack only when explicitly selected', async () => {
    const out = await rpost(P.pro1, { action: 'meeting_create', caseId: caseA, purposeCode: 'CASE_REVIEW', at: new Date(Date.now() + 864e5).toISOString(), participantIds: [P.admin.id], items: [`contact_summary:${contactId}`], idempotencyKey: key() });
    expect(out.statusCode, JSON.stringify(out.body)).toBe(201);
    const m = await rget(P.admin, { view: 'meeting', id: out.body.meetingId });
    expect(JSON.stringify(m.body.pack)).toContain(SUMMARY_CANARY);
    expect(JSON.stringify(m.body.pack)).not.toContain(NOTE_CANARY);
    await rpost(P.pro1, { action: 'meeting_cancel', id: out.body.meetingId });
  });

  it('close: actions only to people who may open the case; decisions sealed; the summary is a case document that reaches FINALISED', async () => {
    const at = new Date(Date.now() + 10 * 864e5).toISOString();
    const refused = await rpost(P.pro1, { action: 'meeting_close', id: meetingId, decisions: ['Relancer le bailleur'], actions: [{ taskTypeCode: 'FOLLOW_UP', assigneeProUserId: P.pro2.id, dueAt: at }] });
    expect(refused.statusCode).toBe(422); expect(refused.body.error).toBe('ASSIGNEE_CANNOT_OPEN_CASE');
    expect((await rpost(P.pro2, { action: 'meeting_close', id: meetingId })).statusCode).toBe(404);   // only the organiser closes
    const ok = await rpost(P.pro1, { action: 'meeting_close', id: meetingId, decisions: ['Relancer le bailleur'], actions: [{ taskTypeCode: 'FOLLOW_UP', assigneeProUserId: P.pro1.id, dueAt: at }] });
    expect(ok.statusCode, JSON.stringify(ok.body)).toBe(200);
    expect(await count(sql`SELECT count(*)::int n FROM "ProTask" WHERE "dependsOnTaskId" = ${meetingId} AND "taskTypeCode" = 'FOLLOW_UP' AND "caseId" = ${caseA}`)).toBe(1);
    expect(await count(sql`SELECT count(*)::int n FROM "ProTask" WHERE (id = ${meetingId} OR "dependsOnTaskId" = ${meetingId}) AND "taskTypeCode" IN ('SYNTHESIS_MEETING', 'SYNTHESIS_PARTICIPATION') AND status = 'DONE'`)).toBe(2);
    const m = await rget(P.admin, { view: 'meeting', id: meetingId });
    expect(m.body.pack.decisions.map((d) => d.text)).toEqual(['Relancer le bailleur']);
    // the approved summary through the existing editor
    const s1 = await rpost(P.pro1, { action: 'meeting_summary', id: meetingId, templateKey: 'revue_periodique' });
    expect(s1.statusCode, JSON.stringify(s1.body)).toBe(201);
    const s2 = await rpost(P.pro1, { action: 'meeting_summary', id: meetingId, templateKey: 'revue_periodique' });
    expect(s2.body).toMatchObject({ replay: true, versionId: s1.body.versionId });
    const v = await pro(H.docs, P.pro1, { query: { view: 'version', id: s1.body.versionId } });
    const save = await pro(H.docs, P.pro1, { method: 'POST', body: { action: 'save_draft', versionId: s1.body.versionId, expectedUpdatedAt: v.body.version.updatedAt,
      answers: { review_from: { value: '2026-11-01' }, review_to: { value: '2026-12-01' }, progress_summary: { value: 'Synthèse : relance du bailleur décidée.' } } } });
    expect(save.statusCode, JSON.stringify(save.body)).toBe(200);
    await pro(H.docs, P.pro1, { method: 'POST', body: { action: 'submit_review', versionId: s1.body.versionId } });
    expect((await rget(P.pro1, { view: 'meeting', id: meetingId })).body.summary.state).toBe('IN_REVIEW');
    const appr = await pro(H.docs, P.admin, { method: 'POST', body: { action: 'review', versionId: s1.body.versionId, decision: 'approve' } });
    expect(appr.statusCode, JSON.stringify(appr.body)).toBe(200);
    expect((await rget(P.pro1, { view: 'meeting', id: meetingId })).body.summary.state).toBe('APPROVED');
    const fin = await pro(H.docs, P.pro1, { method: 'POST', body: { action: 'finalise', versionId: s1.body.versionId, acknowledgeStale: true } });
    expect(fin.statusCode, JSON.stringify(fin.body)).toBe(200);
    expect((await rget(P.admin, { view: 'meeting', id: meetingId })).body.summary.state).toBe('FINALISED');
  });

  it('team meeting: no case items, no case document', async () => {
    const unit = key();
    await db.execute(sql`INSERT INTO "OrgUnit" (id, "structureId", kind, name, "isActive", "updatedAt") VALUES (${unit}, ${S.A}, 'TEAM', 'Équipe accueil', true, NOW())`);
    // AUD-122: a team meeting is open to the CURRENT members of the unit — pro2 (function only) is refused until she is a member, then accepted
    expect((await rpost(P.pro1, { action: 'meeting_create', orgUnitId: unit, purposeCode: 'COORDINATION', at: new Date(Date.now() + 864e5).toISOString(), participantIds: [P.pro2.id], idempotencyKey: key() })).body.refused)
      .toEqual([{ id: P.pro2.id, reason: 'NO_LEGITIMATE_ROLE' }]);
    await db.execute(sql`INSERT INTO "OrgUnitMember" (id, "structureId", "orgUnitId", "proUserId", "updatedAt") VALUES (${key()}, ${S.A}, ${unit}, ${P.pro2.id}, NOW())`);
    const out = await rpost(P.pro1, { action: 'meeting_create', orgUnitId: unit, purposeCode: 'COORDINATION', at: new Date(Date.now() + 864e5).toISOString(), participantIds: [P.pro2.id], idempotencyKey: key() });
    expect(out.statusCode, JSON.stringify(out.body)).toBe(201);
    expect((await rpost(P.pro1, { action: 'meeting_summary', id: out.body.meetingId })).body.error).toBe('SUMMARY_NEEDS_CASE');
    expect((await rpost(P.pro1, { action: 'meeting_create', orgUnitId: unit, purposeCode: 'COORDINATION', at: new Date(Date.now() + 864e5).toISOString(), participantIds: [P.pro2.id], items: [`goal:${goalKey}`] })).body.error).toBe('ITEMS_NEED_CASE');
    await rpost(P.pro1, { action: 'meeting_cancel', id: out.body.meetingId });
    await db.execute(sql`DELETE FROM "ProTask" WHERE "assigneeOrgUnitId" = ${unit}`);
    await db.execute(sql`DELETE FROM "OrgUnitMember" WHERE "orgUnitId" = ${unit}`);
    await db.execute(sql`DELETE FROM "OrgUnit" WHERE id = ${unit}`);
  });

  it('supervision: eligible supervisor only, excerpt for requester and supervisor only (an administrator gets nothing), no case access gained', async () => {
    expect((await rpost(P.pro1, { action: 'supervision_request', caseId: caseA, supervisorId: P.pro3.id, question: 'Votre avis ?', items: [`goal:${goalKey}`] })).body.error).toBe('SUPERVISOR_NOT_ELIGIBLE');
    expect((await rpost(P.pro1, { action: 'supervision_request', caseId: caseA, supervisorId: P.b.id, question: 'Votre avis ?', items: [`goal:${goalKey}`] })).body.error).toBe('SUPERVISOR_NOT_ELIGIBLE');
    // AUD-122: a confirmed encadrement.* function alone (pro2) is refused, nothing written
    const supBefore = await count(sql`SELECT count(*)::int n FROM "ProTask" WHERE "structureId" = ${S.A} AND "taskTypeCode" = 'SUPERVISION_REQUEST'`);
    const fnOnly = await rpost(P.pro1, { action: 'supervision_request', caseId: caseA, supervisorId: P.pro2.id, question: 'Votre avis ?', items: [`goal:${goalKey}`], idempotencyKey: key() });
    expect(fnOnly.statusCode).toBe(422); expect(fnOnly.body.error).toBe('SUPERVISOR_NOT_ELIGIBLE');
    expect(await count(sql`SELECT count(*)::int n FROM "ProTask" WHERE "structureId" = ${S.A} AND "taskTypeCode" = 'SUPERVISION_REQUEST'`)).toBe(supBefore);
    expect((await rpost(P.pro2, { action: 'supervision_request', caseId: caseA, supervisorId: P.sup.id, question: 'Votre avis ?' })).statusCode).toBe(404);   // cannot open the case
    const r = await rpost(P.pro1, { action: 'supervision_request', caseId: caseA, supervisorId: P.sup.id, question: 'Comment présenter la situation au bailleur ?', items: [`goal:${goalKey}`, `contact:${contactId}`], idempotencyKey: key() });
    expect(r.statusCode, JSON.stringify(r.body)).toBe(201);
    const id = r.body.requestId;
    expect((await one(sql`SELECT "caseId" FROM "ProTask" WHERE id = ${id}`)).caseId).toBeNull();
    const asSup = await rget(P.sup, { view: 'supervision', id });
    expect(asSup.statusCode).toBe(200); expect(asSup.body.role).toBe('supervisor');
    expect(JSON.stringify(asSup.body)).not.toContain(NOTE_CANARY); expect(JSON.stringify(asSup.body)).not.toContain(SUMMARY_CANARY);
    // manager authority is not access: the administrator (not the supervisor) reads nothing of the excerpt
    const asAdmin = await rget(P.admin, { view: 'supervision', id });
    expect(asAdmin.statusCode).toBe(404); expect(JSON.stringify(asAdmin.body)).not.toContain('bailleur');
    expect((await rget(P.b, { view: 'supervision', id })).statusCode).toBe(404);
    // the supervisor never gets the case
    expect((await pro(H.casework, P.sup, { query: { view: 'sections', id: caseA } })).statusCode).toBe(404);
    expect((await rpost(P.pro1, { action: 'supervision_answer', id, advice: 'Moi-même' })).statusCode).toBe(403);
    const ans = await rpost(P.sup, { action: 'supervision_answer', id, advice: 'Présenter les démarches faites et la date de relance.' });
    expect(ans.statusCode, JSON.stringify(ans.body)).toBe(200);
    const back = await rget(P.pro1, { view: 'supervision', id });
    expect(back.body.pack.advice[0].text).toContain('date de relance');
    expect(back.body.request.status).toBe('DONE');
    expect(await count(sql`SELECT count(*)::int n FROM "ProAuditLog" WHERE "entityId" = ${id} AND action IN ('SUPERVISION_EXCERPT_VIEWED', 'SUPERVISION_ANSWERED')`)).toBe(3);
  });

  it('deployed (no protected store here): packs, questions and decisions refused 503; the codes-only meeting still works', async () => {
    const env = { VERCEL_ENV: 'production' };
    const at = new Date(Date.now() + 864e5).toISOString();
    const withPack = await svc.createMeeting(ctxOf(P.pro1), { caseId: caseA, purposeCode: 'SYNTHESIS', at, participantIds: [P.admin.id], items: [`goal:${goalKey}`] }, { env });
    expect(withPack).toMatchObject({ ok: false, status: 503, code: 'PACK_STORE_UNAVAILABLE' });
    const codes = await svc.createMeeting(ctxOf(P.pro1), { caseId: caseA, purposeCode: 'SYNTHESIS', at, participantIds: [P.admin.id] }, { env });
    expect(codes).toMatchObject({ ok: true, status: 201, pack: 'none' });
    expect((await svc.closeMeeting(ctxOf(P.pro1), codes.meetingId, { decisions: ['texte'] }, { env })).code).toBe('PACK_STORE_UNAVAILABLE');
    const closed = await svc.closeMeeting(ctxOf(P.pro1), codes.meetingId, { actions: [{ taskTypeCode: 'FOLLOW_UP', assigneeProUserId: P.pro1.id }] }, { env });
    expect(closed).toMatchObject({ ok: true, status: 200 });
    expect((await svc.requestSupervision(ctxOf(P.pro1), { caseId: caseA, supervisorId: P.sup.id, question: 'Votre avis ?' }, { env })).code).toBe('PACK_STORE_UNAVAILABLE');
    const view = await svc.getMeeting(ctxOf(P.pro1), meetingId, { env });
    expect(view).toMatchObject({ ok: true, pack: null, packState: 'unavailable' });
  });

  it('AUD-104: a pack / excerpt is withdrawn from every reader once its author can no longer open the case (reassigned away), and comes back with access', async () => {
    const m = await svc.createMeeting(ctxOf(P.pro1), { caseId: caseA, purposeCode: 'SYNTHESIS', at: new Date(Date.now() + 864e5).toISOString(), participantIds: [P.admin.id], items: [`goal:${goalKey}`] });
    expect(m, JSON.stringify(m)).toMatchObject({ ok: true, status: 201 });
    const sv = await svc.requestSupervision(ctxOf(P.pro1), { caseId: caseA, supervisorId: P.sup.id, question: 'Quelle priorité pour le logement ?', items: [`goal:${goalKey}`] });
    expect(sv, JSON.stringify(sv)).toMatchObject({ ok: true, status: 201 });
    expect((await svc.getMeeting(ctxOf(P.admin), m.meetingId)).pack).not.toBeNull();
    await db.execute(sql`UPDATE "ProCase" SET "assigneeProUserId" = ${P.pro3.id} WHERE id = ${caseA}`);
    try {
      for (const reader of [P.admin, P.pro1]) {
        const v = await svc.getMeeting(ctxOf(reader), m.meetingId);
        expect(v, reader.id).toMatchObject({ ok: true, pack: null, packState: 'withdrawn' });
        expect(JSON.stringify(v)).not.toContain('Stabiliser');
      }
      const ex = await svc.getSupervision(ctxOf(P.sup), sv.requestId);
      expect(ex).toMatchObject({ ok: false, status: 410, code: 'EXCERPT_WITHDRAWN' });
      expect(JSON.stringify(ex)).not.toContain('logement');
    } finally {
      await db.execute(sql`UPDATE "ProCase" SET "assigneeProUserId" = ${P.pro1.id} WHERE id = ${caseA}`);
    }
    expect((await svc.getMeeting(ctxOf(P.admin), m.meetingId)).packState).toBe('present');
    expect((await svc.getSupervision(ctxOf(P.sup), sv.requestId)).ok).toBe(true);
  });

  it('a database failure is a 503, never a fake success', async () => {
    const r = mk();
    // through the handler: a thrown service error is answered 503 SERVICE_UNAVAILABLE
    const dbmod = await import('../../src/db/index.js');
    const orig = dbmod.db.execute.bind(dbmod.db);
    dbmod.db.execute = () => Promise.reject(new Error('connection refused'));
    try { await H.review({ method: 'GET', url: '/api/pro/case-review', query: { view: 'overview' }, headers: { host: 'localhost', authorization: `Bearer ${tok(P.pro1)}` } }, r); } finally { dbmod.db.execute = orig; }
    expect(r.statusCode).toBe(503); expect(r.body.meetings).toBeUndefined();   // the session check or the service: either way an outage, never a list
  });
});
