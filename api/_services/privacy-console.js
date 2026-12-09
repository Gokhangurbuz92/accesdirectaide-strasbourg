// @ts-nocheck
/**
 * PKG-5 / A12 — privacy console (DPO / administrators with MFA). Every action is written to AuditLog; destructive or protection-removing actions need TWO people.
 *   - overview: open access requests (the existing two-person DSR review), active legal holds, retention rules with their known conflicts, recovery cases.
 *   - legal hold: placing a hold protects a record from automated deletion at once (one MFA administrator, reason); RELEASING it re-enables deletion, so one
 *     administrator proposes with a reason and a DIFFERENT one confirms — or the SOLE MFA administrator after 24 h (G12, 0058; enforced by a database CHECK).
 *   - assisted ownership recovery (the person lost access to their e-mail): one administrator proposes the new address with the identity evidence checked in
 *     person; a DIFFERENT administrator (or the sole one after 24 h, G12) approves or rejects. Approval changes the account address (unverified), makes the old password unusable and removes
 *     pending e-mail tokens; the person then sets a password through "mot de passe oublié" on the new address. No dossier content is shown.
 *     B11-A (design 30/11/2026, gaps G1–G7; procedure, e-mail text, 72 h hold and 12-month deletion approved by the owner 01/12/2026, D-2026-12-01-02): one open case per account; the new address must not be a
 *     professional's, an institution's or an administrator's; the evidence method comes from a closed list (knowledge alone is refused); the note is refused
 *     when it carries an identifier (NIR, passport, identity card, IBAN, card, e-mail, phone); the CURRENT address is told at once with a single-use
 *     « Ce n'est pas moi » link (AuthToken type RECOVERY_OBJECTION, stored hashed) and every case waits a hold (ADA_RECOVERY_HOLD_HOURS, default 72 h,
 *     clamped to 24–168 h) before it can be approved, even with two administrators; an objection rejects the case; every decision needs a fresh TOTP code.
 *     No new column (owner decision, no migration): the method and the hold (holdHours, decidableFrom) are written in the OWNERSHIP_RECOVERY_PROPOSED audit
 *     row (details, jsonb) in the same transaction as the case; an objected case is REJECTED with decidedBy = RECOVERY_OBJECTION_DECIDER.
 */
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { AuditLog } from '../../src/db/schema.js';
import { RETENTION_POLICY_REGISTRY } from './privacy.js';
import { RETENTION } from '../_handlers/cron/gdpr-purge.js';
import { listOpen } from './dsr-review.js';
import { listOpenErasures } from './dsr-erasure-review.js';
import { listMailContactFailures } from './mail-contact-failures.js';
import { listOpenClosures } from './org-closure.js';
import { sealText, openText } from '../lib/data-keys.js';
import { retentionReport } from './retention.js';
import { buildAppUrl, generateAuthToken, hashAuthToken, isValidEmail, normalizeEmail, unsetPasswordHash } from '../_utils/user-auth.js';
import { containsIdentifiers } from '../_utils/redact.js';
import { checkFreshTotp } from './admin-identity.js';
import { sendMail as defaultSendMail, mailLedgerStatus } from '../_utils/mailer.js';
import { citizenMailLanguage } from './mail-language.js';
import { templates } from '../lib/email-service.js';
import { selfConfirmation } from './sole-admin.js';

export const HOLD_CATEGORIES = { SharedDiagnostic: 'SharedDiagnostic', CitizenUser: 'CitizenUser', ProCase: 'ProCase', Structure: 'Structure' };   // PKG-11 / E08: a hold on an organization blocks its closure
const bad = (status, code, message) => ({ ok: false, status, code, message });
const audit = (db, action, actor, entity, entityId, details = {}) => db.insert(AuditLog).values({ action, actor, actor_id: actor, entity, entity_id: entityId, details });

export function retentionView() {
  // PKG-5: conflicts are COMPUTED (registry duration vs the purge job), so a future divergence shows up here instead of being hidden
  const conflicts = [];
  const pairs = [['AUDIT_LOG', 'AuditLog', RETENTION.AUDIT_LOG_DAYS], ['CONSENT_LOG', 'ConsentLog', RETENTION.CONSENT_LOG_DAYS]];
  for (const [key, data, days] of pairs) {
    const r = RETENTION_POLICY_REGISTRY[key];
    if (!r || r.durationDays !== days || r.action !== 'DELETE') conflicts.push({ data, registry: r ? `${r.action} ${r.durationDays ?? '—'} j` : 'absent', purge: `supprimé après ${days} jours par cron/gdpr-purge`, decision: 'DPO / juriste' });
  }
  const pendingReview = Object.entries(RETENTION_POLICY_REGISTRY).filter(([, r]) => r.requiresReview).map(([k, r]) => ({ key: k, durationDays: r.durationDays, note: r.note || null }));
  const notImplemented = Object.entries(RETENTION_POLICY_REGISTRY).filter(([, r]) => r.implementedBy === null).map(([k]) => k);
  return { registry: RETENTION_POLICY_REGISTRY, purgeDays: RETENTION, conflicts, pendingReview, notImplemented, legalHoldRespectedBy: ['cron/gdpr-purge (dossiers partagés)', 'suppression de compte (privacy.js)'] };
}

export async function overview(db = defaultDb, { viewer = null } = {}) {
  const holds = (await db.execute(sql`SELECT id, "dataCategory", "recordId", "reasonCode", "createdBy", "createdAt", "releaseProposedBy", "releaseProposedAt", "releaseReason" FROM "LegalHold" WHERE status = 'ACTIVE' ORDER BY "createdAt" DESC LIMIT 200`)).rows;
  const recovery = await recoveryOverview(db, viewer);   // B11-A: never an e-mail address
  return { ok: true, accessRequests: await listOpen(db), erasureRequests: await listOpenErasures(db),
    mailContactFailures: await listMailContactFailures(db).catch(() => ({ ok: false, failures: null })),   // legal v6 / C6: « intervention humaine requise »
    organizationClosures: await listOpenClosures(db), legalHolds: holds, recoveryCases: recovery, retention: retentionView(),
    retentionReport: await retentionReport(db).catch(() => null) };   // launch-readiness item 62: counts only, nothing deleted
}

export async function placeHold({ dataCategory, recordId, reasonCode }, actor, db = defaultDb) {
  const cat = HOLD_CATEGORIES[String(dataCategory || '')]; const id = String(recordId || '').trim(); const why = String(reasonCode || '').trim();
  if (!cat) return bad(400, 'UNKNOWN_CATEGORY', 'Catégorie inconnue (SharedDiagnostic, CitizenUser, ProCase).');
  if (why.length < 10) return bad(400, 'REASON_REQUIRED', 'Indiquez le fondement (au moins 10 caractères).');
  const [exists] = (await db.execute(sql`SELECT 1 AS x FROM ${sql.raw(`"${cat}"`)} WHERE id = ${id} LIMIT 1`)).rows;
  if (!exists) return bad(404, 'not_found', 'Enregistrement introuvable.');
  const [dup] = (await db.execute(sql`SELECT id FROM "LegalHold" WHERE status = 'ACTIVE' AND "dataCategory" = ${cat} AND "recordId" = ${id} LIMIT 1`)).rows;
  if (dup) return bad(409, 'already_held', 'Une conservation est déjà active pour cet enregistrement.');
  const hid = crypto.randomUUID();
  await db.execute(sql`INSERT INTO "LegalHold" (id, "dataCategory", "recordId", "reasonCode", "createdBy", status, "createdAt") VALUES (${hid}, ${cat}, ${id}, ${why.slice(0, 500)}, ${actor}, 'ACTIVE', NOW())`);
  await audit(db, 'LEGAL_HOLD_PLACED', actor, 'LegalHold', hid, { dataCategory: cat });
  return { ok: true, id: hid };
}

export async function proposeRelease(id, reason, actor, db = defaultDb) {
  const why = String(reason || '').trim();
  if (why.length < 10) return bad(400, 'REASON_REQUIRED', 'Indiquez pourquoi la conservation peut cesser (au moins 10 caractères).');
  const rows = (await db.execute(sql`UPDATE "LegalHold" SET "releaseProposedBy" = ${actor}, "releaseProposedAt" = NOW(), "releaseReason" = ${why.slice(0, 500)} WHERE id = ${String(id || '')} AND status = 'ACTIVE' AND "releaseProposedBy" IS NULL RETURNING id`)).rows;   // PKG-6 / D22: a pending proposal is never overwritten
  if (!rows.length) return bad(404, 'not_found', 'Conservation introuvable, déjà levée ou levée déjà proposée.');
  await audit(db, 'LEGAL_HOLD_RELEASE_PROPOSED', actor, 'LegalHold', rows[0].id, {});
  return { ok: true };
}

export async function confirmRelease(id, actor, db = defaultDb, seenProposedAt = undefined, deps = {}) {
  const [h] = (await db.execute(sql`SELECT "releaseProposedBy" AS p, "releaseProposedAt" AS at FROM "LegalHold" WHERE id = ${String(id || '')} AND status = 'ACTIVE'`)).rows;
  if (!h) return bad(404, 'not_found', 'Conservation introuvable ou déjà levée.');
  if (!h.p) return bad(409, 'NO_PROPOSAL', 'La levée doit d’abord être proposée.');
  // G12 (0058): the sole MFA administrator releases their own proposal after 24 h; with two or more administrators another one confirms
  const self = await selfConfirmation(db, { reviewer: actor, proposedBy: h.p, proposedAt: h.at ? new Date(h.at).toISOString() : null, check: deps.soleAdministratorCheck, code: 'TWO_PERSON_RULE' });
  if (!self.ok) return self.code === 'TWO_PERSON_RULE' ? bad(403, 'TWO_PERSON_RULE', 'La levée doit être confirmée par un autre administrateur.') : self;
  if (!seenProposedAt || new Date(seenProposedAt).getTime() !== new Date(h.at).getTime()) return bad(409, 'VERSION_CHANGED', 'La proposition de levée a changé depuis votre lecture : rechargez et relisez-la.');   // bound to the proposal read
  await db.execute(sql`UPDATE "LegalHold" SET status = 'RELEASED', "releasedAt" = NOW(), "releasedBy" = ${actor}, "releaseSoleAdministrator" = ${self.soleAdministrator} WHERE id = ${String(id)} AND status = 'ACTIVE'`);
  await audit(db, 'LEGAL_HOLD_RELEASED', actor, 'LegalHold', String(id), { proposedBy: h.p, ...(self.soleAdministrator ? { soleAdministrator: true } : {}) });
  return { ok: true };
}

// ─── B11-A — assisted ownership recovery ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** the evidence methods an administrator may record (closed list, design B11 § A.2). Knowledge alone (« I know my e-mail ») is not one. */
export const RECOVERY_EVIDENCE_METHODS = Object.freeze(['FRANCECONNECT_LINKED', 'IN_PERSON_PARTNER_CALLBACK']);
/** the hold every case waits before it can be approved (hours): default 72, the owner chooses 24–168 (ADA_RECOVERY_HOLD_HOURS, clamped) */
export const RECOVERY_HOLD_HOURS = Object.freeze({ default: 72, min: 24, max: 168 });
/** AuthToken.type of the single-use « Ce n'est pas moi » link sent to the CURRENT address (only its sha-256 is stored) */
export const RECOVERY_OBJECTION_TOKEN = 'RECOVERY_OBJECTION';
/** decidedBy of a case rejected by the account holder's objection (never an administrator's address: the 0058 CHECK holds) */
export const RECOVERY_OBJECTION_DECIDER = 'account-holder-objection';
/** the objection link stays usable this long after the end of the hold, while the case is still open */
const OBJECTION_LINK_DAYS_AFTER_HOLD = 30;
/**
 * CR-01 B1 (décision du responsable 01/12/2026; notice v18 § 4 « Récupération du compte : demande ouverte sans suite expirant après 30 jours à compter du moment
 * où elle peut être examinée »): a case still PROPOSED 30 days after the end of its hold is closed as REJECTED by the system — no tacit extension; the 72 h hold
 * is never shortened. It is then a decided case (12 months, OWNERSHIP_RECOVERY_DECIDED_DAYS).
 */
export const RECOVERY_OPEN_CASE_DAYS_AFTER_HOLD = 30;
export const RECOVERY_EXPIRY_DECIDER = 'system-recovery-expiry';
export const RECOVERY_EXPIRY_NOTE = 'Demande expirée sans décision 30 jours après la fin du délai d’opposition.';

/** @param {Record<string, string | undefined>} [env] @returns {number} */
export function recoveryHoldHours(env = process.env) {
  const raw = String(env?.ADA_RECOVERY_HOLD_HOURS ?? '').trim();
  if (!/^\d{1,4}$/.test(raw)) return RECOVERY_HOLD_HOURS.default;
  return Math.min(RECOVERY_HOLD_HOURS.max, Math.max(RECOVERY_HOLD_HOURS.min, Number(raw)));
}

// identifiers the evidence note must never carry, beyond containsIdentifiers (NIR, IBAN, card, e-mail, phone — api/_utils/redact.js)
const ID_NUMBER_PATTERNS = [
  /\b\d{2}\s?[A-Z]{2}\s?\d{5}\b/i,                                    // French passport: 2 digits, 2 letters, 5 digits
  /\b(?=[A-Z0-9]{9}\b)(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{9}\b/,  // identity card since 2021: 9 capitals and digits
  /\d(?:[\s.-]?\d){8,}/,                                              // any run of 9 or more digits: NIR, identity card (12 digits), account, card, phone
  /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}/i,                          // IBAN (any country)
];
/** true when the note carries an identity, account or contact number (refused: the note says HOW identity was checked, never copies a document) @param {string} note */
export function recoveryNoteHasIdentifier(note) {
  const s = String(note || '');
  return containsIdentifiers(s) || ID_NUMBER_PATTERNS.some((re) => re.test(s));
}

/** the address belongs to a professional, institution or administrator account (case-insensitive) @param {any} db @param {string} email */
async function reservedAddress(db, email) {
  const [r] = (await db.execute(sql`SELECT EXISTS (SELECT 1 FROM "ProUser" WHERE lower(email) = ${email}) AS pro,
    EXISTS (SELECT 1 FROM "AdminUser" WHERE lower(email) = ${email}) AS adm,
    EXISTS (SELECT 1 FROM "InstitutionAccount" WHERE lower(email) = ${email}) AS inst`)).rows;
  return Boolean(r?.pro || r?.adm || r?.inst);
}

/** the hold of a case, read from its proposal audit row (a case without one — before B11 — waits the longest hold) @param {any} c alias of the case */
const holdHoursSql = (c) => sql`LEAST(${RECOVERY_HOLD_HOURS.max}, GREATEST(${RECOVERY_HOLD_HOURS.min}, COALESCE((SELECT (a.details->>'holdHours')::int FROM "AuditLog" a
  WHERE a.action = 'OWNERSHIP_RECOVERY_PROPOSED' AND a.entity = 'OwnershipRecoveryCase' AND a.entity_id = ${c}.id ORDER BY a.timestamp LIMIT 1), ${RECOVERY_HOLD_HOURS.max})))`;
const isoSql = (expr) => sql`to_char(${expr}, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** « 3 décembre 2026 à 14:05 » (Paris time) @param {string} iso */
function parisDate(iso) {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'long', timeStyle: 'short' }).format(d) : iso;
}

/**
 * CR-01 B1 — closes the open cases whose hold ended more than RECOVERY_OPEN_CASE_DAYS_AFTER_HOLD days ago (REJECTED, decided by the system, audited). Idempotent.
 * @param {any} db @returns {Promise<string[]>} the ids closed
 */
export async function expireStaleRecoveryCases(db) {
  const rows = (await db.execute(sql`UPDATE "OwnershipRecoveryCase" c SET status = 'REJECTED', "decidedBy" = ${RECOVERY_EXPIRY_DECIDER}, "decidedAt" = NOW(),
      "decisionNote" = ${RECOVERY_EXPIRY_NOTE}
    WHERE c.status = 'PROPOSED' AND c."proposedAt" + make_interval(hours => ${holdHoursSql(sql`c`)}) + make_interval(days => ${RECOVERY_OPEN_CASE_DAYS_AFTER_HOLD}) <= NOW()
    RETURNING c.id`)).rows;
  for (const r of rows) {
    await db.insert(AuditLog).values({ action: 'OWNERSHIP_RECOVERY_EXPIRED', actor: RECOVERY_EXPIRY_DECIDER, actor_id: RECOVERY_EXPIRY_DECIDER, entity: 'OwnershipRecoveryCase', entity_id: String(r.id), details: { daysAfterHold: RECOVERY_OPEN_CASE_DAYS_AFTER_HOLD } });
  }
  return rows.map((/** @type {any} */ r) => String(r.id));
}

/**
 * Open cases for the privacy console. Never an e-mail address (neither the person's, nor the claimed one, nor the proposer's: `proposedByYou` only) and
 * never dossier content: the method, the administrator's note (checked for identifiers when written), the dates.
 * @param {any} db @param {string | null} viewer
 */
export async function recoveryOverview(db, viewer) {
  const me = String(viewer || '').trim().toLowerCase();
  await expireStaleRecoveryCases(db);
  return (await db.execute(sql`SELECT c.id, c."citizenUserId", c."evidenceNote", c.status, c."proposedAt", (lower(c."proposedBy") = ${me}) AS "proposedByYou",
      (SELECT a.details->>'method' FROM "AuditLog" a WHERE a.action = 'OWNERSHIP_RECOVERY_PROPOSED' AND a.entity = 'OwnershipRecoveryCase' AND a.entity_id = c.id ORDER BY a.timestamp LIMIT 1) AS "evidenceMethod",
      ${holdHoursSql(sql`c`)} AS "holdHours",
      ${isoSql(sql`c."proposedAt" + make_interval(hours => ${holdHoursSql(sql`c`)})`)} AS "decidableFrom",
      (c."proposedAt" + make_interval(hours => ${holdHoursSql(sql`c`)}) <= NOW()) AS decidable
    FROM "OwnershipRecoveryCase" c WHERE c.status = 'PROPOSED' ORDER BY c."proposedAt" LIMIT 100`)).rows;
}

export async function proposeRecovery({ currentEmail, newEmail, evidenceNote, evidenceMethod }, actor, db = defaultDb, { sendMail = defaultSendMail, env = process.env } = {}) {
  const cur = normalizeEmail(currentEmail); const next = normalizeEmail(newEmail); const ev = String(evidenceNote || '').trim();
  const method = String(evidenceMethod || '').trim().toUpperCase();
  if (!RECOVERY_EVIDENCE_METHODS.includes(method)) {
    return bad(400, 'EVIDENCE_METHOD_REQUIRED', 'Choisissez comment l’identité a été vérifiée : FranceConnect lié au compte, ou en personne dans une structure partenaire rappelée à son numéro publié. Connaître l’adresse ou des informations du compte ne suffit pas.');
  }
  if (!isValidEmail(next)) return bad(400, 'INVALID_EMAIL', 'Nouvelle adresse invalide.');
  if (next === cur) return bad(400, 'SAME_EMAIL', 'La nouvelle adresse est celle du compte.');
  if (ev.length < 30) return bad(400, 'EVIDENCE_REQUIRED', 'Décrivez la vérification d’identité faite (au moins 30 caractères, sans copier de pièce).');
  if (recoveryNoteHasIdentifier(ev)) {
    return bad(400, 'EVIDENCE_NOTE_IDENTIFIER', 'La note ne doit contenir aucun numéro (pièce d’identité, passeport, sécurité sociale, compte, carte), ni adresse e-mail, ni téléphone : décrivez la vérification (méthode, structure, date) sans les recopier.');
  }
  const [u] = (await db.execute(sql`SELECT id FROM "CitizenUser" WHERE email = ${cur} LIMIT 1`)).rows;
  if (!u) return bad(404, 'not_found', 'Compte introuvable.');
  const [taken] = (await db.execute(sql`SELECT 1 AS x FROM "CitizenUser" WHERE email = ${next} LIMIT 1`)).rows;
  if (taken) return bad(409, 'EMAIL_IN_USE', 'Cette adresse est déjà utilisée par un autre compte.');
  if (await reservedAddress(db, next)) return bad(409, 'EMAIL_RESERVED', 'Cette adresse est celle d’un compte professionnel, institutionnel ou administrateur : elle ne peut pas devenir l’adresse d’un compte de particulier.');
  const holdHours = recoveryHoldHours(env);
  const cid = crypto.randomUUID(); const raw = generateAuthToken();
  const out = await db.transaction(async (tx) => {
    // one open case per account: the account row is locked, so two proposals at once cannot both pass the check
    const [locked] = (await tx.execute(sql`SELECT id, email FROM "CitizenUser" WHERE id = ${u.id} FOR UPDATE`)).rows;
    if (!locked) return bad(404, 'not_found', 'Compte introuvable.');
    await expireStaleRecoveryCases(tx);
    const [open] = (await tx.execute(sql`SELECT 1 AS x FROM "OwnershipRecoveryCase" WHERE "citizenUserId" = ${u.id} AND status = 'PROPOSED' LIMIT 1`)).rows;
    if (open) return bad(409, 'RECOVERY_ALREADY_OPEN', 'Une demande de récupération est déjà ouverte pour ce compte : elle doit être décidée avant d’en proposer une autre.');
    const [row] = (await tx.execute(sql`INSERT INTO "OwnershipRecoveryCase" (id, "citizenUserId", "newEmailEncrypted", "evidenceNote", status, "proposedBy", "proposedAt")
      VALUES (${cid}, ${u.id}, ${sealText(next, { purpose: 'ownership-recovery', context: `recovery:${cid}` })}, ${ev.slice(0, 1000)}, 'PROPOSED', ${actor}, NOW())
      RETURNING ${isoSql(sql`"proposedAt" + make_interval(hours => ${holdHours})`)} AS until`)).rows;
    // the « Ce n'est pas moi » link: single use, hashed; earlier unused objection links of the account are spent
    await tx.execute(sql`UPDATE "AuthToken" SET "usedAt" = NOW() WHERE "userId" = ${u.id} AND type = ${RECOVERY_OBJECTION_TOKEN} AND "usedAt" IS NULL`);
    await tx.execute(sql`INSERT INTO "AuthToken" (id, "userId", type, "tokenHash", "expiresAt")
      VALUES (${crypto.randomUUID()}, ${u.id}, ${RECOVERY_OBJECTION_TOKEN}, ${hashAuthToken(raw)}, NOW() + make_interval(hours => ${holdHours}) + make_interval(days => ${OBJECTION_LINK_DAYS_AFTER_HOLD}))`);
    await tx.insert(AuditLog).values({ action: 'OWNERSHIP_RECOVERY_PROPOSED', actor, actor_id: actor, entity: 'OwnershipRecoveryCase', entity_id: cid,
      details: { method, holdHours, decidableFrom: row.until } });
    return { ok: true, id: cid, decidableFrom: row.until, holdHours, uid: u.id, current: locked.email };
  });
  if (!out.ok) return out;
  // G1: the CURRENT address is told at once (after COMMIT), in the account's language, with the objection link; never the new address
  const lang = await citizenMailLanguage(String(out.uid), db);
  const link = buildAppUrl(`/auth/recovery-object?token=${encodeURIComponent(raw)}`);
  const when = parisDate(out.decidableFrom);
  const notice = templates.accountNotice('account_recovery_pending', lang, 'Demande de récupération de votre compte Accès Direct Aide',
    `AccesDirectAide a enregistré une demande de récupération de votre compte Accès Direct Aide : elle rattacherait votre compte à une autre adresse e-mail.\nRien ne changera avant le ${when} (heure de Paris).\nSi c’est vous qui avez fait cette demande, vous n’avez rien à faire.\nSi ce n’est pas vous, ouvrez ce lien et confirmez « Ce n’est pas moi » : la demande sera annulée. ${link}\nCe lien ne sert qu’une fois. Il ne vous demande ni mot de passe ni information personnelle.`, link);
  const sent = out.current ? await sendMail({ to: out.current, subject: notice.subject, category: 'ownership_recovery_pending', text: notice.text, ...(notice.html ? { html: notice.html } : {}) }).catch(() => null) : null;
  return { ok: true, id: out.id, decidableFrom: out.decidableFrom, holdHours: out.holdHours, currentNotified: sent ? mailLedgerStatus(sent) : 'NOT_SENT' };
}

/**
 * The account holder's « Ce n'est pas moi »: a valid, unused, unexpired objection link rejects the open case of the account. The answer never says
 * whether a case existed, which one, or anything about it.
 * @param {string} token @param {any} [db]
 */
export async function objectToRecovery(token, db = defaultDb) {
  const t = String(token || '').trim();
  if (!/^[a-f0-9]{64}$/.test(t)) return bad(400, 'INVALID_OR_EXPIRED', 'Ce lien n’est plus valable.');
  return db.transaction(async (tx) => {
    // single use: the claim is atomic (a second click, or two at once, finds it spent)
    const [claimed] = (await tx.execute(sql`UPDATE "AuthToken" SET "usedAt" = NOW() WHERE "tokenHash" = ${hashAuthToken(t)} AND type = ${RECOVERY_OBJECTION_TOKEN}
      AND "usedAt" IS NULL AND "expiresAt" > NOW() RETURNING "userId" AS uid`)).rows;
    if (!claimed) return bad(400, 'INVALID_OR_EXPIRED', 'Ce lien n’est plus valable.');
    const cases = (await tx.execute(sql`UPDATE "OwnershipRecoveryCase" SET status = 'REJECTED', "decidedBy" = ${RECOVERY_OBJECTION_DECIDER}, "decidedAt" = NOW(),
      "decisionNote" = 'Opposition du titulaire du compte (lien « Ce n’est pas moi »).' WHERE "citizenUserId" = ${claimed.uid} AND status = 'PROPOSED' RETURNING id`)).rows;
    for (const c of cases) {
      await tx.insert(AuditLog).values({ action: 'OWNERSHIP_RECOVERY_OBJECTED', actor: RECOVERY_OBJECTION_DECIDER, actor_id: RECOVERY_OBJECTION_DECIDER, entity: 'OwnershipRecoveryCase', entity_id: c.id, details: {} });
    }
    return { ok: true };
  });
}

export async function decideRecovery(id, { decision, note, code }, actor, db = defaultDb, { sendMail = defaultSendMail, soleAdministratorCheck = undefined, freshTotp = checkFreshTotp } = {}) {
  const d = String(decision || '').toUpperCase();
  if (!['APPROVE', 'REJECT'].includes(d)) return bad(400, 'invalid_decision', 'Décision invalide.');
  if (String(note || '').trim().length < 10) return bad(400, 'NOTE_REQUIRED', 'Motivez la décision (au moins 10 caractères).');
  let mails = null;
  const out = await db.transaction(async (tx) => {
    await expireStaleRecoveryCases(tx);
    const [c] = (await tx.execute(sql`SELECT c.id, c."citizenUserId" AS uid, c."newEmailEncrypted" AS enc, c."proposedBy" AS p, c."proposedAt" AS at, c.status, c."decidedBy" AS by,
        ${isoSql(sql`c."proposedAt" + make_interval(hours => ${holdHoursSql(sql`c`)})`)} AS "decidableFrom",
        (c."proposedAt" + make_interval(hours => ${holdHoursSql(sql`c`)}) <= NOW()) AS decidable
      FROM "OwnershipRecoveryCase" c WHERE c.id = ${String(id || '')} FOR UPDATE`)).rows;
    if (!c) return bad(404, 'not_found', 'Demande introuvable ou déjà décidée.');
    if (c.status !== 'PROPOSED') {
      if (c.by === RECOVERY_EXPIRY_DECIDER) return bad(409, 'RECOVERY_EXPIRED', 'Cette demande a expiré sans décision 30 jours après la fin du délai d’opposition : proposez une nouvelle demande si nécessaire.');
      return c.by === RECOVERY_OBJECTION_DECIDER ? bad(409, 'RECOVERY_OBJECTED', 'Le titulaire du compte s’est opposé à cette demande : elle est annulée.') : bad(404, 'not_found', 'Demande introuvable ou déjà décidée.');
    }
    // G12 (0058): the sole MFA administrator decides their own proposal after 24 h; with two or more administrators another one decides
    const self = await selfConfirmation(tx, { reviewer: actor, proposedBy: c.p, proposedAt: c.at ? new Date(c.at).toISOString() : null, check: soleAdministratorCheck, code: 'TWO_PERSON_RULE' });
    if (!self.ok) return self.code === 'TWO_PERSON_RULE' ? bad(403, 'TWO_PERSON_RULE', 'La décision doit être prise par un autre administrateur.') : self;
    // B11-A (G2): no approval before the end of the hold, whoever decides (the objection window of the account holder)
    if (d === 'APPROVE' && c.decidable !== true) {
      return { ...bad(409, 'RECOVERY_HOLD', `Délai d’opposition en cours : la récupération pourra être approuvée à partir du ${parisDate(c.decidableFrom)} (heure de Paris).`), decidableFrom: c.decidableFrom };
    }
    // B11-A (G3): every decision needs a fresh, unused TOTP code of the deciding administrator (checked last: a refused decision does not spend it)
    if (!(await freshTotp(actor, code, { db: tx }))) return bad(403, 'FRESH_MFA_CODE_REQUIRED', 'Saisissez un code MFA récent (pas encore utilisé) pour décider.');
    if (d === 'APPROVE') {
      const next = openText(c.enc, { purpose: 'ownership-recovery', context: `recovery:${c.id}` });
      if (!next) return bad(409, 'UNREADABLE', 'Adresse illisible (clé de chiffrement).');
      const [taken] = (await tx.execute(sql`SELECT 1 AS x FROM "CitizenUser" WHERE email = ${next} AND id <> ${c.uid} LIMIT 1`)).rows;
      if (taken) return bad(409, 'EMAIL_IN_USE', 'Cette adresse est désormais utilisée par un autre compte.');
      if (await reservedAddress(tx, next)) return bad(409, 'EMAIL_RESERVED', 'Cette adresse est désormais celle d’un compte professionnel, institutionnel ou administrateur.');
      const [prev] = (await tx.execute(sql`SELECT email FROM "CitizenUser" WHERE id = ${c.uid}`)).rows;
      const unusable = unsetPasswordHash();   // PKG-11 audit pass 2: chosen by whoever proves the new mailbox (verify-email → choose the password), never by a sign-up
      await tx.execute(sql`UPDATE "CitizenUser" SET email = ${next}, "emailVerifiedAt" = NULL, "passwordHash" = ${unusable}, "failedLoginAttempts" = 0, "lockoutUntil" = NULL, "sessionsValidAfter" = NOW(), "updatedAt" = NOW() WHERE id = ${c.uid}`);   // PKG-11 audit: old sessions end at once
      await tx.execute(sql`DELETE FROM "AuthToken" WHERE "userId" = ${c.uid}`);   // the objection link of the case goes too
      // R12 (C25): the new address receives the link that proves it and lets the person choose a password; the former address is told — both after COMMIT
      const raw = generateAuthToken();
      await tx.execute(sql`INSERT INTO "AuthToken" (id, "userId", type, "tokenHash", "expiresAt") VALUES (${crypto.randomUUID()}, ${c.uid}, 'EMAIL_VERIFY', ${hashAuthToken(raw)}, NOW() + interval '2 hours')`);
      mails = { uid: c.uid, next, previous: prev?.email || null, link: buildAppUrl(`/api/auth/verify-email?token=${encodeURIComponent(raw)}&next=${encodeURIComponent('/compte')}`) };
    } else {
      await tx.execute(sql`UPDATE "AuthToken" SET "usedAt" = NOW() WHERE "userId" = ${c.uid} AND type = ${RECOVERY_OBJECTION_TOKEN} AND "usedAt" IS NULL`);   // nothing left to object to
    }
    await tx.execute(sql`UPDATE "OwnershipRecoveryCase" SET status = ${d === 'APPROVE' ? 'APPROVED' : 'REJECTED'}, "decidedBy" = ${actor}, "decidedAt" = NOW(), "decisionNote" = ${String(note).trim().slice(0, 1000)}, "soleAdministrator" = ${self.soleAdministrator} WHERE id = ${c.id}`);
    await tx.insert(AuditLog).values({ action: d === 'APPROVE' ? 'OWNERSHIP_RECOVERY_APPROVED' : 'OWNERSHIP_RECOVERY_REJECTED', actor, actor_id: actor, entity: 'OwnershipRecoveryCase', entity_id: c.id, details: { proposedBy: c.p, freshMfa: true, ...(self.soleAdministrator ? { soleAdministrator: true } : {}) } });
    return { ok: true };
  });
  if (!out.ok || !mails) return out;
  // A-15: both messages in the account's stored language (French otherwise; the recovery keeps the profile), the French text below a translated opening
  const lang = await citizenMailLanguage(String(mails.uid), db);
  const recovery = templates.accountNotice('account_recovery', lang, 'Récupération de votre compte Accès Direct Aide',
    `AccesDirectAide a rattaché votre compte à cette adresse après vérification de votre identité.\nConfirmez l’adresse et choisissez votre mot de passe (lien valable 2 heures ; ensuite, « Renvoyer un email de vérification » depuis la page de connexion) : ${mails.link}\nSi vous n’êtes pas à l’origine de cette demande, contactez-nous.`, mails.link);
  const sent = await sendMail({ to: mails.next, subject: recovery.subject, category: 'ownership_recovery', text: recovery.text, ...(recovery.html ? { html: recovery.html } : {}) }).catch(() => null);
  let previousNotice = null;
  if (mails.previous && normalizeEmail(mails.previous) !== normalizeEmail(mails.next)) {
    const notice = templates.accountNotice('account_recovery_notice', lang, 'L’adresse de votre compte a été changée',
      'L’adresse e-mail de votre compte Accès Direct Aide a été remplacée à la suite d’une demande de récupération vérifiée par AccesDirectAide. Si ce n’est pas vous, contactez-nous sans attendre.');
    previousNotice = await sendMail({ to: mails.previous, subject: notice.subject, category: 'ownership_recovery_notice', text: notice.text, ...(notice.html ? { html: notice.html } : {}) }).catch(() => null);
  }
  // the administrator sees what really happened to each message (never « sent » when no provider took it)
  return { ok: true, linkSent: mailLedgerStatus(sent), previousNotified: previousNotice ? mailLedgerStatus(previousNotice) : 'NO_PREVIOUS_ADDRESS' };
}
