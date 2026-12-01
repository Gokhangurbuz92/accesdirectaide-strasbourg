/**
 * R12 / B12 on REAL PostgreSQL (all migrations, 0069 included), through the real API entry (api/index.js: CSRF, routing, capability gate) with signed
 * citizen session cookies and an MFA administrator token. docs/adr/R12-minors-b12.md. Synthetic accounts only (two families, a stranger).
 * Covers: migration 0069 constraints; the verification lifecycle (declared → under review → verified with the facts examined outside the platform);
 * the guardian's purpose-scoped view (never vault / health / messages) and its trace; separated parents (each verified independently, a sole authority
 * next to the other parent held until the administrator decides); contest and reinstatement; revocation; expiry and the majority transition (link ended
 * once, persisted, the age gate closed); cross-family attacks; the closed capability (« pas encore ouvert ») with enforcement on; public information
 * reachable without an account. Run: ADA_TEST_DB=ada_r12b_test node …/runint2.mjs tests/integration/r12-b12-minors-db.test.js
 */
import { vi, afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';

vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1'), getRateLimitStatus: vi.fn().mockReturnValue(429), rateLimitMiddleware: vi.fn() }));
vi.mock('../../api/_utils/kv.js', () => ({ kv: { incr: async () => 1, expire: async () => 1, get: async () => null, set: async () => 'OK', del: async () => 0 } }));

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now().toString(36);
const U = Object.fromEntries([['minor', 'moins-de-18'], ['mother', '25-59'], ['father', '25-59'], ['minorB', 'moins-de-18'], ['parentB', '25-59'], ['stranger', '25-59']]
  .map(([k, band]) => [k, { id: `b12-${k}-${TS}`, email: `b12-${k.toLowerCase()}-${TS}@example.test`, band }]));
const ST = { id: `b12-st-${TS}`, svc: `b12-svc-${TS}` };
const DAY = 864e5;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const MAJ = iso(Date.now() + 4 * 365 * DAY);   // the synthetic minor's 18th birthday, four years ahead of the run
const FACTS = { authorityKind: 'AUTORITE_PARENTALE', exercise: 'JOINT', evidenceKind: 'LIVRET_FAMILLE', method: 'ORIGINAL_SHOWN', majorityOn: MAJ, note: 'Livret de famille synthétique présenté en personne' };
const POLICY = JSON.stringify({ status: 'CONFIGURED', version: 'b12-test-dpo', bands: { 'moins-de-18': { account: 'GUARDIAN_CONSENT_REQUIRED' }, '18-24': { account: 'ALLOWED' }, '25-59': { account: 'ALLOWED' }, '60-et-plus': { account: 'ALLOWED' } },
  guardianVerification: { strongMethods: ['ORIGINAL_SHOWN', 'CERTIFIED_COPY_EXAMINED'], scopes: ['ACCOUNT_STATUS', 'RDV_READ', 'VAULT', 'HEALTH', 'MESSAGES'] } });

function mkRes() {
  const headers = {}; const fin = [];
  return { statusCode: 200, body: null, headersSent: false, headers, on(e, l) { if (e === 'finish') fin.push(l); return this; },
    setHeader(k, v) { headers[String(k).toLowerCase()] = v; }, getHeader(k) { return headers[String(k).toLowerCase()]; },
    status(c) { this.statusCode = c; return this; }, writeHead(c, h) { this.statusCode = c; if (h) for (const [k, v] of Object.entries(h)) headers[k.toLowerCase()] = v; return this; },
    json(p) { this.body = p; fin.forEach((l) => l()); return this; }, send(p) { this.body = p; fin.forEach((l) => l()); return this; }, end(p) { if (p !== undefined) this.body = p; fin.forEach((l) => l()); return this; } };
}

describe.skipIf(!hasDatabase)('R12 B12 — minors and legal guardian verification (real DB, real API entry)', () => {
  let db, api, userAuth, auth, account, prevPolicy;
  const CSRF = 'b12csrftoken0123456789abcdef';
  const sessionOf = (u) => userAuth.buildUserSessionCookie(userAuth.signUserSessionToken({ userId: u.id, email: u.email })).split(';')[0];
  const call = async (method, url, { as, body, bearer } = {}) => {
    const cookies = [as ? sessionOf(as) : '', `__csrf=${CSRF}`].filter(Boolean).join('; ');
    const req = { method, url, query: Object.fromEntries(new URL(url, 'http://localhost').searchParams), body: body ?? null, cookies: {},
      headers: { host: 'localhost:5182', 'x-forwarded-proto': 'http', cookie: cookies, 'x-csrf-token': CSRF, ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) } };
    const res = mkRes(); await api(req, res); return res;
  };
  const G = (as, body) => call('POST', '/api/citizen/guardians', { as, body });
  const list = async (as) => (await call('GET', '/api/citizen/guardians', { as })).body;
  const view = (as, id) => call('GET', `/api/citizen/guardians?view=${encodeURIComponent(id)}`, { as });
  let admin;
  const A = (body) => call('POST', '/api/admin/guardianships', { bearer: admin, body });
  const row = async (id) => (await db.execute(sql`SELECT status, scopes, "authorityKind", exercise, "validUntil"::text AS "validUntil", "majorityOn"::text AS "majorityOn", "verifiedAt", "contestedAt", "endedAt", "endReason"
    FROM "GuardianRelationship" WHERE id = ${id}`)).rows[0];
  const linkOf = async (minor, guardian) => (await db.execute(sql`SELECT id FROM "GuardianRelationship" WHERE "minorId" = ${minor.id} AND "guardianId" = ${guardian.id} ORDER BY "createdAt" DESC LIMIT 1`)).rows[0]?.id;
  /** the minor declares, the guardian accepts and asks for the review — all through the API */
  const toReview = async (minor, guardian) => {
    expect((await G(minor, { action: 'declare', guardianEmail: guardian.email })).statusCode).toBe(202);
    const id = await linkOf(minor, guardian);
    expect((await G(guardian, { action: 'confirm', id })).statusCode).toBe(200);
    expect((await G(guardian, { action: 'request-strong', id })).statusCode).toBe(200);
    return id;
  };
  const gateOf = async (u) => account.ageGate(u.id, db);

  beforeAll(async () => {
    prevPolicy = process.env.ADA_AGE_POLICY_JSON;
    process.env.ADA_AGE_POLICY_JSON = POLICY;
    ({ db } = await import('../../src/db/index.js'));
    api = (await import('../../api/index.js')).default;
    userAuth = await import('../../api/_utils/user-auth.js');
    auth = await import('../../api/_utils/auth.js');
    account = await import('../../api/_services/citizen-account.js');
    admin = auth.signAdminSessionToken({ email: `b12-admin-${TS}@example.test`, role: 'admin', mfa_verified: true });
    for (const u of Object.values(U)) {
      await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES (${u.id}, ${u.email}, 'x', NOW(), NOW())`);
      await db.execute(sql`INSERT INTO "CitizenProfile" ("userId", "ageBand", "displayName", "updatedAt") VALUES (${u.id}, ${u.band}, ${'Synthétique ' + u.id.split('-')[1]}, NOW())`);
    }
    await db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, verification_status, "updatedAt", "createdAt")
      VALUES (${ST.id}, 'Structure fictive B12', ${ST.id}, 'association', '1 rue Fictive', 'Strasbourg', '67000', false, '{}', '{}', '{}', 'actif', 'VERIFIED', NOW(), NOW())`);
    await db.execute(sql`INSERT INTO "ProRdvService" (id, "structureId", name, "durationMinutes", "bufferBeforeMinutes", "bufferAfterMinutes", "isActive", modes, "updatedAt")
      VALUES (${ST.svc}, ${ST.id}, 'Accueil', 30, 0, 0, true, '{IN_PERSON}'::text[], NOW())`);
    for (const [k, who] of [['a', U.minor], ['b', U.minorB]]) {
      await db.execute(sql`INSERT INTO "ProAppointment" (id, "structureId", "serviceId", "startAt", "endAt", status, "beneficiaryName", "citizenUserId", notes, "updatedAt")
        VALUES (${`b12-rdv-${k}-${TS}`}, ${ST.id}, ${ST.svc}, NOW() + interval '3 days', NOW() + interval '3 days 30 minutes', 'confirmed', ${'Bénéficiaire fictif ' + k}, ${who.id}, ${'note interne ' + k}, NOW())`);
    }
  }, 60000);

  afterAll(async () => {
    if (prevPolicy === undefined) delete process.env.ADA_AGE_POLICY_JSON; else process.env.ADA_AGE_POLICY_JSON = prevPolicy;
    if (!db) return;
    const ids = Object.values(U).map((u) => u.id);
    const list = sql.join(ids.map((i) => sql`${i}`), sql`, `);
    await db.execute(sql`DELETE FROM "GuardianRelationship" WHERE "minorId" IN (${list})`);
    await db.execute(sql`DELETE FROM "AuditLog" WHERE entity_id IN (${list})`);
    await db.execute(sql`DELETE FROM "ProAppointment" WHERE "structureId" = ${ST.id}`);
    await db.execute(sql`DELETE FROM "ProRdvService" WHERE id = ${ST.svc}`);
    await db.execute(sql`DELETE FROM "Structure" WHERE id = ${ST.id}`);
    await db.execute(sql`DELETE FROM "CitizenUser" WHERE id IN (${list})`);   // profiles and consent rows follow the account (cascade)
  });

  it('migration 0069: the columns exist; the database refuses a verification without its facts, an end after majority and an unknown vocabulary', async () => {
    const cols = (await db.execute(sql`SELECT column_name FROM information_schema.columns WHERE table_name = 'GuardianRelationship' ORDER BY column_name`)).rows.map((r) => r.column_name);
    expect(cols).toEqual(expect.arrayContaining(['authorityKind', 'exercise', 'evidenceKind', 'verificationMethod', 'verifiedAt', 'validUntil', 'majorityOn', 'contestedAt', 'endedAt', 'endReason']));
    const bad = async (q) => (await db.execute(q).then(() => null, (e) => e.cause?.code || e.code));
    const ins = (extra) => sql`INSERT INTO "GuardianRelationship" (id, "minorId", "guardianId", status, scopes, "updatedAt", ${sql.raw(Object.keys(extra).map((k) => `"${k}"`).join(', '))})
      VALUES (${'b12-chk-' + Math.random()}, ${U.minor.id}, ${U.stranger.id}, 'VERIFIED_STRONG', '[]'::jsonb, NOW(), ${sql.join(Object.values(extra).map((v) => sql`${v}`), sql`, `)})`;
    expect(await bad(ins({ verifiedAt: new Date().toISOString() }))).toBe('23514');
    expect(await bad(ins({ verifiedAt: new Date().toISOString(), authorityKind: 'AUTORITE_PARENTALE', exercise: 'JOINT', evidenceKind: 'LIVRET_FAMILLE', verificationMethod: 'ORIGINAL_SHOWN', majorityOn: MAJ, validUntil: MAJ }))).toBe('23514');
    expect(await bad(ins({ authorityKind: 'PARRAIN' }))).toBe('23514');
    expect(await bad(ins({ endReason: 'MAJORITY' }))).toBe('23514');   // an end needs its date
    expect((await db.execute(sql`SELECT count(*)::int n FROM "GuardianRelationship" WHERE "minorId" = ${U.minor.id}`)).rows[0].n).toBe(0);
  });

  it('verification lifecycle: declared → under review → verified with the facts; the guardian sees only the granted purposes, the minor sees the trace', async () => {
    const id = await toReview(U.minor, U.mother);
    expect((await list(U.minor)).guardianships[0]).toMatchObject({ id, lifecycle: 'UNDER_REVIEW', effective: false });
    expect((await view(U.mother, id)).statusCode).toBe(409);
    expect(await gateOf(U.minor)).toMatchObject({ accountFeatures: 'GUARDIAN_CONSENT_REQUIRED', allowed: false });
    const q = await A({ action: 'list' });
    expect(q.statusCode).toBe(200);
    expect(q.body.pending.map((p) => p.id)).toContain(id);
    expect(JSON.stringify(q.body)).not.toMatch(/@example\.test|Synthétique/);
    expect(q.body.policy.purposes).toEqual(['ACCOUNT_STATUS', 'RDV_READ']);
    expect((await A({ action: 'verify', id, ...FACTS, evidenceKind: 'DECISION_TUTELLE' })).body.error).toBe('INVALID_EVIDENCE');
    const v = await A({ action: 'verify', id, ...FACTS });
    expect([v.statusCode, v.body.guardianship.lifecycle]).toEqual([200, 'VERIFIED']);
    expect(await row(id)).toMatchObject({ status: 'VERIFIED_STRONG', scopes: ['ACCOUNT_STATUS', 'RDV_READ'], authorityKind: 'AUTORITE_PARENTALE', exercise: 'JOINT', majorityOn: MAJ,
      validUntil: iso(Date.parse(`${MAJ}T00:00:00Z`) - DAY) });
    expect(await gateOf(U.minor)).toMatchObject({ allowed: true });
    const seen = await view(U.mother, id);
    expect(seen.statusCode).toBe(200);
    expect(seen.body.view.purposes).toEqual(['ACCOUNT_STATUS', 'RDV_READ']);
    expect(seen.body.view.appointments).toHaveLength(1);
    expect(seen.body.view.appointments[0]).toEqual({ startAt: expect.anything(), status: 'confirmed', structureName: 'Structure fictive B12' });
    expect(JSON.stringify(seen.body)).not.toMatch(/note interne|Bénéficiaire|@example|vault|coffre|health|messages/i);
    const trail = (await db.execute(sql`SELECT action, details FROM "AuditLog" WHERE entity_id = ${U.minor.id} ORDER BY timestamp`)).rows;
    expect(trail.map((r) => r.action)).toEqual(['guardian.verification_recorded', 'GUARDIAN_VIEWED']);
    expect(trail[0].details).not.toHaveProperty('majorityOn');
    const ledger = (await db.execute(sql`SELECT purpose FROM "ConsentLog" WHERE subject_id = ${U.minor.id} AND guardian_involved ORDER BY created_at`)).rows.map((r) => r.purpose);
    expect(ledger).toEqual(['GUARDIAN_LINK_DECLARED', 'GUARDIAN_LINK_EMAIL_VERIFIED', 'GUARDIAN_LINK_STRONGER_VERIFICATION_REQUIRED', 'GUARDIAN_LINK_VERIFIED_STRONG:ORIGINAL_SHOWN']);
  });

  it('cross-family attacks: another family’s parent, a stranger and the other minor get 404 on every action and never read the first family', async () => {
    const a = await linkOf(U.minor, U.mother);
    const b = await toReview(U.minorB, U.parentB);
    expect((await A({ action: 'verify', id: b, ...FACTS })).statusCode).toBe(200);
    for (const who of [U.parentB, U.stranger, U.minorB, U.father]) {
      expect((await view(who, a)).statusCode, who.id).toBe(404);
      for (const action of ['revoke', 'contest', 'confirm', 'request-strong']) expect((await G(who, { action, id: a })).statusCode, `${who.id} ${action}`).toBe(404);
      expect(JSON.stringify(await list(who)), who.id).not.toMatch(/Synthétique (minor|mother)\b|"Synthétique minor"/);
    }
    const other = await view(U.parentB, b);
    expect(other.statusCode).toBe(200);
    expect(JSON.stringify(other.body)).not.toContain(`b12-rdv-a-${TS}`);
    expect(other.body.view.appointments).toHaveLength(1);   // only minorB's own appointment
    expect((await view(U.minor, a)).statusCode).toBe(404);   // the minor is not the guardian of her own link
    expect(await row(a)).toMatchObject({ status: 'VERIFIED_STRONG' });   // nothing changed
  });

  it('separated parents: each holder verified independently; a SOLE authority beside the other parent is held for both until the administrator decides', async () => {
    const a = await linkOf(U.minor, U.mother);
    const b = await toReview(U.minor, U.father);
    let mine = (await list(U.minor)).guardianships;
    expect(mine.find((g) => g.id === b).holds).toEqual(['SEPARATED_PARENTS_PENDING']);
    expect(mine.find((g) => g.id === a).effective).toBe(true);
    expect((await A({ action: 'verify', id: b, ...FACTS, exercise: 'SOLE', evidenceKind: 'JUGEMENT_JAF', method: 'CERTIFIED_COPY_EXAMINED' })).statusCode).toBe(200);
    mine = (await list(U.minor)).guardianships;
    expect(mine.every((g) => g.held && !g.effective)).toBe(true);
    expect(mine.find((g) => g.id === a).holds).toEqual(['AUTHORITY_CONFLICT']);
    expect((await view(U.mother, a)).statusCode).toBe(409);
    expect((await view(U.father, b)).statusCode).toBe(409);
    expect(await gateOf(U.minor)).toMatchObject({ allowed: false });
    const motherSide = (await list(U.mother)).guardianships[0];
    expect(motherSide).toMatchObject({ held: true, holds: [] });   // a guardian is never told that another holder exists
    const q = (await A({ action: 'list' })).body;
    expect(q.held.filter((x) => [a, b].includes(x.id)).map((x) => x.otherLiveLinks)).toEqual([1, 1]);
    const rel = (await call('GET', '/api/citizen/relations', { as: U.minor })).body;
    expect(rel.holds.find((h) => h.code === 'AUTHORITY_CONFLICT').refs.sort()).toEqual([`gd:${a}`, `gd:${b}`].sort());
    expect(rel.relations.filter((r) => r.source === 'guardians').every((r) => r.held && r.authority === 'DECLARED')).toBe(true);
    // the administrator ends the mother's link (authority withdrawn, read on the JAF decision): the father's sole authority becomes effective
    expect((await A({ action: 'end', id: a, reason: 'AUTHORITY_WITHDRAWN', note: 'Décision JAF synthétique examinée' })).statusCode).toBe(200);
    expect(await row(a)).toMatchObject({ status: 'ENDED', endReason: 'AUTHORITY_WITHDRAWN', scopes: [] });
    expect((await view(U.father, b)).statusCode).toBe(200);
    expect((await view(U.mother, a)).statusCode).toBe(409);
  });

  it('contest by the minor stops every effect at once; the administrator reinstates; then a revocation by the guardian ends it for good', async () => {
    const b = await linkOf(U.minor, U.father);
    const c = await G(U.minor, { action: 'contest', id: b });
    expect([c.statusCode, c.body.guardianship.status]).toEqual([200, 'CONTESTED']);
    expect((await row(b)).contestedAt).toBeTruthy();
    expect((await view(U.father, b)).statusCode).toBe(409);
    expect(await gateOf(U.minor)).toMatchObject({ allowed: false });
    expect((await G(U.father, { action: 'confirm', id: b })).statusCode).toBe(409);   // the guardian cannot move a contested link
    expect((await A({ action: 'list' })).body.contested.map((x) => x.id)).toContain(b);
    expect((await A({ action: 'reinstate', id: b, note: 'court' })).body.error).toBe('reason_required');
    expect((await A({ action: 'reinstate', id: b, note: 'Pièces revues avec la personne mineure, lien maintenu' })).body.guardianship.status).toBe('VERIFIED_STRONG');
    expect((await view(U.father, b)).statusCode).toBe(200);
    expect((await G(U.father, { action: 'revoke', id: b })).statusCode).toBe(200);
    expect((await view(U.father, b)).statusCode).toBe(409);
    expect((await G(U.father, { action: 'revoke', id: b })).body.error).toBe('ALREADY_REVOKED');
    expect((await A({ action: 'reinstate', id: b, note: 'Tentative après retrait du lien' })).body.error).toBe('ALREADY_REVOKED');
    expect(await gateOf(U.minor)).toMatchObject({ allowed: false });
  });

  it('expiry and majority transition: an earlier end expires the link; on the 18th birthday the link ends once, persisted and traced, the age gate closes', async () => {
    const id = await toReview(U.minor, U.mother);
    expect((await A({ action: 'verify', id, ...FACTS, validUntil: iso(Date.now() + 30 * DAY) })).statusCode).toBe(200);
    expect((await view(U.mother, id)).statusCode).toBe(200);
    // the examined decision ended yesterday (fixture: time moved by rewriting the dates, never the clock)
    await db.execute(sql`UPDATE "GuardianRelationship" SET "validUntil" = (now() AT TIME ZONE 'Europe/Paris')::date - 1 WHERE id = ${id}`);
    expect((await view(U.mother, id)).statusCode).toBe(409);
    expect((await row(id)).status).toBe('EXPIRED');
    // a second verified link whose holder's child turns 18 today
    const b = await toReview(U.minorB, U.stranger);
    expect((await A({ action: 'verify', id: b, ...FACTS, method: 'CERTIFIED_COPY_EXAMINED', evidenceKind: 'ACTE_NAISSANCE' })).statusCode).toBe(200);
    // separated households of minorB: parentB's link (verified earlier) and stranger's; both end at majority
    await db.execute(sql`UPDATE "GuardianRelationship" SET "validUntil" = (now() AT TIME ZONE 'Europe/Paris')::date - 1, "majorityOn" = (now() AT TIME ZONE 'Europe/Paris')::date
      WHERE "minorId" = ${U.minorB.id} AND status = 'VERIFIED_STRONG'`);
    const out = await list(U.minorB);
    expect(out.guardianships).toEqual([]);
    expect(out.ended.map((e) => e.lifecycle)).toEqual(['ENDED_MAJORITY', 'ENDED_MAJORITY']);
    const rows = (await db.execute(sql`SELECT status, "endReason", "endedAt", scopes FROM "GuardianRelationship" WHERE "minorId" = ${U.minorB.id}`)).rows;
    expect(rows.every((r) => r.status === 'ENDED' && r.endReason === 'MAJORITY' && r.endedAt && r.scopes.length === 0)).toBe(true);
    await list(U.minorB);   // a second reading changes nothing
    expect((await db.execute(sql`SELECT count(*)::int n FROM "ConsentLog" WHERE subject_id = ${U.minorB.id} AND purpose = 'GUARDIAN_LINK_ENDED:MAJORITY'`)).rows[0].n).toBe(2);
    expect((await view(U.parentB, (await linkOf(U.minorB, U.parentB)))).statusCode).toBe(409);
    expect(await gateOf(U.minorB)).toMatchObject({ allowed: false });
    expect((await A({ action: 'reinstate', id: b, note: 'Tentative après la majorité' })).body.error).toBe('LINK_ENDED');
  });

  it('enforcement on: the guardian view is « pas encore ouvert » even when listed; no new link while minors’ accounts are closed; public information stays reachable without an account', async () => {
    const saved = { ...process.env };
    Object.assign(process.env, { ADA_CAPABILITY_ENFORCEMENT: '1', ADA_CAPABILITIES_OPEN: 'citizen.account,citizen.guardians,citizen.guardian_access,citizen.minor_accounts' });
    try {
      const id = await linkOf(U.minorB, U.parentB);
      const closed = await view(U.parentB, id);
      expect([closed.statusCode, closed.body.error]).toEqual([503, 'CAPABILITY_NOT_OPEN']);
      expect(closed.body.message).toMatch(/pas encore ouverte/);
      expect((await call('GET', '/api/citizen/guardians', { as: U.parentB })).statusCode).toBe(200);
      const dec = await G(U.minor, { action: 'declare', guardianEmail: U.stranger.email });
      expect([dec.statusCode, dec.body.error]).toEqual([409, 'MINOR_ACCOUNTS_CLOSED']);
      for (const path of ['/api/aides', '/api/structures', '/api/demarches']) {
        const r = await call('GET', path);
        expect(r.statusCode, `${path} ${JSON.stringify(r.body).slice(0, 200)}`).toBe(200);
      }
    } finally {
      for (const k of ['ADA_CAPABILITY_ENFORCEMENT', 'ADA_CAPABILITIES_OPEN']) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
    }
  });
});
