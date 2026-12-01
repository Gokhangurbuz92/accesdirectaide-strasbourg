/**
 * R12 — the waiting list of a structure's collective action on REAL PostgreSQL (all migrations, 0068 included), through the real handler pro/collective
 * and the X04 citizen service: two synthetic structures A and B, an administrator, a responsible member and a plain member of A, an administrator of B,
 * five adult citizens; one published session with ONE place.
 *   - the organiser's view (GET ?view=waitlist): the entries IN ORDER, without any person (no id, no account, no e-mail, no need), with the offer
 *     deadline and a lapsed offer shown as such; the counts (offered held, waiting);
 *   - the person's own rank (« Mes événements »), which moves when the list moves;
 *   - « offer the freed places now » (POST settle_waitlist): a lapsed offer expires and the place goes to the NEXT person in order (nobody chosen by hand),
 *     journaled COLLECTIVE_WAITLIST_SETTLED; a plain member may read but not settle; structure B gets 404 and changes nothing.
 * Skipped without DATABASE_URL.
 */
import { vi, afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';

vi.mock('../../api/_utils/pro-rdv-rate-limit.js', () => ({ enforceProRdvRateLimit: vi.fn().mockResolvedValue({ allowed: true }) }));
vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1'), getRateLimitStatus: vi.fn().mockReturnValue(429) }));

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now().toString(36);
const S = { A: `r12wl-A-${TS}`, B: `r12wl-B-${TS}` };
const P = { admin: { id: `r12wl-adm-${TS}`, st: S.A, role: 'STRUCTURE_ADMIN' }, resp: { id: `r12wl-resp-${TS}`, st: S.A, role: 'PRO' }, plain: { id: `r12wl-pl-${TS}`, st: S.A, role: 'PRO' },
  b: { id: `r12wl-b-${TS}`, st: S.B, role: 'STRUCTURE_ADMIN' } };
const CITS = Array.from({ length: 5 }, (_, i) => ({ id: `r12wl-c${i}-${TS}`, email: `r12wl-c${i}-${TS}@example.test` }));
const mk = () => ({ statusCode: 200, body: null, headers: {}, status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; }, send(d) { this.body = d; return this; }, setHeader(k, v) { this.headers[k] = v; }, end() { return this; } });
const future = (days, h = 10) => { const d = new Date(Date.now() + days * 864e5); d.setUTCHours(h, 0, 0, 0); return d.toISOString(); };

describe.skipIf(!hasDatabase)('R12 — collective action waiting list (real DB, two structures)', () => {
  let db; let auth; let H; let academy; let reg; let itemId;
  const tok = (p) => auth.signProToken({ id: p.id, email: `${p.id}@example.test`, structureId: p.st, role: p.role });
  const call = async (p, { method = 'GET', query = {}, body } = {}) => { const r = mk(); await H({ method, url: '/api/pro/collective', query, body, headers: { host: 'localhost', authorization: `Bearer ${tok(p)}` } }, r); return r; };
  const view = (p) => call(p, { query: { view: 'waitlist', id: itemId } });
  const settle = (p) => call(p, { method: 'POST', body: { action: 'settle_waitlist', id: itemId } });
  const one = async (q) => (await db.execute(q)).rows[0];
  const stateOf = async (c) => (await one(sql`SELECT status FROM "EventRegistration" WHERE "itemId" = ${itemId} AND "citizenUserId" = ${c.id}`))?.status;
  const rankOf = async (c) => (await reg.mine(c.id)).registrations.find((r) => r.itemId === itemId)?.position;

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    auth = await import('../../api/_utils/auth.js');
    academy = await import('../../api/_services/academy-events.js');
    H = (await import('../../api/_handlers/pro/collective.js')).default;
    reg = academy.eventRegistrations({ db, isAdult: async () => true });
    for (const id of [S.A, S.B]) {
      await db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, verification_status, "updatedAt", "createdAt")
        VALUES (${id}, ${'Centre ' + id}, ${id}, 'association', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['tout_public'], ARRAY['social'], 'actif', 'VERIFIED', NOW(), NOW())`);
    }
    for (const p of Object.values(P)) await db.execute(sql`INSERT INTO "ProUser" (id, email, password_hash, role, status, "structureId", "notificationEmailEnabled", "updatedAt") VALUES (${p.id}, ${p.id + '@example.test'}, 'x', ${p.role}, 'active', ${p.st}, false, NOW())`);
    for (const c of CITS) await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES (${c.id}, ${c.email}, 'x', NOW(), NOW())`);
    const created = await call(P.resp, { method: 'POST', body: { action: 'create', programmeCode: 'BUDGET', registrationMode: 'ONLINE', title: 'Atelier budget du foyer',
      summary: 'Un atelier collectif pour préparer son budget mensuel.', body: 'Programme : repérer les dépenses, préparer un budget, connaître les aides possibles.',
      startsAt: future(10), endsAt: future(10, 12), venueName: 'Salle du centre social', venueAddress: '1 rue de la Paix', venueCommune: 'Strasbourg', capacity: 1,
      accessibilityFeatures: ['STEP_FREE_ACCESS'] } });
    expect(created.statusCode, JSON.stringify(created.body)).toBe(201);
    itemId = created.body.id;
    expect((await call(P.resp, { method: 'POST', body: { action: 'submit', id: itemId } })).statusCode).toBe(200);
    expect((await academy.academyEditorial({ db }).approve('admin-qa@example.test', itemId)).status).toBe('published');
  }, 60000);

  afterAll(async () => {
    if (!db) return;
    await db.execute(sql`DELETE FROM "AcademyItem" WHERE "createdBy" IN (${'pro:' + P.admin.id}, ${'pro:' + P.resp.id}, ${'pro:' + P.plain.id}, ${'pro:' + P.b.id})`);
    await db.execute(sql`DELETE FROM "ConsentLog" WHERE subject_id IN (${sql.join(CITS.map((c) => sql`${c.id}`), sql`, `)})`).catch(() => {});
    await db.execute(sql`DELETE FROM "CitizenUser" WHERE id IN (${sql.join(CITS.map((c) => sql`${c.id}`), sql`, `)})`);
    for (const st of [S.A, S.B]) await db.execute(sql`DELETE FROM "ProUser" WHERE "structureId" = ${st}`);
    await db.execute(sql`DELETE FROM "Structure" WHERE id IN (${S.A}, ${S.B})`);
  });

  it('a full session: three people wait IN ORDER; the organiser sees ranks and times only; each person sees her own rank', async () => {
    expect((await reg.register(CITS[0].id, { itemId })).registered).toBe(true);
    for (const [i, c] of CITS.slice(1, 4).entries()) {
      const out = await reg.register(c.id, { itemId, waitlist: true, ...(i === 0 ? { accessibilityNeed: 'FALC_MATERIALS', accessibilityNeedConsent: true } : {}) });
      expect(out, JSON.stringify(out)).toMatchObject({ waitlisted: true, position: i + 1 });
    }
    const v = await view(P.plain);
    expect(v.statusCode, JSON.stringify(v.body)).toBe(200);
    expect(v.body.entries.map((e) => [e.rank, e.state])).toEqual([[1, 'WAITING'], [2, 'WAITING'], [3, 'WAITING']]);
    expect(v.body.entries.every((e, i, all) => i === 0 || e.joinedAt >= all[i - 1].joinedAt)).toBe(true);
    expect(v.body.counts).toMatchObject({ capacity: 1, registered: 1, offered: 0, waitlisted: 3, remaining: 0 });
    expect(v.body.canEdit).toBe(false);
    const text = JSON.stringify(v.body);
    for (const c of CITS) { expect(text).not.toContain(c.id); expect(text).not.toContain(c.email); }
    expect(text).not.toMatch(/FALC_MATERIALS|citizen|email/i);
    expect(Object.keys(v.body.entries[0]).sort()).toEqual(['joinedAt', 'offerExpiresAt', 'rank', 'state']);
    expect([await rankOf(CITS[1]), await rankOf(CITS[2]), await rankOf(CITS[3])]).toEqual([1, 2, 3]);
  });

  it('a cancellation offers the place to the first person; the organiser sees the deadline; the others move up', async () => {
    await reg.cancel(CITS[0].id, itemId);
    expect(await stateOf(CITS[1])).toBe('OFFERED');
    const v = await view(P.admin);
    expect(v.body.entries.map((e) => e.state)).toEqual(['OFFERED', 'WAITING', 'WAITING']);
    const deadline = Date.parse(v.body.entries[0].offerExpiresAt);
    expect(deadline).toBeGreaterThan(Date.now()); expect(deadline).toBeLessThanOrEqual(Date.now() + 24 * 3600e3 + 5000);
    expect(v.body.counts).toMatchObject({ offered: 1, waitlisted: 2, remaining: 0 });
    expect([await rankOf(CITS[2]), await rankOf(CITS[3])]).toEqual([1, 2]);
  });

  it('a lapsed offer is shown as lapsed; settling now expires it and offers the place to the NEXT person; journaled; a plain member and structure B cannot', async () => {
    await db.execute(sql`UPDATE "EventRegistration" SET "offerExpiresAt" = NOW() - interval '1 minute' WHERE "itemId" = ${itemId} AND status = 'OFFERED'`);
    expect((await view(P.admin)).body.entries.map((e) => e.state)).toEqual(['LAPSED', 'WAITING', 'WAITING']);
    expect((await settle(P.plain)).body.code).toBe('NOT_RESPONSIBLE');
    expect((await settle(P.b)).statusCode).toBe(404);
    expect((await view(P.b)).statusCode).toBe(404);
    expect(await stateOf(CITS[1])).toBe('OFFERED');   // nothing changed by the refusals
    const s = await settle(P.resp);
    expect(s.statusCode, JSON.stringify(s.body)).toBe(200);
    expect(s.body).toMatchObject({ id: itemId, expired: 1, offered: 1 });
    expect([await stateOf(CITS[1]), await stateOf(CITS[2]), await stateOf(CITS[3])]).toEqual(['EXPIRED', 'OFFERED', 'WAITLISTED']);
    // the expired offer lost its need (and its withdrawal is recorded) — as the lazy expiry does
    expect((await one(sql`SELECT "accessibilityNeed" n FROM "EventRegistration" WHERE "itemId" = ${itemId} AND "citizenUserId" = ${CITS[1].id}`)).n).toBeNull();
    expect((await view(P.admin)).body.entries.map((e) => e.state)).toEqual(['OFFERED', 'WAITING']);
    expect(await rankOf(CITS[3])).toBe(1);
    expect(Number((await one(sql`SELECT count(*)::int n FROM "AuditLog" WHERE action = 'COLLECTIVE_WAITLIST_SETTLED' AND details ->> 'itemId' = ${itemId}`)).n)).toBe(1);
    // settling again changes nothing (the offer is live, no free place)
    expect((await settle(P.admin)).body).toMatchObject({ expired: 0, offered: 0 });
  });

  it('the person accepts the offered place; the list keeps the remaining person; a cancelled session cannot be settled', async () => {
    expect((await reg.accept(CITS[2].id, itemId)).registered).toBe(true);
    const v = await view(P.admin);
    expect(v.body.entries.map((e) => [e.rank, e.state])).toEqual([[1, 'WAITING']]);
    expect(v.body.counts).toMatchObject({ registered: 1, offered: 0, waitlisted: 1 });
    expect((await call(P.resp, { method: 'POST', body: { action: 'cancel', id: itemId, note: 'Salle indisponible ce jour-là.' } })).statusCode).toBe(200);
    expect((await settle(P.resp)).body.code).toBe('NOT_PUBLISHED');
  });
});
