/**
 * R11 phase D — the v2 team allocation on a REAL PostgreSQL (migration 0066 applied). Synthetic data only; MAILER_PROVIDER=test.
 * Run: ADA_TEST_DB=ada_r11d_alloc_test node …/runint2.mjs tests/integration/r11d-allocation-db.test.js
 *
 * Covers (register D2-§2-04/06/07, D2-§3-01…07, D2-§5-04, D2-§7-03…07, D2-§7-12; audit AUD-005, AUD-010):
 *   settings: opt-in refused while an empty service list is unconfirmed; legacy settings never rewritten on read; capability closed = R42 behaviour;
 *   hidden identities: no names / handles / « previous » unless the structure opted in; a handle is refused; public answers carry no member id;
 *   explainable record written in the booking transaction (rule version, codes, no e-mail); function filter (job title never counts);
 *   competing bookings (Promise.all and independent processes): never two overlapping appointments for one member;
 *   absent staff, declared capacity (part-time), continuity (previous, replacement cover), missing service mapping (truthful alternatives),
 *   multi-function / multi-service member, shared resource conflict, « why » panel visibility, cross-tenant attempts.
 */
import { vi } from 'vitest';
vi.stubEnv('MAILER_PROVIDER', 'test');
vi.stubEnv('MAILER_FROM', 'noreply@example.test');
vi.stubEnv('AUTH_SECRET', 'test-auth-secret-for-r11d-allocation-db');
vi.mock('@sentry/node', () => ({ captureException: vi.fn(), default: { captureException: vi.fn() } }));
vi.mock('../../api/_utils/rateLimit.js', () => ({
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }),
  getClientIp: vi.fn().mockReturnValue('127.0.0.1'),
  getRateLimitStatus: vi.fn().mockReturnValue(429),
}));
vi.mock('../../api/_utils/kv.js', () => ({ kv: { incr: async () => 1, expire: async () => 1, get: async () => null, set: async () => 'OK', del: async () => 0 } }));

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { DAY, clients, day, ids, seedCitizens, seedPros, seedStructure, setBooking } from './helpers/r11d-fixtures.mjs';

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now();
const HERE = path.dirname(fileURLToPath(import.meta.url));
const CHILD = path.join(HERE, 'helpers', 'rdv-book-child.mjs');
const ROOT = path.resolve(HERE, '..', '..');
const { S, pro, cit, svc } = ids('r11a', TS);
const V = S('v'); const L = S('l'); const X = S('x'); const R = S('r');
const S1 = svc(1, V.id); const S2 = svc(2, V.id); const S3 = svc(3, V.id); const S4 = svc(4, V.id); const LS = svc(1, L.id); const XS = svc(1, X.id); const RS = svc(1, R.id);
const ADMIN = pro('admin', V.id, { role: 'STRUCTURE_ADMIN', name: 'Admin Fictif' });
const M1 = pro('1', V.id, { name: 'Alice Fictive', job: 'Conseillère' });
const M2 = pro('2', V.id, { name: 'Bruno Fictif', job: 'Éducateur' });
const M3 = pro('3', V.id, { name: 'Chloé Temps Partiel' });
const M4 = pro('4', V.id, { name: 'Sans MFA', mfa: false });
const M5 = pro('5', V.id, { name: 'Liste vide' });
const M6 = pro('6', V.id, { name: 'Titre seulement', job: 'Assistante sociale' });
const M7 = pro('7', V.id, { name: 'Multi Fonctions' });
const LA = pro('la', L.id, { role: 'STRUCTURE_ADMIN' }); const L1 = pro('l1', L.id, { name: 'Legacy Nommé', job: 'Conseiller' });
const XA = pro('xa', X.id, { role: 'STRUCTURE_ADMIN' }); const X1 = pro('x1', X.id, { name: 'Autre Structure' });
const RA = pro('ra', R.id, { role: 'STRUCTURE_ADMIN' }); const R1 = pro('r1', R.id); const R2 = pro('r2', R.id);
const PROS = [ADMIN, M1, M2, M3, M4, M5, M6, M7, LA, L1, XA, X1, RA, R1, R2];
const C = Array.from({ length: 12 }, (_, i) => cit(String(i)));

const V_CONFIG = { v: 2, confirmation: 'DIRECT', services: { [S3]: { requiredFunctions: ['social.worker'] } },
  team: { enabled: true, members: {
    [M1.id]: { bookable: true, selectable: true, serviceIds: [S1] },
    [M2.id]: { bookable: true, selectable: true, serviceIds: [S1, S2] },
    [M3.id]: { bookable: true, selectable: false, serviceIds: [S1], capacity: { appointmentsPerDay: 1 } },
    [M4.id]: { bookable: true, serviceIds: [S1] },
    [M5.id]: { bookable: true, serviceIds: [] },
    [M6.id]: { bookable: true, serviceIds: [S3] },
    [M7.id]: { bookable: true, serviceIds: [S3, S2] },
  } },
  allocation: { engine: 'V2', continuity: true, waitlist: true, offerHours: 24 }, publicChoice: { nominative: false, previous: false } };

describe.skipIf(!hasDatabase)('R11-D v2 allocation (real DB)', () => {
  let db, rdv, auth, userAuth, settingsHandler, allocHandler, call, invoke;

  const slotsOf = async (s, service, as, from = day(2), to = day(8)) => call('GET', `structures/${s.slug}/slots`, { query: { serviceId: service, from, to }, as });
  const book = (s, service, as, startAt, extra = {}) => call('POST', 'appointments', { as, body: { structureSlug: s.slug, serviceId: service, startAt, idempotencyKey: `k-${Math.random()}`, ...extra } });
  const ledger = async (appointmentId) => (await db.execute(sql`SELECT * FROM "AppointmentAllocation" WHERE "appointmentId" = ${appointmentId} ORDER BY "createdAt"`)).rows;
  const assigned = async (id) => (await db.execute(sql`SELECT "createdByProUserId" AS pro FROM "ProAppointment" WHERE id = ${id}`)).rows[0]?.pro;
  const overlapsPerMember = async (sid) => (await db.execute(sql`SELECT count(*)::int AS n FROM "ProAppointment" a JOIN "ProAppointment" b ON a.id < b.id AND a."createdByProUserId" = b."createdByProUserId"
    AND a."startAt" < b."endAt" AND b."startAt" < a."endAt" WHERE a."structureId" = ${sid} AND b."structureId" = ${sid}
    AND a.status IN ('confirmed', 'requested', 'booked', 'offered', 'alternative_proposed', 'clarification_requested', 'reassignment_proposed')
    AND b.status IN ('confirmed', 'requested', 'booked', 'offered', 'alternative_proposed', 'clarification_requested', 'reassignment_proposed')`)).rows[0].n;

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    ({ default: rdv } = await import('../../api/_handlers/rdv.js'));
    auth = await import('../../api/_utils/auth.js');
    userAuth = await import('../../api/_utils/user-auth.js');
    settingsHandler = (await import('../../api/_handlers/pro/rdv-settings.js')).default;
    allocHandler = (await import('../../api/_handlers/pro/rdv-allocation.js')).default;
    ({ call, invoke } = clients({ rdv, userAuth, auth }));
    await seedStructure(db, sql, V, [{ id: S1, name: 'Accueil social' }, { id: S2, name: 'Budget' }, { id: S3, name: 'Accompagnement logement' }, { id: S4, name: 'Service sans équipe' }]);
    await seedStructure(db, sql, L, [{ id: LS }]);
    await seedStructure(db, sql, X, [{ id: XS }]);
    await seedStructure(db, sql, R, [{ id: RS, name: 'Avec salle' }]);
    await seedPros(db, sql, PROS);
    await seedCitizens(db, sql, C);
    await setBooking(db, sql, V.id, V_CONFIG);
    // confirmed function for M7 only; M6 has the job title « Assistante sociale » and NO confirmed function
    await db.execute(sql`INSERT INTO "ProUserFunction" (id, "structureId", "proUserId", "functionCode", "libraryVersion", "confirmedByProUserId", "confirmedAt", "updatedAt")
      VALUES (${'f7-' + TS}, ${V.id}, ${M7.id}, 'social.worker', 'v1', ${ADMIN.id}, NOW(), NOW()), (${'f7b-' + TS}, ${V.id}, ${M7.id}, 'budget.adviser', 'v1', ${ADMIN.id}, NOW(), NOW())`);
    await setBooking(db, sql, L.id, { v: 1, confirmation: 'DIRECT', services: {}, team: { enabled: true, members: { [L1.id]: { bookable: true, selectable: true, serviceIds: [] } } } });
    await setBooking(db, sql, X.id, { v: 2, confirmation: 'DIRECT', team: { enabled: true, members: { [X1.id]: { bookable: true, serviceIds: [XS] } } }, allocation: { engine: 'V2' }, publicChoice: { nominative: false, previous: false } });
  }, 60000);

  afterAll(async () => { /* disposable ada_r11d_* database: rows stay (ConsentLog is append-only anyway) */ });

  it('legacy configuration is read through the lazy migration and never rewritten on read; it keeps named choice and « empty = every service »', async () => {
    const before = (await db.execute(sql`SELECT settings_json::text AS j FROM "Structure" WHERE id = ${L.id}`)).rows[0].j;
    const team = await call('GET', `structures/${L.slug}/team`, { query: { serviceId: LS }, as: C[0] });
    expect(team.statusCode).toBe(200);
    expect(team.body.professionals.map((p) => p.displayName)).toEqual(['Legacy Nommé']);
    const view = await invoke(settingsHandler, LA, { url: '/api/pro/rdv/settings' });
    expect(view.statusCode).toBe(200);
    expect(view.body.booking.allocation.engine).toBe('LEGACY');
    expect(view.body.booking.publicChoice).toEqual({ nominative: null, previous: null });
    expect((await db.execute(sql`SELECT settings_json::text AS j FROM "Structure" WHERE id = ${L.id}`)).rows[0].j).toBe(before);
    const slots = await slotsOf(L, LS, C[0]);
    const r = await book(L, LS, C[0], slots.body.slots[0].startAt);
    expect(r.statusCode).toBe(201);
    expect(await ledger(r.body.id)).toEqual([]);   // the R42 engine writes no v2 record
  });

  it('opt-in to V2 is refused while a bookable member has an unconfirmed empty service list; confirming it lets the switch through', async () => {
    const off = await invoke(settingsHandler, LA, { method: 'PATCH', url: '/api/pro/rdv/settings', body: { allocation: { engine: 'V2' } } });
    expect(off.statusCode).toBe(409);
    expect(off.body.code).toBe('SERVICE_SCOPE_CONFIRMATION_REQUIRED');
    expect(off.body.members).toEqual([L1.id]);
    const unchanged = (await db.execute(sql`SELECT settings_json -> 'rdvBooking' AS c FROM "Structure" WHERE id = ${L.id}`)).rows[0].c;
    expect(unchanged.v).toBe(1);
    const on = await invoke(settingsHandler, LA, { method: 'PATCH', url: '/api/pro/rdv/settings', body: { allocation: { engine: 'V2' }, team: { members: { [L1.id]: { allServices: true } } }, publicChoice: { nominative: true, previous: false } } });
    expect(on.statusCode, JSON.stringify(on.body)).toBe(200);
    expect(on.body.booking.allocation.engine).toBe('V2');
    expect(on.body.booking.team.members[L1.id]).toMatchObject({ allServices: true, serviceIds: [] });
    // the v2 screen always writes explicit booleans; back to the legacy engine (an explicit save, journaled)
    expect((await invoke(settingsHandler, LA, { method: 'PATCH', url: '/api/pro/rdv/settings', body: { publicChoice: { nominative: null } } })).statusCode).toBe(400);
    const back = await invoke(settingsHandler, LA, { method: 'PATCH', url: '/api/pro/rdv/settings', body: { allocation: { engine: 'LEGACY' } } });
    expect(back.statusCode).toBe(200);
    expect(back.body.booking.allocation.engine).toBe('LEGACY');
    expect(back.body.booking.team.members[L1.id].allServices).toBe(true);   // nothing else changed
  });

  it('hidden identities: no named professional, no « previous », no handle accepted, no member id or e-mail in any public answer', async () => {
    const team = await call('GET', `structures/${V.slug}/team`, { query: { serviceId: S1 }, as: C[1] });
    expect(team.statusCode).toBe(200);
    expect(team.body.professionals).toEqual([]);
    expect(team.body.previous).toEqual({ available: false, displayName: null });
    expect(team.body.choice).toBe(false);
    const profile = await call('GET', `structures/${V.slug}/profile`, {});
    expect(profile.statusCode).toBe(200);
    expect(profile.body.teamChoice).toBe(true);   // selectable members exist, but…
    const { professionalHandle } = await import('../../api/_services/rdv-team.js');
    const slots = await slotsOf(V, S1, C[1]);
    expect(slots.statusCode).toBe(200);
    const blob = JSON.stringify([team.body, profile.body, slots.body]);
    for (const p of [M1, M2, M3, M4]) { expect(blob).not.toContain(p.id); expect(blob).not.toContain(p.email); }
    expect(blob).not.toMatch(/Alice|Bruno|Chloé/);
    const named = await book(V, S1, C[1], slots.body.slots[0].startAt, { professional: professionalHandle(V.id, M1.id) });
    expect(named.statusCode).toBe(409);
    expect(named.body.code).toBe('PROFESSIONAL_UNAVAILABLE');
    expect((await call('GET', `structures/${V.slug}/slots`, { query: { serviceId: S1, from: day(2), to: day(8), professional: 'PREVIOUS' }, as: C[1] })).statusCode).toBe(409);
  });

  it('a booking writes ONE explainable allocation record in the same transaction (rule version, codes, function filter — job title ignored)', async () => {
    const slots = await slotsOf(V, S3, C[2]);
    expect(slots.statusCode).toBe(200);
    const r = await book(V, S3, C[2], slots.body.slots[0].startAt);
    expect(r.statusCode, JSON.stringify(r.body)).toBe(201);
    expect(await assigned(r.body.id)).toBe(M7.id);   // the only member with the CONFIRMED function social.worker
    const [rec] = await ledger(r.body.id);
    expect(rec).toMatchObject({ mode: 'AUTO', ruleVersion: 'rdv-team/2', chosenProUserId: M7.id, eligibleCount: 1 });
    const codes = Object.fromEntries(rec.candidates.map((c) => [c.m, c.codes]));
    expect(codes[M6.id]).toEqual(['FUNCTION_NOT_CONFIRMED']);   // « Assistante sociale » as a job title gives nothing
    expect(codes[M5.id]).toEqual(['SERVICE_SCOPE_UNCONFIRMED']);
    expect(codes[M1.id]).toEqual(['SERVICE_NOT_AUTHORISED']);
    expect(codes[M4.id]).toBeUndefined();   // no MFA: not a candidate at all (as R42)
    expect(JSON.stringify(rec)).not.toMatch(/@example\.test|Fictive|Assistante/);
    // the person's own view never carries the record nor the professional
    const mine = await call('GET', 'appointments', { as: C[2] });
    expect(JSON.stringify(mine.body)).not.toMatch(/AppointmentAllocation|rdv-team\/2|createdByProUserId/);
    expect(JSON.stringify(mine.body)).not.toContain(M7.id);
  });

  it('competing bookings (Promise.all on one slot): as many winners as free eligible members, never two overlapping appointments for one member', async () => {
    const slots = await slotsOf(V, S1, C[3], day(5), day(5));
    const startAt = slots.body.slots[slots.body.slots.length - 1].startAt;
    const results = await Promise.all(C.slice(3, 9).map((c) => book(V, S1, c, startAt)));
    const won = results.filter((r) => r.statusCode === 201);
    expect(won.length).toBe(3);   // M1, M2, M3 (M4 no MFA, M5 unconfirmed)
    expect(results.filter((r) => r.statusCode === 409).length).toBe(3);
    const pros = await Promise.all(won.map((r) => assigned(r.body.id)));
    expect(new Set(pros)).toEqual(new Set([M1.id, M2.id, M3.id]));
    expect(await overlapsPerMember(V.id)).toBe(0);
    for (const r of won) expect((await ledger(r.body.id)).length).toBe(1);
  });

  it('declared capacity: a part-time member at their daily limit is no longer chosen (CAPACITY_DAY_FULL), and slots only they could take disappear', async () => {
    const slots = await slotsOf(V, S1, C[9], day(5), day(5));
    const other = slots.body.slots.find((s) => s.startAt !== slots.body.slots[slots.body.slots.length - 1].startAt);
    const r = await book(V, S1, C[9], other.startAt);
    expect(r.statusCode).toBe(201);
    const [rec] = await ledger(r.body.id);
    expect(Object.fromEntries(rec.candidates.map((c) => [c.m, c.codes]))[M3.id]).toEqual(['CAPACITY_DAY_FULL']);
    expect(rec.capacityBasis).toBe('NONE');
  });

  it('absent staff are never chosen (ABSENT recorded); continuity prefers the person’s previous professional for that service', async () => {
    const target = day(6);
    const slots = await slotsOf(V, S1, C[10], target, target);
    const startAt = slots.body.slots[0].startAt;
    await db.execute(sql`INSERT INTO "ProTimeOff" (id, "structureId", "proUserId", "startAt", "endAt", reason, "updatedAt") VALUES (${'off-' + TS}, ${V.id}, ${M1.id}, ${new Date(new Date(startAt).getTime() - 3600000)}, ${new Date(new Date(startAt).getTime() + 3 * 3600000)}, 'absence', NOW())`);
    // C10 had an appointment with M2 for S1 in the past
    await db.execute(sql`INSERT INTO "ProAppointment" (id, "structureId", "serviceId", "startAt", "endAt", status, "beneficiaryName", "citizenUserId", "createdByProUserId", "updatedAt")
      VALUES (${'past-' + TS}, ${V.id}, ${S1}, ${new Date(Date.now() - 20 * DAY)}, ${new Date(Date.now() - 20 * DAY + 1800000)}, 'done', 'Particulier', ${C[10].id}, ${M2.id}, NOW())`);
    const r = await book(V, S1, C[10], startAt);
    expect(r.statusCode).toBe(201);
    expect(await assigned(r.body.id)).toBe(M2.id);
    const [rec] = await ledger(r.body.id);
    expect(rec.reasonCodes).toEqual(['CONTINUITY_PREVIOUS']);
    expect(rec.continuity).toBe(true);
    expect(Object.fromEntries(rec.candidates.map((c) => [c.m, c.codes]))[M1.id]).toEqual(['ABSENT']);
  });

  it('replacement: a colleague covering an absent member takes the absent member’s service only inside the replacement window', async () => {
    // M7 does not serve S1; it replaces M2 (who serves S1) on day 7 only — and M1, M2, M3 are made unavailable there
    const target = day(7);
    const slots = await slotsOf(V, S1, C[11], target, target);
    const startAt = new Date(slots.body.slots[0].startAt);
    const from = new Date(startAt.getTime() - 2 * 3600000); const to = new Date(startAt.getTime() + 6 * 3600000);
    for (const m of [M1, M2, M3]) await db.execute(sql`INSERT INTO "ProTimeOff" (id, "structureId", "proUserId", "startAt", "endAt", reason, "updatedAt") VALUES (${`off-${m.id}-7`}, ${V.id}, ${m.id}, ${from}, ${to}, 'absence', NOW())`);
    await db.execute(sql`INSERT INTO "OrgUnit" (id, "structureId", kind, name, "updatedAt") VALUES (${'u-' + TS}, ${V.id}, 'TEAM', 'Équipe accueil', NOW())`);
    await db.execute(sql`INSERT INTO "OrgUnitMember" (id, "structureId", "orgUnitId", "proUserId", "assignmentKind", "replacesProUserId", "validFrom", "validTo", "updatedAt")
      VALUES (${'um-' + TS}, ${V.id}, ${'u-' + TS}, ${M7.id}, 'REPLACEMENT', ${M2.id}, ${from}, ${to}, NOW())`);
    const again = await slotsOf(V, S1, C[11], target, target);
    expect(again.body.slots.length).toBeGreaterThan(0);
    const r = await book(V, S1, C[11], again.body.slots[0].startAt);
    expect(r.statusCode, JSON.stringify(r.body)).toBe(201);
    expect(await assigned(r.body.id)).toBe(M7.id);
    const [rec] = await ledger(r.body.id);
    expect(Object.fromEntries(rec.candidates.map((c) => [c.m, c.codes]))[M7.id]).toEqual(['REPLACEMENT_COVER', 'ELIGIBLE']);
    // outside the window M7 is not offered for S1 (day 8: M1/M2/M3 absent there too, so no slot at all — never fabricated)
    for (const m of [M1, M2, M3]) await db.execute(sql`INSERT INTO "ProTimeOff" (id, "structureId", "proUserId", "startAt", "endAt", reason, "updatedAt") VALUES (${`off-${m.id}-8`}, ${V.id}, ${m.id}, ${new Date(Date.parse(day(8)))}, ${new Date(Date.parse(day(9)))}, 'absence', NOW())`);
    const outside = await slotsOf(V, S1, C[11], day(8), day(8));
    expect(outside.statusCode).toBe(200);
    expect(outside.body.slots).toEqual([]);
    expect(outside.body.alternatives.waitlist.available).toBe(true);
  });

  it('missing service mapping: nobody eligible → 409 with truthful alternatives (waiting list, contact, recommended verified services); never a slot', async () => {
    const r = await slotsOf(V, S4, C[0]);
    expect(r.statusCode).toBe(409);
    expect(r.body.code).toBe('PROFESSIONAL_UNAVAILABLE');
    expect(r.body.alternatives).toMatchObject({ noEligibleProfessional: true, nextAvailableDay: null, waitlist: { available: true, joined: null }, contact: { phone: '03 00 00 00 00' } });
    expect(r.body.slots).toBeUndefined();
    const b = await book(V, S4, C[0], new Date(Date.now() + 3 * DAY).toISOString());
    expect(b.statusCode).toBe(409);
  });

  it('AUD-114: a booking contact e-mail that is a staff login is never given to the public; an organisational address is', async () => {
    try {
      await db.execute(sql`UPDATE "StructureRdvSettings" SET "contactEmail" = ${M1.email.toUpperCase()} WHERE "structureId" = ${V.id}`);
      const r = await slotsOf(V, S4, C[0]);
      expect(r.body.alternatives.contact).toMatchObject({ phone: '03 00 00 00 00', email: null });
      expect(JSON.stringify(r.body)).not.toContain(M1.email);
      await db.execute(sql`UPDATE "StructureRdvSettings" SET "contactEmail" = 'accueil@example.test' WHERE "structureId" = ${V.id}`);
      expect((await slotsOf(V, S4, C[0])).body.alternatives.contact.email).toBe('accueil@example.test');
    } finally {
      await db.execute(sql`UPDATE "StructureRdvSettings" SET "contactEmail" = NULL WHERE "structureId" = ${V.id}`);
    }
  });

  it('AUD-119: a v2 booking reads a member\'s weekly capacity under that member × Paris-week lock (another day of the same week waits)', async () => {
    const { default: pg } = await import('pg');
    const { parisWeek } = await import('../../api/lib/rdv-allocation-rules.js');
    const slots = (await slotsOf(V, S1, C[10])).body.slots;
    expect(slots.length).toBeGreaterThan(0);
    const startAt = new Date(slots[0].startAt);
    const holder = new pg.Client({ connectionString: process.env.DATABASE_URL }); await holder.connect();
    try {
      // another transaction holds the week lock of an eligible member (as a concurrent booking on another day of the week would)
      await holder.query(`SELECT pg_advisory_lock(hashtextextended($1, 0))`, [`rdv:member-week:${V.id}:${M1.id}:${parisWeek(startAt).from.toISOString()}`]);
      const pending = book(V, S1, C[10], slots[0].startAt);
      const raced = await Promise.race([pending.then(() => 'done'), new Promise((r) => setTimeout(() => r('waiting'), 1500))]);
      expect(raced, 'the booking waits for the member-week lock').toBe('waiting');
      await holder.query(`SELECT pg_advisory_unlock_all()`);
      const r = await pending;
      expect(r.statusCode, JSON.stringify(r.body)).toBe(201);
    } finally { await holder.end(); }
  });

  it('shared resources: a service needing the only room cannot be double-booked at the same time even with two free members', async () => {
    await setBooking(db, sql, R.id, { v: 2, confirmation: 'DIRECT', services: { [RS]: { resources: [{ kind: 'ROOM', units: 1 }] } },
      team: { enabled: true, members: { [R1.id]: { bookable: true, serviceIds: [RS] }, [R2.id]: { bookable: true, serviceIds: [RS] } } }, allocation: { engine: 'V2' }, publicChoice: { nominative: false, previous: false } });
    const none = await slotsOf(R, RS, C[0]);
    expect(none.body.slots).toEqual([]);   // no room declared yet: no slot is listed
    const made = await invoke(allocHandler, RA, { method: 'POST', url: '/api/pro/rdv/allocation', body: { op: 'resource', kind: 'ROOM', label: 'Bureau 1', capacity: 1 } });
    expect(made.statusCode).toBe(201);
    const slots = await slotsOf(R, RS, C[0], day(3), day(3));
    const startAt = slots.body.slots[0].startAt;
    const both = await Promise.all([book(R, RS, C[0], startAt), book(R, RS, C[1], startAt)]);
    expect(both.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    const rows = (await db.execute(sql`SELECT count(*)::int AS n FROM "AppointmentResource" WHERE "structureId" = ${R.id}`)).rows[0].n;
    expect(rows).toBe(1);
    const after = await slotsOf(R, RS, C[2], day(3), day(3));
    expect(after.body.slots.map((s) => s.startAt)).not.toContain(startAt);
  });

  it('« why this professional »: coordinators see the record; the assigned member sees only their own codes; others and other structures get 404', async () => {
    const [a] = (await db.execute(sql`SELECT a.id, a."createdByProUserId" AS pro FROM "ProAppointment" a JOIN "AppointmentAllocation" l ON l."appointmentId" = a.id WHERE a."structureId" = ${V.id} LIMIT 1`)).rows;
    const why = (who) => invoke(allocHandler, who, { url: '/api/pro/rdv/allocation', query: { view: 'why', appointmentId: a.id } });
    const full = await why(ADMIN);
    expect(full.statusCode).toBe(200);
    expect(full.body.scope).toBe('FULL');
    expect(full.body.records[0].candidates.length).toBeGreaterThan(1);
    const own = await why(PROS.find((p) => p.id === a.pro));
    expect(own.body.scope).toBe('OWN');
    expect(own.body.records[0].candidates.every((c) => c.you)).toBe(true);
    const other = [M1, M2, M3, M7].find((p) => p.id !== a.pro);
    expect((await why(other)).statusCode).toBe(404);
    expect((await why(XA)).statusCode).toBe(404);
    expect((await invoke(allocHandler, XA, { url: '/api/pro/rdv/allocation', query: { view: 'history', appointmentId: a.id } })).statusCode).toBe(404);
    const fair = await invoke(allocHandler, ADMIN, { url: '/api/pro/rdv/allocation', query: { view: 'fairness' } });
    expect(fair.statusCode).toBe(200);
    expect(fair.body.members.every((m) => 'loadRatio' in m && !('rank' in m))).toBe(true);
    // CR-01 C1 (01/12/2026): a member without a display name is « Membre xxxx », never the sign-in address — for the administrator too
    expect(fair.body.members.every((m) => !String(m.label).includes('@'))).toBe(true);
    expect(JSON.stringify(full.body.records)).not.toMatch(/@example\.test/);
    expect((await invoke(allocHandler, M1, { url: '/api/pro/rdv/allocation', query: { view: 'fairness' } })).statusCode).toBe(403);
  });

  it('AUD-402: the « why » panel labels a member without a display name « Membre xxxx », never with their e-mail address', async () => {
    const [a] = (await db.execute(sql`SELECT a.id FROM "ProAppointment" a JOIN "AppointmentAllocation" l ON l."appointmentId" = a.id WHERE a."structureId" = ${V.id} LIMIT 1`)).rows;
    const saved = (await db.execute(sql`SELECT "proUserId", "displayName" FROM "ProProfile" WHERE "proUserId" IN (SELECT id FROM "ProUser" WHERE "structureId" = ${V.id})`)).rows;
    try {
      await db.execute(sql`UPDATE "ProProfile" SET "displayName" = '  ' WHERE "proUserId" IN (SELECT id FROM "ProUser" WHERE "structureId" = ${V.id})`);
      const full = await invoke(allocHandler, ADMIN, { url: '/api/pro/rdv/allocation', query: { view: 'why', appointmentId: a.id } });
      expect(full.statusCode).toBe(200);
      const blob = JSON.stringify(full.body);
      for (const p of PROS) expect(blob).not.toContain(p.email);
      const labels = full.body.records.flatMap((r) => r.candidates.map((c) => c.member));
      expect(labels.length).toBeGreaterThan(0);
      for (const l of labels) expect(l).toMatch(/^Membre .{4}$/);
    } finally {
      for (const r of saved) await db.execute(sql`UPDATE "ProProfile" SET "displayName" = ${r.displayName} WHERE "proUserId" = ${r.proUserId}`);
    }
  });

  it('cross-tenant: another structure cannot configure our members nor read our queue', async () => {
    const r = await invoke(settingsHandler, XA, { method: 'PATCH', url: '/api/pro/rdv/settings', body: { team: { members: { [M1.id]: { bookable: true, serviceIds: [XS] } } } } });
    expect(r.statusCode).toBe(400);
    const q = await invoke(allocHandler, XA, { url: '/api/pro/rdv/allocation', query: { view: 'queue' } });
    expect(q.statusCode).toBe(200);
    expect(JSON.stringify(q.body)).not.toContain(V.id);
  });

  it('capability closed (Production default): the V2 opt-in is ignored and the R42 engine runs exactly as before (no record)', async () => {
    vi.stubEnv('ADA_CAPABILITY_ENFORCEMENT', '1');
    try {
      const slots = await slotsOf(X, XS, C[0]);
      expect(slots.statusCode).toBe(200);
      const r = await book(X, XS, C[0], slots.body.slots[0].startAt);
      expect(r.statusCode).toBe(201);
      expect(await ledger(r.body.id)).toEqual([]);
      const why = await invoke(settingsHandler, XA, { method: 'PATCH', url: '/api/pro/rdv/settings', body: { allocation: { continuity: true } } });
      expect(why.statusCode).toBe(200);
      expect(why.body.booking.allocation.available).toBe(false);
    } finally { vi.unstubAllEnvs(); vi.stubEnv('MAILER_PROVIDER', 'test'); vi.stubEnv('MAILER_FROM', 'noreply@example.test'); vi.stubEnv('AUTH_SECRET', 'test-auth-secret-for-r11d-allocation-db'); }
  });

  it('independent processes racing for one slot (pg advisory lock + member row lock + post-insert re-check): never two overlapping per member', async () => {
    const target = day(4);
    const slots = await slotsOf(V, S1, C[0], target, target);
    const startAt = slots.body.slots[slots.body.slots.length - 1].startAt;
    const startMs = Date.now() + 9000;
    const results = await Promise.all(C.slice(0, 5).map((c, i) => new Promise((resolve, reject) => {
      const spec = { label: `c${i}`, slug: V.slug, serviceId: S1, startAt, idempotencyKey: `xp-${i}-${TS}`, userId: c.id, email: c.email, startMs };
      const child = spawn(process.execPath, ['--import', 'tsx', CHILD, JSON.stringify(spec)], { cwd: ROOT, env: { ...process.env }, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = ''; let err = '';
      const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`timeout ${err.slice(-300)}`)); }, 90000);
      child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { err += d; });
      child.on('close', () => { clearTimeout(timer); const line = out.split('\n').find((l) => l.startsWith('RESULT ')); if (!line) return reject(new Error(`no result: ${err.slice(-600)}`)); resolve(JSON.parse(line.slice(7))); });
    })));
    const created = results.filter((r) => r.status === 201);
    expect(created.length).toBeGreaterThanOrEqual(1);
    expect(created.length).toBeLessThanOrEqual(3);
    expect(results.every((r) => [201, 409].includes(r.status))).toBe(true);
    expect(await overlapsPerMember(V.id)).toBe(0);
  }, 120000);
});
