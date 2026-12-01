/**
 * R11-X M03 on REAL PostgreSQL (migrations through 0067), through the real handler pro/collective and the X04 services (editorial approval by an
 * administrator, citizen registration): two synthetic structures A and B, an administrator, a responsible member and a plain member of A, a member of B,
 * twelve adult citizens.
 *   - create (draft, organizer forced to the structure) → submit (review) → approval by the ADA administrator (X04 editorial) → published;
 *   - capacity race: 10 parallel registrations for the last 3 places → exactly 3 succeed, never more than the capacity;
 *   - the structure sees COUNTS only (no person, no e-mail anywhere in its answers), attendance as counts, report with denominators, masked CSV;
 *   - cross-tenant: structure B reads / edits / cancels / records attendance / reports → 404 or nothing of A, nothing written;
 *   - a plain member reads but cannot modify; an on-site-only session is never submitted.
 * Skipped without DATABASE_URL.
 */
import { vi, afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';

vi.mock('../../api/_utils/pro-rdv-rate-limit.js', () => ({ enforceProRdvRateLimit: vi.fn().mockResolvedValue({ allowed: true }) }));
vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1'), getRateLimitStatus: vi.fn().mockReturnValue(429) }));

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now().toString(36);
const S = { A: `r11xc-A-${TS}`, B: `r11xc-B-${TS}` };
const P = { admin: { id: `r11xc-adm-${TS}`, st: S.A, role: 'STRUCTURE_ADMIN' }, resp: { id: `r11xc-resp-${TS}`, st: S.A, role: 'PRO' }, plain: { id: `r11xc-pl-${TS}`, st: S.A, role: 'PRO' },
  b: { id: `r11xc-b-${TS}`, st: S.B, role: 'STRUCTURE_ADMIN' } };
const CITS = Array.from({ length: 12 }, (_, i) => ({ id: `r11xc-c${i}-${TS}`, email: `r11xc-c${i}-${TS}@example.test` }));
const mk = () => ({ statusCode: 200, body: null, headers: {}, status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; }, send(d) { this.body = d; return this; }, setHeader(k, v) { this.headers[k] = v; }, end() { return this; } });
const future = (days, h = 10) => { const d = new Date(Date.now() + days * 864e5); d.setUTCHours(h, 0, 0, 0); return d.toISOString(); };
const draft = (o = {}) => ({ programmeCode: 'BUDGET', registrationMode: 'ONLINE', title: 'Atelier budget du foyer', summary: 'Un atelier collectif pour préparer son budget mensuel.',
  body: 'Programme : repérer les dépenses, préparer un budget, connaître les aides possibles.', startsAt: future(10), endsAt: future(10, 12), venueName: 'Salle du centre social',
  venueAddress: '1 rue de la Paix', venueCommune: 'Strasbourg', capacity: 5, accessibilityFeatures: ['STEP_FREE_ACCESS', 'FALC_MATERIALS'], ...o });

describe.skipIf(!hasDatabase)('R11-X M03 — collective actions (real DB, two structures)', () => {
  let db; let auth; let H; let academy;
  const tok = (p) => auth.signProToken({ id: p.id, email: `${p.id}@example.test`, structureId: p.st, role: p.role });
  const call = async (p, { method = 'GET', query = {}, body } = {}) => { const r = mk(); await H({ method, url: '/api/pro/collective', query, body, headers: { host: 'localhost', authorization: `Bearer ${tok(p)}` } }, r); return r; };
  const act = (p, body) => call(p, { method: 'POST', body });
  const one = async (q) => (await db.execute(q)).rows[0];
  let itemId;

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    auth = await import('../../api/_utils/auth.js');
    academy = await import('../../api/_services/academy-events.js');
    H = (await import('../../api/_handlers/pro/collective.js')).default;
    for (const id of [S.A, S.B]) {
      await db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, verification_status, "updatedAt", "createdAt")
        VALUES (${id}, ${'Centre ' + id}, ${id}, 'association', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['tout_public'], ARRAY['social'], 'actif', 'VERIFIED', NOW(), NOW())`);
    }
    for (const p of Object.values(P)) await db.execute(sql`INSERT INTO "ProUser" (id, email, password_hash, role, status, "structureId", "notificationEmailEnabled", "updatedAt") VALUES (${p.id}, ${p.id + '@example.test'}, 'x', ${p.role}, 'active', ${p.st}, false, NOW())`);
    for (const c of CITS) await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES (${c.id}, ${c.email}, 'x', NOW(), NOW())`);
  }, 60000);

  afterAll(async () => {
    if (!db) return;
    await db.execute(sql`DELETE FROM "AcademyItem" WHERE "createdBy" IN (${'pro:' + P.admin.id}, ${'pro:' + P.resp.id}, ${'pro:' + P.plain.id}, ${'pro:' + P.b.id})`);
    await db.execute(sql`DELETE FROM "ConsentLog" WHERE subject_id IN (${sql.join(CITS.map((c) => sql`${c.id}`), sql`, `)})`).catch(() => {});
    await db.execute(sql`DELETE FROM "CitizenUser" WHERE id IN (${sql.join(CITS.map((c) => sql`${c.id}`), sql`, `)})`);
    for (const st of [S.A, S.B]) await db.execute(sql`DELETE FROM "ProUser" WHERE "structureId" = ${st}`);
    await db.execute(sql`DELETE FROM "Structure" WHERE id IN (${S.A}, ${S.B})`);
  });

  it('create → submit → ADA approval → published; the organizer is the structure; a plain member reads but cannot modify', async () => {
    const created = await act(P.resp, { action: 'create', ...draft(), organizerName: 'Usurpation' });
    expect(created.statusCode, JSON.stringify(created.body)).toBe(201);
    itemId = created.body.id;
    expect(created.body.problems).toEqual([]);
    const row = await one(sql`SELECT status, "organizerName", "createdBy" FROM "AcademyItem" WHERE id = ${itemId}`);
    expect(row).toMatchObject({ status: 'draft', organizerName: `Centre ${S.A}`, createdBy: `pro:${P.resp.id}` });
    const meta = await one(sql`SELECT settings_json -> 'collectiveActions' -> ${itemId}::text AS m FROM "Structure" WHERE id = ${S.A}`);
    expect(meta.m).toMatchObject({ programmeCode: 'BUDGET', registrationMode: 'ONLINE', responsibleProUserIds: [P.resp.id] });
    // a plain member reads, cannot change
    const read = await call(P.plain, { query: { view: 'get', id: itemId } });
    expect(read.statusCode).toBe(200); expect(read.body.activity.canEdit).toBe(false);
    expect((await act(P.plain, { action: 'update', id: itemId, title: 'Changé par un membre' })).statusCode).toBe(403);
    expect((await act(P.plain, { action: 'submit', id: itemId })).statusCode).toBe(403);
    // a responsible member outside the structure is refused
    expect((await act(P.resp, { action: 'update', id: itemId, responsibleProUserIds: [P.b.id] })).body.code).toBe('RESPONSIBLE_NOT_MEMBER');
    const sub = await act(P.resp, { action: 'submit', id: itemId });
    expect(sub.statusCode, JSON.stringify(sub.body)).toBe(200);
    expect((await one(sql`SELECT status FROM "AcademyItem" WHERE id = ${itemId}`)).status).toBe('review');
    // the ADA administrator approves (X04 editorial — admin/events is MFA-gated; the same service)
    const out = await academy.academyEditorial({ db }).approve('admin-qa@example.test', itemId);
    expect(out.status).toBe('published');
    // a published session is not edited by the structure
    expect((await act(P.resp, { action: 'update', id: itemId, title: 'Trop tard' })).statusCode).toBe(409);
  });

  it('capacity race: 10 parallel registrations for 5 places → exactly 5, never more', async () => {
    const reg = academy.eventRegistrations({ db, isAdult: async () => true });
    const outs = await Promise.all(CITS.slice(0, 10).map((c, i) => reg.register(c.id, { itemId, ...(i < 2 ? { accessibilityNeed: 'FALC_MATERIALS', accessibilityNeedConsent: true } : {}) })));
    expect(outs.filter((o) => o.ok).length).toBe(5);
    expect(outs.filter((o) => !o.ok).every((o) => o.code === 'EVENT_FULL')).toBe(true);
    expect(Number((await one(sql`SELECT count(*)::int n FROM "EventRegistration" WHERE "itemId" = ${itemId} AND status = 'REGISTERED'`)).n)).toBe(5);
    // a cancellation frees one place, and the next two compete for it
    const winner = CITS.slice(0, 10).find((c, i) => outs[i].ok);
    await reg.cancel(winner.id, itemId);
    const two = await Promise.all([reg.register(CITS[10].id, { itemId }), reg.register(CITS[11].id, { itemId })]);
    expect(two.filter((o) => o.ok).length).toBe(1);
    expect(Number((await one(sql`SELECT count(*)::int n FROM "EventRegistration" WHERE "itemId" = ${itemId} AND status = 'REGISTERED'`)).n)).toBe(5);
  });

  it('the structure sees counts only: no person, no e-mail, staff as labels', async () => {
    const list = await call(P.admin, { query: { view: 'list' } });
    expect(list.statusCode).toBe(200);
    const a = list.body.activities.find((x) => x.id === itemId);
    expect(a.counts).toMatchObject({ capacity: 5, registered: 5, remaining: 0 });
    expect(Object.values(a.counts.needs).reduce((s, n) => s + n, 0)).toBeLessThanOrEqual(2);
    const text = JSON.stringify(list.body);
    for (const c of CITS) { expect(text).not.toContain(c.id); expect(text).not.toContain(c.email); }
    expect(text).not.toContain('@example.test');
    expect(list.body.waitlist).toEqual({ available: true });   // R12: the X04 waiting list exists with migration 0068
  });

  it('attendance: counts only, not before the start, bounded by registrations; correction journaled', async () => {
    expect((await act(P.resp, { action: 'attendance', id: itemId, registeredAttended: 4, noShow: 1, walkIn: 2 })).body.code).toBe('SESSION_NOT_STARTED');
    // the session took place (synthetic: move it to the past, as the clock would)
    await db.execute(sql`UPDATE "AcademyItem" SET "startsAt" = NOW() - interval '3 hours', "endsAt" = NOW() - interval '1 hour' WHERE id = ${itemId}`);
    expect((await act(P.resp, { action: 'attendance', id: itemId, participants: ['Camille'] })).body.code).toBe('COUNTS_ONLY');
    expect((await act(P.resp, { action: 'attendance', id: itemId, registeredAttended: 5, noShow: 2 })).body.code).toBe('MORE_THAN_REGISTERED');
    const okRec = await act(P.resp, { action: 'attendance', id: itemId, registeredAttended: 4, noShow: 1, walkIn: 2 });
    expect(okRec.statusCode, JSON.stringify(okRec.body)).toBe(200);
    const corr = await act(P.admin, { action: 'attendance', id: itemId, registeredAttended: 3, noShow: 2, walkIn: 2 });
    expect(corr.statusCode).toBe(200);
    const audits = await one(sql`SELECT count(*)::int n FROM "AuditLog" WHERE action = 'COLLECTIVE_ATTENDANCE_RECORDED' AND details ->> 'itemId' = ${itemId}`);
    expect(Number(audits.n)).toBe(2);
  });

  it('report: denominators, unknown attendance kept apart, masked CSV', async () => {
    // a second, on-site-only session in the past with no attendance recorded, and a never-submitted on-site session is not « published »
    const onsite = await act(P.admin, { action: 'create', ...draft({ registrationMode: 'ON_SITE_ONLY', programmeCode: 'DIGITAL_INCLUSION', startsAt: new Date(Date.now() - 2 * 864e5).toISOString(), endsAt: new Date(Date.now() - 2 * 864e5 + 7200e3).toISOString() }) });
    expect(onsite.statusCode, JSON.stringify(onsite.body)).toBe(201);
    expect((await act(P.admin, { action: 'submit', id: onsite.body.id })).body.code).toBe('ON_SITE_ONLY_NOT_PUBLISHED');
    const rep = await call(P.admin, { query: { view: 'report' } });
    expect(rep.statusCode, JSON.stringify(rep.body)).toBe(200);
    const r = rep.body.report;
    expect(r.sessions).toMatchObject({ planned: 2, held: 2, onSiteOnly: 1, cancelled: 0 });
    expect(r.registrations.fillRate).toMatchObject({ numerator: 5, denominator: 5, value: 100 });
    expect(r.attendance).toMatchObject({ sessionsRecorded: 1, sessionsNotRecorded: 1, registeredAttended: 3, noShow: 2, walkIn: 2 });
    expect(r.attendance.attendanceRate).toMatchObject({ numerator: 3, denominator: 5, value: 60 });
    const csv = await call(P.admin, { query: { view: 'report', format: 'csv' } });
    expect(csv.statusCode).toBe(200);
    expect(csv.body).toContain('"presents_inscrits";"<5"');
    expect(csv.body).toContain('"taux_presence";"masque"');
    expect(csv.body).not.toContain('@');
  });

  it('cross-tenant: structure B gets 404 on every item and an empty report; nothing of A is written', async () => {
    const before = await one(sql`SELECT "updatedAt", title, status FROM "AcademyItem" WHERE id = ${itemId}`);
    expect((await call(P.b, { query: { view: 'get', id: itemId } })).statusCode).toBe(404);
    for (const body of [{ action: 'update', id: itemId, title: 'Volé' }, { action: 'submit', id: itemId }, { action: 'delete', id: itemId },
      { action: 'cancel', id: itemId, note: 'Annulation par une autre structure' }, { action: 'attendance', id: itemId, walkIn: 1 }]) {
      const r = await act(P.b, body);
      expect(r.statusCode, body.action).toBe(404);
    }
    const listB = await call(P.b, { query: { view: 'list' } });
    expect(listB.body.activities).toEqual([]);
    const repB = await call(P.b, { query: { view: 'report' } });
    expect(repB.body.report.sessions.planned).toBe(0);
    expect(await one(sql`SELECT "updatedAt", title, status FROM "AcademyItem" WHERE id = ${itemId}`)).toEqual(before);
    // an ADA editorial event (not in A's map) is not A's either
    const ada = await academy.academyEditorial({ db }).save('admin-qa@example.test', { kind: 'EVENT', title: 'Événement ADA' });
    expect((await call(P.admin, { query: { view: 'get', id: ada.id } })).statusCode).toBe(404);
    await db.execute(sql`DELETE FROM "AcademyItem" WHERE id = ${ada.id}`);
  });

  it('AUD-112: the ADA approval publishes only the version that was reviewed (an edit + resubmission in between is refused)', async () => {
    const wf = academy.academyEditorial({ db });
    const d = await act(P.resp, { action: 'create', ...draft({ title: 'Atelier logement AUD' }) });
    expect(d.statusCode, JSON.stringify(d.body)).toBe(201);
    expect((await act(P.resp, { action: 'submit', id: d.body.id })).statusCode).toBe(200);
    const reviewed = await wf.get(d.body.id);
    expect(reviewed.status).toBe('review');
    // the structure swaps the content while the administrator has the reviewed version open
    expect((await act(P.resp, { action: 'update', id: d.body.id, title: 'Contenu remplacé AUD' })).statusCode).toBe(200);
    expect((await act(P.resp, { action: 'submit', id: d.body.id })).statusCode).toBe(200);
    await expect(wf.approve('admin-qa@example.test', d.body.id, reviewed.updatedAt)).rejects.toMatchObject({ code: 'CHANGED_SINCE_REVIEW', status: 409 });
    expect((await one(sql`SELECT status, title FROM "AcademyItem" WHERE id = ${d.body.id}`))).toMatchObject({ status: 'review', title: 'Contenu remplacé AUD' });
    const fresh = await wf.get(d.body.id);
    expect((await wf.approve('admin-qa@example.test', d.body.id, fresh.updatedAt)).status).toBe('published');
    // a published item is never rewritten by a late save (the state is part of the UPDATE)
    await expect(wf.save('admin-qa@example.test', { title: 'Réécrit après publication' }, d.body.id)).rejects.toMatchObject({ code: 'PUBLISHED_ITEM_NOT_EDITABLE' });
    expect((await act(P.resp, { action: 'cancel', id: d.body.id, note: 'Séance de test annulée (audit).' })).statusCode).toBe(200);
  });

  it('cancel a published session (registered persons told by X04); delete only an unpublished draft', async () => {
    const d = await act(P.resp, { action: 'create', ...draft({ title: 'Atelier emploi' , programmeCode: 'EMPLOYMENT' }) });
    expect((await act(P.resp, { action: 'delete', id: d.body.id })).statusCode).toBe(200);
    expect(await one(sql`SELECT id FROM "AcademyItem" WHERE id = ${d.body.id}`)).toBeUndefined();
    expect((await one(sql`SELECT settings_json -> 'collectiveActions' -> ${d.body.id}::text AS m FROM "Structure" WHERE id = ${S.A}`)).m).toBeNull();
    expect((await act(P.resp, { action: 'delete', id: itemId })).body.code).toBe('PUBLISHED_CANCEL_INSTEAD');
    const c = await act(P.resp, { action: 'cancel', id: itemId, note: 'Animatrice absente, séance reportée.' });
    expect(c.statusCode, JSON.stringify(c.body)).toBe(200);
    expect((await one(sql`SELECT status FROM "AcademyItem" WHERE id = ${itemId}`)).status).toBe('cancelled');
  });
});
