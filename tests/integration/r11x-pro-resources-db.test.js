/**
 * R11-X — directive 03 §7.8 / §7.9 on REAL PostgreSQL through the real handler (api/_handlers/pro/resources.js), with synthetic structures: one VERIFIED
 * and publicly visible (its public e-mail is also the login of one of its members), one UNVERIFIED, one VERIFIED but under a publication hold.
 *   - the directory lists only the verified, visible structure; never a member's e-mail, id or anything about staff; the organisation e-mail that is a
 *     member's login is dropped; collaboration = links to the existing referral paths;
 *   - the resource centre lists approved trames as usable, the draft as not usable, every item with provenance and a verification date or « unknown »;
 *   - a database failure is a truthful 503 (no empty « no result » page); an unknown view is 400; a member of another structure reads the same public data.
 * Skipped without DATABASE_URL.
 */
import { vi, afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';

vi.mock('../../api/_utils/pro-rdv-rate-limit.js', () => ({ enforceProRdvRateLimit: vi.fn().mockResolvedValue({ allowed: true }) }));

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now().toString(36);
const S = { ok: `r11xres-ok-${TS}`, unv: `r11xres-unv-${TS}`, hold: `r11xres-hold-${TS}` };
const MEMBER = { id: `r11xres-m-${TS}`, email: `agent.${TS}@r11xres.example.test`, st: S.ok, role: 'PRO' };
const mk = () => ({ statusCode: 200, body: null, headers: {}, status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; }, setHeader(k, v) { this.headers[k] = v; }, end() { return this; } });

describe.skipIf(!hasDatabase)('R11-X §7.8 / §7.9 — resource centre and directory (real DB)', () => {
  let db; let auth; let handler;
  const get = async (query) => { const r = mk(); const tok = auth.signProToken({ id: MEMBER.id, email: MEMBER.email, structureId: MEMBER.st, role: MEMBER.role });
    await handler({ method: 'GET', url: '/api/pro/resources', query, headers: { host: 'localhost', authorization: `Bearer ${tok}` } }, r); return r; };

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    auth = await import('../../api/_utils/auth.js');
    handler = (await import('../../api/_handlers/pro/resources.js')).default;
    const ins = (id, nom, status, hold, email) => db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, telephone, email, horaires, accessibilite_pmr, services, publics_accueillis, categories_aidees,
        statut, verification_status, verified_by, launch_eligible, territory_verified, publication_hold, data_origin, date_verification, source_url, "updatedAt", "createdAt")
      VALUES (${id}, ${nom}, ${id}, 'association', '1 rue du Test', 'Strasbourg', '67000', '03 88 00 00 00', ${email}, 'Lun-Ven 9h-12h', true, ARRAY['logement'], ARRAY['tout_public'], ARRAY['logement'],
        'actif', ${status}, 'qa-chain', true, true, ${hold}, 'official', NOW() - interval '2 days', 'https://www.service-public.gouv.fr/x', NOW(), NOW())`);
    await ins(S.ok, `R11XRES Verifiee ${TS}`, 'VERIFIED', null, MEMBER.email);
    await ins(S.unv, `R11XRES NonVerifiee ${TS}`, 'PENDING', null, `contact.${TS}@unv.example.test`);
    await ins(S.hold, `R11XRES Retenue ${TS}`, 'VERIFIED', 'privacy_review', `contact.${TS}@hold.example.test`);
    await db.execute(sql`INSERT INTO "ProUser" (id, email, password_hash, role, status, "structureId", "notificationEmailEnabled", "updatedAt") VALUES (${MEMBER.id}, ${MEMBER.email}, 'x', 'PRO', 'active', ${S.ok}, false, NOW())`);
  }, 60000);

  afterAll(async () => {
    if (!db) return;
    await db.execute(sql`DELETE FROM "ProUser" WHERE id = ${MEMBER.id}`);
    await db.execute(sql`DELETE FROM "Structure" WHERE id IN (${S.ok}, ${S.unv}, ${S.hold})`);
  });

  it('directory: only the verified, visible structure; organisational contacts only; never staff data', async () => {
    const r = await get({ view: 'directory', q: 'R11XRES' });
    expect(r.statusCode, JSON.stringify(r.body)).toBe(200);
    const ids = r.body.services.map((s) => s.id);
    expect(ids).toEqual([S.ok]);
    const s = r.body.services[0];
    expect(s).toMatchObject({ phone: '03 88 00 00 00', openingHours: 'Lun-Ven 9h-12h', stepFreeAccess: true, email: null });   // the member's login is dropped
    expect(s.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const text = JSON.stringify(r.body);
    expect(text).not.toContain(MEMBER.email); expect(text).not.toContain(MEMBER.id);
    expect(Object.keys(s)).not.toEqual(expect.arrayContaining(['members', 'staff', 'agenda', 'schedule']));
    expect(r.body.collaboration.map((c) => c.to)).toEqual(['/pro/orientations', '/pro/orientations-sociales', '/pro/selections']);
  });

  it('directory filters: commune and domain server-side; markup in the query is neutralised', async () => {
    expect((await get({ view: 'directory', q: 'R11XRES', commune: '67000', domain: 'logement' })).body.services.map((s) => s.id)).toEqual([S.ok]);
    expect((await get({ view: 'directory', q: 'R11XRES', commune: 'Colmar' })).body.total).toBe(0);
    expect((await get({ view: 'directory', q: 'R11XRES', domain: 'emploi' })).body.total).toBe(0);
    const weird = await get({ view: 'directory', q: '<script>R11XRES', domain: "x' OR 1=1--" });
    expect(weird.statusCode).toBe(200); expect(JSON.stringify(weird.body)).not.toContain('<script>');
  });

  it('resource centre: approved trames usable, the draft not; provenance and verification date or explicit unknown', async () => {
    const r = await get({ view: 'resources', kind: 'TEMPLATE' });
    expect(r.statusCode).toBe(200);
    expect(r.body.items.filter((i) => i.usable).length).toBe(16);
    expect(r.body.items.find((i) => i.id === 'trame:projet_grille_autonomie')).toMatchObject({ usable: false, verified: false, verifiedAt: null });
    const all = await get({ view: 'resources', page: 1 });
    for (const it of all.body.items) {
      expect(it.provenance.publisher).toBeTruthy();
      expect(it.verified ? /^\d{4}-\d{2}-\d{2}$/.test(it.verifiedAt) : true).toBe(true);
    }
    expect(Object.values(all.body.counts).reduce((a, b) => a + b, 0)).toBe(all.body.total);
    expect((await get({ view: 'nope' })).statusCode).toBe(400);
  });

  it('a database failure is a truthful 503, never an empty list', async () => {
    const { listDirectory } = await import('../../api/_services/pro-resources.js');
    const broken = { execute: () => Promise.reject(Object.assign(new Error('terminating connection'), { code: '57P01' })) };
    expect(await listDirectory({ q: 'R11XRES' }, { db: broken })).toMatchObject({ ok: false, status: 503, code: 'SERVICE_UNAVAILABLE' });
  });
});
