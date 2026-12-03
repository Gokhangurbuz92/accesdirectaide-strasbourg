/**
 * R12 T4 — end of the processor agreement (GDPR art. 28(3)(g)), on REAL PostgreSQL THROUGH THE REAL API ENTRY (synthetic structures A and B):
 *  - the structure export returns the role-3 data ADA processes for it (organisation, reception counters, collective actions, allocation, frozen ABS files,
 *    workspace preferences) — never a participant of a collective session, never another structure's data; the export stays journalised (counts);
 *  - the requesting administrator of the structure waives the 30-day restitution window afterwards (« export effectué, effacement immédiat demandé »),
 *    journalised; another administrator cannot; the confirmation then runs before the 30 days;
 *  - every active administrator is told when the closure opens;
 *  - the closure DELETES the role-3 data (summary + ORGANIZATION_CLOSED audit row); a unit a task still names is kept emptied; a future published session
 *    is cancelled, a past one kept, a draft deleted; structure B is untouched.
 */
import { vi, afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';

vi.mock('../../api/_utils/pro-rdv-rate-limit.js', () => ({ enforceProRdvRateLimit: vi.fn().mockResolvedValue({ allowed: true }) }));
vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1'), getRateLimitStatus: vi.fn().mockReturnValue(429), rateLimitMiddleware: vi.fn() }));
vi.mock('../../api/_utils/kv.js', () => ({ kv: { incr: async () => 1, expire: async () => 1, get: async () => null, set: async () => 'OK', del: async () => 0 } }));

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now();
const S = { A: `t4-A-${TS}`, B: `t4-B-${TS}` };
const P = { admin: { id: `t4-adm-${TS}`, st: S.A, role: 'STRUCTURE_ADMIN' }, admin2: { id: `t4-adm2-${TS}`, st: S.A, role: 'STRUCTURE_ADMIN' }, pro: { id: `t4-pro-${TS}`, st: S.A, role: 'PRO' },
  b: { id: `t4-b-${TS}`, st: S.B, role: 'STRUCTURE_ADMIN' } };
const ADM = [`t4-r1-${TS}@example.test`, `t4-r2-${TS}@example.test`];
const CIT = `t4-cit-${TS}`;
const id = (k, st = 'A') => `t4-${k}-${st}-${TS}`;
function mkRes() {
  const headers = {}; const fin = [];
  return { statusCode: 200, body: null, headersSent: false, headers, on(e, l) { if (e === 'finish') fin.push(l); return this; }, setHeader(k, v) { headers[String(k).toLowerCase()] = String(v); }, getHeader(k) { return headers[String(k).toLowerCase()]; },
    status(c) { this.statusCode = c; return this; }, writeHead(c) { this.statusCode = c; return this; }, json(p) { this.body = p; fin.forEach((l) => l()); return this; }, send(p) { this.body = p; fin.forEach((l) => l()); return this; }, end(p) { if (p !== undefined) this.body = p; fin.forEach((l) => l()); return this; } };
}

describe.skipIf(!hasDatabase)('R12 T4 — closure restitution window, notice, complete export and erasure of role-3 data (real DB)', () => {
  let db, api, auth; let reqId; const tok = {};
  const call = async (method, url, { bearer, body } = {}) => {
    const u = new URL(url, 'http://localhost:3000');
    const req = { method, url, query: Object.fromEntries(u.searchParams), body: body ?? null, cookies: {}, headers: { host: 'localhost:3000', 'x-forwarded-proto': 'http', ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) } };
    const res = mkRes(); await api(req, res); return res;
  };
  const admin = (i) => auth.signAdminSessionToken({ email: ADM[i], role: 'admin', mfa_verified: true });
  const one = async (q) => Number((await db.execute(q)).rows[0]?.n || 0);
  const count = (table, sid) => one(sql`SELECT count(*)::int AS n FROM ${sql.raw(`"${table}"`)} WHERE "structureId" = ${sid}`);

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    api = (await import('../../api/index.js')).default; auth = await import('../../api/_utils/auth.js');
    process.env.MAILER_PROVIDER = 'test'; process.env.MAILER_FROM = 'qa@example.test';
    for (const sid of Object.values(S)) {
      const settings = { receptionCounts: { '2026-11-30': { _: { 'AN:RECEPTION_DESK:INFORMATION': 4 } } },
        collectiveActions: { [id('evDraft', sid === S.A ? 'A' : 'B')]: { v: 1, programmeCode: 'BUDGET', registrationMode: 'ON_SITE_ONLY', responsibleProUserIds: [], createdAt: '2026-11-01T10:00:00Z' },
          [id('evFuture', sid === S.A ? 'A' : 'B')]: { v: 1, programmeCode: 'DIGITAL_INCLUSION', registrationMode: 'ONLINE', responsibleProUserIds: [], createdAt: '2026-11-01T10:00:00Z' },
          [id('evPast', sid === S.A ? 'A' : 'B')]: { v: 1, programmeCode: 'RIGHTS', registrationMode: 'ONLINE', responsibleProUserIds: [], createdAt: '2026-10-01T10:00:00Z', attendance: { registeredAttended: 5, noShow: 1, walkIn: 2, recordedAt: '2026-10-20T10:00:00Z' } } },
        rdvBooking: { v: 2, confirmation: 'DIRECT' }, rdvMemberHours: { x: { v: 1, weekly: null, exceptions: [] } }, orgTemplate: 'generic' };
      await db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, verification_status, is_pro_enabled, settings_json, "updatedAt", "createdAt")
        VALUES (${sid}, ${'Org ' + sid}, ${sid}, 'association', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['tout_public'], ARRAY['social'], 'actif', 'VERIFIED', true, ${JSON.stringify(settings)}::jsonb, NOW(), NOW())`);
    }
    for (const p of Object.values(P)) await db.execute(sql`INSERT INTO "ProUser" (id, email, password_hash, role, status, "structureId", "notificationEmailEnabled", mfa_enabled, "updatedAt") VALUES (${p.id}, ${p.id + '@example.test'}, 'x', ${p.role}, 'active', ${p.st}, true, true, NOW())`);
    for (const p of Object.values(P)) tok[p.id] = auth.signProToken({ id: p.id, email: `${p.id}@example.test`, structureId: p.st, role: p.role });
    await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES (${CIT}, ${CIT + '@example.test'}, 'x', NOW(), NOW())`);
    for (const [st, sid, member] of [['A', S.A, P.pro.id], ['B', S.B, P.b.id]]) {
      await db.execute(sql`INSERT INTO "OrgUnit" (id, "structureId", kind, name, siret, "updatedAt") VALUES (${id('u1', st)}, ${sid}, 'ESTABLISHMENT', 'Siège', '12345678901234', NOW())`);
      await db.execute(sql`INSERT INTO "OrgUnit" (id, "structureId", "parentId", kind, name, "updatedAt") VALUES (${id('u2', st)}, ${sid}, ${id('u1', st)}, 'TEAM', 'Équipe accueil', NOW()), (${id('u3', st)}, ${sid}, ${id('u1', st)}, 'TEAM', 'Équipe RSA', NOW())`);
      await db.execute(sql`INSERT INTO "OrgUnitMember" (id, "structureId", "orgUnitId", "proUserId", "roleInUnit", "validTo", "updatedAt") VALUES (${id('m1', st)}, ${sid}, ${id('u2', st)}, ${member}, 'COORDINATOR', NULL, NOW()),
        (${id('m2', st)}, ${sid}, ${id('u3', st)}, ${member}, 'MEMBER', NULL, NOW())`);
      await db.execute(sql`INSERT INTO "ProUserFunction" (id, "structureId", "proUserId", "functionCode", "libraryVersion", "isPrimary", "updatedAt") VALUES (${id('f1', st)}, ${sid}, ${member}, 'social_worker', 'v1', true, NOW())`);
      await db.execute(sql`INSERT INTO "ProWorkspacePreference" ("proUserId", "structureId", layout, "savedViews", "updatedAt") VALUES (${member}, ${sid}, '{"widgets":["agenda"]}'::jsonb, '[{"page":"cases","filters":{"status":"OPEN"}}]'::jsonb, NOW())`);
      await db.execute(sql`INSERT INTO "ProRdvService" (id, "structureId", name, "durationMinutes", "isActive", "updatedAt") VALUES (${id('svc', st)}, ${sid}, 'Accueil', 30, true, NOW())`);
      await db.execute(sql`INSERT INTO "ProAppointment" (id, "structureId", "serviceId", "startAt", "endAt", status, "beneficiaryName", "citizenUserId", "createdByProUserId", "updatedAt") VALUES
        (${id('ap', st)}, ${sid}, ${id('svc', st)}, NOW() - interval '3 days', NOW() - interval '3 days' + interval '30 minutes', 'booked', 'Personne QA', ${CIT}, ${member}, NOW())`);
      await db.execute(sql`INSERT INTO "AppointmentAllocation" (id, "structureId", "appointmentId", mode, "ruleVersion", candidates, "candidateCount", "eligibleCount", "chosenProUserId", "reasonCodes", "capacityBasis")
        VALUES (${id('al', st)}, ${sid}, ${id('ap', st)}, 'AUTO', 'v2/1', ${JSON.stringify([{ m: member, codes: ['LOWEST_LOAD'] }])}::jsonb, 1, 1, ${member}, '{LOWEST_LOAD}'::text[], 'MEMBER_HOURS')`);
      await db.execute(sql`INSERT INTO "StructureResource" (id, "structureId", "orgUnitId", kind, label, "updatedAt") VALUES (${id('res', st)}, ${sid}, ${id('u2', st)}, 'ROOM', 'Salle 1', NOW())`);
      await db.execute(sql`INSERT INTO "AppointmentResource" ("appointmentId", "resourceId", "structureId", "updatedAt") VALUES (${id('ap', st)}, ${id('res', st)}, ${sid}, NOW())`);
      // a team task still names unit u3: the unit cannot go (FK, CHECK « TEAM ⇒ unit »)
      await db.execute(sql`INSERT INTO "ProTask" (id, "structureId", "taskTypeCode", "assigneeKind", "assigneeOrgUnitId", status, "updatedAt") VALUES (${id('task', st)}, ${sid}, 'CALL_BACK', 'TEAM', ${id('u3', st)}, 'OPEN', NOW())`);
      await db.execute(sql`INSERT INTO "PilotageAbsSnapshot" (id, "structureId", period, schema, classification, lines) VALUES (${id('abs', st)}, ${sid}, '2026-T3', 'ada.abs-structure.v1', 'ANONYMOUS_AGGREGATE', '[{"k":"total","v":12}]'::jsonb)`);
      const ev = (k, status, startsSql) => db.execute(sql`INSERT INTO "AcademyItem" (id, kind, status, slug, title, "organizerName", "startsAt", "endsAt", capacity, "venueName", "createdBy", "updatedBy", "approvedBy", "approvedAt", "publishedAt", "updatedAt")
        VALUES (${id(k, st)}, 'EVENT', ${status}, ${status === 'draft' ? null : id(k, st)}, ${'Atelier ' + k}, ${'Org ' + sid}, ${startsSql}, ${startsSql} + interval '2 hours', 20, 'Salle', ${'pro:' + member}, ${'pro:' + member},
          ${status === 'draft' ? null : 'qa@example.test'}, ${status === 'draft' ? null : new Date()}, ${status === 'draft' ? null : new Date()}, NOW())`);
      await ev('evDraft', 'draft', sql`NOW() + interval '20 days'`); await ev('evFuture', 'published', sql`NOW() + interval '10 days'`); await ev('evPast', 'published', sql`NOW() - interval '40 days'`);
    }
  }, 60000);
  afterAll(async () => {
    if (!db) return;
    const L = sql.join(Object.values(S).map((i) => sql`${i}`), sql`, `);
    for (const t of ['ProTask', 'AppointmentResource', 'StructureResource', 'AppointmentAllocation', 'ProAppointment', 'ProRdvService', 'ProWorkspacePreference', 'ProUserFunction', 'OrgUnitMember', 'PilotageAbsSnapshot', 'StructureRdvSettings', 'ProAuditLog']) {
      await db.execute(sql`DELETE FROM ${sql.raw(`"${t}"`)} WHERE "structureId" IN (${L})`).catch(() => {});
    }
    for (const q of [sql`UPDATE "OrgUnit" SET "parentId" = NULL WHERE "structureId" IN (${L})`, sql`DELETE FROM "OrgUnit" WHERE "structureId" IN (${L})`, sql`DELETE FROM "AcademyItem" WHERE id LIKE ${'t4-ev%-' + TS}`,
      sql`DELETE FROM "ProUser" WHERE "structureId" IN (${L})`, sql`DELETE FROM "DSRRequest" WHERE "subjectId" IN (${L})`, sql`DELETE FROM "EntityVersion" WHERE entity_id IN (${L})`,
      sql`DELETE FROM "Structure" WHERE id IN (${L})`, sql`DELETE FROM "CitizenUser" WHERE id = ${CIT}`]) await db.execute(q).catch(() => {});
  });

  it('the export returns the role-3 data of the structure (and only its own), journalised as counts', async () => {
    expect((await call('GET', '/api/pro/structure?export=1', { bearer: tok[P.pro.id] })).statusCode).toBe(403);   // administrators only
    const r = await call('GET', '/api/pro/structure?export=1', { bearer: tok[P.admin.id] });
    expect(r.statusCode, JSON.stringify(r.body)).toBe(200);
    const e = r.body.export;
    expect(e.memberIds.map((m) => m.id).sort()).toEqual([P.admin.id, P.admin2.id, P.pro.id].sort());
    expect(e.memberIds.find((m) => m.id === P.pro.id).email).toBe(`${P.pro.id}@example.test`);
    expect(e.organisation.units.map((u) => u.id).sort()).toEqual([id('u1'), id('u2'), id('u3')].sort());
    expect(e.organisation.units.find((u) => u.id === id('u1'))).toMatchObject({ kind: 'ESTABLISHMENT', name: 'Siège', siret: '12345678901234' });
    expect(e.organisation.memberships).toHaveLength(2);
    expect(e.organisation.memberships.find((m) => m.id === id('m1'))).toMatchObject({ orgUnitId: id('u2'), member: `${P.pro.id}@example.test`, roleInUnit: 'COORDINATOR', validTo: null });
    expect(e.organisation.memberships[0].validFrom).toBeTruthy();
    expect(e.organisation.functions).toEqual([expect.objectContaining({ member: `${P.pro.id}@example.test`, functionCode: 'social_worker', isPrimary: true, validTo: null })]);
    expect(e.receptionCounts).toEqual({ '2026-11-30': { _: { 'AN:RECEPTION_DESK:INFORMATION': 4 } } });
    expect(e.collectiveActions).toHaveLength(3);
    const past = e.collectiveActions.find((c) => c.id === id('evPast'));
    expect(past).toMatchObject({ programmeCode: 'RIGHTS', registrationMode: 'ONLINE', attendance: { registeredAttended: 5, noShow: 1, walkIn: 2 } });
    expect(past.session).toMatchObject({ id: id('evPast'), status: 'published', title: 'Atelier evPast' });
    expect(JSON.stringify(e.collectiveActions)).not.toMatch(/registrations|accessibilityNeed/);   // never a participant
    expect(e.allocation.bookingConfiguration).toEqual({ v: 2, confirmation: 'DIRECT' });
    expect(e.allocation.memberHours).toEqual({ x: { v: 1, weekly: null, exceptions: [] } });
    expect(e.allocation.records).toEqual([expect.objectContaining({ id: id('al'), appointmentId: id('ap'), mode: 'AUTO', chosenProUserId: P.pro.id, reasonCodes: ['LOWEST_LOAD'] })]);
    expect(e.allocation.resources).toEqual([expect.objectContaining({ id: id('res'), kind: 'ROOM', label: 'Salle 1' })]);
    expect(e.allocation.reservations).toEqual([expect.objectContaining({ appointmentId: id('ap'), resourceId: id('res'), unitsReserved: 1 })]);
    expect(e.pilotageAbsSnapshots).toEqual([expect.objectContaining({ period: '2026-T3', classification: 'ANONYMOUS_AGGREGATE', lines: [{ k: 'total', v: 12 }] })]);
    expect(e.workspacePreferences).toEqual([expect.objectContaining({ proUserId: P.pro.id, member: `${P.pro.id}@example.test`, layout: { widgets: ['agenda'] } })]);
    const all = JSON.stringify(e);
    expect(all).not.toContain(S.B); expect(all).not.toContain(P.b.id); expect(all).not.toContain('Personne QA'); expect(all).not.toContain(CIT);
    const j = (await db.execute(sql`SELECT details AS metadata FROM "AuditLog" WHERE action = 'ORGANIZATION_EXPORTED' AND details->>'structureId' = ${S.A}`)).rows;
    expect(j).toHaveLength(1);
    expect(j[0].metadata).toMatchObject({ orgUnits: 3, unitMemberships: 2, functions: 1, receptionDays: 1, collectiveActions: 3, allocationRecords: 1, pilotageSnapshots: 1, workspacePreferences: 1 });
  });

  it('the closure request: every active administrator is told; the window is waived only by the administrator who asked, journalised', async () => {
    const r = await call('POST', '/api/pro/structure', { bearer: tok[P.admin.id], body: { action: 'request_closure', reason: 'Fin de notre activité sur AccèsDirectAide.' } });
    expect([r.statusCode, r.body.request.restitutionWaived], JSON.stringify(r.body)).toEqual([201, false]); reqId = r.body.request.id;
    expect(r.body.notice).toEqual({ administrators: 2, notified: 2 });
    const { __getTestOutbox } = await import('../../api/_utils/mailer.js');
    const mails = __getTestOutbox().filter((m) => m.category === 'organization-closure-notice' && [P.admin.id, P.admin2.id, P.pro.id].map((x) => `${x}@example.test`).includes(m.to));
    expect(mails.map((m) => m.to).sort()).toEqual([`${P.admin.id}@example.test`, `${P.admin2.id}@example.test`].sort());
    expect(mails[0].text).toContain(`Org ${S.A}`); expect(mails[0].text).not.toMatch(/Fin de notre activité/); expect(mails[0].text).not.toContain('Personne QA');
    // ADA cannot confirm before the window
    expect((await call('POST', '/api/admin/org-closure', { bearer: admin(0), body: { id: reqId, decision: 'APPROVE' } })).statusCode).toBe(200);
    const pa = (await call('GET', '/api/admin/org-closure', { bearer: admin(1) })).body.requests.find((x) => x.id === reqId).proposedAt;
    await call('GET', `/api/admin/org-closure?id=${reqId}`, { bearer: admin(1) });
    const early = await call('POST', '/api/admin/org-closure', { bearer: admin(1), body: { id: reqId, action: 'confirm', proposedAt: pa, note: 'Relu, conforme.' } });
    expect([early.statusCode, early.body.error]).toEqual([409, 'CLOSURE_RESTITUTION_WINDOW']);
    expect(Date.parse(early.body.earliestErasureAt)).toBeGreaterThan(Date.now() + 29 * 864e5);
    // another administrator of the structure cannot waive for the one who asked
    expect((await call('GET', '/api/pro/structure', { bearer: tok[P.admin2.id] })).body.closure).toMatchObject({ canWaive: false });
    expect((await call('POST', '/api/pro/structure', { bearer: tok[P.admin2.id], body: { action: 'request_closure', waiveRestitutionWindow: true } })).body.error).toBe('CLOSURE_WAIVER_NOT_ALLOWED');
    expect((await call('GET', '/api/pro/structure', { bearer: tok[P.admin.id] })).body.closure).toMatchObject({ canWaive: true, restitutionWaived: false });
    const w = await call('POST', '/api/pro/structure', { bearer: tok[P.admin.id], body: { action: 'request_closure', waiveRestitutionWindow: true } });
    expect([w.statusCode, w.body.request.restitutionWaived]).toEqual([200, true]);
    expect((await call('GET', '/api/pro/structure', { bearer: tok[P.admin.id] })).body.closure).toMatchObject({ canWaive: false, restitutionWaived: true });
    const journal = (await db.execute(sql`SELECT actor_id, details FROM "AuditLog" WHERE action = 'ORGANIZATION_CLOSURE_RESTITUTION_WAIVED' AND entity_id = ${S.A}`)).rows;
    expect(journal).toEqual([{ actor_id: P.admin.id, details: { requestId: reqId, statement: 'export effectué, effacement immédiat demandé' } }]);
    expect((await call('GET', '/api/admin/org-closure', { bearer: admin(1) })).body.requests.find((x) => x.id === reqId)).toMatchObject({ restitutionWaived: true });
  });

  it('after the waiver the closure runs before the 30 days and DELETES the role-3 data; B is untouched', async () => {
    const pa = (await call('GET', '/api/admin/org-closure', { bearer: admin(1) })).body.requests.find((x) => x.id === reqId).proposedAt;
    const done = await call('POST', '/api/admin/org-closure', { bearer: admin(1), body: { id: reqId, action: 'confirm', proposedAt: pa, note: 'Relu, export confirmé par la structure.' } });
    expect([done.statusCode, done.body.request?.status], JSON.stringify(done.body)).toEqual([200, 'COMPLETED']);
    expect(done.body.summary).toMatchObject({ orgMembershipsErased: 2, orgFunctionsErased: 1, allocationRecordsErased: 1, appointmentResourcesErased: 1, structureResourcesErased: 1,
      orgUnitsErased: 2, orgUnitsKeptReferenced: 1, receptionCounterDaysErased: 1, collectiveActionRecordsErased: 3, bookingSettingsErased: 2, collectiveDraftsErased: 1,
      collectiveSessionsCancelled: 1, pilotageSnapshotsErased: 1 });
    expect(done.body.summary.savedViewsErased + done.body.summary.workspacePreferencesErased).toBe(1);
    for (const t of ['OrgUnitMember', 'ProUserFunction', 'ProWorkspacePreference', 'AppointmentAllocation', 'AppointmentResource', 'StructureResource', 'PilotageAbsSnapshot']) expect(await count(t, S.A), t).toBe(0);
    expect((await db.execute(sql`SELECT id, name, siret, "parentId", "isActive" FROM "OrgUnit" WHERE "structureId" = ${S.A}`)).rows).toEqual([{ id: id('u3'), name: 'Unité supprimée (structure fermée)', siret: null, parentId: null, isActive: false }]);
    expect(await one(sql`SELECT count(*)::int AS n FROM "ProTask" WHERE id = ${id('task')}`)).toBe(1);   // the task row stays with the case history
    const s = (await db.execute(sql`SELECT settings_json AS s FROM "Structure" WHERE id = ${S.A}`)).rows[0].s;
    for (const k of ['receptionCounts', 'collectiveActions', 'rdvBooking', 'rdvMemberHours']) expect(s, k).not.toHaveProperty(k);
    expect(s.orgTemplate).toBe('generic');   // configuration without personal data stays
    const ev = Object.fromEntries((await db.execute(sql`SELECT id, status FROM "AcademyItem" WHERE id IN (${id('evDraft')}, ${id('evFuture')}, ${id('evPast')})`)).rows.map((r) => [r.id, r.status]));
    expect(ev).toEqual({ [id('evFuture')]: 'cancelled', [id('evPast')]: 'published' });
    expect((await db.execute(sql`SELECT status FROM "ProAppointment" WHERE id = ${id('ap')}`)).rows[0].status).toBe('booked');   // the person's past appointment stays
    const audited = (await db.execute(sql`SELECT details FROM "AuditLog" WHERE action = 'ORGANIZATION_CLOSED' AND entity_id = ${S.A}`)).rows[0].details;
    expect(audited).toMatchObject({ requestId: reqId, orgUnitsErased: 2, orgMembershipsErased: 2, allocationRecordsErased: 1, collectiveDraftsErased: 1, receptionCounterDaysErased: 1 });
    // B keeps everything
    for (const t of ['OrgUnit', 'OrgUnitMember', 'ProUserFunction', 'ProWorkspacePreference', 'AppointmentAllocation', 'AppointmentResource', 'StructureResource', 'PilotageAbsSnapshot']) expect(await count(t, S.B), t).toBeGreaterThan(0);
    const sb = (await db.execute(sql`SELECT settings_json AS s FROM "Structure" WHERE id = ${S.B}`)).rows[0].s;
    expect(Object.keys(sb.collectiveActions)).toHaveLength(3); expect(sb.receptionCounts).toBeTruthy();
    expect(await one(sql`SELECT count(*)::int AS n FROM "AcademyItem" WHERE id IN (${id('evDraft', 'B')}, ${id('evFuture', 'B')}) AND status IN ('draft', 'published')`)).toBe(2);
  });
});
