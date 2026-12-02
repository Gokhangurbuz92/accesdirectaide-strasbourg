/**
 * Key rotation for server-side envelope encryption (api/lib/data-keys.ts).
 * Every record has its own data key (DEK); the master key only WRAPS DEKs. Rotation = promote a new primary ADA_ENCRYPTION_KEY, keep the old one in
 * ADA_ENCRYPTION_KEY_PREVIOUS (decrypt-only), re-wrap every DEK with the primary, check that NOTHING is still wrapped by the old key (rotationStatus), and only then
 * retire the old key. Payloads are never decrypted to disk nor re-encrypted.
 *
 * PKG-5 coverage (was: dossier-thread messages only):
 *   text columns  SharedDossierMessage.body, ProCaseNote.bodyEncrypted, Referral.messageEncrypted / responseMessageEncrypted / outcomeCitizenSummary (G10), ProCase.outcomeCitizenSummary (G10), ReferralMessage.bodyEncrypted (0048), CitizenDocument.filenameEncrypted,
 *                 RdvMessageAttachment.filenameEncrypted, SharedDiagnostic.results._files[].filenameEncrypted, DSRRequest.reviewOutcome.extractEncrypted
 *   blobs         CitizenDocument (Mon Coffre), RdvMessageAttachment (message attachments), SharedDiagnostic.results._files[] (dossier documents),
 *                 ProCaseDocumentVersion bodies in the ProtectedStore (R11-H AUD-021: drafts re-wrapped; R12 0070: finalised ones re-keyed under
 *                 ada.key_rotation — rekeyFinalisedDocumentBody; refused and counted `failed` on a database without 0070)
 * Text: compare-and-set UPDATE on the old value (a concurrent writer or a second run cannot clobber data).
 * Blob: download -> rewrapBuffer -> upload as a NEW object -> compare-and-set the row's storage key -> delete the old object AFTER the switch. An interruption leaves
 *   either the old pointer (the old object is intact and still readable with the previous key) or the new pointer (the new object is complete); at worst an
 *   unreferenced object remains, reported in stats.orphans for cleanup. Re-running resumes: rows already on the primary key are skipped.
 * Dry-run by default; `apply` is explicit. Counters only — never a value, a key or a plaintext.
 *
 * Launch-readiness item 61: values and buffers of the older v1 format (api/lib/crypto.ts: the master key itself, no key id — appointment conversation messages,
 * appointment contact snapshots, dossier-thread messages and files written before RC5) were left out (« legacy »), so promoting a new key made them unreadable
 * while the status said « safe to retire ». They are now re-encrypted with the primary key in memory (same v1 format, compare-and-set) and counted: the old key
 * may be retired only when no v1 value or buffer still needs it. A v1 value no key of the ring opens is reported apart (unreadableLegacy): it was already
 * unreadable, retiring a key does not change it.
 */
import { and, asc, eq, gt, sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { SharedDiagnostic, SharedDossierMessage } from '../../src/db/schema.js';
import { isSealedJson } from '../../src/db/sealed-json.js';
import { SITUATION_SEAL } from '../lib/situation-codec.js';
import crypto from 'node:crypto';
import { currentKeyId, isPrimaryKeyId, keyIdOf, needsRewrap, openBuffer, openText, purposeOfSealed, rewrapBuffer, rewrapText } from '../lib/data-keys.js';
import { bufferKeyIndex, isV1Text, reencryptBuffer, reencryptV1, v1KeyIndex } from '../lib/crypto.js';
import { storage as defaultStorage } from '../lib/storage.js';
import { protectedStore as defaultProtectedStore } from '../lib/protected-store/index.js';
import { appointmentGuestSchema, caseworkSchemaInstalled, readReferralChainSchema, supportTicketSchemaInstalled } from '../_utils/schema-features.js';

/** @param {{ apply?: boolean, batch?: number }} [options] */
export async function rewrapMessages({ apply = false, batch = 200 } = {}) {
  const stats = { primaryKeyId: currentKeyId(), scanned: 0, needing: 0, updated: 0, skippedConcurrent: 0, failed: 0, apply };
  let last = '';
  for (;;) {
    const rows = await defaultDb.select({ id: SharedDossierMessage.id, threadId: SharedDossierMessage.threadId, body: SharedDossierMessage.body })
      .from(SharedDossierMessage).where(gt(SharedDossierMessage.id, last)).orderBy(asc(SharedDossierMessage.id)).limit(batch);
    if (!rows.length) break;
    for (const row of rows) {
      last = row.id;
      stats.scanned += 1;
      if (!needsRewrap(row.body)) continue;
      stats.needing += 1;
      if (!apply) continue;
      try {
        const next = rewrapText(row.body, { purpose: 'dossier-message', context: `thread:${row.threadId}` });
        const done = await defaultDb.update(SharedDossierMessage).set({ body: next }).where(and(eq(SharedDossierMessage.id, row.id), eq(SharedDossierMessage.body, row.body))).returning({ id: SharedDossierMessage.id });
        if (done.length) stats.updated += 1; else stats.skippedConcurrent += 1;
      } catch {
        stats.failed += 1;                                   // never log the value
      }
    }
  }
  return stats;
}

/**
 * @typedef {import('../lib/data-keys.js').Purpose} Purpose
 * @typedef {{ table: string, idCol: string, col: string, purpose: Purpose, purposeOf?: (row: any) => Purpose, ctx: (row: any) => string, select: string, appendOnly?: boolean }} TextColumn
 */
/**
 * R12 P8-SEL: an orientation basket's value is sealed « orientation-basket » (RESOURCE / INDIVIDUAL, or a PROTECTED basket backfilled by 0071 until its next
 * write) or « case-note » (PROTECTED): the envelope says which (api/lib/data-keys.ts purposeOfSealed), so the re-wrap keeps it. @param {string} value @returns {Purpose}
 */
const basketPurpose = (value) => (purposeOfSealed(value) === 'case-note' ? 'case-note' : 'orientation-basket');
/** @type {TextColumn[]} */
const TEXT_COLUMNS = [
  { table: 'SharedDossierMessage', idCol: 'id', col: 'body', purpose: 'dossier-message', ctx: (r) => `thread:${r.threadId}`, select: '"threadId"' },
  { table: 'ProCaseNote', idCol: 'id', col: 'bodyEncrypted', purpose: 'case-note', ctx: (r) => `case:${r.caseId}`, select: '"caseId"' },
  { table: 'Referral', idCol: 'id', col: 'messageEncrypted', purpose: 'referral-message', ctx: (r) => `referral:${r.id}`, select: '1 AS one' },
  { table: 'Referral', idCol: 'id', col: 'responseMessageEncrypted', purpose: 'referral-message', ctx: (r) => `referral:${r.id}`, select: '1 AS one' },
  // G10: the outcome messages written for the person, sealed since G10 (a value written in clear before is not a v2 value: skipped, nothing depends on a key)
  { table: 'Referral', idCol: 'id', col: 'outcomeCitizenSummary', purpose: 'referral-message', ctx: (r) => `referral:${r.id}`, select: '1 AS one' },
  { table: 'ProCase', idCol: 'id', col: 'outcomeCitizenSummary', purpose: 'case-note', ctx: (r) => `case:${r.id}`, select: '1 AS one' },
  { table: 'CitizenDocument', idCol: 'id', col: 'filenameEncrypted', purpose: 'coffre-filename', ctx: (r) => `coffre:${r.userId}:${r.id}`, select: '"userId"' },
  { table: 'RdvMessageAttachment', idCol: 'id', col: 'filenameEncrypted', purpose: 'message-attachment-name', ctx: (r) => `rdvatt:${r.conversationId}:${r.id}`, select: '"conversationId"' },
  // PKG-5 batch 2: support requests (message + optional contact) and assisted ownership-recovery addresses
  { table: 'SupportRequest', idCol: 'id', col: 'messageEncrypted', purpose: 'support-request', ctx: (r) => `support:${r.id}`, select: '1 AS one' },
  { table: 'SupportRequest', idCol: 'id', col: 'contactEncrypted', purpose: 'support-request', ctx: (r) => `support-contact:${r.id}`, select: '1 AS one' },
  { table: 'OwnershipRecoveryCase', idCol: 'id', col: 'newEmailEncrypted', purpose: 'ownership-recovery', ctx: (r) => `recovery:${r.id}`, select: '1 AS one' },
  // launch-readiness item 66: the pending new address of an e-mail change
  { table: 'EmailChangeRequest', idCol: 'id', col: 'newEmailEncrypted', purpose: 'email-change', ctx: (r) => `email-change:${r.id}`, select: '1 AS one' },
  // R11 / N04: a browser's web push subscription (its push-service address and keys)
  { table: 'PushSubscription', idCol: 'id', col: 'subscriptionEncrypted', purpose: 'push-subscription', ctx: (r) => `push:${r.userId}:${r.id}`, select: '"userId"' },
  // R18 (R31): the label and reasons of a professional's orientation basket. R12 P8-SEL (0071): a PROTECTED basket is sealed by the protected-record
  // mechanism (purpose « case-note », same context): the purpose is read from each value's envelope (basketPurpose)
  { table: 'ProOrientationBasket', idCol: 'id', col: 'privateEncrypted', purpose: 'orientation-basket', purposeOf: (r) => basketPurpose(r.v), ctx: (r) => `basket:${r.id}`, select: '1 AS one' },
];
/**
 * M2 add-on / B01: the history of the referral texts (drizzle/0048). Added ONLY when the database has the table (api/_utils/schema-features.js), so the
 * rotation keeps working before the migration; sealed like Referral.messageEncrypted (context « referral:<referralId> »).
 * @type {TextColumn}
 */
const REFERRAL_MESSAGE_COLUMN = { table: 'ReferralMessage', idCol: 'id', col: 'bodyEncrypted', purpose: 'referral-message', ctx: (r) => `referral:${r.referralId}`, select: '"referralId"' };
/**
 * R11 phase B — the sealed columns of the case work (drizzle/0066; seal purpose « case-note », context « case:<caseId> »), added ONLY when the database has
 * the 0066 tables. ProTask is mutable and is re-wrapped like the others. ProCaseContact and ProCaseGoal are APPEND-ONLY ledgers (`appendOnly`): since
 * migration 0067 their sealed columns are re-wrapped through rewrapAppendOnlySealed (below) — the plaintext is checked unchanged in the application, then
 * the UPDATE runs in a transaction that sets ada.key_rotation = 'on', the only UPDATE the trigger ada_append_only_sealed_rewrap lets through (sealed columns
 * only, sealed value to sealed value). On a database without 0067 the trigger is still ada_append_only: the re-wrap is refused and counted as `failed`, so
 * the status never says « safe to retire » there (fail closed).
 * @type {TextColumn[]}
 */
const CASEWORK_COLUMNS = [
  // R11-X §7.5 / §7.6 (api/_services/case-review.js): a meeting's preparation pack and a supervision excerpt are sealed under their OWN context
  // (meeting:<taskId> / supervision:<taskId>), so they never open with the case key context and are re-wrapped with that context here
  { table: 'ProTask', idCol: 'id', col: 'detailSealed', purpose: 'case-note', ctx: (r) => (r.taskTypeCode === 'SYNTHESIS_MEETING' ? `meeting:${r.id}` : r.taskTypeCode === 'SUPERVISION_REQUEST' ? `supervision:${r.id}` : `case:${r.caseId}`), select: '"caseId", "taskTypeCode"' },
  { table: 'ProCaseContact', idCol: 'id', col: 'summarySealed', purpose: 'case-note', ctx: (r) => `case:${r.caseId}`, select: '"caseId"', appendOnly: true },
  { table: 'ProCaseGoal', idCol: 'id', col: 'labelSealed', purpose: 'case-note', ctx: (r) => `case:${r.caseId}`, select: '"caseId"', appendOnly: true },
  { table: 'ProCaseGoal', idCol: 'id', col: 'citizenCommentSealed', purpose: 'case-note', ctx: (r) => `case:${r.caseId}`, select: '"caseId"', appendOnly: true },
];
/**
 * R11 phase D: the sealed texts of the appointment request actions (drizzle/0066 AppointmentRequestAction, written by api/_services/rdv-request-actions.js
 * through pro-protected-records.js sealRequestText). Added ONLY when the database has 0066 (caseworkSchemaInstalled). APPEND-ONLY: re-wrapped like the
 * ledgers above (0067), refused and counted as `failed` on a database without 0067.
 * @type {TextColumn[]}
 */
const REQUEST_ACTION_COLUMNS = [
  { table: 'AppointmentRequestAction', idCol: 'id', col: 'citizenExtraSealed', purpose: 'case-note', ctx: (r) => `rdv-request:${r.appointmentId}`, select: '"appointmentId"', appendOnly: true },
  { table: 'AppointmentRequestAction', idCol: 'id', col: 'internalNoteSealed', purpose: 'case-note', ctx: (r) => `rdv-request:${r.appointmentId}`, select: '"appointmentId"', appendOnly: true },
];
/**
 * R11 (0067): the support thread (SupportMessage.bodySealed, append-only, purpose « support-request », context « support-message:<requestId> »). Added ONLY
 * when the database has 0067 (supportTicketSchemaInstalled).
 * @type {TextColumn[]}
 */
const SUPPORT_THREAD_COLUMNS = [
  { table: 'SupportMessage', idCol: 'id', col: 'bodySealed', purpose: 'support-request', ctx: (r) => `support-message:${r.requestId}`, select: '"requestId"', appendOnly: true },
];

export const APPEND_ONLY_REWRAP_GUC = 'ada.key_rotation';
/**
 * R11 (0067) — the narrowly-scoped re-wrap of ONE sealed value of an append-only ledger. Refused (throws, nothing written) unless both envelopes open to
 * the SAME plaintext with the column's purpose and context; then, in one transaction, SET LOCAL ada.key_rotation = 'on' and a compare-and-set UPDATE of
 * that column only. The database trigger refuses anything else (another column, a NULL or unsealed value, no GUC). Returns true when the row was updated,
 * false when a concurrent writer changed it first. Never logs a value.
 * @param {any} db @param {{ table: string, idCol: string, col: string, purpose: Purpose }} c @param {string} id @param {string} oldValue @param {string} nextValue @param {string} context
 */
export async function rewrapAppendOnlySealed(db, c, id, oldValue, nextValue, context) {
  const before = openText(oldValue, { purpose: c.purpose, context });
  const after = openText(nextValue, { purpose: c.purpose, context });
  if (before === null || after === null || before !== after) throw Object.assign(new Error('REWRAP_PLAINTEXT_MISMATCH'), { code: 'REWRAP_PLAINTEXT_MISMATCH' });
  if (typeof db?.transaction !== 'function') throw Object.assign(new Error('REWRAP_NEEDS_TRANSACTION'), { code: 'REWRAP_NEEDS_TRANSACTION' });
  return db.transaction(async (/** @type {any} */ tx) => {
    await tx.execute(sql`SELECT set_config(${APPEND_ONLY_REWRAP_GUC}, 'on', true)`);
    const done = (await tx.execute(sql`UPDATE ${q(c.table)} SET ${q(c.col)} = ${nextValue} WHERE ${q(c.idCol)} = ${id} AND ${q(c.col)} = ${oldValue} RETURNING ${q(c.idCol)}`)).rows;
    return done.length === 1;
  });
}
/**
 * R12 (0070, AUD-021 residual) — the body key of ONE finalised LAB case-document version, switched in one transaction that sets ada.key_rotation = 'on':
 * the only UPDATE the trigger ada_document_version_freeze_rekey lets through on a finalised version (the body key alone, LAB key to LAB key; every other
 * column identical). The caller has already checked that the new object holds the same clear bytes (SHA-256 = contentSha256). Compare-and-set on the old
 * key: true when switched, false when a concurrent writer changed it first. On a database without 0070 the 0066 trigger refuses it (throws).
 * @param {any} db @param {string} id @param {string} oldKey @param {string} newKey
 */
export async function rekeyFinalisedDocumentBody(db, id, oldKey, newKey) {
  if (typeof db?.transaction !== 'function') throw Object.assign(new Error('REWRAP_NEEDS_TRANSACTION'), { code: 'REWRAP_NEEDS_TRANSACTION' });
  return db.transaction(async (/** @type {any} */ tx) => {
    await tx.execute(sql`SELECT set_config(${APPEND_ONLY_REWRAP_GUC}, 'on', true)`);
    const done = (await tx.execute(sql`UPDATE "ProCaseDocumentVersion" SET "bodyStorageKey" = ${newKey} WHERE id = ${id} AND "bodyStorageKey" = ${oldKey} AND "finalisedAt" IS NOT NULL RETURNING id`)).rows;
    return done.length === 1;
  });
}
/** v1-only text columns (api/lib/crypto.ts encrypt): no envelope, re-encrypted with the primary key when a previous key wrote them */
const V1_TEXT_COLUMNS = [
  { table: 'RdvConversationMessage', idCol: 'id', col: 'body' },
  { table: 'ProAppointment', idCol: 'id', col: 'citizenEmailSnapshot' },
  { table: 'ProAppointment', idCol: 'id', col: 'beneficiaryName' },
  { table: 'ProAppointment', idCol: 'id', col: 'notes' },
];
/**
 * R45 (sec): the account-free booking contact of drizzle/0043 (ProAppointment.guestEmail / guestPhone, v1-sealed like the other appointment fields) was not
 * covered: on a database that has those columns, promoting a new key and retiring the old one made them unreadable while the status said « safe to retire ».
 * They are added ONLY when the database has the 0043 columns (api/_utils/schema-features.js), so the rotation keeps working on a 0042 database (Production).
 */
const V1_GUEST_COLUMNS = [
  { table: 'ProAppointment', idCol: 'id', col: 'guestEmail' },
  { table: 'ProAppointment', idCol: 'id', col: 'guestPhone' },
];
/** @type {{ table: string, purpose: Purpose, ctx: (row: any) => string, select: string }[]} */
const BLOB_TABLES = [
  { table: 'CitizenDocument', purpose: 'coffre-file', ctx: (r) => `coffre:${r.userId}:${r.id}`, select: '"userId"' },
  { table: 'RdvMessageAttachment', purpose: 'message-attachment', ctx: (r) => `rdvatt:${r.conversationId}:${r.id}`, select: '"conversationId"' },
];
const q = (/** @type {string} */ name) => sql.raw(`"${name}"`);
/** 0: nothing to do (v2 on the primary, a v1 value of the primary key, or not a v1 value) · 1: needs work · -1: a v1 value no key of the ring opens */
const legacyState = (/** @type {unknown} */ v) => { if (!isV1Text(v)) return 0; const i = v1KeyIndex(/** @type {string} */ (v)); return i === 0 ? 0 : i > 0 ? 1 : -1; };
const newStats = (/** @type {boolean} */ apply) => ({ primaryKeyId: currentKeyId(), apply, scanned: 0, needing: 0, updated: 0, skippedConcurrent: 0, failed: 0, unreadableLegacy: 0, missingBlobs: 0, frozenDocumentBodies: 0, orphans: /** @type {string[]} */ ([]), byKind: /** @type {Record<string, { needing: number, updated: number, failed: number }>} */ ({}) });
/** @param {ReturnType<typeof newStats>} s @param {string} kind @param {'needing'|'updated'|'failed'} k */
const bump = (s, kind, k) => { (s.byKind[kind] = s.byKind[kind] || { needing: 0, updated: 0, failed: 0 })[k] += 1; };

/**
 * Re-wrap EVERY encrypted value and blob still wrapped by a non-primary key.
 * @param {{ apply?: boolean, batch?: number, db?: any, storage?: any, protectedStore?: any, stopAfter?: number }} [options]  stopAfter: test hook simulating an interruption after N writes
 */
export async function rewrapAll({ apply = false, batch = 200, db = defaultDb, storage = defaultStorage, protectedStore = defaultProtectedStore, stopAfter = Infinity } = {}) {
  const s = newStats(apply); let writes = 0;
  const interrupted = () => writes >= stopAfter;
  // fail closed: when the schema cannot be read, the run counts a failure (status never says « safe to retire » on an unknown schema)
  const history = await readReferralChainSchema(db).catch(() => { s.failed += 1; bump(s, 'ReferralMessage.bodyEncrypted', 'failed'); return { messages: false }; });
  const casework = await caseworkSchemaInstalled(db).catch(() => { s.failed += 1; bump(s, 'AppointmentRequestAction', 'failed'); return false; });
  const supportThread = await supportTicketSchemaInstalled(db).catch(() => { s.failed += 1; bump(s, 'SupportMessage.bodySealed', 'failed'); return false; });
  for (const c of [...TEXT_COLUMNS, ...(history.messages ? [REFERRAL_MESSAGE_COLUMN] : []), ...(casework ? [...CASEWORK_COLUMNS, ...REQUEST_ACTION_COLUMNS] : []), ...(supportThread ? SUPPORT_THREAD_COLUMNS : [])]) {
    const kind = `${c.table}.${c.col}`; let last = '';
    for (;;) {
      if (interrupted()) return { ...s, interrupted: true };
      const rows = (await db.execute(sql`SELECT ${q(c.idCol)} AS id, ${q(c.col)} AS v, ${sql.raw(c.select)} FROM ${q(c.table)} WHERE ${q(c.idCol)} > ${last} AND ${q(c.col)} IS NOT NULL ORDER BY ${q(c.idCol)} LIMIT ${batch}`)).rows;
      if (!rows.length) break;
      for (const r of rows) {
        last = r.id; s.scanned += 1;
        const legacy = legacyState(r.v);
        if (legacy < 0) { s.unreadableLegacy += 1; continue; }
        if (!legacy && !needsRewrap(r.v)) continue;
        s.needing += 1; bump(s, kind, 'needing');
        if (!apply) continue;
        if (interrupted()) return { ...s, interrupted: true };
        try {
          const next = legacy ? reencryptV1(r.v) : rewrapText(r.v, { purpose: c.purposeOf ? c.purposeOf(r) : c.purpose, context: c.ctx(r) });
          const updated = c.appendOnly && !legacy
            ? await rewrapAppendOnlySealed(db, c, r.id, r.v, next, c.ctx(r))
            : (await db.execute(sql`UPDATE ${q(c.table)} SET ${q(c.col)} = ${next} WHERE ${q(c.idCol)} = ${r.id} AND ${q(c.col)} = ${r.v} RETURNING ${q(c.idCol)}`)).rows.length > 0;
          if (updated) { s.updated += 1; bump(s, kind, 'updated'); writes += 1; } else s.skippedConcurrent += 1;
        } catch { s.failed += 1; bump(s, kind, 'failed'); }
      }
    }
  }
  // v1-only text columns (+ the 0043 guest contact when this database has it)
  // fail closed: when the schema cannot be read, the run counts a failure (status never says « safe to retire » on an unknown schema)
  const guest = await appointmentGuestSchema(db).catch(() => { s.failed += 1; bump(s, 'ProAppointment.guest', 'failed'); return { guestBooking: false }; });
  for (const c of guest.guestBooking ? [...V1_TEXT_COLUMNS, ...V1_GUEST_COLUMNS] : V1_TEXT_COLUMNS) {
    const kind = `${c.table}.${c.col}`; let last = '';
    for (;;) {
      if (interrupted()) return { ...s, interrupted: true };
      const rows = (await db.execute(sql`SELECT ${q(c.idCol)} AS id, ${q(c.col)} AS v FROM ${q(c.table)} WHERE ${q(c.idCol)} > ${last} AND ${q(c.col)} IS NOT NULL ORDER BY ${q(c.idCol)} LIMIT ${batch}`)).rows;
      if (!rows.length) break;
      for (const r of rows) {
        last = r.id;
        if (!isV1Text(r.v)) continue;   // plain values (« Particulier », « [anonymisé] »…) are not encrypted: nothing depends on a key
        s.scanned += 1;
        const legacy = legacyState(r.v);
        if (legacy < 0) { s.unreadableLegacy += 1; continue; }
        if (!legacy) continue;
        s.needing += 1; bump(s, kind, 'needing');
        if (!apply) continue;
        if (interrupted()) return { ...s, interrupted: true };
        try {
          const next = reencryptV1(r.v);
          const done = (await db.execute(sql`UPDATE ${q(c.table)} SET ${q(c.col)} = ${next} WHERE ${q(c.idCol)} = ${r.id} AND ${q(c.col)} = ${r.v} RETURNING ${q(c.idCol)}`)).rows;
          if (done.length) { s.updated += 1; bump(s, kind, 'updated'); writes += 1; } else s.skippedConcurrent += 1;
        } catch { s.failed += 1; bump(s, kind, 'failed'); }
      }
    }
  }
  // blobs referenced by a row with a storageKey column
  for (const b of BLOB_TABLES) {
    const kind = `${b.table}.blob`; let last = '';
    for (;;) {
      if (interrupted()) return { ...s, interrupted: true };
      const rows = (await db.execute(sql`SELECT id, "storageKey" AS k, ${sql.raw(b.select)} FROM ${q(b.table)} WHERE id > ${last} ORDER BY id LIMIT ${batch}`)).rows;
      if (!rows.length) break;
      for (const r of rows) {
        last = r.id; s.scanned += 1;
        let blob;
        try { blob = await storage.download(r.k); } catch { s.missingBlobs += 1; continue; }   // nothing stored = nothing to re-wrap (reported apart from failures)
        const legacyBlob = keyIdOf(blob) === 'legacy';
        const legacyIdx = legacyBlob ? bufferKeyIndex(blob) : 0;
        if (legacyBlob && legacyIdx < 0) { s.unreadableLegacy += 1; continue; }
        if (legacyBlob ? legacyIdx === 0 : isPrimaryKeyId(keyIdOf(blob))) continue;
        s.needing += 1; bump(s, kind, 'needing');
        if (!apply) continue;
        if (interrupted()) return { ...s, interrupted: true };
        /** @type {string | null} */ let newKey = null;
        try {
          newKey = await storage.upload(legacyBlob ? reencryptBuffer(blob) : rewrapBuffer(blob, { purpose: b.purpose, context: b.ctx(r) }), 'application/octet-stream');
          const done = (await db.execute(sql`UPDATE ${q(b.table)} SET "storageKey" = ${newKey} WHERE id = ${r.id} AND "storageKey" = ${r.k} RETURNING id`)).rows;
          if (done.length) { await storage.delete(r.k).catch(() => { s.orphans.push(r.k); }); s.updated += 1; bump(s, kind, 'updated'); writes += 1; }
          else { await storage.delete(newKey).catch(() => { s.orphans.push(String(newKey)); }); s.skippedConcurrent += 1; }
        } catch { if (newKey) s.orphans.push(newKey); s.failed += 1; bump(s, kind, 'failed'); }
      }
    }
  }
  // R11-H (AUD-021): the LAB case-document bodies (ProtectedStore; sealed « case-note », context casedoc:<case>:<version> — api/_services/case-document-body.js).
  // A body at the HDS service (key hdsdoc/…) is the service's own. A DRAFT body is re-wrapped like a blob (new object, compare-and-set of the key, old
  // object deleted after the switch). A FINALISED version is frozen (0066): it is counted in frozenDocumentBodies and, since R12 0070, re-keyed the same
  // way but only after the new object is proven to hold the same clear bytes (SHA-256 = contentSha256) and through rekeyFinalisedDocumentBody (the
  // narrowly-scoped re-wrap of the 0070 trigger). On a database without 0070 the switch is refused: the new object is deleted, the row counts `failed`,
  // and the status never says « safe to retire » (fail closed).
  if (casework) {
    const kind = 'ProCaseDocumentVersion.body'; let last = '';
    for (;;) {
      if (interrupted()) return { ...s, interrupted: true };
      const rows = (await db.execute(sql`SELECT v.id, v."bodyStorageKey" AS k, v."finalisedAt" AS f, v."contentSha256" AS h, d."caseId" FROM "ProCaseDocumentVersion" v JOIN "ProCaseDocument" d ON d.id = v."documentId"
        WHERE v.id > ${last} AND v."bodyStorageKey" IS NOT NULL AND v."bodyStorageKey" NOT LIKE 'hdsdoc/%' ORDER BY v.id LIMIT ${batch}`)).rows;
      if (!rows.length) break;
      for (const r of rows) {
        last = r.id; s.scanned += 1;
        let blob;
        try { blob = await protectedStore.download(r.k); } catch (/** @type {any} */ e) {
          if (e?.code === 'PROTECTED_STORE_REFUSED') { s.failed += 1; bump(s, kind, 'failed'); } else s.missingBlobs += 1;   // a refused store is never « nothing to do »
          continue;
        }
        if (keyIdOf(blob) === 'legacy') { s.unreadableLegacy += 1; continue; }   // a body is always sealed v2 (sealBuffer); anything else was never readable here
        if (isPrimaryKeyId(keyIdOf(blob))) continue;
        s.needing += 1; bump(s, kind, 'needing');
        if (r.f) s.frozenDocumentBodies += 1;
        if (!apply) continue;
        if (interrupted()) return { ...s, interrupted: true };
        /** @type {string | null} */ let newKey = null;
        try {
          const ctx = { purpose: /** @type {const} */ ('case-note'), context: `casedoc:${r.caseId}:${r.id}` };
          const next = rewrapBuffer(blob, ctx);
          if (r.f && crypto.createHash('sha256').update(openBuffer(next, ctx)).digest('hex') !== r.h) throw Object.assign(new Error('REWRAP_CONTENT_MISMATCH'), { code: 'REWRAP_CONTENT_MISMATCH' });
          newKey = await protectedStore.upload(next, 'application/octet-stream');
          const done = r.f ? (await rekeyFinalisedDocumentBody(db, r.id, r.k, String(newKey)) ? [r.id] : [])
            : (await db.execute(sql`UPDATE "ProCaseDocumentVersion" SET "bodyStorageKey" = ${newKey} WHERE id = ${r.id} AND "bodyStorageKey" = ${r.k} AND "finalisedAt" IS NULL RETURNING id`)).rows;
          if (done.length) { await protectedStore.delete(r.k).catch(() => { s.orphans.push(r.k); }); s.updated += 1; bump(s, kind, 'updated'); writes += 1; }
          else { await protectedStore.delete(newKey).catch(() => { s.orphans.push(String(newKey)); }); s.skippedConcurrent += 1; }
        } catch {
          // the switch was refused (a database without 0070, a store error): the new object is not referenced — removed, else reported as an orphan
          if (newKey) { const k = String(newKey); await protectedStore.delete(k).catch(() => { s.orphans.push(k); }); }
          s.failed += 1; bump(s, kind, 'failed');
        }
      }
    }
  }
  // dossier documents and names inside SharedDiagnostic.results._files (one row = many files; compare-and-set on the whole _files array)
  {
    const kind = 'SharedDiagnostic._files'; let last = '';
    for (;;) {
      if (interrupted()) return { ...s, interrupted: true };
      const rows = (await db.execute(sql`SELECT id, results->'_files' AS files FROM "SharedDiagnostic" WHERE id > ${last} AND jsonb_typeof(results->'_files') = 'array' ORDER BY id LIMIT ${batch}`)).rows;
      if (!rows.length) break;
      for (const r of rows) {
        last = r.id;
        const files = Array.isArray(r.files) ? r.files : [];
        const next = []; let changed = false; const created = []; const replaced = [];
        try {
          for (const f of files) {
            s.scanned += 1;
            const ctx = `file:${r.id}:${f.id}`; const out = { ...f };
            const nameLegacy = legacyState(f.filenameEncrypted) > 0;
            const nameStale = typeof f.filenameEncrypted === 'string' && (nameLegacy || needsRewrap(f.filenameEncrypted));
            let blob = null;
            if (f.storageKey && f.encrypted === true) { try { blob = await storage.download(f.storageKey); } catch { s.missingBlobs += 1; } }
            const blobLegacy = Boolean(blob) && keyIdOf(blob) === 'legacy' && bufferKeyIndex(blob) > 0;
            const blobStale = blob && (blobLegacy || (keyIdOf(blob) !== 'legacy' && !isPrimaryKeyId(keyIdOf(blob))));
            if (!nameStale && !blobStale) { next.push(f); continue; }
            s.needing += 1; bump(s, kind, 'needing');
            if (!apply) { next.push(f); continue; }
            if (nameStale) out.filenameEncrypted = nameLegacy ? reencryptV1(f.filenameEncrypted) : rewrapText(f.filenameEncrypted, { purpose: 'dossier-filename', context: ctx });
            if (blobStale && blob) { const k = await storage.upload(blobLegacy ? reencryptBuffer(blob) : rewrapBuffer(blob, { purpose: 'dossier-file', context: ctx }), 'application/octet-stream'); created.push(k); replaced.push(f.storageKey); out.storageKey = k; }
            next.push(out); changed = true;
          }
          if (!changed) continue;
          if (interrupted()) { for (const k of created) await storage.delete(k).catch(() => s.orphans.push(k)); return { ...s, interrupted: true }; }
          const done = (await db.execute(sql`UPDATE "SharedDiagnostic" SET results = jsonb_set(results, '{_files}', ${JSON.stringify(next)}::jsonb) WHERE id = ${r.id} AND results->'_files' = ${JSON.stringify(files)}::jsonb RETURNING id`)).rows;
          if (done.length) { for (const k of replaced) await storage.delete(k).catch(() => s.orphans.push(k)); s.updated += 1; bump(s, kind, 'updated'); writes += 1; }
          else { for (const k of created) await storage.delete(k).catch(() => s.orphans.push(k)); s.skippedConcurrent += 1; }
        } catch { for (const k of created) s.orphans.push(k); s.failed += 1; bump(s, kind, 'failed'); }
      }
    }
  }
  // launch-readiness item 60: the encrypted answers of a shared dossier (SharedDiagnostic.situation = { enc: "v2:…" })
  {
    const kind = 'SharedDiagnostic.situation'; let last = '';
    for (;;) {
      if (interrupted()) return { ...s, interrupted: true };
      const rows = (await db.execute(sql`SELECT id, situation->>'enc' AS v FROM "SharedDiagnostic" WHERE id > ${last} AND jsonb_typeof(situation) = 'object' AND situation ? 'enc' ORDER BY id LIMIT ${batch}`)).rows;
      if (!rows.length) break;
      for (const r of rows) {
        last = r.id; s.scanned += 1;
        if (!needsRewrap(r.v)) continue;
        s.needing += 1; bump(s, kind, 'needing');
        if (!apply) continue;
        if (interrupted()) return { ...s, interrupted: true };
        try {
          const next = rewrapText(r.v, SITUATION_SEAL);
          const done = (await db.execute(sql`UPDATE "SharedDiagnostic" SET situation = jsonb_build_object('enc', ${next}::text) WHERE id = ${r.id} AND situation->>'enc' = ${r.v} RETURNING id`)).rows;
          if (done.length) { s.updated += 1; bump(s, kind, 'updated'); writes += 1; } else s.skippedConcurrent += 1;
        } catch { s.failed += 1; bump(s, kind, 'failed'); }
      }
    }
  }
  // the reviewer's released DSR extract (inside DSRRequest.reviewOutcome)
  {
    const kind = 'DSRRequest.reviewOutcome';
    const rows = (await db.execute(sql`SELECT id, "reviewOutcome" AS o FROM "DSRRequest" WHERE "reviewOutcome" ? 'extractEncrypted' OR "reviewOutcome"->'proposal' ? 'extractEncrypted'`)).rows;
    for (const r of rows) {
      s.scanned += 1;
      const inProposal = !r.o.extractEncrypted && r.o.proposal?.extractEncrypted;   // PKG-5: a proposed (not yet confirmed) extract
      const value = inProposal ? r.o.proposal.extractEncrypted : r.o.extractEncrypted;
      const legacy = legacyState(value);
      if (legacy < 0) { s.unreadableLegacy += 1; continue; }
      if (!legacy && !needsRewrap(value)) continue;
      s.needing += 1; bump(s, kind, 'needing');
      if (!apply) continue;
      try {
        const next = legacy ? reencryptV1(value) : rewrapText(value, { purpose: 'case-note', context: `dsr:${r.id}` });
        const o2 = inProposal ? { ...r.o, proposal: { ...r.o.proposal, extractEncrypted: next } } : { ...r.o, extractEncrypted: next };
        const done = (await db.execute(sql`UPDATE "DSRRequest" SET "reviewOutcome" = ${JSON.stringify(o2)}::jsonb WHERE id = ${r.id} AND "reviewOutcome" = ${JSON.stringify(r.o)}::jsonb RETURNING id`)).rows;
        if (done.length) { s.updated += 1; bump(s, kind, 'updated'); writes += 1; } else s.skippedConcurrent += 1;
      } catch { s.failed += 1; bump(s, kind, 'failed'); }
    }
  }
  return { ...s, interrupted: false };
}

/**
 * Launch-readiness item 60: the answers of shared dossiers stored in clear before the encryption existed, re-saved through the codec (src/db/sealed-json.ts).
 * Dry run by default; compare-and-set on the stored value; counters only.
 * @param {{ apply?: boolean, batch?: number, db?: any, idPrefix?: string }} [options] idPrefix: only the dossiers whose id starts with it (tests)
 */
export async function sealPlainSituations({ apply = false, batch = 200, db = defaultDb, idPrefix = '' } = {}) {
  const stats = { apply, scanned: 0, plain: 0, sealed: 0, skippedConcurrent: 0, failed: 0 };
  let last = '';
  for (;;) {
    const rows = (await db.execute(sql`SELECT id, situation AS v FROM "SharedDiagnostic" WHERE id > ${last} AND id LIKE ${`${idPrefix}%`} ORDER BY id LIMIT ${batch}`)).rows;
    if (!rows.length) break;
    for (const r of rows) {
      last = r.id; stats.scanned += 1;
      if (isSealedJson(r.v)) continue;
      stats.plain += 1;
      if (!apply) continue;
      try {
        const done = await db.update(SharedDiagnostic).set({ situation: r.v })
          .where(and(eq(SharedDiagnostic.id, r.id), sql`${SharedDiagnostic.situation} = ${JSON.stringify(r.v)}::jsonb`)).returning({ id: SharedDiagnostic.id });
        if (done.length) stats.sealed += 1; else stats.skippedConcurrent += 1;
      } catch { stats.failed += 1; }
    }
  }
  return stats;
}

/** Readiness to retire old keys: how many values / blobs are still wrapped by each non-primary key id. The old key may be retired only when this is empty. */
export async function rotationStatus(options = {}) {
  const dry = await rewrapAll({ ...options, apply: false });
  return { primaryKeyId: dry.primaryKeyId, stillOnOldKeys: dry.needing, failedToRead: dry.failed, unreadableLegacy: dry.unreadableLegacy, missingBlobs: dry.missingBlobs,
    frozenDocumentBodies: dry.frozenDocumentBodies, byKind: dry.byKind,
    safeToRetireOldKeys: dry.needing === 0 && dry.failed === 0 };
}
