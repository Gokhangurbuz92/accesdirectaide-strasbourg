/**
 * R11-X on REAL PostgreSQL (all migrations), through the real handlers (citizen/relations, pro/relations, pro/reception, citizen/reception-code,
 * pro/reports CSV). docs/adr/R11-crosscutting-mechanisms.md. Directive 03 §22 journeys covered:
 *   - walk-in (M02): anonymous counts with no identity; an identified visit ONLY with the code the person issued herself; no account created; the code is
 *     single-use, expires, and another organisation can never use it; counts flow to the structure's indicators; a database failure is a 503, not a count;
 *   - legally protected adult + elderly with a carer (M01 / §18): verified representation vs a carer whose title is not verified (held), the person's
 *     per-structure disclosure and its independent withdrawal, expiry, conflicting authority (held: nothing disclosed), protected communications;
 *   - family-access and cross-tenant attacks: a relative's account sees nothing of the person; the representative cannot disclose for her; another
 *     organisation gets 404; the professional view never carries the representative's e-mail, a household member or a trusted person.
 * Skipped without DATABASE_URL.
 */
import { vi, afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';

vi.mock('../../api/_utils/pro-rdv-rate-limit.js', () => ({ enforceProRdvRateLimit: vi.fn().mockResolvedValue({ allowed: true }) }));
vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1'), getRateLimitStatus: vi.fn().mockReturnValue(429) }));

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now().toString(36);
const S = { A: `r11x-A-${TS}`, B: `r11x-B-${TS}` };
const P = { a1: { id: `r11x-a1-${TS}`, st: S.A, role: 'PRO' }, a2: { id: `r11x-a2-${TS}`, st: S.A, role: 'STRUCTURE_ADMIN' }, b: { id: `r11x-b-${TS}`, st: S.B, role: 'PRO' } };
const C = Object.fromEntries(['person', 'rep', 'rep2', 'carer', 'relative', 'nocode'].map((k) => [k, { id: `r11x-${k}-${TS}`, email: `r11x-${k}-${TS}@example.test` }]));
const M = { m1: `r11x-m1-${TS}`, m2: `r11x-m2-${TS}` };
const mk = () => ({ statusCode: 200, body: null, headers: {}, status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; }, send(d) { this.body = d; return this; }, setHeader(k, v) { this.headers[k] = v; }, end() { return this; } });

describe.skipIf(!hasDatabase)('R11-X — carers and representatives, walk-in reception (real DB, two organisations)', () => {
  let db, auth, userAuth, H;
  const tok = (p) => auth.signProToken({ id: p.id, email: `${p.id}@example.test`, structureId: p.st, role: p.role });
  const pro = async (h, p, { method = 'GET', query = {}, body } = {}) => { const r = mk(); await h({ method, url: '/api/pro/x', query, body, headers: { host: 'localhost', authorization: `Bearer ${tok(p)}` } }, r); return r; };
  const cit = async (h, who, { method = 'GET', body, path = '/api/citizen/x', query = {} } = {}) => { const r = mk(); const c = userAuth.buildUserSessionCookie(userAuth.signUserSessionToken({ userId: who.id, email: who.email })).split(';')[0];
    await h({ method, url: path, query, body, headers: { host: 'localhost', cookie: c } }, r); return r; };
  const one = async (q) => (await db.execute(q)).rows[0];
  const count = async (q) => Number((await one(q)).n);
  let caseA;

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    auth = await import('../../api/_utils/auth.js'); userAuth = await import('../../api/_utils/user-auth.js');
    H = { rel: (await import('../../api/_handlers/citizen/relations.js')).default, proRel: (await import('../../api/_handlers/pro/relations.js')).default,
      rcp: (await import('../../api/_handlers/pro/reception.js')).default, code: (await import('../../api/_handlers/citizen/reception-code.js')).default };
    for (const id of [S.A, S.B]) {
      await db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, verification_status, "updatedAt", "createdAt")
        VALUES (${id}, ${'Org ' + id}, ${id}, 'association', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['tout_public'], ARRAY['social'], 'actif', 'VERIFIED', NOW(), NOW())`);
    }
    for (const p of Object.values(P)) await db.execute(sql`INSERT INTO "ProUser" (id, email, password_hash, role, status, "structureId", "notificationEmailEnabled", "updatedAt") VALUES (${p.id}, ${p.id + '@example.test'}, 'x', ${p.role}, 'active', ${p.st}, false, NOW())`);
    for (const c of Object.values(C)) {
      await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES (${c.id}, ${c.email}, 'x', NOW(), NOW())`);
      await db.execute(sql`INSERT INTO "ConsentLog" (id, subject_type, subject_id, purpose, decision, policy_version, policy_hash) VALUES (${'age-' + c.id}, 'CITIZEN_USER', ${c.id}, 'AGE_DECLARATION_ADULT', true, 'test', 'test')`);
    }
    // the person: a household entry (no account), a carer (AIDANT, read-only), a verified curatelle by rep (RDV)
    await db.execute(sql`INSERT INTO "HouseholdMember" (id, "userId", relation, "ageBand", label) VALUES (${'hh-' + TS}, ${C.person.id}, 'partner', '60-74', 'Conjoint')`);
    await db.execute(sql`INSERT INTO "CitizenDelegation" (id, "principalUserId", "delegateUserId", "inviteEmail", role, scopes, status, "proofStatus", "expiresAt", "acceptedAt")
      VALUES (${'dg-' + TS}, ${C.person.id}, ${C.carer.id}, ${C.carer.email}, 'AIDANT', '{RDV_READ}', 'ACTIVE', 'NOT_REQUIRED', NOW() + interval '90 days', NOW())`);
    await db.execute(sql`INSERT INTO "LegalProtectionMandate" (id, "protectedUserId", "representativeUserId", "representativeKind", measure, mode, "scopePerson", areas, "courtName", "decisionDate", "measureEndsOn", "validUntil", status, "verifiedAt", "verifiedBy", "verificationMethod")
      VALUES (${M.m1}, ${C.person.id}, ${C.rep.id}, 'FAMILLE', 'CURATELLE_RENFORCEE', 'ASSISTANCE', true, '{RDV}', 'Tribunal de Strasbourg', '2026-01-10', '2031-01-10', '2027-12-31', 'VERIFIED', NOW(), 'admin@example.test', 'ORIGINAL_SHOWN')`);
  }, 60000);

  afterAll(async () => {
    if (!db) return;
    const ids = Object.values(C).map((c) => c.id);
    await db.execute(sql`DELETE FROM "SharedDiagnostic" WHERE "ownerCitizenId" IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`);
    for (const st of [S.A, S.B]) {
      await db.execute(sql`DELETE FROM "ProNotification" WHERE "structureId" = ${st}`).catch(() => {});
      await db.execute(sql`DELETE FROM "ProTask" WHERE "structureId" = ${st}`);
      await db.execute(sql`DELETE FROM "ProUser" WHERE "structureId" = ${st}`);
    }
    await db.execute(sql`DELETE FROM "Structure" WHERE id IN (${S.A}, ${S.B})`);
    await db.execute(sql`DELETE FROM "CitizenUser" WHERE id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`);
  });

  it('M02 anonymous walk-ins: counts only (no identity), corrections never below zero, isolated per organisation, in the indicators', async () => {
    const a = await pro(H.rcp, P.a1, { method: 'POST', body: { action: 'count', channel: 'PERMANENCE', purpose: 'ADMIN_HELP', count: 3 } });
    expect(a.statusCode, JSON.stringify(a.body)).toBe(201); expect(a.body.counted).toBe(3);
    const fix = await pro(H.rcp, P.a1, { method: 'POST', body: { action: 'correct', channel: 'PERMANENCE', purpose: 'ADMIN_HELP', count: 9, reason: 'ENTERED_TWICE' } });
    expect(fix.statusCode).toBe(200); expect(fix.body.corrected).toBe(3);
    expect((await pro(H.rcp, P.a1, { method: 'POST', body: { action: 'correct', channel: 'PERMANENCE', purpose: 'ADMIN_HELP' } })).body.error).toBe('REASON_REQUIRED');
    await pro(H.rcp, P.a1, { method: 'POST', body: { action: 'count', channel: 'RECEPTION_DESK', purpose: 'INFORMATION', count: 2 } });
    const ov = await pro(H.rcp, P.a1);
    expect(ov.body.todayCounts).toMatchObject({ total: 2, anonymous: 2, identified: 0 });
    const stored = await one(sql`SELECT settings_json -> 'receptionCounts' AS c FROM "Structure" WHERE id = ${S.A}`);
    expect(JSON.stringify(stored.c)).not.toMatch(/@|r11x-/);   // no account id, no e-mail, no member id in the counters
    // organisation B sees its own (empty) counters, never A's; a unit of A is refused to B
    expect((await pro(H.rcp, P.b)).body.todayCounts.total).toBe(0);
    expect((await pro(H.rcp, P.b, { method: 'POST', body: { action: 'count', purpose: 'OTHER', unitId: 'no-such-unit' } })).body.error).toBe('INVALID_UNIT');
    // the structure's indicator export counts them
    const { reportCsv } = await import('../../api/_services/org-stats.js');
    const csv = (await reportCsv({ structureId: S.A, userId: P.a2.id, role: 'STRUCTURE_ADMIN' }, 'month')).csv;
    // R11 opening review (AIPD R11-2-R, R2): 2 visits is a small cell — masked in the export like the outcome cells; the total sums published cells only
    expect(csv).toMatch(/accueil_passages_anonymes,<5\r\n/); expect(csv).toMatch(/accueil_passages_total,0 \(hors cellules < 5\)\r\n/); expect(csv).not.toMatch(/accueil_passages_\w+,2\b/);
  });

  it('M02 identified walk-in: only with the person\'s own code; single use; another organisation cannot use it; no account is created', async () => {
    const usersBefore = await count(sql`SELECT count(*)::int n FROM "CitizenUser"`);
    const issued = await cit(H.code, C.person, { method: 'POST', body: { action: 'issue', structureId: S.A } });
    expect(issued.statusCode, JSON.stringify(issued.body)).toBe(201);
    const code = issued.body.code;
    expect(await count(sql`SELECT count(*)::int n FROM "AuthToken" WHERE "userId" = ${C.person.id} AND type = 'RECEPTION_LINK' AND "tokenHash" LIKE 'rcp:%' AND "tokenHash" NOT LIKE ${'%' + code + '%'}`)).toBe(1);
    // a wrong code and the purpose check say nothing about any account
    expect((await pro(H.rcp, P.b, { method: 'POST', body: { action: 'link', code: 'AAAABBBB', purpose: 'INFORMATION' } })).statusCode).toBe(404);
    // R11-H (AUD-124): the code is bound to the structure she chose — entered FIRST by another organisation it is a 404 and stays usable at hers
    expect((await cit(H.code, C.person, { method: 'POST', body: { action: 'issue' } })).body.error).toBe('STRUCTURE_REQUIRED');
    expect((await pro(H.rcp, P.b, { method: 'POST', body: { action: 'link', code, purpose: 'INFORMATION' } })).statusCode).toBe(404);
    expect(await count(sql`SELECT count(*)::int n FROM "AuthToken" WHERE "userId" = ${C.person.id} AND type = 'RECEPTION_LINK' AND "usedAt" IS NULL`), 'not spent').toBe(1);
    expect((await cit(H.code, C.person, { query: { q: 'Org r11x-A' } })).body.places.map((x) => x.id)).toContain(S.A);
    const linked = await pro(H.rcp, P.a1, { method: 'POST', body: { action: 'link', code: `${code.slice(0, 4)}-${code.slice(4).toLowerCase()}`, purpose: 'RIGHTS_ACCESS', channel: 'RECEPTION_DESK' } });
    expect(linked.statusCode, JSON.stringify(linked.body)).toBe(201);
    caseA = linked.body.caseId;
    const ep = await one(sql`SELECT kind, status, "closureReasonCode" FROM "ProCaseEpisode" WHERE id = ${linked.body.episodeId}`);
    expect(ep).toMatchObject({ kind: 'ONE_OFF', status: 'CLOSED', closureReasonCode: 'ONE_OFF_DONE' });   // a walk-in never becomes an accompaniment by itself
    expect(await one(sql`SELECT channel, "purposeCode", "summarySealed", "appointmentId" FROM "ProCaseContact" WHERE id = ${linked.body.contactId}`))
      .toMatchObject({ channel: 'IN_PERSON', purposeCode: 'WALK_IN_RIGHTS_ACCESS', summarySealed: null, appointmentId: null });
    expect((await one(sql`SELECT d."subjectType" FROM "ProCase" c JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId" WHERE c.id = ${caseA}`)).subjectType).toBe('CASE_ANCHOR');
    // replay of the same code (same or other organisation) → refused; no second case
    expect((await pro(H.rcp, P.b, { method: 'POST', body: { action: 'link', code, purpose: 'RIGHTS_ACCESS' } })).body.error).toBe('CODE_INVALID');
    expect((await pro(H.rcp, P.a1, { method: 'POST', body: { action: 'link', code, purpose: 'RIGHTS_ACCESS' } })).body.error).toBe('CODE_INVALID');
    // an expired code is refused
    const second = (await cit(H.code, C.person, { method: 'POST', body: { action: 'issue', structureId: S.A } })).body.code;
    await db.execute(sql`UPDATE "AuthToken" SET "expiresAt" = NOW() - interval '1 minute' WHERE "userId" = ${C.person.id} AND type = 'RECEPTION_LINK' AND "usedAt" IS NULL`);
    expect((await pro(H.rcp, P.a1, { method: 'POST', body: { action: 'link', code: second, purpose: 'INFORMATION' } })).body.error).toBe('CODE_INVALID');
    expect(await count(sql`SELECT count(*)::int n FROM "ProCase" c JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId" WHERE d."ownerCitizenId" = ${C.person.id}`)).toBe(1);
    expect(await count(sql`SELECT count(*)::int n FROM "CitizenUser"`)).toBe(usersBefore);
    // counted once more, as identified; the person sees the visit
    expect((await pro(H.rcp, P.a1)).body.todayCounts).toMatchObject({ identified: 1 });
    const mine = await cit(H.code, C.person);
    expect(mine.body.visits.map((v) => v.structureName)).toEqual([`Org ${S.A}`]);
  });

  it('AUD-110 / AUD-111: a refused link does not spend the person\'s code; a counter cell of a unit outside the structure is refused', async () => {
    await db.execute(sql`UPDATE "ProCase" SET "assigneeProUserId" = ${P.a2.id} WHERE id = ${caseA}`);
    try {
      const code = (await cit(H.code, C.person, { method: 'POST', body: { action: 'issue', structureId: S.A } })).body.code;
      const refused = await pro(H.rcp, P.a1, { method: 'POST', body: { action: 'link', code, purpose: 'INFORMATION' } });
      expect(refused.statusCode, JSON.stringify(refused.body)).toBe(409); expect(refused.body.error).toBe('CASE_FOLLOWED_BY_COLLEAGUE');
      expect(await count(sql`SELECT count(*)::int n FROM "AuthToken" WHERE "userId" = ${C.person.id} AND type = 'RECEPTION_LINK' AND "usedAt" IS NULL AND "expiresAt" > NOW()`), 'the code is still live').toBe(1);
      expect((await cit(H.code, C.person, { method: 'POST', body: { action: 'cancel' } })).body.cancelled).toBe(1);
    } finally {
      await db.execute(sql`UPDATE "ProCase" SET "assigneeProUserId" = NULL WHERE id = ${caseA}`);
    }
    for (const action of ['count', 'correct', 'link']) {
      const r = await pro(H.rcp, P.a1, { method: 'POST', body: { action, unitId: `foreign-unit-${TS}`, purpose: 'INFORMATION', reason: 'ENTERED_TWICE', code: 'AAAABBBB' } });
      expect(r.body.error, action).toBe('INVALID_UNIT');
    }
  });

  it('M01 / §18 the person\'s view: distinct identities, verified vs claimed authority, holds with a human step', async () => {
    const r = await cit(H.rel, C.person);
    expect(r.statusCode, JSON.stringify(r.body)).toBe(200);
    const by = (ref) => r.body.relations.find((x) => x.ref === ref);
    expect(by(`hh:hh-${TS}`)).toMatchObject({ source: 'household', identity: 'NO_ACCOUNT', authority: 'NONE', purposes: [] });
    expect(by(`dg:dg-${TS}`)).toMatchObject({ source: 'trusted', identity: 'ACCOUNT', authority: 'NONE', purposes: ['RDV_READ'], held: false });
    expect(by(`lp:${M.m1}`)).toMatchObject({ source: 'legal', authority: 'VERIFIED', purposes: ['RDV'], held: false });
    expect(r.body.holds).toEqual([]);
    expect(r.body.disclosure.structures.map((s) => s.id)).toEqual([S.A]);
    // a relative calls herself « tutrice » without any verified decision: held, read-only, never representation
    await db.execute(sql`INSERT INTO "CitizenDelegation" (id, "principalUserId", "delegateUserId", "inviteEmail", role, scopes, status, "proofStatus", "expiresAt")
      VALUES (${'dg2-' + TS}, ${C.person.id}, ${C.relative.id}, ${C.relative.email}, 'TUTEUR', '{PARCOURS_READ}', 'PROOF_REQUIRED', 'REQUIRED_NOT_VERIFIED', NOW() + interval '30 days')`);
    const r2 = await cit(H.rel, C.person);
    expect(r2.body.holds).toEqual([{ code: 'AUTHORITY_CLAIM_UNVERIFIED', refs: [`dg:dg2-${TS}`], humanStep: 'DECLARE_AND_VERIFY_MEASURE' }]);
    expect(r2.body.relations.find((x) => x.ref === `dg:dg2-${TS}`)).toMatchObject({ authority: 'CLAIMED', held: true });
  });

  it('M01 disclosure to ONE structure with the person\'s agreement; the professional view is minimal, traced, withdrawable; other tenants get 404', async () => {
    // nothing is known to the structure before the person agrees
    const before = await pro(H.proRel, P.a1, { query: { caseId: caseA } });
    expect(before.statusCode, JSON.stringify(before.body)).toBe(200);
    expect(before.body).toMatchObject({ representations: [], hold: false, protectedComms: false });
    // the representative cannot disclose for the person; the person cannot disclose to a structure that does not follow her
    expect((await cit(H.rel, C.rep, { method: 'POST', body: { action: 'disclose', mandateId: M.m1, structureId: S.A, on: true } })).statusCode).toBe(404);
    expect((await cit(H.rel, C.person, { method: 'POST', body: { action: 'disclose', mandateId: M.m1, structureId: S.B, on: true } })).body.error).toBe('STRUCTURE_NOT_FOLLOWING');
    const ok = await cit(H.rel, C.person, { method: 'POST', body: { action: 'disclose', mandateId: M.m1, structureId: S.A, on: true } });
    expect(ok.statusCode, JSON.stringify(ok.body)).toBe(200);
    await cit(H.rel, C.person, { method: 'POST', body: { action: 'protected-comms', on: true } });
    const seen = await pro(H.proRel, P.a1, { query: { caseId: caseA } });
    expect(seen.body.protectedComms).toBe(true);
    expect(seen.body.representations).toEqual([expect.objectContaining({ id: M.m1, measure: 'CURATELLE_RENFORCEE', mode: 'ASSISTANCE', areas: ['RDV'] })]);
    const txt = JSON.stringify(seen.body);
    for (const leak of [C.rep.email, C.carer.email, C.relative.email, 'Conjoint', C.person.email]) expect(txt).not.toContain(leak);
    // cross-tenant: B has no case → 404; a guessed case id of A → 404
    expect((await pro(H.proRel, P.b, { query: { caseId: caseA } })).statusCode).toBe(404);
    // every view is shown to the person
    const views = (await cit(H.rel, C.person)).body.disclosure.views;
    expect(views.length).toBeGreaterThanOrEqual(2); expect(views[0].structureName).toBe(`Org ${S.A}`);
    // withdrawal is independent of the measure and of the trusted person
    await cit(H.rel, C.person, { method: 'POST', body: { action: 'disclose', mandateId: M.m1, structureId: S.A, on: false } });
    expect((await pro(H.proRel, P.a1, { query: { caseId: caseA } })).body.representations).toEqual([]);
    expect(await count(sql`SELECT count(*)::int n FROM "CitizenDelegation" WHERE id = ${'dg-' + TS} AND status = 'ACTIVE'`)).toBe(1);
    expect(await count(sql`SELECT count(*)::int n FROM "LegalProtectionMandate" WHERE id = ${M.m1} AND status = 'VERIFIED'`)).toBe(1);
  });

  it('M01 conflicting authority and expiry are held: nothing is disclosed, the professional is told to act with the person only', async () => {
    await cit(H.rel, C.person, { method: 'POST', body: { action: 'disclose', mandateId: M.m1, structureId: S.A, on: true } });
    await db.execute(sql`INSERT INTO "LegalProtectionMandate" (id, "protectedUserId", "representativeUserId", "representativeKind", measure, mode, "scopePerson", areas, "courtName", "decisionDate", "measureEndsOn", "validUntil", status, "verifiedAt", "verifiedBy", "verificationMethod")
      VALUES (${M.m2}, ${C.person.id}, ${C.rep2.id}, 'FAMILLE', 'CURATELLE_RENFORCEE', 'ASSISTANCE', true, '{RDV}', 'Tribunal de Colmar', '2026-02-10', '2031-02-10', '2027-12-31', 'VERIFIED', NOW(), 'admin@example.test', 'ORIGINAL_SHOWN')`);
    const r = await cit(H.rel, C.person);
    expect(r.body.holds.find((h) => h.code === 'CONFLICTING_AUTHORITY')).toMatchObject({ humanStep: 'ADMIN_REVIEW' });
    expect((await cit(H.rel, C.person, { method: 'POST', body: { action: 'disclose', mandateId: M.m2, structureId: S.A, on: true } })).body.error).toBe('RELATION_ON_HOLD');
    const held = await pro(H.proRel, P.a1, { query: { caseId: caseA } });
    expect(held.body).toMatchObject({ representations: [], hold: true });
    // the second link ends; the first one expires → held as EXPIRED, never shown as a representation
    await db.execute(sql`UPDATE "LegalProtectionMandate" SET status = 'ENDED', "endedAt" = NOW(), "endedBy" = 'ADMIN', "endReason" = 'CONTEST_UPHELD' WHERE id = ${M.m2}`);
    expect((await pro(H.proRel, P.a1, { query: { caseId: caseA } })).body).toMatchObject({ hold: false, representations: [expect.objectContaining({ id: M.m1 })] });
    await db.execute(sql`UPDATE "LegalProtectionMandate" SET "validUntil" = '2026-03-01' WHERE id = ${M.m1}`);
    expect((await cit(H.rel, C.person)).body.holds.map((h) => h.code)).toContain('EXPIRED');
    expect((await pro(H.proRel, P.a1, { query: { caseId: caseA } })).body).toMatchObject({ representations: [], hold: true });
  });

  it('family-access attack: a relative / the carer / the representative never read the person\'s relations, choices or disclosures', async () => {
    for (const who of [C.relative, C.carer, C.rep]) {
      const r = await cit(H.rel, who);
      expect(r.statusCode).toBe(200);
      const txt = JSON.stringify(r.body);
      expect(txt).not.toContain('Conjoint');                 // the person's household
      if (who !== C.relative) expect(txt).not.toContain(`dg2-${TS}`);   // the person's other trusted persons (the relative sees only the link given to her)
      expect(r.body.relations.filter((x) => x.source === 'trusted').every((x) => x.direction === 'received' && x.authority === 'NONE')).toBe(true);
      expect(r.body.disclosure.structures).toEqual([]);      // the structures that follow the person
      expect(r.body.protectedComms).toBe(false);
    }
    // the representative sees the link from his own side only (as representative), with no structure / disclosure of the person
    const rep = await cit(H.rel, C.rep);
    expect(rep.body.relations.filter((x) => x.source === 'legal').map((x) => x.direction)).toEqual(['granted']);
  });

  it('M13: a database failure is a 503 « nothing recorded », never a fake count or an empty list', async () => {
    const before = await one(sql`SELECT settings_json -> 'receptionCounts' AS c FROM "Structure" WHERE id = ${S.A}`);
    const spy = vi.spyOn(db, 'transaction').mockRejectedValueOnce(Object.assign(new Error('connection terminated'), { code: '57P01' }));
    const r = await pro(H.rcp, P.a1, { method: 'POST', body: { action: 'count', purpose: 'INFORMATION' } });
    spy.mockRestore();
    expect(r.statusCode).toBe(503); expect(r.body.error).toBe('SERVICE_UNAVAILABLE');
    expect((await one(sql`SELECT settings_json -> 'receptionCounts' AS c FROM "Structure" WHERE id = ${S.A}`)).c).toEqual(before.c);
    const spy2 = vi.spyOn(db, 'execute').mockRejectedValueOnce(new Error('ECONNREFUSED'));
    const v = await cit(H.rel, C.person);
    spy2.mockRestore();
    expect([503]).toContain(v.statusCode);
  });
});
