// @ts-nocheck
/**
 * R11 phase C — sharing a FINAL document version with the person (Mon Espace) and the NATIVE ACKNOWLEDGEMENT workflow (directive 01 §7.5, §8 PRO-06;
 * owner decision D-2026-12-01-04; SIGNATURE_DECISION_MATRIX.md). One 0066 table serves both, without a schema change:
 *
 *   share       an AcknowledgementRequest of intent ACKNOWLEDGE_RECEIPT at the reserved signer order 20 (SHARE_SIGNER_ORDER), signer = the person of the
 *               case, purpose coded in textVersion (« ack.1.<PURPOSE> »), expiry. States kept distinct: PENDING = sent · VIEWED event = opened (observable:
 *               the person opened it in her session) · ACKNOWLEDGED = receipt confirmed · DECLINED · EXPIRED · CANCELLED = withdrawn by the structure.
 *               A withdrawal blocks every later access here; it cannot recall a copy the person already downloaded (said to both sides).
 *   request     acknowledgement of an exact FINAL version (its SHA-256 copied into each row) by 1..19 signers: the person (her own session, recent sign-in),
 *               a professional of the structure (MFA session when the policy requires it), an authorised representative ONLY through a verified authority
 *               that covers case documents (none exists today → refused, never inferred from a household or a delegation); partners: not offered.
 *               Required signers per type (caseDocumentPolicy.js) — a request missing one is refused.
 *   evidence    AcknowledgementEvent (append-only): CREATED, VIEWED, DOWNLOADED, ACKNOWLEDGED (hash presented + assurance), DECLINED, EXPIRED, CANCELLED,
 *               REMINDED — server UTC time (not a qualified timestamp), actor kind and id, no IP, no device data. The intent text is versioned
 *               (src/lib/acknowledgementTexts.js) and reproduced in the evidence export.
 *   anti-replay a fresh one-time challenge (nonce) is issued when the signer OPENS the document (review before assent); only its SHA-256 is stored; the
 *               acknowledgement is one conditional UPDATE (status PENDING, nonce unused, same nonce hash) — a replay, a stale page or a concurrent click
 *               gets 409; the presented hash must equal the request's; the stored bytes are re-hashed (tamper → 409 INTEGRITY_FAILURE); a superseded or
 *               withdrawn version cancels its pending requests (CHANGED_DOCUMENT / DOCUMENT_WITHDRAWN).
 *   paper       a wet signature is recorded as PAPER_RECORDED (achieved assurance ASSISTED_IN_PERSON), with an optional scan (LAB: ProtectedStore; magic
 *               bytes checked) and its own verification state (RECORDED → CHECKED_AGAINST_ORIGINAL by a second member).
 * Nothing here is, or is labelled, a qualified or advanced electronic signature. Notifications are in-app items with a kind and a link only.
 */
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { bad, caseEvent, notFound, one, rows } from './casework.js';
import { narrativeColumn, narrativeState } from './casework-narrative.js';
import { openVersion, verifyVersion } from './case-documents.js';
import { bodyMode, getBody, putBody, sha256Hex } from './case-document-body.js';
import { proMfaRequired } from '../_utils/auth.js';
import { CANCEL_REASONS, DECLINE_REASONS, SHARE_PURPOSES, SHARE_SIGNER_ORDER, typePolicy } from '../../src/lib/caseDocumentPolicy.js';
import { ACK_TEXT_VERSION, ackText } from '../../src/lib/acknowledgementTexts.js';
import { renderHtml, safeFileName } from '../../src/lib/caseDocumentRender.js';

export const DEFAULT_SHARE_DAYS = 90;
export const MAX_SHARE_DAYS = 365;
export const DEFAULT_ACK_DAYS = 30;
export const MAX_ACK_DAYS = 90;
/** recent sign-in required to give an acknowledgement (re-authentication, the citizen policy: sessions are issued at sign-in only) */
export const ACK_REAUTH_MINUTES = 15;
export const REMINDER_MIN_HOURS = 72;
export const PAPER_MAX_BYTES = 5 * 1024 * 1024;
export const PAPER_VERIFICATION = Object.freeze(['RECORDED', 'CHECKED_AGAINST_ORIGINAL']);
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const newNonce = () => crypto.randomBytes(24).toString('base64url');
const purposeOf = (tv) => String(tv || '').split('.')[2] || null;
const textVersionOf = (tv) => String(tv || '').split('.').slice(0, 2).join('.') || ACK_TEXT_VERSION;
const metaOf = (v) => (Array.isArray(v.prefillProvenance) ? v.prefillProvenance.find((p) => p.kind === 'meta') : null) || { audience: 'INTERNAL', language: 'fr' };
const event = (db, r, kind, actorKind, actorId, extra = {}) => db.execute(sql`INSERT INTO "AcknowledgementEvent" (id, "structureId", "requestId", kind, "actorKind", "actorId", "contentSha256", assurance)
  VALUES (${crypto.randomUUID()}, ${r.structureId}, ${r.id}, ${kind}, ${actorKind}, ${actorId || null}, ${extra.sha256 || null}, ${extra.assurance || null})`);
const days = (v, dflt, max) => { const n = v === undefined || v === null || v === '' ? dflt : Number(v); return Number.isInteger(n) && n >= 1 && n <= max ? n : null; };

/** PENDING requests whose expiry passed become EXPIRED (with their event); called before every read */
export async function expireDue(db = defaultDb, where = sql`true`) {
  const r = await rows(db, sql`UPDATE "AcknowledgementRequest" SET status = 'EXPIRED', "decidedAt" = NOW(), "updatedAt" = NOW() WHERE status = 'PENDING' AND "expiresAt" <= NOW() AND ${where} RETURNING id, "structureId"`);
  for (const x of r) await event(db, x, 'EXPIRED', 'SYSTEM', null);
  return r.length;
}

/** the current final version of a document, writable for sharing / requests (FINALISED or SHARED, document ACTIVE), or a refusal */
async function currentFinal(versionId, ctx, db) {
  const o = await openVersion(versionId, ctx, db);
  if (!o) return { err: notFound() };
  if (o.v.documentStatus !== 'ACTIVE') return { err: bad('DOCUMENT_WITHDRAWN', 'Ce document a été retiré.', 409) };
  if (!['FINALISED', 'SHARED'].includes(o.v.status)) return { err: bad('NOT_FINAL', o.v.status === 'SUPERSEDED' ? 'Cette version a été remplacée par une version plus récente.' : 'Seule une version finalisée peut être partagée ou soumise à un accusé.', 409) };
  return o;
}

// ───────────── share with the person (Mon Espace)
export async function shareWithPerson(versionId, input, ctx, deps = {}) {
  const db = deps.db || defaultDb;
  const purpose = String(input?.purposeCode || 'FOR_INFORMATION');
  if (!SHARE_PURPOSES.includes(purpose)) return bad('INVALID_PURPOSE', 'Objet du partage inconnu.');
  const nDays = days(input?.expiresInDays, DEFAULT_SHARE_DAYS, MAX_SHARE_DAYS);
  if (!nDays) return bad('INVALID_EXPIRY', `Durée de mise à disposition : 1 à ${MAX_SHARE_DAYS} jours.`);
  return db.transaction(async (tx) => {
    const o = await currentFinal(versionId, ctx, tx);
    if (o.err) return o.err;
    const { v, c } = o;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`casedoc:${v.documentId}`}, 0))`);
    if (metaOf(v).audience !== 'CITIZEN') return bad('NOT_SHAREABLE', 'Ce document est destiné à l’équipe : il ne se partage pas avec la personne. Rédigez un document pour la personne (sans notes internes).', 409);
    if (!c.ownerCitizenId) return bad('NO_CITIZEN_ACCOUNT', 'La personne n’a pas de compte : remettez le document en main propre ou par courrier.', 409);
    const live = await one(tx, sql`SELECT id FROM "AcknowledgementRequest" WHERE "documentVersionId" = ${v.id} AND "signerOrder" = ${SHARE_SIGNER_ORDER} AND status IN ('PENDING', 'ACKNOWLEDGED')`);
    if (live) return { ok: true, status: 200, replay: true, shareId: live.id };
    const integrity = await verifyVersion(v, c, deps);
    if (!integrity.ok) return bad('INTEGRITY_FAILURE', 'Le contenu stocké ne correspond plus à son empreinte : il n’est pas partagé. Signalez-le au responsable.', 409);
    const id = crypto.randomUUID();
    await tx.execute(sql`INSERT INTO "AcknowledgementRequest" (id, "structureId", "caseId", "documentVersionId", "contentSha256", intent, "evidenceLevel", "signerKind", "signerCitizenUserId", "signerOrder", status,
      "requiredAssurance", "textVersion", language, "nonceHash", "expiresAt", "createdByProUserId", "updatedAt")
      VALUES (${id}, ${c.structureId}, ${c.id}, ${v.id}, ${v.contentSha256}, 'ACKNOWLEDGE_RECEIPT', 'NATIVE_ACKNOWLEDGEMENT', 'CITIZEN', ${c.ownerCitizenId}, ${SHARE_SIGNER_ORDER}, 'PENDING',
      'SESSION', ${`${ACK_TEXT_VERSION}.${purpose}`}, ${metaOf(v).language}, ${sha(newNonce())}, NOW() + make_interval(days => ${nDays}), ${ctx.userId}, NOW())`);
    await event(tx, { id, structureId: c.structureId }, 'CREATED', 'PROFESSIONAL', ctx.userId);
    await tx.execute(sql`UPDATE "ProCaseDocumentVersion" SET status = 'SHARED', "sharedAt" = COALESCE("sharedAt", NOW()), "updatedAt" = NOW() WHERE id = ${v.id} AND status IN ('FINALISED', 'SHARED')`);
    await caseEvent(tx, c, ctx, 'ACKNOWLEDGEMENT', null, `SHARED:${purpose}`);
    return { ok: true, status: 201, shareId: id, expiresInDays: nDays };
  });
}

/** withdraw a share (or cancel a request set): future access is blocked; an already downloaded copy cannot be recalled */
export async function withdrawShare(versionId, input, ctx, deps = {}) {
  const db = deps.db || defaultDb;
  const reason = String(input?.reasonCode || 'NO_LONGER_NEEDED');
  if (!CANCEL_REASONS.includes(reason)) return bad('INVALID_REASON', 'Motif inconnu.');
  const scope = input?.scope === 'requests' ? 'requests' : 'share';
  return db.transaction(async (tx) => {
    const o = await openVersion(versionId, ctx, tx);
    if (!o) return notFound();
    const { v, c } = o;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`casedoc:${v.documentId}`}, 0))`);
    const which = scope === 'share' ? sql`"signerOrder" = ${SHARE_SIGNER_ORDER} AND status IN ('PENDING', 'ACKNOWLEDGED', 'DECLINED')` : sql`"signerOrder" < ${SHARE_SIGNER_ORDER} AND status = 'PENDING'`;
    const r = await rows(tx, sql`UPDATE "AcknowledgementRequest" SET status = 'CANCELLED', "decidedAt" = NOW(), "declineReasonCode" = ${reason}, "updatedAt" = NOW()
      WHERE "documentVersionId" = ${v.id} AND ${which} RETURNING id, "structureId"`);
    for (const x of r) await event(tx, x, 'CANCELLED', 'PROFESSIONAL', ctx.userId);
    if (r.length) await caseEvent(tx, c, ctx, 'ACKNOWLEDGEMENT', null, scope === 'share' ? `SHARE_WITHDRAWN:${reason}` : `REQUEST_CANCELLED:${reason}`);
    return { ok: true, status: 200, cancelled: r.length, note: 'L’accès est fermé à partir de maintenant ; une copie déjà téléchargée par la personne ne peut pas être reprise.' };
  });
}

// ───────────── acknowledgement requests (pro side)
/** a verified authority for a representative to act on case documents. The verified legal-protection areas are RDV and PARCOURS (legal-protection.js): none
 *  covers case documents, so this answers « not verified » until an owner-approved area exists — never inferred from a household or a delegation. */
export async function representativeAuthority(personId, representativeId) {
  return { verified: false, reason: 'NO_VERIFIED_AREA_FOR_CASE_DOCUMENTS', personId: personId || null, representativeId: representativeId || null };
}

export async function requestAcknowledgement(versionId, input, ctx, deps = {}) {
  const db = deps.db || defaultDb;
  const intent = String(input?.intent || '');
  const nDays = days(input?.expiresInDays, DEFAULT_ACK_DAYS, MAX_ACK_DAYS);
  if (!nDays) return bad('INVALID_EXPIRY', `Délai de réponse : 1 à ${MAX_ACK_DAYS} jours.`);
  const signers = Array.isArray(input?.signers) ? input.signers.slice(0, 5) : [];
  if (!signers.length) return bad('SIGNER_REQUIRED', 'Choisissez au moins une personne qui doit répondre.', 422);
  return db.transaction(async (tx) => {
    const o = await currentFinal(versionId, ctx, tx);
    if (o.err) return o.err;
    const { v, c } = o;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`casedoc:${v.documentId}`}, 0))`);
    const policy = typePolicy(v.documentTypeCode);
    if (!policy?.intents.includes(intent)) return bad('INTENT_NOT_ALLOWED', 'Ce type de document ne prévoit pas cette demande. Une signature papier reste possible.', 422);
    const kinds = signers.map((s) => String(s?.kind || ''));
    if (kinds.some((k) => k === 'PARTNER')) return bad('SIGNER_NOT_SUPPORTED', 'Un partenaire ne répond pas par ce circuit : utilisez l’orientation (avec l’accord de la personne).', 422);
    if (new Set(kinds).size !== kinds.length) return bad('INVALID_SIGNERS', 'Chaque personne n’apparaît qu’une fois.', 422);
    for (const req of policy.requiredSigners?.[intent] || []) if (!kinds.includes(req)) return bad('SIGNER_REQUIRED', `Ce document demande la réponse de : ${req === 'CITIZEN' ? 'la personne accompagnée' : 'un professionnel de la structure'}.`, 422);
    if (await one(tx, sql`SELECT 1 AS ok FROM "AcknowledgementRequest" WHERE "documentVersionId" = ${v.id} AND "signerOrder" < ${SHARE_SIGNER_ORDER} AND status = 'PENDING'`)) return bad('REQUEST_EXISTS', 'Une demande est déjà en cours pour cette version : annulez-la avant d’en créer une autre.', 409);
    const integrity = await verifyVersion(v, c, deps);
    if (!integrity.ok) return bad('INTEGRITY_FAILURE', 'Le contenu stocké ne correspond plus à son empreinte : aucune demande n’est créée.', 409);
    const prepared = [];
    let order = (await one(tx, sql`SELECT COALESCE(max("signerOrder"), 0)::int m FROM "AcknowledgementRequest" WHERE "documentVersionId" = ${v.id} AND "signerOrder" < ${SHARE_SIGNER_ORDER}`)).m;
    for (const s of signers) {
      const kind = String(s.kind);
      order += 1;
      if (order >= SHARE_SIGNER_ORDER) return bad('TOO_MANY_REQUESTS', 'Trop de demandes sur cette version : créez une nouvelle version.', 409);
      if (kind === 'CITIZEN') {
        if (metaOf(v).audience !== 'CITIZEN') return bad('NOT_SHAREABLE', 'Ce document est destiné à l’équipe : la personne ne peut pas y répondre.', 409);
        if (!c.ownerCitizenId) return bad('NO_CITIZEN_ACCOUNT', 'La personne n’a pas de compte : proposez la signature sur papier.', 409);
        prepared.push({ kind, citizen: c.ownerCitizenId, pro: null, order, assurance: 'SESSION' });
      } else if (kind === 'PROFESSIONAL') {
        const proId = String(s.proUserId || ctx.userId);
        const m = await one(tx, sql`SELECT id FROM "ProUser" WHERE id = ${proId} AND "structureId" = ${c.structureId} AND status = 'active'`);
        if (!m) return bad('INVALID_SIGNER', 'Ce professionnel n’est pas un membre actif de la structure.', 422);
        prepared.push({ kind, citizen: null, pro: proId, order, assurance: proMfaRequired() ? 'SESSION_MFA' : 'SESSION' });
      } else if (kind === 'REPRESENTATIVE') {
        const auth = await representativeAuthority(c.ownerCitizenId, s.citizenUserId);
        if (!auth.verified) return bad('REPRESENTATIVE_AUTHORITY_NOT_VERIFIED', 'Aucune autorité vérifiée ne permet à un représentant de répondre pour la personne sur ces documents. La signature sur papier, avec la décision de justice présentée à la structure, reste possible.', 422);
      } else return bad('INVALID_SIGNERS', 'Type de signataire inconnu.', 422);
    }
    const ids = [];
    for (const p of prepared) {
      const id = crypto.randomUUID();
      await tx.execute(sql`INSERT INTO "AcknowledgementRequest" (id, "structureId", "caseId", "documentVersionId", "contentSha256", intent, "evidenceLevel", "signerKind", "signerCitizenUserId", "signerProUserId", "signerOrder", status,
        "requiredAssurance", "textVersion", language, "nonceHash", "expiresAt", "createdByProUserId", "updatedAt")
        VALUES (${id}, ${c.structureId}, ${c.id}, ${v.id}, ${v.contentSha256}, ${intent}, 'NATIVE_ACKNOWLEDGEMENT', ${p.kind}, ${p.citizen}, ${p.pro}, ${p.order}, 'PENDING',
        ${p.assurance}, ${ACK_TEXT_VERSION}, ${metaOf(v).language}, ${sha(newNonce())}, NOW() + make_interval(days => ${nDays}), ${ctx.userId}, NOW())`);
      await event(tx, { id, structureId: c.structureId }, 'CREATED', 'PROFESSIONAL', ctx.userId);
      ids.push(id);
    }
    await caseEvent(tx, c, ctx, 'ACKNOWLEDGEMENT', null, `REQUESTED:${intent}:${prepared.length}`);
    return { ok: true, status: 201, requestIds: ids, expiresInDays: nDays };
  });
}

/** a reminder (in-app, kind + link only), at most once every 72 hours per pending request */
export async function remind(versionId, ctx, deps = {}) {
  const db = deps.db || defaultDb;
  const o = await openVersion(versionId, ctx, db);
  if (!o) return notFound();
  await expireDue(db, sql`"documentVersionId" = ${o.v.id}`);
  const pend = await rows(db, sql`SELECT r.id, r."structureId", (SELECT max(e."createdAt") FROM "AcknowledgementEvent" e WHERE e."requestId" = r.id AND e.kind IN ('REMINDED', 'CREATED')) AS last
    FROM "AcknowledgementRequest" r WHERE r."documentVersionId" = ${o.v.id} AND r.status = 'PENDING' AND r."signerKind" = 'CITIZEN'`);
  let sent = 0; let skipped = 0;
  for (const r of pend) {
    if (r.last && Date.now() - new Date(r.last).getTime() < REMINDER_MIN_HOURS * 3600e3) { skipped += 1; continue; }
    await event(db, r, 'REMINDED', 'PROFESSIONAL', ctx.userId); sent += 1;
  }
  return { ok: true, status: 200, reminded: sent, skipped };
}

// ───────────── signer side: open (review + one-time challenge), download, acknowledge, decline
async function bodyBytesOf(v, caseId, deps) {
  return getBody(caseId, v.id, v.bodyStorageKey, deps);
}
function receiptOf(r, v, statement) {
  return { requestId: r.id, intent: r.intent, evidenceLevel: r.evidenceLevel, signerKind: r.signerKind, decidedAt: r.decidedAt, contentSha256: r.contentSha256, versionNumber: v.versionNumber,
    textVersion: textVersionOf(r.textVersion), language: r.language, statement, timeSource: 'Heure du serveur AccesDirectAide (UTC) — pas un horodatage qualifié', notASignature: true };
}

/**
 * The person (or a professional signer) opens a request: the document (LAB: body + HTML; deployed: read at the HDS service by the browser), the exact
 * intent text, and a fresh challenge. A VIEWED event is the « review before assent » evidence.
 * @param {{ kind: 'CITIZEN', userId: string } | { kind: 'PROFESSIONAL', ctx: any }} who
 */
export async function openRequest(who, requestId, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env;
  const mode = bodyMode(env);
  if (mode === 'refused') return bad('PROTECTED_STORE_REFUSED', 'Le stockage protégé des documents n’est pas disponible sur ce service.', 503);
  await expireDue(db, sql`id = ${String(requestId || '')}`);
  return db.transaction(async (tx) => {
    const x = await signerRow(who, requestId, tx);
    if (x.err) return x.err;
    const { r, v } = x;
    if (!['PENDING', 'ACKNOWLEDGED', 'DECLINED'].includes(r.status)) return bad('REQUEST_CLOSED', r.status === 'CANCELLED' ? 'La structure a retiré ce document ou cette demande : il n’est plus consultable ici.' : 'Ce document n’est plus disponible ici (délai dépassé).', 410);
    if (await withdrawnForPerson(tx, r)) return bad('REQUEST_CLOSED', 'La structure a retiré ce document ou cette demande : il n’est plus consultable ici.', 410);
    const nonce = r.status === 'PENDING' ? newNonce() : null;
    if (nonce) await tx.execute(sql`UPDATE "AcknowledgementRequest" SET "nonceHash" = ${sha(nonce)}, "updatedAt" = NOW() WHERE id = ${r.id} AND status = 'PENDING' AND "nonceUsedAt" IS NULL`);
    await event(tx, r, 'VIEWED', who.kind, who.kind === 'CITIZEN' ? who.userId : who.ctx.userId);   // each opening is evidence of the review before assent
    const text = ackText({ textVersion: textVersionOf(r.textVersion), language: r.language, intent: r.intent, signerKind: r.signerKind, version: v.versionNumber, sha256: r.contentSha256 });
    let body = null; let html = null;
    if (mode === 'sealed-row') {
      const bytes = await bodyBytesOf(v, r.caseId, deps);
      if (sha256Hex(bytes) !== r.contentSha256) return bad('INTEGRITY_FAILURE', 'Le contenu stocké ne correspond plus à son empreinte : il ne peut pas vous être présenté. La structure en est informée par cet échec.', 409);
      body = JSON.parse(Buffer.from(bytes).toString('utf8'));
      html = renderHtml(body, { sha256: r.contentSha256 });
    }
    return { ok: true, status: 200, mode, request: publicRequest(r, v), document: { versionId: v.id, versionNumber: v.versionNumber, documentType: v.documentTypeCode, contentSha256: r.contentSha256, superseded: v.status === 'SUPERSEDED' },
      body, html, statement: text, nonce, reauthMinutes: ACK_REAUTH_MINUTES };
  });
}

async function signerRow(who, requestId, db) {
  if (!/^[A-Za-z0-9-]{8,64}$/.test(String(requestId || ''))) return { err: notFound() };
  const r = await one(db, sql`SELECT r.*, s.nom AS "structureName" FROM "AcknowledgementRequest" r JOIN "Structure" s ON s.id = r."structureId" WHERE r.id = ${String(requestId)} FOR UPDATE OF r`);
  if (!r) return { err: notFound() };
  if (who.kind === 'CITIZEN') {
    if (r.signerKind !== 'CITIZEN' || r.signerCitizenUserId !== who.userId) return { err: notFound() };
    // the person must still own the case's dossier (the share follows the person, never another account)
    const own = await one(db, sql`SELECT 1 AS ok FROM "ProCase" c JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId" WHERE c.id = ${r.caseId} AND d."ownerCitizenId" = ${who.userId}`);
    if (!own) return { err: notFound() };
  } else {
    if (r.signerKind !== 'PROFESSIONAL' || r.signerProUserId !== who.ctx.userId || r.structureId !== who.ctx.structureId) return { err: notFound() };
    const o = await openVersion(r.documentVersionId, who.ctx, db);   // the professional must still open the case now (lost grant / departure → refused)
    if (!o) return { err: notFound() };
  }
  const v = await one(db, sql`SELECT v.*, d.status AS "documentStatus", d."documentTypeCode" FROM "ProCaseDocumentVersion" v JOIN "ProCaseDocument" d ON d.id = v."documentId" WHERE v.id = ${r.documentVersionId}`);
  if (!v || v.documentStatus !== 'ACTIVE') return { err: bad('REQUEST_CLOSED', 'La structure a retiré ce document : il n’est plus consultable ici.', 410) };
  return { r, v };
}

/**
 * AUD-105: « withdrawal closes access » — an ANSWERED acknowledgement request (not the share row) of a version whose share the structure withdrew, with no
 * live share left, no longer serves the body to the person (its answer stays as evidence). @param {any} db @param {any} r
 */
async function withdrawnForPerson(db, r) {
  if (r.signerOrder === SHARE_SIGNER_ORDER || r.status === 'PENDING' || r.signerKind !== 'CITIZEN') return false;
  const s = await one(db, sql`SELECT count(*) FILTER (WHERE status = 'CANCELLED')::int AS withdrawn, count(*) FILTER (WHERE status IN ('PENDING', 'ACKNOWLEDGED'))::int AS live
    FROM "AcknowledgementRequest" WHERE "documentVersionId" = ${r.documentVersionId} AND "signerOrder" = ${SHARE_SIGNER_ORDER} AND "signerCitizenUserId" = ${r.signerCitizenUserId}`);
  return Number(s?.withdrawn || 0) > 0 && Number(s?.live || 0) === 0;
}

const publicRequest = (r, v) => ({ id: r.id, caseId: r.caseId, versionId: r.documentVersionId, kind: r.signerOrder === SHARE_SIGNER_ORDER ? 'SHARE' : 'ACKNOWLEDGEMENT', intent: r.intent, purpose: r.signerOrder === SHARE_SIGNER_ORDER ? purposeOf(r.textVersion) : null,
  status: r.status, evidenceLevel: r.evidenceLevel, expiresAt: r.expiresAt, decidedAt: r.decidedAt, declineReasonCode: r.declineReasonCode, structureName: r.structureName, language: r.language,
  versionNumber: v?.versionNumber, documentType: v?.documentTypeCode, superseded: v?.status === 'SUPERSEDED', contentSha256: r.contentSha256 });

/**
 * Give the acknowledgement. @param {{ kind: 'CITIZEN', userId: string, authAgeMs: number | null } | { kind: 'PROFESSIONAL', ctx: any, mfa: boolean }} who
 * @param {{ nonce: string, contentSha256: string, confirm: boolean }} input
 */
export async function acknowledge(who, requestId, input, deps = {}) {
  const db = deps.db || defaultDb;
  if (input?.confirm !== true) return bad('CONFIRMATION_REQUIRED', 'Cochez la phrase d’engagement pour confirmer.', 422);
  if (who.kind === 'CITIZEN' && !(typeof who.authAgeMs === 'number' && who.authAgeMs >= 0 && who.authAgeMs <= ACK_REAUTH_MINUTES * 60e3)) {
    return bad('REAUTH_REQUIRED', `Pour confirmer, reconnectez-vous (connexion de moins de ${ACK_REAUTH_MINUTES} minutes). Vous pouvez aussi demander à la structure une signature sur papier.`, 401);
  }
  await expireDue(db, sql`id = ${String(requestId || '')}`);
  return db.transaction(async (tx) => {
    const x = await signerRow(who, requestId, tx);
    if (x.err) return x.err;
    const { r, v } = x;
    if (r.status !== 'PENDING') return bad(r.status === 'ACKNOWLEDGED' ? 'ALREADY_ACKNOWLEDGED' : 'REQUEST_CLOSED', r.status === 'ACKNOWLEDGED' ? 'Votre réponse est déjà enregistrée.' : 'Cette demande n’est plus ouverte.', 409);
    if (who.kind === 'PROFESSIONAL' && r.requiredAssurance === 'SESSION_MFA' && !who.mfa) return bad('MFA_REQUIRED', 'Cette confirmation demande une session avec double authentification.', 403);
    if (!['FINALISED', 'SHARED'].includes(v.status)) {
      await tx.execute(sql`UPDATE "AcknowledgementRequest" SET status = 'CANCELLED', "decidedAt" = NOW(), "declineReasonCode" = 'CHANGED_DOCUMENT', "updatedAt" = NOW() WHERE id = ${r.id} AND status = 'PENDING'`);
      await event(tx, r, 'CANCELLED', 'SYSTEM', null);
      return bad('DOCUMENT_CHANGED', 'Ce document a été remplacé par une nouvelle version : cette demande est annulée.', 409);
    }
    if (String(input?.contentSha256 || '') !== r.contentSha256 || v.contentSha256 !== r.contentSha256) return bad('HASH_MISMATCH', 'L’empreinte du document affiché ne correspond pas à celle de la demande : rechargez la page.', 409);
    const viewed = await one(tx, sql`SELECT 1 AS ok FROM "AcknowledgementEvent" WHERE "requestId" = ${r.id} AND kind = 'VIEWED'`);
    if (!viewed) return bad('REVIEW_REQUIRED', 'Ouvrez et lisez le document avant de répondre.', 409);
    const integrity = await verifyVersion(v, { id: r.caseId, structureId: r.structureId }, deps);
    if (!integrity.ok) return bad('INTEGRITY_FAILURE', 'Le contenu stocké ne correspond plus à son empreinte : votre réponse n’est pas enregistrée.', 409);
    const assurance = who.kind === 'PROFESSIONAL' && who.mfa ? 'SESSION_MFA' : 'SESSION';
    const done = await rows(tx, sql`UPDATE "AcknowledgementRequest" SET status = 'ACKNOWLEDGED', "achievedAssurance" = ${assurance}, "nonceUsedAt" = NOW(), "decidedAt" = NOW(), "updatedAt" = NOW()
      WHERE id = ${r.id} AND status = 'PENDING' AND "nonceUsedAt" IS NULL AND "nonceHash" = ${sha(String(input?.nonce || ''))} RETURNING *`);
    if (!done.length) return bad('NONCE_INVALID', 'Cette page n’est plus valable (déjà utilisée ou ouverte ailleurs) : rouvrez le document.', 409);
    await event(tx, r, 'ACKNOWLEDGED', who.kind, who.kind === 'CITIZEN' ? who.userId : who.ctx.userId, { sha256: r.contentSha256, assurance });
    await caseEvent(tx, { id: r.caseId, structureId: r.structureId }, null, 'ACKNOWLEDGEMENT', r.signerKind, `ACKNOWLEDGED:${r.intent}`);
    const text = ackText({ textVersion: textVersionOf(r.textVersion), language: r.language, intent: r.intent, signerKind: r.signerKind, version: v.versionNumber, sha256: r.contentSha256 });
    return { ok: true, status: 200, receipt: receiptOf(done[0], v, text?.statement || null) };
  });
}

export async function decline(who, requestId, input, deps = {}) {
  const db = deps.db || defaultDb;
  const reason = String(input?.reasonCode || 'NO_REASON_GIVEN');
  if (!DECLINE_REASONS.includes(reason)) return bad('INVALID_REASON', 'Motif inconnu.');
  await expireDue(db, sql`id = ${String(requestId || '')}`);
  return db.transaction(async (tx) => {
    const x = await signerRow(who, requestId, tx);
    if (x.err) return x.err;
    const { r } = x;
    const done = await rows(tx, sql`UPDATE "AcknowledgementRequest" SET status = 'DECLINED', "decidedAt" = NOW(), "declineReasonCode" = ${reason}, "updatedAt" = NOW() WHERE id = ${r.id} AND status = 'PENDING' RETURNING id`);
    if (!done.length) return bad('REQUEST_CLOSED', 'Cette demande n’est plus ouverte.', 409);
    await event(tx, r, 'DECLINED', who.kind, who.kind === 'CITIZEN' ? who.userId : who.ctx.userId);
    await caseEvent(tx, { id: r.caseId, structureId: r.structureId }, null, 'ACKNOWLEDGEMENT', r.signerKind, `DECLINED:${reason}`);
    return { ok: true, status: 200, note: 'Votre refus est enregistré. Il ne vaut ni abandon de l’accompagnement ni renoncement à vos droits.' };
  });
}

export async function downloadRequest(who, requestId, format, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env;
  if (bodyMode(env) !== 'sealed-row') return bad('BODY_AT_HDS', 'Le document est téléchargé directement depuis l’hébergeur certifié.', 422);
  return db.transaction(async (tx) => {
    const x = await signerRow(who, requestId, tx);
    if (x.err) return x.err;
    const { r, v } = x;
    if (!['PENDING', 'ACKNOWLEDGED', 'DECLINED'].includes(r.status)) return bad('REQUEST_CLOSED', 'Ce document n’est plus disponible ici.', 410);
    if (await withdrawnForPerson(tx, r)) return bad('REQUEST_CLOSED', 'Ce document n’est plus disponible ici.', 410);
    const bytes = await bodyBytesOf(v, r.caseId, deps);
    if (sha256Hex(bytes) !== r.contentSha256) return bad('INTEGRITY_FAILURE', 'Le contenu stocké ne correspond plus à son empreinte.', 409);
    await event(tx, r, 'DOWNLOADED', who.kind, who.kind === 'CITIZEN' ? who.userId : who.ctx.userId);
    const body = JSON.parse(Buffer.from(bytes).toString('utf8'));
    if (format === 'json') return { ok: true, status: 200, fileName: safeFileName(v.documentTypeCode, v.versionNumber, 'json'), mime: 'application/json', content: Buffer.from(bytes).toString('utf8'), sha256: r.contentSha256 };
    return { ok: true, status: 200, fileName: safeFileName(v.documentTypeCode, v.versionNumber, 'html'), mime: 'text/html', content: renderHtml(body, { sha256: r.contentSha256 }), sha256: r.contentSha256 };
  });
}

// ───────────── the person's list + comment / correction request
export async function citizenDocuments(userId, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env;
  await expireDue(db, sql`"signerCitizenUserId" = ${userId}`);
  const list = await rows(db, sql`SELECT r.*, s.nom AS "structureName", v."versionNumber", v.status AS "versionStatus", d."documentTypeCode", d.status AS "documentStatus",
      (SELECT max(e."createdAt") FROM "AcknowledgementEvent" e WHERE e."requestId" = r.id AND e.kind = 'VIEWED') AS "viewedAt"
    FROM "AcknowledgementRequest" r JOIN "Structure" s ON s.id = r."structureId" JOIN "ProCaseDocumentVersion" v ON v.id = r."documentVersionId" JOIN "ProCaseDocument" d ON d.id = v."documentId"
    JOIN "ProCase" c ON c.id = r."caseId" JOIN "SharedDiagnostic" sd ON sd.id = c."sharedDiagnosticId"
    WHERE r."signerCitizenUserId" = ${userId} AND sd."ownerCitizenId" = ${userId} ORDER BY r."createdAt" DESC LIMIT 100`);
  return { ok: true, status: 200, narrative: narrativeState(env).mode, items: list.map((r) => ({ ...publicRequest(r, { versionNumber: r.versionNumber, documentTypeCode: r.documentTypeCode, status: r.versionStatus }),
    viewedAt: r.viewedAt, canOpen: ['PENDING', 'ACKNOWLEDGED', 'DECLINED'].includes(r.status) && r.documentStatus === 'ACTIVE', withdrawn: r.documentStatus === 'WITHDRAWN' || r.status === 'CANCELLED' })) };
}

/** a question or a correction request on a document shared with the person: a task for the author (the text: sealed in the LAB, at the HDS service when deployed) */
export async function citizenComment(userId, requestId, input, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env;
  const kind = input?.kind === 'CORRECTION' ? 'CORRECTION' : 'QUESTION';
  const text = String(input?.text ?? '').trim();
  if (text.length > 2000) return bad('INVALID_TEXT', 'Votre message fait 2000 caractères au plus.');
  return db.transaction(async (tx) => {
    const x = await signerRow({ kind: 'CITIZEN', userId }, requestId, tx);
    if (x.err) return x.err;
    const { r, v } = x;
    if (!['PENDING', 'ACKNOWLEDGED', 'DECLINED'].includes(r.status)) return bad('REQUEST_CLOSED', 'Ce document n’est plus disponible ici.', 410);
    const col = narrativeColumn(r.caseId, text, env);
    if (!col.ok && col.code !== 'NARRATIVE_AT_HDS') return col;
    const open = await one(tx, sql`SELECT id FROM "ProTask" WHERE "caseId" = ${r.caseId} AND "taskTypeCode" = 'DOCUMENT_CORRECTION_REQUEST' AND "completionEvidenceRef" = ${`document_version:${v.id}`} AND status IN ('OPEN', 'IN_PROGRESS', 'WAITING')`);
    if (open) return { ok: true, status: 200, replay: true, note: 'Votre demande est déjà transmise : la structure vous répondra.' };
    const id = crypto.randomUUID();
    await tx.execute(sql`INSERT INTO "ProTask" (id, "structureId", "caseId", "taskTypeCode", "detailSealed", "assigneeKind", "assigneeProUserId", status, priority, "completionEvidenceRef", "idempotencyKey", "updatedAt")
      VALUES (${id}, ${r.structureId}, ${r.caseId}, 'DOCUMENT_CORRECTION_REQUEST', ${col.ok ? col.value : null}, 'PROFESSIONAL', ${v.authorProUserId}, 'OPEN', ${kind === 'CORRECTION' ? 'HIGH' : 'NORMAL'},
      ${`document_version:${v.id}`}, ${`doccomment-${id}`}, NOW())`);
    await caseEvent(tx, { id: r.caseId, structureId: r.structureId }, null, 'ACKNOWLEDGEMENT', 'CITIZEN', `${kind}_REQUESTED`);
    return { ok: true, status: 201, taskId: id, ...(narrativeState(env).mode === 'hds' ? { narrativeRef: `docc:${id}` } : {}), note: 'Votre demande est transmise à la structure. Le document reste tel quel tant qu’une nouvelle version n’est pas établie.' };
  });
}

// ───────────── paper (wet) signature
const MAGIC = { 'application/pdf': [0x25, 0x50, 0x44, 0x46], 'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/jpeg': [0xff, 0xd8, 0xff] };
export async function recordPaper(versionId, input, ctx, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env;
  const kind = ['CITIZEN', 'PROFESSIONAL', 'REPRESENTATIVE'].includes(input?.signerKind) ? input.signerKind : null;
  if (!kind) return bad('INVALID_SIGNERS', 'Indiquez qui a signé sur papier.', 422);
  const intent = String(input?.intent || 'AGREE_CONTENT');
  const signedOn = /^\d{4}-\d{2}-\d{2}$/.test(String(input?.signedOn || '')) ? input.signedOn : null;
  if (!signedOn || new Date(`${signedOn}T00:00:00Z`) > new Date()) return bad('INVALID_DATE', 'Date de signature invalide.');
  let scan = null;
  if (input?.scanBase64) {
    if (bodyMode(env) !== 'sealed-row') return bad('BODY_AT_HDS', 'Le dépôt d’une copie numérisée passe par l’hébergeur certifié (non disponible ici) : gardez l’original papier et enregistrez la signature sans copie.', 422);
    const mime = String(input?.scanMime || '');
    const buf = Buffer.from(String(input.scanBase64), 'base64');
    if (!MAGIC[mime] || buf.length < 8 || buf.length > PAPER_MAX_BYTES || !MAGIC[mime].every((b, i) => buf[i] === b)) return bad('INVALID_FILE', 'Copie refusée : PDF, PNG ou JPEG de 5 Mo au plus, au contenu conforme à son type.', 422);
    scan = { buf, mime };
  }
  return db.transaction(async (tx) => {
    const o = await currentFinal(versionId, ctx, tx);
    if (o.err) return o.err;
    const { v, c } = o;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`casedoc:${v.documentId}`}, 0))`);
    const policy = typePolicy(v.documentTypeCode);
    if (!policy?.intents.includes(intent) && intent !== 'AGREE_CONTENT') return bad('INTENT_NOT_ALLOWED', 'Intention inconnue pour ce document.', 422);
    // AUD-106: the professional named on a paper signature is an active member of the case's structure (as for a native request)
    if (kind === 'PROFESSIONAL' && !(await one(tx, sql`SELECT 1 AS ok FROM "ProUser" WHERE id = ${String(input?.proUserId || ctx.userId)} AND "structureId" = ${c.structureId} AND status = 'active'`))) {
      return bad('INVALID_SIGNER', 'Ce professionnel n’est pas un membre actif de la structure.', 422);
    }
    if (kind === 'CITIZEN' && !c.ownerCitizenId && input?.withoutAccount !== true) return bad('NO_CITIZEN_ACCOUNT', 'La personne n’a pas de compte : cochez « sans compte » pour enregistrer la signature papier.', 422);
    const order = (await one(tx, sql`SELECT COALESCE(max("signerOrder"), 0)::int m FROM "AcknowledgementRequest" WHERE "documentVersionId" = ${v.id} AND "signerOrder" < ${SHARE_SIGNER_ORDER}`)).m + 1;
    if (order >= SHARE_SIGNER_ORDER) return bad('TOO_MANY_REQUESTS', 'Trop de réponses sur cette version.', 409);
    const id = crypto.randomUUID();
    // a paper signature replaces a pending native request of the same signer kind (it is cancelled, the evidence of both stays)
    const pend = await rows(tx, sql`UPDATE "AcknowledgementRequest" SET status = 'CANCELLED', "decidedAt" = NOW(), "declineReasonCode" = 'OTHER', "updatedAt" = NOW()
      WHERE "documentVersionId" = ${v.id} AND "signerKind" = ${kind} AND status = 'PENDING' AND "signerOrder" < ${SHARE_SIGNER_ORDER} RETURNING id, "structureId"`);
    for (const p of pend) await event(tx, p, 'CANCELLED', 'PROFESSIONAL', ctx.userId);
    await tx.execute(sql`INSERT INTO "AcknowledgementRequest" (id, "structureId", "caseId", "documentVersionId", "contentSha256", intent, "evidenceLevel", "signerKind", "signerCitizenUserId", "signerProUserId", "signerOrder", status,
      "requiredAssurance", "achievedAssurance", "textVersion", language, "nonceHash", "nonceUsedAt", "expiresAt", "decidedAt", "createdByProUserId", "updatedAt")
      VALUES (${id}, ${c.structureId}, ${c.id}, ${v.id}, ${v.contentSha256}, ${intent}, 'PAPER_RECORDED', ${kind}, ${kind === 'CITIZEN' ? c.ownerCitizenId : null}, ${kind === 'PROFESSIONAL' ? String(input?.proUserId || ctx.userId) : null}, ${order}, 'ACKNOWLEDGED',
      'ASSISTED_IN_PERSON', 'ASSISTED_IN_PERSON', 'paper.1', ${metaOf(v).language}, ${sha(newNonce())}, NOW(), NOW() + interval '1 day', NOW(), ${ctx.userId}, NOW())`);
    await event(tx, { id, structureId: c.structureId }, 'CREATED', 'PROFESSIONAL', ctx.userId);
    await event(tx, { id, structureId: c.structureId }, 'ACKNOWLEDGED', 'PROFESSIONAL', ctx.userId, { sha256: v.contentSha256, assurance: 'ASSISTED_IN_PERSON' });
    await caseEvent(tx, c, ctx, 'ACKNOWLEDGEMENT', id, `PAPER_RECORDED:${signedOn}`);
    let scanVersionId = null;
    if (scan) {
      const docId = crypto.randomUUID(); scanVersionId = crypto.randomUUID();
      const stored = await putBody(c.id, scanVersionId, scan.buf, deps);
      await tx.execute(sql`INSERT INTO "ProCaseDocument" (id, "structureId", "caseId", "documentTypeCode", "createdByProUserId", "updatedAt") VALUES (${docId}, ${c.structureId}, ${c.id}, 'PAPER_SIGNED_COPY', ${ctx.userId}, NOW())`);
      await tx.execute(sql`INSERT INTO "ProCaseDocumentVersion" (id, "structureId", "documentId", "versionNumber", status, "templateKey", "templateVersion", "prefillProvenance", "bodyStorageKey", "contentSha256", "byteLength", "mimeType", "authorProUserId", "finalisedAt", "finalisedByProUserId", "updatedAt")
        VALUES (${scanVersionId}, ${c.structureId}, ${docId}, 1, 'FINALISED', 'paper_copy', '1', ${JSON.stringify([{ kind: 'meta', audience: 'INTERNAL', language: metaOf(v).language, paperOf: id }])}::jsonb, ${stored.key}, ${stored.sha256}, ${stored.byteLength}, ${scan.mime}, ${ctx.userId}, NOW(), ${ctx.userId}, NOW())`);
      await caseEvent(tx, c, ctx, 'ACKNOWLEDGEMENT', id, `PAPER_COPY:${scanVersionId}`);
    }
    return { ok: true, status: 201, requestId: id, evidenceLevel: 'PAPER_RECORDED', verification: 'RECORDED', scanVersionId,
      note: 'Signature papier enregistrée comme telle. L’original reste la preuve : gardez-le selon les règles de conservation de la structure.' };
  });
}

/** a second member checks the scan against the original (its own verification state; the person who recorded it cannot) */
export async function verifyPaper(versionId, input, ctx, deps = {}) {
  const db = deps.db || defaultDb;
  return db.transaction(async (tx) => {
    const o = await openVersion(versionId, ctx, tx);
    if (!o) return notFound();
    const r = await one(tx, sql`SELECT * FROM "AcknowledgementRequest" WHERE id = ${String(input?.requestId || '')} AND "documentVersionId" = ${o.v.id} AND "evidenceLevel" = 'PAPER_RECORDED'`);
    if (!r) return notFound();
    if (r.createdByProUserId === ctx.userId) return bad('SELF_VERIFICATION', 'La vérification est faite par un autre membre que celui qui a enregistré la signature.', 403);
    if (await one(tx, sql`SELECT 1 AS ok FROM "ProCaseEvent" WHERE "caseId" = ${o.c.id} AND kind = 'ACKNOWLEDGEMENT' AND "fromValue" = ${r.id} AND "toValue" = 'PAPER_CHECKED_AGAINST_ORIGINAL'`)) return { ok: true, status: 200, replay: true };
    await caseEvent(tx, o.c, ctx, 'ACKNOWLEDGEMENT', r.id, 'PAPER_CHECKED_AGAINST_ORIGINAL');
    return { ok: true, status: 200, verification: 'CHECKED_AGAINST_ORIGINAL' };
  });
}

// ───────────── evidence export and verification
export async function evidenceOf(versionId, ctx, deps = {}) {
  const db = deps.db || defaultDb;
  const o = await openVersion(versionId, ctx, db);
  if (!o) return notFound();
  const { v, c } = o;
  await expireDue(db, sql`"documentVersionId" = ${v.id}`);
  const reqs = await rows(db, sql`SELECT * FROM "AcknowledgementRequest" WHERE "documentVersionId" = ${v.id} ORDER BY "signerOrder", "createdAt"`);
  const evs = await rows(db, sql`SELECT e."requestId", e.kind, e."actorKind", e."actorId", e."contentSha256", e.assurance, e."createdAt" FROM "AcknowledgementEvent" e JOIN "AcknowledgementRequest" r ON r.id = e."requestId" WHERE r."documentVersionId" = ${v.id} ORDER BY e."createdAt"`);
  const paperEvents = await rows(db, sql`SELECT "fromValue", "toValue", "createdAt" FROM "ProCaseEvent" WHERE "caseId" = ${c.id} AND kind = 'ACKNOWLEDGEMENT' AND "fromValue" IN (${reqs.length ? sql.join(reqs.map((r) => sql`${r.id}`), sql`, `) : sql`NULL`})`);
  const check = await verifyVersion(v, c, deps);
  return { ok: true, status: 200, evidence: {
    statement: 'Dossier de preuve d’un accusé natif AccesDirectAide : ce n’est pas une signature électronique qualifiée ni avancée ; l’heure est celle du serveur (UTC), pas un horodatage qualifié.',
    generatedAt: new Date().toISOString(), structureId: c.structureId, caseId: c.id,
    document: { documentId: v.documentId, versionId: v.id, versionNumber: v.versionNumber, documentType: v.documentTypeCode, status: v.status, finalisedAt: v.finalisedAt, contentSha256: v.contentSha256, byteLength: v.byteLength, templateKey: v.templateKey, templateVersion: v.templateVersion },
    integrityNow: { ok: check.ok, recomputedSha256: check.actual || null, reason: check.reason || null },
    requests: reqs.map((r) => {
      const text = r.evidenceLevel === 'NATIVE_ACKNOWLEDGEMENT' ? ackText({ textVersion: textVersionOf(r.textVersion), language: r.language, intent: r.intent, signerKind: r.signerKind, version: v.versionNumber, sha256: r.contentSha256 }) : null;
      const pe = paperEvents.filter((p) => p.fromValue === r.id);
      return { id: r.id, kind: r.signerOrder === SHARE_SIGNER_ORDER ? 'SHARE' : 'ACKNOWLEDGEMENT', purpose: r.signerOrder === SHARE_SIGNER_ORDER ? purposeOf(r.textVersion) : null, intent: r.intent, evidenceLevel: r.evidenceLevel,
        signerKind: r.signerKind, signerAccountRef: r.signerCitizenUserId || r.signerProUserId || null, authority: r.signerKind === 'REPRESENTATIVE' ? 'VERIFIED_AUTHORITY_REQUIRED' : 'SELF',
        status: r.status, requiredAssurance: r.requiredAssurance, achievedAssurance: r.achievedAssurance, contentSha256: r.contentSha256, textVersion: textVersionOf(r.textVersion), language: r.language,
        statement: text?.statement || null, notice: text?.notice || null, createdAt: r.createdAt, expiresAt: r.expiresAt, decidedAt: r.decidedAt, declineReasonCode: r.declineReasonCode,
        paper: r.evidenceLevel === 'PAPER_RECORDED' ? { signedOn: (pe.find((p) => String(p.toValue).startsWith('PAPER_RECORDED:'))?.toValue || '').split(':')[1] || null,
          scanVersionId: (pe.find((p) => String(p.toValue).startsWith('PAPER_COPY:'))?.toValue || '').split(':')[1] || null,
          verification: pe.some((p) => p.toValue === 'PAPER_CHECKED_AGAINST_ORIGINAL') ? 'CHECKED_AGAINST_ORIGINAL' : 'RECORDED' } : null };
    }),
    events: evs.map((e) => ({ requestId: e.requestId, kind: e.kind, actorKind: e.actorKind, actorRef: e.actorId, contentSha256: e.contentSha256, assurance: e.assurance, atUtc: new Date(e.createdAt).toISOString() })),
  } };
}

/** the state of a request SET (rows of one version, order < 20): complete only when every row acknowledged; a decline or expiry is never an agreement */
export function setState(reqs) {
  const set = reqs.filter((r) => r.signerOrder < SHARE_SIGNER_ORDER && r.status !== 'CANCELLED');
  if (!set.length) return 'NONE';
  if (set.some((r) => r.status === 'DECLINED')) return 'DECLINED';
  if (set.every((r) => r.status === 'ACKNOWLEDGED')) return 'COMPLETE';
  if (set.some((r) => r.status === 'EXPIRED')) return 'EXPIRED';
  return 'PENDING';
}
