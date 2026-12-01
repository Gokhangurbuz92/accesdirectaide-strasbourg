/**
 * R11 phase D — request handling and the waiting list on a REAL PostgreSQL (migration 0066). Synthetic data only; MAILER_PROVIDER=test.
 * Run: ADA_TEST_DB=ada_r11d_req_test node …/runint2.mjs tests/integration/r11d-request-actions-db.test.js
 *
 * Covers (register D2-§4-01…09, D2-§3-07, D3 M04 / M09, D2-§6-01/03, D2-§7-08…13; audit AUD-008):
 *   mandatory structured refusal (new route AND the legacy PATCH for a v2 structure), OTHER needs a sealed extra text, internal note apart and never
 *   shown to the person / in a notice / in the journal; idempotency; clarification is not a refusal; slot proposal reserved then accepted / declined;
 *   internal reassignment (no confirmation) and wrong-service reassignment (citizen confirmation); transfer proposal through the social referral with
 *   nothing transmitted before consent; expired request; notification failure; cross-tenant attempts; waiting list: opt-in, duplicate, offer reserved,
 *   simultaneous acceptance, decline keeping the place, offer expiry, notification failure; indicators (events, refusals by reason).
 */
import { vi } from 'vitest';
vi.stubEnv('MAILER_PROVIDER', 'test');
vi.stubEnv('MAILER_FROM', 'noreply@example.test');
vi.stubEnv('AUTH_SECRET', 'test-auth-secret-for-r11d-request-db');
vi.mock('@sentry/node', () => ({ captureException: vi.fn(), default: { captureException: vi.fn() } }));
vi.mock('../../api/_utils/rateLimit.js', () => ({
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }),
  getClientIp: vi.fn().mockReturnValue('127.0.0.1'),
  getRateLimitStatus: vi.fn().mockReturnValue(429),
}));
vi.mock('../../api/_utils/kv.js', () => ({ kv: { incr: async () => 1, expire: async () => 1, get: async () => null, set: async () => 'OK', del: async () => 0 } }));

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { DAY, clients, day, ids, seedCitizens, seedPros, seedStructure, setBooking } from './helpers/r11d-fixtures.mjs';

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now();
const { S, pro, cit, svc } = ids('r11q', TS);
const V = S('v'); const X = S('x'); const T = S('t');
const S1 = svc(1, V.id); const S2 = svc(2, V.id); const XS = svc(1, X.id); const TSV = svc(1, T.id);
const ADMIN = pro('admin', V.id, { role: 'structure_admin' });
const M1 = pro('1', V.id); const M2 = pro('2', V.id); const M3 = pro('3', V.id); const NOMFA = pro('4', V.id, { mfa: false });
const XA = pro('xa', X.id, { role: 'structure_admin' }); const X1 = pro('x1', X.id);
const TA = pro('ta', T.id, { role: 'structure_admin' });
const PROS = [ADMIN, M1, M2, M3, NOMFA, XA, X1, TA];
const C = Array.from({ length: 10 }, (_, i) => cit(String(i)));
const SECRET_EXTRA = 'Notre permanence logement ferme le 15 janvier.';
const SECRET_NOTE = 'Note interne confidentielle sur la situation.';

describe.skipIf(!hasDatabase)('R11-D request actions and waiting list (real DB)', () => {
  let db, rdv, auth, userAuth, alloc, proAppointments, mailer, call, invoke;

  const slotsOf = async (s, service, as, from = day(2), to = day(9)) => call('GET', `structures/${s.slug}/slots`, { query: { serviceId: service, from, to }, as });
  const book = (s, service, as, startAt) => call('POST', 'appointments', { as, body: { structureSlug: s.slug, serviceId: service, startAt, idempotencyKey: `k-${Math.random()}` } });
  const act = (who, body) => invoke(alloc, who, { method: 'POST', url: '/api/pro/rdv/allocation', body: { op: 'action', idempotencyKey: `key-${Math.random()}`.slice(0, 40), ...body } });
  const row = async (id) => (await db.execute(sql`SELECT * FROM "ProAppointment" WHERE id = ${id}`)).rows[0];
  const actions = async (id) => (await db.execute(sql`SELECT * FROM "AppointmentRequestAction" WHERE "appointmentId" = ${id} ORDER BY "createdAt"`)).rows;
  let slotPool = [];
  /** a fresh request (Mode B) of citizen c on S1 */
  const request = async (c, service = S1) => {
    if (!slotPool.length) slotPool = (await slotsOf(V, S1, c)).body.slots.map((s) => s.startAt);
    const r = await book(V, service, c, slotPool.shift());
    expect(r.statusCode, JSON.stringify(r.body)).toBe(201);
    return r.body.id;
  };
  const outbox = () => JSON.stringify(mailer.getTestOutbox ? mailer.getTestOutbox() : []);

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    ({ default: rdv } = await import('../../api/_handlers/rdv.js'));
    auth = await import('../../api/_utils/auth.js');
    userAuth = await import('../../api/_utils/user-auth.js');
    mailer = await import('../../api/_utils/mailer.js');
    alloc = (await import('../../api/_handlers/pro/rdv-allocation.js')).default;
    proAppointments = (await import('../../api/_handlers/pro/appointments/index.js')).default;
    ({ call, invoke } = clients({ rdv, userAuth, auth }));
    await seedStructure(db, sql, V, [{ id: S1, name: 'Accueil social' }, { id: S2, name: 'Logement', duration: 60, modes: ['IN_PERSON', 'VIDEO'] }]);
    await seedStructure(db, sql, X, [{ id: XS }]);
    await seedStructure(db, sql, T, [{ id: TSV }], { type: 'association' });
    await seedPros(db, sql, PROS);
    await seedCitizens(db, sql, C);
    await setBooking(db, sql, V.id, { v: 2, confirmation: 'APPROVAL', team: { enabled: true, members: {
      [M1.id]: { bookable: true, serviceIds: [S1] }, [M2.id]: { bookable: true, serviceIds: [S1, S2] }, [M3.id]: { bookable: true, serviceIds: [S2] }, [NOMFA.id]: { bookable: true, serviceIds: [S1, S2] } } },
      allocation: { engine: 'V2', continuity: false, waitlist: true, offerHours: 24 }, publicChoice: { nominative: false, previous: false } });
    await setBooking(db, sql, X.id, { v: 2, confirmation: 'APPROVAL', team: { enabled: true, members: { [X1.id]: { bookable: true, serviceIds: [XS] } } }, allocation: { engine: 'V2' }, publicChoice: { nominative: false, previous: false } });
  }, 60000);
  afterAll(async () => { /* disposable ada_r11d_* database */ });

  it('a refusal REQUIRES a structured reason and the person’s standard explanation — on the new route and on the legacy PATCH of a v2 structure', async () => {
    const id = await request(C[0]);
    const none = await act(ADMIN, { id, kind: 'REFUSE' });
    expect(none.statusCode).toBe(400);
    expect(none.body.code).toBe('REFUSAL_REASON_REQUIRED');
    const legacy = await invoke(proAppointments, ADMIN, { method: 'PATCH', url: '/api/pro/appointments', query: { id }, body: { decision: 'REFUSE' } });
    expect(legacy.statusCode).toBe(400);
    expect(legacy.body.code).toBe('REFUSAL_REASON_REQUIRED');
    const other = await act(ADMIN, { id, kind: 'REFUSE', reasonCode: 'OTHER', citizenExplanationCode: 'OTHER_CONTACT' });
    expect(other.body.code).toBe('CITIZEN_EXTRA_REQUIRED');
    expect((await row(id)).status).toBe('requested');
    expect(await actions(id)).toEqual([]);
  });

  it('OTHER with its extra text: sealed at rest, internal note apart; the person reads the explanation and the extra text, never the note; no text in the journal or the e-mail', async () => {
    const id = await request(C[1]);
    const key = `refuse-${TS}-1`;
    const r = await act(ADMIN, { id, kind: 'REFUSE', reasonCode: 'OTHER', citizenExplanationCode: 'OTHER_CONTACT', citizenExtra: SECRET_EXTRA, internalNote: SECRET_NOTE, idempotencyKey: key });
    expect(r.statusCode, JSON.stringify(r.body)).toBe(200);
    expect(r.body.status).toBe('refused');
    const [a] = await actions(id);
    expect(a.citizenExtraSealed.startsWith('v2:')).toBe(true);
    expect(a.internalNoteSealed.startsWith('v2:')).toBe(true);
    expect(JSON.stringify(a)).not.toContain('permanence');
    // idempotent replay: same key, nothing written again
    const again = await act(ADMIN, { id, kind: 'REFUSE', reasonCode: 'OTHER', citizenExplanationCode: 'OTHER_CONTACT', citizenExtra: SECRET_EXTRA, idempotencyKey: key });
    expect(again.body).toMatchObject({ replay: true, status: 'refused' });
    expect((await actions(id)).length).toBe(1);
    const mine = await call('GET', 'appointments', { as: C[1] });
    const item = mine.body.appointments.find((x) => x.id === id);
    expect(item.state).toBe('REFUSED');
    expect(item.request).toMatchObject({ kind: 'REFUSE', reasonCode: 'OTHER', explanationCode: 'OTHER_CONTACT', extra: SECRET_EXTRA, isRefusal: true });
    expect(JSON.stringify(mine.body)).not.toContain('confidentielle');
    const journal = JSON.stringify((await db.execute(sql`SELECT details FROM "AuditLog" WHERE details->>'appointmentId' = ${id}`)).rows);
    expect(journal).toContain('OTHER');
    expect(journal).not.toMatch(/permanence|confidentielle/);
    expect(outbox()).not.toMatch(/permanence|confidentielle/);
    const history = await invoke(alloc, ADMIN, { url: '/api/pro/rdv/allocation', query: { view: 'history', appointmentId: id } });
    expect(history.body.actions[0]).toMatchObject({ kind: 'REFUSE', citizenExtra: SECRET_EXTRA, internalNote: SECRET_NOTE });
    const other = await invoke(alloc, (await row(id)).createdByProUserId === M1.id ? M2 : M1, { url: '/api/pro/rdv/allocation', query: { view: 'history', appointmentId: id } });
    expect(other.body.actions[0].internalNote).toBeNull();   // neither actor, nor assigned, nor coordinator
  });

  it('a clarification is not a refusal: the slot stays held, the person answers and the request goes back to the team', async () => {
    const id = await request(C[2]);
    const r = await act(ADMIN, { id, kind: 'REQUEST_CLARIFICATION', questionCode: 'DOCUMENTS_NEEDED' });
    expect(r.statusCode).toBe(200);
    expect((await row(id)).status).toBe('clarification_requested');
    const mine = (await call('GET', 'appointments', { as: C[2] })).body.appointments.find((x) => x.id === id);
    expect(mine.state).toBe('CLARIFICATION_REQUESTED');
    expect(mine.request).toMatchObject({ kind: 'REQUEST_CLARIFICATION', questionCode: 'DOCUMENTS_NEEDED', canRespond: true, isRefusal: false });
    expect((await call('POST', `appointments/${id}/respond`, { as: C[3], body: { response: 'ACCEPT' } })).statusCode).toBe(404);   // someone else
    const ans = await call('POST', `appointments/${id}/respond`, { as: C[2], body: { response: 'ACCEPT' } });
    expect(ans.statusCode).toBe(200);
    expect((await row(id)).status).toBe('requested');
    expect((await call('POST', `appointments/${id}/respond`, { as: C[2], body: { response: 'ACCEPT' } })).body.code).toBe('NOTHING_TO_ANSWER');
  });

  it('another slot is proposed RESERVED (nobody else can take it); the person accepts → confirmed; a declined proposal frees the slot', async () => {
    const id = await request(C[3]);
    const free = (await slotsOf(V, S1, C[4], day(8), day(8))).body.slots;
    const target = free[free.length - 1].startAt;
    const r = await act(ADMIN, { id, kind: 'PROPOSE_SLOT', startAt: target });
    expect(r.statusCode, JSON.stringify(r.body)).toBe(200);
    const moved = await row(id);
    expect([moved.status, new Date(moved.startAt).toISOString()]).toEqual(['alternative_proposed', target]);
    const pro = moved.createdByProUserId;
    // the proposed time is now held for that professional
    const blocking = (await db.execute(sql`SELECT count(*)::int AS n FROM "ProAppointment" WHERE "createdByProUserId" = ${pro} AND "startAt" = ${new Date(target)} AND status = 'alternative_proposed'`)).rows[0].n;
    expect(blocking).toBe(1);
    expect((await call('POST', `appointments/${id}/respond`, { as: C[3], body: { response: 'ACCEPT' } })).statusCode).toBe(200);
    expect((await row(id)).status).toBe('confirmed');
    const id2 = await request(C[4]);
    const r2 = await act(ADMIN, { id: id2, kind: 'PROPOSE_SLOT', startAt: free[free.length - 2].startAt });
    expect(r2.statusCode).toBe(200);
    expect((await call('POST', `appointments/${id2}/respond`, { as: C[4], body: { response: 'DECLINE' } })).statusCode).toBe(200);
    expect((await row(id2)).status).toBe('cancelled');
  });

  it('internal reassignment: same service → no confirmation, new allocation record superseding the first; ineligible targets refused with codes', async () => {
    const id = await request(C[5]);
    const before = await row(id);
    const target = before.createdByProUserId === M1.id ? M2 : M1;
    expect((await act(ADMIN, { id, kind: 'REASSIGN_INTERNAL', targetProUserId: NOMFA.id })).body.code).toBe('TARGET_NOT_AVAILABLE');
    expect((await act(ADMIN, { id, kind: 'REASSIGN_INTERNAL', targetProUserId: X1.id })).body.code).toBe('TARGET_NOT_AVAILABLE');   // another structure
    const m3 = await act(ADMIN, { id, kind: 'REASSIGN_INTERNAL', targetProUserId: M3.id });
    expect(m3.body).toMatchObject({ code: 'TARGET_NOT_AVAILABLE', codes: ['SERVICE_NOT_AUTHORISED'] });
    const r = await act(ADMIN, { id, kind: 'REASSIGN_INTERNAL', targetProUserId: target.id });
    expect(r.statusCode, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ status: 'requested', requiresCitizenConfirmation: false });
    expect((await row(id)).createdByProUserId).toBe(target.id);
    const recs = (await db.execute(sql`SELECT mode, "supersedesAllocationId", "decidedByProUserId" FROM "AppointmentAllocation" WHERE "appointmentId" = ${id} ORDER BY "createdAt"`)).rows;
    expect(recs.map((x) => x.mode)).toEqual(['AUTO', 'REASSIGNED']);
    expect(recs[1].supersedesAllocationId).toBeTruthy();
    expect(recs[1].decidedByProUserId).toBe(ADMIN.id);
    // a plain member who is not assigned cannot reassign
    const outsider = target.id === M1.id ? M2 : M1;
    expect((await act(outsider, { id, kind: 'REASSIGN_INTERNAL', targetProUserId: outsider.id })).statusCode).toBe(403);
  });

  it('AUD-115: an UNASSIGNED request is reassigned / transferred only by a coordinator or an administrator; a replay key is no oracle for a non-authorised member', async () => {
    const id = await request(C[8]);
    await db.execute(sql`UPDATE "ProAppointment" SET "createdByProUserId" = NULL WHERE id = ${id}`);
    expect((await act(M1, { id, kind: 'REASSIGN_INTERNAL', targetProUserId: M2.id })).statusCode).toBe(403);
    expect((await act(M1, { id, kind: 'PROPOSE_TRANSFER', toStructureId: T.id })).statusCode).toBe(403);
    expect((await row(id)).createdByProUserId).toBeNull();
    // the administrator assigns it to M2 with a key; M1 (not assigned, not privileged) replaying that key is refused, not told the recorded status
    const k = `key-aud115-${TS}`;
    const r = await act(ADMIN, { id, kind: 'REASSIGN_INTERNAL', targetProUserId: M2.id, idempotencyKey: k });
    expect(r.statusCode, JSON.stringify(r.body)).toBe(200);
    const probe = await act(M1, { id, kind: 'REASSIGN_INTERNAL', targetProUserId: M1.id, idempotencyKey: k });
    expect(probe.statusCode).toBe(403); expect(probe.body.replay).toBeUndefined();
  });

  it('wrong-service request: reassignment to another service needs the person’s confirmation; accepted → confirmed in the new service', async () => {
    const id = await request(C[6]);
    const r = await act(ADMIN, { id, kind: 'REASSIGN_INTERNAL', targetProUserId: M3.id, serviceId: S2 });
    expect(r.statusCode, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ status: 'reassignment_proposed', requiresCitizenConfirmation: true });
    const moved = await row(id);
    expect([moved.serviceId, moved.createdByProUserId]).toEqual([S2, M3.id]);
    expect(new Date(moved.endAt).getTime() - new Date(moved.startAt).getTime()).toBe(60 * 60000);
    const mine = (await call('GET', 'appointments', { as: C[6] })).body.appointments.find((x) => x.id === id);
    expect(mine.state).toBe('REASSIGNMENT_PROPOSED');
    expect(mine.request.canRespond).toBe(true);
    expect((await call('POST', `appointments/${id}/respond`, { as: C[6], body: { response: 'ACCEPT' } })).statusCode).toBe(200);
    expect((await row(id)).status).toBe('confirmed');
  });

  it('transfer proposal: a social referral is PREPARED for the person (nothing sent to the receiver), never shown as an appointment, not a refusal', async () => {
    const id = await request(C[7]);
    const bad = await act(ADMIN, { id, kind: 'PROPOSE_TRANSFER', toStructureId: X.id, transferReasonCodes: [] });
    expect(bad.body.code).toBe('TRANSFER_REASON_REQUIRED');
    const { SOCIAL_REASON_CODES } = await import('../../api/lib/social-referral-policy.js');
    const r = await act(ADMIN, { id, kind: 'PROPOSE_TRANSFER', toStructureId: T.id, transferReasonCodes: [SOCIAL_REASON_CODES[0]] });
    expect(r.statusCode, JSON.stringify(r.body)).toBe(200);
    expect((await row(id)).status).toBe('transfer_proposed');
    const [ref] = (await db.execute(sql`SELECT status, "citizenId", "sentAt", "toStructureId" FROM "SocialReferral" WHERE id = ${r.body.referral.id}`)).rows;
    expect(ref).toMatchObject({ status: 'PENDING_CITIZEN', citizenId: C[7].id, sentAt: null, toStructureId: T.id });
    const mine = (await call('GET', 'appointments', { as: C[7] })).body.appointments.find((x) => x.id === id);
    expect(mine.state).toBe('TRANSFER_PROPOSED');
    expect(mine.calendar).toBeNull();
    expect(mine.request).toMatchObject({ kind: 'PROPOSE_TRANSFER', isRefusal: false, transfer: { kind: 'SOCIAL_REFERRAL', status: 'PENDING_CITIZEN' } });
    // the receiver sees nothing before the person's consent
    const { socialReferralsPro } = await import('../../api/_services/social-referrals.js');
    const inbox = await socialReferralsPro().list({ structureId: T.id, userId: TA.id, role: 'structure_admin', mfa: true }, 'inbox');
    expect(inbox.referrals.find((x) => x.id === r.body.referral.id)).toBeUndefined();
  });

  it('an expired request answers REQUEST_EXPIRED and is written expired; another structure’s request is 404; a notice failure never undoes an action', async () => {
    const id = await request(C[8]);
    await db.execute(sql`UPDATE "ProAppointment" SET "startAt" = ${new Date(Date.now() - 3600000)}, "endAt" = ${new Date(Date.now() - 1800000)} WHERE id = ${id}`);
    expect((await act(ADMIN, { id, kind: 'ACCEPT' })).body.code).toBe('REQUEST_EXPIRED');
    expect((await row(id)).status).toBe('expired');
    const id2 = await request(C[8]);
    expect((await act(XA, { id: id2, kind: 'ACCEPT' })).statusCode).toBe(404);
    const { requestAction } = await import('../../api/_services/rdv-request-actions.js');
    const out = await requestAction({ structureId: V.id, userId: ADMIN.id, role: 'structure_admin' }, { id: id2, kind: 'ACCEPT', idempotencyKey: `fail-${TS}` },
      { notice: async () => { throw new Error('provider down'); } });
    expect(out.status).toBe(200);
    expect(out.body.notification.citizenEmail).toBe('FAILED');
    expect((await row(id2)).status).toBe('confirmed');
  });

  it('waiting list: opt-in required, one live entry per service, an offer RESERVES the slot, simultaneous acceptances apply once', async () => {
    expect((await call('POST', 'waitlist', { as: C[9], body: { structureSlug: V.slug, serviceId: S1 } })).body.code).toBe('WAITLIST_OPT_IN_REQUIRED');
    const join = await call('POST', 'waitlist', { as: C[9], body: { structureSlug: V.slug, serviceId: S1, optIn: true } });
    expect(join.statusCode, JSON.stringify(join.body)).toBe(201);
    expect((await call('POST', 'waitlist', { as: C[9], body: { structureSlug: V.slug, serviceId: S1, optIn: true } })).body.code).toBe('ALREADY_ON_WAITLIST');
    expect((await call('POST', 'waitlist', { as: C[9], body: { structureSlug: X.slug, serviceId: XS, optIn: true } })).statusCode).toBe(404);   // X has no waiting list
    const queue = await invoke(alloc, ADMIN, { url: '/api/pro/rdv/allocation', query: { view: 'queue' } });
    expect(queue.statusCode).toBe(200);
    const entry = queue.body.waitlist.find((e) => e.id === join.body.entry.id);
    expect(entry).toMatchObject({ status: 'OPEN', position: 1 });
    expect(JSON.stringify(queue.body)).not.toContain(C[9].email);
    expect((await invoke(alloc, M1, { url: '/api/pro/rdv/allocation', query: { view: 'queue' } })).statusCode).toBe(403);
    expect((await invoke(alloc, XA, { method: 'POST', url: '/api/pro/rdv/allocation', body: { op: 'offer', entryId: entry.id, startAt: new Date(Date.now() + 3 * DAY).toISOString() } })).statusCode).toBe(404);
    const startAt = (await slotsOf(V, S1, C[0], day(6), day(6))).body.slots[0].startAt;
    const offer = await invoke(alloc, ADMIN, { method: 'POST', url: '/api/pro/rdv/allocation', body: { op: 'offer', entryId: entry.id, startAt } });
    expect(offer.statusCode, JSON.stringify(offer.body)).toBe(201);
    expect((await row(offer.body.appointment.id)).status).toBe('offered');
    expect((await invoke(alloc, ADMIN, { method: 'POST', url: '/api/pro/rdv/allocation', body: { op: 'offer', entryId: entry.id, startAt } })).body.code).toBe('ENTRY_NOT_OPEN');
    const list = await call('GET', 'waitlist', { as: C[9] });
    expect(list.body.entries[0]).toMatchObject({ status: 'OFFERED', offer: { startAt: expect.any(String) } });
    const both = await Promise.all([call('POST', `waitlist/${entry.id}/answer`, { as: C[9], body: { answer: 'ACCEPT' } }), call('POST', `waitlist/${entry.id}/answer`, { as: C[9], body: { answer: 'ACCEPT' } })]);
    expect(both.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect((await row(offer.body.appointment.id)).status).toBe('confirmed');
    expect((await call('POST', `waitlist/${entry.id}/answer`, { as: C[0], body: { answer: 'DECLINE' } })).statusCode).toBe(404);   // someone else
  });

  it('waiting list: decline keeps the place; an unanswered offer is released at expiry; a failed notice leaves the offer valid', async () => {
    const join = await call('POST', 'waitlist', { as: C[0], body: { structureSlug: V.slug, serviceId: S1, optIn: true } });
    const entryId = join.body.entry.id;
    const slots = (await slotsOf(V, S1, C[1], day(7), day(7))).body.slots;
    const offer1 = await invoke(alloc, ADMIN, { method: 'POST', url: '/api/pro/rdv/allocation', body: { op: 'offer', entryId, startAt: slots[0].startAt } });
    expect(offer1.statusCode).toBe(201);
    const dec = await call('POST', `waitlist/${entryId}/answer`, { as: C[0], body: { answer: 'DECLINE', stay: true } });
    expect(dec.body.entry.status).toBe('OPEN');
    expect((await row(offer1.body.appointment.id)).status).toBe('cancelled');
    const { waitlistPro } = await import('../../api/_services/rdv-waitlist.js');
    const offer2 = await waitlistPro({ notice: async () => { throw new Error('provider down'); } }).offer({ structureId: V.id, userId: ADMIN.id, role: 'structure_admin' }, { entryId, startAt: slots[1].startAt });
    expect(offer2.status).toBe(201);
    expect(offer2.body.notification.citizenEmail).toBe('FAILED');
    await db.execute(sql`UPDATE "ServiceWaitlistEntry" SET "offeredAt" = ${new Date(Date.now() - 3 * 3600000)}, "offerExpiresAt" = ${new Date(Date.now() - 60000)} WHERE id = ${entryId}`);
    const list = await call('GET', 'waitlist', { as: C[0] });
    expect(list.body.entries.find((e) => e.id === entryId).status).toBe('OPEN');
    expect((await row(offer2.body.appointment.id)).status).toBe('expired');
    expect((await call('POST', `waitlist/${entryId}/cancel`, { as: C[0] })).body.entry.status).toBe('CANCELLED');
  });

  it('indicators (managers only): events, refusals by reason; clarifications / proposals / transfers are never counted as refusals', async () => {
    expect((await invoke(alloc, M1, { url: '/api/pro/rdv/allocation', query: { view: 'indicators' } })).statusCode).toBe(403);
    const r = await invoke(alloc, ADMIN, { url: '/api/pro/rdv/allocation', query: { view: 'indicators', period: 'month_to_date' } });
    expect(r.statusCode).toBe(200);
    expect(r.body.unit).toBe('EVENT');
    // R11-H (AUD-224): one definition per indicator (the dictionary's req.*), a Paris calendar period; an unknown period is refused
    expect(r.body.period).toMatchObject({ kind: 'month_to_date', timeZone: 'Europe/Paris', complete: false });
    expect(r.body.metrics.requestsReceived).toBe('req.received');
    expect(Object.values(r.body.metrics).every((mid) => r.body.definitions[mid]?.period)).toBe(true);
    expect((await invoke(alloc, ADMIN, { url: '/api/pro/rdv/allocation', query: { view: 'indicators', days: '30', period: 'rolling' } })).statusCode).toBe(400);
    expect(r.body.counts.refusedByReason).toEqual({ OTHER: 1 });
    expect(r.body.counts.clarificationsRequested).toBe(1);
    expect(r.body.counts.slotsProposed).toBe(2);
    expect(r.body.counts.transfersProposed).toBe(1);
    expect(r.body.counts.internallyReassigned).toBe(3);   // AUD-115 test: + one administrator reassignment
    expect(r.body.counts.waitlistJoined).toBe(2);
    expect(r.body.counts.waitlistAccepted).toBe(1);
    expect(r.body.counts.autoAllocated).toBeGreaterThanOrEqual(8);
    expect(Object.keys(r.body.counts).some((k) => /resolv|outcome|helped/i.test(k))).toBe(false);   // no « resolved need » figure exists
  });
});
