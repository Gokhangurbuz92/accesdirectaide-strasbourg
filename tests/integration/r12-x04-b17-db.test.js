/**
 * R12 — B13 (X04) and B17 on REAL PostgreSQL (migrations through 0068), through the real API entry (api/index.js) with signed sessions:
 *   - waiting list: opt-in when full, order kept, a freed place OFFERED to the oldest waiting person and held (never promised twice), accept, decline,
 *     lazy expiry (need erased, withdrawal recorded, next person offered), offer deadline capped by the registration close, concurrent cancellations
 *     offer exactly the freed places, EVENT_PLACE_OFFERED in the centre (kind, time, link only), the export carries the waiting-list columns;
 *   - the ADA editorial console never shows nor touches a structure's unsubmitted draft (the R11 cross-cutting note);
 *   - academy pages: official sources required, audience filter; event discovery filters; the calendar file;
 *   - attendance COUNTS of an ADA event (bounded, counts only, not for a structure's event, not before the start);
 *   - B17: the events indicators with exact synthetic counts and the small-cell suppression; the HTTP view returns no person;
 *   - the database refuses an inconsistent waiting-list row.
 * Synthetic data only; skipped without DATABASE_URL.
 */
import { vi, afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';

vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1'), getRateLimitStatus: vi.fn().mockReturnValue(429), rateLimitMiddleware: vi.fn() }));
vi.mock('../../api/_utils/kv.js', () => ({ kv: { incr: async () => 1, expire: async () => 1, get: async () => null, set: async () => 'OK', del: async () => 0 } }));

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now();
const DAY = 86400e3;
const u = (k) => ({ id: `r12-${k}-${TS}`, email: `r12-${k}-${TS}@example.test` });
const PEOPLE = Array.from({ length: 16 }, (_, i) => u(`p${i}`));
const [A, B, D, E, F, G] = PEOPLE;
const ADMIN = `r12-admin-${TS}@example.test`; const ADMIN2 = `r12-admin2-${TS}@example.test`;
const PRO_AUTHOR = `pro:r12-pro-${TS}`;
const iso = (ms) => new Date(Date.now() + ms).toISOString();
const SOURCE = { url: 'https://www.service-public.fr/particuliers/vosdroits/F2', title: 'Fiche Service-Public (synthétique)', sourceDate: iso(-30 * DAY).slice(0, 10), verifiedAt: iso(-DAY).slice(0, 10) };

function mkRes() {
  const headers = {}; const fin = [];
  return { statusCode: 200, body: null, headersSent: false, headers, on(e, l) { if (e === 'finish') fin.push(l); return this; },
    setHeader(k, v) { headers[String(k).toLowerCase()] = v; }, getHeader(k) { return headers[String(k).toLowerCase()]; },
    status(c) { this.statusCode = c; return this; }, writeHead(c, h) { this.statusCode = c; if (h) for (const [k, v] of Object.entries(h)) headers[k.toLowerCase()] = v; return this; },
    json(p) { this.body = p; fin.forEach((l) => l()); return this; }, send(p) { this.body = p; fin.forEach((l) => l()); return this; }, end(p) { if (p !== undefined) this.body = p; fin.forEach((l) => l()); return this; } };
}
const eventDraft = (over = {}) => ({ kind: 'EVENT', title: `Atelier R12 ${TS}`, summary: 'Un atelier collectif pour comprendre les démarches en ligne et poser ses questions.',
  body: 'Atelier gratuit animé par une association du quartier.', organizerName: 'Association synthétique R12', startsAt: iso(10 * DAY), endsAt: iso(10 * DAY + 2 * 3600e3),
  venueName: 'Médiathèque synthétique', venueAddress: '1 rue de l’Exemple', venueCommune: 'Strasbourg', capacity: 2, accessibilityFeatures: ['STEP_FREE_ACCESS'], ...over });

describe.skipIf(!hasDatabase)('R12 X04 waiting list, sources, filters, attendance; B17 indicators (real DB, real API entry)', () => {
  let db; let api; let userAuth; let auth; let academy; let indicators;
  const CSRF = 'r12csrftoken0123456789abcdef';
  const sessionOf = (x) => userAuth.buildUserSessionCookie(userAuth.signUserSessionToken({ userId: x.id, email: x.email })).split(';')[0];
  const adminBearer = (email = ADMIN) => auth.signAdminSessionToken({ email, role: 'admin', mfa_verified: true });
  const call = async (method, url, { as, body, bearer } = {}) => {
    const cookies = [as ? sessionOf(as) : '', `__csrf=${CSRF}`].filter(Boolean).join('; ');
    const req = { method, url, query: Object.fromEntries(new URL(url, 'http://localhost').searchParams), body: body ?? null, cookies: {},
      headers: { host: 'localhost:5183', 'x-forwarded-proto': 'http', cookie: cookies, 'x-csrf-token': CSRF, ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) } };
    const res = mkRes(); await api(req, res); return res;
  };
  const admin = (method, body, opts = {}) => call(method, method === 'GET' ? `/api/admin/events${body || ''}` : '/api/admin/events', { bearer: adminBearer(opts.email), body: method === 'GET' ? undefined : body });
  const publish = async (draft) => {
    const c = await admin('POST', { action: 'save', draft }); expect(c.statusCode, JSON.stringify(c.body)).toBe(201);
    expect((await admin('POST', { action: 'submit', id: c.body.id })).statusCode).toBe(200);
    const a = await admin('POST', { action: 'approve', id: c.body.id }, { email: ADMIN2 }); expect(a.statusCode, JSON.stringify(a.body)).toBe(200);
    return { id: c.body.id, slug: a.body.slug };
  };
  const ev = (as, body) => call('POST', '/api/citizen/events', { as, body });
  const rowOf = async (itemId, x) => (await db.execute(sql`SELECT status, "waitlistedAt", "offerExpiresAt", "accessibilityNeed" FROM "EventRegistration" WHERE "itemId" = ${itemId} AND "citizenUserId" = ${x.id}`)).rows[0];
  const n = async (q) => Number((await db.execute(q)).rows[0].n);

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    api = (await import('../../api/index.js')).default;
    userAuth = await import('../../api/_utils/user-auth.js');
    auth = await import('../../api/_utils/auth.js');
    academy = await import('../../api/_services/academy-events.js');
    indicators = await import('../../api/_services/event-indicators.js');
    const { recordAgeDeclaration } = await import('../../api/_utils/age-policy.js');
    for (const x of PEOPLE) {
      await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES (${x.id}, ${x.email}, 'x', NOW(), NOW())`);
      await recordAgeDeclaration(x.id, { adult: true, channel: 'signup' }, db);
    }
    expect(await academy.academyV2Available(db)).toBe(true);
  }, 60000);
  afterAll(async () => {
    if (!db) return;
    const ids = PEOPLE.map((x) => x.id);
    await db.execute(sql`DELETE FROM "AcademyItem" WHERE "createdBy" IN (${ADMIN}, ${PRO_AUTHOR})`);
    await db.execute(sql`DELETE FROM "ConsentLog" WHERE subject_id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`).catch(() => {});
    await db.execute(sql`DELETE FROM "CitizenUser" WHERE id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`);
  });

  describe('waiting list', () => {
    let e1;
    beforeAll(async () => { e1 = await publish(eventDraft({ title: `Atelier liste d’attente ${TS}` })); });

    it('full: no waiting list unless asked; asked: WAITLISTED in arrival order, the need with its consent; public page: complet, waiting list open', async () => {
      expect((await ev(A, { action: 'register', itemId: e1.id })).statusCode).toBe(201);
      expect((await ev(B, { action: 'register', itemId: e1.id })).statusCode).toBe(201);
      const full = await ev(D, { action: 'register', itemId: e1.id }); expect(full.statusCode).toBe(409); expect(full.body.error).toBe('EVENT_FULL');
      const d = await ev(D, { action: 'register', itemId: e1.id, waitlist: true });
      expect(d.statusCode).toBe(201); expect(d.body).toMatchObject({ waitlisted: true, position: 1 });
      const e = await ev(E, { action: 'register', slug: e1.slug, waitlist: true, accessibilityNeed: 'LSF_INTERPRETATION', accessibilityNeedConsent: true });
      expect(e.body).toMatchObject({ waitlisted: true, position: 2 });
      expect((await ev(E, { action: 'register', itemId: e1.id, waitlist: true })).body.error).toBe('ALREADY_WAITLISTED');
      expect(await n(sql`SELECT count(*)::int n FROM "ConsentLog" WHERE subject_id = ${E.id} AND purpose = 'EVENT_ACCESSIBILITY_NEED' AND decision`)).toBe(1);
      const pub = (await call('GET', `/api/events/${e1.slug}`)).body.item;
      expect(pub).toMatchObject({ remaining: 0, registrationOpen: true, waitlistOpen: true });
      const counts = (await admin('GET', `?id=${e1.id}`)).body.attendance;
      expect(counts).toMatchObject({ registered: 2, offered: 0, waitlisted: 2, remaining: 0 });
      expect(counts.needs).toEqual({});   // a waiting person's need is not counted among the registrations
    });

    it('a cancellation offers the place to the OLDEST waiting person (held: still full for others); a newcomer queues behind; the centre says it, nothing else', async () => {
      expect((await ev(A, { action: 'cancel', itemId: e1.id })).body).toMatchObject({ cancelled: true, previous: 'REGISTERED' });
      const d = await rowOf(e1.id, D);
      expect(d.status).toBe('OFFERED');
      const expires = academy.utcDate(d.offerExpiresAt).getTime();
      expect(Math.abs(expires - (Date.now() + academy.OFFER_HOURS * 3600e3))).toBeLessThan(60e3);
      expect((await rowOf(e1.id, E)).status).toBe('WAITLISTED');
      expect((await call('GET', `/api/events/${e1.slug}`)).body.item.remaining).toBe(0);
      const f = await ev(F, { action: 'register', itemId: e1.id, waitlist: true }); expect(f.body).toMatchObject({ waitlisted: true, position: 2 });
      const inbox = (await call('GET', '/api/citizen/notifications', { as: D })).body.notifications.filter((x) => x.kind === 'EVENT_PLACE_OFFERED');
      expect(inbox).toHaveLength(1); expect(Object.keys(inbox[0]).sort()).toEqual(['at', 'id', 'kind', 'link', 'unread']); expect(inbox[0].link).toBe('/compte/evenements');
      expect(JSON.stringify(inbox)).not.toMatch(/Atelier|Médiathèque/);
      const mine = (await call('GET', '/api/citizen/events', { as: D })).body.registrations.find((r) => r.itemId === e1.id);
      expect(mine.status).toBe('OFFERED'); expect(typeof mine.offerExpiresAt).toBe('string');
      expect((await ev(D, { action: 'register', itemId: e1.id })).body.error).toBe('OFFER_PENDING');
    });

    it('accepting confirms the registration (waiting-list provenance kept); the export carries the waiting-list columns', async () => {
      expect((await ev(D, { action: 'accept', itemId: e1.id })).body).toMatchObject({ registered: true });
      const d = await rowOf(e1.id, D);
      expect(d.status).toBe('REGISTERED'); expect(d.offerExpiresAt).toBeNull(); expect(d.waitlistedAt).toBeTruthy();
      expect((await ev(D, { action: 'accept', itemId: e1.id })).body.error).toBe('NO_OFFER');
      const exp = await call('GET', '/api/auth/export-data', { as: D });
      const body = typeof exp.body === 'string' ? JSON.parse(exp.body) : exp.body;
      const row = body.eventRegistrations.find((x) => x.itemId === e1.id);
      expect(row).toHaveProperty('waitlistedAt'); expect(row).toHaveProperty('offerExpiresAt');
    });

    it('an offer past its deadline expires lazily: the need is erased (withdrawal recorded), the next person is offered the place', async () => {
      expect((await ev(B, { action: 'cancel', itemId: e1.id })).statusCode).toBe(200);
      expect((await rowOf(e1.id, E)).status).toBe('OFFERED');
      await db.execute(sql`UPDATE "EventRegistration" SET "offerExpiresAt" = NOW() - interval '1 minute' WHERE "itemId" = ${e1.id} AND "citizenUserId" = ${E.id}`);
      expect((await call('GET', '/api/citizen/events', { as: E })).body.registrations.find((r) => r.itemId === e1.id).status).toBe('EXPIRED');   // shown at once
      const late = await ev(E, { action: 'accept', itemId: e1.id }); expect(late.statusCode).toBe(409); expect(late.body.error).toBe('OFFER_EXPIRED');
      expect(await rowOf(e1.id, E)).toMatchObject({ status: 'EXPIRED', offerExpiresAt: null, accessibilityNeed: null });
      expect(await n(sql`SELECT count(*)::int n FROM "ConsentLog" WHERE subject_id = ${E.id} AND purpose = 'EVENT_ACCESSIBILITY_NEED' AND NOT decision`)).toBe(1);
      expect((await rowOf(e1.id, F)).status).toBe('OFFERED');
      // F declines: nobody else waits, the place is free again and the waiting list closes on the public page
      expect((await ev(F, { action: 'cancel', itemId: e1.id })).body).toMatchObject({ cancelled: true, previous: 'OFFERED' });
      expect((await call('GET', `/api/events/${e1.slug}`)).body.item).toMatchObject({ remaining: 1, waitlistOpen: false });
      // E may queue again (the expired row is reused) and gets the free place directly
      expect((await ev(E, { action: 'register', itemId: e1.id })).body).toMatchObject({ registered: true });
      expect((await rowOf(e1.id, E)).waitlistedAt).toBeNull();
    });

    it('two concurrent cancellations offer exactly the two freed places to the two oldest waiting persons', async () => {
      const e2 = await publish(eventDraft({ title: `Atelier concurrence ${TS}`, capacity: 2 }));
      const [p1, p2, w1, w2, w3, w4] = PEOPLE.slice(6, 12);
      for (const x of [p1, p2]) expect((await ev(x, { action: 'register', itemId: e2.id })).statusCode).toBe(201);
      const joined = await Promise.all([w1, w2, w3, w4].map((x) => ev(x, { action: 'register', itemId: e2.id, waitlist: true })));
      expect(joined.map((r) => r.body.position).sort()).toEqual([1, 2, 3, 4]);
      const order = (await db.execute(sql`SELECT "citizenUserId" AS id FROM "EventRegistration" WHERE "itemId" = ${e2.id} AND status = 'WAITLISTED' ORDER BY "waitlistedAt", id`)).rows.map((r) => r.id);
      await Promise.all([ev(p1, { action: 'cancel', itemId: e2.id }), ev(p2, { action: 'cancel', itemId: e2.id })]);
      const offered = (await db.execute(sql`SELECT "citizenUserId" AS id FROM "EventRegistration" WHERE "itemId" = ${e2.id} AND status = 'OFFERED' ORDER BY id`)).rows.map((r) => r.id);
      expect(offered).toEqual(order.slice(0, 2).sort());
      expect(await n(sql`SELECT count(*)::int n FROM "EventRegistration" WHERE "itemId" = ${e2.id} AND (status = 'REGISTERED' OR status = 'OFFERED')`)).toBe(2);
      // the structure-side / organizer counts never exceed the capacity: registered + offered = capacity
      const c = (await academy.registrationCounts(db, [e2.id])).get(e2.id);
      expect(c).toMatchObject({ registered: 0, offered: 2, waitlisted: 2 });
    });

    it('an offer never outlives the registration close', async () => {
      const e3 = await publish(eventDraft({ title: `Atelier clôture ${TS}`, capacity: 1, registrationClosesAt: iso(5 * 3600e3) }));
      const [x, y] = PEOPLE.slice(12, 14);
      await ev(x, { action: 'register', itemId: e3.id }); await ev(y, { action: 'register', itemId: e3.id, waitlist: true });
      await ev(x, { action: 'cancel', itemId: e3.id });
      const row = await rowOf(e3.id, y);
      expect(row.status).toBe('OFFERED');
      const closes = (await db.execute(sql`SELECT "registrationClosesAt" AS c FROM "AcademyItem" WHERE id = ${e3.id}`)).rows[0].c;
      expect(academy.utcDate(row.offerExpiresAt).getTime()).toBe(academy.utcDate(closes).getTime());
    });

    it('the database refuses an inconsistent waiting-list row (no date, an offer without deadline, a need on an expired row)', async () => {
      const bad = (q) => q.then(() => 'ACCEPTED', (e) => `${e?.message} ${e?.cause?.message || ''}`);
      expect(await bad(db.execute(sql`UPDATE "EventRegistration" SET status = 'WAITLISTED', "waitlistedAt" = NULL WHERE "itemId" = ${e1.id} AND "citizenUserId" = ${D.id}`))).toMatch(/EventRegistration_waitlist_check/);
      expect(await bad(db.execute(sql`UPDATE "EventRegistration" SET status = 'OFFERED', "offerExpiresAt" = NULL WHERE "itemId" = ${e1.id} AND "citizenUserId" = ${D.id}`))).toMatch(/EventRegistration_waitlist_check/);
      expect(await bad(db.execute(sql`INSERT INTO "EventRegistration" (id, "itemId", "citizenUserId", status, "waitlistedAt", "accessibilityNeed", "accessibilityNeedAt", "updatedAt")
        VALUES (${`r12-x-${TS}`}, ${e1.id}, ${G.id}, 'EXPIRED', NOW(), 'QUIET_SPACE', NOW(), NOW())`))).toMatch(/EventRegistration_need_state_check/);
      expect(await bad(db.execute(sql`INSERT INTO "EventRegistration" (id, "itemId", "citizenUserId", status, "updatedAt") VALUES (${`r12-y-${TS}`}, ${e1.id}, ${G.id}, 'MAYBE', NOW())`))).toMatch(/EventRegistration_status_check/);
    });
  });

  describe('ADA console scope, sources, filters, calendar file, attendance', () => {
    it('a structure’s unsubmitted draft never appears in the ADA console and cannot be read or changed there; once submitted it does', async () => {
      const pid = '00000000-0000-4000-8000-' + String(TS).slice(-12).padStart(12, '0');
      await db.execute(sql`INSERT INTO "AcademyItem" (id, kind, status, title, "createdBy", "updatedBy", "updatedAt") VALUES (${pid}, 'EVENT', 'draft', 'Séance sur place synthétique', ${PRO_AUTHOR}, ${PRO_AUTHOR}, NOW())`);
      const list = (await admin('GET', '')).body.items;
      expect(list.map((i) => i.id)).not.toContain(pid);
      expect((await admin('GET', '?status=draft')).body.items.map((i) => i.id)).not.toContain(pid);
      expect((await admin('GET', `?id=${pid}`)).statusCode).toBe(404);
      for (const body of [{ action: 'save', id: pid, draft: { title: 'Réécrit par ADA' } }, { action: 'submit', id: pid }]) expect((await admin('POST', body)).statusCode).toBe(404);
      expect((await db.execute(sql`SELECT title, status FROM "AcademyItem" WHERE id = ${pid}`)).rows[0]).toEqual({ title: 'Séance sur place synthétique', status: 'draft' });
      await db.execute(sql`UPDATE "AcademyItem" SET status = 'review' WHERE id = ${pid}`);
      expect((await admin('GET', '')).body.items.find((i) => i.id === pid)).toMatchObject({ status: 'review', byStructure: true });
    });

    it('academy pages: an unofficial source is refused; with an official one the page shows its sources; the audience filter', async () => {
      const draft = { kind: 'LESSON', title: `Préparer un rendez-vous ${TS}`, summary: 'Les documents à réunir avant un rendez-vous avec un service social.', audience: 'PRO',
        body: 'Avant un rendez-vous, réunissez les courriers reçus, une pièce d’identité et vos derniers justificatifs de ressources. '.repeat(3), sources: [{ ...SOURCE, url: 'https://exemple.org/blog' }] };
      const c = await admin('POST', { action: 'save', draft }); await admin('POST', { action: 'submit', id: c.body.id });
      const refused = await admin('POST', { action: 'approve', id: c.body.id }, { email: ADMIN2 });
      expect(refused.statusCode).toBe(422); expect(refused.body.problems).toEqual(['SOURCE_NOT_OFFICIAL']);
      const pro = await publish({ ...draft, sources: [SOURCE] });
      const all = await publish({ ...draft, title: `Lire un avis d’imposition ${TS}`, audience: 'ALL', sources: [SOURCE] });
      const page = (await call('GET', `/api/events/${pro.slug}`)).body.item;
      expect(page).toMatchObject({ audience: 'PRO', sources: [SOURCE] });
      expect(JSON.stringify(page)).not.toContain(ADMIN);
      const slugs = async (q) => (await call('GET', `/api/events?kind=LESSON${q}`)).body.items.map((i) => i.slug);
      expect(await slugs('&audience=CITIZEN')).toContain(all.slug); expect(await slugs('&audience=CITIZEN')).not.toContain(pro.slug);
      expect(await slugs('&audience=PRO')).toEqual(expect.arrayContaining([pro.slug, all.slug]));
    });

    it('event discovery filters: commune, accessibility feature, start day, places left; the commune list', async () => {
      const commune = `Commune-R12-${TS}`;
      const a = await publish(eventDraft({ title: `Atelier filtre A ${TS}`, venueCommune: commune, accessibilityFeatures: ['LSF_INTERPRETATION'], startsAt: iso(20 * DAY), endsAt: iso(20 * DAY + 3600e3), capacity: 1 }));
      const b = await publish(eventDraft({ title: `Atelier filtre B ${TS}`, venueCommune: commune, accessibilityFeatures: ['QUIET_SPACE'], startsAt: iso(30 * DAY), endsAt: iso(30 * DAY + 3600e3) }));
      const list = async (q) => (await call('GET', `/api/events?kind=EVENT&${q}`)).body;
      expect((await list(`commune=${encodeURIComponent(commune.toUpperCase())}`)).items.map((i) => i.slug).sort()).toEqual([a.slug, b.slug].sort());
      expect((await list(`commune=${encodeURIComponent(commune)}&feature=LSF_INTERPRETATION`)).items.map((i) => i.slug)).toEqual([a.slug]);
      expect((await list(`commune=${encodeURIComponent(commune)}&from=${iso(25 * DAY).slice(0, 10)}`)).items.map((i) => i.slug)).toEqual([b.slug]);
      expect((await list(`commune=${encodeURIComponent(commune)}&feature=TELEPORT`)).items).toHaveLength(2);   // an unknown value is ignored
      await ev(G, { action: 'register', itemId: a.id });
      expect((await list(`commune=${encodeURIComponent(commune)}&available=1`)).items.map((i) => i.slug)).toEqual([b.slug]);
      expect((await list('')).communes).toContain(commune);
    });

    it('the calendar file of a public event: text/calendar, its title and time, nothing about a person', async () => {
      const e = await publish(eventDraft({ title: `Atelier agenda ${TS}` }));
      const r = await call('GET', `/api/events/${e.slug}?format=ics`);
      expect(r.statusCode).toBe(200); expect(r.headers['content-type']).toMatch(/^text\/calendar/);
      expect(r.body).toContain(`SUMMARY:Atelier agenda ${TS}`); expect(r.body).toContain(`/evenements/${e.slug}`);
      expect(r.body).not.toMatch(/@example\.test|ATTENDEE|METHOD:/);
    });

    it('attendance COUNTS of an ADA event: not before the start; bounded; counts only; a structure’s event records its own; journaled correction', async () => {
      const e = await publish(eventDraft({ title: `Atelier présence ${TS}`, capacity: 5 }));
      const [x, y, z] = PEOPLE.slice(13, 16);
      for (const p of [x, y, z]) await ev(p, { action: 'register', itemId: e.id });
      expect((await admin('POST', { action: 'attendance', id: e.id, registeredAttended: 1 })).body.error).toBe('EVENT_NOT_STARTED');
      await db.execute(sql`UPDATE "AcademyItem" SET "startsAt" = NOW() - interval '2 hours', "endsAt" = NOW() - interval '1 hour' WHERE id = ${e.id}`);
      expect((await admin('POST', { action: 'attendance', id: e.id, registeredAttended: 3, noShow: 1 })).body.error).toBe('MORE_THAN_REGISTERED');
      const ok = await admin('POST', { action: 'attendance', id: e.id, registeredAttended: 2, noShow: 1, walkIn: 4 });
      expect(ok.statusCode).toBe(200); expect(ok.body.attendance).toMatchObject({ registeredAttended: 2, noShow: 1, walkIn: 4 });
      expect((await admin('POST', { action: 'attendance', id: e.id, registeredAttended: 3, noShow: 0, walkIn: 4 })).statusCode).toBe(200);
      const logs = (await db.execute(sql`SELECT details FROM "AuditLog" WHERE entity_id = ${e.id} AND action = 'ACADEMY_ATTENDANCE_RECORDED' ORDER BY timestamp`)).rows.map((r) => r.details.correction);
      expect(logs).toEqual([false, true]);
      expect((await admin('GET', `?id=${e.id}`)).body.recordedAttendance).toMatchObject({ registeredAttended: 3, noShow: 0, walkIn: 4 });
      await db.execute(sql`UPDATE "AcademyItem" SET "createdBy" = ${PRO_AUTHOR} WHERE id = ${e.id}`);
      expect((await admin('POST', { action: 'attendance', id: e.id, registeredAttended: 1 })).body.error).toBe('STRUCTURE_RECORDS_ATTENDANCE');
    });
  });

  describe('B17 — events indicators (exact synthetic counts, suppression)', () => {
    // an isolated window far in the future, where only these events start
    const base = 500 * DAY;
    const period = { from: iso(base - DAY).slice(0, 10), to: iso(base + 40 * DAY).slice(0, 10) };
    let ids;
    beforeAll(async () => {
      const mk = (i, over) => publish(eventDraft({ title: `Atelier indicateurs ${i} ${TS}`, startsAt: iso(base + i * DAY), endsAt: iso(base + i * DAY + 3600e3), ...over }));
      const k1 = await mk(1, { capacity: 10 }); const k2 = await mk(2, { capacity: 8 }); const k3 = await mk(3, { capacity: 6 });
      ids = [k1.id, k2.id, k3.id];
      // k1: 9 registered, 5 with FALC (shown), k2: 6 registered, 4 with LSF (masked); k3 cancelled after 1 registration with LSF (not counted)
      for (const [i, p] of PEOPLE.slice(0, 9).entries()) expect((await ev(p, { action: 'register', itemId: k1.id, ...(i < 5 ? { accessibilityNeed: 'FALC_MATERIALS', accessibilityNeedConsent: true } : {}) })).statusCode).toBe(201);
      for (const [i, p] of PEOPLE.slice(9, 15).entries()) expect((await ev(p, { action: 'register', itemId: k2.id, ...(i < 4 ? { accessibilityNeed: 'LSF_INTERPRETATION', accessibilityNeedConsent: true } : {}) })).statusCode).toBe(201);
      expect((await ev(PEOPLE[15], { action: 'register', itemId: k3.id, accessibilityNeed: 'LSF_INTERPRETATION', accessibilityNeedConsent: true })).statusCode).toBe(201);
      expect((await admin('POST', { action: 'cancel', id: k3.id, note: 'Annulé pour le test des indicateurs.' })).statusCode).toBe(200);
      // k1's attendance recorded by ADA (counts only): 6 came, 3 did not, 2 without registering
      await db.execute(sql`UPDATE "AcademyItem" SET attendance = ${JSON.stringify({ registeredAttended: 6, noShow: 3, walkIn: 2, recordedAt: new Date().toISOString() })}::jsonb WHERE id = ${k1.id}`);
    }, 60000);

    it('the service computes every figure exactly; needs below 5 are masked; rates only from 5 / 5', async () => {
      const r = await indicators.eventIndicators({ db, period, now: new Date(Date.now() + base + 10 * DAY), envVars: {} });
      expect(r.available).toBe(true); expect(r.waitlistMeasured).toBe(true);
      const v = r.values;
      expect([v.eventsHeld, v.eventsUpcoming, v.eventsCancelled]).toEqual([2, 0, 1]);
      expect(v.placesOffered).toBe(18);
      expect(v.registrations).toBe(15);
      expect(v.fillRate).toEqual({ numerator: 15, denominator: 18, value: 83.3 });
      expect(v.accessibilityNeeds.byCode).toMatchObject({ FALC_MATERIALS: 5, LSF_INTERPRETATION: null, QUIET_SPACE: 0 });
      expect(v.accessibilityNeeds.publishedTotal).toBe(5);
      expect([v.attendanceRecorded, v.attendanceNotRecorded, v.registeredAttended, v.noShow, v.walkIn]).toEqual([1, 1, 6, 3, 2]);
      expect(v.attendanceRate).toEqual({ numerator: 6, denominator: 9, value: 66.7 });
      expect([v.waitlistJoined, v.waitlistWaiting]).toEqual([0, 0]);
      expect(Object.keys(r.definitions)).toEqual(Object.values(indicators.EVENT_METRICS));
      expect(JSON.stringify(r)).not.toMatch(new RegExp(`${PEOPLE[0].id}|example\\.test`));
    });

    it('the administrators’ HTTP view (editorial console) serves the same figures and no person; a bad period is refused', async () => {
      const r = await admin('GET', `?view=indicators&from=${period.from}&to=${period.to}`);
      expect(r.statusCode).toBe(200);
      expect(r.body.values.registrations).toBe(15);
      expect(r.body.values.accessibilityNeeds.byCode.LSF_INTERPRETATION).toBeNull();
      const raw = JSON.stringify(r.body);
      for (const p of PEOPLE) { expect(raw).not.toContain(p.id); expect(raw).not.toContain(p.email); }
      expect((await admin('GET', '?view=indicators&from=2026-05-01&to=2026-01-01')).statusCode).toBe(400);
      expect((await call('GET', `/api/admin/events?view=indicators`)).statusCode).toBe(401);
      expect(ids).toHaveLength(3);
    });
  });
});
