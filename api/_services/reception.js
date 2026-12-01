// @ts-nocheck
/**
 * R11-X M02 — walk-in reception and permanences (docs/adr/R11-crosscutting-mechanisms.md §3). Two ways to record a physical visit, never a third:
 *
 *   ANONYMOUS AGGREGATE (default)  a COUNT per structure × Paris day × (optional) unit × channel × closed purpose code, kept in
 *                                  Structure.settings_json.receptionCounts — no row per visit, no identity, no free text, no time of day. Corrections are
 *                                  counted down with a closed reason code, never below zero, journaled. Days older than RETENTION_DAYS are dropped on write
 *                                  AND by the daily purge step receptionCountersPruned (CR-01 B5e-1, api/_handlers/cron/gdpr-purge.js; dry run until approved).
 *   IDENTIFIED (person's choice)   only when the person HAS an account and AGREES: from her own session she issues a one-time « code de passage »
 *                                  (AuthToken type RECEPTION_LINK, 8 characters, 15 minutes, single use, only its hash stored) FOR the structure she
 *                                  chooses (bound through the hash input, AUD-124) and shows it at the desk.
 *                                  The professional enters it: the visit becomes a content-free contact on the person's case at this structure (the same
 *                                  case anchor rule as the casework intake: content-free, per person × structure, never merged by name), a ONE_OFF episode
 *                                  closed at once (a walk-in never becomes an accompaniment by itself). Needs pro.case_management (closed in Production).
 * No account is ever created, required or completed afterwards (no forced retroactive account); the person never has to give a name. The online booking
 * rule is untouched: nothing here creates, blocks or consumes an appointment slot. Identified visits are counted in the same aggregate (key prefix ID),
 * so the indicators (reportCsv of org-stats.js, receptionIndicators) add both without counting a person twice per visit.
 */
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { activeMemberSql, CASE_ANCHOR_SUBJECT, caseAccessSql, referralGrantLapsedSql } from '../_utils/share-access.js';
import { capabilityOpen } from '../_utils/capabilities.js';
import { isAdultAccount } from '../_utils/age-policy.js';
import { restrictedDossierSql } from './processing-restriction.js';
import { NEXT_STEPS, caseEvent, insertEpisode, observe, syncCaseStatus } from './casework.js';
import { parisToday } from './legal-protection.js';

export const RECEPTION_CHANNELS = Object.freeze(['RECEPTION_DESK', 'PERMANENCE', 'OUTREACH']);
export const RECEPTION_PURPOSES = Object.freeze(['INFORMATION', 'ORIENTATION', 'ADMIN_HELP', 'DIGITAL_HELP', 'RIGHTS_ACCESS', 'DOCUMENT_HELP', 'LISTENING', 'OTHER']);
export const CORRECTION_REASONS = Object.freeze(['ENTERED_TWICE', 'WRONG_PURPOSE', 'WRONG_DAY', 'OTHER']);
export const RETENTION_DAYS = 400;
export const MAX_BATCH = 50;
export const CODE_MINUTES = 15;
export const LINK_TOKEN_TYPE = 'RECEPTION_LINK';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no 0/O, 1/I/L
const ANCHOR_DAYS = 400;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const bad = (code, message, status = 400) => ({ ok: false, status, code, message });
const rowsOf = (r) => r?.rows || r || [];
const one = async (db, q) => rowsOf(await db.execute(q))[0] || null;
/**
 * R11-H (AUD-124): the code is BOUND to the structure the person chose when issuing it — the structure id is part of the hashed input (no new column, no
 * migration). Entered at another organisation, the hash does not match: the same 404 as a wrong code, and the code stays usable where it was meant for.
 * @param {string} code @param {string} structureId
 */
export const linkTokenHash = (code, structureId) => `rcp:${crypto.createHash('sha256').update(`${String(structureId)}:${String(code)}`).digest('hex')}`;
const STRUCTURE_ID = /^[A-Za-z0-9_-]{1,80}$/;
/** a normalised code (spaces, dashes and case ignored) or null */
export const normaliseCode = (v) => { const c = String(v || '').toUpperCase().replace(/[\s-]/g, ''); return /^[A-HJ-NP-Z2-9]{8}$/.test(c) ? c : null; };
export function newCode(rand = crypto.randomBytes) { const b = rand(8); return [...b].map((x) => ALPHABET[x % ALPHABET.length]).join(''); }
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);

/* ------------------------------------------------------------------------------------------------------------------------- pure */

/**
 * Adds `n` (may be negative) to one cell of the counters; never below zero; drops days older than the retention. Pure (returns a new object).
 * @returns {{ counts: Record<string, any>, applied: number }}
 */
export function bumpCounts(counts, { day, unit = '_', key, n }, today) {
  const out = JSON.parse(JSON.stringify(counts && typeof counts === 'object' ? counts : {}));
  for (const d of Object.keys(out)) if (!DAY.test(d) || daysBetween(d, today) > RETENTION_DAYS) delete out[d];
  out[day] = out[day] || {}; out[day][unit] = out[day][unit] || {};
  const before = Number(out[day][unit][key] || 0);
  const after = Math.max(0, before + n);
  if (after === 0) delete out[day][unit][key]; else out[day][unit][key] = after;
  if (!Object.keys(out[day][unit]).length) delete out[day][unit];
  if (!Object.keys(out[day]).length) delete out[day];
  return { counts: out, applied: after - before };
}

/** totals over a period [from, to] (inclusive days): by channel, purpose, unit, anonymous vs identified */
export function summarise(counts, from, to) {
  const s = { total: 0, anonymous: 0, identified: 0, byChannel: {}, byPurpose: {}, byUnit: {}, days: 0 };
  for (const [day, units] of Object.entries(counts || {})) {
    if (!DAY.test(day) || day < from || day > to) continue;
    s.days += 1;
    for (const [unit, cells] of Object.entries(units || {})) {
      for (const [key, n] of Object.entries(cells || {})) {
        const [kind, channel, purpose] = key.split(':');
        const v = Number(n) || 0;
        s.total += v; if (kind === 'ID') s.identified += v; else s.anonymous += v;
        s.byChannel[channel] = (s.byChannel[channel] || 0) + v; s.byPurpose[purpose] = (s.byPurpose[purpose] || 0) + v; s.byUnit[unit] = (s.byUnit[unit] || 0) + v;
      }
    }
  }
  return s;
}

/* ------------------------------------------------------------------------------------------------------------------------- counters */

async function member(ctx, db) { return Boolean(await one(db, sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`)); }

async function bump(tx, ctx, { day, unit, key, n }) {
  const s = await one(tx, sql`SELECT settings_json FROM "Structure" WHERE id = ${ctx.structureId} FOR UPDATE`);
  if (!s) return null;
  const settings = s.settings_json && typeof s.settings_json === 'object' ? s.settings_json : {};
  const r = bumpCounts(settings.receptionCounts, { day, unit, key, n }, parisToday());
  await tx.execute(sql`UPDATE "Structure" SET settings_json = ${JSON.stringify({ ...settings, receptionCounts: r.counts })}::jsonb WHERE id = ${ctx.structureId}`);
  return r.applied;
}

function cellOf(input, today) {
  const channel = String(input?.channel || 'RECEPTION_DESK'); const purpose = String(input?.purpose || '');
  if (!RECEPTION_CHANNELS.includes(channel)) return bad('INVALID_CHANNEL', 'Lieu d’accueil inconnu.');
  if (!RECEPTION_PURPOSES.includes(purpose)) return bad('INVALID_PURPOSE', 'Choisissez l’objet du passage.');
  const day = input?.day ? String(input.day) : today;
  if (!DAY.test(day) || day > today || daysBetween(day, today) > 31) return bad('INVALID_DAY', 'La date doit être aujourd’hui ou dans les 31 derniers jours.');
  const unit = input?.unitId ? String(input.unitId) : '_';
  if (unit !== '_' && !ID.test(unit)) return bad('INVALID_UNIT', 'Site ou équipe inconnu.');
  return { ok: true, channel, purpose, day, unit };
}

/** AUD-111: the unit of a counter cell belongs to the caller's structure ('_' = no unit) @param {any} tx @param {{ structureId: string }} ctx @param {string} unit */
async function unitOk(tx, ctx, unit) {
  return unit === '_' || Boolean(await one(tx, sql`SELECT 1 AS ok FROM "OrgUnit" WHERE id = ${unit} AND "structureId" = ${ctx.structureId}`));
}
/** a refusal thrown inside a transaction so that it rolls back (AUD-110) */
class Refusal extends Error { constructor(result) { super(result.code); this.result = result; } }

/** record N anonymous visits (no identity at all) */
export async function recordAnonymous(input, ctx, deps = {}) {
  const db = deps.db || defaultDb;
  const c = cellOf(input, parisToday());
  if (!c.ok) return c;
  const n = input?.count === undefined ? 1 : Number(input.count);
  if (!Number.isInteger(n) || n < 1 || n > MAX_BATCH) return bad('INVALID_COUNT', `Entre 1 et ${MAX_BATCH} passages à la fois.`);
  return db.transaction(async (tx) => {
    if (!(await member(ctx, tx))) return bad('forbidden', 'Accès refusé.', 403);
    if (!(await unitOk(tx, ctx, c.unit))) return bad('INVALID_UNIT', 'Site ou équipe inconnu.');
    const applied = await bump(tx, ctx, { day: c.day, unit: c.unit, key: `AN:${c.channel}:${c.purpose}`, n });
    await tx.execute(sql`INSERT INTO "AuditLog" (id, action, actor, actor_id, entity, entity_id, details) VALUES (${crypto.randomUUID()}, 'RECEPTION_VISITS_COUNTED', ${ctx.userId}, ${ctx.userId}, 'Structure', ${ctx.structureId},
      ${JSON.stringify({ day: c.day, unit: c.unit, channel: c.channel, purpose: c.purpose, n: applied })}::jsonb)`);
    return { ok: true, status: 201, counted: applied, day: c.day };
  });
}

/** count down a mistake (closed reason, never below zero, journaled) */
export async function correctCount(input, ctx, deps = {}) {
  const db = deps.db || defaultDb;
  const c = cellOf(input, parisToday());
  if (!c.ok) return c;
  const reason = String(input?.reason || '');
  if (!CORRECTION_REASONS.includes(reason)) return bad('REASON_REQUIRED', 'Choisissez la raison de la correction.');
  const n = input?.count === undefined ? 1 : Number(input.count);
  if (!Number.isInteger(n) || n < 1 || n > MAX_BATCH) return bad('INVALID_COUNT', `Entre 1 et ${MAX_BATCH} passages à la fois.`);
  return db.transaction(async (tx) => {
    if (!(await member(ctx, tx))) return bad('forbidden', 'Accès refusé.', 403);
    if (!(await unitOk(tx, ctx, c.unit))) return bad('INVALID_UNIT', 'Site ou équipe inconnu.');
    const applied = await bump(tx, ctx, { day: c.day, unit: c.unit, key: `AN:${c.channel}:${c.purpose}`, n: -n });
    await tx.execute(sql`INSERT INTO "AuditLog" (id, action, actor, actor_id, entity, entity_id, details) VALUES (${crypto.randomUUID()}, 'RECEPTION_COUNT_CORRECTED', ${ctx.userId}, ${ctx.userId}, 'Structure', ${ctx.structureId},
      ${JSON.stringify({ day: c.day, unit: c.unit, channel: c.channel, purpose: c.purpose, n: applied, reason })}::jsonb)`);
    return { ok: true, status: 200, corrected: -applied };
  });
}

/** the reception screen: today's and the period's counts (aggregates only), units to choose from, whether the identified path is available here */
export async function receptionOverview(ctx, q = {}, deps = {}) {
  const db = deps.db || defaultDb;
  if (!(await member(ctx, db))) return bad('forbidden', 'Accès refusé.', 403);
  const today = parisToday();
  const days = [7, 30, 90].includes(Number(q.days)) ? Number(q.days) : 30;
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - (days - 1) * 864e5).toISOString().slice(0, 10);
  const s = await one(db, sql`SELECT settings_json -> 'receptionCounts' AS c FROM "Structure" WHERE id = ${ctx.structureId}`);
  const units = rowsOf(await db.execute(sql`SELECT id, name, kind FROM "OrgUnit" WHERE "structureId" = ${ctx.structureId} AND "isActive" ORDER BY name LIMIT 200`)).map((u) => ({ id: u.id, name: u.name, kind: u.kind }));
  return { ok: true, status: 200, today, period: { from, to: today, days }, todayCounts: summarise(s?.c, today, today), periodCounts: summarise(s?.c, from, today),
    units, channels: RECEPTION_CHANNELS, purposes: RECEPTION_PURPOSES, corrections: CORRECTION_REASONS,
    identified: { available: capabilityOpen('pro.case_management'), codeMinutes: CODE_MINUTES, personPage: '/compte/code-passage' } };
}

/** R12 (B17): each walk-in figure → its dictionary id (data/reference/metrics.v1.json, rec.*) */
export const RECEPTION_METRICS = Object.freeze({ total: 'rec.visits_total', anonymous: 'rec.visits_anonymous', identified: 'rec.visits_identified', byChannel: 'rec.visits_by_channel' });

/** the indicators of a period (for org-stats reportCsv and the impact report): null when the capability is closed (« not measured », never 0) */
export async function receptionIndicators(structureId, sinceDay, db = defaultDb, envVars = process.env) {
  if (!capabilityOpen('pro.reception', envVars)) return null;
  const s = await one(db, sql`SELECT settings_json -> 'receptionCounts' AS c FROM "Structure" WHERE id = ${structureId}`);
  const sum = summarise(s?.c, sinceDay, parisToday());
  return { total: sum.total, anonymous: sum.anonymous, identified: sum.identified, byChannel: sum.byChannel };
}

/* ------------------------------------------------------------------------------------------------------------------------- the person's code */

/**
 * the person issues a one-time code from her OWN session (never an assisted one), FOR the structure she is visiting (her choice, AUD-124); a previous
 * live code is cancelled
 */
export async function issueCode(citizen, input = {}, deps = {}) {
  const db = deps.db || defaultDb; const now = deps.now || Date.now();
  if (citizen.assist) return bad('ASSIST_NOT_ALLOWED', 'Ce code se demande depuis votre propre session, sans accompagnant.', 403);
  if (!(await isAdultAccount(citizen.id, db))) return bad('ADULT_ONLY', 'Cette fonction est réservée aux comptes de personnes majeures.', 409);
  const structureId = String(input?.structureId || '');
  const target = STRUCTURE_ID.test(structureId) ? await one(db, sql`SELECT id, nom FROM "Structure" WHERE id = ${structureId}`) : null;
  if (!target) return bad('STRUCTURE_REQUIRED', 'Choisissez la structure où vous êtes : le code ne marchera que là.', 400);
  const code = newCode();
  const expiresAt = new Date(now + CODE_MINUTES * 60000);
  await db.transaction(async (tx) => {
    await tx.execute(sql`UPDATE "AuthToken" SET "usedAt" = NOW() WHERE "userId" = ${citizen.id} AND type = ${LINK_TOKEN_TYPE} AND "usedAt" IS NULL`);
    await tx.execute(sql`INSERT INTO "AuthToken" (id, "userId", type, "tokenHash", "expiresAt") VALUES (${crypto.randomUUID()}, ${citizen.id}, ${LINK_TOKEN_TYPE}, ${linkTokenHash(code, target.id)}, ${expiresAt})`);
    await tx.execute(sql`INSERT INTO "AuditLog" (id, action, actor, actor_id, entity, entity_id, details) VALUES (${crypto.randomUUID()}, 'RECEPTION_CODE_ISSUED', ${citizen.id}, ${citizen.id}, 'CitizenUser', ${citizen.id},
      ${JSON.stringify({ structureId: target.id })}::jsonb)`);
  });
  return { ok: true, status: 201, code, expiresAt: expiresAt.toISOString(), minutes: CODE_MINUTES, structure: { id: target.id, name: target.nom } };
}

/** the person cancels her live code */
export async function cancelCode(citizen, deps = {}) {
  const db = deps.db || defaultDb;
  const r = rowsOf(await db.execute(sql`UPDATE "AuthToken" SET "usedAt" = NOW() WHERE "userId" = ${citizen.id} AND type = ${LINK_TOKEN_TYPE} AND "usedAt" IS NULL RETURNING id`));
  return { ok: true, status: 200, cancelled: r.length };
}

/** the person's visits linked by her codes (structure names and dates) */
export async function myLinkedVisits(citizen, deps = {}) {
  const db = deps.db || defaultDb;
  const live = await one(db, sql`SELECT "expiresAt" FROM "AuthToken" WHERE "userId" = ${citizen.id} AND type = ${LINK_TOKEN_TYPE} AND "usedAt" IS NULL AND "expiresAt" > NOW() ORDER BY "createdAt" DESC LIMIT 1`);
  const visits = rowsOf(await db.execute(sql`SELECT a.timestamp AS at, s.nom AS "structureName" FROM "AuditLog" a LEFT JOIN "Structure" s ON s.id = a.details ->> 'structureId'
    WHERE a.entity = 'CitizenUser' AND a.entity_id = ${citizen.id} AND a.action = 'RECEPTION_VISIT_LINKED' ORDER BY a.timestamp DESC LIMIT 20`));
  // the structures she can choose from without searching: the ones she has an appointment or a follow-up with, or visited with a code
  const places = rowsOf(await db.execute(sql`SELECT s.id, s.nom AS name FROM "Structure" s WHERE s.id IN (
      SELECT a."structureId" FROM "ProAppointment" a WHERE a."citizenUserId" = ${citizen.id} AND a."startAt" > NOW() - interval '400 days'
      UNION SELECT c."structureId" FROM "ProCase" c JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId" WHERE d."ownerCitizenId" = ${citizen.id}
      UNION SELECT l.details ->> 'structureId' FROM "AuditLog" l WHERE l.entity = 'CitizenUser' AND l.entity_id = ${citizen.id} AND l.action = 'RECEPTION_VISIT_LINKED')
    ORDER BY s.nom LIMIT 30`));
  return { ok: true, status: 200, liveCodeUntil: live?.expiresAt || null, visits, places, minutes: CODE_MINUTES };
}

/** R11-H (AUD-124): find the structure she is visiting by its name (2+ characters; public directory fields only: id, name, town) */
export async function searchPlaces(q, deps = {}) {
  const db = deps.db || defaultDb;
  const text = String(q || '').normalize('NFC').replace(/[%_\\]/g, ' ').trim().slice(0, 80);
  if (text.length < 2) return { ok: true, status: 200, places: [] };
  const places = rowsOf(await db.execute(sql`SELECT id, nom AS name, ville AS town FROM "Structure" WHERE nom ILIKE ${`%${text}%`} ORDER BY nom LIMIT 10`));
  return { ok: true, status: 200, places };
}

/* ------------------------------------------------------------------------------------------------------------------------- identified visit */

/**
 * The professional enters the person's code: the visit is recorded on the person's case at this structure (content-free contact + closed ONE_OFF
 * episode). A wrong, expired or used code says the same thing (no oracle). The person's restriction of processing is respected (refused).
 */
export async function linkVisit(input, ctx, deps = {}) {
  const db = deps.db || defaultDb;
  if (!capabilityOpen('pro.case_management')) return bad('CASE_WORK_NOT_OPEN', 'Le suivi des dossiers n’est pas ouvert ici : enregistrez le passage de façon anonyme.', 409);
  const code = normaliseCode(input?.code);
  const c = cellOf({ ...input, day: undefined }, parisToday());
  if (!c.ok) return c;
  const INVALID = bad('CODE_INVALID', 'Ce code n’est pas valable (erroné, expiré ou déjà utilisé). La personne peut en demander un nouveau depuis son compte.', 404);
  if (!code) return INVALID;
  return db.transaction(async (tx) => {
    if (!(await member(ctx, tx))) return bad('forbidden', 'Accès refusé.', 403);
    if (!(await unitOk(tx, ctx, c.unit))) return bad('INVALID_UNIT', 'Site ou équipe inconnu.');
    const tok = await one(tx, sql`UPDATE "AuthToken" SET "usedAt" = NOW() WHERE "tokenHash" = ${linkTokenHash(code, ctx.structureId)} AND type = ${LINK_TOKEN_TYPE} AND "usedAt" IS NULL AND "expiresAt" > NOW() RETURNING id, "userId"`);
    if (!tok) return INVALID;
    const person = tok.userId;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`casework:intake:${ctx.structureId}:${person}`}, 0))`);
    const cands = rowsOf(await tx.execute(sql`SELECT c.id, c."assigneeProUserId" AS "assigneeId", ${caseAccessSql(sql`c."sharedDiagnosticId"`, ctx)} AS "canOpen", ${restrictedDossierSql(sql`c."sharedDiagnosticId"`)} AS restricted
      , (d."subjectType" = ${CASE_ANCHOR_SUBJECT}) AS anchor
      FROM "ProCase" c JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId" WHERE c."structureId" = ${ctx.structureId} AND d."ownerCitizenId" = ${person}
        AND (d."subjectType" = ${CASE_ANCHOR_SUBJECT} OR EXISTS (SELECT 1 FROM "SharedDossierGrant" g WHERE g."sharedDiagnosticId" = d.id AND g."structureId" = c."structureId" AND g."revokedAt" IS NULL AND NOT ${referralGrantLapsedSql('g')}))
      ORDER BY anchor DESC, c."openedAt"`));
    // the same case rule as the casework intake: the organisation's anchor for this person, else her one shared dossier, else a new content-free anchor
    let cs = cands.find((x) => x.anchor) || cands[0] || null;
    // AUD-110: a refusal ROLLS BACK (thrown): the person's code is not spent when nothing is recorded
    if (cs?.restricted) throw new Refusal(bad('PROCESSING_RESTRICTED', 'La personne a demandé la limitation du traitement : enregistrez le passage de façon anonyme.', 409));
    if (cs && !cs.canOpen) throw new Refusal(bad('CASE_FOLLOWED_BY_COLLEAGUE', 'Le dossier de cette personne est suivi par un·e collègue : le passage est à enregistrer par cette personne ou un·e responsable.', 409));
    if (!cs) {
      const dossierId = crypto.randomUUID(); const caseId = crypto.randomUUID();
      await tx.execute(sql`INSERT INTO "SharedDiagnostic" (id, "expiresAt", situation, results, "viewCount", "subjectType", "ownerCitizenId", "privacySubjectId")
        VALUES (${dossierId}, ${new Date(Date.now() + ANCHOR_DAYS * 864e5)}, '{}'::jsonb, '{}'::jsonb, 0, ${CASE_ANCHOR_SUBJECT}, ${person}, ${person})`);
      await tx.execute(sql`INSERT INTO "ProCase" (id, "sharedDiagnosticId", "structureId", status, "updatedAt") VALUES (${caseId}, ${dossierId}, ${ctx.structureId}, 'NEW', NOW())`);
      cs = { id: caseId };
      await caseEvent(tx, { id: caseId, structureId: ctx.structureId }, ctx, 'OPENED', null, 'NEW');
    }
    const caseRow = { id: cs.id, structureId: ctx.structureId };
    const step = NEXT_STEPS.ONE_OFF_INTERVENTION;
    const out = await insertEpisode(tx, caseRow, ctx, { kind: step.kind, status: 'CLOSED', nextStepCode: 'ONE_OFF_INTERVENTION', idempotencyKey: `rcp-${tok.id}`, closeWith: step.closeWith });
    const contactId = crypto.randomUUID();
    await tx.execute(sql`INSERT INTO "ProCaseContact" (id, "structureId", "caseId", "episodeId", channel, "purposeCode", attendance, "occurredAt", visibility, "authorProUserId")
      VALUES (${contactId}, ${ctx.structureId}, ${cs.id}, ${out.episode.id}, 'IN_PERSON', ${`WALK_IN_${c.purpose}`}, 'HELD', NOW(), 'INTERNAL', ${ctx.userId})`);
    await caseEvent(tx, caseRow, ctx, 'CONTACT_RECORDED', 'IN_PERSON', 'HELD');
    if (out.created) {
      await observe(tx, caseRow, { episodeId: out.episode.id, dimension: 'CLOSURE_REASON', valueCode: step.closeWith, source: 'PROFESSIONAL', by: ctx.userId });
      await observe(tx, caseRow, { episodeId: out.episode.id, dimension: 'SERVICE_DELIVERED', valueCode: step.service, source: 'PROFESSIONAL', by: ctx.userId });
    }
    await syncCaseStatus(tx, caseRow, ctx);
    await bump(tx, ctx, { day: parisToday(), unit: c.unit, key: `ID:${c.channel}:${c.purpose}`, n: 1 });
    await tx.execute(sql`INSERT INTO "AuditLog" (id, action, actor, actor_id, entity, entity_id, details) VALUES (${crypto.randomUUID()}, 'RECEPTION_VISIT_LINKED', ${ctx.userId}, ${ctx.userId}, 'CitizenUser', ${person},
      ${JSON.stringify({ structureId: ctx.structureId, caseId: cs.id, channel: c.channel, purpose: c.purpose })}::jsonb)`);
    return { ok: true, status: 201, caseId: cs.id, episodeId: out.episode.id, contactId };
  }).catch((e) => { if (e instanceof Refusal) return e.result; throw e; });
}
