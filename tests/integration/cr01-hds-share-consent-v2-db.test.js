/**
 * CR-01 D-15 (H1, file 06 § 2) — share consent partage-dossier@v2 in the HDS service, on the LAB test cluster (127.0.0.1:55434, its own *_test database, the real
 * HTTP server, tickets signed as the main API signs them, the browser's crypto):
 *   - the version switch: a service announcing v1 keeps the v1 flow (no scope asked, no scope stored); only a service announcing v2 asks for the scope;
 *   - v2: a purpose from the closed list, the sections (SUMMARY always), an end date — each refused when missing; HEALTH never without the SEPARATE health box;
 *   - the organisation is served the person's documents only when DOCUMENTS is shared (list and download);
 *   - consent rows: the general one and the separate health one, each with its scope (codes and date only); a revocation withdraws both;
 *   - the database refuses a HEALTH section without the health consent date (CHECK), whatever the code does;
 *   - a referral accepted under v2 needs the same scope; the rollback of migration 0005 runs and the migration applies again.
 * Run: ADA_TEST_DB=… node runint2.mjs tests/integration/cr01-hds-share-consent-v2-db.test.js (skipped when the test cluster is unreachable).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateTicketKeyPair, parseTicketPrivateKey, signHdsTicket } from '../../api/lib/hds-ticket.js';
import { loadConfig } from '../../services/hds/src/config.js';
import { createPool, migrate } from '../../services/hds/src/db.js';
import { createApp } from '../../services/hds/src/app.js';
import { setLogSink } from '../../services/hds/src/log.js';
import * as vc from '../../src/lib/vaultCrypto.js';
import * as dc from '../../src/lib/dossierCrypto.js';
import { SHARE_CONSENT_VERSION_CR01, SHARE_CONSENT_VERSION_PROPOSED } from '../../src/config/legal-drafts.js';

const HOST = '127.0.0.1'; const PORT = 55434; const USER = 'ada_test';
const DB = 'ada_hds_cr01share_test';
const url = (/** @type {string} */ db) => `postgresql://${USER}@${HOST}:${PORT}/${db}`;
const ORIGIN = 'http://127.0.0.1:5173';
const V2 = SHARE_CONSENT_VERSION_CR01; const V1 = SHARE_CONSENT_VERSION_PROPOSED;
const pair = generateTicketKeyPair();
const key = /** @type {import('node:crypto').KeyObject} */ (parseTicketPrivateKey(pair.privateKeyB64));
const FUTURE = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);

let reachable = false;
try { execFileSync('psql', [url('postgres'), '-Atc', 'SELECT 1'], { stdio: 'pipe', timeout: 5000 }); reachable = true; } catch { reachable = false; }

const sign = (/** @type {any} */ who) => signHdsTicket(who, { privateKey: key, kid: 'k1' }).ticket;
const cit = (/** @type {string} */ sub) => sign({ sub, typ: 'citizen', caps: ['citizen.shared_dossier', 'citizen.vault', 'vault.write'] });
const pro = (/** @type {string} */ sub, /** @type {string} */ str, role = 'PRO') => sign({ sub, typ: 'pro', caps: ['citizen.shared_dossier', 'pro.referrals'], str, role });
/** @param {string} base @param {string} method @param {string} p @param {{ t?: string, body?: any }} [o] */
async function call(base, method, p, o = {}) {
  const res = await fetch(`${base}${p}`, { method, headers: { ...(o.t ? { Authorization: `Bearer ${o.t}` } : {}), Origin: ORIGIN, ...(o.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: o.body !== undefined ? JSON.stringify(o.body) : undefined });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const pdf = (/** @type {string} */ s) => new TextEncoder().encode(`%PDF-1.4\n${s}\n%%EOF`);

describe.skipIf(!reachable)('CR-01 D-15: share consent v2 — purpose, sections, end date, separate health box (HDS service, real DB)', () => {
  /** @type {import('pg').Pool} */ let pool; /** @type {http.Server[]} */ const servers = [];
  /** @type {string} */ let v2; /** @type {string} */ let v1;
  const P = 'citizen-cr01-share'; const S1 = 'struct-cr01-one'; const S2 = 'struct-cr01-two'; const A1 = 'pro-cr01-admin-1'; const A2 = 'pro-cr01-admin-2';
  /** @type {Record<string, CryptoKey>} */ const orgKeys = {};
  /** @type {string} */ let dossierId; /** @type {Uint8Array} */ let dossierRaw;
  const serve = async (/** @type {string} */ version) => {
    const cfg = loadConfig({ DATABASE_URL: url(DB), ALLOWED_ORIGIN: ORIGIN, HDS_DATA_KEYS: `k1:${'5a'.repeat(32)}`, HDS_TICKET_PUBLIC_KEYS: `k1:${pair.publicKeyB64}`, PORT: '4522', HDS_SHARE_CONSENT_VERSION: version });
    const server = http.createServer(createApp({ pool, cfg }));
    await new Promise((r) => { server.listen(0, HOST, () => r(undefined)); });
    servers.push(server);
    return `http://${HOST}:${/** @type {any} */ (server.address()).port}`;
  };
  const one = async (/** @type {string} */ q, /** @type {any[]} */ a = []) => (await pool.query(q, a)).rows[0];

  beforeAll(async () => {
    execFileSync('psql', [url('postgres'), '-qc', `DROP DATABASE IF EXISTS ${DB}`], { stdio: 'pipe' });
    execFileSync('psql', [url('postgres'), '-qc', `CREATE DATABASE ${DB}`], { stdio: 'pipe' });
    pool = createPool(url(DB));
    expect(await migrate(pool)).toEqual(['0001_hds_init.sql', '0002_hds_r4_sharing.sql', '0003_hds_r11_casework.sql', '0004_hds_r11_case_documents.sql', '0005_hds_cr01_share_scope.sql']);
    setLogSink(() => {});
    v2 = await serve(V2); v1 = await serve(V1);
    for (const [m, s] of [[A1, S1], [A2, S2]]) {
      const k = await dc.createMemberKeyring(`phrase pro ${m}`, 600000);
      expect((await call(v2, 'PUT', '/v1/pro/member-key', { t: pro(m, s), body: { publicJwk: k.publicJwk, keyring: k.keyring } })).status).toBe(201);
      const st = await call(v2, 'GET', '/v1/pro/keys', { t: pro(m, s, 'STRUCTURE_ADMIN') });
      const ok = await dc.createOrgKey([{ memberRef: m, publicJwk: st.body.member.publicJwk }]);
      expect((await call(v2, 'POST', '/v1/pro/org-keys', { t: pro(m, s, 'STRUCTURE_ADMIN'), body: { kid: ok.kid, publicJwk: ok.publicJwk, wraps: ok.wraps } })).status).toBe(201);
      orgKeys[s] = await dc.importPrivateJwk(ok.privateJwk);
    }
    const k = await vc.createKeyring('phrase secrète CR01 personne');
    expect((await call(v2, 'PUT', '/v1/vault/keyring', { t: cit(P), body: { keyring: k.keyring } })).status).toBe(201);
    const made = await dc.createDossier(k.vaultKey, { title: 'Dossier logement', summary: 'synthétique' });
    dossierRaw = made.raw;
    dossierId = (await call(v2, 'POST', '/v1/dossiers', { t: cit(P), body: made.body })).body.id;
    const file = await vc.encryptDocument(made.key, { bytes: pdf('attestation'), name: 'attestation.pdf', category: 'autre', type: 'application/pdf' });
    expect((await call(v2, 'POST', `/v1/dossiers/${dossierId}/files`, { t: cit(P), body: { ...file, keyEpoch: 1 } })).status).toBe(201);
  }, 120000);
  afterAll(async () => {
    for (const s of servers) await new Promise((r) => { s.close(() => r(undefined)); });
    if (pool) await pool.end();
    setLogSink((l) => process.stdout.write(`${l}\n`));
    try { execFileSync('psql', [url('postgres'), '-qc', `DROP DATABASE IF EXISTS ${DB}`], { stdio: 'pipe' }); } catch { /* cleanup */ }
  });

  const wrapped = async (/** @type {string} */ base, /** @type {string} */ s) => dc.wrapForOrg(dossierRaw, (await call(base, 'GET', `/v1/orgs/${s}/public-key`, { t: cit(P) })).body);

  it('the switch: a service announcing v1 asks no scope and stores none; v2 announces the closed lists', async () => {
    expect((await call(v1, 'GET', '/v1/dossiers', { t: cit(P) })).body).toMatchObject({ shareConsentVersion: V1, shareScope: null });
    expect((await call(v2, 'GET', '/v1/dossiers', { t: cit(P) })).body).toMatchObject({ shareConsentVersion: V2,
      shareScope: { purposes: ['ACCOMPANIMENT', 'RIGHTS_APPLICATION', 'HOUSING', 'ORIENTATION'], sections: ['SUMMARY', 'DOCUMENTS', 'HEALTH'] } });
    // a v1 consent is refused by the v2 service (a material change asks a new consent) and the v2 one by the v1 service
    expect((await call(v2, 'POST', `/v1/dossiers/${dossierId}/grants`, { t: cit(P), body: { structureId: S1, wrappedKey: await wrapped(v2, S1), keyEpoch: 1, consent: { explicit: true, version: V1 } } })).body.error).toBe('SHARE_CONSENT_REQUIRED');
    const r = await call(v1, 'POST', `/v1/dossiers/${dossierId}/grants`, { t: cit(P), body: { structureId: S1, wrappedKey: await wrapped(v1, S1), keyEpoch: 1, consent: { explicit: true, version: V1 } } });
    expect(r.status).toBe(200);
    expect(await one('SELECT share_purpose, shared_sections, health_consent_at, consent_version, expires_at FROM hds.dossier_grant WHERE dossier_id = $1 AND structure_id = $2', [dossierId, S1]))
      .toEqual({ share_purpose: null, shared_sections: null, health_consent_at: null, consent_version: V1, expires_at: null });
    expect(await one("SELECT scope FROM hds.consent_record WHERE object_id = $1 AND structure_id = $2 AND purpose = 'dossier_share'", [dossierId, S1])).toEqual({ scope: null });
    // a v1 grant keeps serving the documents (unchanged behaviour)
    expect((await call(v2, 'GET', `/v1/dossiers/${dossierId}`, { t: pro(A1, S1) })).body.files).toHaveLength(1);
  });

  it('v2: purpose, sections and end date required; HEALTH never without the separate box', async () => {
    const wk = await wrapped(v2, S2);
    const grant = (/** @type {any} */ extra) => call(v2, 'POST', `/v1/dossiers/${dossierId}/grants`, { t: cit(P), body: { structureId: S2, wrappedKey: wk, keyEpoch: 1, consent: { explicit: true, version: V2 }, ...extra } });
    expect((await grant({ expiresAt: FUTURE })).body.error).toBe('SHARE_PURPOSE_REQUIRED');
    expect((await grant({ expiresAt: FUTURE, scope: { purpose: 'MARKETING', sections: ['SUMMARY'] } })).body.error).toBe('SHARE_PURPOSE_REQUIRED');
    expect((await grant({ expiresAt: FUTURE, scope: { purpose: 'HOUSING', sections: ['DOCUMENTS'] } })).body.error).toBe('SHARE_SECTIONS_INVALID');   // SUMMARY is always shared
    expect((await grant({ expiresAt: FUTURE, scope: { purpose: 'HOUSING', sections: ['SUMMARY', 'NOTES'] } })).body.error).toBe('SHARE_SECTIONS_INVALID');
    expect((await grant({ scope: { purpose: 'HOUSING', sections: ['SUMMARY'] } })).body.error).toBe('SHARE_END_REQUIRED');
    expect((await grant({ expiresAt: '2001-01-01', scope: { purpose: 'HOUSING', sections: ['SUMMARY'] } })).body.error).toBe('INVALID_DATE');
    expect((await grant({ expiresAt: FUTURE, scope: { purpose: 'HOUSING', sections: ['SUMMARY', 'DOCUMENTS', 'HEALTH'] } })).body.error).toBe('SHARE_HEALTH_CONSENT_REQUIRED');
    expect((await grant({ expiresAt: FUTURE, consent: { explicit: true, version: V2, health: 'yes' }, scope: { purpose: 'HOUSING', sections: ['SUMMARY', 'HEALTH'] } })).body.error).toBe('SHARE_HEALTH_CONSENT_REQUIRED');
    expect((await call(v2, 'GET', `/v1/dossiers/${dossierId}`, { t: pro(A2, S2) })).status).toBe(404);   // nothing granted by the refusals
    // SUMMARY only: the organisation reads the dossier text, never the person's documents
    const ok = await grant({ expiresAt: FUTURE, scope: { purpose: 'HOUSING', sections: ['SUMMARY'] } });
    expect(ok.body).toMatchObject({ active: true, sharePurpose: 'HOUSING', sections: ['SUMMARY'] });
    const seen = await call(v2, 'GET', `/v1/dossiers/${dossierId}`, { t: pro(A2, S2) });
    expect(seen.body).toMatchObject({ sharePurpose: 'HOUSING', sections: ['SUMMARY'], files: [] });
    const gk = await dc.openGrantKey(orgKeys[S2], seen.body.wrappedKey);
    expect((await dc.decryptContent(gk.key, seen.body.content)).title).toBe('Dossier logement');
    const fileId = (await call(v2, 'GET', `/v1/dossiers/${dossierId}`, { t: cit(P) })).body.files[0].id;
    expect((await call(v2, 'GET', `/v1/dossiers/${dossierId}/files/${fileId}/content`, { t: pro(A2, S2) })).status).toBe(404);
    expect((await call(v2, 'GET', '/v1/pro/dossiers', { t: pro(A2, S2) })).body.dossiers[0]).toMatchObject({ sharePurpose: 'HOUSING', sections: ['SUMMARY'] });
    // renewed with documents and health data, with the separate box: the earlier consent is withdrawn, two new rows carry the scope
    const full = await grant({ expiresAt: FUTURE, consent: { explicit: true, version: V2, health: true }, scope: { purpose: 'RIGHTS_APPLICATION', sections: ['HEALTH', 'SUMMARY', 'DOCUMENTS'] } });
    expect(full.body.sections).toEqual(['SUMMARY', 'DOCUMENTS', 'HEALTH']);
    expect((await call(v2, 'GET', `/v1/dossiers/${dossierId}`, { t: pro(A2, S2) })).body.files).toHaveLength(1);
    expect((await call(v2, 'GET', `/v1/dossiers/${dossierId}/files/${fileId}/content`, { t: pro(A2, S2) })).status).toBe(200);
    const g = await one('SELECT share_purpose, shared_sections, health_consent_at IS NOT NULL AS h, consent_version, expires_at IS NOT NULL AS e FROM hds.dossier_grant WHERE dossier_id = $1 AND structure_id = $2', [dossierId, S2]);
    expect(g).toEqual({ share_purpose: 'RIGHTS_APPLICATION', shared_sections: ['SUMMARY', 'DOCUMENTS', 'HEALTH'], h: true, consent_version: V2, e: true });
    const rows = (await pool.query('SELECT purpose, text_version, scope, withdrawn_at IS NOT NULL AS w FROM hds.consent_record WHERE object_id = $1 AND structure_id = $2 ORDER BY given_at, purpose', [dossierId, S2])).rows;
    expect(rows.map((r) => [r.purpose, r.w])).toEqual([['dossier_share', true], ['dossier_share', false], ['dossier_share_health', false]]);
    expect(rows[1]).toMatchObject({ text_version: V2, scope: { purpose: 'RIGHTS_APPLICATION', sections: ['SUMMARY', 'DOCUMENTS', 'HEALTH'], until: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) } });
    expect(JSON.stringify(rows)).not.toMatch(/Dossier logement|synthétique|attestation/);   // codes and a date only
    // the export carries the scope of each consent
    expect((await call(v2, 'GET', '/v1/vault/export', { t: cit(P) })).body.consents.filter((/** @type {any} */ c) => c.structureId === S2 && c.scope).length).toBe(3);
  });

  it('the database refuses a HEALTH section without the health consent date, and a scope without a purpose', async () => {
    await expect(pool.query('UPDATE hds.dossier_grant SET health_consent_at = NULL WHERE dossier_id = $1 AND structure_id = $2', [dossierId, S2])).rejects.toMatchObject({ code: '23514' });
    await expect(pool.query("UPDATE hds.dossier_grant SET shared_sections = ARRAY['SUMMARY', 'HEALTH'] WHERE dossier_id = $1 AND structure_id = $2", [dossierId, S1])).rejects.toMatchObject({ code: '23514' });
    await expect(pool.query("UPDATE hds.dossier_grant SET shared_sections = ARRAY['DOCUMENTS'], share_purpose = 'HOUSING' WHERE dossier_id = $1 AND structure_id = $2", [dossierId, S1])).rejects.toMatchObject({ code: '23514' });
  });

  it('a revocation withdraws both consents; a referral accepted under v2 needs the same scope', async () => {
    expect((await call(v2, 'DELETE', `/v1/dossiers/${dossierId}/grants`, { t: cit(P), body: { structureId: S2 } })).body).toMatchObject({ active: false });
    expect((await one("SELECT count(*)::int AS n FROM hds.consent_record WHERE object_id = $1 AND structure_id = $2 AND withdrawn_at IS NULL", [dossierId, S2])).n).toBe(0);
    // S1 (a v1 grant) proposes the dossier to S2; the person must give the v2 scope to accept
    const seen = await call(v2, 'GET', `/v1/dossiers/${dossierId}`, { t: pro(A1, S1) });
    const gk = await dc.openGrantKey(orgKeys[S1], seen.body.wrappedKey);
    const to = await call(v2, 'GET', `/v1/orgs/${S2}/public-key`, { t: pro(A1, S1) });
    expect((await call(v2, 'POST', `/v1/dossiers/${dossierId}/referrals`, { t: pro(A1, S1), body: { toStructureId: S2, referralRef: 'referral-cr01-0001', wrappedKey: await dc.wrapForOrg(gk.raw, to.body), keyEpoch: 1 } })).status).toBe(201);
    expect(await one('SELECT status, share_purpose, shared_sections, health_consent_at FROM hds.dossier_grant WHERE dossier_id = $1 AND structure_id = $2', [dossierId, S2]))
      .toEqual({ status: 'pending_citizen', share_purpose: null, shared_sections: null, health_consent_at: null });   // the earlier scope never carries over
    const answer = (/** @type {any} */ extra) => call(v2, 'POST', `/v1/dossiers/${dossierId}/referral-answer`, { t: cit(P), body: { structureId: S2, accept: true, consent: { explicit: true, version: V2 }, ...extra } });
    expect((await answer({})).body.error).toBe('SHARE_PURPOSE_REQUIRED');
    expect((await answer({ expiresAt: FUTURE, scope: { purpose: 'ORIENTATION', sections: ['SUMMARY', 'HEALTH'] } })).body.error).toBe('SHARE_HEALTH_CONSENT_REQUIRED');
    expect((await answer({ expiresAt: FUTURE, scope: { purpose: 'ORIENTATION', sections: ['SUMMARY'] } })).body).toMatchObject({ status: 'active' });
    expect(await one('SELECT share_purpose, shared_sections, expires_at IS NOT NULL AS e FROM hds.dossier_grant WHERE dossier_id = $1 AND structure_id = $2', [dossierId, S2]))
      .toEqual({ share_purpose: 'ORIENTATION', shared_sections: ['SUMMARY'], e: true });
    expect((await call(v2, 'GET', `/v1/dossiers/${dossierId}`, { t: pro(A2, S2) })).body.files).toEqual([]);
  });

  it('rollback of 0005: v2 grants withdrawn (re-key signalled), health consents deleted, v1 grants kept; the migration applies again', async () => {
    await pool.query(fs.readFileSync('services/hds/migrations/rollback/0005_hds_cr01_share_scope.down.sql', 'utf8'));
    expect(await one('SELECT status FROM hds.dossier_grant WHERE dossier_id = $1 AND structure_id = $2', [dossierId, S2])).toEqual({ status: 'revoked' });
    expect(await one('SELECT status FROM hds.dossier_grant WHERE dossier_id = $1 AND structure_id = $2', [dossierId, S1])).toEqual({ status: 'active' });
    expect((await one("SELECT count(*)::int AS n FROM hds.access_event WHERE object_id = $1 AND action = 'DOSSIER_REKEY_REQUIRED'", [dossierId])).n).toBeGreaterThanOrEqual(1);
    expect((await one("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema = 'hds' AND table_name = 'dossier_grant' AND column_name = 'shared_sections'")).n).toBe(0);
    expect(await migrate(pool)).toEqual(['0005_hds_cr01_share_scope.sql']);
  });
});
