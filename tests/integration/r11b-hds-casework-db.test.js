/**
 * R11 phase B — the HDS boundary of the case work (LEGAL_READINESS_2026-12-01/HDS_APPLICABILITY_AND_PROVIDER_EVIDENCE_MATRIX.md row 12):
 *   A. the HDS service (its own PostgreSQL on the LAB cluster, real HTTP, tickets signed exactly as the main API signs them): a professional ticket bound to
 *      ONE case writes INTERNAL and CITIZEN texts; the person's ticket reads the CITIZEN ones only and writes only comments on goals; a ticket of another
 *      case / organisation / person reads nothing; append-only (same text = replay, another text = 409); stored bytes never contain the text; the
 *      organisation-closure erase removes the INTERNAL texts only; the person's erasure removes every text about them; the export returns their texts.
 *   B. the main application in a DEPLOYED environment (VERCEL_ENV=production): without a ready gateway the narrative store is « refused » (503, nothing
 *      written); with the gateway ready and the module ported (« hds » mode) every narrative text is refused (422 NARRATIVE_AT_HDS) and the 0066 rows hold
 *      codes only (a goal keeps the sealed SENTINEL, never a wording) — narrative never written to Neon.
 * Skipped when the test cluster is unreachable / without DATABASE_URL (part B).
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { generateTicketKeyPair, parseTicketPrivateKey, signHdsTicket } from '../../api/lib/hds-ticket.js';
import { loadConfig } from '../../services/hds/src/config.js';
import { createPool, migrate } from '../../services/hds/src/db.js';
import { createApp } from '../../services/hds/src/app.js';
import { setLogSink } from '../../services/hds/src/log.js';
import { eraseSubject } from '../../services/hds/src/service.js';

vi.mock('../../api/_utils/pro-rdv-rate-limit.js', () => ({ enforceProRdvRateLimit: vi.fn().mockResolvedValue({ allowed: true }) }));
vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1'), getRateLimitStatus: vi.fn().mockReturnValue(429) }));

const HOST = '127.0.0.1'; const PORT = 55434; const USER = 'ada_test';
const DB = 'ada_r11b_hds_test';
const url = (/** @type {string} */ db) => `postgresql://${USER}@${HOST}:${PORT}/${db}`;
const ORIGIN = 'http://127.0.0.1:5173';
const CANARY = `CANARY-R11B-HDS-${Date.now().toString(36)}`;
const pair = generateTicketKeyPair();
const key = /** @type {import('node:crypto').KeyObject} */ (parseTicketPrivateKey(pair.privateKeyB64));
let reachable = false;
try { execFileSync('psql', [url('postgres'), '-Atc', 'SELECT 1'], { stdio: 'pipe', timeout: 5000 }); reachable = true; } catch { reachable = false; }

const T = (/** @type {any} */ who) => signHdsTicket(who, { privateKey: key, kid: 'k1' }).ticket;
const proT = (/** @type {string} */ caseId, /** @type {string} */ str, /** @type {string} */ person, sub = 'pro-1') => T({ sub, typ: 'pro', caps: ['pro.case_management'], str, role: 'PRO', obj: `procase:${caseId}:${str}:${person}` });
const citT = (/** @type {string} */ caseId, /** @type {string} */ str, /** @type {string} */ person) => T({ sub: person, typ: 'citizen', caps: ['pro.case_management'], obj: `procasecit:${caseId}:${str}:${person}` });
async function call(/** @type {string} */ base, /** @type {string} */ method, /** @type {string} */ p, /** @type {any} */ o = {}) {
  const res = await fetch(`${base}${p}`, { method, headers: { Origin: ORIGIN, ...(o.t ? { Authorization: `Bearer ${o.t}` } : {}), ...(o.body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: o.body !== undefined ? JSON.stringify(o.body) : undefined });
  return { status: res.status, body: await res.json().catch(() => null) };
}

describe.skipIf(!reachable)('R11 phase B — case-work narrative at the HDS service', () => {
  /** @type {any} */ let pool; /** @type {http.Server} */ let server; let base = '';
  const logs = /** @type {string[]} */ ([]);
  const C1 = 'case-1111'; const C2 = 'case-2222'; const SA = 'struct-a'; const SB = 'struct-b'; const PERSON = 'citizen-x'; const OTHER = 'citizen-y';

  beforeAll(async () => {
    execFileSync('psql', [url('postgres'), '-qc', `DROP DATABASE IF EXISTS ${DB}`], { stdio: 'pipe' });
    execFileSync('psql', [url('postgres'), '-qc', `CREATE DATABASE ${DB}`], { stdio: 'pipe' });
    const p = createPool(url(DB), { max: 1 });
    expect(await migrate(p)).toEqual(['0001_hds_init.sql', '0002_hds_r4_sharing.sql', '0003_hds_r11_casework.sql', '0004_hds_r11_case_documents.sql', '0005_hds_cr01_share_scope.sql']);   // R11 phase C: the case-document bodies migration joins the list (obsolete expectation updated)
    await p.end();
    setLogSink((l) => logs.push(l));
    const cfg = loadConfig({ DATABASE_URL: url(DB), ALLOWED_ORIGIN: ORIGIN, HDS_DATA_KEYS: `k1:${'4d'.repeat(32)}`, HDS_TICKET_PUBLIC_KEYS: `k1:${pair.publicKeyB64}`, PORT: '4520' });
    pool = createPool(cfg.databaseUrl);
    server = http.createServer(createApp({ pool, cfg }));
    await new Promise((r) => { server.listen(0, HOST, () => r(undefined)); });
    base = `http://${HOST}:${/** @type {any} */ (server.address()).port}`;
  }, 60000);
  afterAll(async () => {
    if (server) await new Promise((r) => { server.close(() => r(undefined)); });
    if (pool) await pool.end();
    setLogSink((l) => process.stdout.write(`${l}\n`));
    try { execFileSync('psql', [url('postgres'), '-qc', `DROP DATABASE IF EXISTS ${DB}`], { stdio: 'pipe' }); } catch { /* cleanup */ }
  });

  it('A1. a ticket bound to one case: the professional writes INTERNAL / CITIZEN texts, the person reads the CITIZEN ones only', async () => {
    expect((await call(base, 'POST', '/v1/casework/narratives', { t: proT(C1, SA, PERSON), body: { ref: 'contact:aaaaaaaa-0001', visibility: 'INTERNAL', body: `Entretien ${CANARY}` } })).status).toBe(201);
    expect((await call(base, 'POST', '/v1/casework/narratives', { t: proT(C1, SA, PERSON), body: { ref: 'note:aaaaaaaa-0002', visibility: 'CITIZEN', body: 'Message pour vous' } })).status).toBe(201);
    const pro = await call(base, 'GET', '/v1/casework/narratives', { t: proT(C1, SA, PERSON) });
    expect(pro.body.items.map((x) => x.ref)).toEqual(['contact:aaaaaaaa-0001', 'note:aaaaaaaa-0002']);
    const cit = await call(base, 'GET', '/v1/casework/narratives', { t: citT(C1, SA, PERSON) });
    expect(cit.body.items.map((x) => x.ref)).toEqual(['note:aaaaaaaa-0002']);
    expect(JSON.stringify(cit.body)).not.toContain(CANARY);
    // the person writes only her comments on goals
    expect((await call(base, 'POST', '/v1/casework/narratives', { t: citT(C1, SA, PERSON), body: { ref: 'note:aaaaaaaa-0003', body: 'x' } })).status).toBe(403);
    expect((await call(base, 'POST', '/v1/casework/narratives', { t: citT(C1, SA, PERSON), body: { ref: 'goalc:aaaaaaaa-0004:2', body: 'Je ne suis pas d’accord' } })).status).toBe(201);
  });

  it('A2. another case, organisation or person reads nothing; a forged binding is refused; append-only', async () => {
    expect((await call(base, 'GET', '/v1/casework/narratives', { t: proT(C2, SA, PERSON) })).body.items).toEqual([]);
    expect((await call(base, 'GET', '/v1/casework/narratives', { t: proT(C1, SB, PERSON) })).body.items).toEqual([]);
    expect((await call(base, 'GET', '/v1/casework/narratives', { t: citT(C1, SA, OTHER) })).body.items).toEqual([]);
    // a pro ticket whose structure claim differs from the object's: refused
    expect((await call(base, 'GET', '/v1/casework/narratives', { t: T({ sub: 'pro-1', typ: 'pro', caps: ['pro.case_management'], str: SB, role: 'PRO', obj: `procase:${C1}:${SA}:${PERSON}` }) })).status).toBe(403);
    // a citizen ticket naming somebody else as the person: refused
    expect((await call(base, 'GET', '/v1/casework/narratives', { t: T({ sub: OTHER, typ: 'citizen', caps: ['pro.case_management'], obj: `procasecit:${C1}:${SA}:${PERSON}` }) })).status).toBe(403);
    // another capability's ticket: refused
    expect((await call(base, 'GET', '/v1/casework/narratives', { t: T({ sub: 'pro-1', typ: 'pro', caps: ['citizen.shared_dossier'], str: SA, role: 'PRO', obj: `procase:${C1}:${SA}:${PERSON}` }) })).status).toBe(403);
    expect((await call(base, 'POST', '/v1/casework/narratives', { t: proT(C1, SA, PERSON), body: { ref: 'contact:aaaaaaaa-0001', visibility: 'INTERNAL', body: `Entretien ${CANARY}` } })).status).toBe(200);
    expect((await call(base, 'POST', '/v1/casework/narratives', { t: proT(C1, SA, PERSON), body: { ref: 'contact:aaaaaaaa-0001', visibility: 'INTERNAL', body: 'Autre texte' } })).status).toBe(409);
    expect((await call(base, 'POST', '/v1/casework/narratives', { t: proT(C1, SA, PERSON), body: { ref: 'free text', body: 'x' } })).status).toBe(400);
  });

  it('A3. encryption at rest and logs: neither the stored bytes nor the service log contain the text', async () => {
    const raw = (await pool.query("SELECT encode(body_sealed, 'escape') AS b FROM hds.case_narrative")).rows.map((r) => r.b).join('\n');
    expect(raw).not.toContain(CANARY); expect(raw).not.toContain('Entretien');
    expect(logs.join('\n')).not.toContain(CANARY); expect(logs.join('\n')).not.toContain(C1);
  });

  it('A4. organisation closure erases the INTERNAL texts only; the person\'s erasure erases every text about them; the export returns theirs', async () => {
    const exp = await call(base, 'GET', '/v1/vault/export', { t: T({ sub: PERSON, typ: 'citizen', caps: ['citizen.shared_dossier'] }) });
    expect(exp.status).toBe(200);
    expect(exp.body.casework.map((x) => x.ref).sort()).toEqual(['goalc:aaaaaaaa-0004:2', 'note:aaaaaaaa-0002']);
    expect((await call(base, 'POST', '/v1/internal/casework-erase', { t: T({ sub: 'ada-main', typ: 'citizen', caps: ['hds.erase'] }), body: { structureId: SA } })).status, 'not a system ticket').toBe(403);
    const er = await call(base, 'POST', '/v1/internal/casework-erase', { t: T({ sub: 'ada-main', typ: 'system', caps: ['hds.erase'] }), body: { structureId: SA, scope: 'INTERNAL' } });
    expect(er).toMatchObject({ status: 200, body: { narratives: 1 } });
    expect((await pool.query('SELECT count(*)::int n FROM hds.case_narrative')).rows[0].n).toBe(2);
    const out = await eraseSubject(pool, PERSON);
    expect(out.caseworkNarratives).toBe(2);
    expect((await pool.query('SELECT count(*)::int n FROM hds.case_narrative')).rows[0].n).toBe(0);
  });
});

const hasDatabase = !!process.env.DATABASE_URL;
describe.skipIf(!hasDatabase)('R11 phase B — deployed main application: narrative never written to Neon', () => {
  let db; let H;
  const TS = Date.now().toString(36);
  const S = `r11h-A-${TS}`; const PRO = { id: `r11h-p-${TS}`, st: S, role: 'STRUCTURE_ADMIN' }; const CIT = `r11h-c-${TS}`; const SVC = `r11h-s-${TS}`; const A1 = `r11h-a1-${TS}`; const A2 = `r11h-a2-${TS}`;
  const ctx = { structureId: S, userId: PRO.id, role: 'STRUCTURE_ADMIN' };
  const kp = generateTicketKeyPair();
  const REFUSED_ENV = { VERCEL_ENV: 'production' };
  const HDS_ENV = { VERCEL_ENV: 'production', HDS_SERVICE_URL: 'https://ada-hds-strasbourg.osc-fr1.scalingo.io', HDS_PRODUCTION_APPROVED: 'true', HDS_TICKET_KID: 'k1', HDS_TICKET_PRIVATE_KEY: String(kp.privateKeyB64) };

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    H = { intake: await import('../../api/_services/casework-intake.js'), plan: await import('../../api/_services/casework-plan.js'), tasks: await import('../../api/_services/casework-tasks.js'),
      cases: await import('../../api/_services/pro-cases.js'), narrative: await import('../../api/_services/casework-narrative.js'), proTicket: await import('../../api/_handlers/pro/hds-ticket.js') };
    await db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, verification_status, "updatedAt", "createdAt")
      VALUES (${S}, 'Org H', ${S}, 'association', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['tout_public'], ARRAY['social'], 'actif', 'VERIFIED', NOW(), NOW())`);
    await db.execute(sql`INSERT INTO "ProUser" (id, email, password_hash, role, status, "structureId", "notificationEmailEnabled", "updatedAt") VALUES (${PRO.id}, ${PRO.id + '@example.test'}, 'x', 'STRUCTURE_ADMIN', 'active', ${S}, false, NOW())`);
    await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES (${CIT}, ${CIT + '@example.test'}, 'x', NOW(), NOW())`);
    await db.execute(sql`INSERT INTO "ProRdvService" (id, "structureId", name, "durationMinutes", "updatedAt") VALUES (${SVC}, ${S}, 'Accueil', 30, NOW())`);
    for (const a of [A1, A2]) await db.execute(sql`INSERT INTO "ProAppointment" (id, "structureId", "serviceId", "startAt", "endAt", status, "beneficiaryName", "citizenUserId", "updatedAt") VALUES (${a}, ${S}, ${SVC}, NOW() - interval '1 day', NOW() - interval '1 day' + interval '30 minutes', 'confirmed', 'X', ${CIT}, NOW())`);
  });
  afterAll(async () => {
    if (!db) return;
    await db.execute(sql`DELETE FROM "SharedDiagnostic" WHERE "ownerCitizenId" = ${CIT}`);
    await db.execute(sql`DELETE FROM "ProAppointment" WHERE "structureId" = ${S}`); await db.execute(sql`DELETE FROM "ProRdvService" WHERE "structureId" = ${S}`);
    await db.execute(sql`DELETE FROM "ProTask" WHERE "structureId" = ${S}`); await db.execute(sql`DELETE FROM "ProUser" WHERE "structureId" = ${S}`);
    await db.execute(sql`DELETE FROM "Structure" WHERE id = ${S}`); await db.execute(sql`DELETE FROM "CitizenUser" WHERE id = ${CIT}`);
  });

  it('B1. deployed without a ready gateway: the store is refused, nothing is written (fail closed)', async () => {
    expect(H.narrative.narrativeState(REFUSED_ENV)).toMatchObject({ mode: 'refused', ok: false });
    const out = await H.intake.recordIntake(A1, { idempotencyKey: crypto.randomUUID(), nextStep: 'INFORMATION_ONLY', summary: 'texte' }, ctx, { env: REFUSED_ENV });
    expect(out).toMatchObject({ ok: false, status: 503, code: 'PROTECTED_STORE_REFUSED' });
    expect(Number((await db.execute(sql`SELECT count(*)::int n FROM "ProCase" WHERE "structureId" = ${S}`)).rows[0].n)).toBe(0);
  });

  it('B2. deployed with the ported module: every narrative is refused here (422), the rows keep codes only; the case ticket binds one case', async () => {
    expect(H.narrative.narrativeState(HDS_ENV)).toMatchObject({ mode: 'hds', ok: true });
    const refused = await H.intake.recordIntake(A1, { idempotencyKey: crypto.randomUUID(), nextStep: 'FOLLOW_UP_PROPOSED', summary: 'résumé de santé' }, ctx, { env: HDS_ENV });
    expect(refused).toMatchObject({ ok: false, status: 422, code: 'NARRATIVE_AT_HDS' });
    const ok = await H.intake.recordIntake(A1, { idempotencyKey: crypto.randomUUID(), nextStep: 'FOLLOW_UP_PROPOSED' }, ctx, { env: HDS_ENV });
    expect(ok).toMatchObject({ ok: true, status: 201, narrative: 'hds' });
    expect(ok.narrativeRef).toMatch(/^contact:/);
    const caseId = ok.caseId;
    expect((await H.plan.saveGoal(caseId, { label: 'objectif', status: 'ACTIVE' }, ctx, { env: HDS_ENV })).code).toBe('NARRATIVE_AT_HDS');
    const g = await H.plan.saveGoal(caseId, { status: 'ACTIVE' }, ctx, { env: HDS_ENV });
    expect(g).toMatchObject({ ok: true, narrativeRef: expect.stringMatching(/^goal:/) });
    expect((await H.plan.recordContact(caseId, { channel: 'PHONE', summary: 'x' }, ctx, { env: HDS_ENV })).code).toBe('NARRATIVE_AT_HDS');
    expect((await H.tasks.createTask({ caseId, taskTypeCode: 'OTHER', detail: 'x' }, ctx, { env: HDS_ENV })).code).toBe('NARRATIVE_AT_HDS');
    expect((await H.cases.addNote(caseId, { visibility: 'INTERNAL', body: 'note' }, ctx, db, HDS_ENV)).code).toBe('NARRATIVE_AT_HDS');
    const ref = await H.cases.addNote(caseId, { visibility: 'INTERNAL' }, ctx, db, HDS_ENV);
    expect(ref).toMatchObject({ ok: true, narrative: 'hds', narrativeRef: expect.stringMatching(/^note:/) });
    // the rows: no free text at all (contact summary NULL, goal = the sealed sentinel), no ProCaseNote body
    expect((await db.execute(sql`SELECT "summarySealed" s FROM "ProCaseContact" WHERE "caseId" = ${caseId}`)).rows.every((r) => r.s === null)).toBe(true);
    const goal = (await db.execute(sql`SELECT "labelSealed" l FROM "ProCaseGoal" WHERE "caseId" = ${caseId}`)).rows[0].l;
    const { openText } = await import('../../api/lib/data-keys.js');
    expect(openText(goal, { purpose: 'case-note', context: `case:${caseId}` })).toBe(H.narrative.HDS_SENTINEL);
    expect(H.narrative.openNarrative(caseId, goal, HDS_ENV)).toEqual({ text: null, atHds: true });
    expect(Number((await db.execute(sql`SELECT count(*)::int n FROM "ProCaseNote" WHERE "caseId" = ${caseId}`)).rows[0].n)).toBe(0);
    // the professional ticket of the case: bound to this case, this organisation, this person
    const OPEN_ENV = { ...HDS_ENV, ADA_CAPABILITIES_OPEN: 'pro.case_management', ADA_HDS_CERTIFIED_HOSTING: `HDS1:scalingo:CERT-38436:2028-09-11:${'b2'.repeat(32)}` };
    const handler = H.proTicket.createProHdsTicketHandler({ env: OPEN_ENV, membership: async () => ({ role: 'STRUCTURE_ADMIN' }),
      caseOf: async (id) => (id === caseId ? { id: caseId, ownerId: CIT } : null) });
    const res = { code: 0, body: null, headers: {}, setHeader() {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await handler({ method: 'GET', query: { cap: 'pro.case_management', case: caseId }, user: { structureId: S, userId: PRO.id } }, res);
    expect(res.code, JSON.stringify(res.body)).toBe(200);
    {
      const claims = JSON.parse(Buffer.from(res.body.ticket.split('.')[1], 'base64url').toString('utf8'));
      expect(claims.obj).toBe(`procase:${caseId}:${S}:${CIT}`);
      const other = { ...res, code: 0, body: null };
      await handler({ method: 'GET', query: { cap: 'pro.case_management', case: 'unknown-case' }, user: { structureId: S, userId: PRO.id } }, other);
      expect(other.code).toBe(404);
    }
    // the same request where the capability is closed (Production today): no ticket
    const closed = { ...res, code: 0, body: null };
    await H.proTicket.createProHdsTicketHandler({ env: HDS_ENV, membership: async () => ({ role: 'PRO' }), caseOf: async () => ({ id: caseId, ownerId: CIT }) })({ method: 'GET', query: { cap: 'pro.case_management', case: caseId }, user: { structureId: S, userId: PRO.id } }, closed);
    expect(closed.code).toBe(503);
  });
});
