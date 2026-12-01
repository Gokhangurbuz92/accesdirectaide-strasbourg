/**
 * R11 phase C — the HDS boundary of the case documents (LEGAL_READINESS_2026-12-01/HDS_APPLICABILITY_AND_PROVIDER_EVIDENCE_MATRIX.md row 12):
 *   A. the HDS service (its own PostgreSQL on the LAB cluster, real HTTP, tickets signed as the main API signs them): a professional ticket bound to ONE
 *      case writes / replaces a DRAFT body; the system freezes it (hash + size out) and verifies it; a frozen body never changes (409, and the database
 *      trigger refuses it); the person reads ONLY the version her ticket names, once frozen and CITIZEN-audience; a case-wide person ticket reads no
 *      document; stored bytes and logs never contain the text; organisation closure erases INTERNAL-audience bodies only; the person's erasure erases
 *      every body about them; the export returns her final documents; the person may write a comment on a document (docc:).
 *   B. the main application in a DEPLOYED environment: without the module / gateway nothing is created (503); in « hds » mode the body never reaches
 *      Neon (key « hdsdoc/<version> », no hash before the freeze, every text refused 422), finalisation takes the hash from the service (system call) and
 *      fails closed when the service does not answer; the person's ticket for a document binds one version she was given.
 * Part A is skipped when the test cluster is unreachable; part B without DATABASE_URL.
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
const DB = 'ada_r11c_hds_test';
const url = (/** @type {string} */ db) => `postgresql://${USER}@${HOST}:${PORT}/${db}`;
const ORIGIN = 'http://127.0.0.1:5173';
const CANARY = `CANARY-R11C-HDS-${Date.now().toString(36)}`;
const pair = generateTicketKeyPair();
const key = /** @type {import('node:crypto').KeyObject} */ (parseTicketPrivateKey(pair.privateKeyB64));
let reachable = false;
try { execFileSync('psql', [url('postgres'), '-Atc', 'SELECT 1'], { stdio: 'pipe', timeout: 5000 }); reachable = true; } catch { reachable = false; }

const T = (/** @type {any} */ who) => signHdsTicket(who, { privateKey: key, kid: 'k1' }).ticket;
const proT = (/** @type {string} */ c, /** @type {string} */ s, /** @type {string} */ person) => T({ sub: 'pro-1', typ: 'pro', caps: ['pro.case_management'], str: s, role: 'PRO', obj: `procase:${c}:${s}:${person}` });
const citCaseT = (/** @type {string} */ c, /** @type {string} */ s, /** @type {string} */ person) => T({ sub: person, typ: 'citizen', caps: ['pro.case_management'], obj: `procasecit:${c}:${s}:${person}` });
const citDocT = (/** @type {string} */ c, /** @type {string} */ s, /** @type {string} */ person, /** @type {string} */ v) => T({ sub: person, typ: 'citizen', caps: ['pro.case_management'], obj: `procasecitdoc:${c}:${s}:${person}:${v}` });
const sysT = () => T({ sub: 'ada-main', typ: 'system', caps: ['hds.casedoc'] });
async function call(/** @type {string} */ base, /** @type {string} */ method, /** @type {string} */ p, /** @type {any} */ o = {}) {
  const res = await fetch(`${base}${p}`, { method, headers: { Origin: ORIGIN, ...(o.t ? { Authorization: `Bearer ${o.t}` } : {}), ...(o.body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: o.body !== undefined ? JSON.stringify(o.body) : undefined });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const docBody = (/** @type {string} */ text) => JSON.stringify({ schema: 'ada.case-document/1', answers: { readable_summary: { state: 'VALUE', origin: 'MANUAL', value: text } } });

describe.skipIf(!reachable)('R11 phase C — case document bodies at the HDS service', () => {
  /** @type {any} */ let pool; /** @type {http.Server} */ let server; let base = '';
  const logs = /** @type {string[]} */ ([]);
  const C1 = 'case-1111'; const SA = 'struct-a'; const PERSON = 'citizen-x'; const V1 = 'version-0000-1111'; const V2 = 'version-0000-2222'; const VI = 'version-0000-3333';

  beforeAll(async () => {
    execFileSync('psql', [url('postgres'), '-qc', `DROP DATABASE IF EXISTS ${DB}`], { stdio: 'pipe' });
    execFileSync('psql', [url('postgres'), '-qc', `CREATE DATABASE ${DB}`], { stdio: 'pipe' });
    const p = createPool(url(DB), { max: 1 });
    expect(await migrate(p)).toEqual(['0001_hds_init.sql', '0002_hds_r4_sharing.sql', '0003_hds_r11_casework.sql', '0004_hds_r11_case_documents.sql', '0005_hds_cr01_share_scope.sql']);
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

  it('A1. a draft body is written and replaced by the professional of the case; frozen by the system; never changed afterwards', async () => {
    expect((await call(base, 'PUT', `/v1/casework/documents/${V1}`, { t: proT(C1, SA, PERSON), body: { body: docBody(`brouillon ${CANARY}`), audience: 'CITIZEN' } })).status).toBe(201);
    const put2 = await call(base, 'PUT', `/v1/casework/documents/${V1}`, { t: proT(C1, SA, PERSON), body: { body: docBody(`final ${CANARY}`), audience: 'CITIZEN' } });
    expect(put2.status).toBe(200);
    expect((await call(base, 'PUT', `/v1/casework/documents/${V1}`, { t: proT(C1, SA, PERSON), body: { body: '<html>not a document</html>' } })).status).toBe(400);
    const g = await call(base, 'GET', `/v1/casework/documents/${V1}`, { t: proT(C1, SA, PERSON) });
    expect(g.body).toMatchObject({ frozen: false, sha256: put2.body.sha256 });
    expect(crypto.createHash('sha256').update(Buffer.from(g.body.body, 'utf8')).digest('hex')).toBe(put2.body.sha256);
    // the person cannot read a draft, nor with a case-wide ticket
    expect((await call(base, 'GET', `/v1/casework/documents/${V1}`, { t: citDocT(C1, SA, PERSON, V1) })).status).toBe(404);
    expect((await call(base, 'GET', `/v1/casework/documents/${V1}`, { t: citCaseT(C1, SA, PERSON) })).status).toBe(403);
    // freeze (system) → hash + size; idempotent
    const f = await call(base, 'POST', '/v1/internal/casedoc-freeze', { t: sysT(), body: { structureId: SA, caseId: C1, versionId: V1 } });
    expect(f.status).toBe(200); expect(f.body.sha256).toBe(put2.body.sha256);
    expect((await call(base, 'POST', '/v1/internal/casedoc-freeze', { t: sysT(), body: { structureId: SA, caseId: C1, versionId: V1 } })).body.sha256).toBe(put2.body.sha256);
    expect((await call(base, 'PUT', `/v1/casework/documents/${V1}`, { t: proT(C1, SA, PERSON), body: { body: docBody('réécriture'), audience: 'CITIZEN' } })).status).toBe(409);
    await expect(pool.query("UPDATE hds.case_document_body SET sha256 = repeat('0', 64) WHERE version_id = $1", [V1])).rejects.toThrow(/frozen/);
    // the person reads THAT version (frozen, CITIZEN), not another
    const cg = await call(base, 'GET', `/v1/casework/documents/${V1}`, { t: citDocT(C1, SA, PERSON, V1) });
    expect(cg.status).toBe(200); expect(cg.body.body).toContain('final');
    expect((await call(base, 'GET', `/v1/casework/documents/${V2}`, { t: citDocT(C1, SA, PERSON, V1) })).status).toBe(403);
    expect((await call(base, 'GET', `/v1/casework/documents/${V1}`, { t: citDocT(C1, SA, 'citizen-y', V1) })).status).toBe(404);
    expect((await call(base, 'GET', `/v1/casework/documents/${V1}`, { t: proT(C1, 'struct-b', PERSON) })).status).toBe(404);
    // verification recomputes the hash of the bytes held now
    expect((await call(base, 'POST', '/v1/internal/casedoc-verify', { t: sysT(), body: { structureId: SA, caseId: C1, versionId: V1 } })).body).toMatchObject({ sha256: put2.body.sha256, recorded: put2.body.sha256, frozen: true });
    // a system ticket without the capability is refused
    expect((await call(base, 'POST', '/v1/internal/casedoc-freeze', { t: T({ sub: 'ada-main', typ: 'system', caps: ['hds.erase'] }), body: { structureId: SA, caseId: C1, versionId: V1 } })).status).toBe(403);
  });

  it('A2. encryption at rest and logs; the person comments a document (docc:) but writes no other text', async () => {
    const raw = (await pool.query('SELECT body_sealed::text AS b FROM hds.case_document_body')).rows.map((r) => r.b).join('');
    expect(raw).not.toContain(Buffer.from(CANARY).toString('hex'));
    expect(logs.join('\n')).not.toContain(CANARY);
    expect((await call(base, 'POST', '/v1/casework/narratives', { t: citCaseT(C1, SA, PERSON), body: { ref: 'docc:aaaaaaaa-0009', body: 'Une date est fausse' } })).status).toBe(201);
    expect((await call(base, 'POST', '/v1/casework/narratives', { t: citCaseT(C1, SA, PERSON), body: { ref: 'note:aaaaaaaa-0010', body: 'x' } })).status).toBe(403);
  });

  it('A3. closure erases INTERNAL-audience bodies only; the person\'s erasure erases every body about them; the export returns her final documents', async () => {
    expect((await call(base, 'PUT', `/v1/casework/documents/${VI}`, { t: proT(C1, SA, PERSON), body: { body: docBody('note interne'), audience: 'INTERNAL' } })).status).toBe(201);
    expect((await call(base, 'PUT', `/v1/casework/documents/${V2}`, { t: proT(C1, SA, PERSON), body: { body: docBody('brouillon'), audience: 'CITIZEN' } })).status).toBe(201);
    const exp = await call(base, 'GET', '/v1/vault/export', { t: T({ sub: PERSON, typ: 'citizen', caps: ['citizen.vault'] }) });
    expect(exp.status).toBe(200);
    expect(exp.body.caseDocuments.map((d) => d.versionId)).toEqual([V1]);   // final + CITIZEN only
    const er = await call(base, 'POST', '/v1/internal/casework-erase', { t: T({ sub: 'ada-main', typ: 'system', caps: ['hds.erase'] }), body: { structureId: SA, scope: 'INTERNAL' } });
    expect(er.body.documents).toBe(1);
    expect((await pool.query('SELECT version_id FROM hds.case_document_body ORDER BY version_id')).rows.map((r) => r.version_id)).toEqual([V1, V2]);
    const out = await eraseSubject(pool, PERSON);
    expect(out.caseDocuments).toBe(2);
    expect(Number((await pool.query('SELECT count(*)::int n FROM hds.case_document_body')).rows[0].n)).toBe(0);
  });
});

const hasDatabase = !!process.env.DATABASE_URL;
describe.skipIf(!hasDatabase)('R11 phase C — deployed main application: document bodies never written to Neon', () => {
  let db; let docs; let ticket;
  const TS = Date.now().toString(36);
  const S = `r11ch-A-${TS}`; const PRO = { id: `r11ch-p-${TS}`, st: S, role: 'STRUCTURE_ADMIN' }; const CIT = `r11ch-c-${TS}`; const DOS = `r11ch-d-${TS}`; const CASE = `r11ch-k-${TS}`;
  const ctx = { structureId: S, userId: PRO.id, role: 'STRUCTURE_ADMIN' };
  const kp = generateTicketKeyPair();
  const REFUSED_ENV = { VERCEL_ENV: 'production' };
  const HDS_ENV = { VERCEL_ENV: 'production', HDS_SERVICE_URL: 'https://ada-hds-strasbourg.osc-fr1.scalingo.io', HDS_PRODUCTION_APPROVED: 'true', HDS_TICKET_KID: 'k1', HDS_TICKET_PRIVATE_KEY: String(kp.privateKeyB64) };

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    docs = await import('../../api/_services/case-documents.js'); ticket = await import('../../api/_handlers/citizen/hds-ticket.js');
    await db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, verification_status, "updatedAt", "createdAt")
      VALUES (${S}, 'Org H', ${S}, 'association', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['tout_public'], ARRAY['social'], 'actif', 'VERIFIED', NOW(), NOW())`);
    await db.execute(sql`INSERT INTO "ProUser" (id, email, password_hash, role, status, "structureId", "notificationEmailEnabled", "updatedAt") VALUES (${PRO.id}, ${PRO.id + '@example.test'}, 'x', 'STRUCTURE_ADMIN', 'active', ${S}, false, NOW())`);
    await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES (${CIT}, ${CIT + '@example.test'}, 'x', NOW(), NOW())`);
    await db.execute(sql`INSERT INTO "SharedDiagnostic" (id, "expiresAt", situation, results, "viewCount", "rightsSecretHash", "shareTokenHash", "subjectType", "ownerCitizenId") VALUES (${DOS}, NOW() + interval '400 days', '{}'::jsonb, '{}'::jsonb, 0, ${'h' + TS}, ${'t' + TS}, 'CASE_ANCHOR', ${CIT})`);
    await db.execute(sql`INSERT INTO "ProCase" (id, "sharedDiagnosticId", "structureId", status, "assigneeProUserId", "updatedAt") VALUES (${CASE}, ${DOS}, ${S}, 'IN_PROGRESS', ${PRO.id}, NOW())`);
  });
  afterAll(async () => {
    if (!db) return;
    await db.execute(sql`DELETE FROM "SharedDiagnostic" WHERE "ownerCitizenId" = ${CIT}`);
    await db.execute(sql`DELETE FROM "ProTask" WHERE "structureId" = ${S}`); await db.execute(sql`DELETE FROM "ProUser" WHERE "structureId" = ${S}`);
    await db.execute(sql`DELETE FROM "Structure" WHERE id = ${S}`); await db.execute(sql`DELETE FROM "CitizenUser" WHERE id = ${CIT}`);
  });

  it('B1. deployed without the module / gateway: nothing is created (fail closed)', async () => {
    expect(await docs.createDocument(CASE, { templateKey: 'resume_citoyen', audience: 'CITIZEN' }, ctx, { env: REFUSED_ENV })).toMatchObject({ ok: false, status: 503, code: 'PROTECTED_STORE_REFUSED' });
    expect(Number((await db.execute(sql`SELECT count(*)::int n FROM "ProCaseDocument" WHERE "caseId" = ${CASE}`)).rows[0].n)).toBe(0);
  });

  it('B2. « hds » mode: the body stays out of Neon, every text is refused here, finalisation takes the hash from the service and fails closed', async () => {
    const c = await docs.createDocument(CASE, { templateKey: 'resume_citoyen', audience: 'CITIZEN' }, ctx, { env: HDS_ENV });
    expect(c).toMatchObject({ ok: true, status: 201, mode: 'hds' });
    expect(c.prefill.body.schema).toBe('ada.case-document/1');   // the browser composes the body and stores it at the HDS service
    const row = (await db.execute(sql`SELECT "bodyStorageKey", "contentSha256" FROM "ProCaseDocumentVersion" WHERE id = ${c.versionId}`)).rows[0];
    expect(row).toEqual({ bodyStorageKey: `hdsdoc/${c.versionId}`, contentSha256: null });
    expect((await docs.saveDraft(c.versionId, { answers: { readable_summary: { value: `texte ${CANARY}` } } }, ctx, { env: HDS_ENV })).code).toBe('BODY_AT_HDS');
    expect((await docs.saveDraft(c.versionId, { excluded: ['next_steps'] }, ctx, { env: HDS_ENV })).status).toBe(200);
    const g = await docs.getVersion(c.versionId, ctx, { env: HDS_ENV });
    expect(g.body).toBeNull(); expect(g.mode).toBe('hds');
    expect((await docs.exportVersion(c.versionId, 'json', ctx, { env: HDS_ENV })).code).toBe('BODY_AT_HDS');
    // the service does not answer → not finalised
    const down = await docs.finalise(c.versionId, {}, ctx, { env: HDS_ENV, hdsInternal: { freezeCaseDocument: async () => { throw new Error('UNREACHABLE'); } } });
    expect(down).toMatchObject({ ok: false, status: 503, code: 'HDS_UNAVAILABLE' });
    expect((await db.execute(sql`SELECT status FROM "ProCaseDocumentVersion" WHERE id = ${c.versionId}`)).rows[0].status).toBe('DRAFT');
    // the service freezes and returns the hash: recorded here, nothing else
    const H = 'a'.repeat(64);
    let asked = null;
    const fin = await docs.finalise(c.versionId, {}, ctx, { env: HDS_ENV, hdsInternal: { freezeCaseDocument: async (q) => { asked = q; return { sha256: H, byteLength: 321 }; } } });
    expect(fin).toMatchObject({ ok: true, contentSha256: H, byteLength: 321 });
    expect(asked).toEqual({ structureId: S, caseId: CASE, versionId: c.versionId });
    const v = (await db.execute(sql`SELECT status, "contentSha256", "byteLength", "bodyStorageKey" FROM "ProCaseDocumentVersion" WHERE id = ${c.versionId}`)).rows[0];
    expect(v).toEqual({ status: 'FINALISED', contentSha256: H, byteLength: 321, bodyStorageKey: `hdsdoc/${c.versionId}` });
    // nothing narrative in the rows of Neon
    for (const t of ['ProCaseDocumentVersion', 'ProCaseDocument', 'ProCaseEvent', 'AcknowledgementRequest']) {
      expect(Number((await db.execute(sql`SELECT count(*)::int n FROM ${sql.raw(`"${t}"`)} x WHERE x::text LIKE ${'%' + CANARY + '%'}`)).rows[0].n), t).toBe(0);
    }
    // the person's ticket for a document binds ONE version she was given (and nothing when she was not)
    const OPEN_ENV = { ...HDS_ENV, ADA_CAPABILITIES_OPEN: 'pro.case_management', ADA_HDS_CERTIFIED_HOSTING: `HDS1:scalingo:CERT-38436:2028-09-11:${'b2'.repeat(32)}` };
    const mkRes = () => ({ statusCode: 0, body: null, headers: {}, setHeader() {}, status(c2) { this.statusCode = c2; return this; }, json(b) { this.body = b; return this; } });
    const userAuth = await import('../../api/_utils/user-auth.js');
    const cookie = userAuth.buildUserSessionCookie(userAuth.signUserSessionToken({ userId: CIT, email: `${CIT}@example.test` })).split(';')[0];
    const h = ticket.createHdsTicketHandler({ env: OPEN_ENV, caseOf: async (id) => (id === CASE ? { id: CASE, structureId: S } : null), documentOf: async (_c, vid) => vid === c.versionId });
    const r1 = mkRes();
    await h({ method: 'GET', url: '/api/citizen/hds-ticket', query: { cap: 'pro.case_management', case: CASE, doc: c.versionId }, headers: { host: 'localhost', cookie } }, r1);
    expect(r1.statusCode, JSON.stringify(r1.body)).toBe(200);
    expect(JSON.parse(Buffer.from(r1.body.ticket.split('.')[1], 'base64url').toString('utf8')).obj).toBe(`procasecitdoc:${CASE}:${S}:${CIT}:${c.versionId}`);
    const r2 = mkRes();
    await h({ method: 'GET', url: '/api/citizen/hds-ticket', query: { cap: 'pro.case_management', case: CASE, doc: 'other-version-1' }, headers: { host: 'localhost', cookie } }, r2);
    expect(r2.statusCode).toBe(404);
  });
});
