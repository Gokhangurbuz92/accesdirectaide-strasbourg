/**
 * R11-P — the adaptive workspace and the internal organisation on a REAL PostgreSQL (migration 0066 applied). Synthetic data only.
 * Run: ADA_TEST_DB=ada_r11p_org_test node …/runint2.mjs tests/integration/r11p-workspace-org-db.test.js
 *
 * Covers: template apply (non-destructive, stale preview refused, re-apply idempotent, MJPM behind a verified authority); multi-function member and the
 * confirmation the allocation engine requires; controlled exceptions; part-time member across two services and units; replacement window (absence
 * covered, allocation cover limited to the window); readiness checks through the allocation eligibility module and service pools; the composed
 * workspace (never grants, personalisation limited to authorised widgets); unit manager read-only; departure (team screen) and revocation end the
 * organisation links; organisation closure; cross-tenant attempts on every new route and operation.
 */
import { vi } from 'vitest';
vi.stubEnv('MAILER_PROVIDER', 'test');
vi.stubEnv('MAILER_FROM', 'noreply@example.test');
vi.stubEnv('AUTH_SECRET', 'test-auth-secret-for-r11p-workspace-org-db');
vi.mock('@sentry/node', () => ({ captureException: vi.fn(), default: { captureException: vi.fn() } }));
vi.mock('../../api/_utils/rateLimit.js', () => ({
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }),
  getClientIp: vi.fn().mockReturnValue('127.0.0.1'),
  getRateLimitStatus: vi.fn().mockReturnValue(429),
}));
vi.mock('../../api/_utils/kv.js', () => ({ kv: { incr: async () => 1, expire: async () => 1, get: async () => null, set: async () => 'OK', del: async () => 0 } }));

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { DAY, clients, ids, seedPros, seedStructure, setBooking } from './helpers/r11d-fixtures.mjs';

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now();
const { S, pro, svc } = ids('r11p', TS);
const A = S('a'); const B = S('b'); const L = S('l');
const S1 = svc(1, A.id); const S2 = svc(2, A.id); const S3 = svc(3, A.id); const BS = svc(1, B.id);
const ADM = pro('adm', A.id, { role: 'STRUCTURE_ADMIN', name: 'Admin Fictif' });
const A1 = pro('1', A.id, { name: 'Multi Fonctions', job: 'Assistante sociale' });
const A2 = pro('2', A.id, { name: 'Temps Partiel' });
const A3 = pro('3', A.id, { name: 'Absente Fictive' });
const A4 = pro('4', A.id, { name: 'Remplaçant Fictif' });
const A5 = pro('5', A.id, { name: 'Responsable Unité' });
const A6 = pro('6', A.id, { name: 'Simple Membre' });
const A7 = pro('7', A.id, { name: 'Départ Fictif' });
const BA = pro('ba', B.id, { role: 'STRUCTURE_ADMIN' }); const B1 = pro('b1', B.id, { name: 'Autre Structure' });
const LA = pro('la', L.id, { role: 'STRUCTURE_ADMIN' }); const L1 = pro('l1', L.id);

const A_CONFIG = { v: 2, confirmation: 'DIRECT', services: { [S3]: { requiredFunctions: ['social.referent_rsa'] } },
  team: { enabled: true, members: {
    [A1.id]: { bookable: true, serviceIds: [S3] },
    [A2.id]: { bookable: true, serviceIds: [S1, S2], capacity: { minutesPerWeek: 600 } },
    [A3.id]: { bookable: true, serviceIds: [S1] },
    [A4.id]: { bookable: true, serviceIds: [S2] },
    [A6.id]: { bookable: true, serviceIds: [] },
  } },
  allocation: { engine: 'V2', continuity: false, waitlist: false, offerHours: 24 }, publicChoice: { nominative: false, previous: false } };

describe.skipIf(!hasDatabase)('R11-P workspace and organisation (real DB)', () => {
  let db, auth, userAuth, orgHandler, wsHandler, teamHandler, invoke, org, alloc;
  const orgGet = (who, query) => invoke(orgHandler, who, { url: '/api/pro/org', query });
  const orgPost = (who, body) => invoke(orgHandler, who, { method: 'POST', url: '/api/pro/org', body });
  const count = async (q) => Number((await db.execute(q)).rows[0].n);
  const unitByName = async (sid, name) => (await db.execute(sql`SELECT id FROM "OrgUnit" WHERE "structureId" = ${sid} AND name = ${name}`)).rows[0]?.id;

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    auth = await import('../../api/_utils/auth.js');
    userAuth = await import('../../api/_utils/user-auth.js');
    orgHandler = (await import('../../api/_handlers/pro/org.js')).default;
    wsHandler = (await import('../../api/_handlers/pro/workspace.js')).default;
    teamHandler = (await import('../../api/_handlers/pro/team.js')).default;
    org = await import('../../api/_services/pro-org.js');
    alloc = await import('../../api/_services/rdv-allocation.js');
    ({ invoke } = clients({ rdv: () => null, userAuth, auth }));
    await seedStructure(db, sql, A, [{ id: S1, name: 'Accueil social' }, { id: S2, name: 'Conseil budgétaire' }, { id: S3, name: 'Accompagnement RSA' }]);
    await seedStructure(db, sql, B, [{ id: BS, name: 'Service B' }]);
    await seedStructure(db, sql, L, []);
    await seedPros(db, sql, [ADM, A1, A2, A3, A4, A5, A6, A7, BA, B1, LA, L1]);
    await setBooking(db, sql, A.id, A_CONFIG);
    // the structure already had its own « Direction » establishment and a unit of its own (they must survive the template untouched)
    await db.execute(sql`INSERT INTO "OrgUnit" (id, "structureId", kind, name, "isActive", "updatedAt") VALUES (${'own-dir-' + TS}, ${A.id}, 'ESTABLISHMENT', 'Direction', true, NOW()),
      (${'own-x-' + TS}, ${A.id}, 'TEAM', 'Équipe historique', true, NOW())`);
    await db.execute(sql`INSERT INTO "OrgUnit" (id, "structureId", kind, name, "isActive", "updatedAt") VALUES (${'b-unit-' + TS}, ${B.id}, 'SERVICE', 'Unité B', true, NOW())`);
  }, 60000);

  afterAll(async () => { /* disposable ada_r11p_* database */ });

  it('template: preview, explicit confirmation, stale preview refused, non-destructive apply, inactive drafts mapped to functions; re-apply creates nothing', async () => {
    const before = (await db.execute(sql`SELECT settings_json -> 'rdvBooking' AS b FROM "Structure" WHERE id = ${A.id}`)).rows[0].b;
    const p = await orgGet(ADM, { view: 'preview', key: 'ccas' });
    expect(p.statusCode, JSON.stringify(p.body)).toBe(200);
    expect(p.body.plan.units.find((u) => u.ref === 'dir')).toMatchObject({ action: 'KEEP', existingId: 'own-dir-' + TS });
    expect(p.body.plan.counts).toEqual({ unitsToCreate: 3, servicesToCreate: 4 });   // « Conseil budgétaire » exists already
    expect((await orgPost(ADM, { op: 'template.apply', key: 'ccas', hash: p.body.plan.hash })).body.code).toBe('CONFIRMATION_REQUIRED');
    expect((await orgPost(A6, { op: 'template.apply', key: 'ccas', hash: p.body.plan.hash, confirm: true })).statusCode).toBe(403);
    const stale = await orgPost(ADM, { op: 'template.apply', key: 'ccas', hash: 'deadbeef', confirm: true });
    expect(stale.statusCode).toBe(409);
    expect(stale.body.code).toBe('PREVIEW_STALE');
    const ok = await orgPost(ADM, { op: 'template.apply', key: 'ccas', version: p.body.plan.templateVersion, hash: p.body.plan.hash, confirm: true });
    expect(ok.statusCode, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body).toMatchObject({ unitsCreated: 3, servicesCreated: 4, templateChoice: 'SET', mappedFunctions: true });
    // existing rows untouched; drafts inactive; booking config: only the NEW services got a function mapping, nothing else changed
    expect((await db.execute(sql`SELECT name, kind, "isActive", "parentId" FROM "OrgUnit" WHERE id = ${'own-x-' + TS}`)).rows[0]).toEqual({ name: 'Équipe historique', kind: 'TEAM', isActive: true, parentId: null });
    expect(await count(sql`SELECT count(*) AS n FROM "ProRdvService" WHERE "structureId" = ${A.id} AND "isActive" = false`)).toBe(4);
    expect(await count(sql`SELECT count(*) AS n FROM "ProRdvService" WHERE "structureId" = ${A.id} AND "isActive" = true`)).toBe(3);
    const after = (await db.execute(sql`SELECT settings_json AS s FROM "Structure" WHERE id = ${A.id}`)).rows[0].s;
    // same MEANING (the stored shape is normalised by the existing writer, e.g. an explicit `selectable: false`)
    const { parseBookingConfig } = await import('../../api/_services/rdv-booking-config.js');
    expect(parseBookingConfig(after.rdvBooking).team).toEqual(parseBookingConfig(before).team);
    expect(parseBookingConfig(after.rdvBooking).services[S3]).toEqual(parseBookingConfig(before).services[S3]);
    expect(parseBookingConfig(after.rdvBooking).allocation).toEqual(parseBookingConfig(before).allocation);
    for (const id of ok.body.createdServiceIds) {
      expect(after.rdvBooking.services[id].requiredFunctions.length).toBeGreaterThan(0);
      expect(after.serviceTaxonomy[id].every((d) => /^[a-z-]+\/[a-z-]+$/.test(d))).toBe(true);
    }
    expect(after.orgTemplate).toMatchObject({ key: 'ccas', version: p.body.plan.templateVersion });
    // the children of the KEPT « Direction » hang under it
    expect(await count(sql`SELECT count(*) AS n FROM "OrgUnit" WHERE "parentId" = ${'own-dir-' + TS}`)).toBe(3);
    // re-apply: idempotent
    const units = await count(sql`SELECT count(*) AS n FROM "OrgUnit" WHERE "structureId" = ${A.id}`);
    const p2 = await orgGet(ADM, { view: 'preview', key: 'ccas' });
    expect(p2.body.plan.counts).toEqual({ unitsToCreate: 0, servicesToCreate: 0 });
    const again = await orgPost(ADM, { op: 'template.apply', key: 'ccas', hash: p2.body.plan.hash, confirm: true });
    expect(again.body).toMatchObject({ unitsCreated: 0, servicesCreated: 0, templateChoice: 'KEEP' });
    expect(await count(sql`SELECT count(*) AS n FROM "OrgUnit" WHERE "structureId" = ${A.id}`)).toBe(units);
    expect((await db.execute(sql`SELECT settings_json -> 'orgTemplate' AS t FROM "Structure" WHERE id = ${A.id}`)).rows[0].t).toEqual(after.orgTemplate);
  });

  it('two concurrent applies of the same preview create the units once', async () => {
    const p = await orgGet(LA, { view: 'preview', key: 'association' });
    const [x, y] = await Promise.all([1, 2].map(() => orgPost(LA, { op: 'template.apply', key: 'association', hash: p.body.plan.hash, confirm: true })));
    expect([x.statusCode, y.statusCode].sort()).toEqual([200, 409]);   // the second sees the new units: its preview is stale
    expect(await count(sql`SELECT count(*) AS n FROM "OrgUnit" WHERE "structureId" = ${L.id}`)).toBe(4);
  });

  it('MJPM template and functions need a verified authority (FINESS 340 verified), never a declaration', async () => {
    const refused = await orgGet(LA, { view: 'preview', key: 'mjpm_service' });
    expect(refused.body.plan.authorityMissing).toBe(true);
    const apply = await orgPost(LA, { op: 'template.apply', key: 'mjpm_service', hash: refused.body.plan.hash, confirm: true });
    expect(apply.body.code).toBe('AUTHORITY_NOT_VERIFIED');
    expect((await orgPost(LA, { op: 'functions', proUserIds: [L1.id], add: ['juridique.mjpm'], confirm: true })).body.code).toBe('AUTHORITY_NOT_VERIFIED');
    await db.execute(sql`UPDATE "Structure" SET type_finess = '340', numero_finess = ${'67' + String(TS).slice(-7)} WHERE id = ${L.id}`);   // declared, not verified
    await db.execute(sql`UPDATE "Structure" SET verification_status = 'PENDING' WHERE id = ${L.id}`);
    expect((await orgPost(LA, { op: 'functions', proUserIds: [L1.id], add: ['juridique.mjpm'], confirm: true, exceptionCode: 'OTHER_DOCUMENTED' })).body.code).toBe('AUTHORITY_NOT_VERIFIED');
    await db.execute(sql`UPDATE "Structure" SET verification_status = 'VERIFIED' WHERE id = ${L.id}`);
    expect((await orgGet(LA, { view: 'preview', key: 'mjpm_service' })).body.plan.authorityMissing).toBe(false);
    const ok = await orgPost(LA, { op: 'functions', proUserIds: [L1.id], add: ['juridique.mjpm'], confirm: true, exceptionCode: 'OTHER_DOCUMENTED' });
    expect(ok.statusCode, JSON.stringify(ok.body)).toBe(200);
  });

  it('multi-function member: several functions, confirmation required before the allocation uses them; job title never counts', async () => {
    const at = new Date(Date.now() + 3 * DAY);
    const config = await (await import('../../api/_services/rdv-booking-config.js')).readBookingConfig(A.id);
    const eligibleFor = async (serviceId) => (await alloc.evaluateTeamV2(db, { structureId: A.id, serviceId, mode: null, config, at })).eligible.map((e) => e.id);
    expect(await eligibleFor(S3)).toEqual([]);   // A1 has the job title « Assistante sociale » but no confirmed function
    const add = await orgPost(ADM, { op: 'functions', proUserIds: [A1.id], add: ['social.referent_rsa', 'social.cesf', 'resp.logement'], primary: 'social.cesf', confirm: false });
    expect(add.statusCode, JSON.stringify(add.body)).toBe(200);
    expect(add.body.added).toBe(3);
    expect(await eligibleFor(S3)).toEqual([]);   // assigned, not confirmed
    const conf = await orgPost(ADM, { op: 'functions.confirm', proUserIds: [A1.id] });
    expect(conf.body.confirmed).toBe(3);
    expect(await eligibleFor(S3)).toEqual([A1.id]);
    const rows = (await db.execute(sql`SELECT "functionCode" AS c, "isPrimary" AS p, "libraryVersion" AS v FROM "ProUserFunction" WHERE "proUserId" = ${A1.id} AND "validTo" IS NULL ORDER BY c`)).rows;
    expect(rows.map((r) => r.c)).toEqual(['resp.logement', 'social.cesf', 'social.referent_rsa']);
    expect(rows.find((r) => r.c === 'social.cesf').p).toBe(true);
    // idempotent re-assignment; an unknown code; a function outside the template needs an exception; more than four functions too
    expect((await orgPost(ADM, { op: 'functions', proUserIds: [A1.id], add: ['social.cesf'], confirm: true })).body.added).toBe(0);
    expect((await orgPost(ADM, { op: 'functions', proUserIds: [A1.id], add: ['social.nope'] })).body.code).toBe('UNKNOWN_FUNCTION');
    const outside = await orgPost(ADM, { op: 'functions', proUserIds: [A1.id], add: ['psy.psychologue'], confirm: true });
    expect(outside.statusCode).toBe(409);
    expect(outside.body).toMatchObject({ code: 'EXCEPTION_REQUIRED', outsideTemplate: ['psy.psychologue'] });
    const exc = await orgPost(ADM, { op: 'functions', proUserIds: [A1.id], add: ['psy.psychologue'], confirm: true, exceptionCode: 'MULTIDISCIPLINARY_ROLE' });
    expect(exc.statusCode).toBe(200);
    expect(await count(sql`SELECT count(*) AS n FROM "AuditLog" WHERE action = 'ORG_FUNCTION_EXCEPTION' AND actor_id = ${ADM.id}`)).toBe(1);
    const five = await orgPost(ADM, { op: 'functions', proUserIds: [A1.id], add: ['social.assistant_service_social', 'accueil.charge_accueil'], confirm: true });
    expect(five.body.code).toBe('EXCEPTION_REQUIRED');
    expect(five.body.tooManyFunctions).toEqual([A1.id]);
    // removal ends the function (history kept), allocation stops using it at once
    const rm = await orgPost(ADM, { op: 'functions', proUserIds: [A1.id], remove: ['social.referent_rsa'] });
    expect(rm.body.ended).toBe(1);
    expect(await eligibleFor(S3)).toEqual([]);
    expect(await count(sql`SELECT count(*) AS n FROM "ProUserFunction" WHERE "proUserId" = ${A1.id} AND "functionCode" = 'social.referent_rsa' AND "validTo" IS NOT NULL`)).toBe(1);
    await orgPost(ADM, { op: 'functions', proUserIds: [A1.id], add: ['social.referent_rsa'], confirm: true });
  });

  it('bulk configuration: one call gives several members the same functions; « confirm all » confirms the pending ones', async () => {
    const r = await orgPost(ADM, { op: 'functions', proUserIds: [A2.id, A3.id, A4.id], add: ['social.cesf'], confirm: false });
    expect(r.body).toMatchObject({ added: 3, members: 3 });
    const all = await orgPost(ADM, { op: 'functions.confirm', all: true });
    expect(all.body.confirmed).toBe(3);
  });

  it('part-time member across two services and two units: memberships with validity, both services eligible, capacity kept', async () => {
    const acc = await unitByName(A.id, 'Accueil'); const soc = await unitByName(A.id, 'Action sociale');
    for (const unitId of [acc, soc]) expect((await orgPost(ADM, { op: 'membership', unitId, proUserId: A2.id })).statusCode).toBe(201);
    expect((await orgPost(ADM, { op: 'membership', unitId: acc, proUserId: A2.id })).body.code).toBe('ALREADY_MEMBER');
    const config = await (await import('../../api/_services/rdv-booking-config.js')).readBookingConfig(A.id);
    const at = new Date(Date.now() + 2 * DAY);
    for (const s of [S1, S2]) expect((await alloc.evaluateTeamV2(db, { structureId: A.id, serviceId: s, mode: null, config, at })).eligible.map((e) => e.id)).toContain(A2.id);
    expect(config.team.members[A2.id].capacity).toEqual({ minutesPerWeek: 600 });
    const ov = await orgGet(ADM, { view: 'overview' });
    expect(ov.body.memberships.filter((m) => m.proUserId === A2.id && m.current).length).toBe(2);
  });

  it('replacement window: the absence is shown covered; the replacement covers the absent colleague’s service inside the window only', async () => {
    const from = new Date(Date.now() + 5 * DAY); const to = new Date(Date.now() + 9 * DAY);
    await db.execute(sql`INSERT INTO "ProTimeOff" (id, "structureId", "proUserId", "startAt", "endAt", reason, "updatedAt") VALUES (${'off-' + TS}, ${A.id}, ${A3.id}, ${from}, ${to}, 'raison privée', NOW())`);
    let abs = await orgGet(ADM, { view: 'absences' });
    expect(abs.body.absences.find((a) => a.proUserId === A3.id)).toMatchObject({ covered: false });
    expect(JSON.stringify(abs.body)).not.toContain('raison privée');   // the reason of an absence is never shown
    const acc = await unitByName(A.id, 'Accueil');
    expect((await orgPost(ADM, { op: 'membership', unitId: acc, proUserId: A4.id, assignmentKind: 'REPLACEMENT' })).body.code).toBe('END_DATE_REQUIRED');
    expect((await orgPost(ADM, { op: 'membership', unitId: acc, proUserId: A4.id, assignmentKind: 'REPLACEMENT', validFrom: from.toISOString(), validTo: to.toISOString() })).body.code).toBe('REPLACED_MEMBER_REQUIRED');
    const rep = await orgPost(ADM, { op: 'membership', unitId: acc, proUserId: A4.id, assignmentKind: 'REPLACEMENT', replacesProUserId: A3.id, validFrom: from.toISOString(), validTo: to.toISOString() });
    expect(rep.statusCode, JSON.stringify(rep.body)).toBe(201);
    abs = await orgGet(ADM, { view: 'absences' });
    expect(abs.body.absences.find((a) => a.proUserId === A3.id).covered).toBe(true);
    expect(abs.body.assignments.map((a) => a.id)).toContain(rep.body.id);
    const config = await (await import('../../api/_services/rdv-booking-config.js')).readBookingConfig(A.id);
    const inside = await alloc.evaluateTeamV2(db, { structureId: A.id, serviceId: S1, mode: null, config, at: new Date(from.getTime() + DAY) });
    const a4 = inside.eligible.find((e) => e.id === A4.id);
    expect(a4.windows).toEqual([{ start: from, end: to }]);   // A4 serves S1 only inside the replacement window
    const outside = await alloc.evaluateTeamV2(db, { structureId: A.id, serviceId: S1, mode: null, config, at: new Date(to.getTime() + 3 * DAY) });
    expect(outside.eligible.map((e) => e.id)).not.toContain(A4.id);
    // no case file moved by a replacement: the case tables were not touched
    expect(await count(sql`SELECT count(*) AS n FROM "ProCase" WHERE "structureId" = ${A.id}`)).toBe(0);
  });

  it('readiness: computed with the allocation eligibility; service pools derived from confirmed functions, applied only by an explicit click', async () => {
    const r = await orgGet(ADM, { view: 'readiness' });
    expect(r.statusCode).toBe(200);
    const codes = Object.fromEntries(r.body.checks.map((c) => [c.code, c]));
    expect(codes.MEMBERS_WITHOUT_FUNCTIONS.items).toEqual(expect.arrayContaining([ADM.id, A5.id, A6.id, A7.id]));
    expect(codes.MEMBERS_WITHOUT_FUNCTIONS.items).not.toContain(A1.id);
    expect(codes.MEMBERS_WITH_UNCONFIRMED_EMPTY_SCOPE.items).toEqual([A6.id]);
    expect(codes.SERVICE_DRAFTS_INACTIVE.items.length).toBe(4);
    expect(codes.SERVICES_WITHOUT_FUNCTION_MAPPING.items).toEqual(expect.arrayContaining([S1, S2]));
    expect(codes.SERVICES_WITHOUT_ELIGIBLE_MEMBERS).toBeUndefined();   // S1: A2 / A3, S2: A2 / A4, S3: A1
    // a draft that requires social.cesf: A2, A3, A4 hold it confirmed and are bookable → suggested; A1 too (cesf confirmed)
    const draft = r.body.services.find((s) => !s.isActive && s.requiredFunctions.includes('social.cesf'));
    const pool = r.body.poolSuggestions.find((p) => p.serviceId === draft.id);
    expect(pool.memberIds).toEqual(expect.arrayContaining([A1.id, A2.id, A3.id, A4.id]));
    expect(pool.memberIds).not.toContain(A6.id);   // no confirmed function
    expect((await orgPost(ADM, { op: 'pool', serviceId: draft.id, proUserIds: [A6.id] })).body.code).toBe('NOT_IN_POOL');
    const ok = await orgPost(ADM, { op: 'pool', serviceId: draft.id, proUserIds: [A2.id] });
    expect(ok.statusCode, JSON.stringify(ok.body)).toBe(200);
    const cfg = (await db.execute(sql`SELECT settings_json -> 'rdvBooking' -> 'team' -> 'members' AS m FROM "Structure" WHERE id = ${A.id}`)).rows[0].m;
    expect(cfg[A2.id].serviceIds).toEqual([S1, S2, draft.id]);
    expect(cfg[A2.id].capacity).toEqual({ minutesPerWeek: 600 });   // nothing else changed
    // a service nobody can take is BLOCKING
    await db.execute(sql`UPDATE "ProRdvService" SET "isActive" = true WHERE id = ${r.body.services.find((s) => !s.isActive && s.id !== draft.id).id}`);
    const r2 = await orgGet(ADM, { view: 'readiness' });
    expect(r2.body.ready).toBe(false);
    expect(r2.body.checks.find((c) => c.code === 'SERVICES_WITHOUT_ELIGIBLE_MEMBERS').severity).toBe('BLOCKING');
  });

  it('composed workspace: functions shape it, it never grants, personalisation limited to authorised widgets', async () => {
    const w = await invoke(wsHandler, A1, { url: '/api/pro/workspace' });
    expect(w.statusCode, JSON.stringify(w.body)).toBe(200);
    expect(w.body.available).toBe(true);
    expect(w.body.functions.find((f) => f.code === 'social.cesf').state).toBe('ACTIVE');
    const nav = w.body.navigation.map((n) => n.id);
    for (const id of ['structure', 'team', 'organisation', 'audit', 'reports']) expect(nav).not.toContain(id);   // a plain member
    expect(w.body.navigation.find((n) => n.id === 'cases').primary).toBe(true);
    expect(w.body.availableWidgets).not.toContain('setup_readiness');
    expect(w.body.template).toMatchObject({ key: 'ccas' });
    const refused = await invoke(wsHandler, A1, { method: 'PUT', url: '/api/pro/workspace', body: { layout: { widgets: ['setup_readiness'] } } });
    expect(refused.statusCode).toBe(400);
    expect(refused.body.code).toBe('WIDGET_NOT_AUTHORISED');
    const badView = await invoke(wsHandler, A1, { method: 'PUT', url: '/api/pro/workspace', body: { savedViews: [{ id: 'v1', name: 'Équipe', screen: 'team', params: {} }] } });
    expect(badView.body.code).toBe('SAVED_VIEWS_INVALID');
    const ok = await invoke(wsHandler, A1, { method: 'PUT', url: '/api/pro/workspace', body: { layout: { widgets: ['messages', 'deadlines'], hidden: ['alerts'] },
      savedViews: [{ id: 'v1', name: 'Dossiers ouverts', screen: 'cases', params: { status: 'OPEN' } }] } });
    expect(ok.statusCode, JSON.stringify(ok.body)).toBe(200);
    const again = await invoke(wsHandler, A1, { url: '/api/pro/workspace' });
    expect(again.body.dashboard.widgets.slice(0, 2)).toEqual(['messages', 'deadlines']);
    expect(again.body.dashboard.widgets).not.toContain('alerts');
    expect(again.body.preferences.savedViews).toEqual([{ id: 'v1', name: 'Dossiers ouverts', screen: 'cases', params: { status: 'OPEN' } }]);
    const row = (await db.execute(sql`SELECT "templateKey", "structureId" FROM "ProWorkspacePreference" WHERE "proUserId" = ${A1.id}`)).rows[0];
    expect(row).toEqual({ templateKey: 'ccas', structureId: A.id });
    // the administrator gets the administration entries — from the role, not from a function
    const adm = await invoke(wsHandler, ADM, { url: '/api/pro/workspace' });
    expect(adm.body.navigation.map((n) => n.id)).toEqual(expect.arrayContaining(['structure', 'team', 'organisation']));
    expect(adm.body.availableWidgets).toContain('setup_readiness');
  });

  it('unit manager: reads the organisation without e-mail addresses, cannot change it; a plain member cannot read it', async () => {
    const acc = await unitByName(A.id, 'Accueil');
    expect((await orgPost(ADM, { op: 'membership', unitId: acc, proUserId: A5.id, roleInUnit: 'MANAGER' })).statusCode).toBe(201);
    expect(await count(sql`SELECT count(*) AS n FROM "AuditLog" WHERE action = 'ORG_UNIT_ROLE_GRANTED' AND actor_id = ${ADM.id}`)).toBe(1);
    const ov = await orgGet(A5, { view: 'overview' });
    expect(ov.statusCode).toBe(200);
    expect(ov.body.canEdit).toBe(false);
    expect(JSON.stringify(ov.body)).not.toContain('@example.test');
    expect((await orgPost(A5, { op: 'unit', kind: 'TEAM', name: 'Pirate' })).statusCode).toBe(403);
    expect((await orgGet(A6, { view: 'overview' })).statusCode).toBe(403);
    expect((await orgGet(A6, { view: 'library' })).statusCode).toBe(403);
    const ws = await invoke(wsHandler, A5, { url: '/api/pro/workspace' });
    expect(ws.body.permissions).toEqual({ admin: false, manager: true, coordinator: true });
    expect(ws.body.navigation.map((n) => n.id)).toContain('organisation');
    // R11-H (AUD-123): a unit manager reads THEIR units and their members only; the absences of other colleagues stay with the administrator
    const soc = await unitByName(A.id, 'Action sociale');
    expect((await orgPost(ADM, { op: 'membership', unitId: soc, proUserId: A6.id })).statusCode).toBe(201);
    const mine = (await orgGet(A5, { view: 'overview' })).body;
    expect(mine.scope).toBe('UNITS');
    expect(mine.units.map((u) => u.id)).toContain(acc); expect(mine.units.map((u) => u.id)).not.toContain(soc);
    expect(mine.memberships.every((m) => m.orgUnitId !== soc)).toBe(true);
    expect(mine.members.map((m) => m.id)).toContain(A5.id); expect(mine.members.map((m) => m.id)).not.toContain(A6.id);
    expect(mine.functions.every((f) => f.proUserId !== A6.id)).toBe(true);
    const all = (await orgGet(ADM, { view: 'overview' })).body;
    expect(all.scope).toBe('STRUCTURE'); expect(all.members.map((m) => m.id)).toContain(A6.id);
    const absM = (await orgGet(A5, { view: 'absences' })).body;
    expect(absM.scope).toBe('UNITS');
    expect(absM.absences.some((a) => a.proUserId === A3.id)).toBe(false);
    expect((await orgGet(ADM, { view: 'absences' })).body.absences.some((a) => a.proUserId === A3.id)).toBe(true);
    await db.execute(sql`DELETE FROM "OrgUnitMember" WHERE "proUserId" = ${A6.id} AND "orgUnitId" = ${soc}`);   // leave the later scenarios as they were
  });

  it('units: create, move (no cycle), deactivate only with an explicit end of memberships', async () => {
    const acc = await unitByName(A.id, 'Accueil');
    const team = await orgPost(ADM, { op: 'unit', kind: 'TEAM', name: 'Équipe du matin', parentId: acc });
    expect(team.statusCode).toBe(201);
    expect((await orgPost(ADM, { op: 'unit', id: acc, parentId: team.body.id })).body.code).toBe('UNIT_CYCLE');
    expect((await orgPost(ADM, { op: 'unit', kind: 'TEAM', name: '<b>x</b>' })).body.code).toBe('INVALID_NAME');
    const deact = await orgPost(ADM, { op: 'unit', id: acc, isActive: false });
    expect(deact.statusCode).toBe(409);
    expect(deact.body.code).toBe('UNIT_HAS_MEMBERS');
    const r = await invoke(wsHandler, A5, { url: '/api/pro/workspace' });
    expect(r.body.permissions.manager).toBe(true);
  });

  it('cross-tenant: every new route and operation refuses another structure’s units, members, memberships and services (404, nothing written)', async () => {
    const accA = await unitByName(A.id, 'Accueil');
    const memA = (await db.execute(sql`SELECT id FROM "OrgUnitMember" WHERE "structureId" = ${A.id} LIMIT 1`)).rows[0].id;
    const before = await count(sql`SELECT (SELECT count(*) FROM "OrgUnit") + (SELECT count(*) FROM "OrgUnitMember") + (SELECT count(*) FROM "ProUserFunction") AS n`);
    const attempts = [
      { op: 'unit', id: accA, name: 'Volé' },
      { op: 'unit', kind: 'TEAM', name: 'Sous A', parentId: accA },
      { op: 'membership', unitId: accA, proUserId: B1.id },
      { op: 'membership', unitId: 'b-unit-' + TS, proUserId: A1.id },
      { op: 'membership', unitId: 'b-unit-' + TS, proUserId: B1.id, assignmentKind: 'REPLACEMENT', replacesProUserId: A3.id, validTo: new Date(Date.now() + DAY).toISOString() },
      { op: 'membership.end', membershipId: memA },
      { op: 'functions', proUserIds: [A1.id], add: ['social.cesf'], confirm: true },
      { op: 'member.revoke', proUserId: A1.id },
      { op: 'pool', serviceId: S1, proUserIds: [A2.id] },
    ];
    for (const body of attempts) {
      const r = await orgPost(BA, body);
      expect(r.statusCode, `${body.op} ${JSON.stringify(r.body)}`).toBe(404);
    }
    expect((await orgPost(BA, { op: 'functions.confirm', proUserIds: [A1.id] })).body.confirmed).toBe(0);
    expect(await count(sql`SELECT (SELECT count(*) FROM "OrgUnit") + (SELECT count(*) FROM "OrgUnitMember") + (SELECT count(*) FROM "ProUserFunction") AS n`)).toBe(before);
    expect(await count(sql`SELECT count(*) AS n FROM "OrgUnitMember" WHERE id = ${memA} AND ("validTo" IS NULL OR "validTo" > now())`)).toBe(1);
    // reads: B sees only B
    const ov = JSON.stringify((await orgGet(BA, { view: 'overview' })).body);
    for (const x of [A.id, A1.id, accA, memA]) expect(ov).not.toContain(x);
    const abs = JSON.stringify((await orgGet(BA, { view: 'absences' })).body);
    expect(abs).not.toContain(A3.id);
    const rd = JSON.stringify((await orgGet(BA, { view: 'readiness' })).body);
    expect(rd).not.toContain(S1);
    const ws = JSON.stringify((await invoke(wsHandler, B1, { url: '/api/pro/workspace' })).body);
    expect(ws).not.toContain(A.id);
    // the database refuses a cross-structure row on its own (composite foreign keys of 0066)
    await expect(db.execute(sql`INSERT INTO "OrgUnitMember" (id, "structureId", "orgUnitId", "proUserId", "updatedAt") VALUES (${'x-' + TS}, ${B.id}, ${accA}, ${B1.id}, NOW())`)).rejects.toThrow();
    await expect(db.execute(sql`INSERT INTO "ProUserFunction" (id, "structureId", "proUserId", "functionCode", "libraryVersion", "updatedAt") VALUES (${'y-' + TS}, ${B.id}, ${A1.id}, 'social.cesf', 'v1', NOW())`)).rejects.toThrow();
    await expect(db.execute(sql`INSERT INTO "ProWorkspacePreference" ("proUserId", "structureId", "updatedAt") VALUES (${A6.id}, ${B.id}, NOW())`)).rejects.toThrow();
    // a preference row of another structure is never overwritten through the upsert
    await db.execute(sql`INSERT INTO "ProWorkspacePreference" ("proUserId", "structureId", layout, "updatedAt") VALUES (${B1.id}, ${B.id}, '{"widgets":["alerts"]}'::jsonb, NOW())`);
    expect((await invoke(wsHandler, B1, { url: '/api/pro/workspace' })).body.dashboard.widgets[0]).toBe('alerts');
  });

  it('revocation and departure end unit memberships and functions (allocation side); no case moves; the replacement held by the leaver ends', async () => {
    const acc = await unitByName(A.id, 'Action sociale');
    await orgPost(ADM, { op: 'membership', unitId: acc, proUserId: A7.id });
    await orgPost(ADM, { op: 'functions', proUserIds: [A7.id], add: ['social.cesf'], confirm: true });
    // a future assignment that never started is removed, not ended
    await orgPost(ADM, { op: 'membership', unitId: acc, proUserId: A6.id, assignmentKind: 'TEMPORARY', validFrom: new Date(Date.now() + 20 * DAY).toISOString(), validTo: new Date(Date.now() + 30 * DAY).toISOString() });
    const rv = await orgPost(ADM, { op: 'member.revoke', proUserId: A6.id });
    expect(rv.body).toMatchObject({ ok: true, memberships: 1 });
    expect(await count(sql`SELECT count(*) AS n FROM "OrgUnitMember" WHERE "proUserId" = ${A6.id}`)).toBe(0);
    expect((await db.execute(sql`SELECT status FROM "ProUser" WHERE id = ${A6.id}`)).rows[0].status).toBe('active');   // the account stays
    const res = await invoke(teamHandler, ADM, { method: 'DELETE', url: `/api/pro/team?userId=${A7.id}`, query: { userId: A7.id } });
    expect(res.statusCode, JSON.stringify(res.body)).toBe(200);
    expect(await count(sql`SELECT count(*) AS n FROM "OrgUnitMember" WHERE "proUserId" = ${A7.id} AND ("validTo" IS NULL OR "validTo" > now())`)).toBe(0);
    expect(await count(sql`SELECT count(*) AS n FROM "ProUserFunction" WHERE "proUserId" = ${A7.id} AND ("validTo" IS NULL OR "validTo" > now())`)).toBe(0);
    expect(await count(sql`SELECT count(*) AS n FROM "ProUserFunction" WHERE "proUserId" = ${A7.id}`)).toBe(1);   // history kept
    const audit = (await db.execute(sql`SELECT details FROM "AuditLog" WHERE action = 'USER_DISABLED' AND details ->> 'targetUserId' = ${A7.id}`)).rows[0].details;
    expect(audit).toMatchObject({ orgMembershipsEnded: 1, orgFunctionsEnded: 1 });
  });

  it('organisation closure: every assignment and function of the structure ends, units are deactivated, saved views erased', async () => {
    const out = await db.transaction(async (tx) => org.endOrgLinksForStructure(tx, B.id));
    expect(out.preferences).toBe(1);
    expect(await count(sql`SELECT count(*) AS n FROM "OrgUnit" WHERE "structureId" = ${B.id} AND "isActive"`)).toBe(0);
    expect(await count(sql`SELECT count(*) AS n FROM "OrgUnit" WHERE "structureId" = ${A.id} AND "isActive"`)).toBeGreaterThan(0);   // another structure untouched
  });
});
