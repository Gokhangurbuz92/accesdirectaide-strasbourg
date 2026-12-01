// @ts-nocheck
/**
 * R11 phase C — WHERE the body of an individual case document lives (directive 01 §7.4, §10; HDS matrix row 12: « port notes/reports to the HDS service
 * before any ESSMS opening »). It follows the case-work narrative modes (api/_services/casework-narrative.js):
 *
 *   « sealed-row » (LAB, synthetic data only)  the canonical bytes are sealed by ADA (data-keys envelope, purpose case-note, context casedoc:<case>:<version>)
 *                                               and stored in the ProtectedStore (lab driver); ProCaseDocumentVersion keeps the key + SHA-256 + size.
 *   « hds » (deployed, module ported, gateway)  the main application NEVER receives a body: the browser writes it at the HDS service
 *                                               (services/hds/src/documents.js, ticket bound to the case); at finalisation the main API asks the service
 *                                               (system ticket, identifiers only) to FREEZE the body and return its SHA-256 and size — the key stored
 *                                               here is « hdsdoc/<versionId> », never content.
 *   « refused »                                  nothing is read or written (503).
 */
import crypto from 'node:crypto';
import { openBuffer, sealBuffer } from '../lib/data-keys.js';
import { protectedStore as defaultStore } from '../lib/protected-store/index.js';
import { narrativeState } from './casework-narrative.js';

export const HDS_KEY_PREFIX = 'hdsdoc/';
export const BODY_MIME = 'application/json';
export const MAX_BODY_BYTES = 400_000;
export const sha256Hex = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const ctxOf = (caseId, versionId) => ({ purpose: 'case-note', context: `casedoc:${caseId}:${versionId}` });

export const bodyMode = (env = process.env) => narrativeState(env).mode;
export const isHdsKey = (key) => String(key || '').startsWith(HDS_KEY_PREFIX);

/** LAB: seal and store; returns { key, sha256, byteLength } of the CLEAR canonical bytes (what the person can verify) */
export async function putBody(caseId, versionId, bytes, deps = {}) {
  const store = deps.store || defaultStore;
  const buf = Buffer.from(bytes);
  if (buf.length > MAX_BODY_BYTES) { const e = new Error('BODY_TOO_LARGE'); e.code = 'BODY_TOO_LARGE'; throw e; }
  const key = await store.upload(sealBuffer(buf, ctxOf(caseId, versionId)), 'application/octet-stream');
  return { key, sha256: sha256Hex(buf), byteLength: buf.length };
}

/** LAB: read and open (a key of another case or version never opens: the AAD binds it) */
export async function getBody(caseId, versionId, key, deps = {}) {
  const store = deps.store || defaultStore;
  if (isHdsKey(key)) { const e = new Error('BODY_AT_HDS'); e.code = 'BODY_AT_HDS'; throw e; }
  return openBuffer(await store.download(key), ctxOf(caseId, versionId));
}

export async function deleteBody(key, deps = {}) {
  if (!key || isHdsKey(key)) return;
  const store = deps.store || defaultStore;
  await store.delete(key).catch(() => {});
}

/** hds: freeze the draft body at the service and get its identity (system ticket; identifiers in, hash and size out) */
export async function freezeAtHds(q, deps = {}) {
  const { freezeCaseDocument } = deps.hdsInternal || (await import('../lib/hds-internal.js'));
  return freezeCaseDocument(q, { env: deps.env });
}
/** hds: the SHA-256 of the body the service holds now (verification; tamper check) */
export async function verifyAtHds(q, deps = {}) {
  const { verifyCaseDocument } = deps.hdsInternal || (await import('../lib/hds-internal.js'));
  return verifyCaseDocument(q, { env: deps.env });
}
